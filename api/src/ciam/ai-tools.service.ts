import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { Registration } from '../registration/registration.entity';
import { ProductionOrder } from '../production-order/production-order.entity';
import { ProductMetadata } from '../products/product-metadata.entity';
import { TransactionLog } from '../audit/transaction-log.entity';
import { User, UserRole, UserStatus } from '../users/user.entity';
import { UsersService, isPasswordExpired } from '../users/users.service';
import { sanitizeContextForPrivacy, ZERO_TRAINING_PRIVACY_HEADERS } from './privacy-dlp';
import { assertSafeOutboundUrl } from '../common/api-security';

export const ALLOWED_READ_ONLY_TOOLS = [
  'proregis_warranty_overview',
  'proregis_production_summary',
  'proregis_lookup_docnum',
  'proregis_user_security_summary',
  'proregis_image_catalog_summary',
] as const;

export const ALLOWED_CIAM_MCP_TOOLS = [
  'ciam_get_dashboard_summary',
  'ciam_health_check',
  'ciam_list_users',
  'ciam_get_ghost_accounts',
  'ciam_get_spoke_data',
  'ciam_preview_offboarding_impact',
  'ciam_get_audit_logs',
  'ciam_get_portal_my_access',
] as const;

const TOOL_RBAC_MAP: Record<string, Set<string>> = {
  proregis_warranty_overview: new Set([UserRole.SYSTEM_ADMIN, UserRole.CRM_MANAGER]),
  proregis_production_summary: new Set([UserRole.SYSTEM_ADMIN, UserRole.QR_GENERATOR]),
  proregis_lookup_docnum: new Set([UserRole.SYSTEM_ADMIN, UserRole.CRM_MANAGER, UserRole.QR_GENERATOR]),
  proregis_user_security_summary: new Set([UserRole.SYSTEM_ADMIN]),
  proregis_image_catalog_summary: new Set([UserRole.SYSTEM_ADMIN, UserRole.IMAGE_EDITOR]),
};

const MUTATION_KEYWORDS = [
  'แก้ไข',
  'อัปเดต',
  'ลบ',
  'เพิ่มผู้ใช้',
  'สร้างผู้ใช้',
  'ระงับสิทธิ์',
  'เปิดสิทธิ์',
  'ปิดใช้งานบัญชี',
  'ล้างข้อมูล',
  'เปลี่ยนรหัส',
  'อนุมัติ',
  'delete ',
  'update ',
  'insert ',
  'drop ',
  'truncate ',
  'disable user',
  'enable user',
  'create user',
  'modify ',
  'reset data',
];

export function isMutationRequest(text: string): boolean {
  const lower = String(text || '').toLowerCase();
  return MUTATION_KEYWORDS.some((kw) => lower.includes(kw));
}

export function assertReadOnlyToolAllowed(toolName: string, role: string): void {
  const isProRegisTool = (ALLOWED_READ_ONLY_TOOLS as readonly string[]).includes(toolName);
  const isCiamMcpTool = (ALLOWED_CIAM_MCP_TOOLS as readonly string[]).includes(toolName);

  if (!isProRegisTool && !isCiamMcpTool) {
    throw new ForbiddenException(`Tool '${toolName}' ไม่อยู่ในรายการ Read-Only Allowlist`);
  }

  if (isCiamMcpTool) {
    if (role !== UserRole.SYSTEM_ADMIN) {
      throw new ForbiddenException(`RBAC: Role '${role}' ไม่มีสิทธิ์เรียก Central IAM MCP Tool '${toolName}'`);
    }
    return;
  }

  const allowedRoles = TOOL_RBAC_MAP[toolName];
  if (!allowedRoles || !allowedRoles.has(role)) {
    throw new ForbiddenException(`RBAC: Role '${role}' ไม่มีสิทธิ์เรียก Tool '${toolName}'`);
  }
}

function normalizeProvince(province?: string | null): string {
  const raw = String(province || '').trim();
  if (!raw) return 'ไม่ระบุ';
  if (raw.toLowerCase() === 'bangkok' || raw === 'กทม' || raw === 'กทม.') {
    return 'กรุงเทพมหานคร';
  }
  return raw;
}

@Injectable()
export class AiToolsService {
  private readonly logger = new Logger(AiToolsService.name);

  constructor(
    @InjectRepository(Registration)
    private readonly registrationRepo: Repository<Registration>,
    @InjectRepository(ProductionOrder)
    private readonly productionOrderRepo: Repository<ProductionOrder>,
    @InjectRepository(ProductMetadata)
    private readonly productMetadataRepo: Repository<ProductMetadata>,
    @InjectRepository(TransactionLog)
    private readonly transactionLogRepo: Repository<TransactionLog>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly usersService: UsersService,
  ) {}

