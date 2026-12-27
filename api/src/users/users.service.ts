import { Injectable, OnApplicationBootstrap, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, UserRole, UserStatus } from './user.entity';
import { RolePermission } from './role-permission.entity';
import { TelegramService, formatThaiDateTime } from '../telegram/telegram.service';
import * as bcrypt from 'bcryptjs';

export const LOCAL_PASSWORD_EXPIRY_DAYS = 90;

export function isPinRoleAllowed(role: UserRole): boolean {
  return role !== UserRole.SYSTEM_ADMIN && role !== UserRole.CRM_MANAGER;
}

export function validatePasswordComplexity(password: string, username?: string): string | null {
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

export function isPasswordExpired(
  passwordChangedAt: Date | null,
  createdAt?: Date,
): { isExpired: boolean; daysLeft: number } {
  const now = Date.now();
  const baseTime = passwordChangedAt
    ? new Date(passwordChangedAt).getTime()
    : createdAt
      ? new Date(createdAt).getTime()
      : now;
  const elapsedDays = Math.floor((now - baseTime) / (1000 * 60 * 60 * 24));
  const daysLeft = Math.max(0, LOCAL_PASSWORD_EXPIRY_DAYS - elapsedDays);
  return {
    isExpired: elapsedDays >= LOCAL_PASSWORD_EXPIRY_DAYS,
    daysLeft,
  };
}

@Injectable()
export class UsersService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(RolePermission)
    private readonly rolePermissionRepository: Repository<RolePermission>,
    private readonly telegramService: TelegramService,
  ) {}

  // Seed default users and permissions on startup if table is empty
  async onApplicationBootstrap() {
    // 1. Seed Role Permissions
    const permCount = await this.rolePermissionRepository.count();
    if (permCount === 0) {
      console.log('[PERMISSIONS SEED] Seeding default role permissions...');
      const defaultPermissions = [
        {
          role: UserRole.SYSTEM_ADMIN,
          allowedMenus: ['dashboard', 'checker', 'generate', 'production-tracker', 'crm', 'users', 'groups', 'logs'],
        },
        {
          role: UserRole.QR_GENERATOR,
          allowedMenus: ['checker', 'generate', 'production-tracker'],
        },
        {
          role: UserRole.CRM_MANAGER,
          allowedMenus: ['dashboard', 'checker', 'crm'],
        },
      ];

      for (const p of defaultPermissions) {
        const permObj = this.rolePermissionRepository.create(p);
        await this.rolePermissionRepository.save(permObj);
      }
      console.log('[PERMISSIONS SEED] Seeding completed.');
    }

    // 2. Seed Users
    const count = await this.userRepository.count();
    if (count === 0) {
      console.log('[USERS SEED] Seeding default back office users...');
      
      const adminPass = await bcrypt.hash('WindowAsia@2026', 10);
      
      const defaultUsers = [
        {
          username: 'admin',
          passwordHash: adminPass,
          role: UserRole.SYSTEM_ADMIN,
          status: UserStatus.ACTIVE,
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
          role: UserRole.QR_GENERATOR,
          status: UserStatus.ACTIVE,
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
          role: UserRole.CRM_MANAGER,
          status: UserStatus.ACTIVE,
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

    // Ensure SYSTEM_ADMIN has 'product-images' menu
    const adminPerm = await this.rolePermissionRepository.findOne({ where: { role: UserRole.SYSTEM_ADMIN } });
    if (adminPerm) {
      if (!adminPerm.allowedMenus.includes('product-images')) {
        adminPerm.allowedMenus.push('product-images');
        await this.rolePermissionRepository.save(adminPerm);
      }
    }

    // Ensure IMAGE_EDITOR permissions exist
    const editorPerm = await this.rolePermissionRepository.findOne({ where: { role: UserRole.IMAGE_EDITOR } });
    if (!editorPerm) {
      const p = this.rolePermissionRepository.create({
        role: UserRole.IMAGE_EDITOR,
        allowedMenus: ['product-images', 'checker'],
      });
      await this.rolePermissionRepository.save(p);
    }

    // Ensure default image_editor user exists
    const editorUser = await this.userRepository.findOne({ where: { username: 'image_editor' } });
    if (!editorUser) {
      const editorPass = await bcrypt.hash('WindowAsia@2026', 10);
      const u = this.userRepository.create({
        username: 'image_editor',
        passwordHash: editorPass,
        role: UserRole.IMAGE_EDITOR,
        status: UserStatus.ACTIVE,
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

  async findByUsername(username: string): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .where('LOWER(user.username) = LOWER(:username)', { username: username.trim() })
      .getOne();
  }

  async findById(id: string): Promise<User | null> {
    return this.userRepository.findOne({ where: { id } });
  }

  async findAll(): Promise<User[]> {
    return this.userRepository.find({
      order: { username: 'ASC' },
    });
  }

  async createUser(
    username: string,
    passwordPlain: string,
    role: UserRole,
    firstName: string,
    lastName: string,
    department: string,
    email: string | null,
    mobile: string | null,
    telegramId: string | null,
    pinCode?: string | null,
    isAdAuth?: boolean,
  ): Promise<User> {
    // Validate username uniqueness
    const existing = await this.findByUsername(username.trim());
    if (existing) {
      throw new BadRequestException('ชื่อผู้ใช้นี้มีอยู่ในระบบแล้ว');
    }

    // Validate password complexity according to Enterprise Standard (v2.12.0)
    if (!isAdAuth && passwordPlain) {
      const complexityError = validatePasswordComplexity(passwordPlain, username);
      if (complexityError) {
        throw new BadRequestException(complexityError);
      }
    } else if (!passwordPlain || passwordPlain.length < 8) {
      throw new BadRequestException('รหัสผ่านต้องมีความยาวไม่น้อยกว่า 8 ตัวอักษร');
    }
    
    // Validate PIN Code if provided (OWASP API2: operational roles only, stored as bcrypt hash)
    let pinHash: string | null = null;
    if (pinCode && pinCode.trim()) {
      if (!isPinRoleAllowed(role)) {
        throw new BadRequestException('ไม่อนุญาตให้ตั้ง PIN Code สำหรับบทบาทผู้ดูแลระบบหรือผู้จัดการ (Admin/Manager)');
      }
      if (!/^\d{6}$/.test(pinCode.trim())) {
        throw new BadRequestException('PIN Code ต้องเป็นตัวเลข 6 หลักเท่านั้น');
      }
      pinHash = await bcrypt.hash(pinCode.trim(), 10);
    }

    const passwordHash = await bcrypt.hash(passwordPlain, 10);
    const now = new Date();
    const newUser = this.userRepository.create({
      username: username.trim(),
      passwordHash,
      role,
      status: UserStatus.ACTIVE,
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

  async updateUser(
    id: string,
    data: {
      role: UserRole;
      status: UserStatus;
      firstName: string;
      lastName: string;
      department: string;
      email: string | null;
      mobile: string | null;
      telegramId: string | null;
      pinCode?: string | null;
      clearPin?: boolean;
      isAdAuth?: boolean;
    },
  ): Promise<User> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('ไม่พบผู้ใช้ที่ระบุ');
    }

    const nextRole = data.role;
    if (data.pinCode && data.pinCode.trim()) {
      if (!isPinRoleAllowed(nextRole)) {
        throw new BadRequestException('ไม่อนุญาตให้ตั้ง PIN Code สำหรับบทบาทผู้ดูแลระบบหรือผู้จัดการ (Admin/Manager)');
      }
      if (!/^\d{6}$/.test(data.pinCode.trim())) {
        throw new BadRequestException('PIN Code ต้องเป็นตัวเลข 6 หลักเท่านั้น');
      }
      user.pinHash = await bcrypt.hash(data.pinCode.trim(), 10);
      user.pinCode = null;
    } else if (data.clearPin || !isPinRoleAllowed(nextRole)) {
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

    if (data.status === UserStatus.ACTIVE) {
      user.failedAttempts = 0;
      user.lockedUntil = null;
    }

    return this.userRepository.save(user);
  }

  async updateUserPasswordAndPin(
    id: string,
    passwordPlain?: string,
    pinCode?: string | null,
    isPasswordCachedFromAd = false,
    clearPin = false,
  ): Promise<User> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('ไม่พบผู้ใช้ที่ระบุ');
    }

    if (passwordPlain) {
      if (!user.isAdAuth) {
        const complexityError = validatePasswordComplexity(passwordPlain, user.username);
        if (complexityError) {
          throw new BadRequestException(complexityError);
        }
      } else if (passwordPlain.length < 8) {
        throw new BadRequestException('รหัสผ่านต้องมีความยาวไม่น้อยกว่า 8 ตัวอักษร');
      }
      user.passwordHash = await bcrypt.hash(passwordPlain, 10);
      user.isPasswordCachedFromAd = isPasswordCachedFromAd;
      user.passwordChangedAt = new Date();
      user.mustChangePassword = false;
    }

    if (clearPin || pinCode === null) {
      user.pinHash = null;
      user.pinCode = null;
    } else if (pinCode !== undefined && pinCode.trim() !== '') {
      if (!isPinRoleAllowed(user.role)) {
        throw new BadRequestException('ไม่อนุญาตให้ตั้ง PIN Code สำหรับบทบาทผู้ดูแลระบบหรือผู้จัดการ (Admin/Manager)');
      }
      if (!/^\d{6}$/.test(pinCode.trim())) {
        throw new BadRequestException('PIN Code ต้องเป็นตัวเลข 6 หลักเท่านั้น');
      }
      user.pinHash = await bcrypt.hash(pinCode.trim(), 10);
      user.pinCode = null;
    }

    return this.userRepository.save(user);
  }

  async migrateLegacyPinToHash(user: User, plainPin: string): Promise<void> {
    user.pinHash = await bcrypt.hash(plainPin, 10);
    user.pinCode = null;
    await this.userRepository.save(user);
  }

  async deleteUser(id: string): Promise<void> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('ไม่พบผู้ใช้ที่ระบุ');
    }
    if (user.username === 'admin') {
      throw new BadRequestException('ไม่สามารถลบผู้ดูแลระบบหลัก (admin) ได้');
    }
    await this.userRepository.delete(id);
  }

  // Record failed login attempt and check lock eligibility
  async recordFailedAttempt(user: User): Promise<void> {
    user.failedAttempts += 1;
    if (user.failedAttempts >= 5) {
      user.status = UserStatus.LOCKED;
      const lockoutTime = new Date();
      lockoutTime.setMinutes(lockoutTime.getMinutes() + 15); // Lock for 15 minutes
      user.lockedUntil = lockoutTime;
      console.log(`[AUTH] User ${user.username} locked out until ${lockoutTime.toISOString()} due to excessive failures.`);
    }
    await this.userRepository.save(user);
  }

  // Reset failed attempts upon successful login
  async resetFailedAttempts(user: User): Promise<void> {
    if (user.failedAttempts > 0 || user.lockedUntil) {
      user.failedAttempts = 0;
      user.lockedUntil = null;
      await this.userRepository.save(user);
    }
  }

  async recordSuccessfulLogin(user: User): Promise<void> {
    user.failedAttempts = 0;
    user.lockedUntil = null;
    user.lastLogin = new Date();
    await this.userRepository.save(user);
  }

  async sendTestTelegramMessage(user: User): Promise<{ success: boolean; error?: string }> {
    if (!user.telegramId) return { success: false, error: 'ไม่มี Telegram ID' };
    const timeStr = formatThaiDateTime(new Date());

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

  // Find allowed menus for a specific role
  async findAllowedMenusByRole(role: string): Promise<string[]> {
    const perm = await this.rolePermissionRepository.findOne({ where: { role } });
    return perm ? perm.allowedMenus : [];
  }

  // Get all role permissions
  async findAllRolePermissions(): Promise<RolePermission[]> {
    return this.rolePermissionRepository.find({ order: { role: 'ASC' } });
  }

  // Update allowed menus for a role (Section 17.1: settings strictly reserved for SYSTEM_ADMIN)
  async updateRolePermissions(role: string, allowedMenus: string[]): Promise<RolePermission> {
    const sanitizedMenus =
      role === UserRole.SYSTEM_ADMIN
        ? allowedMenus
        : (allowedMenus || []).filter((menu) => menu !== 'settings');
    let perm = await this.rolePermissionRepository.findOne({ where: { role } });
    if (!perm) {
      perm = this.rolePermissionRepository.create({ role, allowedMenus: sanitizedMenus });
    } else {
      perm.allowedMenus = sanitizedMenus;
    }
    return this.rolePermissionRepository.save(perm);
  }

  // Find users by role
  async findUsersByRole(role: UserRole): Promise<User[]> {
    return this.userRepository.find({ where: { role } });
  }
}
