/**
 * Spoke In-App Bot Defense & Anti-Brute-Force Guard (Enterprise Standard v2.10.0 - v2.15.0 / ISO 27001)
 * Organization: Window Asia Public Company Limited
 *
 * 3-Layer Defense:
 * - Layer 1: Sliding-Window IP Rate Limiter (10 req / 60s per client IP, corporate whitelist, Retry-After)
 * - Layer 2: Decoy Honeypot Trap (corporate_fax, security_honey hidden fields)
 * - Layer 3: Submission Velocity & Timing Guard (< 400ms rejection)
 */

import type { Request, Response } from 'express';
import * as crypto from 'crypto';
import {
  HttpException,
  HttpStatus,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';

const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 60 วินาที
const RATE_LIMIT_MAX_REQUESTS = 10;     // 10 ครั้งต่อ IP
export const MIN_HUMAN_ELAPSED_MS = 350;
export const MAX_CHALLENGE_AGE_MS = 24 * 60 * 60 * 1000;

function getChallengeSecret(override?: string): string {
  return override || process.env.JWT_SECRET || 'WindowAsiaJWTSecretKey2026';
}

export function createLoginChallenge(secretKey?: string): {
  challenge_token: string;
  server_ts_ms: number;
  min_elapsed_ms: number;
} {
  const server_ts_ms = Date.now();
  const nonce = crypto.randomBytes(8).toString('hex');
  const sig = crypto
    .createHmac('sha256', getChallengeSecret(secretKey))
    .update(`${server_ts_ms}.${nonce}`)
    .digest('hex');
  return {
    challenge_token: `${server_ts_ms}.${nonce}.${sig}`,
    server_ts_ms,
    min_elapsed_ms: MIN_HUMAN_ELAPSED_MS,
  };
}

export function verifyLoginChallenge(
  token: string,
  secretKey?: string,
  nowMs = Date.now(),
): {
  valid: boolean;
  deltaMs: number | null;
  reason: 'OK' | 'INVALID_SIGNATURE' | 'TOO_FAST' | 'EXPIRED_CHALLENGE';
} {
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
  if (deltaMs < MIN_HUMAN_ELAPSED_MS) {
    return { valid: false, deltaMs, reason: 'TOO_FAST' };
  }
  if (deltaMs > MAX_CHALLENGE_AGE_MS) {
    return { valid: false, deltaMs, reason: 'EXPIRED_CHALLENGE' };
  }
  return { valid: true, deltaMs, reason: 'OK' };
}

// Corporate & Infrastructure IP Whitelist
const WHITELISTED_IPS = new Set([
  '127.0.0.1',
  '::1',
  'localhost',
  '172.18.0.1',       // Docker Bridge Host
  '157.173.219.153',   // Central IAM Production VPS
  '49.231.185.245',   // Window Asia HQ Gateway WAN
  '58.8.190.63',      // Window Asia สำนักงานสำรอง
]);

export type BotDefenseViolationAction =
  | 'IP_RATE_LIMITED'
  | 'BOT_HONEYPOT_DETECTED'
  | 'BOT_TIMING_VIOLATION';

export type BotDefenseAuditCallback = (
  action: BotDefenseViolationAction,
  clientIp: string,
  details: Record<string, any>,
) => void | Promise<void>;

class SpokeRateLimiter {
  private records = new Map<string, number[]>();

  public isAllowed(clientIp: string): { allowed: boolean; retryAfter: number } {
    if (!clientIp || WHITELISTED_IPS.has(clientIp)) {
      return { allowed: true, retryAfter: 0 };
    }

    const now = Date.now();
    const timestamps = (this.records.get(clientIp) || []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
    );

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

export const spokeRateLimiter = new SpokeRateLimiter();

function cleanIpValue(raw: string): string {
  return raw.split(',')[0].trim().replace(/^::ffff:/, '');
}

export function resolveClientIp(req: Request): string {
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

export interface BotDefensePayload {
  corporate_fax?: string;
  security_honey?: string;
  form_render_ts?: number;
  login_challenge?: string;
  client_elapsed_ms?: number;
}

/**
 * Layer 1 Only: IP Rate Limiting (for SSO callbacks where honeypot/timing form fields do not exist)
 */
export function evaluateRateLimitOnly(
  req: Request,
  res?: Response,
  onViolation?: BotDefenseAuditCallback,
): string {
  const clientIp = resolveClientIp(req);
  const rateCheck = spokeRateLimiter.isAllowed(clientIp);
  if (!rateCheck.allowed) {
    res?.setHeader?.('Retry-After', String(rateCheck.retryAfter));
    if (onViolation) {
      Promise.resolve(
        onViolation('IP_RATE_LIMITED', clientIp, { retry_after: rateCheck.retryAfter }),
      ).catch(() => {});
    }
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        detail: `คำขอเข้าสู่ระบบถี่เกินกำหนด กรุณารอ ${rateCheck.retryAfter} วินาที แล้วลองใหม่อีกครั้ง`,
        message: `คำขอเข้าสู่ระบบถี่เกินกำหนด กรุณารอ ${rateCheck.retryAfter} วินาที แล้วลองใหม่อีกครั้ง`,
        retry_after: rateCheck.retryAfter,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  return clientIp;
}

/**
 * Validate 3-Layer In-App Bot Defense
 * Throws corresponding NestJS exceptions if an anomaly is detected.
 */
export function evaluateBotDefense(
  req: Request,
  body: BotDefensePayload,
  res?: Response,
  onViolation?: BotDefenseAuditCallback,
): { clientIp: string; durationMs: number } {
  // Layer 1: IP Rate Limiting (10 req / 60s)
  const clientIp = evaluateRateLimitOnly(req, res, onViolation);
  const now = Date.now();

  // Layer 2: Decoy Honeypot Trap Evaluation
  if (body.corporate_fax || body.security_honey) {
    if (onViolation) {
      Promise.resolve(
        onViolation('BOT_HONEYPOT_DETECTED', clientIp, { honeypot_triggered: true }),
      ).catch(() => {});
    }
    // Silent rejection: use generic message so attacker cannot inspect honeypot
    throw new UnauthorizedException('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }

  // Layer 3: Submission Velocity & Timing Guard (Server-Signed HMAC Challenge -> Monotonic Fallback -> Legacy form_render_ts)
  let durationMs = 0;
  if (body.login_challenge) {
    const check = verifyLoginChallenge(body.login_challenge);
    durationMs = check.deltaMs ?? 0;
    if (!check.valid) {
      if (check.reason === 'EXPIRED_CHALLENGE' || check.reason === 'INVALID_SIGNATURE') {
        res?.setHeader?.('X-Challenge-Expired', '1');
      }
      if (onViolation) {
        Promise.resolve(
          onViolation('BOT_TIMING_VIOLATION', clientIp, {
            reason: check.reason,
            duration_ms: check.deltaMs,
          }),
        ).catch(() => {});
      }
      throw new BadRequestException('ตรวจพบความผิดปกติของการส่งฟอร์ม กรุณาลองใหม่อีกครั้ง');
    }
  } else if (body.client_elapsed_ms !== undefined && body.client_elapsed_ms !== null) {
    durationMs = Number(body.client_elapsed_ms);
    if (!Number.isFinite(durationMs) || durationMs < MIN_HUMAN_ELAPSED_MS) {
      if (onViolation) {
        Promise.resolve(
          onViolation('BOT_TIMING_VIOLATION', clientIp, {
            reason: 'CLIENT_ELAPSED_TOO_FAST',
            duration_ms: durationMs,
          }),
        ).catch(() => {});
      }
      throw new BadRequestException('ตรวจพบความเร็วการส่งข้อมูลผิดปกติ กรุณาลองใหม่อีกครั้ง');
    }
  } else if (body.form_render_ts) {
    durationMs = now - Number(body.form_render_ts);
    // If submitted under 400ms or time is in future by > 10s, reject as automated bot
    if (durationMs < 400 || durationMs < -10000) {
      if (onViolation) {
        Promise.resolve(
          onViolation('BOT_TIMING_VIOLATION', clientIp, { duration_ms: durationMs }),
        ).catch(() => {});
      }
      throw new BadRequestException('ตรวจพบความเร็วการส่งข้อมูลผิดปกติ กรุณาลองใหม่อีกครั้ง');
    }
  }

  return { clientIp, durationMs };
}
