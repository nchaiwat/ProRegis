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
exports.SystemBlueprintController = void 0;
const common_1 = require("@nestjs/common");
const system_blueprint_service_1 = require("./system-blueprint.service");
const audit_service_1 = require("../audit/audit.service");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../auth/roles.guard");
const bot_defense_1 = require("../auth/bot-defense");
let SystemBlueprintController = class SystemBlueprintController {
    blueprintService;
    auditService;
    constructor(blueprintService, auditService) {
        this.blueprintService = blueprintService;
        this.auditService = auditService;
    }
    async getBlueprint(req) {
        const actor = req.user?.username || 'admin';
        const ip = (0, bot_defense_1.resolveClientIp)(req);
        const data = this.blueprintService.getBlueprint();
        await this.auditService.logAction(actor, 'VIEW_SYSTEM_BLUEPRINT', 'SystemBlueprint', null, ip, req.headers['user-agent'] || null, { total_sections: data.total_sections, framework_version: data.framework_version });
        await this.auditService.recordTransactionLog({
            category: 'system_blueprint',
            action: 'view_system_blueprint',
            status: 'info',
            ipAddress: ip,
            message: `ผู้ดูแลระบบ '${actor}' เปิดดูเอกสาร System Blueprint`,
            triggeredBy: `user:${actor}`,
            recordsCount: data.total_sections,
            details: { event_code: 'BP-01', total_sections: data.total_sections },
        });
        return data;
    }
    async exportBlueprint(req, res) {
        const actor = req.user?.username || 'admin';
        const ip = (0, bot_defense_1.resolveClientIp)(req);
        const exported = this.blueprintService.buildExportMarkdown();
        await this.auditService.logAction(actor, 'EXPORT_SYSTEM_BLUEPRINT', 'SystemBlueprint', exported.filename, ip, req.headers['user-agent'] || null, { filename: exported.filename, total_sections: exported.totalSections });
        await this.auditService.recordTransactionLog({
            category: 'system_blueprint',
            action: 'export_system_blueprint',
            status: 'info',
            ipAddress: ip,
            message: `ผู้ดูแลระบบ '${actor}' ส่งออกเอกสาร System Blueprint (${exported.filename})`,
            triggeredBy: `user:${actor}`,
            recordsCount: exported.totalSections,
            details: { event_code: 'BP-02', filename: exported.filename },
        });
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
        res.send(exported.content);
    }
};
exports.SystemBlueprintController = SystemBlueprintController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], SystemBlueprintController.prototype, "getBlueprint", null);
__decorate([
    (0, common_1.Get)('export'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], SystemBlueprintController.prototype, "exportBlueprint", null);
exports.SystemBlueprintController = SystemBlueprintController = __decorate([
    (0, common_1.Controller)(['v1/system/blueprint', 'api/v1/system/blueprint', 'system/blueprint', 'api/system/blueprint']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __metadata("design:paramtypes", [system_blueprint_service_1.SystemBlueprintService,
        audit_service_1.AuditService])
], SystemBlueprintController);
//# sourceMappingURL=system-blueprint.controller.js.map