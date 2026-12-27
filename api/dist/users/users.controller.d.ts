import type { Request, Response } from 'express';
import { UsersService } from './users.service';
import { UserRole, UserStatus } from './user.entity';
import { AuditService } from '../audit/audit.service';
export declare class UsersController {
    private readonly usersService;
    private readonly auditService;
    constructor(usersService: UsersService, auditService: AuditService);
    getAllUsers(): Promise<{
        id: string;
        systemSeqId: number;
        username: string;
        firstName: string;
        lastName: string;
        department: string;
        email: string | null;
        mobile: string | null;
        telegramId: string | null;
        pinCode: null;
        hasPinCode: boolean;
        lastLogin: Date | null;
        role: UserRole;
        status: UserStatus;
        failedAttempts: number;
        lockedUntil: Date | null;
        isAdAuth: boolean;
        passwordChangedAt: Date | null;
        mustChangePassword: boolean;
        createdAt: Date;
    }[]>;
    createUser(body: {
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
    }, req: Request): Promise<{
        success: boolean;
        message: string;
        user: {
            id: string;
            username: string;
            role: UserRole;
            status: UserStatus;
        };
    }>;
    updateUser(id: string, body: {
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
    }, req: Request): Promise<{
        success: boolean;
        message: string;
        user: {
            id: string;
            username: string;
            role: UserRole;
            status: UserStatus;
        };
    }>;
    updatePasswordAndPin(id: string, body: {
        passwordPlain?: string;
        pinCode?: string | null;
        clearPin?: boolean;
    }, req: Request): Promise<{
        success: boolean;
        message: string;
    }>;
    testTelegram(id: string, req: Request, res: Response): Promise<{
        success: boolean;
        message: string;
    }>;
    deleteUser(id: string, req: Request): Promise<{
        success: boolean;
        message: string;
    }>;
    getAllRolePermissions(): Promise<import("./role-permission.entity").RolePermission[]>;
    updateRolePermissions(roleName: string, body: {
        allowedMenus: string[];
    }, req: Request): Promise<{
        success: boolean;
        message: string;
        data: import("./role-permission.entity").RolePermission;
    }>;
}
