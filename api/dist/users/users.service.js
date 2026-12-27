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
exports.UsersService = exports.LOCAL_PASSWORD_EXPIRY_DAYS = void 0;
exports.isPinRoleAllowed = isPinRoleAllowed;
exports.validatePasswordComplexity = validatePasswordComplexity;
exports.isPasswordExpired = isPasswordExpired;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const user_entity_1 = require("./user.entity");
const role_permission_entity_1 = require("./role-permission.entity");
const telegram_service_1 = require("../telegram/telegram.service");
const bcrypt = __importStar(require("bcryptjs"));
exports.LOCAL_PASSWORD_EXPIRY_DAYS = 90;
function isPinRoleAllowed(role) {
    return role !== user_entity_1.UserRole.SYSTEM_ADMIN && role !== user_entity_1.UserRole.CRM_MANAGER;
}
function validatePasswordComplexity(password, username) {
    if (!password) {
        return 'กรุณาระบุรหัสผ่าน';
    }
    const pwd = password.trim();
    if (pwd.length < 8 || pwd.length > 16) {
        return `รหัสผ่านต้องมีความยาวระหว่าง 8 ถึง 16 ตัวอักษร (ปัจจุบัน ${pwd.length} ตัวอักษร)`;
    }
    if (!/[A-Z]/.test(pwd)) {
        return 'รหัสผ่านต้องมีตัวอักษรพิมพ์ใหญ่ (A-Z) อย่างน้อย 1 ตัว';
    }
    if (!/[a-z]/.test(pwd)) {
        return 'รหัสผ่านต้องมีตัวอักษรพิมพ์เล็ก (a-z) อย่างน้อย 1 ตัว';
    }
    if (!/[0-9]/.test(pwd)) {
        return 'รหัสผ่านต้องมีตัวเลข (0-9) อย่างน้อย 1 ตัว';
    }
    if (!/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?/~`]/.test(pwd)) {
        return 'รหัสผ่านต้องมีอักขระพิเศษ (!@#$%^&*...) อย่างน้อย 1 ตัว';
    }
    if (username && username.trim().length >= 3 && pwd.toLowerCase().includes(username.trim().toLowerCase())) {
        return 'รหัสผ่านต้องไม่มีชื่อผู้ใช้ (Username) ปะปนอยู่';
    }
    return null;
}
function isPasswordExpired(passwordChangedAt, createdAt) {
    const now = Date.now();
    const baseTime = passwordChangedAt
        ? new Date(passwordChangedAt).getTime()
        : createdAt
            ? new Date(createdAt).getTime()
            : now;
    const elapsedDays = Math.floor((now - baseTime) / (1000 * 60 * 60 * 24));
    const daysLeft = Math.max(0, exports.LOCAL_PASSWORD_EXPIRY_DAYS - elapsedDays);
    return {
        isExpired: elapsedDays >= exports.LOCAL_PASSWORD_EXPIRY_DAYS,
        daysLeft,
    };
}
let UsersService = class UsersService {
    userRepository;
    rolePermissionRepository;
    telegramService;
    constructor(userRepository, rolePermissionRepository, telegramService) {
        this.userRepository = userRepository;
        this.rolePermissionRepository = rolePermissionRepository;
        this.telegramService = telegramService;
    }
    async onApplicationBootstrap() {
        const permCount = await this.rolePermissionRepository.count();
        if (permCount === 0) {
            console.log('[PERMISSIONS SEED] Seeding default role permissions...');
            const defaultPermissions = [
                {
                    role: user_entity_1.UserRole.SYSTEM_ADMIN,
                    allowedMenus: ['dashboard', 'checker', 'generate', 'production-tracker', 'crm', 'users', 'groups', 'logs'],
                },
                {
                    role: user_entity_1.UserRole.QR_GENERATOR,
                    allowedMenus: ['checker', 'generate', 'production-tracker'],
                },
                {
                    role: user_entity_1.UserRole.CRM_MANAGER,
                    allowedMenus: ['dashboard', 'checker', 'crm'],
                },
            ];
            for (const p of defaultPermissions) {
                const permObj = this.rolePermissionRepository.create(p);
                await this.rolePermissionRepository.save(permObj);
            }
            console.log('[PERMISSIONS SEED] Seeding completed.');
        }
        const count = await this.userRepository.count();
        if (count === 0) {
            console.log('[USERS SEED] Seeding default back office users...');
            const adminPass = await bcrypt.hash('WindowAsia@2026', 10);
            const defaultUsers = [
                {
                    username: 'admin',
                    passwordHash: adminPass,
                    role: user_entity_1.UserRole.SYSTEM_ADMIN,
                    status: user_entity_1.UserStatus.ACTIVE,
                    firstName: 'System',
                    lastName: 'Admin',
                    department: 'IT',
                    email: 'admin@windowasia.com',
                    mobile: '061-419-3518',
                    telegramId: null,
                },
                {
                    username: 'factory1',
                    passwordHash: adminPass,
                    role: user_entity_1.UserRole.QR_GENERATOR,
                    status: user_entity_1.UserStatus.ACTIVE,
                    firstName: 'Factory',
                    lastName: 'One',
                    department: 'PD',
                    email: 'factory1@windowasia.com',
                    mobile: '081-234-5679',
                    telegramId: null,
                },
                {
                    username: 'crm1',
                    passwordHash: adminPass,
                    role: user_entity_1.UserRole.CRM_MANAGER,
                    status: user_entity_1.UserStatus.ACTIVE,
                    firstName: 'CRM',
                    lastName: 'One',
                    department: 'CS',
                    email: 'crm1@windowasia.com',
                    mobile: '081-234-5680',
                    telegramId: null,
                },
            ];
            for (const u of defaultUsers) {
                const userObj = this.userRepository.create(u);
                await this.userRepository.save(userObj);
            }
            console.log('[USERS SEED] Seeding completed.');
        }
        const adminPerm = await this.rolePermissionRepository.findOne({ where: { role: user_entity_1.UserRole.SYSTEM_ADMIN } });
        if (adminPerm) {
            if (!adminPerm.allowedMenus.includes('product-images')) {
                adminPerm.allowedMenus.push('product-images');
                await this.rolePermissionRepository.save(adminPerm);
            }
        }
        const editorPerm = await this.rolePermissionRepository.findOne({ where: { role: user_entity_1.UserRole.IMAGE_EDITOR } });
        if (!editorPerm) {
            const p = this.rolePermissionRepository.create({
                role: user_entity_1.UserRole.IMAGE_EDITOR,
                allowedMenus: ['product-images', 'checker'],
            });
            await this.rolePermissionRepository.save(p);
        }
        const editorUser = await this.userRepository.findOne({ where: { username: 'image_editor' } });
        if (!editorUser) {
            const editorPass = await bcrypt.hash('WindowAsia@2026', 10);
            const u = this.userRepository.create({
                username: 'image_editor',
                passwordHash: editorPass,
                role: user_entity_1.UserRole.IMAGE_EDITOR,
                status: user_entity_1.UserStatus.ACTIVE,
                firstName: 'Image',
                lastName: 'Editor',
                department: 'Design',
                email: 'design@windowasia.com',
                mobile: '088-888-8888',
                telegramId: null,
            });
            await this.userRepository.save(u);
        }
    }
    async findByUsername(username) {
        return this.userRepository
            .createQueryBuilder('user')
            .where('LOWER(user.username) = LOWER(:username)', { username: username.trim() })
            .getOne();
    }
    async findById(id) {
        return this.userRepository.findOne({ where: { id } });
    }
    async findAll() {
        return this.userRepository.find({
            order: { username: 'ASC' },
        });
    }
    async createUser(username, passwordPlain, role, firstName, lastName, department, email, mobile, telegramId, pinCode, isAdAuth) {
        const existing = await this.findByUsername(username.trim());
        if (existing) {
            throw new common_1.BadRequestException('ชื่อผู้ใช้นี้มีอยู่ในระบบแล้ว');
        }
        if (!isAdAuth && passwordPlain) {
            const complexityError = validatePasswordComplexity(passwordPlain, username);
            if (complexityError) {
                throw new common_1.BadRequestException(complexityError);
            }
        }
        else if (!passwordPlain || passwordPlain.length < 8) {
            throw new common_1.BadRequestException('รหัสผ่านต้องมีความยาวไม่น้อยกว่า 8 ตัวอักษร');
        }
        let pinHash = null;
        if (pinCode && pinCode.trim()) {
            if (!isPinRoleAllowed(role)) {
                throw new common_1.BadRequestException('ไม่อนุญาตให้ตั้ง PIN Code สำหรับบทบาทผู้ดูแลระบบหรือผู้จัดการ (Admin/Manager)');
            }
            if (!/^\d{6}$/.test(pinCode.trim())) {
                throw new common_1.BadRequestException('PIN Code ต้องเป็นตัวเลข 6 หลักเท่านั้น');
            }
            pinHash = await bcrypt.hash(pinCode.trim(), 10);
        }
        const passwordHash = await bcrypt.hash(passwordPlain, 10);
        const now = new Date();
        const newUser = this.userRepository.create({
            username: username.trim(),
            passwordHash,
            role,
            status: user_entity_1.UserStatus.ACTIVE,
            firstName: firstName || '',
            lastName: lastName || '',
            department: department || '',
            email: email || null,
            mobile: mobile || null,
            telegramId: telegramId || null,
            pinCode: null,
            pinHash,
            isAdAuth: isAdAuth || false,
            passwordChangedAt: now,
            mustChangePassword: false,
        });
        return this.userRepository.save(newUser);
    }
    async updateUser(id, data) {
        const user = await this.findById(id);
        if (!user) {
            throw new common_1.NotFoundException('ไม่พบผู้ใช้ที่ระบุ');
        }
        const nextRole = data.role;
        if (data.pinCode && data.pinCode.trim()) {
            if (!isPinRoleAllowed(nextRole)) {
                throw new common_1.BadRequestException('ไม่อนุญาตให้ตั้ง PIN Code สำหรับบทบาทผู้ดูแลระบบหรือผู้จัดการ (Admin/Manager)');
            }
            if (!/^\d{6}$/.test(data.pinCode.trim())) {
                throw new common_1.BadRequestException('PIN Code ต้องเป็นตัวเลข 6 หลักเท่านั้น');
            }
            user.pinHash = await bcrypt.hash(data.pinCode.trim(), 10);
            user.pinCode = null;
        }
        else if (data.clearPin || !isPinRoleAllowed(nextRole)) {
            user.pinHash = null;
            user.pinCode = null;
        }
        user.role = data.role;
        user.status = data.status;
        user.firstName = data.firstName || '';
        user.lastName = data.lastName || '';
        user.department = data.department || '';
        user.email = data.email || null;
        user.mobile = data.mobile || null;
        user.telegramId = data.telegramId || null;
        user.isAdAuth = data.isAdAuth !== undefined ? data.isAdAuth : user.isAdAuth;
        if (data.status === user_entity_1.UserStatus.ACTIVE) {
            user.failedAttempts = 0;
            user.lockedUntil = null;
        }
        return this.userRepository.save(user);
    }
    async updateUserPasswordAndPin(id, passwordPlain, pinCode, isPasswordCachedFromAd = false, clearPin = false) {
        const user = await this.findById(id);
        if (!user) {
            throw new common_1.NotFoundException('ไม่พบผู้ใช้ที่ระบุ');
        }
        if (passwordPlain) {
            if (!user.isAdAuth) {
                const complexityError = validatePasswordComplexity(passwordPlain, user.username);
                if (complexityError) {
                    throw new common_1.BadRequestException(complexityError);
                }
            }
            else if (passwordPlain.length < 8) {
                throw new common_1.BadRequestException('รหัสผ่านต้องมีความยาวไม่น้อยกว่า 8 ตัวอักษร');
            }
            user.passwordHash = await bcrypt.hash(passwordPlain, 10);
            user.isPasswordCachedFromAd = isPasswordCachedFromAd;
            user.passwordChangedAt = new Date();
            user.mustChangePassword = false;
        }
        if (clearPin || pinCode === null) {
            user.pinHash = null;
            user.pinCode = null;
        }
        else if (pinCode !== undefined && pinCode.trim() !== '') {
            if (!isPinRoleAllowed(user.role)) {
                throw new common_1.BadRequestException('ไม่อนุญาตให้ตั้ง PIN Code สำหรับบทบาทผู้ดูแลระบบหรือผู้จัดการ (Admin/Manager)');
            }
            if (!/^\d{6}$/.test(pinCode.trim())) {
                throw new common_1.BadRequestException('PIN Code ต้องเป็นตัวเลข 6 หลักเท่านั้น');
            }
            user.pinHash = await bcrypt.hash(pinCode.trim(), 10);
            user.pinCode = null;
        }
        return this.userRepository.save(user);
    }
    async migrateLegacyPinToHash(user, plainPin) {
        user.pinHash = await bcrypt.hash(plainPin, 10);
        user.pinCode = null;
        await this.userRepository.save(user);
    }
    async deleteUser(id) {
        const user = await this.findById(id);
        if (!user) {
            throw new common_1.NotFoundException('ไม่พบผู้ใช้ที่ระบุ');
        }
        if (user.username === 'admin') {
            throw new common_1.BadRequestException('ไม่สามารถลบผู้ดูแลระบบหลัก (admin) ได้');
        }
        await this.userRepository.delete(id);
    }
    async recordFailedAttempt(user) {
        user.failedAttempts += 1;
        if (user.failedAttempts >= 5) {
            user.status = user_entity_1.UserStatus.LOCKED;
            const lockoutTime = new Date();
            lockoutTime.setMinutes(lockoutTime.getMinutes() + 15);
            user.lockedUntil = lockoutTime;
            console.log(`[AUTH] User ${user.username} locked out until ${lockoutTime.toISOString()} due to excessive failures.`);
        }
        await this.userRepository.save(user);
    }
    async resetFailedAttempts(user) {
        if (user.failedAttempts > 0 || user.lockedUntil) {
            user.failedAttempts = 0;
            user.lockedUntil = null;
            await this.userRepository.save(user);
        }
    }
    async recordSuccessfulLogin(user) {
        user.failedAttempts = 0;
        user.lockedUntil = null;
        user.lastLogin = new Date();
        await this.userRepository.save(user);
    }
    async sendTestTelegramMessage(user) {
        if (!user.telegramId)
            return { success: false, error: 'ไม่มี Telegram ID' };
        const timeStr = (0, telegram_service_1.formatThaiDateTime)(new Date());
        const message = [
            `🪟 <b>ProRegis</b> · ${timeStr}`,
            `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
            `📝 <b>ข้อความทดสอบการเชื่อมต่อ (Test Connection)</b>\n`,
            `👤 <b>ผู้รับทดสอบ:</b> ${user.firstName} ${user.lastName} (${user.username})`,
            `🔑 <b>User ID:</b> ${user.username}`,
            `🏢 <b>แผนก:</b> ${user.department || '-'}`,
            `📧 <b>อีเมล:</b> ${user.email || '-'}`,
            `📞 <b>เบอร์โทร:</b> ${user.mobile || '-'}`,
            `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
            `🔍 <i>นี่คือการทดสอบการเชื่อมต่อระบบ หากได้รับข้อความนี้แสดงว่าบอทพร้อมทำงานแล้ว</i>`
        ].join('\n');
        return this.telegramService.sendDirectMessage(user.telegramId, message);
    }
    async findAllowedMenusByRole(role) {
        const perm = await this.rolePermissionRepository.findOne({ where: { role } });
        return perm ? perm.allowedMenus : [];
    }
    async findAllRolePermissions() {
        return this.rolePermissionRepository.find({ order: { role: 'ASC' } });
    }
    async updateRolePermissions(role, allowedMenus) {
        const sanitizedMenus = role === user_entity_1.UserRole.SYSTEM_ADMIN
            ? allowedMenus
            : (allowedMenus || []).filter((menu) => menu !== 'settings');
        let perm = await this.rolePermissionRepository.findOne({ where: { role } });
        if (!perm) {
            perm = this.rolePermissionRepository.create({ role, allowedMenus: sanitizedMenus });
        }
        else {
            perm.allowedMenus = sanitizedMenus;
        }
        return this.rolePermissionRepository.save(perm);
    }
    async findUsersByRole(role) {
        return this.userRepository.find({ where: { role } });
    }
};
exports.UsersService = UsersService;
exports.UsersService = UsersService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(user_entity_1.User)),
    __param(1, (0, typeorm_1.InjectRepository)(role_permission_entity_1.RolePermission)),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        typeorm_2.Repository,
        telegram_service_1.TelegramService])
], UsersService);
//# sourceMappingURL=users.service.js.map