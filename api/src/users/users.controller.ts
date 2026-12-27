import { Controller, Get, Post, Put, Delete, Body, Param, Req, Res, UseGuards, NotFoundException, BadRequestException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { UsersService } from './users.service';
import { UserRole, UserStatus } from './user.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard, Roles } from '../auth/roles.guard';
import { enforceEndpointRateLimit } from '../common/api-security';
import { AuditService } from '../audit/audit.service';
import { resolveClientIp } from '../auth/bot-defense';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SYSTEM_ADMIN') // Only SYSTEM_ADMIN can manage users
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  async getAllUsers() {
    const list = await this.usersService.findAll();
    // Map to remove password hashes for security (OWASP recommendation)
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

  @Post()
  async createUser(
    @Body() body: {
      username: string;
      passwordPlain: string;
      role: UserRole;
      firstName: string;
      lastName: string;
      department: string;
      email: string | null;
      mobile: string | null;
      telegramId: string | null;
      pinCode?: string | null;
      isAdAuth?: boolean;
    },
    @Req() req: Request,
  ) {
    const actor = (req as any).user?.username || 'admin';
    const ip = resolveClientIp(req);
    const user = await this.usersService.createUser(
      body.username,
      body.passwordPlain,
      body.role,
      body.firstName,
      body.lastName,
      body.department,
      body.email,
      body.mobile,
      body.telegramId,
      body.pinCode,
      body.isAdAuth,
    );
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

  @Put(':id')
  async updateUser(
    @Param('id') id: string,
    @Body() body: {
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
    @Req() req: Request,
  ) {
    const actor = (req as any).user?.username || 'admin';
    const ip = resolveClientIp(req);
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
      const disabled = user.status === UserStatus.SUSPENDED || user.status === UserStatus.LOCKED;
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

  @Put(':id/password-pin')
  async updatePasswordAndPin(
    @Param('id') id: string,
    @Body() body: { passwordPlain?: string; pinCode?: string | null; clearPin?: boolean },
    @Req() req: Request,
  ) {
    const actor = (req as any).user?.username || 'admin';
    const ip = resolveClientIp(req);
    const updatedUser = await this.usersService.updateUserPasswordAndPin(
      id,
      body.passwordPlain,
      body.pinCode,
      false,
      Boolean(body.clearPin),
    );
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

  @Post(':id/test-telegram')
  async testTelegram(
    @Param('id') id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    enforceEndpointRateLimit(req, res, 'test_telegram', 10, 60_000);
    const user = await this.usersService.findById(id);
    if (!user) {
      throw new NotFoundException('ไม่พบผู้ใช้ที่ระบุ');
    }
    if (!user.telegramId) {
      throw new BadRequestException('ผู้ใช้นี้ไม่มี Telegram ID สำหรับการส่งข้อความทดสอบ');
    }
    const result = await this.usersService.sendTestTelegramMessage(user);
    if (!result.success) {
      throw new BadRequestException(`ส่งข้อความทดสอบไปยัง Telegram ล้มเหลว: ${result.error || 'โปรดตรวจสอบ Telegram ID หรือ Token บอท'}`);
    }
    return {
      success: true,
      message: 'ส่งข้อความทดสอบไปยัง Telegram สำเร็จ',
    };
  }

  @Delete(':id')
  async deleteUser(@Param('id') id: string, @Req() req: Request) {
    const actor = (req as any).user?.username || 'admin';
    const ip = resolveClientIp(req);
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

  @Get('roles')
  async getAllRolePermissions() {
    return this.usersService.findAllRolePermissions();
  }

  @Put('roles/:roleName')
  async updateRolePermissions(
    @Param('roleName') roleName: string,
    @Body() body: { allowedMenus: string[] },
    @Req() req: Request,
  ) {
    const actor = (req as any).user?.username || 'admin';
    const ip = resolveClientIp(req);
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
}
