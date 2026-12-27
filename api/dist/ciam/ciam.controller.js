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
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiCopilotController = exports.CiamAgentController = exports.CiamDirectoryController = exports.CiamSsoAuthController = exports.CiamSettingsController = void 0;
const common_1 = require("@nestjs/common");
const ciam_service_1 = require("./ciam.service");
const audit_service_1 = require("../audit/audit.service");
const event_taxonomy_1 = require("../audit/event-taxonomy");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../auth/roles.guard");
const bot_defense_1 = require("../auth/bot-defense");
const api_security_1 = require("../common/api-security");
function extractClientIp(req) {
    const raw = req.headers['x-ciam-origin-ip'] ||
        req.headers['x-origin-ip'] ||
        req.headers['cf-connecting-ip'] ||
        req.headers['x-forwarded-for'] ||
        req.headers['x-real-ip'] ||
        req.socket?.remoteAddress ||
        null;
    if (!raw)
        return null;
    const first = raw.split(',')[0].trim().replace(/^::ffff:/, '');
    return first || null;
}
let CiamSettingsController = class CiamSettingsController {
    ciamService;
    constructor(ciamService) {
        this.ciamService = ciamService;
    }
    async getCiamSsoSettings() {
        return this.ciamService.getCiamSettings();
    }
    async updateCiamSsoSettings(body, req) {
        const actor = req.user?.username || 'admin';
        const ip = extractClientIp(req);
        return this.ciamService.updateCiamSettings(body, actor, ip);
    }
    async testConnection(body) {
        return this.ciamService.testCiamConnection(body?.ciam_base_url);
    }
};
exports.CiamSettingsController = CiamSettingsController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CiamSettingsController.prototype, "getCiamSsoSettings", null);
__decorate([
    (0, common_1.Put)(),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], CiamSettingsController.prototype, "updateCiamSsoSettings", null);
