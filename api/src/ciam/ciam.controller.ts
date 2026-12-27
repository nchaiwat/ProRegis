import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Body,
  Param,
  Query,
  Headers,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CiamService, CIAM_FRAMEWORK_VERSION } from './ciam.service';
import { AuditService } from '../audit/audit.service';
import { formatTransactionLogsExport } from '../audit/event-taxonomy';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard, Roles } from '../auth/roles.guard';
import { evaluateRateLimitOnly } from '../auth/bot-defense';
import { clampPagination, enforceEndpointRateLimit } from '../common/api-security';

function extractClientIp(req: Request): string | null {
  const raw =
    (req.headers['x-ciam-origin-ip'] as string) ||
    (req.headers['x-origin-ip'] as string) ||
    (req.headers['cf-connecting-ip'] as string) ||
    (req.headers['x-forwarded-for'] as string) ||
    (req.headers['x-real-ip'] as string) ||
    req.socket?.remoteAddress ||
    null;

  if (!raw) return null;
  const first = raw.split(',')[0].trim().replace(/^::ffff:/, '');
  return first || null;
}

// =============================================================================
// Group A: System Settings Management Channel (Admin Only)
// =============================================================================
@Controller(['settings/ciam-sso', 'api/settings/ciam-sso'])
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SYSTEM_ADMIN')
export class CiamSettingsController {
  constructor(private readonly ciamService: CiamService) {}

  @Get()
  async getCiamSsoSettings() {
    return this.ciamService.getCiamSettings();
  }

  @Put()
  async updateCiamSsoSettings(@Body() body: any, @Req() req: Request) {
    const actor = (req as any).user?.username || 'admin';
    const ip = extractClientIp(req);
    return this.ciamService.updateCiamSettings(body, actor, ip);
  }

  @Post('test-connection')
  @HttpCode(HttpStatus.OK)
  async testConnection(@Body() body?: { ciam_base_url?: string }) {
    return this.ciamService.testCiamConnection(body?.ciam_base_url);
  }
}

// =============================================================================
// Group B: Single Sign-On Execution Channel
// =============================================================================
@Controller(['auth/sso', 'api/auth/sso'])
export class CiamSsoAuthController {
  constructor(
    private readonly ciamService: CiamService,
    private readonly auditService: AuditService,
  ) {}

  @Get(['login', 'start'])
  async ssoLoginRedirect(
    @Res() res: Response,
    @Query('prompt') prompt?: string,
    @Query('reason') reason?: string,
    @Query('launch') launch?: string,
  ) {
    const qs = new URLSearchParams();
    if (prompt && prompt.trim()) qs.set('prompt', prompt.trim());
    if (reason && reason.trim()) qs.set('reason', reason.trim());
    if (launch && launch.trim()) qs.set('launch', launch.trim());
    const queryStr = qs.toString();
    return res.redirect(`/auth/start${queryStr ? `?${queryStr}` : ''}`);
  }

  @Get('config')
  async getSsoConfig() {
    return this.ciamService.getSsoConfig();
  }

  @Post('authorize-url')
  @HttpCode(HttpStatus.OK)
  async getAuthorizeUrl(
    @Body() body: { redirect_uri: string; prompt?: string; reason?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    enforceEndpointRateLimit(req, res, 'sso_authorize', 30, 60_000);
    return this.ciamService.createAuthorizeUrl(body?.redirect_uri, {
      prompt: body?.prompt,
      reason: body?.reason,
    });
  }

  @Post('callback')
  @HttpCode(HttpStatus.OK)
  async ssoCallback(
    @Body()
    body: {
      code: string;
      code_verifier?: string | null;
      redirect_uri?: string | null;
      state?: string | null;
    },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const userAgent = (req.headers['user-agent'] as string) || null;
    const rateIp = evaluateRateLimitOnly(req, res, async (action, ip, details) => {
      await this.auditService.logAction('sso_callback', action, 'SecurityBotDefense', null, ip, userAgent, details);
      await this.auditService.recordTransactionLog({
        category: 'security_bot_defense',
        action: action.toLowerCase(),
        status: 'warning',
        ipAddress: ip,
        message: `ระบบป้องกันบอทตรวจพบเหตุการณ์ ${action} ที่ SSO Callback`,
        triggeredBy: `ip:${ip}`,
        details: { event_code: action, ...details },
      });
    });
    const ip = extractClientIp(req) || rateIp;
    return this.ciamService.handleSsoCallback(body, ip, userAgent);
  }

  @Post('break-glass-toggle')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async breakGlassToggle(
    @Body() body: { break_glass_active: boolean; reason: string },
    @Req() req: Request,
  ) {
    const actor = (req as any).user?.username || 'admin';
    const ip = extractClientIp(req);
    return this.ciamService.toggleBreakGlass(
      Boolean(body?.break_glass_active),
      body?.reason || '',
      actor,
      ip,
    );
  }
}

// =============================================================================
// Group C: Inbound Directory Governance & Remote Provisioning (Mode A M2M)
// =============================================================================
@Controller(['v1/directory', 'api/v1/directory', 'directory', 'api/directory'])
export class CiamDirectoryController {
  constructor(private readonly ciamService: CiamService) {}

