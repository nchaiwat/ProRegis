"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var AiToolsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiToolsService = exports.ALLOWED_CIAM_MCP_TOOLS = exports.ALLOWED_READ_ONLY_TOOLS = void 0;
exports.isMutationRequest = isMutationRequest;
exports.assertReadOnlyToolAllowed = assertReadOnlyToolAllowed;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const registration_entity_1 = require("../registration/registration.entity");
const production_order_entity_1 = require("../production-order/production-order.entity");
const product_metadata_entity_1 = require("../products/product-metadata.entity");
const transaction_log_entity_1 = require("../audit/transaction-log.entity");
const user_entity_1 = require("../users/user.entity");
const users_service_1 = require("../users/users.service");
const privacy_dlp_1 = require("./privacy-dlp");
const api_security_1 = require("../common/api-security");
exports.ALLOWED_READ_ONLY_TOOLS = [
    'proregis_warranty_overview',
    'proregis_production_summary',
    'proregis_lookup_docnum',
    'proregis_user_security_summary',
    'proregis_image_catalog_summary',
];
exports.ALLOWED_CIAM_MCP_TOOLS = [
    'ciam_get_dashboard_summary',
    'ciam_health_check',
    'ciam_list_users',
    'ciam_get_ghost_accounts',
    'ciam_get_spoke_data',
    'ciam_preview_offboarding_impact',
    'ciam_get_audit_logs',
    'ciam_get_portal_my_access',
];
const TOOL_RBAC_MAP = {
    proregis_warranty_overview: new Set([user_entity_1.UserRole.SYSTEM_ADMIN, user_entity_1.UserRole.CRM_MANAGER]),
    proregis_production_summary: new Set([user_entity_1.UserRole.SYSTEM_ADMIN, user_entity_1.UserRole.QR_GENERATOR]),
    proregis_lookup_docnum: new Set([user_entity_1.UserRole.SYSTEM_ADMIN, user_entity_1.UserRole.CRM_MANAGER, user_entity_1.UserRole.QR_GENERATOR]),
    proregis_user_security_summary: new Set([user_entity_1.UserRole.SYSTEM_ADMIN]),
    proregis_image_catalog_summary: new Set([user_entity_1.UserRole.SYSTEM_ADMIN, user_entity_1.UserRole.IMAGE_EDITOR]),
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
function isMutationRequest(text) {
    const lower = String(text || '').toLowerCase();
    return MUTATION_KEYWORDS.some((kw) => lower.includes(kw));
}
function assertReadOnlyToolAllowed(toolName, role) {
    const isProRegisTool = exports.ALLOWED_READ_ONLY_TOOLS.includes(toolName);
    const isCiamMcpTool = exports.ALLOWED_CIAM_MCP_TOOLS.includes(toolName);
    if (!isProRegisTool && !isCiamMcpTool) {
        throw new common_1.ForbiddenException(`Tool '${toolName}' ไม่อยู่ในรายการ Read-Only Allowlist`);
    }
    if (isCiamMcpTool) {
        if (role !== user_entity_1.UserRole.SYSTEM_ADMIN) {
            throw new common_1.ForbiddenException(`RBAC: Role '${role}' ไม่มีสิทธิ์เรียก Central IAM MCP Tool '${toolName}'`);
        }
        return;
    }
    const allowedRoles = TOOL_RBAC_MAP[toolName];
    if (!allowedRoles || !allowedRoles.has(role)) {
        throw new common_1.ForbiddenException(`RBAC: Role '${role}' ไม่มีสิทธิ์เรียก Tool '${toolName}'`);
    }
}
function normalizeProvince(province) {
    const raw = String(province || '').trim();
    if (!raw)
        return 'ไม่ระบุ';
    if (raw.toLowerCase() === 'bangkok' || raw === 'กทม' || raw === 'กทม.') {
        return 'กรุงเทพมหานคร';
    }
    return raw;
}
let AiToolsService = AiToolsService_1 = class AiToolsService {
    registrationRepo;
    productionOrderRepo;
    productMetadataRepo;
    transactionLogRepo;
    userRepo;
    usersService;
    logger = new common_1.Logger(AiToolsService_1.name);
    constructor(registrationRepo, productionOrderRepo, productMetadataRepo, transactionLogRepo, userRepo, usersService) {
        this.registrationRepo = registrationRepo;
        this.productionOrderRepo = productionOrderRepo;
        this.productMetadataRepo = productMetadataRepo;
        this.transactionLogRepo = transactionLogRepo;
        this.userRepo = userRepo;
        this.usersService = usersService;
    }
    async runWarrantyOverview(role) {
        assertReadOnlyToolAllowed('proregis_warranty_overview', role);
        const now = Date.now();
        const d7 = new Date(now - 7 * 24 * 60 * 60 * 1000);
        const d30 = new Date(now - 30 * 24 * 60 * 60 * 1000);
        const [total, active, last7d, last30d, rows] = await Promise.all([
            this.registrationRepo.count(),
            this.registrationRepo.count({ where: { status: 'WARRANTY_ACTIVE' } }),
            this.registrationRepo.count({ where: { registeredAt: (0, typeorm_2.MoreThanOrEqual)(d7) } }),
            this.registrationRepo.count({ where: { registeredAt: (0, typeorm_2.MoreThanOrEqual)(d30) } }),
            this.registrationRepo.find({
                select: { province: true, mandatoryConsent: true, optionalConsent: true },
            }),
        ]);
        const provinceMap = new Map();
        let optionalConsentCount = 0;
        for (const r of rows) {
            const p = normalizeProvince(r.province);
            provinceMap.set(p, (provinceMap.get(p) || 0) + 1);
            if (r.optionalConsent)
                optionalConsentCount += 1;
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
    async runProductionSummary(role) {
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
    async runLookupDocNum(docNum, role) {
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
    async runUserSecuritySummary(role) {
        assertReadOnlyToolAllowed('proregis_user_security_summary', role);
        const d7 = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const [allUsers, recentTrans] = await Promise.all([
            this.usersService.findAll(),
            this.transactionLogRepo.find({
                where: { createdAt: (0, typeorm_2.MoreThanOrEqual)(d7) },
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
            if (u.status === user_entity_1.UserStatus.ACTIVE)
                active += 1;
            else if (u.status === user_entity_1.UserStatus.SUSPENDED)
                suspended += 1;
            else if (u.status === user_entity_1.UserStatus.LOCKED)
                locked += 1;
            if (u.isAdAuth) {
                adAuth += 1;
            }
            else {
                localAuth += 1;
                const exp = (0, users_service_1.isPasswordExpired)(u.passwordChangedAt, u.createdAt);
                if (u.mustChangePassword || exp.isExpired) {
                    needRotation += 1;
                }
            }
        }
        const actionCounts = new Map();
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
    async runImageCatalogSummary(role) {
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
    async invokeCentralIamMcpTool(toolName, args, config) {
        if (!config.allowMcp) {
            return { ok: false, error: 'MCP tools disabled in system_settings' };
        }
        try {
            assertReadOnlyToolAllowed(toolName, config.role);
        }
        catch (err) {
            return { ok: false, error: err.message };
        }
        if (!config.ciamBaseUrl || !config.m2mKey) {
            return { ok: false, error: 'Missing ciam_base_url or ciam_m2m_key' };
        }
        const baseUrl = config.ciamBaseUrl.trim().replace(/\/+$/, '');
        (0, api_security_1.assertSafeOutboundUrl)(baseUrl, {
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
                    ...privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS,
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
            let postEndpoint = null;
            for (let i = 0; i < 12; i++) {
                const { value, done } = await reader.read();
                if (done)
                    break;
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
                if (postEndpoint)
                    break;
            }
            if (!postEndpoint) {
                postEndpoint = `${baseUrl}/api/v1/mcp/messages`;
            }
            (0, api_security_1.assertSafeOutboundUrl)(postEndpoint, {
                allowInternalHost: false,
                requireHttpsInProd: true,
                label: 'MCP Post Endpoint',
            });
            const rpcRes = await fetch(postEndpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${config.m2mKey}`,
                    ...privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS,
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
            const scrubbed = (0, privacy_dlp_1.sanitizeContextForPrivacy)(JSON.stringify(rpcJson?.result ?? rpcJson ?? {}));
            await reader.cancel().catch(() => { });
            return { ok: true, data: scrubbed };
        }
        catch (err) {
            this.logger.debug(`[MCP SSE] ${toolName} skipped: ${err?.message || 'timeout'}`);
            return { ok: false, error: err?.message || 'MCP connection error' };
        }
        finally {
            clearTimeout(timeout);
        }
    }
    async gatherScopedToolContext(userQuery, currentUser, options) {
        const role = currentUser?.role || user_entity_1.UserRole.IMAGE_EDITOR;
        const q = String(userQuery || '').toLowerCase();
        const mutationBlocked = isMutationRequest(userQuery);
        const toolsUsed = [];
        const structured = {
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
        const docMatch = userQuery.match(/\b(\d{9})\b/);
        if (docMatch &&
            (role === user_entity_1.UserRole.SYSTEM_ADMIN || role === user_entity_1.UserRole.CRM_MANAGER || role === user_entity_1.UserRole.QR_GENERATOR)) {
            structured.doc_lookup = await this.runLookupDocNum(docMatch[1], role);
            toolsUsed.push('proregis_lookup_docnum');
        }
        if (role === user_entity_1.UserRole.SYSTEM_ADMIN || role === user_entity_1.UserRole.CRM_MANAGER) {
            if (!docMatch ||
                q.includes('รับประกัน') ||
                q.includes('ลงทะเบียน') ||
                q.includes('จังหวัด') ||
                q.includes('crm') ||
                q.includes('สถิติ') ||
                q.includes('ยอด') ||
                q.includes('kpi') ||
                q.includes('สรุป')) {
                structured.warranty_overview = await this.runWarrantyOverview(role);
                toolsUsed.push('proregis_warranty_overview');
            }
        }
        if (role === user_entity_1.UserRole.SYSTEM_ADMIN || role === user_entity_1.UserRole.QR_GENERATOR) {
            if (!docMatch ||
                q.includes('ผลิต') ||
                q.includes('sap') ||
                q.includes('qr') ||
                q.includes('order') ||
                q.includes('สรุป') ||
                q.includes('ยอด')) {
                structured.production_summary = await this.runProductionSummary(role);
                toolsUsed.push('proregis_production_summary');
            }
        }
        if (role === user_entity_1.UserRole.SYSTEM_ADMIN || role === user_entity_1.UserRole.IMAGE_EDITOR) {
            if (role === user_entity_1.UserRole.IMAGE_EDITOR || q.includes('รูป') || q.includes('ภาพ') || q.includes('image')) {
                structured.image_catalog = await this.runImageCatalogSummary(role);
                toolsUsed.push('proregis_image_catalog_summary');
            }
        }
        if (role === user_entity_1.UserRole.SYSTEM_ADMIN) {
            structured.sso_status = {
                sso_enabled: options.ssoEnabled,
                break_glass_active: options.breakGlassActive,
            };
            if (q.includes('ผู้ใช้') ||
                q.includes('บัญชี') ||
                q.includes('admin') ||
                q.includes('sso') ||
                q.includes('audit') ||
                q.includes('log') ||
                q.includes('รหัสผ่าน') ||
                q.includes('90') ||
                q.includes('สรุป')) {
                structured.user_security_summary = await this.runUserSecuritySummary(role);
                toolsUsed.push('proregis_user_security_summary');
            }
            let targetCiamTool = null;
            if (q.includes('ผี') || q.includes('ghost'))
                targetCiamTool = 'ciam_get_ghost_accounts';
            else if (q.includes('offboard') || q.includes('ลาออก') || q.includes('ระงับ'))
                targetCiamTool = 'ciam_preview_offboarding_impact';
            else if (q.includes('ciam') && (q.includes('health') || q.includes('สถานะ') || q.includes('online')))
                targetCiamTool = 'ciam_health_check';
            else if (q.includes('ciam') && (q.includes('สรุป') || q.includes('dashboard') || q.includes('kpi')))
                targetCiamTool = 'ciam_get_dashboard_summary';
            if (targetCiamTool) {
                const mcpResult = await this.invokeCentralIamMcpTool(targetCiamTool, { app_code: 'proregis' }, {
                    ciamBaseUrl: options.ciamBaseUrl,
                    m2mKey: options.ciamM2mKey,
                    role,
                    allowMcp: options.allowMcp,
                });
                if (mcpResult.ok && mcpResult.data) {
                    structured.central_iam_mcp = { tool: targetCiamTool, result: mcpResult.data };
                    toolsUsed.push(targetCiamTool);
                }
            }
        }
        const contextText = (0, privacy_dlp_1.sanitizeContextForPrivacy)(JSON.stringify(structured, null, 2));
        return { contextText, toolsUsed, mutationBlocked, structured };
    }
};
exports.AiToolsService = AiToolsService;
exports.AiToolsService = AiToolsService = AiToolsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(registration_entity_1.Registration)),
    __param(1, (0, typeorm_1.InjectRepository)(production_order_entity_1.ProductionOrder)),
    __param(2, (0, typeorm_1.InjectRepository)(product_metadata_entity_1.ProductMetadata)),
    __param(3, (0, typeorm_1.InjectRepository)(transaction_log_entity_1.TransactionLog)),
    __param(4, (0, typeorm_1.InjectRepository)(user_entity_1.User)),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        typeorm_2.Repository,
        typeorm_2.Repository,
        typeorm_2.Repository,
        typeorm_2.Repository,
        users_service_1.UsersService])
], AiToolsService);
//# sourceMappingURL=ai-tools.service.js.map