  async runWarrantyOverview(role: string) {
    assertReadOnlyToolAllowed('proregis_warranty_overview', role);

    const now = Date.now();
    const d7 = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const d30 = new Date(now - 30 * 24 * 60 * 60 * 1000);

    const [total, active, last7d, last30d, rows] = await Promise.all([
      this.registrationRepo.count(),
      this.registrationRepo.count({ where: { status: 'WARRANTY_ACTIVE' } }),
      this.registrationRepo.count({ where: { registeredAt: MoreThanOrEqual(d7) } }),
      this.registrationRepo.count({ where: { registeredAt: MoreThanOrEqual(d30) } }),
      this.registrationRepo.find({
        select: { province: true, mandatoryConsent: true, optionalConsent: true },
      }),
    ]);

    const provinceMap = new Map<string, number>();
    let optionalConsentCount = 0;
    for (const r of rows) {
      const p = normalizeProvince(r.province);
      provinceMap.set(p, (provinceMap.get(p) || 0) + 1);
      if (r.optionalConsent) optionalConsentCount += 1;
    }

    const topProvinces = Array.from(provinceMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([province, count]) => ({ province, count }));

    return {
      total_registrations: total,
      active_warranties: active,
      last_7_days: last7d,
      last_30_days: last30d,
      optional_consent_rate_pct: total > 0 ? Math.round((optionalConsentCount / total) * 100) : 0,
      top_provinces: topProvinces,
    };
  }

  async runProductionSummary(role: string) {
    assertReadOnlyToolAllowed('proregis_production_summary', role);

    const [totalOrders, orders] = await Promise.all([
      this.productionOrderRepo.count(),
      this.productionOrderRepo.find({
        order: { createdAt: 'DESC' },
        take: 100,
      }),
    ]);

    let totalPlannedQty = 0;
    let totalCompletedQty = 0;
    for (const o of orders) {
      totalPlannedQty += Number(o.plannedQty || 0);
      totalCompletedQty += Number(o.completedQty || 0);
    }

    return {
      total_production_orders: totalOrders,
      sampled_planned_qty: totalPlannedQty,
      sampled_completed_qty: totalCompletedQty,
      latest_orders: orders.slice(0, 10).map((o) => ({
        doc_num: o.docNum,
        item_code: o.itemCode,
        item_name: o.itemName,
        planned_qty: o.plannedQty,
        completed_qty: o.completedQty,
        status: o.status,
      })),
    };
  }

  async runLookupDocNum(docNum: string, role: string) {
    assertReadOnlyToolAllowed('proregis_lookup_docnum', role);
    const cleanDoc = String(docNum || '').trim();
    const [order, regCount] = await Promise.all([
      this.productionOrderRepo.findOne({ where: { docNum: cleanDoc } }),
      this.registrationRepo.count({ where: { docNum: cleanDoc } }),
    ]);

    return {
      doc_num: cleanDoc,
      found_in_production_orders: Boolean(order),
      item_code: order?.itemCode || null,
      item_name: order?.itemName || null,
      planned_qty: order?.plannedQty ?? null,
      completed_qty: order?.completedQty ?? null,
      order_status: order?.status || null,
      registered_units_count: regCount,
    };
  }

  async runUserSecuritySummary(role: string) {
    assertReadOnlyToolAllowed('proregis_user_security_summary', role);

    const d7 = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [allUsers, recentTrans] = await Promise.all([
      this.usersService.findAll(),
      this.transactionLogRepo.find({
        where: { createdAt: MoreThanOrEqual(d7) },
        order: { createdAt: 'DESC' },
        take: 200,
      }),
    ]);

    let active = 0;
    let suspended = 0;
    let locked = 0;
    let adAuth = 0;
    let localAuth = 0;
    let needRotation = 0;

    for (const u of allUsers) {
      if (u.status === UserStatus.ACTIVE) active += 1;
      else if (u.status === UserStatus.SUSPENDED) suspended += 1;
      else if (u.status === UserStatus.LOCKED) locked += 1;

      if (u.isAdAuth) {
        adAuth += 1;
      } else {
        localAuth += 1;
        const exp = isPasswordExpired(u.passwordChangedAt, u.createdAt);
        if (u.mustChangePassword || exp.isExpired) {
          needRotation += 1;
        }
      }
    }

    const actionCounts = new Map<string, number>();
    for (const t of recentTrans) {
      const k = `${t.category}:${t.action}`;
      actionCounts.set(k, (actionCounts.get(k) || 0) + 1);
    }

    return {
      total_users: allUsers.length,
      active_users: active,
      suspended_users: suspended,
      locked_users: locked,
      ad_auth_users: adAuth,
      local_auth_users: localAuth,
      local_users_requiring_password_rotation: needRotation,
      recent_7d_security_events: Object.fromEntries(actionCounts.entries()),
    };
  }

