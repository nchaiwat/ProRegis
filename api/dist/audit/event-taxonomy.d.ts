import type { TransactionLog } from './transaction-log.entity';
export type LogSeverity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export interface StandardEventMeta {
    eventId: number;
    standardCategory: string;
    actionType: string;
    severity: LogSeverity;
}
export declare function redactSecretsInString(value: string): string;
export declare function redactSecretsInValue(value: unknown): unknown;
export declare function resolveStandardEventMeta(params: {
    category?: string;
    action?: string;
    status?: string;
    details?: any;
    eventId?: number;
    severity?: string;
}): StandardEventMeta;
export declare function buildCiamIngestEvent(log: TransactionLog): {
    event_id: number;
    action_type: string;
    severity: LogSeverity;
    actor_username: string;
    target_username: string | null;
    status: "INFO" | "SUCCESS" | "FAILED" | "WARNING";
    reason: string;
    ip_address: string;
    external_event_id: string;
    occurred_at: string;
    details: Record<string, any> | null;
};
export declare function formatTransactionLogsExport(logs: TransactionLog[], format: 'csv' | 'json' | 'cef'): {
    content: string;
    contentType: string;
    extension: string;
};