__decorate([
    (0, common_1.Post)('test-connection'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CiamSettingsController.prototype, "testConnection", null);
exports.CiamSettingsController = CiamSettingsController = __decorate([
    (0, common_1.Controller)(['settings/ciam-sso', 'api/settings/ciam-sso']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __metadata("design:paramtypes", [ciam_service_1.CiamService])
], CiamSettingsController);
let CiamSsoAuthController = class CiamSsoAuthController {
    ciamService;
    auditService;
    constructor(ciamService, auditService) {
        this.ciamService = ciamService;
        this.auditService = auditService;
    }
    async ssoLoginRedirect(res, prompt, reason, launch) {
        const qs = new URLSearchParams();
        if (prompt && prompt.trim())
            qs.set('prompt', prompt.trim());
        if (reason && reason.trim())
            qs.set('reason', reason.trim());
        if (launch && launch.trim())
            qs.set('launch', launch.trim());
        const queryStr = qs.toString();
        return res.redirect(`/auth/start${queryStr ? `?${queryStr}` : ''}`);
    }
    async getSsoConfig() {
        return this.ciamService.getSsoConfig();
    }
    async getAuthorizeUrl(body, req, res) {
        (0, api_security_1.enforceEndpointRateLimit)(req, res, 'sso_authorize', 30, 60_000);
        return this.ciamService.createAuthorizeUrl(body?.redirect_uri, {
            prompt: body?.prompt,
            reason: body?.reason,
        });
    }
    async ssoCallback(body, req, res) {
        const userAgent = req.headers['user-agent'] || null;
        const rateIp = (0, bot_defense_1.evaluateRateLimitOnly)(req, res, async (action, ip, details) => {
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
    async breakGlassToggle(body, req) {
        const actor = req.user?.username || 'admin';
        const ip = extractClientIp(req);
        return this.ciamService.toggleBreakGlass(Boolean(body?.break_glass_active), body?.reason || '', actor, ip);
    }
};
exports.CiamSsoAuthController = CiamSsoAuthController;
__decorate([
    (0, common_1.Get)(['login', 'start']),
    __param(0, (0, common_1.Res)()),
    __param(1, (0, common_1.Query)('prompt')),
    __param(2, (0, common_1.Query)('reason')),
    __param(3, (0, common_1.Query)('launch')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, String]),
    __metadata("design:returntype", Promise)
], CiamSsoAuthController.prototype, "ssoLoginRedirect", null);
__decorate([
    (0, common_1.Get)('config'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CiamSsoAuthController.prototype, "getSsoConfig", null);
__decorate([
    (0, common_1.Post)('authorize-url'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], CiamSsoAuthController.prototype, "getAuthorizeUrl", null);
__decorate([
    (0, common_1.Post)('callback'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], CiamSsoAuthController.prototype, "ssoCallback", null);
__decorate([
    (0, common_1.Post)('break-glass-toggle'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], CiamSsoAuthController.prototype, "breakGlassToggle", null);
exports.CiamSsoAuthController = CiamSsoAuthController = __decorate([
    (0, common_1.Controller)(['auth/sso', 'api/auth/sso']),
    __metadata("design:paramtypes", [ciam_service_1.CiamService,
        audit_service_1.AuditService])
], CiamSsoAuthController);
let CiamDirectoryController = class CiamDirectoryController {
    ciamService;
    constructor(ciamService) {
        this.ciamService = ciamService;
    }
    async listAccounts(apiKey, timestamp, req, res, status, department, search) {
        await this.ciamService.verifyCiamM2MRequest(apiKey, timestamp, extractClientIp(req) || undefined);
        res.setHeader('X-CIAM-Framework-Version', ciam_service_1.CIAM_FRAMEWORK_VERSION);
        return this.ciamService.listAccountsForCiam({ status, department, search });
    }
    async provisionAccount(apiKey, timestamp, req, body) {
        const ip = extractClientIp(req);
        await this.ciamService.verifyCiamM2MRequest(apiKey, timestamp, ip || undefined);
        return this.ciamService.provisionAccountFromCiam(body, ip);
    }
    async updateAccountStatus(apiKey, timestamp, req, username, body) {
        const ip = extractClientIp(req);
        await this.ciamService.verifyCiamM2MRequest(apiKey, timestamp, ip || undefined);
        return this.ciamService.updateAccountStatusFromCiam(username, body, ip);
    }
};
exports.CiamDirectoryController = CiamDirectoryController;
__decorate([
    (0, common_1.Get)('accounts'),
    __param(0, (0, common_1.Headers)('x-management-api-key')),
    __param(1, (0, common_1.Headers)('x-request-timestamp')),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __param(4, (0, common_1.Query)('status')),
    __param(5, (0, common_1.Query)('department')),
    __param(6, (0, common_1.Query)('search')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object, Object, String, String, String]),
    __metadata("design:returntype", Promise)
], CiamDirectoryController.prototype, "listAccounts", null);
__decorate([
    (0, common_1.Post)('accounts'),
    (0, common_1.HttpCode)(common_1.HttpStatus.CREATED),
    __param(0, (0, common_1.Headers)('x-management-api-key')),
    __param(1, (0, common_1.Headers)('x-request-timestamp')),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object, Object]),
    __metadata("design:returntype", Promise)
], CiamDirectoryController.prototype, "provisionAccount", null);
__decorate([
    (0, common_1.Patch)('accounts/:username/status'),
    __param(0, (0, common_1.Headers)('x-management-api-key')),
    __param(1, (0, common_1.Headers)('x-request-timestamp')),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Param)('username')),
    __param(4, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object, String, Object]),
    __metadata("design:returntype", Promise)
], CiamDirectoryController.prototype, "updateAccountStatus", null);
exports.CiamDirectoryController = CiamDirectoryController = __decorate([
    (0, common_1.Controller)(['v1/directory', 'api/v1/directory', 'directory', 'api/directory']),
    __metadata("design:paramtypes", [ciam_service_1.CiamService])
], CiamDirectoryController);
let CiamAgentController = class CiamAgentController {
    ciamService;
    auditService;
    constructor(ciamService, auditService) {
        this.ciamService = ciamService;
        this.auditService = auditService;
    }
    async syncNow(req) {
        const actor = req.user?.username || 'admin';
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
};
exports.CiamAgentController = CiamAgentController;
__decorate([
    (0, common_1.Post)('sync-now'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CiamAgentController.prototype, "syncNow", null);
exports.CiamAgentController = CiamAgentController = __decorate([
    (0, common_1.Controller)(['settings/ciam-agent', 'api/settings/ciam-agent']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __metadata("design:paramtypes", [ciam_service_1.CiamService,
        audit_service_1.AuditService])
], CiamAgentController);
let AiCopilotController = class AiCopilotController {
    ciamService;
    auditService;
    constructor(ciamService, auditService) {
        this.ciamService = ciamService;
        this.auditService = auditService;
    }
    async getAiSettings(req) {
        return this.ciamService.getAiSettings(req.user);
    }
    async getAiStatus() {
        return this.ciamService.getAiCopilotReadyStatus();
    }
    async updateAiSettings(body, req) {
        const actor = req.user?.username || 'admin';
        const ip = extractClientIp(req);
        return this.ciamService.updateAiSettings(body, actor, ip);
    }
    async testAiConnection(body) {
        return this.ciamService.testAiConnection(body);
    }
    async chat(body, req, res) {
        const username = req.user?.username || 'anonymous';
        (0, api_security_1.enforceEndpointRateLimit)(req, res, 'ai_chat', 20, 60_000, username);
        return this.ciamService.chatWithCopilot(body?.messages || [], req.user);
    }
    async getTransactionLogs(limit, eventId, category, severity, status, search, dateFrom, dateTo) {
        const parsedLimit = (0, api_security_1.clampPagination)(limit, 100, 1, 500);
        const parsedEventId = eventId && /^\d+$/.test(eventId.trim()) ? parseInt(eventId.trim(), 10) : undefined;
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
    async exportTransactionLogs(req, res, rawFormat, limit, eventId, category, severity, status, search, dateFrom, dateTo) {
        (0, api_security_1.enforceEndpointRateLimit)(req, res, 'audit_logs_export', 10, 60_000);
        const format = rawFormat === 'json' || rawFormat === 'cef' ? rawFormat : 'csv';
        const parsedLimit = (0, api_security_1.clampPagination)(limit, 200, 1, 500);
        const parsedEventId = eventId && /^\d+$/.test(eventId.trim()) ? parseInt(eventId.trim(), 10) : undefined;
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
        const actor = req.user?.username || 'admin';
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
        const exported = (0, event_taxonomy_1.formatTransactionLogsExport)(logs, format);
        const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const filename = `ProRegis_Audit_Logs_${dateStamp}.${exported.extension}`;
        res.setHeader('Content-Type', exported.contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(Buffer.from(exported.content, 'utf8'));
    }
};
exports.AiCopilotController = AiCopilotController;
__decorate([
    (0, common_1.Get)(['settings/ai', 'api/settings/ai']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AiCopilotController.prototype, "getAiSettings", null);
__decorate([
    (0, common_1.Get)(['ai/status', 'api/ai/status']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AiCopilotController.prototype, "getAiStatus", null);
__decorate([
    (0, common_1.Put)(['settings/ai', 'api/settings/ai']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AiCopilotController.prototype, "updateAiSettings", null);
__decorate([
    (0, common_1.Post)(['settings/ai/test', 'api/settings/ai/test']),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AiCopilotController.prototype, "testAiConnection", null);
__decorate([
    (0, common_1.Post)(['ai/chat', 'api/ai/chat']),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], AiCopilotController.prototype, "chat", null);
__decorate([
    (0, common_1.Get)(['backoffice/transaction-logs', 'api/backoffice/transaction-logs']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Query)('limit')),
    __param(1, (0, common_1.Query)('event_id')),
    __param(2, (0, common_1.Query)('category')),
    __param(3, (0, common_1.Query)('severity')),
    __param(4, (0, common_1.Query)('status')),
    __param(5, (0, common_1.Query)('search')),
    __param(6, (0, common_1.Query)('date_from')),
    __param(7, (0, common_1.Query)('date_to')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String, String, String, String, String]),
    __metadata("design:returntype", Promise)
], AiCopilotController.prototype, "getTransactionLogs", null);
__decorate([
    (0, common_1.Get)(['backoffice/transaction-logs/export', 'api/backoffice/transaction-logs/export']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)()),
    __param(2, (0, common_1.Query)('format')),
    __param(3, (0, common_1.Query)('limit')),
    __param(4, (0, common_1.Query)('event_id')),
    __param(5, (0, common_1.Query)('category')),
    __param(6, (0, common_1.Query)('severity')),
    __param(7, (0, common_1.Query)('status')),
    __param(8, (0, common_1.Query)('search')),
    __param(9, (0, common_1.Query)('date_from')),
    __param(10, (0, common_1.Query)('date_to')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, String, String, String, String, String, String, String, String, String]),
    __metadata("design:returntype", Promise)
], AiCopilotController.prototype, "exportTransactionLogs", null);
exports.AiCopilotController = AiCopilotController = __decorate([
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [ciam_service_1.CiamService,
        audit_service_1.AuditService])
], AiCopilotController);
//# sourceMappingURL=ciam.controller.js.map