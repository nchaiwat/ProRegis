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
Object.defineProperty(exports, "__esModule", { value: true });
exports.scopedRateLimiter = exports.ScopedRateLimiter = void 0;
exports.timingSafeStringEqual = timingSafeStringEqual;
exports.assertSafeOutboundUrl = assertSafeOutboundUrl;
exports.clampPagination = clampPagination;
exports.buildCorsOriginChecker = buildCorsOriginChecker;
exports.enforceEndpointRateLimit = enforceEndpointRateLimit;
const crypto = __importStar(require("crypto"));
const common_1 = require("@nestjs/common");
const bot_defense_1 = require("../auth/bot-defense");
const CORPORATE_WHITELIST_IPS = new Set([
    '127.0.0.1',
    '::1',
    'localhost',
    '172.18.0.1',
    '157.173.219.153',
    '49.231.185.245',
    '58.8.190.63',
]);
function timingSafeStringEqual(a, b) {
    const hashA = crypto.createHash('sha256').update(String(a ?? ''), 'utf8').digest();
    const hashB = crypto.createHash('sha256').update(String(b ?? ''), 'utf8').digest();
    return crypto.timingSafeEqual(hashA, hashB);
}
function isLinkLocalOrMetadataHost(hostname) {
    const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!host)
        return true;
    if (host === 'metadata.google.internal' ||
        host === 'metadata.goog' ||
        host === '0.0.0.0' ||
        host === 'fd00:ec2::254') {
        return true;
    }
    if (/^fe[89ab][0-9a-f]:/i.test(host)) {
        return true;
    }
    if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) {
        return true;
    }
    return false;
}
function isPrivateOrLocalHost(hostname) {
    const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (host === 'localhost' ||
        host === '::1' ||
        host === 'host.docker.internal' ||
        host.endsWith('.local') ||
        host.endsWith('.internal')) {
        return true;
    }
    if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
        return true;
    }
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
        return true;
    }
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) {
        return true;
    }
    const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (match172) {
        const second = Number(match172[1]);
        if (second >= 16 && second <= 31) {
            return true;
        }
    }
    if (/^f[cd][0-9a-f]{2}:/i.test(host)) {
        return true;
    }
    return false;
}
function assertSafeOutboundUrl(rawUrl, options) {
    const label = options?.label || 'URL';
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
        throw new common_1.BadRequestException(`${label} ไม่สามารถเป็นค่าว่างได้`);
    }
    let parsed;
    try {
        parsed = new URL(trimmed);
    }
    catch {
        throw new common_1.BadRequestException(`${label} มีรูปแบบไม่ถูกต้อง`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new common_1.BadRequestException(`${label} ต้องขึ้นต้นด้วย http:// หรือ https:// เท่านั้น`);
    }
    if (parsed.username || parsed.password) {
        throw new common_1.BadRequestException(`${label} ไม่อนุญาตให้ฝัง Username หรือ Password ใน URL`);
    }
    if (isLinkLocalOrMetadataHost(parsed.hostname)) {
        throw new common_1.BadRequestException(`${label} ไม่อนุญาตให้เชื่อมต่อไปยัง Cloud Metadata หรือ Link-Local IP`);
    }
    const isProd = process.env.NODE_ENV === 'production';
    const allowInternal = Boolean(options?.allowInternalHost);
    if (!allowInternal && isPrivateOrLocalHost(parsed.hostname)) {
        const isDevLoopback = !isProd && (parsed.hostname === 'localhost' || parsed.hostname.startsWith('127.'));
        if (!isDevLoopback) {
            throw new common_1.BadRequestException(`${label} ไม่อนุญาตให้เชื่อมต่อไปยัง Private หรือ Internal IP โดยตรง`);
        }
    }
    if (options?.requireHttpsInProd && isProd && parsed.protocol !== 'https:') {
        throw new common_1.BadRequestException(`${label} ต้องใช้ HTTPS บนสภาพแวดล้อม Production`);
    }
    return parsed;
}
function clampPagination(value, defaultVal, min, max) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) {
        return defaultVal;
    }
    return Math.min(max, Math.max(min, parsed));
}
function buildCorsOriginChecker(envAllowedOrigins) {
    const defaultProdOrigins = [
        'https://proregis.windowasia.com',
        'https://ciam.windowasia.com',
    ];
    const extraRaw = envAllowedOrigins ?? process.env.CORS_ALLOWED_ORIGINS ?? '';
    const extraOrigins = extraRaw
        .split(',')
        .map((s) => s.trim().replace(/\/+$/, ''))
        .filter(Boolean);
    const allowlist = new Set([...defaultProdOrigins, ...extraOrigins]);
    const isProd = process.env.NODE_ENV === 'production';
    return (origin, callback) => {
        if (!origin) {
            return callback(null, true);
        }
        const normalized = origin.trim().replace(/\/+$/, '');
        if (allowlist.has(normalized)) {
            return callback(null, true);
        }
        if (!isProd) {
            if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) {
                return callback(null, true);
            }
            if (/^https?:\/\/(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?$/i.test(normalized)) {
                return callback(null, true);
            }
        }
        return callback(null, false);
    };
}
class ScopedRateLimiter {
    buckets = new Map();
    check(bucketKey, identifier, maxRequests, windowMs, bypassWhitelist = false) {
        const cleanId = String(identifier || '').trim();
        if (!bypassWhitelist && (!cleanId || CORPORATE_WHITELIST_IPS.has(cleanId))) {
            return { allowed: true, retryAfter: 0 };
        }
        const now = Date.now();
        const mapKey = `${bucketKey}:${cleanId}`;
        const timestamps = (this.buckets.get(mapKey) || []).filter((ts) => now - ts < windowMs);
        if (timestamps.length >= maxRequests) {
            const oldest = timestamps[0];
            const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
            this.buckets.set(mapKey, timestamps);
            return { allowed: false, retryAfter };
        }
        timestamps.push(now);
        this.buckets.set(mapKey, timestamps);
        if (this.buckets.size > 5000) {
            for (const [k, list] of this.buckets.entries()) {
                if (list.length === 0 || now - list[list.length - 1] > 15 * 60 * 1000) {
                    this.buckets.delete(k);
                }
            }
        }
        return { allowed: true, retryAfter: 0 };
    }
    clearBucket(bucketKey) {
        if (!bucketKey) {
            this.buckets.clear();
            return;
        }
        const prefix = `${bucketKey}:`;
        for (const k of this.buckets.keys()) {
            if (k.startsWith(prefix)) {
                this.buckets.delete(k);
            }
        }
    }
}
exports.ScopedRateLimiter = ScopedRateLimiter;
exports.scopedRateLimiter = new ScopedRateLimiter();
function enforceEndpointRateLimit(req, res, bucketKey, maxRequests, windowMs, customKey) {
    const clientIp = (0, bot_defense_1.resolveClientIp)(req);
    if (CORPORATE_WHITELIST_IPS.has(clientIp)) {
        return clientIp;
    }
    const identifier = customKey ? `${clientIp}:${customKey}` : clientIp;
    const check = exports.scopedRateLimiter.check(bucketKey, identifier, maxRequests, windowMs, false);
    if (!check.allowed) {
        res?.setHeader?.('Retry-After', String(check.retryAfter));
        throw new common_1.HttpException({
            statusCode: common_1.HttpStatus.TOO_MANY_REQUESTS,
            detail: `คำขอถี่เกินกำหนด กรุณารอ ${check.retryAfter} วินาที แล้วลองใหม่อีกครั้ง`,
            message: `คำขอถี่เกินกำหนด กรุณารอ ${check.retryAfter} วินาที แล้วลองใหม่อีกครั้ง`,
            retry_after: check.retryAfter,
        }, common_1.HttpStatus.TOO_MANY_REQUESTS);
    }
    return clientIp;
}
//# sourceMappingURL=api-security.js.map