  @Get('accounts')
  async listAccounts(
    @Headers('x-management-api-key') apiKey: string,
    @Headers('x-request-timestamp') timestamp: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('status') status?: string,
    @Query('department') department?: string,
    @Query('search') search?: string,
  ) {
    await this.ciamService.verifyCiamM2MRequest(apiKey, timestamp, extractClientIp(req) || undefined);
    res.setHeader('X-CIAM-Framework-Version', CIAM_FRAMEWORK_VERSION);
    return this.ciamService.listAccountsForCiam({ status, department, search });
  }

  @Post('accounts')
  @HttpCode(HttpStatus.CREATED)
  async provisionAccount(
    @Headers('x-management-api-key') apiKey: string,
    @Headers('x-request-timestamp') timestamp: string,
    @Req() req: Request,
    @Body()
    body: {
      username: string;
      full_name?: string;
      email?: string | null;
      department?: string | null;
      group_name?: string | null;
      use_ad_auth?: boolean;
      password?: string;
      must_change_password?: boolean;
      created_by?: string;
    },
  ) {
    const ip = extractClientIp(req);
    await this.ciamService.verifyCiamM2MRequest(apiKey, timestamp, ip || undefined);
    return this.ciamService.provisionAccountFromCiam(body, ip);
  }

  @Patch('accounts/:username/status')
  async updateAccountStatus(
    @Headers('x-management-api-key') apiKey: string,
    @Headers('x-request-timestamp') timestamp: string,
    @Req() req: Request,
    @Param('username') username: string,
    @Body() body: { is_active: boolean; reason?: string; updated_by?: string },
  ) {
    const ip = extractClientIp(req);
    await this.ciamService.verifyCiamM2MRequest(apiKey, timestamp, ip || undefined);
    return this.ciamService.updateAccountStatusFromCiam(username, body, ip);
  }
}

// =============================================================================
// Group D: Outbound Agent & Immediate Account Sync Button (Mode C)
// =============================================================================
@Controller(['settings/ciam-agent', 'api/settings/ciam-agent'])
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SYSTEM_ADMIN')
export class CiamAgentController {
  constructor(
    private readonly ciamService: CiamService,
    private readonly auditService: AuditService,
  ) {}

  @Post('sync-now')
  @HttpCode(HttpStatus.OK)
  async syncNow(@Req() req: Request) {
    const actor = (req as any).user?.username || 'admin';
    const ip = extractClientIp(req);
    const result = await this.ciamService.runHeartbeatCycle(true);
    await this.auditService.recordTransactionLog({
      category: 'ciam_sso',
      action: 'ciam_directory_sync',
      status: result.online ? 'success' : 'failed',
      eventId: 5301,
      severity: 'INFO',
      ipAddress: ip,
      actorUsername: actor,
      message: result.message,
      triggeredBy: `user:${actor}`,
      recordsCount: result.totalAccounts,
      details: {
        createdCount: result.createdCount,
        updatedCount: result.updatedCount,
        totalAccounts: result.totalAccounts,
        online: result.online,
      },
    });
    return {
      status: result.online ? 'success' : 'offline',
      ...result,
    };
  }
}

// =============================================================================
// Group E: In-App AI Copilot & MCP Tools (Backoffice Only)
// =============================================================================
@Controller()
export class AiCopilotController {
  constructor(
    private readonly ciamService: CiamService,
    private readonly auditService: AuditService,
  ) {}

