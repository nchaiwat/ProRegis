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
var CiamService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CiamService = exports.ALLOWED_CIAM_IPS = exports.CIAM_FRAMEWORK_VERSION = exports.sanitizeContextForPrivacy = exports.ZERO_TRAINING_PRIVACY_HEADERS = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const system_setting_entity_1 = require("../backoffice/system-setting.entity");
const user_entity_1 = require("../users/user.entity");
const registration_entity_1 = require("../registration/registration.entity");
const production_order_entity_1 = require("../production-order/production-order.entity");
const users_service_1 = require("../users/users.service");
const audit_service_1 = require("../audit/audit.service");
const event_taxonomy_1 = require("../audit/event-taxonomy");
const telegram_service_1 = require("../telegram/telegram.service");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const crypto = __importStar(require("crypto"));
const bcrypt = __importStar(require("bcryptjs"));
const jwt = __importStar(require("jsonwebtoken"));
const privacy_dlp_1 = require("./privacy-dlp");
Object.defineProperty(exports, "ZERO_TRAINING_PRIVACY_HEADERS", { enumerable: true, get: function () { return privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS; } });
Object.defineProperty(exports, "sanitizeContextForPrivacy", { enumerable: true, get: function () { return privacy_dlp_1.sanitizeContextForPrivacy; } });
const ai_tools_service_1 = require("./ai-tools.service");
const api_security_1 = require("../common/api-security");
const PROTECTED_ADMIN_ACCOUNTS = new Set([
    'admin',
    'superadmin',
    'emergency_admin',
    'local_admin',
]);
exports.CIAM_FRAMEWORK_VERSION = '2.20.0';
exports.ALLOWED_CIAM_IPS = new Set([
    '157.173.219.153',
    '127.0.0.1',
    'localhost',
    '::1',
    '172.18.0.1',
    '49.231.185.245',
    '58.8.190.63',
]);
let CiamService = CiamService_1 = class CiamService {
    systemSettingRepo;
    userRepo;
    registrationRepo;
    productionOrderRepo;
    usersService;
    auditService;
    telegramService;
    aiToolsService;
    logger = new common_1.Logger(CiamService_1.name);
    settingsCache = new Map();
    pkceStore = new Map();
    heartbeatTimer = null;
    pendingCommandResults = [];
    forceFullSyncNext = false;
    heartbeatCycleCount = 0;
    serviceStartedAt = new Date();
    logShipCircuitOpenUntil = 0;
    logShipRateTimestamps = [];
    lastHeartbeatStatus = {
        online: false,
        lastSyncAt: null,
        serverTime: null,
        message: 'รอการซิงก์รอบแรก',
    };
    constructor(systemSettingRepo, userRepo, registrationRepo, productionOrderRepo, usersService, auditService, telegramService, aiToolsService) {
        this.systemSettingRepo = systemSettingRepo;
        this.userRepo = userRepo;
        this.registrationRepo = registrationRepo;
        this.productionOrderRepo = productionOrderRepo;
        this.usersService = usersService;
        this.auditService = auditService;
        this.telegramService = telegramService;
        this.aiToolsService = aiToolsService;
    }
    async onModuleInit() {
        (0, jwt_auth_guard_1.setIdleTimeoutAuditHandler)(async ({ username, ipAddress, idleMinutes }) => {
            await this.auditService.recordTransactionLog({
                category: 'ciam_sso',
                action: 'session_idle_timeout',
                status: 'info',
                ipAddress,
                message: `ระบบตัดเซสชันและออกจากระบบอัตโนมัติเนื่องจากไม่มีการใช้งานเกิน ${idleMinutes} นาที (Idle Timeout)`,
                triggeredBy: 'system:idle_timeout',
                details: {
                    event_code: 'TO-01',
                    idle_minutes: idleMinutes,
                    user: username,
                },
            });
        });
        await this.seedCiamAndAiSettings();
        await this.refreshCache();
        (0, audit_service_1.setTransactionLogShipper)((log) => {
            void this.shipTransactionLogBestEffort(log);
        });
        this.startHeartbeatWorker();
    }
    onModuleDestroy() {
        (0, audit_service_1.setTransactionLogShipper)(null);
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
    }
    async seedCiamAndAiSettings() {
        const defaultGateway = (process.env.AD_GATEWAY_URL || 'http://172.18.0.1:3100').replace(/\/api\/v2\/login\/?$/, '');
        const seeds = [
            {
                key: 'ciam_base_url',
                value: 'https://ciam.windowasia.com',
                description: 'URL หลักของ Central IAM Engine (ห้ามมี / ต่อท้าย)',
                category: 'central_iam',
                dataType: 'string',
            },
            {
                key: 'ciam_client_id',
                value: 'proregis-spoke-client',
                description: 'Client ID ที่ลงทะเบียนไว้ในหน้า Central IAM Portal',
                category: 'central_iam',
                dataType: 'string',
            },
            {
                key: 'ciam_client_secret',
                value: 'sec_proregis_oauth_secret_2026',
                description: 'รหัสลับเฉพาะของระบบลูก (OIDC Client Secret)',
                category: 'central_iam',
                dataType: 'encrypted',
            },
            {
                key: 'ciam_m2m_key',
                value: 'sec_proregis_mgmt_2026',
                description: 'M2M Management API Key สำหรับ Directory Sync & Heartbeat',
                category: 'central_iam',
                dataType: 'encrypted',
            },
            {
                key: 'ciam_sso_enabled',
                value: 'true',
                description: 'สวิตช์หลักเปิด/ปิดการเข้าใช้งานด้วย Central IAM SSO',
                category: 'central_iam',
                dataType: 'boolean',
            },
            {
                key: 'ciam_break_glass_active',
                value: 'false',
                description: 'โหมดปลดระบบฉุกเฉิน (สลับไปล็อกอินตรงด้วย AD Gateway หรือ DB)',
                category: 'central_iam',
                dataType: 'boolean',
            },
            {
                key: 'ciam_ad_gateway_url',
                value: defaultGateway,
                description: 'URL เซิร์ฟเวอร์ AD Gateway ภายในองค์กร',
                category: 'central_iam',
                dataType: 'string',
            },
            {
                key: 'ciam_auto_provision_group',
                value: user_entity_1.UserRole.IMAGE_EDITOR,
                description: 'กลุ่มสิทธิ์เริ่มต้นสำหรับพนักงานใหม่ที่ล็อกอินผ่าน SSO ครั้งแรก (สิทธิ์น้อยที่สุด)',
                category: 'central_iam',
                dataType: 'string',
            },
            {
                key: 'ciam_session_ttl_minutes',
                value: '480',
                description: 'อายุ Access Token ของระบบลูก (นาที)',
                category: 'central_iam',
                dataType: 'integer',
            },
            {
                key: 'ciam_idle_timeout_minutes',
                value: '30',
                description: 'ระยะเวลาที่อนุญาตให้ผู้ใช้ไม่มีการใช้งานก่อนตัดเซสชันอัตโนมัติ (นาที)',
                category: 'central_iam',
                dataType: 'integer',
            },
            {
                key: 'ciam_idle_warning_seconds',
                value: '60',
                description: 'ระยะเวลานับถอยหลังแจ้งเตือนก่อนตัดเซสชันอัตโนมัติ (วินาที)',
                category: 'central_iam',
                dataType: 'integer',
            },
            {
                key: 'ciam_log_shipping_enabled',
                value: 'true',
                description: 'เปิด/ปิดการส่งต่อ Security Logs ไปยัง Central IAM อัตโนมัติ (v2.20.0)',
                category: 'central_iam',
                dataType: 'boolean',
            },
            {
                key: 'ai_copilot_enabled',
                value: 'false',
                description: 'สวิตช์หลักเปิด/ปิดการแสดงผลหน้า Chat หรือ Floating Widget ประจำระบบหลังบ้าน',
                category: 'ai_copilot',
                dataType: 'boolean',
            },
            {
                key: 'ai_provider',
                value: 'google',
                description: 'ผู้ให้บริการ AI: google, openai, anthropic, ollama, custom',
                category: 'ai_copilot',
                dataType: 'string',
            },
            {
                key: 'ai_model',
                value: 'gemini-1.5-flash',
                description: 'รหัสโมเดล เช่น gemini-1.5-flash, gpt-4o-mini, claude-3-5-sonnet',
                category: 'ai_copilot',
                dataType: 'string',
            },
            {
                key: 'ai_api_key',
                value: '',
                description: 'API Key ของผู้ให้บริการ AI (Masked เสมอเมื่อส่งออก)',
                category: 'ai_copilot',
                dataType: 'encrypted',
            },
            {
                key: 'ai_base_url',
                value: '',
                description: 'Endpoint URL กำหนดเอง (กรณีใช้ Ollama หรือ Private LLM Proxy)',
                category: 'ai_copilot',
                dataType: 'string',
            },
            {
                key: 'ai_system_prompt',
                value: 'คุณคือผู้ช่วย AI ประจำระบบหลังบ้าน ProRegis (ระบบจัดการรับประกันสินค้า บริษัท วินโดว์ เอเชีย จำกัด (มหาชน)) ช่วยผู้ดูแลระบบตรวจสอบสถิติการลงทะเบียนรับประกัน, ข้อมูลใบสั่งผลิต SAP, และการจัดการ QR Code อย่างถูกต้องและปลอดภัย',
                description: 'ข้อความกำกับบทบาท หน้าที่ และข้อจำกัดความปลอดภัยของ AI ประจำระบบ',
                category: 'ai_copilot',
                dataType: 'string',
            },
            {
                key: 'ai_allow_mcp_tools',
                value: 'true',
                description: 'สวิตช์อนุญาตให้ AI เรียกใช้งาน Central IAM และ Spoke MCP Tools',
                category: 'ai_copilot',
                dataType: 'boolean',
            },
        ];
        for (const s of seeds) {
            try {
                const existing = await this.systemSettingRepo.findOne({ where: { key: s.key } });
                if (!existing) {
                    await this.systemSettingRepo.save(this.systemSettingRepo.create(s));
                    this.logger.log(`[CIAM SEED] Seeded setting: ${s.key}`);
                }
                else if (!existing.category || existing.category === 'general') {
                    existing.category = s.category;
                    existing.description = existing.description || s.description;
                    existing.dataType = existing.dataType || s.dataType;
                    await this.systemSettingRepo.save(existing);
                }
            }
            catch (err) {
                this.logger.warn(`[CIAM SEED] Could not seed ${s.key}: ${err.message}`);
            }
        }
    }
    async refreshCache() {
        const all = await this.systemSettingRepo.find();
        this.settingsCache.clear();
        for (const item of all) {
            this.settingsCache.set(item.key, {
                value: item.value ?? '',
                updatedAt: item.updatedAt,
            });
        }
        const idleRaw = this.settingsCache.get('ciam_idle_timeout_minutes')?.value;
        const idleParsed = parseInt(idleRaw || '30', 10);
        (0, jwt_auth_guard_1.setIdleTimeoutMinutes)(Number.isFinite(idleParsed) ? idleParsed : 30);
    }
    async getSetting(key, fallback = '') {
        if (!this.settingsCache.has(key)) {
            const row = await this.systemSettingRepo.findOne({ where: { key } });
            if (row) {
                this.settingsCache.set(key, { value: row.value ?? '', updatedAt: row.updatedAt });
                return row.value ?? fallback;
            }
            return fallback;
        }
        return this.settingsCache.get(key)?.value ?? fallback;
    }
    async setSetting(key, value, meta) {
        let row = await this.systemSettingRepo.findOne({ where: { key } });
        if (!row) {
            row = this.systemSettingRepo.create({
                key,
                value,
                description: meta?.description ?? null,
                category: meta?.category ?? 'central_iam',
                dataType: meta?.dataType ?? 'string',
            });
        }
        else {
            row.value = value;
            if (meta?.category)
                row.category = meta.category;
            if (meta?.dataType)
                row.dataType = meta.dataType;
            if (meta?.description)
                row.description = meta.description;
        }
        const saved = await this.systemSettingRepo.save(row);
        this.settingsCache.set(key, { value: saved.value ?? '', updatedAt: saved.updatedAt });
    }
    maskSecret(secret) {
        if (!secret)
            return '';
        if (secret.length <= 8)
            return '****';
        return `${secret.slice(0, 4)}_****_${secret.slice(-4)}`;
    }
    maskAiKey(key) {
        if (!key)
            return '';
        if (key.length <= 10)
            return '****';
        return `${key.slice(0, 6)}...${key.slice(-4)}`;
    }
    resolveUserRole(groupName) {
        if (!groupName)
            return user_entity_1.UserRole.IMAGE_EDITOR;
        const upper = groupName.trim().toUpperCase().replace(/\s+/g, '_');
        if (upper === user_entity_1.UserRole.SYSTEM_ADMIN || upper === 'ADMIN' || upper === 'SUPER_ADMIN') {
            return user_entity_1.UserRole.SYSTEM_ADMIN;
        }
        if (upper === user_entity_1.UserRole.CRM_MANAGER || upper.includes('CRM')) {
            return user_entity_1.UserRole.CRM_MANAGER;
        }
        if (upper === user_entity_1.UserRole.QR_GENERATOR || upper.includes('QR') || upper.includes('FACTORY') || upper.includes('PD')) {
            return user_entity_1.UserRole.QR_GENERATOR;
        }
        if (upper === user_entity_1.UserRole.IMAGE_EDITOR || upper.includes('IMAGE') || upper.includes('VIEWER') || upper.includes('STAFF')) {
            return user_entity_1.UserRole.IMAGE_EDITOR;
        }
        return user_entity_1.UserRole.IMAGE_EDITOR;
    }
    async getCiamSettings() {
        await this.refreshCache();
        const baseUrl = (await this.getSetting('ciam_base_url', 'https://ciam.windowasia.com')).replace(/\/+$/, '');
        const clientId = await this.getSetting('ciam_client_id', 'proregis-spoke-client');
        const clientSecret = await this.getSetting('ciam_client_secret', 'sec_proregis_oauth_secret_2026');
        const m2mKey = await this.getSetting('ciam_m2m_key', 'sec_proregis_mgmt_2026');
        const ssoEnabled = (await this.getSetting('ciam_sso_enabled', 'true')).toLowerCase() === 'true';
        const breakGlassActive = (await this.getSetting('ciam_break_glass_active', 'false')).toLowerCase() === 'true';
        const adGatewayUrl = await this.getSetting('ciam_ad_gateway_url', 'http://172.18.0.1:3100');
        const autoProvisionGroup = await this.getSetting('ciam_auto_provision_group', user_entity_1.UserRole.IMAGE_EDITOR);
        const sessionTtlMinutes = parseInt(await this.getSetting('ciam_session_ttl_minutes', '480'), 10) || 480;
        const idleTimeoutMinutes = parseInt(await this.getSetting('ciam_idle_timeout_minutes', '30'), 10) || 30;
        const idleWarningSeconds = parseInt(await this.getSetting('ciam_idle_warning_seconds', '60'), 10) || 60;
        const logShippingEnabled = (await this.getSetting('ciam_log_shipping_enabled', 'true')).toLowerCase() === 'true';
        const updatedAt = this.settingsCache.get('ciam_base_url')?.updatedAt?.toISOString() || new Date().toISOString();
        return {
            status: 'success',
            settings: {
                ciam_base_url: baseUrl,
                ciam_client_id: clientId,
                ciam_client_secret_masked: this.maskSecret(clientSecret),
                ciam_m2m_key_masked: this.maskSecret(m2mKey),
                ciam_sso_enabled: ssoEnabled,
                ciam_break_glass_active: breakGlassActive,
                ciam_ad_gateway_url: adGatewayUrl,
                ciam_auto_provision_group: autoProvisionGroup,
                ciam_session_ttl_minutes: sessionTtlMinutes,
                ciam_idle_timeout_minutes: idleTimeoutMinutes,
                ciam_idle_warning_seconds: idleWarningSeconds,
                ciam_log_shipping_enabled: logShippingEnabled,
                updated_at: updatedAt,
                agent_status: this.lastHeartbeatStatus,
            },
        };
    }
    async updateCiamSettings(body, actorUsername, ipAddress) {
        const changedFields = [];
        if (body.ciam_base_url !== undefined) {
            const cleanUrl = String(body.ciam_base_url).trim().replace(/\/+$/, '');
            if (cleanUrl) {
                (0, api_security_1.assertSafeOutboundUrl)(cleanUrl, {
                    allowInternalHost: false,
                    requireHttpsInProd: true,
                    label: 'Central IAM Base URL',
                });
            }
            const current = await this.getSetting('ciam_base_url');
            if (cleanUrl !== current) {
                await this.setSetting('ciam_base_url', cleanUrl, { category: 'central_iam', dataType: 'string' });
                changedFields.push('ciam_base_url');
            }
        }
        if (body.ciam_client_id !== undefined) {
            const val = String(body.ciam_client_id).trim();
            const current = await this.getSetting('ciam_client_id');
            if (val !== current) {
                await this.setSetting('ciam_client_id', val, { category: 'central_iam', dataType: 'string' });
                changedFields.push('ciam_client_id');
            }
        }
        if (body.ciam_client_secret !== undefined &&
            body.ciam_client_secret.trim() !== '' &&
            !body.ciam_client_secret.includes('****')) {
            await this.setSetting('ciam_client_secret', body.ciam_client_secret.trim(), {
                category: 'central_iam',
                dataType: 'encrypted',
            });
            changedFields.push('ciam_client_secret');
        }
        if (body.ciam_m2m_key !== undefined &&
            body.ciam_m2m_key.trim() !== '' &&
            !body.ciam_m2m_key.includes('****')) {
            await this.setSetting('ciam_m2m_key', body.ciam_m2m_key.trim(), {
                category: 'central_iam',
                dataType: 'encrypted',
            });
            changedFields.push('ciam_m2m_key');
        }
        if (body.ciam_sso_enabled !== undefined) {
            const val = String(body.ciam_sso_enabled).toLowerCase() === 'true' ? 'true' : 'false';
            const current = await this.getSetting('ciam_sso_enabled');
            if (val !== current) {
                await this.setSetting('ciam_sso_enabled', val, { category: 'central_iam', dataType: 'boolean' });
                changedFields.push('ciam_sso_enabled');
            }
        }
        if (body.ciam_ad_gateway_url !== undefined) {
            const val = String(body.ciam_ad_gateway_url).trim();
            if (val) {
                (0, api_security_1.assertSafeOutboundUrl)(val, { allowInternalHost: true, label: 'AD Gateway URL' });
            }
            const current = await this.getSetting('ciam_ad_gateway_url');
            if (val !== current) {
                await this.setSetting('ciam_ad_gateway_url', val, { category: 'central_iam', dataType: 'string' });
                changedFields.push('ciam_ad_gateway_url');
            }
        }
        if (body.ciam_auto_provision_group !== undefined) {
            const val = String(body.ciam_auto_provision_group).trim();
            const current = await this.getSetting('ciam_auto_provision_group');
            if (val !== current) {
                await this.setSetting('ciam_auto_provision_group', val, { category: 'central_iam', dataType: 'string' });
                changedFields.push('ciam_auto_provision_group');
            }
        }
        if (body.ciam_session_ttl_minutes !== undefined) {
            const val = String(parseInt(String(body.ciam_session_ttl_minutes), 10) || 480);
            const current = await this.getSetting('ciam_session_ttl_minutes');
            if (val !== current) {
                await this.setSetting('ciam_session_ttl_minutes', val, { category: 'central_iam', dataType: 'integer' });
                changedFields.push('ciam_session_ttl_minutes');
            }
        }
        if (body.ciam_idle_timeout_minutes !== undefined) {
            const rawIdle = parseInt(String(body.ciam_idle_timeout_minutes), 10);
            const clampedIdle = Number.isFinite(rawIdle) ? Math.min(1440, Math.max(1, rawIdle)) : 30;
            const val = String(clampedIdle);
            const current = await this.getSetting('ciam_idle_timeout_minutes');
            if (val !== current) {
                await this.setSetting('ciam_idle_timeout_minutes', val, {
                    category: 'central_iam',
                    dataType: 'integer',
                });
                changedFields.push('ciam_idle_timeout_minutes');
            }
            (0, jwt_auth_guard_1.setIdleTimeoutMinutes)(clampedIdle);
        }
        if (body.ciam_idle_warning_seconds !== undefined) {
            const rawWarn = parseInt(String(body.ciam_idle_warning_seconds), 10);
            const clampedWarn = Number.isFinite(rawWarn) ? Math.min(300, Math.max(10, rawWarn)) : 60;
            const val = String(clampedWarn);
            const current = await this.getSetting('ciam_idle_warning_seconds');
            if (val !== current) {
                await this.setSetting('ciam_idle_warning_seconds', val, {
                    category: 'central_iam',
                    dataType: 'integer',
                });
                changedFields.push('ciam_idle_warning_seconds');
            }
        }
        if (body.ciam_log_shipping_enabled !== undefined) {
            const val = String(body.ciam_log_shipping_enabled).toLowerCase() === 'true' ? 'true' : 'false';
            const current = await this.getSetting('ciam_log_shipping_enabled', 'true');
            if (val !== current) {
                await this.setSetting('ciam_log_shipping_enabled', val, {
                    category: 'central_iam',
                    dataType: 'boolean',
                });
                changedFields.push('ciam_log_shipping_enabled');
            }
        }
        await this.refreshCache();
        await this.auditService.recordTransactionLog({
            category: 'system_setting',
            action: 'update_ciam_settings',
            status: 'success',
            ipAddress,
            message: 'แก้ไขการตั้งค่าระบบ Central IAM SSO',
            triggeredBy: `user:${actorUsername}`,
            details: {
                event_code: 'CFG-01',
                changed_fields: changedFields,
                ip: ipAddress,
            },
        });
        await this.auditService.logAction(actorUsername, 'UPDATE_CIAM_SETTINGS', 'SystemSetting', 'central_iam', ipAddress, null, { changed_fields: changedFields });
        return this.getCiamSettings();
    }
    async testCiamConnection(overrideBaseUrl) {
        const baseUrl = (overrideBaseUrl || (await this.getSetting('ciam_base_url', 'https://ciam.windowasia.com')))
            .trim()
            .replace(/\/+$/, '');
        (0, api_security_1.assertSafeOutboundUrl)(baseUrl, {
            allowInternalHost: false,
            requireHttpsInProd: true,
            label: 'Central IAM Base URL',
        });
        const startTime = Date.now();
        const discoveryUrl = `${baseUrl}/.well-known/openid-configuration`;
        try {
            const res = await fetch(discoveryUrl, {
                method: 'GET',
                headers: { Accept: 'application/json' },
                redirect: 'manual',
                signal: AbortSignal.timeout(3000),
            });
            const latencyMs = Date.now() - startTime;
            if (!res.ok) {
                return {
                    status: 'disconnected',
                    latency_ms: latencyMs,
                    ciam_issuer: baseUrl,
                    jwks_uri: `${baseUrl}/.well-known/jwks.json`,
                    keys_found: 0,
                    key_id: null,
                    message: `เซิร์ฟเวอร์ตอบกลับด้วยสถานะ HTTP ${res.status}`,
                };
            }
            const discovery = await res.json().catch(() => ({}));
            const jwksUri = discovery.jwks_uri || `${baseUrl}/.well-known/jwks.json`;
            (0, api_security_1.assertSafeOutboundUrl)(jwksUri, {
                allowInternalHost: false,
                requireHttpsInProd: true,
                label: 'JWKS URI',
            });
            let keysFound = 0;
            let keyId = null;
            try {
                const jwksRes = await fetch(jwksUri, {
                    method: 'GET',
                    headers: { Accept: 'application/json' },
                    redirect: 'manual',
                    signal: AbortSignal.timeout(3000),
                });
                if (jwksRes.ok) {
                    const jwksData = await jwksRes.json().catch(() => ({}));
                    if (Array.isArray(jwksData.keys)) {
                        keysFound = jwksData.keys.length;
                        keyId = jwksData.keys[0]?.kid || null;
                    }
                }
            }
            catch { }
            this.lastHeartbeatStatus.online = true;
            return {
                status: 'connected',
                latency_ms: latencyMs,
                ciam_issuer: discovery.issuer || baseUrl,
                jwks_uri: jwksUri,
                keys_found: keysFound,
                key_id: keyId || 'ciam-key-2026-01',
                message: 'สามารถเชื่อมต่อไปยัง Window Asia Central IAM ได้อย่างสมบูรณ์',
            };
        }
        catch (err) {
            const latencyMs = Date.now() - startTime;
            return {
                status: 'disconnected',
                latency_ms: latencyMs,
                ciam_issuer: baseUrl,
                jwks_uri: `${baseUrl}/.well-known/jwks.json`,
                keys_found: 0,
                key_id: null,
                message: `ไม่สามารถเชื่อมต่อไปยัง ${baseUrl} ได้ (${err.message || 'Timeout / Network Unreachable'})`,
            };
        }
    }
    async getSsoConfig() {
        const ssoEnabled = (await this.getSetting('ciam_sso_enabled', 'true')).toLowerCase() === 'true';
        const breakGlassActive = (await this.getSetting('ciam_break_glass_active', 'false')).toLowerCase() === 'true';
        const baseUrl = (await this.getSetting('ciam_base_url', 'https://ciam.windowasia.com')).replace(/\/+$/, '');
        const clientId = await this.getSetting('ciam_client_id', 'proregis-spoke-client');
        const idleTimeoutMinutes = parseInt(await this.getSetting('ciam_idle_timeout_minutes', '30'), 10) || 30;
        const idleWarningSeconds = parseInt(await this.getSetting('ciam_idle_warning_seconds', '60'), 10) || 60;
        const sessionTtlMinutes = parseInt(await this.getSetting('ciam_session_ttl_minutes', '480'), 10) || 480;
        return {
            sso_enabled: ssoEnabled,
            break_glass_active: breakGlassActive,
            ciam_base_url: baseUrl,
            client_id: clientId,
            framework_version: exports.CIAM_FRAMEWORK_VERSION,
            idle_timeout_minutes: idleTimeoutMinutes,
            idle_warning_seconds: idleWarningSeconds,
            session_ttl_minutes: sessionTtlMinutes,
            login_button_label: 'เข้าสู่ระบบด้วย Central IAM (SSO)',
            fallback_ad_available: true,
        };
    }
    base64UrlEncode(buf) {
        return buf
            .toString('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
    }
    cleanupExpiredPkce() {
        const now = Date.now();
        for (const [state, entry] of this.pkceStore.entries()) {
            if (now - entry.createdAt > 10 * 60 * 1000) {
                this.pkceStore.delete(state);
            }
        }
    }
    async createAuthorizeUrl(redirectUri, options) {
        const ssoEnabled = (await this.getSetting('ciam_sso_enabled', 'true')).toLowerCase() === 'true';
        const breakGlassActive = (await this.getSetting('ciam_break_glass_active', 'false')).toLowerCase() === 'true';
        if (!ssoEnabled || breakGlassActive) {
            throw new common_1.ServiceUnavailableException('ระบบ Single Sign-On ปิดใช้งานชั่วคราว หรืออยู่ในโหมดฉุกเฉิน (Break-Glass Active) กรุณาเข้าสู่ระบบด้วยรหัสผ่านปกติ');
        }
        const baseUrl = (await this.getSetting('ciam_base_url', 'https://ciam.windowasia.com')).replace(/\/+$/, '');
        const clientId = await this.getSetting('ciam_client_id', 'proregis-spoke-client');
        const codeVerifier = this.base64UrlEncode(crypto.randomBytes(48));
        const codeChallenge = this.base64UrlEncode(crypto.createHash('sha256').update(codeVerifier).digest());
        const state = `state_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
        this.cleanupExpiredPkce();
        this.pkceStore.set(state, { verifier: codeVerifier, createdAt: Date.now() });
        const params = new URLSearchParams({
            response_type: 'code',
            client_id: clientId,
            redirect_uri: redirectUri,
            scope: 'openid profile email',
            state,
            code_challenge: codeChallenge,
            code_challenge_method: 'S256',
        });
        if (options?.prompt && options.prompt.trim()) {
            params.set('prompt', options.prompt.trim());
        }
        if (options?.reason && options.reason.trim()) {
            params.set('reason', options.reason.trim());
        }
        return {
            authorize_url: `${baseUrl}/oauth/authorize?${params.toString()}`,
            code_verifier: codeVerifier,
            state,
        };
    }
    async handleSsoCallback(payload, ipAddress, userAgent) {
        const startTime = Date.now();
        const ssoEnabled = (await this.getSetting('ciam_sso_enabled', 'true')).toLowerCase() === 'true';
        const breakGlassActive = (await this.getSetting('ciam_break_glass_active', 'false')).toLowerCase() === 'true';
        const baseUrl = (await this.getSetting('ciam_base_url', 'https://ciam.windowasia.com')).replace(/\/+$/, '');
        const clientId = await this.getSetting('ciam_client_id', 'proregis-spoke-client');
        const clientSecret = await this.getSetting('ciam_client_secret', 'sec_proregis_oauth_secret_2026');
        const autoProvisionGroup = await this.getSetting('ciam_auto_provision_group', user_entity_1.UserRole.IMAGE_EDITOR);
        const sessionTtlMinutes = parseInt(await this.getSetting('ciam_session_ttl_minutes', '480'), 10) || 480;
        if (!ssoEnabled || breakGlassActive) {
            await this.auditService.recordTransactionLog({
                category: 'ciam_sso',
                action: 'login_failed',
                status: 'failed',
                ipAddress,
                message: 'การยืนยันตัวตน SSO ล้มเหลว: ระบบปิดรับ SSO หรืออยู่ในโหมดฉุกเฉิน Break-Glass',
                triggeredBy: 'user:unknown',
                durationMs: Date.now() - startTime,
                details: {
                    event_code: 'SSO-02',
                    error: 'BreakGlassOrSsoDisabled',
                    ip: ipAddress,
                    sso_enabled: ssoEnabled,
                    break_glass_active: breakGlassActive,
                },
            });
            throw new common_1.ServiceUnavailableException('Single Sign-On ถูกปิดใช้งานชั่วคราว (Break-Glass Mode Active)');
        }
        if (!payload.code) {
            throw new common_1.BadRequestException('ไม่พบ Authorization Code จาก Central IAM');
        }
        const storedEntry = payload.state ? this.pkceStore.get(payload.state) : undefined;
        if (payload.state && storedEntry) {
            this.pkceStore.delete(payload.state);
        }
        const verifier = payload.code_verifier || storedEntry?.verifier || '';
        (0, api_security_1.assertSafeOutboundUrl)(baseUrl, {
            allowInternalHost: false,
            requireHttpsInProd: true,
            label: 'Central IAM Base URL',
        });
        const tokenEndpoint = `${baseUrl}/api/v1/oauth/token`;
        const tokenParams = {
            grant_type: 'authorization_code',
            client_id: clientId,
            client_secret: clientSecret,
            code: payload.code,
        };
        if (payload.redirect_uri) {
            tokenParams.redirect_uri = payload.redirect_uri;
        }
        if (verifier) {
            tokenParams.code_verifier = verifier;
        }
        let tokenData;
        let ciamOriginIp = null;
        try {
            let tokenRes = await fetch(tokenEndpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Accept: 'application/json',
                },
                body: new URLSearchParams(tokenParams).toString(),
                redirect: 'manual',
                signal: AbortSignal.timeout(10000),
            });
            if (!tokenRes.ok && tokenRes.status === 415) {
                tokenRes = await fetch(tokenEndpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                    },
                    body: JSON.stringify(tokenParams),
                    redirect: 'manual',
                    signal: AbortSignal.timeout(10000),
                });
            }
            if (!tokenRes.ok) {
                const errBody = await tokenRes.text().catch(() => '');
                throw new Error(`Token exchange HTTP ${tokenRes.status}: ${errBody}`);
            }
            ciamOriginIp = tokenRes.headers.get('x-ciam-origin-ip') || null;
            tokenData = await tokenRes.json();
        }
        catch (err) {
            await this.auditService.recordTransactionLog({
                category: 'ciam_sso',
                action: 'login_failed',
                status: 'failed',
                ipAddress,
                message: `การยืนยันตัวตน SSO ล้มเหลว: แลกเปลี่ยน Authorization Code ไม่สำเร็จ`,
                triggeredBy: 'user:unknown',
                durationMs: Date.now() - startTime,
                details: {
                    event_code: 'SSO-02',
                    error: 'TokenExchangeFailed',
                    ip: ipAddress,
                    detail: err.message,
                },
            });
            throw new common_1.UnauthorizedException(`แลกเปลี่ยน Token กับ Central IAM ไม่สำเร็จ: ${err.message}`);
        }
        const idToken = tokenData.id_token || tokenData.access_token;
        if (!idToken) {
            throw new common_1.UnauthorizedException('ไม่พบ id_token จาก Central IAM');
        }
        let claims;
        try {
            claims = await this.verifyCiamIdToken(idToken, baseUrl, clientId);
        }
        catch (err) {
            await this.auditService.recordTransactionLog({
                category: 'ciam_sso',
                action: 'login_failed',
                status: 'failed',
                ipAddress,
                message: `การยืนยันตัวตน SSO ล้มเหลว: ${err.message}`,
                triggeredBy: 'user:unknown',
                durationMs: Date.now() - startTime,
                details: {
                    event_code: 'SSO-02',
                    error: 'SignatureVerificationFailed',
                    ip: ipAddress,
                    detail: err.message,
                },
            });
            throw new common_1.UnauthorizedException(`การตรวจสอบลายเซ็นดิจิทัล (RS256 JWKS) ล้มเหลว: ${err.message}`);
        }
        ciamOriginIp = ciamOriginIp || (claims?.ciam_origin_ip ? String(claims.ciam_origin_ip) : null);
        const rawUsername = claims.preferred_username ||
            claims.username ||
            claims.sub ||
            (claims.email ? String(claims.email).split('@')[0] : '');
        if (!rawUsername) {
            throw new common_1.UnauthorizedException('ไม่พบข้อมูลชื่อผู้ใช้ (preferred_username / sub) ใน ID Token');
        }
        const fullName = String(claims.name || claims.full_name || rawUsername).trim();
        const nameParts = fullName.split(/\s+/);
        const firstName = nameParts[0] || rawUsername;
        const lastName = nameParts.slice(1).join(' ') || '';
        const email = claims.email || null;
        const department = claims.department || '';
        let user = await this.usersService.findByUsername(rawUsername);
        if (!user) {
            const targetRole = this.resolveUserRole(autoProvisionGroup);
            const randomPassHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
            user = this.userRepo.create({
                username: rawUsername.trim(),
                passwordHash: randomPassHash,
                role: targetRole,
                status: user_entity_1.UserStatus.ACTIVE,
                firstName,
                lastName,
                department,
                email,
                mobile: null,
                telegramId: claims.telegram_chat_id || null,
                isAdAuth: true,
            });
            user = await this.userRepo.save(user);
            await this.auditService.recordTransactionLog({
                category: 'ciam_sso',
                action: 'auto_provision_user',
                status: 'info',
                ipAddress: ipAddress || '127.0.0.1 (SYSTEM)',
                message: `สร้างบัญชีผู้ใช้ใหม่อัตโนมัติจาก Central IAM: '${user.username}'`,
                triggeredBy: 'system:ciam',
                recordsCount: 1,
                durationMs: Date.now() - startTime,
                details: {
                    event_code: 'SSO-03',
                    username: user.username,
                    email: user.email,
                    group_assigned: user.role,
                    claims: {
                        sub: claims.sub,
                        preferred_username: claims.preferred_username,
                        department: claims.department,
                    },
                },
            });
        }
        if (user.status !== user_entity_1.UserStatus.ACTIVE) {
            await this.auditService.recordTransactionLog({
                category: 'ciam_sso',
                action: 'account_deactivated',
                status: 'warning',
                ipAddress,
                message: `ปฏิเสธการเข้าสู่ระบบ: บัญชีพนักงาน '${user.username}' ถูกระงับสิทธิ์ในระบบนี้`,
                triggeredBy: `user:${user.username}`,
                durationMs: Date.now() - startTime,
                details: {
                    event_code: 'SSO-04',
                    username: user.username,
                    ip: ipAddress,
                    reason: `is_active is false (status: ${user.status})`,
                },
            });
            throw new common_1.ForbiddenException(`ปฏิเสธการเข้าสู่ระบบ: บัญชีพนักงาน '${user.username}' ถูกระงับสิทธิ์ในระบบนี้`);
        }
        await this.usersService.recordSuccessfulLogin(user);
        (0, jwt_auth_guard_1.clearUserSessionRevocation)(user.username);
        const jwtSecret = process.env.JWT_SECRET || 'WindowAsiaJWTSecretKey2026';
        const expiresInSeconds = Math.max(60, sessionTtlMinutes * 60);
        const spokeToken = jwt.sign({
            id: user.id,
            username: user.username,
            role: user.role,
            authMethod: 'CIAM_SSO',
        }, jwtSecret, { expiresIn: expiresInSeconds });
        const decodedSpoke = jwt.decode(spokeToken);
        (0, jwt_auth_guard_1.touchUserSessionActivity)((0, jwt_auth_guard_1.buildSessionKey)(user.username, decodedSpoke?.iat));
        const allowedMenus = await this.usersService.findAllowedMenusByRole(user.role);
        await this.auditService.recordTransactionLog({
            category: 'ciam_sso',
            action: 'login_success',
            status: 'success',
            ipAddress: ciamOriginIp || ipAddress,
            message: `เข้าสู่ระบบผ่าน Central IAM SSO สำเร็จ: ผู้ใช้ '${user.username}'`,
            triggeredBy: `user:${user.username}`,
            durationMs: Date.now() - startTime,
            details: {
                event_code: 'SSO-01',
                username: user.username,
                ip: ciamOriginIp || ipAddress,
                ciam_origin_ip: ciamOriginIp,
                browser_ip: ipAddress,
                client_ip: ipAddress,
                ciam_issuer: claims.iss || baseUrl,
                auth_method: verifier ? 'OIDC_PKCE_S256' : 'OIDC_PORTAL_LAUNCH',
                roles: [user.role],
            },
        });
        await this.auditService.logAction(user.username, 'LOGIN_SUCCESS', 'Auth', user.id, ipAddress, userAgent, { loginMethod: 'CIAM_SSO' });
        return {
            success: true,
            access_token: spokeToken,
            refresh_token: spokeToken,
            token: spokeToken,
            token_type: 'bearer',
            ciam_portal_url: `${baseUrl}/portal`,
            user: {
                id: user.systemSeqId || user.id,
                username: user.username,
                full_name: `${user.firstName} ${user.lastName}`.trim() || user.username,
                email: user.email,
                department: user.department,
                role: user.role,
                group_id: 1,
                group_name: user.role,
                allowedMenus,
            },
        };
    }
    async verifyCiamIdToken(idToken, baseUrl, clientId) {
        const decodedHeader = jwt.decode(idToken, { complete: true });
        if (!decodedHeader || !decodedHeader.header) {
            throw new Error('Malformed JWT ID Token');
        }
        const jwksUri = `${baseUrl}/.well-known/jwks.json`;
        const jwksRes = await fetch(jwksUri, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            redirect: 'manual',
            signal: AbortSignal.timeout(5000),
        });
        if (!jwksRes.ok) {
            throw new Error(`ไม่สามารถดึง JWKS Public Keys จาก ${jwksUri} (HTTP ${jwksRes.status})`);
        }
        const jwksData = await jwksRes.json();
        const keys = jwksData.keys || [];
        if (keys.length === 0) {
            throw new Error('ไม่พบรายการ Public Keys ใน JWKS Endpoint');
        }
        const targetKid = decodedHeader.header.kid;
        const jwk = (targetKid && keys.find((k) => k.kid === targetKid)) || keys[0];
        const publicKeyObject = crypto.createPublicKey({
            key: jwk,
            format: 'jwk',
        });
        const publicKeyPem = publicKeyObject.export({ type: 'spki', format: 'pem' });
        return jwt.verify(idToken, publicKeyPem, {
            algorithms: ['RS256'],
            audience: clientId,
            issuer: [baseUrl, `${baseUrl}/`],
        });
    }
    async toggleBreakGlass(breakGlassActive, reason, actorUsername, ipAddress) {
        if (!reason || !reason.trim()) {
            throw new common_1.BadRequestException('กรุณาระบุเหตุผลในการเปิด/ปิดโหมดฉุกเฉิน Break-Glass');
        }
        const prevStr = await this.getSetting('ciam_break_glass_active', 'false');
        const prevState = prevStr.toLowerCase() === 'true';
        const nextVal = breakGlassActive ? 'true' : 'false';
        await this.setSetting('ciam_break_glass_active', nextVal, {
            category: 'central_iam',
            dataType: 'boolean',
        });
        await this.refreshCache();
        const stateLabel = breakGlassActive ? 'ENABLED' : 'DISABLED';
        await this.auditService.recordTransactionLog({
            category: 'security_break_glass',
            action: 'toggle_break_glass',
            status: breakGlassActive ? 'warning' : 'success',
            ipAddress,
            message: `สลับสถานะระบบ Break-Glass: ${stateLabel}`,
            triggeredBy: `user:${actorUsername}`,
            details: {
                event_code: 'BG-01',
                break_glass_active: breakGlassActive,
                reason: reason.trim(),
                ip: ipAddress,
                prev_state: prevState,
            },
        });
        await this.auditService.logAction(actorUsername, 'TOGGLE_BREAK_GLASS', 'Security', stateLabel, ipAddress, null, { break_glass_active: breakGlassActive, reason: reason.trim(), prev_state: prevState });
        const alertMsg = [
            `🚨 <b>[SECURITY ALERT] ProRegis Break-Glass ${stateLabel}</b>`,
            `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
            `⚡ <b>สถานะ:</b> ${breakGlassActive ? '⚠️ เปิดโหมดฉุกเฉิน (ใช้ AD Gateway / DB ตรง)' : '✅ ปิดโหมดฉุกเฉิน (กลับสู่โหมดปกติ)'}`,
            `👤 <b>ผู้ดำเนินการ:</b> ${actorUsername}`,
            `📝 <b>เหตุผล:</b> ${reason.trim()}`,
            `🌐 <b>IP Address:</b> ${ipAddress || '-'}`,
            `🕒 <b>เวลา:</b> ${(0, telegram_service_1.formatThaiDateTime)(new Date())}`,
        ].join('\n');
        await this.telegramService.sendMessage(alertMsg).catch(() => { });
        return {
            status: 'success',
            break_glass_active: breakGlassActive,
            reason: reason.trim(),
            message: breakGlassActive
                ? 'เปิดใช้งานโหมดฉุกเฉิน Break-Glass เรียบร้อยแล้ว ระบบสลับไปใช้การยืนยันตัวตนตรงกับ AD Gateway / Local DB'
                : 'ปิดโหมดฉุกเฉิน Break-Glass เรียบร้อยแล้ว ระบบกลับไปใช้ Central IAM SSO ตามปกติ',
        };
    }
    async verifyCiamM2MRequest(apiKeyHeader, timestampHeader, clientIp) {
        const expectedM2M = await this.getSetting('ciam_m2m_key', 'sec_proregis_mgmt_2026');
        const clientSecret = await this.getSetting('ciam_client_secret', 'sec_proregis_oauth_secret_2026');
        if (!apiKeyHeader ||
            (!(0, api_security_1.timingSafeStringEqual)(apiKeyHeader, expectedM2M) &&
                !(0, api_security_1.timingSafeStringEqual)(apiKeyHeader, clientSecret))) {
            throw new common_1.UnauthorizedException('Invalid or missing X-Management-API-Key header.');
        }
        if (clientIp) {
            const cleanIp = clientIp.split(',')[0].trim().replace(/^::ffff:/, '');
            if (!exports.ALLOWED_CIAM_IPS.has(cleanIp)) {
                this.logger.warn(`[CIAM M2M] Rejected unauthorized IP: ${cleanIp}`);
                throw new common_1.ForbiddenException(`IP ${cleanIp} not allowed by Central IAM Governance policy.`);
            }
        }
        if (timestampHeader) {
            const tsNum = Number(timestampHeader);
            if (!isNaN(tsNum)) {
                const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
                if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
                    throw new common_1.UnauthorizedException('Request timestamp expired (exceeds 5 minutes window).');
                }
            }
        }
        return true;
    }
    async listAccountsForCiam(query) {
        const users = await this.usersService.findAll();
        const mapped = users.map((u) => ({
            id: u.systemSeqId || u.id,
            username: u.username,
            full_name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username,
            email: u.email,
            department: u.department || null,
            telegram_chat_id: u.telegramId || null,
            group_name: u.role,
            use_ad_auth: !!u.isAdAuth,
            is_active: u.status === user_entity_1.UserStatus.ACTIVE,
            last_login_at: u.lastLogin ? u.lastLogin.toISOString() : null,
            created_at: u.createdAt ? u.createdAt.toISOString() : new Date().toISOString(),
            updated_at: u.updatedAt ? u.updatedAt.toISOString() : new Date().toISOString(),
        }));
        const totalAccounts = mapped.length;
        const activeAccounts = mapped.filter((a) => a.is_active).length;
        const inactiveAccounts = totalAccounts - activeAccounts;
        let filtered = mapped;
        if (query.status === 'active') {
            filtered = filtered.filter((a) => a.is_active);
        }
        else if (query.status === 'inactive') {
            filtered = filtered.filter((a) => !a.is_active);
        }
        if (query.department) {
            const deptLower = query.department.trim().toLowerCase();
            filtered = filtered.filter((a) => (a.department || '').toLowerCase().includes(deptLower));
        }
        if (query.search) {
            const q = query.search.trim().toLowerCase();
            filtered = filtered.filter((a) => a.username.toLowerCase().includes(q) ||
                a.full_name.toLowerCase().includes(q) ||
                (a.email || '').toLowerCase().includes(q));
        }
        return {
            application_name: 'ProRegis (Product Warranty Registration)',
            framework_version: exports.CIAM_FRAMEWORK_VERSION,
            total_accounts: totalAccounts,
            active_accounts: activeAccounts,
            inactive_accounts: inactiveAccounts,
            accounts: filtered,
        };
    }
    async provisionAccountFromCiam(payload, ipAddress) {
        if (!payload.username || !payload.username.trim()) {
            throw new common_1.BadRequestException('username is required');
        }
        const existing = await this.usersService.findByUsername(payload.username.trim());
        if (existing) {
            throw new common_1.ConflictException(`Account '${payload.username}' already exists.`);
        }
        const defaultGroup = await this.getSetting('ciam_auto_provision_group', user_entity_1.UserRole.IMAGE_EDITOR);
        const assignedRole = this.resolveUserRole(payload.group_name || defaultGroup);
        const fullName = (payload.full_name || payload.username).trim();
        const parts = fullName.split(/\s+/);
        const firstName = parts[0] || payload.username;
        const lastName = parts.slice(1).join(' ') || '';
        const useAdAuth = payload.use_ad_auth !== undefined ? Boolean(payload.use_ad_auth) : true;
        let passwordHash;
        if (!useAdAuth && payload.password && payload.password.trim()) {
            passwordHash = await bcrypt.hash(payload.password.trim(), 10);
        }
        else {
            passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
        }
        const mustChangePassword = !useAdAuth
            ? payload.must_change_password !== undefined && payload.must_change_password !== null
                ? Boolean(payload.must_change_password)
                : true
            : false;
        const created = await this.userRepo.save(this.userRepo.create({
            username: payload.username.trim(),
            passwordHash,
            role: assignedRole,
            status: user_entity_1.UserStatus.ACTIVE,
            firstName,
            lastName,
            department: payload.department || '',
            email: payload.email || null,
            isAdAuth: useAdAuth,
            mustChangePassword,
            passwordChangedAt: new Date(),
        }));
        await this.auditService.recordTransactionLog({
            category: 'ciam_sso',
            action: 'auto_provision_user',
            status: 'info',
            ipAddress: ipAddress || '127.0.0.1 (SYSTEM)',
            message: `สร้างบัญชีผู้ใช้ใหม่อัตโนมัติจาก Central IAM: '${created.username}' (${useAdAuth ? 'AD' : 'Local'})`,
            triggeredBy: payload.created_by || 'system:ciam',
            recordsCount: 1,
            details: {
                event_code: 'SSO-03',
                username: created.username,
                email: created.email,
                group_assigned: created.role,
                use_ad_auth: useAdAuth,
                must_change_password: mustChangePassword,
            },
        });
        return {
            success: true,
            id: created.systemSeqId || created.id,
            username: created.username,
            message: `Account '${created.username}' created successfully.`,
            group_name: created.role,
            use_ad_auth: created.isAdAuth,
            is_active: true,
            created_at: created.createdAt.toISOString(),
        };
    }
    async updateAccountStatusFromCiam(username, payload, ipAddress) {
        const user = await this.usersService.findByUsername(username);
        if (!user) {
            throw new common_1.NotFoundException(`Account '${username}' not found.`);
        }
        if (!payload.is_active && PROTECTED_ADMIN_ACCOUNTS.has(user.username.toLowerCase())) {
            throw new common_1.ForbiddenException(`Protected account: Cannot disable emergency local administrator '${user.username}'`);
        }
        if (!payload.is_active && user.role === user_entity_1.UserRole.SYSTEM_ADMIN && user.status === user_entity_1.UserStatus.ACTIVE) {
            const activeAdmins = await this.userRepo.count({
                where: { role: user_entity_1.UserRole.SYSTEM_ADMIN, status: user_entity_1.UserStatus.ACTIVE },
            });
            if (activeAdmins <= 1) {
                throw new common_1.ForbiddenException(`Protected account: Cannot disable the last active SYSTEM_ADMIN '${user.username}'`);
            }
        }
        user.status = payload.is_active ? user_entity_1.UserStatus.ACTIVE : user_entity_1.UserStatus.SUSPENDED;
        if (payload.is_active) {
            user.failedAttempts = 0;
            user.lockedUntil = null;
            (0, jwt_auth_guard_1.clearUserSessionRevocation)(user.username);
        }
        else {
            (0, jwt_auth_guard_1.revokeUserActiveSessions)(user.username);
        }
        const saved = await this.userRepo.save(user);
        await this.auditService.recordTransactionLog({
            category: 'ciam_sso',
            action: payload.is_active ? 'account_reactivated' : 'account_deactivated',
            status: payload.is_active ? 'info' : 'warning',
            ipAddress: ipAddress || '127.0.0.1 (SYSTEM)',
            message: payload.is_active
                ? `เปิดคืนสิทธิ์การใช้งานบัญชี '${user.username}' จาก Central IAM`
                : `ระงับสิทธิ์บัญชี '${user.username}' ทันที (1-Click Offboarding)`,
            triggeredBy: payload.updated_by || 'system:ciam',
            details: {
                username: user.username,
                is_active: payload.is_active,
                reason: payload.reason || '1-Click Offboarding via Central Identity Management',
            },
        });
        return {
            username: saved.username,
            is_active: saved.status === user_entity_1.UserStatus.ACTIVE,
            message: 'Account status updated successfully',
            updated_at: saved.updatedAt.toISOString(),
        };
    }
    startHeartbeatWorker() {
        this.heartbeatTimer = setInterval(async () => {
            try {
                const ssoEnabled = (await this.getSetting('ciam_sso_enabled', 'true')).toLowerCase() === 'true';
                const breakGlass = (await this.getSetting('ciam_break_glass_active', 'false')).toLowerCase() === 'true';
                if (!ssoEnabled || breakGlass)
                    return;
                this.heartbeatCycleCount += 1;
                const isDailyFullSync = this.heartbeatCycleCount % 720 === 0 || this.forceFullSyncNext;
                this.forceFullSyncNext = false;
                await this.runHeartbeatCycle(isDailyFullSync);
            }
            catch (err) {
                this.logger.debug(`[CIAM HEARTBEAT] Cycle skipped/failed: ${err.message}`);
            }
        }, 120 * 1000);
    }
    async runHeartbeatCycle(isFullSync = false) {
        const baseUrl = (await this.getSetting('ciam_base_url', 'https://ciam.windowasia.com')).replace(/\/+$/, '');
        const clientId = await this.getSetting('ciam_client_id', 'proregis-spoke-client');
        const apiKey = (await this.getSetting('ciam_m2m_key', '')) ||
            (await this.getSetting('ciam_client_secret', 'sec_proregis_oauth_secret_2026'));
        const allUsers = await this.usersService.findAll();
        const accountsPayload = allUsers.map((u) => ({
            username: u.username,
            full_name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username,
            email: u.email,
            department: u.department || '',
            role: u.role,
            use_ad_auth: !!u.isAdAuth,
            is_active: u.status === user_entity_1.UserStatus.ACTIVE,
            status_origin: 'SPOKE_APP',
            status_updated_at: u.updatedAt ? u.updatedAt.toISOString() : new Date().toISOString(),
            spoke_status_updated_at: u.updatedAt ? u.updatedAt.toISOString() : new Date().toISOString(),
            updated_at: u.updatedAt ? u.updatedAt.toISOString() : new Date().toISOString(),
        }));
        const payload = {
            app_code: 'proregis',
            status: 'HEALTHY',
            app_version: exports.CIAM_FRAMEWORK_VERSION,
            framework_version: exports.CIAM_FRAMEWORK_VERSION,
            sync_type: isFullSync ? 'FULL_SYNC' : 'HEARTBEAT',
            command_results: this.pendingCommandResults,
        };
        if (isFullSync) {
            payload.accounts = accountsPayload;
        }
        const logShippingEnabled = (await this.getSetting('ciam_log_shipping_enabled', 'true')).toLowerCase() === 'true';
        let unshippedLogs = [];
        if (logShippingEnabled && typeof this.auditService?.getUnshippedTransactionLogs === 'function') {
            try {
                unshippedLogs = await this.auditService.getUnshippedTransactionLogs(this.serviceStartedAt, 100);
                if (unshippedLogs.length > 0) {
                    payload.logs = unshippedLogs.map(event_taxonomy_1.buildCiamIngestEvent);
                }
            }
            catch {
                unshippedLogs = [];
            }
        }
        let createdCount = 0;
        let updatedCount = 0;
        try {
            (0, api_security_1.assertSafeOutboundUrl)(baseUrl, {
                allowInternalHost: false,
                requireHttpsInProd: true,
                label: 'Central IAM Base URL',
            });
            const res = await fetch(`${baseUrl}/api/v1/agent/heartbeat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Spoke-Client-ID': clientId,
                    'X-Spoke-API-Key': apiKey,
                    'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
                },
                body: JSON.stringify(payload),
                redirect: 'manual',
                signal: AbortSignal.timeout(10000),
            });
            if (!res.ok) {
                const text = await res.text().catch(() => '');
                this.lastHeartbeatStatus = {
                    online: false,
                    lastSyncAt: new Date().toISOString(),
                    serverTime: null,
                    message: `CIAM ตอบกลับสถานะ HTTP ${res.status}`,
                };
                return {
                    online: false,
                    createdCount: 0,
                    updatedCount: 0,
                    totalAccounts: allUsers.length,
                    message: `CIAM ตอบกลับสถานะ HTTP ${res.status}: ${text.slice(0, 120)}`,
                };
            }
            const data = await res.json();
            if (unshippedLogs.length > 0 && typeof this.auditService?.markTransactionLogsShipped === 'function') {
                await this.auditService
                    .markTransactionLogsShipped(unshippedLogs.map((l) => l.id))
                    .catch(() => { });
            }
            const newCommandResults = [];
            const remoteIdle = data.idle_timeout_minutes ?? data.app_config?.idle_timeout_minutes;
            if (remoteIdle !== undefined && remoteIdle !== null) {
                const parsedRemoteIdle = Math.floor(Number(remoteIdle));
                if (Number.isFinite(parsedRemoteIdle) && parsedRemoteIdle >= 1 && parsedRemoteIdle <= 1440) {
                    const currentIdle = await this.getSetting('ciam_idle_timeout_minutes', '30');
                    if (String(parsedRemoteIdle) !== currentIdle) {
                        await this.setSetting('ciam_idle_timeout_minutes', String(parsedRemoteIdle), {
                            category: 'central_iam',
                            dataType: 'integer',
                        });
                        (0, jwt_auth_guard_1.setIdleTimeoutMinutes)(parsedRemoteIdle);
                    }
                }
            }
            const pendingCommands = Array.isArray(data.pending_commands) ? data.pending_commands : [];
            for (const cmd of pendingCommands) {
                if (cmd.action === 'REQUEST_FULL_SYNC') {
                    this.forceFullSyncNext = true;
                    newCommandResults.push({
                        command_id: cmd.command_id,
                        action: cmd.action,
                        username: cmd.username || 'ALL_ACCOUNTS',
                        status: 'COMPLETED',
                        message: 'Full sync command acknowledged. Directory inventory will be pushed.',
                    });
                    continue;
                }
                const execResult = await this.executeLocalAgentCommand(cmd.action, cmd.username, data.assigned_accounts);
                if (execResult.created)
                    createdCount += 1;
                if (execResult.updated)
                    updatedCount += 1;
                newCommandResults.push({
                    command_id: cmd.command_id,
                    action: cmd.action,
                    username: cmd.username,
                    status: execResult.success ? 'COMPLETED' : 'FAILED',
                    message: execResult.message,
                });
            }
            if (Array.isArray(data.assigned_accounts)) {
                for (const assigned of data.assigned_accounts) {
                    if (!assigned?.username)
                        continue;
                    const existing = await this.usersService.findByUsername(assigned.username);
                    if (!existing) {
                        const defaultGroup = await this.getSetting('ciam_auto_provision_group', user_entity_1.UserRole.IMAGE_EDITOR);
                        const role = this.resolveUserRole(assigned.role || defaultGroup);
                        const fullName = String(assigned.full_name || assigned.username).trim();
                        const parts = fullName.split(/\s+/);
                        const isAdAuth = assigned.use_ad_auth !== undefined ? Boolean(assigned.use_ad_auth) : true;
                        let passHash;
                        if (!isAdAuth && assigned.password && String(assigned.password).trim()) {
                            passHash = await bcrypt.hash(String(assigned.password).trim(), 10);
                        }
                        else {
                            passHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
                        }
                        const mustChangePassword = !isAdAuth
                            ? assigned.must_change_password !== undefined && assigned.must_change_password !== null
                                ? Boolean(assigned.must_change_password)
                                : true
                            : false;
                        await this.userRepo.save(this.userRepo.create({
                            username: assigned.username.trim(),
                            passwordHash: passHash,
                            role,
                            status: assigned.is_active === false ? user_entity_1.UserStatus.SUSPENDED : user_entity_1.UserStatus.ACTIVE,
                            firstName: parts[0] || assigned.username,
                            lastName: parts.slice(1).join(' ') || '',
                            department: assigned.department || '',
                            email: assigned.email || null,
                            isAdAuth,
                            mustChangePassword,
                            passwordChangedAt: new Date(),
                        }));
                        createdCount += 1;
                    }
                    else if (typeof assigned.is_active === 'boolean' &&
                        !PROTECTED_ADMIN_ACCOUNTS.has(existing.username.toLowerCase())) {
                        const isLocked = Boolean(assigned.is_status_locked);
                        const ciamUpdatedAt = assigned.status_updated_at ? new Date(assigned.status_updated_at).getTime() : 0;
                        const spokeUpdatedAt = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
                        const shouldApplyCiam = isLocked || ciamUpdatedAt >= spokeUpdatedAt || assigned.status_origin === 'CIAM_ADMIN';
                        const currentlyActive = existing.status === user_entity_1.UserStatus.ACTIVE;
                        if (shouldApplyCiam && assigned.is_active !== currentlyActive) {
                            existing.status = assigned.is_active ? user_entity_1.UserStatus.ACTIVE : user_entity_1.UserStatus.SUSPENDED;
                            if (!assigned.is_active) {
                                (0, jwt_auth_guard_1.revokeUserActiveSessions)(existing.username);
                            }
                            else {
                                (0, jwt_auth_guard_1.clearUserSessionRevocation)(existing.username);
                            }
                            await this.userRepo.save(existing);
                            updatedCount += 1;
                        }
                    }
                }
            }
            this.pendingCommandResults = newCommandResults;
            const finalUsersCount = await this.userRepo.count();
            const summaryMsg = `ซิงก์ข้อมูลกับ Central IAM สำเร็จ: ปรับปรุงสถานะตรงกัน 100% (สร้างใหม่ ${createdCount} บัญชี, ปรับสถานะ ${updatedCount} บัญชี)`;
            this.lastHeartbeatStatus = {
                online: true,
                lastSyncAt: new Date().toISOString(),
                serverTime: data.server_time || new Date().toISOString(),
                message: summaryMsg,
            };
            return {
                online: true,
                createdCount,
                updatedCount,
                totalAccounts: finalUsersCount,
                message: summaryMsg,
            };
        }
        catch (err) {
            this.lastHeartbeatStatus = {
                online: false,
                lastSyncAt: new Date().toISOString(),
                serverTime: null,
                message: `ไม่สามารถเชื่อมต่อ Central IAM Heartbeat ได้ (${err.message})`,
            };
            return {
                online: false,
                createdCount: 0,
                updatedCount: 0,
                totalAccounts: allUsers.length,
                message: `ไม่สามารถเชื่อมต่อไปยัง Central IAM (${baseUrl}) ได้ในขณะนี้: ${err.message}`,
            };
        }
    }
    async executeLocalAgentCommand(action, username, assignedAccounts) {
        try {
            if (action === 'PROVISION_USER') {
                const existing = await this.usersService.findByUsername(username);
                if (existing) {
                    return { success: true, message: `User '${username}' already exists in local database.` };
                }
                const matchedProfile = Array.isArray(assignedAccounts)
                    ? assignedAccounts.find((a) => String(a.username).toLowerCase() === username.toLowerCase())
                    : null;
                const defaultGroup = await this.getSetting('ciam_auto_provision_group', user_entity_1.UserRole.IMAGE_EDITOR);
                const role = this.resolveUserRole(matchedProfile?.role || defaultGroup);
                const fullName = String(matchedProfile?.full_name || username).trim();
                const parts = fullName.split(/\s+/);
                const isAdAuth = matchedProfile?.use_ad_auth !== undefined ? Boolean(matchedProfile.use_ad_auth) : true;
                let passHash;
                if (!isAdAuth && matchedProfile?.password && String(matchedProfile.password).trim()) {
                    passHash = await bcrypt.hash(String(matchedProfile.password).trim(), 10);
                }
                else {
                    passHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
                }
                const mustChangePassword = !isAdAuth
                    ? matchedProfile?.must_change_password !== undefined && matchedProfile?.must_change_password !== null
                        ? Boolean(matchedProfile.must_change_password)
                        : true
                    : false;
                await this.userRepo.save(this.userRepo.create({
                    username: username.trim(),
                    passwordHash: passHash,
                    role,
                    status: user_entity_1.UserStatus.ACTIVE,
                    firstName: parts[0] || username,
                    lastName: parts.slice(1).join(' ') || '',
                    department: matchedProfile?.department || '',
                    email: matchedProfile?.email || null,
                    isAdAuth,
                    mustChangePassword,
                    passwordChangedAt: new Date(),
                }));
                await this.auditService.recordTransactionLog({
                    category: 'ciam_sso',
                    action: 'auto_provision_user',
                    status: 'info',
                    ipAddress: '127.0.0.1 (SYSTEM)',
                    message: `สร้างบัญชีผู้ใช้ใหม่อัตโนมัติจาก Central IAM: '${username}'`,
                    triggeredBy: 'system:ciam',
                    recordsCount: 1,
                    details: { event_code: 'SSO-03', username, group_assigned: role },
                });
                return {
                    success: true,
                    created: true,
                    message: `Account '${username}' provisioned with default role '${role}'.`,
                };
            }
            if (action === 'DISABLE_USER') {
                if (PROTECTED_ADMIN_ACCOUNTS.has(username.trim().toLowerCase())) {
                    return {
                        success: false,
                        message: `Protected account: Cannot disable emergency local administrator '${username}'`,
                    };
                }
                const user = await this.usersService.findByUsername(username);
                if (!user) {
                    return { success: false, message: `User '${username}' not found in local database.` };
                }
                if (user.role === user_entity_1.UserRole.SYSTEM_ADMIN && user.status === user_entity_1.UserStatus.ACTIVE) {
                    const activeAdmins = await this.userRepo.count({
                        where: { role: user_entity_1.UserRole.SYSTEM_ADMIN, status: user_entity_1.UserStatus.ACTIVE },
                    });
                    if (activeAdmins <= 1) {
                        return {
                            success: false,
                            message: `Protected account: Cannot disable the last active SYSTEM_ADMIN '${username}'`,
                        };
                    }
                }
                user.status = user_entity_1.UserStatus.SUSPENDED;
                (0, jwt_auth_guard_1.revokeUserActiveSessions)(user.username);
                await this.userRepo.save(user);
                await this.auditService.recordTransactionLog({
                    category: 'ciam_sso',
                    action: 'account_deactivated',
                    status: 'warning',
                    ipAddress: '127.0.0.1 (SYSTEM)',
                    message: `ระงับสิทธิ์บัญชี '${user.username}' ผ่าน Central IAM Agent`,
                    triggeredBy: 'system:ciam',
                    details: { username: user.username, is_active: false },
                });
                return {
                    success: true,
                    updated: true,
                    message: `User '${username}' disabled and active sessions revoked.`,
                };
            }
            if (action === 'ENABLE_USER') {
                const user = await this.usersService.findByUsername(username);
                if (!user) {
                    return { success: false, message: `User '${username}' not found in local database.` };
                }
                user.status = user_entity_1.UserStatus.ACTIVE;
                user.failedAttempts = 0;
                user.lockedUntil = null;
                (0, jwt_auth_guard_1.clearUserSessionRevocation)(user.username);
                await this.userRepo.save(user);
                await this.auditService.recordTransactionLog({
                    category: 'ciam_sso',
                    action: 'account_reactivated',
                    status: 'info',
                    ipAddress: '127.0.0.1 (SYSTEM)',
                    message: `เปิดคืนสิทธิ์บัญชี '${user.username}' ผ่าน Central IAM Agent`,
                    triggeredBy: 'system:ciam',
                    details: { username: user.username, is_active: true },
                });
                return {
                    success: true,
                    updated: true,
                    message: `User '${username}' enabled successfully.`,
                };
            }
            return { success: false, message: `Unknown command action: ${action}` };
        }
        catch (err) {
            return { success: false, message: err.message || 'Command execution error' };
        }
    }
    async shipTransactionLogBestEffort(log) {
        try {
            const shippingEnabled = (await this.getSetting('ciam_log_shipping_enabled', 'true')).toLowerCase() === 'true';
            const breakGlass = (await this.getSetting('ciam_break_glass_active', 'false')).toLowerCase() === 'true';
            if (!shippingEnabled || breakGlass)
                return false;
            const now = Date.now();
            if (now < this.logShipCircuitOpenUntil)
                return false;
            this.logShipRateTimestamps = this.logShipRateTimestamps.filter((t) => now - t < 60_000);
            if (this.logShipRateTimestamps.length >= 110) {
                return false;
            }
            this.logShipRateTimestamps.push(now);
            const baseUrl = (await this.getSetting('ciam_base_url', 'https://ciam.windowasia.com')).replace(/\/+$/, '');
            const apiKey = (await this.getSetting('ciam_m2m_key', '')) ||
                (await this.getSetting('ciam_client_secret', 'sec_proregis_oauth_secret_2026'));
            (0, api_security_1.assertSafeOutboundUrl)(baseUrl, {
                allowInternalHost: false,
                requireHttpsInProd: true,
                label: 'Central IAM Base URL',
            });
            const eventPayload = (0, event_taxonomy_1.buildCiamIngestEvent)(log);
            const res = await fetch(`${baseUrl}/api/v1/logs/ingest`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Spoke-App-Code': 'proregis',
                    'X-Management-API-Key': apiKey,
                },
                body: JSON.stringify({
                    app_code: 'proregis',
                    events: [eventPayload],
                }),
                redirect: 'manual',
                signal: AbortSignal.timeout(2500),
            });
            if (res.ok) {
                if (typeof this.auditService?.markTransactionLogsShipped === 'function') {
                    await this.auditService.markTransactionLogsShipped([log.id]).catch(() => { });
                }
                return true;
            }
            this.logShipCircuitOpenUntil = Date.now() + 60_000;
            return false;
        }
        catch {
            this.logShipCircuitOpenUntil = Date.now() + 60_000;
            return false;
        }
    }
    async getAiCopilotReadyStatus() {
        await this.refreshCache();
        const enabled = (await this.getSetting('ai_copilot_enabled', 'false')).toLowerCase() === 'true';
        const provider = (await this.getSetting('ai_provider', 'google')).toLowerCase();
        const rawKey = await this.getSetting('ai_api_key', '');
        const hasApiKey = Boolean(rawKey && rawKey.trim().length > 0);
        return {
            ready: enabled && (hasApiKey || provider === 'ollama'),
        };
    }
    async getAiSettings(currentUser) {
        await this.refreshCache();
        const enabled = (await this.getSetting('ai_copilot_enabled', 'false')).toLowerCase() === 'true';
        const provider = await this.getSetting('ai_provider', 'google');
        const model = await this.getSetting('ai_model', 'gemini-1.5-flash');
        const rawKey = await this.getSetting('ai_api_key', '');
        const baseUrl = await this.getSetting('ai_base_url', '');
        const systemPrompt = await this.getSetting('ai_system_prompt', 'คุณคือผู้ช่วย AI ประจำระบบหลังบ้าน ProRegis (ระบบจัดการรับประกันสินค้า Window Asia)');
        const allowMcpTools = (await this.getSetting('ai_allow_mcp_tools', 'true')).toLowerCase() === 'true';
        const hasApiKey = Boolean(rawKey && rawKey.trim().length > 0);
        if (currentUser && currentUser.role !== user_entity_1.UserRole.SYSTEM_ADMIN) {
            return {
                enabled,
                provider,
                has_api_key: hasApiKey,
            };
        }
        return {
            enabled,
            provider,
            model,
            has_api_key: hasApiKey,
            api_key_masked: rawKey ? this.maskAiKey(rawKey) : null,
            base_url: baseUrl,
            system_prompt: systemPrompt,
            allow_mcp_tools: allowMcpTools,
        };
    }
    async updateAiSettings(body, actorUsername, ipAddress) {
        const changed = [];
        if (body.ai_copilot_enabled !== undefined) {
            const val = String(body.ai_copilot_enabled).toLowerCase() === 'true' ? 'true' : 'false';
            await this.setSetting('ai_copilot_enabled', val, { category: 'ai_copilot', dataType: 'boolean' });
            changed.push('ai_copilot_enabled');
        }
        if (body.ai_provider !== undefined) {
            await this.setSetting('ai_provider', String(body.ai_provider).trim(), {
                category: 'ai_copilot',
                dataType: 'string',
            });
            changed.push('ai_provider');
        }
        if (body.ai_model !== undefined) {
            await this.setSetting('ai_model', String(body.ai_model).trim(), {
                category: 'ai_copilot',
                dataType: 'string',
            });
            changed.push('ai_model');
        }
        if (body.ai_api_key !== undefined &&
            body.ai_api_key.trim() !== '' &&
            !body.ai_api_key.includes('...') &&
            !body.ai_api_key.includes('****')) {
            await this.setSetting('ai_api_key', body.ai_api_key.trim(), {
                category: 'ai_copilot',
                dataType: 'encrypted',
            });
            changed.push('ai_api_key');
        }
        if (body.ai_base_url !== undefined) {
            const val = String(body.ai_base_url).trim();
            if (val) {
                const effectiveProvider = (body.ai_provider || (await this.getSetting('ai_provider', 'google'))).toLowerCase();
                (0, api_security_1.assertSafeOutboundUrl)(val, {
                    allowInternalHost: effectiveProvider === 'ollama' || effectiveProvider === 'custom',
                    label: 'AI Base URL',
                });
            }
            await this.setSetting('ai_base_url', val, {
                category: 'ai_copilot',
                dataType: 'string',
            });
            changed.push('ai_base_url');
        }
        if (body.ai_system_prompt !== undefined) {
            await this.setSetting('ai_system_prompt', String(body.ai_system_prompt), {
                category: 'ai_copilot',
                dataType: 'string',
            });
            changed.push('ai_system_prompt');
        }
        if (body.ai_allow_mcp_tools !== undefined) {
            const val = String(body.ai_allow_mcp_tools).toLowerCase() === 'true' ? 'true' : 'false';
            await this.setSetting('ai_allow_mcp_tools', val, { category: 'ai_copilot', dataType: 'boolean' });
            changed.push('ai_allow_mcp_tools');
        }
        await this.refreshCache();
        await this.auditService.recordTransactionLog({
            category: 'system_setting',
            action: 'update_ai_settings',
            status: 'success',
            ipAddress,
            message: 'แก้ไขการตั้งค่าระบบ In-App AI Copilot',
            triggeredBy: `user:${actorUsername}`,
            details: { changed_fields: changed, ip: ipAddress },
        });
        return this.getAiSettings();
    }
    async testAiConnection(overrideConfig) {
        const provider = (overrideConfig?.provider || (await this.getSetting('ai_provider', 'google'))).toLowerCase();
        const model = overrideConfig?.model || (await this.getSetting('ai_model', 'gemini-1.5-flash'));
        const candidateKey = overrideConfig?.api_key;
        const apiKey = candidateKey && !candidateKey.includes('...') && !candidateKey.includes('****')
            ? candidateKey.trim()
            : await this.getSetting('ai_api_key', '');
        const baseUrl = overrideConfig?.base_url ?? (await this.getSetting('ai_base_url', ''));
        const startTime = Date.now();
        if ((provider === 'openai' || provider === 'custom' || provider === 'ollama') && baseUrl && baseUrl.trim()) {
            (0, api_security_1.assertSafeOutboundUrl)(baseUrl, {
                allowInternalHost: provider === 'ollama' || provider === 'custom',
                label: 'AI Base URL',
            });
        }
        if (!apiKey && provider !== 'ollama') {
            return {
                status: 'error',
                latency_ms: 0,
                provider,
                model,
                message: 'กรุณาระบุ API Key ก่อนทดสอบการเชื่อมต่อ',
            };
        }
        try {
            if (provider === 'google') {
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', ...privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: 'ตอบคำว่า OK สั้นๆ' }] }],
                    }),
                    redirect: 'manual',
                    signal: AbortSignal.timeout(10000),
                });
                const latencyMs = Date.now() - startTime;
                if (!res.ok) {
                    const errText = await res.text().catch(() => '');
                    return {
                        status: 'error',
                        latency_ms: latencyMs,
                        provider,
                        model,
                        message: `Google Gemini API ปฏิเสธการเชื่อมต่อ (HTTP ${res.status}): ${errText.slice(0, 120)}`,
                    };
                }
                return {
                    status: 'connected',
                    latency_ms: latencyMs,
                    provider,
                    model,
                    message: `เชื่อมต่อ Google Gemini (${model}) สำเร็จ (${latencyMs} ms)`,
                };
            }
            if (provider === 'openai' || provider === 'custom' || provider === 'ollama') {
                const endpoint = baseUrl && baseUrl.trim()
                    ? `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`
                    : 'https://api.openai.com/v1/chat/completions';
                const headers = {
                    'Content-Type': 'application/json',
                    ...privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS,
                };
                if (apiKey)
                    headers.Authorization = `Bearer ${apiKey}`;
                const res = await fetch(endpoint, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        model,
                        store: false,
                        messages: [{ role: 'user', content: 'Say OK' }],
                        max_tokens: 10,
                    }),
                    redirect: 'manual',
                    signal: AbortSignal.timeout(10000),
                });
                const latencyMs = Date.now() - startTime;
                if (!res.ok) {
                    return {
                        status: 'error',
                        latency_ms: latencyMs,
                        provider,
                        model,
                        message: `Provider ตอบกลับสถานะ HTTP ${res.status}`,
                    };
                }
                return {
                    status: 'connected',
                    latency_ms: latencyMs,
                    provider,
                    model,
                    message: `เชื่อมต่อ ${provider.toUpperCase()} (${model}) สำเร็จ (${latencyMs} ms)`,
                };
            }
            if (provider === 'anthropic') {
                const res = await fetch('https://api.anthropic.com/v1/messages', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-api-key': apiKey,
                        'anthropic-version': '2023-06-01',
                        ...privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS,
                    },
                    body: JSON.stringify({
                        model,
                        max_tokens: 10,
                        messages: [{ role: 'user', content: 'Say OK' }],
                    }),
                    redirect: 'manual',
                    signal: AbortSignal.timeout(10000),
                });
                const latencyMs = Date.now() - startTime;
                if (!res.ok) {
                    return {
                        status: 'error',
                        latency_ms: latencyMs,
                        provider,
                        model,
                        message: `Anthropic API ตอบกลับสถานะ HTTP ${res.status}`,
                    };
                }
                return {
                    status: 'connected',
                    latency_ms: latencyMs,
                    provider,
                    model,
                    message: `เชื่อมต่อ Anthropic (${model}) สำเร็จ (${latencyMs} ms)`,
                };
            }
            return {
                status: 'error',
                latency_ms: Date.now() - startTime,
                provider,
                model,
                message: `ไม่รองรับ Provider: ${provider}`,
            };
        }
        catch (err) {
            return {
                status: 'error',
                latency_ms: Date.now() - startTime,
                provider,
                model,
                message: `เชื่อมต่อไม่สำเร็จ: ${err.message}`,
            };
        }
    }
    async buildSpokeLiveContext(currentUser) {
        const role = currentUser?.role || user_entity_1.UserRole.IMAGE_EDITOR;
        const qrMode = await this.getSetting('QR_CODE_MODE', 'STATIC');
        if (role === user_entity_1.UserRole.SYSTEM_ADMIN) {
            const [totalRegistrations, totalProductionOrders, allUsers, ssoStr, bgStr] = await Promise.all([
                this.registrationRepo.count(),
                this.productionOrderRepo.count(),
                this.usersService.findAll(),
                this.getSetting('ciam_sso_enabled', 'true'),
                this.getSetting('ciam_break_glass_active', 'false'),
            ]);
            return {
                role,
                totalRegistrations,
                totalProductionOrders,
                totalUsers: allUsers.length,
                activeUsers: allUsers.filter((u) => u.status === user_entity_1.UserStatus.ACTIVE).length,
                qrMode,
                ssoEnabled: ssoStr.toLowerCase() === 'true',
                breakGlassActive: bgStr.toLowerCase() === 'true',
            };
        }
        if (role === user_entity_1.UserRole.CRM_MANAGER) {
            const totalRegistrations = await this.registrationRepo.count();
            return { role, totalRegistrations, qrMode };
        }
        if (role === user_entity_1.UserRole.QR_GENERATOR) {
            const totalProductionOrders = await this.productionOrderRepo.count();
            return { role, totalProductionOrders, qrMode };
        }
        return { role, qrMode };
    }
    async chatWithCopilot(messages, currentUser) {
        const enabled = (await this.getSetting('ai_copilot_enabled', 'false')).toLowerCase() === 'true';
        if (!enabled) {
            return {
                message: {
                    role: 'assistant',
                    content: '⚠️ ระบบ AI Copilot ถูกปิดใช้งานอยู่ กรุณาติดต่อผู้ดูแลระบบเพื่อเปิดใช้งานในหน้า System Settings',
                },
            };
        }
        const provider = (await this.getSetting('ai_provider', 'google')).toLowerCase();
        const model = await this.getSetting('ai_model', 'gemini-1.5-flash');
        const apiKey = await this.getSetting('ai_api_key', '');
        const baseUrl = await this.getSetting('ai_base_url', '');
        const systemPrompt = await this.getSetting('ai_system_prompt', 'คุณคือผู้ช่วย AI ประจำระบบหลังบ้าน ProRegis');
        const allowMcp = (await this.getSetting('ai_allow_mcp_tools', 'true')).toLowerCase() === 'true';
        const sanitizedMessages = (messages || []).map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: (0, privacy_dlp_1.sanitizeContextForPrivacy)(m.content || ''),
        }));
        const userQuery = sanitizedMessages[sanitizedMessages.length - 1]?.content || '';
        const ctx = allowMcp ? await this.buildSpokeLiveContext(currentUser) : null;
        const qrMode = await this.getSetting('QR_CODE_MODE', 'STATIC');
        const ciamBaseUrl = await this.getSetting('ciam_base_url', 'https://ciam.windowasia.com');
        const ciamM2mKey = await this.getSetting('ciam_m2m_key', '');
        const ssoEnabled = (await this.getSetting('ciam_sso_enabled', 'true')).toLowerCase() === 'true';
        const breakGlassActive = (await this.getSetting('ciam_break_glass_active', 'false')).toLowerCase() === 'true';
        const scopedTools = this.aiToolsService
            ? await this.aiToolsService.gatherScopedToolContext(userQuery, currentUser, {
                allowMcp,
                ciamBaseUrl,
                ciamM2mKey,
                qrMode,
                ssoEnabled,
                breakGlassActive,
            })
            : {
                contextText: '',
                toolsUsed: [],
                mutationBlocked: (0, ai_tools_service_1.isMutationRequest)(userQuery),
                structured: {},
            };
        const contextLines = [];
        if (ctx) {
            contextLines.push(`- บทบาทผู้ใช้ปัจจุบัน (RBAC): ${ctx.role}`);
            contextLines.push(`- โหมด QR Code ปัจจุบัน: ${ctx.qrMode}`);
            if (ctx.totalRegistrations !== undefined) {
                contextLines.push(`- จำนวนการลงทะเบียนรับประกันทั้งหมด: ${ctx.totalRegistrations} รายการ`);
            }
            if (ctx.totalProductionOrders !== undefined) {
                contextLines.push(`- จำนวนใบสั่งผลิต (Production Orders) ในฐานข้อมูล: ${ctx.totalProductionOrders} รายการ`);
            }
            if (ctx.totalUsers !== undefined && ctx.activeUsers !== undefined) {
                contextLines.push(`- จำนวนบัญชีผู้ดูแลระบบหลังบ้าน: ${ctx.totalUsers} บัญชี (Active ${ctx.activeUsers} บัญชี)`);
            }
            if (ctx.ssoEnabled !== undefined && ctx.breakGlassActive !== undefined) {
                contextLines.push(`- สถานะ Central IAM SSO: ${ctx.ssoEnabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน'} (Break-Glass: ${ctx.breakGlassActive ? 'เปิด' : 'ปิด'})`);
            }
        }
        const readOnlyGuardInstruction = '\n\n[นโยบายความปลอดภัย: Strict Read-Only / Zero-Mutation / Zero-Hallucination]\nคุณทำได้เฉพาะการอ่าน วิเคราะห์ คำนวณ และตอบคำถามตามสิทธิ์ RBAC ของผู้ใช้โดยอ้างอิงจากผลลัพธ์ของ Tools เท่านั้น ห้ามคาดเดาตัวเลขและห้ามแก้ไข เพิ่ม ลบ อนุมัติ หรือเปลี่ยนสถานะข้อมูลใดๆ หากผู้ใช้สั่งให้แก้ไขข้อมูล ให้ปฏิเสธอย่างสุภาพและแนะนำให้ดำเนินการผ่านเมนูบนหน้าเว็บด้วยตนเอง';
        const toolContextBlock = scopedTools.contextText
            ? `\n\n[ผลลัพธ์ Read-Only Tools ตามสิทธิ์ RBAC (${scopedTools.toolsUsed.join(', ') || 'baseline'})]\n${scopedTools.contextText}`
            : '';
        const contextBlock = (0, privacy_dlp_1.sanitizeContextForPrivacy)((ctx ? `\n\n[ข้อมูลสถานะปัจจุบันของระบบ ProRegis (Spoke MCP Context)]\n${contextLines.join('\n')}` : '') +
            toolContextBlock +
            readOnlyGuardInstruction);
        const safeSystemPrompt = (0, privacy_dlp_1.sanitizeContextForPrivacy)(systemPrompt);
        if (apiKey || provider === 'ollama') {
            try {
                if (provider === 'google') {
                    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
                    const res = await fetch(url, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', ...privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS },
                        body: JSON.stringify({
                            systemInstruction: {
                                parts: [{ text: `${safeSystemPrompt}${contextBlock}` }],
                            },
                            contents: sanitizedMessages.map((m) => ({
                                role: m.role === 'assistant' ? 'model' : 'user',
                                parts: [{ text: m.content }],
                            })),
                        }),
                        redirect: 'manual',
                        signal: AbortSignal.timeout(20000),
                    });
                    if (res.ok) {
                        const data = await res.json();
                        const answer = data?.candidates?.[0]?.content?.parts?.[0]?.text ||
                            'ไม่สามารถประมวลผลคำตอบได้ในขณะนี้';
                        return { message: { role: 'assistant', content: answer }, tools_used: scopedTools.toolsUsed };
                    }
                }
                else if (provider === 'openai' || provider === 'custom' || provider === 'ollama') {
                    if (baseUrl && baseUrl.trim()) {
                        (0, api_security_1.assertSafeOutboundUrl)(baseUrl, {
                            allowInternalHost: provider === 'ollama' || provider === 'custom',
                            label: 'AI Base URL',
                        });
                    }
                    const endpoint = baseUrl && baseUrl.trim()
                        ? `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`
                        : 'https://api.openai.com/v1/chat/completions';
                    const headers = {
                        'Content-Type': 'application/json',
                        ...privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS,
                    };
                    if (apiKey)
                        headers.Authorization = `Bearer ${apiKey}`;
                    const res = await fetch(endpoint, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            model,
                            store: false,
                            messages: [
                                { role: 'system', content: `${safeSystemPrompt}${contextBlock}` },
                                ...sanitizedMessages.map((m) => ({
                                    role: m.role === 'assistant' ? 'assistant' : 'user',
                                    content: m.content,
                                })),
                            ],
                        }),
                        redirect: 'manual',
                        signal: AbortSignal.timeout(20000),
                    });
                    if (res.ok) {
                        const data = await res.json();
                        const answer = data?.choices?.[0]?.message?.content || 'ไม่สามารถประมวลผลคำตอบได้';
                        return { message: { role: 'assistant', content: answer }, tools_used: scopedTools.toolsUsed };
                    }
                }
                else if (provider === 'anthropic') {
                    const res = await fetch('https://api.anthropic.com/v1/messages', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'x-api-key': apiKey,
                            'anthropic-version': '2023-06-01',
                            ...privacy_dlp_1.ZERO_TRAINING_PRIVACY_HEADERS,
                        },
                        body: JSON.stringify({
                            model,
                            max_tokens: 1024,
                            system: `${safeSystemPrompt}${contextBlock}`,
                            messages: sanitizedMessages.map((m) => ({
                                role: m.role === 'assistant' ? 'assistant' : 'user',
                                content: m.content,
                            })),
                        }),
                        redirect: 'manual',
                        signal: AbortSignal.timeout(20000),
                    });
                    if (res.ok) {
                        const data = await res.json();
                        const answer = data?.content?.[0]?.text || 'ไม่สามารถประมวลผลคำตอบได้';
                        return { message: { role: 'assistant', content: answer }, tools_used: scopedTools.toolsUsed };
                    }
                }
            }
            catch (err) {
                this.logger.warn(`[AI COPILOT] External LLM call failed, using internal fallback: ${err.message}`);
            }
        }
        const live = ctx || (await this.buildSpokeLiveContext(currentUser));
        const q = userQuery.toLowerCase();
        const mutationNotice = scopedTools.mutationBlocked
            ? '⚠️ **นโยบายความปลอดภัย Read-Only:** AI Copilot ไม่สามารถแก้ไข เพิ่ม ลบ หรือระงับสิทธิ์ข้อมูลโดยตรงได้ กรุณาดำเนินการผ่านเมนูบนหน้าเว็บ Backoffice ด้วยตนเอง (แสดงข้อมูลปัจจุบันเพื่อประกอบการตรวจสอบด้านล่าง)\n\n'
            : '';
        if (scopedTools.structured.doc_lookup) {
            const d = scopedTools.structured.doc_lookup;
            return {
                message: {
                    role: 'assistant',
                    content: `${mutationNotice}🔎 **ข้อมูลใบสั่งผลิต DocNum \`${d.doc_num}\` (${live.role})**\n• พบในฐานข้อมูลใบสั่งผลิต: **${d.found_in_production_orders ? 'พบ' : 'ไม่พบ'}**\n• รหัสสินค้า: **${d.item_code || '-'}** (${d.item_name || '-'})\n• จำนวนแผนผลิต / ผลิตเสร็จ: **${d.planned_qty ?? '-'} / ${d.completed_qty ?? '-'}**\n• ยอดลงทะเบียนรับประกันสะสมใน Lot นี้: **${d.registered_units_count} รายการ**`,
                },
                tools_used: scopedTools.toolsUsed,
            };
        }
        if (q.includes('ลงทะเบียน') || q.includes('รับประกัน') || q.includes('สถิติ') || q.includes('กี่ชิ้น') || q.includes('ยอด') || q.includes('จังหวัด')) {
            const wo = scopedTools.structured.warranty_overview;
            const topProv = wo?.top_provinces?.length > 0
                ? `\n• จังหวัดยอดนิยม 3 อันดับแรก: ${wo.top_provinces
                    .slice(0, 3)
                    .map((p) => `${p.province} (${p.count})`)
                    .join(', ')}`
                : '';
            const regLine = live.totalRegistrations !== undefined
                ? `\n• รายการลงทะเบียนรับประกันสะสม: **${live.totalRegistrations} รายการ**${wo ? ` (7 วันล่าสุด ${wo.last_7_days}, 30 วันล่าสุด ${wo.last_30_days})` : ''}${topProv}`
                : '';
            const poLine = live.totalProductionOrders !== undefined
                ? `\n• จำนวนใบสั่งผลิต (Production Orders): **${live.totalProductionOrders} รายการ**`
                : '';
            return {
                message: {
                    role: 'assistant',
                    content: `${mutationNotice}📊 **สรุปข้อมูลตามสิทธิ์ (${live.role}) — ProRegis Local Assistant**${regLine}${poLine}\n• โหมด QR Code ปัจจุบัน: **${live.qrMode}**`,
                },
                tools_used: scopedTools.toolsUsed,
            };
        }
        if ((q.includes('ผู้ใช้') || q.includes('admin') || q.includes('บัญชี') || q.includes('sso') || q.includes('ciam')) &&
            live.role === user_entity_1.UserRole.SYSTEM_ADMIN) {
            const sec = scopedTools.structured.user_security_summary;
            const rotLine = sec
                ? `\n• บัญชี Local ที่ต้องเปลี่ยนรหัสผ่าน (90 วัน): **${sec.local_users_requiring_password_rotation} บัญชี**`
                : '';
            return {
                message: {
                    role: 'assistant',
                    content: `${mutationNotice}🛡️ **สถานะบัญชีผู้ดูแลระบบ & Central IAM (ProRegis Local Assistant)**\n• บัญชีผู้ดูแลในระบบทั้งหมด: **${live.totalUsers} บัญชี** (เปิดใช้งาน ${live.activeUsers} บัญชี)${rotLine}\n• Central IAM SSO: **${live.ssoEnabled ? 'เปิดใช้งาน (Enabled)' : 'ปิดใช้งาน (Disabled)'}**\n• โหมดฉุกเฉิน Break-Glass: **${live.breakGlassActive ? '⚠️ เปิดใช้งาน' : 'ปกติ (ปิด)'}**`,
                },
                tools_used: scopedTools.toolsUsed,
            };
        }
        const overviewLines = [`• โหมด QR Code: **${live.qrMode}**`];
        if (live.totalRegistrations !== undefined) {
            overviewLines.push(`• ยอดลงทะเบียนรับประกัน: **${live.totalRegistrations} รายการ**`);
        }
        if (live.totalProductionOrders !== undefined) {
            overviewLines.push(`• ใบสั่งผลิต SAP ในระบบ: **${live.totalProductionOrders} รายการ**`);
        }
        if (live.activeUsers !== undefined && live.totalUsers !== undefined) {
            overviewLines.push(`• ผู้ใช้งานหลังบ้านที่ Active: **${live.activeUsers}/${live.totalUsers} บัญชี**`);
        }
        return {
            message: {
                role: 'assistant',
                content: `${mutationNotice}🤖 **(ProRegis Local Assistant)**: ได้รับข้อความ *"${userQuery}"* เรียบร้อยแล้ว\n\n**ข้อมูลภาพรวมระบบตามสิทธิ์ (${live.role}):**\n${overviewLines.join('\n')}\n\n*(หมายเหตุ: กรุณาตั้งค่า AI API Key ในหน้า System Settings หากต้องการวิเคราะห์ภาษาธรรมชาติแบบเต็มรูปแบบ)*`,
            },
            tools_used: scopedTools.toolsUsed,
        };
    }
};
exports.CiamService = CiamService;
exports.CiamService = CiamService = CiamService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(system_setting_entity_1.SystemSetting)),
    __param(1, (0, typeorm_1.InjectRepository)(user_entity_1.User)),
    __param(2, (0, typeorm_1.InjectRepository)(registration_entity_1.Registration)),
    __param(3, (0, typeorm_1.InjectRepository)(production_order_entity_1.ProductionOrder)),
    __param(7, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        typeorm_2.Repository,
        typeorm_2.Repository,
        typeorm_2.Repository,
        users_service_1.UsersService,
        audit_service_1.AuditService,
        telegram_service_1.TelegramService,
        ai_tools_service_1.AiToolsService])
], CiamService);
//# sourceMappingURL=ciam.service.js.map