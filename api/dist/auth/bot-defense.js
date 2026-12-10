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
exports.spokeRateLimiter = exports.MAX_CHALLENGE_AGE_MS = exports.MIN_HUMAN_ELAPSED_MS = void 0;
exports.createLoginChallenge = createLoginChallenge;
exports.verifyLoginChallenge = verifyLoginChallenge;
exports.resolveClientIp = resolveClientIp;
exports.evaluateRateLimitOnly = evaluateRateLimitOnly;
exports.evaluateBotDefense = evaluateBotDefense;
const crypto = __importStar(require("crypto"));
const common_1 = require("@nestjs/common");
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 10;
exports.MIN_HUMAN_ELAPSED_MS = 350;
exports.MAX_CHALLENGE_AGE_MS = 24 * 60 * 60 * 1000;
function getChallengeSecret(override) {
    return override || process.env.JWT_SECRET || 'WindowAsiaJWTSecretKey2026';
}
function createLoginChallenge(secretKey) {
    const server_ts_ms = Date.now();
    const nonce = crypto.randomBytes(8).toString('hex');
    const sig = crypto
        .createHmac('sha256', getChallengeSecret(secretKey))
        .update(`${server_ts_ms}.${nonce}`)
        .digest('hex');
    return {
        challenge_token: `${server_ts_ms}.${nonce}.${sig}`,
        server_ts_ms,
        min_elapsed_ms: exports.MIN_HUMAN_ELAPSED_MS,
    };
}
function verifyLoginChallenge(token, secretKey, nowMs = Date.now()) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
        return { valid: false, deltaMs: null, reason: 'INVALID_SIGNATURE' };
    }
    const [tsStr, nonce, sig] = parts;
    const expected = crypto
        .createHmac('sha256', getChallengeSecret(secretKey))
        .update(`${tsStr}.${nonce}`)
        .digest('hex');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return { valid: false, deltaMs: null, reason: 'INVALID_SIGNATURE' };
    }
    const ts = Number(tsStr);
    if (!Number.isFinite(ts)) {
        return { valid: false, deltaMs: null, reason: 'INVALID_SIGNATURE' };
    }
    const deltaMs = nowMs - ts;
    if (deltaMs < exports.MIN_HUMAN_ELAPSED_MS) {
        return { valid: false, deltaMs, reason: 'TOO_FAST' };
    }
    if (deltaMs > exports.MAX_CHALLENGE_AGE_MS) {
        return { valid: false, deltaMs, reason: 'EXPIRED_CHALLENGE' };
    }
    return { valid: true, deltaMs, reason: 'OK' };
}
const WHITELISTED_IPS = new Set([
    '127.0.0.1',
    '::1',
    'localhost',
    '172.18.0.1',
    '157.173.219.153',
    '49.231.185.245',
    '58.8.190.63',
]);
class SpokeRateLimiter {
    records = new Map();
    isAllowed(clientIp) {
        if (!clientIp || WHITELISTED_IPS.has(clientIp)) {
            return { allowed: true, retryAfter: 0 };
        }
        const now = Date.now();
        const timestamps = (this.records.get(clientIp) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
        if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
            const oldest = timestamps[0];
            const retryAfter = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
            this.records.set(clientIp, timestamps);
            return { allowed: false, retryAfter };
        }
        timestamps.push(now);
        this.records.set(clientIp, timestamps);
        return { allowed: true, retryAfter: 0 };
    }
}
exports.spokeRateLimiter = new SpokeRateLimiter();
function cleanIpValue(raw) {
    return raw.split(',')[0].trim().replace(/^::ffff:/, '');
}
function resolveClientIp(req) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
        return cleanIpValue(cfIp);
    }
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
        return cleanIpValue(xff);
    }
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
        return cleanIpValue(realIp);
    }
    return cleanIpValue(req.socket?.remoteAddress || '127.0.0.1') || '127.0.0.1';
}
function evaluateRateLimitOnly(req, res, onViolation) {
    const clientIp = resolveClientIp(req);
    const rateCheck = exports.spokeRateLimiter.isAllowed(clientIp);
    if (!rateCheck.allowed) {
        res?.setHeader?.('Retry-After', String(rateCheck.retryAfter));
        if (onViolation) {
            Promise.resolve(onViolation('IP_RATE_LIMITED', clientIp, { retry_after: rateCheck.retryAfter })).catch(() => { });
        }
        throw new common_1.HttpException({
            statusCode: common_1.HttpStatus.TOO_MANY_REQUESTS,
            detail: `คำขอเข้าสู่ระบบถี่เกินกำหนด กรุณารอ ${rateCheck.retryAfter} วินาที แล้วลองใหม่อีกครั้ง`,
            message: `คำขอเข้าสู่ระบบถี่เกินกำหนด กรุณารอ ${rateCheck.retryAfter} วินาที แล้วลองใหม่อีกครั้ง`,
            retry_after: rateCheck.retryAfter,
        }, common_1.HttpStatus.TOO_MANY_REQUESTS);
    }
    return clientIp;
}
function evaluateBotDefense(req, body, res, onViolation) {
    const clientIp = evaluateRateLimitOnly(req, res, onViolation);
    const now = Date.now();
    if (body.corporate_fax || body.security_honey) {
        if (onViolation) {
            Promise.resolve(onViolation('BOT_HONEYPOT_DETECTED', clientIp, { honeypot_triggered: true })).catch(() => { });
        }
        throw new common_1.UnauthorizedException('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    let durationMs = 0;
    if (body.login_challenge) {
        const check = verifyLoginChallenge(body.login_challenge);
        durationMs = check.deltaMs ?? 0;
        if (!check.valid) {
            if (check.reason === 'EXPIRED_CHALLENGE' || check.reason === 'INVALID_SIGNATURE') {
                res?.setHeader?.('X-Challenge-Expired', '1');
            }
            if (onViolation) {
                Promise.resolve(onViolation('BOT_TIMING_VIOLATION', clientIp, {
                    reason: check.reason,
                    duration_ms: check.deltaMs,
                })).catch(() => { });
            }
            throw new common_1.BadRequestException('ตรวจพบความผิดปกติของการส่งฟอร์ม กรุณาลองใหม่อีกครั้ง');
        }
    }
    else if (body.client_elapsed_ms !== undefined && body.client_elapsed_ms !== null) {
        durationMs = Number(body.client_elapsed_ms);
        if (!Number.isFinite(durationMs) || durationMs < exports.MIN_HUMAN_ELAPSED_MS) {
            if (onViolation) {
                Promise.resolve(onViolation('BOT_TIMING_VIOLATION', clientIp, {
                    reason: 'CLIENT_ELAPSED_TOO_FAST',
                    duration_ms: durationMs,
                })).catch(() => { });
            }
            throw new common_1.BadRequestException('ตรวจพบความเร็วการส่งข้อมูลผิดปกติ กรุณาลองใหม่อีกครั้ง');
        }
    }
    else if (body.form_render_ts) {
        durationMs = now - Number(body.form_render_ts);
        if (durationMs < 400 || durationMs < -10000) {
            if (onViolation) {
                Promise.resolve(onViolation('BOT_TIMING_VIOLATION', clientIp, { duration_ms: durationMs })).catch(() => { });
            }
            throw new common_1.BadRequestException('ตรวจพบความเร็วการส่งข้อมูลผิดปกติ กรุณาลองใหม่อีกครั้ง');
        }
    }
    return { clientIp, durationMs };
}
//# sourceMappingURL=bot-defense.js.map