  @Get(['settings/ai', 'api/settings/ai'])
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async getAiSettings(@Req() req: Request) {
    return this.ciamService.getAiSettings((req as any).user);
  }

  @Get(['ai/status', 'api/ai/status'])
  @UseGuards(JwtAuthGuard)
  async getAiStatus() {
    return this.ciamService.getAiCopilotReadyStatus();
  }

  @Put(['settings/ai', 'api/settings/ai'])
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async updateAiSettings(@Body() body: any, @Req() req: Request) {
    const actor = (req as any).user?.username || 'admin';
    const ip = extractClientIp(req);
    return this.ciamService.updateAiSettings(body, actor, ip);
  }

  @Post(['settings/ai/test', 'api/settings/ai/test'])
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async testAiConnection(@Body() body: any) {
    return this.ciamService.testAiConnection(body);
  }

  @Post(['ai/chat', 'api/ai/chat'])
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async chat(
    @Body() body: { messages: Array<{ role: string; content: string }> },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const username = (req as any).user?.username || 'anonymous';
    enforceEndpointRateLimit(req, res, 'ai_chat', 20, 60_000, username);
    return this.ciamService.chatWithCopilot(body?.messages || [], (req as any).user);
  }

  @Get(['backoffice/transaction-logs', 'api/backoffice/transaction-logs'])
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async getTransactionLogs(
    @Query('limit') limit?: string,
    @Query('event_id') eventId?: string,
    @Query('category') category?: string,
    @Query('severity') severity?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
  ) {
    const parsedLimit = clampPagination(limit, 100, 1, 500);
    const parsedEventId =
      eventId && /^\d+$/.test(eventId.trim()) ? parseInt(eventId.trim(), 10) : undefined;
    const logs = await this.auditService.queryTransactionLogs({
      limit: parsedLimit,
      eventId: parsedEventId,
      category,
      severity,
      status,
      search,
      dateFrom,
      dateTo,
    });
    return { logs };
  }

  @Get(['backoffice/transaction-logs/export', 'api/backoffice/transaction-logs/export'])
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async exportTransactionLogs(
    @Req() req: Request,
    @Res() res: Response,
    @Query('format') rawFormat?: string,
    @Query('limit') limit?: string,
    @Query('event_id') eventId?: string,
    @Query('category') category?: string,
    @Query('severity') severity?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
  ) {
    enforceEndpointRateLimit(req, res, 'audit_logs_export', 10, 60_000);
    const format: 'csv' | 'json' | 'cef' =
      rawFormat === 'json' || rawFormat === 'cef' ? rawFormat : 'csv';
    const parsedLimit = clampPagination(limit, 200, 1, 500);
    const parsedEventId =
      eventId && /^\d+$/.test(eventId.trim()) ? parseInt(eventId.trim(), 10) : undefined;

    const logs = await this.auditService.queryTransactionLogs({
      limit: parsedLimit,
      eventId: parsedEventId,
      category,
      severity,
      status,
      search,
      dateFrom,
      dateTo,
    });

    const actor = (req as any).user?.username || 'admin';
    const ip = extractClientIp(req);
    await this.auditService.recordTransactionLog({
      category: 'spoke_app',
      action: 'export_audit_logs',
      status: 'success',
      eventId: 5602,
      severity: 'LOW',
      ipAddress: ip,
      actorUsername: actor,
      message: `ส่งออกบันทึก Audit/Transaction Logs (${logs.length} รายการ, รูปแบบ ${format.toUpperCase()})`,
      triggeredBy: `user:${actor}`,
      recordsCount: logs.length,
      details: { format, recordCount: logs.length },
    });

    const exported = formatTransactionLogsExport(logs, format);
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filename = `ProRegis_Audit_Logs_${dateStamp}.${exported.extension}`;

    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(Buffer.from(exported.content, 'utf8'));
  }
}
