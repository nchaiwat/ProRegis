import { Repository } from 'typeorm';
import { AuditLog } from './audit-log.entity';
import { TransactionLog } from './transaction-log.entity';
export type TransactionLogShipper = (log: TransactionLog) => Promise<void> | void;
export declare function setTransactionLogShipper(fn: TransactionLogShipper | null): void;
export declare function normalizeAuditIp(ip?: string | null): string;
export interface TransactionLogFilters {
    limit?: number;
    eventId?: number;
    category?: string;
    severity?: string;
    status?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
}
export declare class AuditService {
    private readonly auditRepository;
    private readonly transactionLogRepository;
    constructor(auditRepository: Repository<AuditLog>, transactionLogRepository: Repository<TransactionLog>);
    logAction(actorUsername: string, action: string, resource: string, resourceId?: string | null, ipAddress?: string | null, userAgent?: string | null, details?: any): Promise<AuditLog>;
    recordTransactionLog(params: {
        category: 'ciam_sso' | 'security_break_glass' | 'system_setting' | 'security_bot_defense' | 'auth' | 'identity' | 'spoke_app' | string;
        action: string;
        status?: 'success' | 'failed' | 'warning' | 'info' | string;
        ipAddress?: string | null;
        message: string;
        details?: any;
        recordsCount?: number;
        durationMs?: number;
        triggeredBy: string;
        eventId?: number;
        severity?: string;
        actorUsername?: string | null;
        targetUsername?: string | null;
    }): Promise<TransactionLog>;
    getTransactionLogs(limit?: number): Promise<TransactionLog[]>;
    queryTransactionLogs(filters?: TransactionLogFilters): Promise<TransactionLog[]>;
    getUnshippedTransactionLogs(since: Date, limit?: number): Promise<TransactionLog[]>;
    markTransactionLogsShipped(ids: number[]): Promise<void>;
}
