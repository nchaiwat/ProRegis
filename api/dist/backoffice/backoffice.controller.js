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
exports.BackofficeController = void 0;
const common_1 = require("@nestjs/common");
const backoffice_service_1 = require("./backoffice.service");
const audit_service_1 = require("../audit/audit.service");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../auth/roles.guard");
const api_security_1 = require("../common/api-security");
let BackofficeController = class BackofficeController {
    backofficeService;
    auditService;
    constructor(backofficeService, auditService) {
        this.backofficeService = backofficeService;
        this.auditService = auditService;
    }
    async generateCsv(body, req, res) {
        (0, api_security_1.enforceEndpointRateLimit)(req, res, 'qr_generate', 15, 60_000);
        const actor = req.user?.username || 'unknown';
        const ipAddress = req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
            req.socket?.remoteAddress ||
            'unknown';
        try {
            const rows = await this.backofficeService.generateBatch(actor, body.docNum, body.startSeq, body.quantity, ipAddress, body.preview);
            if (body.preview) {
                return res.json({ success: true, rows });
            }
            const csvContent = this.backofficeService.buildCsv(rows);
            await this.auditService.recordTransactionLog({
                category: 'spoke_app',
                action: 'export_qr_csv',
                status: 'success',
                eventId: 5602,
                severity: 'LOW',
                ipAddress,
                actorUsername: actor,
                message: `ส่งออกไฟล์ QR Batch CSV: DocNum ${body.docNum} (${body.quantity} ชิ้น)`,
                triggeredBy: `user:${actor}`,
                recordsCount: body.quantity,
                details: { docNum: body.docNum, startSeq: body.startSeq, quantity: body.quantity },
            });
            const filename = `QR_Batch_${body.docNum}_seq${String(body.startSeq).padStart(3, '0')}_qty${body.quantity}.csv`;
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            res.send(Buffer.from(csvContent, 'utf8'));
        }
        catch (err) {
            const status = typeof err.getStatus === 'function' ? err.getStatus() : 400;
            const message = err.message || 'เกิดข้อผิดพลาดในการสร้างไฟล์';
            return res.status(status).json({
                statusCode: status,
                message: message,
                error: err.name || 'Bad Request',
            });
        }
    }
    decryptToken(body) {
        const result = this.backofficeService.decryptToken(body.token);
        if (!result) {
            return { success: false, error: 'Invalid or tampered QR token' };
        }
        return { success: true, docNum: result.docNum, seqNum: result.seqNum };
    }
    async getLogs(limit) {
        const parsedLimit = (0, api_security_1.clampPagination)(limit, 100, 1, 500);
        const logs = await this.backofficeService.getLogs(parsedLimit);
        return { logs };
    }
    async getAuthLogs(limit) {
        const parsedLimit = (0, api_security_1.clampPagination)(limit, 100, 1, 500);
        const logs = await this.backofficeService.getAuthLogs(parsedLimit);
        return { logs };
    }
    async getUiConfig() {
        const qrMode = await this.backofficeService.getSettingValue('QR_CODE_MODE', 'STATIC');
        return { success: true, qrMode };
    }
    async getNextSequence(docNum) {
        if (!docNum || !/^\d{9}$/.test(docNum)) {
            return { success: false, error: 'DocNum ต้องเป็นตัวเลข 9 หลัก' };
        }
        const nextSeq = await this.backofficeService.getNextSequence(docNum);
        return { success: true, nextSeq };
    }
    async getDashboardSummary(startDate, endDate) {
        const summary = await this.backofficeService.getDashboardSummary(startDate, endDate);
        return { success: true, summary };
    }
    async getProductionTracker(mode) {
        const data = await this.backofficeService.getProductionTrackerList(mode);
        return { success: true, data };
    }
    async checkProduct(body) {
        return this.backofficeService.checkProduct(body.token, body.label, body.registrationId);
    }
    async uploadProductImage(body) {
        return this.backofficeService.uploadProductImage(body.itemCode, body.imageBase64);
    }
    async getCustomImages() {
        return this.backofficeService.getCustomImages();
    }
    async deleteProductImage(itemCode) {
        return this.backofficeService.deleteProductImage(itemCode);
    }
    async getLotSummary(docNum) {
        return this.backofficeService.getLotSummary(docNum);
    }
    async getSettings() {
        return this.backofficeService.getSystemSettings();
    }
    async updateSettings(body, req) {
        if (!body.key || body.value === undefined || body.value === null) {
            throw new common_1.BadRequestException('Key and Value are required');
        }
        await this.backofficeService.updateSystemSetting(body.key, body.value);
        const actor = req.user?.username || 'admin';
        const ipAddress = req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
            req.socket?.remoteAddress ||
            null;
        await this.auditService.recordTransactionLog({
            category: 'system_setting',
            action: 'update_system_setting',
            status: 'success',
            eventId: 4719,
            severity: 'MEDIUM',
            ipAddress,
            actorUsername: actor,
            message: `แก้ไขการตั้งค่าระบบทั่วไป: ${body.key}`,
            triggeredBy: `user:${actor}`,
            details: { key: body.key },
        });
        return { success: true };
    }
    async testEmailSettings(body, req, res) {
        (0, api_security_1.enforceEndpointRateLimit)(req, res, 'test_email', 10, 60_000);
        return this.backofficeService.testSmtpSetting(body);
    }
    async clearTestData(body, req) {
        await this.backofficeService.clearTestData(body?.tables);
        const actor = req.user?.username || 'admin';
        const ipAddress = req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
            req.socket?.remoteAddress ||
            null;
        await this.auditService.recordTransactionLog({
            category: 'spoke_app',
            action: 'clear_test_data',
            status: 'warning',
            eventId: 5603,
            severity: 'HIGH',
            ipAddress,
            actorUsername: actor,
            message: `ล้างข้อมูลการทดสอบในฐานข้อมูล`,
            triggeredBy: `user:${actor}`,
            details: { tables: body?.tables && body.tables.length > 0 ? body.tables : 'all_allowed' },
        });
        return { success: true, message: 'ล้างข้อมูลการทดสอบที่เลือกเรียบร้อยแล้ว' };
    }
};
exports.BackofficeController = BackofficeController;
__decorate([
    (0, common_1.Post)('generate'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'QR_GENERATOR'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "generateCsv", null);
__decorate([
    (0, common_1.Post)('decrypt'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], BackofficeController.prototype, "decryptToken", null);
__decorate([
    (0, common_1.Get)('logs'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Query)('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getLogs", null);
__decorate([
    (0, common_1.Get)('auth-logs'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Query)('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getAuthLogs", null);
__decorate([
    (0, common_1.Get)('ui-config'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getUiConfig", null);
__decorate([
    (0, common_1.Get)('next-sequence'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'QR_GENERATOR'),
    __param(0, (0, common_1.Query)('docNum')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getNextSequence", null);
__decorate([
    (0, common_1.Get)('dashboard-summary'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'CRM_MANAGER'),
    __param(0, (0, common_1.Query)('startDate')),
    __param(1, (0, common_1.Query)('endDate')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getDashboardSummary", null);
__decorate([
    (0, common_1.Get)('production-tracker'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'QR_GENERATOR', 'CRM_MANAGER'),
    __param(0, (0, common_1.Query)('mode')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getProductionTracker", null);
__decorate([
    (0, common_1.Post)('check-product'),
    (0, common_1.HttpCode)(200),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'QR_GENERATOR', 'CRM_MANAGER', 'IMAGE_EDITOR'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "checkProduct", null);
__decorate([
    (0, common_1.Post)('upload-image'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'IMAGE_EDITOR'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "uploadProductImage", null);
__decorate([
    (0, common_1.Get)('custom-images'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'IMAGE_EDITOR'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getCustomImages", null);
__decorate([
    (0, common_1.Delete)('product-image/:itemCode'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'IMAGE_EDITOR'),
    __param(0, (0, common_1.Param)('itemCode')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "deleteProductImage", null);
__decorate([
    (0, common_1.Get)('lot-summary/:docNum'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN', 'QR_GENERATOR', 'CRM_MANAGER', 'IMAGE_EDITOR'),
    __param(0, (0, common_1.Param)('docNum')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getLotSummary", null);
__decorate([
    (0, common_1.Get)('settings'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "getSettings", null);
__decorate([
    (0, common_1.Post)('settings'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "updateSettings", null);
__decorate([
    (0, common_1.Post)('settings/test-email'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "testEmailSettings", null);
__decorate([
    (0, common_1.Post)('clear-test-data'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], BackofficeController.prototype, "clearTestData", null);
exports.BackofficeController = BackofficeController = __decorate([
    (0, common_1.Controller)(['backoffice', 'api/backoffice']),
    __metadata("design:paramtypes", [backoffice_service_1.BackofficeService,
        audit_service_1.AuditService])
], BackofficeController);
//# sourceMappingURL=backoffice.controller.js.map