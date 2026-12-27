"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthController = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const users_service_1 = require("../users/users.service");
const audit_service_1 = require("../audit/audit.service");
const user_entity_1 = require("../users/user.entity");
const api_security_1 = require("../common/api-security");
const system_setting_entity_1 = require("../backoffice/system-setting.entity");
const jwt_auth_guard_1 = require("./jwt-auth.guard");
const bot_defense_1 = require("./bot-defense");
const bcrypt = __importStar(require("bcryptjs"));
const jwt = __importStar(require("jsonwebtoken"));
let AuthController = class AuthController {
    usersService;
    auditService;
    systemSettingRepo;
    constructor(usersService, auditService, systemSettingRepo) {
        this.usersService = usersService;
        this.auditService = auditService;
        this.systemSettingRepo = systemSettingRepo;
    }
    async getDynamicSetting(key, fallback) {
        const row = await this.systemSettingRepo.findOne({ where: { key } });
        return row && row.value ? row.value : fallback;
    }
    getLoginChallenge(res) {
        res.setHeader('Cache-Control', 'no-store');
        return (0, bot_defense_1.createLoginChallenge)();
    }
    async login(body, req, res) {
        const userAgent = req.headers['user-agent'] || null;
        const { clientIp } = (0, bot_defense_1.evaluateBotDefense)(req, body, res, async (action, ip, details) => {
            await this.auditService.logAction((body?.username || 'anonymous').trim() || 'anonymous', action, 'SecurityBotDefense', null, ip, userAgent, details);
            await this.auditService.recordTransactionLog({
                category: 'security_bot_defense',
                action: action.toLowerCase(),
                status: 'warning',
                ipAddress: ip,
                message: `ระบบป้องกันบอทตรวจพบเหตุการณ์ ${action}`,
                triggeredBy: `ip:${ip}`,
                details: { event_code: action, ...details },
            });
        });
        const ipAddress = clientIp;
        const usernameNormalized = (body.username || '').trim();
        const user = await this.usersService.findByUsername(usernameNormalized);
        const loginMethod = body.loginMethod || 'DB';
        const breakGlassActive = (await this.getDynamicSetting('ciam_break_glass_active', 'false')).toLowerCase() === 'true';
        if (!user) {
            await this.auditService.logAction(usernameNormalized, 'LOGIN_FAILED', 'Auth', null, ipAddress, userAgent, { reason: 'Username not found in database', loginMethod });
            await this.auditService.recordTransactionLog({
                category: 'auth',
                action: 'login_failed',
                status: 'failed',
                eventId: 4625,
                severity: 'MEDIUM',
                ipAddress,
                actorUsername: usernameNormalized || 'anonymous',
                targetUsername: usernameNormalized || null,
                message: `เข้าสู่ระบบล้มเหลว: ไม่พบบัญชีผู้ใช้ '${usernameNormalized || '-'}'`,
                triggeredBy: `user:${usernameNormalized || 'anonymous'}`,
                details: { reason: 'Username not found in database', loginMethod },
            });
            throw new common_1.UnauthorizedException('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
        }
        if (user.status === user_entity_1.UserStatus.SUSPENDED) {
            await this.auditService.logAction(user.username, 'LOGIN_FAILED', 'Auth', user.id, ipAddress, userAgent, { reason: 'Account status is suspended', loginMethod });
            await this.auditService.recordTransactionLog({
                category: 'auth',
                action: 'login_failed',
                status: 'failed',
                eventId: 4625,
                severity: 'MEDIUM',
                ipAddress,
                actorUsername: user.username,
                targetUsername: user.username,
                message: `เข้าสู่ระบบล้มเหลว: บัญชี '${user.username}' ถูกปิดการใช้งาน`,
                triggeredBy: `user:${user.username}`,
                details: { reason: 'Account status is suspended', loginMethod },
            });
            throw new common_1.UnauthorizedException('บัญชีผู้ใช้นี้ถูกปิดการใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
        }
        if (user.status === user_entity_1.UserStatus.LOCKED && user.lockedUntil) {
            const now = new Date();
            if (now < user.lockedUntil) {
                const secondsLeft = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000);
                await this.auditService.logAction(user.username, 'LOGIN_FAILED', 'Auth', user.id, ipAddress, userAgent, { reason: `Account locked (temporary lockout). Seconds left: ${secondsLeft}`, loginMethod });
                await this.auditService.recordTransactionLog({
                    category: 'auth',
                    action: 'login_failed',
                    status: 'failed',
                    eventId: 4625,
                    severity: 'MEDIUM',
                    ipAddress,
                    actorUsername: user.username,
                    targetUsername: user.username,
                    message: `เข้าสู่ระบบล้มเหลว: บัญชี '${user.username}' ถูกล็อคชั่วคราว`,
                    triggeredBy: `user:${user.username}`,
                    details: { reason: 'Account locked', secondsLeft, loginMethod },
                });
                throw new common_1.UnauthorizedException(`บัญชีผู้ใช้นี้ถูกล็อคเนื่องจากใส่รหัสผ่านผิดเกินกำหนด กรุณาลองใหม่ในอีก ${secondsLeft} วินาที`);
            }
            else {
                user.status = user_entity_1.UserStatus.ACTIVE;
                user.failedAttempts = 0;
                user.lockedUntil = null;
            }
        }
        let loginSuccess = false;
        let resolvedGatewayBaseUrl = '';
        if (loginMethod === 'AD') {
            if (!user.isAdAuth) {
                await this.auditService.logAction(user.username, 'LOGIN_FAILED', 'Auth', user.id, ipAddress, userAgent, { reason: 'AD login is not enabled for this user account', loginMethod: 'AD' });
                throw new common_1.UnauthorizedException('บัญชีผู้ใช้นี้ไม่ได้เปิดใช้งาน Active Directory');
            }
            let adError = 'AD authentication failed';
            const rawGateway = await this.getDynamicSetting('ciam_ad_gateway_url', process.env.AD_GATEWAY_URL || 'http://172.18.0.1:3100');
            resolvedGatewayBaseUrl = rawGateway.trim().replace(/\/+$/, '');
            (0, api_security_1.assertSafeOutboundUrl)(resolvedGatewayBaseUrl, { allowInternalHost: true, label: 'AD Gateway URL' });
            const gatewayUrl = resolvedGatewayBaseUrl.endsWith('/api/v2/login')
                ? resolvedGatewayBaseUrl
                : `${resolvedGatewayBaseUrl}/api/v2/login`;
            const appId = process.env.AD_APP_ID || 'ProRegis';
            const secretKey = process.env.AD_SECRET_KEY || 'd69f9e5a88e734c56e2978a63bf720c22635a9c0c32b5e2a2205510657e4e138';
            const now = new Date();
            const tzOffset = 7 * 60 * 60 * 1000;
            const thTime = new Date(now.getTime() + tzOffset);
            const timestamp = thTime.toISOString().split('.')[0] + 'Z';
            const vpsIp = process.env.VPS_IP || '157.173.219.153';
            try {
                const response = await fetch(gatewayUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Forwarded-For': vpsIp,
                        'X-Real-IP': vpsIp,
                    },
                    body: JSON.stringify({
                        app_id: appId,
                        secret_key: secretKey,
                        username: user.username,
                        password: body.passwordPlain,
                        timestamp,
                    }),
                    redirect: 'manual',
                    signal: AbortSignal.timeout(8000),
                });
                if (response.ok) {
                    const data = await response.json();
                    if (data && data.status === 'success') {
                        loginSuccess = true;
                    }
                    else {
                        adError = data?.message || `AD Gateway returned status: ${data?.status || 'failed'}`;
                    }
                }
                else {
                    adError = `AD Gateway HTTP error ${response.status}: ${response.statusText}`;
                }
            }
            catch (err) {
                adError = `AD Gateway connection failed to ${gatewayUrl}: ${err.message}`;
                console.error(`[AD GATEWAY ERROR] URL: ${gatewayUrl}`, err);
            }
            if (!loginSuccess) {
                await this.usersService.recordFailedAttempt(user);
                await this.auditService.logAction(user.username, 'LOGIN_FAILED', 'Auth', user.id, ipAddress, userAgent, { reason: adError, loginMethod: 'AD', failedAttempts: user.failedAttempts });
                await this.auditService.recordTransactionLog({
                    category: 'auth',
                    action: 'login_failed',
                    status: 'failed',
                    eventId: 4625,
                    severity: 'MEDIUM',
                    ipAddress,
                    actorUsername: user.username,
                    targetUsername: user.username,
                    message: `เข้าสู่ระบบ Active Directory ล้มเหลว: '${user.username}'`,
                    triggeredBy: `user:${user.username}`,
                    details: { reason: adError, loginMethod: 'AD', failedAttempts: user.failedAttempts },
                });
                if (user.status === user_entity_1.UserStatus.LOCKED) {
                    await this.auditService.recordTransactionLog({
                        category: 'auth',
                        action: 'account_locked',
                        status: 'warning',
                        eventId: 4740,
                        severity: 'HIGH',
                        ipAddress,
                        actorUsername: user.username,
                        targetUsername: user.username,
                        message: `บัญชี '${user.username}' ถูกล็อคชั่วคราว 15 นาทีเนื่องจากใส่รหัสผ่านผิดเกินกำหนด`,
                        triggeredBy: 'system:lockout',
                        details: { failedAttempts: user.failedAttempts, loginMethod: 'AD' },
                    });
                }
                throw new common_1.UnauthorizedException('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
            }
        }
        else {
            if (user.isAdAuth) {
                await this.auditService.logAction(user.username, 'LOGIN_FAILED', 'Auth', user.id, ipAddress, userAgent, { reason: 'User is configured for AD login but attempted DB login', loginMethod: 'DB' });
                throw new common_1.UnauthorizedException('บัญชีผู้ใช้นี้เข้าสู่ระบบผ่าน Active Directory เท่านั้น กรุณาเลือกวิธีเข้าสู่ระบบเป็น Active Directory');
            }
            const isPasswordCorrect = await bcrypt.compare(body.passwordPlain || '', user.passwordHash);
            let isPinCorrect = false;
            if (!isPasswordCorrect && (0, users_service_1.isPinRoleAllowed)(user.role)) {
                if (user.pinHash) {
                    isPinCorrect = await bcrypt.compare(body.passwordPlain || '', user.pinHash);
                }
                else if (user.pinCode && (0, api_security_1.timingSafeStringEqual)(body.passwordPlain || '', user.pinCode)) {
                    isPinCorrect = true;
                    await this.usersService.migrateLegacyPinToHash(user, user.pinCode).catch(() => { });
                }
            }
            loginSuccess = isPasswordCorrect || isPinCorrect;
            if (!loginSuccess) {
                await this.usersService.recordFailedAttempt(user);
                await this.auditService.logAction(user.username, 'LOGIN_FAILED', 'Auth', user.id, ipAddress, userAgent, { reason: 'DB password or PIN incorrect', loginMethod: 'DB', failedAttempts: user.failedAttempts });
                await this.auditService.recordTransactionLog({
                    category: 'auth',
                    action: 'login_failed',
                    status: 'failed',
                    eventId: 4625,
                    severity: 'MEDIUM',
                    ipAddress,
                    actorUsername: user.username,
                    targetUsername: user.username,
                    message: `เข้าสู่ระบบล้มเหลว (รหัสผ่านหรือ PIN ไม่ถูกต้อง): '${user.username}'`,
                    triggeredBy: `user:${user.username}`,
                    details: { reason: 'DB password or PIN incorrect', loginMethod: 'DB', failedAttempts: user.failedAttempts },
                });
                if (user.status === user_entity_1.UserStatus.LOCKED) {
                    await this.auditService.recordTransactionLog({
                        category: 'auth',
                        action: 'account_locked',
                        status: 'warning',
                        eventId: 4740,
                        severity: 'HIGH',
                        ipAddress,
                        actorUsername: user.username,
                        targetUsername: user.username,
                        message: `บัญชี '${user.username}' ถูกล็อคชั่วคราว 15 นาทีเนื่องจากใส่รหัสผ่านผิดเกินกำหนด`,
                        triggeredBy: 'system:lockout',
                        details: { failedAttempts: user.failedAttempts, loginMethod: 'DB' },
                    });
                }
                throw new common_1.UnauthorizedException('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
            }
        }
        await this.usersService.recordSuccessfulLogin(user);
        (0, jwt_auth_guard_1.clearUserSessionRevocation)(user.username);
        const ttlMinutes = parseInt(await this.getDynamicSetting('ciam_session_ttl_minutes', '480'), 10) || 480;
        const expiresInSeconds = Math.max(60, ttlMinutes * 60);
        const payload = {
            id: user.id,
            username: user.username,
            role: user.role,
        };
        const secret = process.env.JWT_SECRET || 'WindowAsiaJWTSecretKey2026';
        const token = jwt.sign(payload, secret, { expiresIn: expiresInSeconds });
        const decodedToken = jwt.decode(token);
        (0, jwt_auth_guard_1.touchUserSessionActivity)((0, jwt_auth_guard_1.buildSessionKey)(user.username, decodedToken?.iat));
        await this.auditService.logAction(user.username, 'LOGIN_SUCCESS', 'Auth', user.id, ipAddress, userAgent, { loginMethod, breakGlassActive });
        await this.auditService.recordTransactionLog({
            category: 'auth',
            action: loginMethod === 'AD' ? 'ad_login_success' : 'local_login_success',
            status: 'success',
            eventId: 4624,
            severity: 'INFO',
            ipAddress,
            actorUsername: user.username,
            targetUsername: user.username,
            message: `เข้าสู่ระบบสำเร็จ (${loginMethod === 'AD' ? 'Active Directory' : 'Local DB'}): '${user.username}'`,
            triggeredBy: `user:${user.username}`,
            details: { loginMethod, breakGlassActive, role: user.role },
        });
        if (breakGlassActive) {
            await this.auditService.recordTransactionLog({
                category: 'security_break_glass',
                action: 'fallback_ad_login',
                status: 'success',
                ipAddress,
                message: `เข้าสู่ระบบผ่าน AD Gateway สำรองในช่วง Break-Glass: '${user.username}'`,
                triggeredBy: `user:${user.username}`,
                details: {
                    event_code: 'BG-02',
                    username: user.username,
                    gateway: resolvedGatewayBaseUrl || 'local_db',
                    login_method: loginMethod,
                    ip: ipAddress,
                },
            });
        }
        let mustChangePassword = false;
        let daysLeft = 90;
        if (!user.isAdAuth) {
            const expCheck = (0, users_service_1.isPasswordExpired)(user.passwordChangedAt, user.createdAt);
            daysLeft = expCheck.daysLeft;
            mustChangePassword = Boolean(user.mustChangePassword || expCheck.isExpired);
        }
        const allowedMenus = await this.usersService.findAllowedMenusByRole(user.role);
        return {
            success: true,
            token,
            user: {
                username: user.username,
                role: user.role,
                allowedMenus,
                mustChangePassword,
                daysLeft,
                isAdAuth: user.isAdAuth,
            },
        };
    }
    async changeLocalPassword(body, req) {
        const username = req.user?.username;
        if (!username) {
            throw new common_1.UnauthorizedException('ไม่พบข้อมูลผู้ใช้จาก Token');
        }
        const user = await this.usersService.findByUsername(username);
        if (!user) {
            throw new common_1.UnauthorizedException('ไม่พบบัญชีผู้ใช้ในระบบ');
        }
        if (user.isAdAuth) {
            throw new common_1.BadRequestException('บัญชี Active Directory ต้องเปลี่ยนรหัสผ่านผ่านระบบส่วนกลางหรือ AD Domain');
        }
        const oldPassword = body.oldPassword || '';
        const newPassword = body.newPassword || '';
        if (!oldPassword) {
            throw new common_1.BadRequestException('กรุณาระบุรหัสผ่านเดิม');
        }
        const isMatch = await bcrypt.compare(oldPassword, user.passwordHash);
        if (!isMatch) {
            throw new common_1.BadRequestException('รหัสผ่านเดิมไม่ถูกต้อง');
        }
        const complexityError = (0, users_service_1.validatePasswordComplexity)(newPassword, user.username);
        if (complexityError) {
            throw new common_1.BadRequestException(complexityError);
        }
        await this.usersService.updateUserPasswordAndPin(user.id, newPassword);
        const ipAddress = (0, bot_defense_1.resolveClientIp)(req);
        await this.auditService.recordTransactionLog({
            category: 'ciam_sso',
            action: 'local_password_rotated',
            status: 'success',
            ipAddress,
            message: `เปลี่ยนรหัสผ่านบัญชีท้องถิ่นสำเร็จ: ผู้ใช้ '${user.username}' (อายุ 90 วัน)`,
            triggeredBy: `user:${user.username}`,
            details: {
                username: user.username,
                rotation_cycle_days: 90,
            },
        });
        return {
            success: true,
            status: 'SUCCESS',
            message: 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว (มีอายุ 90 วัน)',
        };
    }
    async pingSession() {
        return {
            status: 'ok',
            idle_timeout_minutes: (0, jwt_auth_guard_1.getIdleTimeoutMinutes)(),
            server_time: new Date().toISOString(),
        };
    }
    async logout(body, req) {
        const ipAddress = (0, bot_defense_1.resolveClientIp)(req);
        const authHeader = req.headers.authorization;
        let username = 'unknown';
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.split(' ')[1];
            try {
                const secret = process.env.JWT_SECRET || 'WindowAsiaJWTSecretKey2026';
                const decoded = jwt.verify(token, secret, { ignoreExpiration: true });
                if (decoded?.username) {
                    username = String(decoded.username);
                    (0, jwt_auth_guard_1.clearUserSessionActivity)((0, jwt_auth_guard_1.buildSessionKey)(username, decoded.iat));
                }
            }
            catch {
            }
        }
        if (body?.reason === 'idle_timeout') {
            const idleMinutes = parseInt(await this.getDynamicSetting('ciam_idle_timeout_minutes', String((0, jwt_auth_guard_1.getIdleTimeoutMinutes)())), 10) || (0, jwt_auth_guard_1.getIdleTimeoutMinutes)();
            await this.auditService.recordTransactionLog({
                category: 'ciam_sso',
                action: 'session_idle_timeout',
                status: 'info',
                eventId: 4647,
                severity: 'LOW',
                ipAddress,
                actorUsername: username,
                targetUsername: username,
                message: `ระบบตัดเซสชันและออกจากระบบอัตโนมัติเนื่องจากไม่มีการใช้งานเกิน ${idleMinutes} นาที (Idle Timeout)`,
                triggeredBy: 'system:idle_timeout',
                details: {
                    event_code: 'TO-01',
                    idle_minutes: idleMinutes,
                    user: username,
                },
            });
        }
        else if (username && username !== 'unknown') {
            await this.auditService.recordTransactionLog({
                category: 'auth',
                action: 'manual_logout',
                status: 'info',
                eventId: 4634,
                severity: 'INFO',
                ipAddress,
                actorUsername: username,
                targetUsername: username,
                message: `ออกจากระบบ (Manual Logout): '${username}'`,
                triggeredBy: `user:${username}`,
                details: { reason: body?.reason || 'manual' },
            });
        }
        return { status: 'ok', message: 'Logged out successfully' };
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, common_1.Get)('login-challenge'),
    __param(0, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "getLoginChallenge", null);
__decorate([
    (0, common_1.Post)('login'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "login", null);
__decorate([
    (0, common_1.Post)(['local/change-password', 'change-password']),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "changeLocalPassword", null);
__decorate([
    (0, common_1.Post)('session/ping'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "pingSession", null);
__decorate([
    (0, common_1.Post)('logout'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
exports.AuthController = AuthController = __decorate([
    (0, common_1.Controller)(['auth', 'api/auth', 'v1/auth', 'api/v1/auth']),
    __param(2, (0, typeorm_1.InjectRepository)(system_setting_entity_1.SystemSetting)),
    __metadata("design:paramtypes", [users_service_1.UsersService,
        audit_service_1.AuditService,
        typeorm_2.Repository])
], AuthController);
//# sourceMappingURL=auth.controller.js.map