  async runImageCatalogSummary(role: string) {
    assertReadOnlyToolAllowed('proregis_image_catalog_summary', role);
    const [totalImages, recent] = await Promise.all([
      this.productMetadataRepo.count(),
      this.productMetadataRepo.find({
        select: { itemCode: true, itemName: true, createdAt: true },
        order: { createdAt: 'DESC' },
        take: 10,
      }),
    ]);

    return {
      total_custom_product_images: totalImages,
      recent_items: recent.map((r) => ({
        item_code: r.itemCode,
        item_name: r.itemName,
      })),
    };
  }

  async invokeCentralIamMcpTool(
    toolName: string,
    args: Record<string, any>,
    config: { ciamBaseUrl: string; m2mKey: string; role: string; allowMcp: boolean },
  ): Promise<{ ok: boolean; data?: any; error?: string }> {
    if (!config.allowMcp) {
      return { ok: false, error: 'MCP tools disabled in system_settings' };
    }
    try {
      assertReadOnlyToolAllowed(toolName, config.role);
    } catch (err: any) {
      return { ok: false, error: err.message };
    }

    if (!config.ciamBaseUrl || !config.m2mKey) {
      return { ok: false, error: 'Missing ciam_base_url or ciam_m2m_key' };
    }

    const baseUrl = config.ciamBaseUrl.trim().replace(/\/+$/, '');
    assertSafeOutboundUrl(baseUrl, {
      allowInternalHost: false,
      requireHttpsInProd: true,
      label: 'Central IAM Base URL',
    });
    const sseUrl = `${baseUrl}/api/v1/mcp/sse`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const sseRes = await fetch(sseUrl, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${config.m2mKey}`,
          ...ZERO_TRAINING_PRIVACY_HEADERS,
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (!sseRes.ok || !sseRes.body) {
        return { ok: false, error: `MCP SSE HTTP ${sseRes.status}` };
      }

      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let postEndpoint: string | null = null;

      for (let i = 0; i < 12; i++) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        for (const line of lines) {
          if (line.startsWith('data:')) {
            const candidate = line.slice(5).trim();
            if (candidate.startsWith('/') || candidate.startsWith('http')) {
              postEndpoint = candidate.startsWith('http') ? candidate : `${baseUrl}${candidate}`;
              break;
            }
          }
        }
        if (postEndpoint) break;
      }

      if (!postEndpoint) {
        postEndpoint = `${baseUrl}/api/v1/mcp/messages`;
      }
      assertSafeOutboundUrl(postEndpoint, {
        allowInternalHost: false,
        requireHttpsInProd: true,
        label: 'MCP Post Endpoint',
      });

      const rpcRes = await fetch(postEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.m2mKey}`,
          ...ZERO_TRAINING_PRIVACY_HEADERS,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: `proregis_${Date.now()}`,
          method: 'tools/call',
          params: { name: toolName, arguments: args || {} },
        }),
        redirect: 'manual',
        signal: controller.signal,
      });

      if (!rpcRes.ok) {
        return { ok: false, error: `MCP RPC HTTP ${rpcRes.status}` };
      }

      const rpcJson = await rpcRes.json().catch(() => null);
      const scrubbed = sanitizeContextForPrivacy(JSON.stringify(rpcJson?.result ?? rpcJson ?? {}));
      await reader.cancel().catch(() => {});
      return { ok: true, data: scrubbed };
    } catch (err: any) {
      this.logger.debug(`[MCP SSE] ${toolName} skipped: ${err?.message || 'timeout'}`);
      return { ok: false, error: err?.message || 'MCP connection error' };
    } finally {
      clearTimeout(timeout);
    }
  }

  async gatherScopedToolContext(
    userQuery: string,
    currentUser: { username?: string; role?: string } | undefined,
    options: {
      allowMcp: boolean;
      ciamBaseUrl: string;
      ciamM2mKey: string;
      qrMode: string;
      ssoEnabled: boolean;
      breakGlassActive: boolean;
    },
  ): Promise<{
    contextText: string;
    toolsUsed: string[];
    mutationBlocked: boolean;
    structured: Record<string, any>;
  }> {
    const role = currentUser?.role || UserRole.IMAGE_EDITOR;
    const q = String(userQuery || '').toLowerCase();
    const mutationBlocked = isMutationRequest(userQuery);
    const toolsUsed: string[] = [];
    const structured: Record<string, any> = {
      role,
      qr_mode: options.qrMode,
    };

    if (!options.allowMcp) {
      return {
        contextText: `RBAC Role: ${role}, QR Mode: ${options.qrMode}`,
        toolsUsed,
        mutationBlocked,
        structured,
      };
    }

    // 1. Always collect baseline role-appropriate summary + query-targeted tools
    const docMatch = userQuery.match(/\b(\d{9})\b/);
    if (
      docMatch &&
      (role === UserRole.SYSTEM_ADMIN || role === UserRole.CRM_MANAGER || role === UserRole.QR_GENERATOR)
    ) {
      structured.doc_lookup = await this.runLookupDocNum(docMatch[1], role);
      toolsUsed.push('proregis_lookup_docnum');
    }

    if (role === UserRole.SYSTEM_ADMIN || role === UserRole.CRM_MANAGER) {
      if (
        !docMatch ||
        q.includes('รับประกัน') ||
        q.includes('ลงทะเบียน') ||
        q.includes('จังหวัด') ||
        q.includes('crm') ||
        q.includes('สถิติ') ||
        q.includes('ยอด') ||
        q.includes('kpi') ||
        q.includes('สรุป')
      ) {
        structured.warranty_overview = await this.runWarrantyOverview(role);
        toolsUsed.push('proregis_warranty_overview');
      }
    }

    if (role === UserRole.SYSTEM_ADMIN || role === UserRole.QR_GENERATOR) {
      if (
        !docMatch ||
        q.includes('ผลิต') ||
        q.includes('sap') ||
        q.includes('qr') ||
        q.includes('order') ||
        q.includes('สรุป') ||
        q.includes('ยอด')
      ) {
        structured.production_summary = await this.runProductionSummary(role);
        toolsUsed.push('proregis_production_summary');
      }
    }

    if (role === UserRole.SYSTEM_ADMIN || role === UserRole.IMAGE_EDITOR) {
      if (role === UserRole.IMAGE_EDITOR || q.includes('รูป') || q.includes('ภาพ') || q.includes('image')) {
        structured.image_catalog = await this.runImageCatalogSummary(role);
        toolsUsed.push('proregis_image_catalog_summary');
      }
    }

    if (role === UserRole.SYSTEM_ADMIN) {
      structured.sso_status = {
        sso_enabled: options.ssoEnabled,
        break_glass_active: options.breakGlassActive,
      };
      if (
        q.includes('ผู้ใช้') ||
        q.includes('บัญชี') ||
        q.includes('admin') ||
        q.includes('sso') ||
        q.includes('audit') ||
        q.includes('log') ||
        q.includes('รหัสผ่าน') ||
        q.includes('90') ||
        q.includes('สรุป')
      ) {
        structured.user_security_summary = await this.runUserSecuritySummary(role);
        toolsUsed.push('proregis_user_security_summary');
      }

      // Optional Remote Central IAM Core MCP SSE calls for Admin governance queries
      let targetCiamTool: string | null = null;
      if (q.includes('ผี') || q.includes('ghost')) targetCiamTool = 'ciam_get_ghost_accounts';
      else if (q.includes('offboard') || q.includes('ลาออก') || q.includes('ระงับ'))
        targetCiamTool = 'ciam_preview_offboarding_impact';
      else if (q.includes('ciam') && (q.includes('health') || q.includes('สถานะ') || q.includes('online')))
        targetCiamTool = 'ciam_health_check';
      else if (q.includes('ciam') && (q.includes('สรุป') || q.includes('dashboard') || q.includes('kpi')))
        targetCiamTool = 'ciam_get_dashboard_summary';

      if (targetCiamTool) {
        const mcpResult = await this.invokeCentralIamMcpTool(
          targetCiamTool,
          { app_code: 'proregis' },
          {
            ciamBaseUrl: options.ciamBaseUrl,
            m2mKey: options.ciamM2mKey,
            role,
            allowMcp: options.allowMcp,
          },
        );
        if (mcpResult.ok && mcpResult.data) {
          structured.central_iam_mcp = { tool: targetCiamTool, result: mcpResult.data };
          toolsUsed.push(targetCiamTool);
        }
      }
    }

    const contextText = sanitizeContextForPrivacy(JSON.stringify(structured, null, 2));
    return { contextText, toolsUsed, mutationBlocked, structured };
  }
}
