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
exports.UsersController = void 0;
const common_1 = require("@nestjs/common");
const users_service_1 = require("./users.service");
const user_entity_1 = require("./user.entity");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../auth/roles.guard");
const api_security_1 = require("../common/api-security");
const audit_service_1 = require("../audit/audit.service");
const bot_defense_1 = require("../auth/bot-defense");
let UsersController = class UsersController {
    usersService;
    auditService;
    constructor(usersService, auditService) {
        this.usersService = usersService;
        this.auditService = auditService;
    }
    async getAllUsers() {
        const list = await this.usersService.findAll();
        return list.map(u => ({
            id: u.id,
            systemSeqId: u.systemSeqId,
            username: u.username,
            firstName: u.firstName,
            lastName: u.lastName,
            department: u.department,
            email: u.email,
            mobile: u.mobile,
            telegramId: u.telegramId,
            pinCode: null,
            hasPinCode: Boolean(u.pinHash || u.pinCode),
            lastLogin: u.lastLogin,
            role: u.role,
            status: u.status,
            failedAttempts: u.failedAttempts,
            lockedUntil: u.lockedUntil,
            isAdAuth: u.isAdAuth,
            passwordChangedAt: u.passwordChangedAt,
            mustChangePassword: u.mustChangePassword,
            createdAt: u.createdAt,
        }));
    }
    async createUser(body, req) {
        const actor = req.user?.username || 'admin';
        const ip = (0, bot_defense_1.resolveClientIp)(req);
        const user = await this.usersService.createUser(body.username, body.passwordPlain, body.role, body.firstName, body.lastName, body.department, body.email, body.mobile, body.telegramId, body.pinCode, body.isAdAuth);
        await this.auditService.recordTransactionLog({
            category: 'identity',
            action: 'user_created',
            status: 'success',
            eventId: 4720,
            severity: 'LOW',
            ipAddress: ip,
            actorUsername: actor,
            targetUsername: user.username,
            message: `สร้างบัญชีผู้ใช้ใหม่ '${user.username}' (Role: ${user.role})`,
            triggeredBy: `user:${actor}`,
            details: { username: user.username, role: user.role, isAdAuth: Boolean(user.isAdAuth) },
        });
        return {
            success: true,
            message: 'สร้างผู้ใช้งานสำเร็จ',
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                status: user.status,
            },
        };
    }
    async updateUser(id, body, req) {
        const actor = req.user?.username || 'admin';
        const ip = (0, bot_defense_1.resolveClientIp)(req);
        const before = await this.usersService.findById(id);
        const user = await this.usersService.updateUser(id, body);
        if (before && before.role !== user.role) {
            await this.auditService.recordTransactionLog({
                category: 'identity',
                action: 'user_role_changed',
                status: 'success',
                eventId: 4728,
                severity: 'HIGH',
                ipAddress: ip,
                actorUsername: actor,
                targetUsername: user.username,
                message: `เปลี่ยนสิทธิ์ผู้ใช้ '${user.username}' จาก ${before.role} เป็น ${user.role}`,
                triggeredBy: `user:${actor}`,
                details: { username: user.username, previousRole: before.role, newRole: user.role },
            });
        }
        if (before && before.status !== user.status) {
            const disabled = user.status === user_entity_1.UserStatus.SUSPENDED || user.status === user_entity_1.UserStatus.LOCKED;
            await this.auditService.recordTransactionLog({
                category: 'identity',
                action: disabled ? 'user_disabled' : 'user_enabled',
                status: disabled ? 'warning' : 'info',
                eventId: disabled ? 4725 : 4722,
                severity: disabled ? 'HIGH' : 'LOW',
                ipAddress: ip,
                actorUsername: actor,
                targetUsername: user.username,
                message: disabled
                    ? `ระงับการใช้งานบัญชี '${user.username}' (${user.status})`
                    : `เปิดใช้งานบัญชี '${user.username}'`,
                triggeredBy: `user:${actor}`,
                details: { username: user.username, previousStatus: before.status, newStatus: user.status },
            });
        }
        if (!before || (before.role === user.role && before.status === user.status)) {
            await this.auditService.recordTransactionLog({
                category: 'identity',
                action: 'user_updated',
                status: 'success',
                eventId: 4738,
                severity: 'LOW',
                ipAddress: ip,
                actorUsername: actor,
                targetUsername: user.username,
                message: `แก้ไขข้อมูลโปรไฟล์ผู้ใช้ '${user.username}'`,
                triggeredBy: `user:${actor}`,
                details: { username: user.username, department: user.department, isAdAuth: Boolean(user.isAdAuth) },
            });
        }
        return {
            success: true,
            message: 'ปรับปรุงข้อมูลผู้ใช้งานเรียบร้อยแล้ว',
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                status: user.status,
            },
        };
    }
    async updatePasswordAndPin(id, body, req) {
        const actor = req.user?.username || 'admin';
        const ip = (0, bot_defense_1.resolveClientIp)(req);
        const updatedUser = await this.usersService.updateUserPasswordAndPin(id, body.passwordPlain, body.pinCode, false, Boolean(body.clearPin));
        const changedPassword = Boolean(body.passwordPlain);
        await this.auditService.recordTransactionLog({
            category: 'identity',
            action: changedPassword ? 'admin_password_reset' : 'user_pin_updated',
            status: 'success',
            eventId: changedPassword ? 4724 : 4738,
            severity: changedPassword ? 'MEDIUM' : 'LOW',
            ipAddress: ip,
            actorUsername: actor,
            targetUsername: updatedUser.username,
            message: changedPassword
                ? `ผู้ดูแลระบบ '${actor}' รีเซ็ตรหัสผ่านให้บัญชี '${updatedUser.username}'`
                : `ผู้ดูแลระบบ '${actor}' อัปเดตสถานะ PIN ให้บัญชี '${updatedUser.username}'`,
            triggeredBy: `user:${actor}`,
            details: {
                username: updatedUser.username,
                passwordChanged: changedPassword,
                pinCleared: Boolean(body.clearPin),
                pinChanged: Boolean(body.pinCode),
            },
        });
        return {
            success: true,
            message: 'ปรับปรุงรหัสผ่านและ PIN Code เรียบร้อยแล้ว',
        };
    }
    async testTelegram(id, req, res) {
        (0, api_security_1.enforceEndpointRateLimit)(req, res, 'test_telegram', 10, 60_000);
        const user = await this.usersService.findById(id);
        if (!user) {
            throw new common_1.NotFoundException('ไม่พบผู้ใช้ที่ระบุ');
        }
        if (!user.telegramId) {
            throw new common_1.BadRequestException('ผู้ใช้นี้ไม่มี Telegram ID สำหรับการส่งข้อความทดสอบ');
        }
        const result = await this.usersService.sendTestTelegramMessage(user);
        if (!result.success) {
            throw new common_1.BadRequestException(`ส่งข้อความทดสอบไปยัง Telegram ล้มเหลว: ${result.error || 'โปรดตรวจสอบ Telegram ID หรือ Token บอท'}`);
        }
        return {
            success: true,
            message: 'ส่งข้อความทดสอบไปยัง Telegram สำเร็จ',
        };
    }
    async deleteUser(id, req) {
        const actor = req.user?.username || 'admin';
        const ip = (0, bot_defense_1.resolveClientIp)(req);
        const target = await this.usersService.findById(id);
        await this.usersService.deleteUser(id);
        await this.auditService.recordTransactionLog({
            category: 'identity',
            action: 'user_deleted',
            status: 'warning',
            eventId: 4726,
            severity: 'HIGH',
            ipAddress: ip,
            actorUsername: actor,
            targetUsername: target?.username || id,
            message: `ลบบัญชีผู้ใช้ '${target?.username || id}' ออกจากระบบ`,
            triggeredBy: `user:${actor}`,
            details: { username: target?.username || null, userId: id },
        });
        return {
            success: true,
            message: 'ลบผู้ใช้งานออกจากระบบเรียบร้อยแล้ว',
        };
    }
    async getAllRolePermissions() {
        return this.usersService.findAllRolePermissions();
    }
    async updateRolePermissions(roleName, body, req) {
        const actor = req.user?.username || 'admin';
        const ip = (0, bot_defense_1.resolveClientIp)(req);
        const updated = await this.usersService.updateRolePermissions(roleName, body.allowedMenus);
        await this.auditService.recordTransactionLog({
            category: 'system_setting',
            action: 'update_role_permissions',
            status: 'success',
            eventId: 4719,
            severity: 'MEDIUM',
            ipAddress: ip,
            actorUsername: actor,
            targetUsername: roleName,
            message: `ปรับปรุงสิทธิ์เมนูของกลุ่ม '${roleName}'`,
            triggeredBy: `user:${actor}`,
            details: { role: roleName, allowedMenus: updated.allowedMenus },
        });
        return {
            success: true,
            message: 'ปรับปรุงสิทธิ์ของกลุ่มผู้ใช้งานเรียบร้อยแล้ว',
            data: updated,
        };
    }
};
exports.UsersController = UsersController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], UsersController.prototype, "getAllUsers", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], UsersController.prototype, "createUser", null);
__decorate([
    (0, common_1.Put)(':id'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], UsersController.prototype, "updateUser", null);
__decorate([
    (0, common_1.Put)(':id/password-pin'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], UsersController.prototype, "updatePasswordAndPin", null);
__decorate([
    (0, common_1.Post)(':id/test-telegram'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], UsersController.prototype, "testTelegram", null);
__decorate([
    (0, common_1.Delete)(':id'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], UsersController.prototype, "deleteUser", null);
__decorate([
    (0, common_1.Get)('roles'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], UsersController.prototype, "getAllRolePermissions", null);
__decorate([
    (0, common_1.Put)('roles/:roleName'),
    __param(0, (0, common_1.Param)('roleName')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], UsersController.prototype, "updateRolePermissions", null);
exports.UsersController = UsersController = __decorate([
    (0, common_1.Controller)('users'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_guard_1.Roles)('SYSTEM_ADMIN'),
    __metadata("design:paramtypes", [users_service_1.UsersService,
        audit_service_1.AuditService])
], UsersController);
//# sourceMappingURL=users.controller.js.map