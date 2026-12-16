import * as crypto from 'crypto';
import type { Request, Response } from 'express';
import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { resolveClientIp } from '../auth/bot-defense';

const CORPORATE_WHITELIST_IPS = new Set([
  '127.0.0.1',
  '::1',
  'localhost',
  '172.18.0.1',
  '157.173.219.153',
  '49.231.185.245',
  '58.8.190.63',
]);

/**
 * Constant-time string comparison using SHA-256 digests so unequal lengths do not leak timing info.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(String(a ?? ''), 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(String(b ?? ''), 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function isLinkLocalOrMetadataHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return true;
  if (
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host === '0.0.0.0' ||
    host === 'fd00:ec2::254'
  ) {
    return true;
  }
  // IPv6 link-local (fe80::/10)
  if (/^fe[89ab][0-9a-f]:/i.test(host)) {
    return true;
  }
  // IPv4 link-local / cloud metadata 169.254.0.0/16
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) {
    return true;
  }
  return false;
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === 'host.docker.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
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
  // Unique local IPv6 (fc00::/7)
  if (/^f[cd][0-9a-f]{2}:/i.test(host)) {
    return true;
  }
  return false;
}

/**
 * Validates outbound URLs against SSRF (OWASP API7:2023).
 * Always blocks cloud metadata & link-local addresses and embedded credentials.
 */
export function assertSafeOutboundUrl(
  rawUrl: string,
  options?: {
    allowInternalHost?: boolean;
    requireHttpsInProd?: boolean;
    label?: string;
  },
): URL {
  const label = options?.label || 'URL';
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new BadRequestException(`${label} ไม่สามารถเป็นค่าว่างได้`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException(`${label} มีรูปแบบไม่ถูกต้อง`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException(`${label} ต้องขึ้นต้นด้วย http:// หรือ https:// เท่านั้น`);
  }

  if (parsed.username || parsed.password) {
    throw new BadRequestException(`${label} ไม่อนุญาตให้ฝัง Username หรือ Password ใน URL`);
  }

  if (isLinkLocalOrMetadataHost(parsed.hostname)) {
    throw new BadRequestException(`${label} ไม่อนุญาตให้เชื่อมต่อไปยัง Cloud Metadata หรือ Link-Local IP`);
  }

  const isProd = process.env.NODE_ENV === 'production';
  const allowInternal = Boolean(options?.allowInternalHost);

  if (!allowInternal && isPrivateOrLocalHost(parsed.hostname)) {
    const isDevLoopback =
      !isProd && (parsed.hostname === 'localhost' || parsed.hostname.startsWith('127.'));
    if (!isDevLoopback) {
      throw new BadRequestException(`${label} ไม่อนุญาตให้เชื่อมต่อไปยัง Private หรือ Internal IP โดยตรง`);
    }
  }

  if (options?.requireHttpsInProd && isProd && parsed.protocol !== 'https:') {
    throw new BadRequestException(`${label} ต้องใช้ HTTPS บนสภาพแวดล้อม Production`);
  }

  return parsed;
}

/**
 * Clamps pagination/limit integers safely within [min, max].
 */
export function clampPagination(
  value: unknown,
  defaultVal: number,
  min: number,
  max: number,
): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) {
    return defaultVal;
  }
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Builds CORS origin validator compliant with OWASP API8:2023 (never '*' with credentials: true).
 */
export function buildCorsOriginChecker(
  envAllowedOrigins?: string,
): (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => void {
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
    // Allow requests without Origin header (M2M, curl, same-origin server calls)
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

/**
 * Per-endpoint sliding-window rate limiter (OWASP API4 / API6).
 */
export class ScopedRateLimiter {
  private buckets = new Map<string, number[]>();

  public check(
    bucketKey: string,
    identifier: string,
    maxRequests: number,
    windowMs: number,
    bypassWhitelist = false,
  ): { allowed: boolean; retryAfter: number } {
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

    // Opportunistic cleanup to keep memory bounded
    if (this.buckets.size > 5000) {
      for (const [k, list] of this.buckets.entries()) {
        if (list.length === 0 || now - list[list.length - 1] > 15 * 60 * 1000) {
          this.buckets.delete(k);
        }
      }
    }

    return { allowed: true, retryAfter: 0 };
  }

  public clearBucket(bucketKey?: string): void {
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

export const scopedRateLimiter = new ScopedRateLimiter();

export function enforceEndpointRateLimit(
  req: Request,
  res: Response | undefined,
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  customKey?: string,
): string {
  const clientIp = resolveClientIp(req);
  if (CORPORATE_WHITELIST_IPS.has(clientIp)) {
    return clientIp;
  }
  const identifier = customKey ? `${clientIp}:${customKey}` : clientIp;
  const check = scopedRateLimiter.check(bucketKey, identifier, maxRequests, windowMs, false);
  if (!check.allowed) {
    res?.setHeader?.('Retry-After', String(check.retryAfter));
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        detail: `คำขอถี่เกินกำหนด กรุณารอ ${check.retryAfter} วินาที แล้วลองใหม่อีกครั้ง`,
        message: `คำขอถี่เกินกำหนด กรุณารอ ${check.retryAfter} วินาที แล้วลองใหม่อีกครั้ง`,
        retry_after: check.retryAfter,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  return clientIp;
}
