import type { Request, Response } from 'express';
export declare function timingSafeStringEqual(a: string, b: string): boolean;
export declare function assertSafeOutboundUrl(rawUrl: string, options?: {
    allowInternalHost?: boolean;
    requireHttpsInProd?: boolean;
    label?: string;
}): URL;
export declare function clampPagination(value: unknown, defaultVal: number, min: number, max: number): number;
export declare function buildCorsOriginChecker(envAllowedOrigins?: string): (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => void;
export declare class ScopedRateLimiter {
    private buckets;
    check(bucketKey: string, identifier: string, maxRequests: number, windowMs: number, bypassWhitelist?: boolean): {
        allowed: boolean;
        retryAfter: number;
    };
    clearBucket(bucketKey?: string): void;
}
export declare const scopedRateLimiter: ScopedRateLimiter;
export declare function enforceEndpointRateLimit(req: Request, res: Response | undefined, bucketKey: string, maxRequests: number, windowMs: number, customKey?: string): string;
