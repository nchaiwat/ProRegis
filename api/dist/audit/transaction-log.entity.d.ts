export declare class TransactionLog {
    id: number;
    category: string;
    action: string;
    status: string;
    ipAddress: string;
    message: string;
    details: string | null;
    recordsCount: number;
    durationMs: number;
    triggeredBy: string;
    eventId: number | null;
    severity: string;
    actorUsername: string | null;
    targetUsername: string | null;
    shippedToCiam: boolean;
    shippedAt: Date | null;
    createdAt: Date;
}
