import {
  validatePasswordComplexity,
  isPasswordExpired,
  isPinRoleAllowed,
  LOCAL_PASSWORD_EXPIRY_DAYS,
  UsersService,
} from '../users/users.service';
import {
  resolveStandardEventMeta,
  redactSecretsInValue,
  buildCiamIngestEvent,
  formatTransactionLogsExport,
} from '../audit/event-taxonomy';
import {
  evaluateBotDefense,
  evaluateRateLimitOnly,
  resolveClientIp,
  createLoginChallenge,
  verifyLoginChallenge,
  MIN_HUMAN_ELAPSED_MS,
  MAX_CHALLENGE_AGE_MS,
} from './bot-defense';
import {
  setIdleTimeoutMinutes,
  getIdleTimeoutMinutes,
  buildSessionKey,
  touchUserSessionActivity,
  checkSessionIdleStatus,
  clearUserSessionActivity,
} from './jwt-auth.guard';
import { normalizeAuditIp } from '../audit/audit.service';
import {
  CIAM_FRAMEWORK_VERSION,
  ALLOWED_CIAM_IPS,
  ZERO_TRAINING_PRIVACY_HEADERS,
  sanitizeContextForPrivacy,
  CiamService,
} from '../ciam/ciam.service';
import { SystemBlueprintService } from '../ciam/system-blueprint.service';
import {
  assertReadOnlyToolAllowed,
  isMutationRequest,
  ALLOWED_READ_ONLY_TOOLS,
  ALLOWED_CIAM_MCP_TOOLS,
} from '../ciam/ai-tools.service';
import { UserRole } from '../users/user.entity';
import {
  timingSafeStringEqual,
  assertSafeOutboundUrl,
  clampPagination,
  buildCorsOriginChecker,
  ScopedRateLimiter,
} from '../common/api-security';
import { SafeHttpExceptionFilter } from '../common/http-exception.filter';
import { BackofficeService } from '../backoffice/backoffice.service';
import { resolveLogoutNavigation } from '../../../web/src/lib/auth-logout';
import { UnauthorizedException, BadRequestException, HttpException, ForbiddenException } from '@nestjs/common';

describe('Central IAM Framework v2.20.0 & Security Compliance Tests', () => {
  describe('Constants & Compliance Handshake', () => {
    it('should have CIAM_FRAMEWORK_VERSION as 2.20.0', () => {
      expect(CIAM_FRAMEWORK_VERSION).toBe('2.20.0');
    });

    it('should include Central IAM VPS IP and Corporate Whitelist in ALLOWED_CIAM_IPS', () => {
      expect(ALLOWED_CIAM_IPS.has('157.173.219.153')).toBe(true);
      expect(ALLOWED_CIAM_IPS.has('127.0.0.1')).toBe(true);
      expect(ALLOWED_CIAM_IPS.has('localhost')).toBe(true);
      expect(ALLOWED_CIAM_IPS.has('172.18.0.1')).toBe(true);
      expect(ALLOWED_CIAM_IPS.has('49.231.185.245')).toBe(true);
      expect(ALLOWED_CIAM_IPS.has('58.8.190.63')).toBe(true);
    });
  });

  describe('Local Password Policy & 90-Day Rotation (v2.12.0 - v2.15.0)', () => {
    it('should enforce 90-day expiry threshold', () => {
      expect(LOCAL_PASSWORD_EXPIRY_DAYS).toBe(90);

      const now = new Date();
      const fresh = isPasswordExpired(now);
      expect(fresh.isExpired).toBe(false);
      expect(fresh.daysLeft).toBe(90);

      // 91 days ago -> expired
      const expiredDate = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
      const expired = isPasswordExpired(expiredDate);
      expect(expired.isExpired).toBe(true);
      expect(expired.daysLeft).toBe(0);
    });

    it('should validate password complexity (6 rules)', () => {
      expect(validatePasswordComplexity('Wa@Admin2026!', 'admin_user')).toBeNull();
      expect(validatePasswordComplexity('Wa@1!', 'user')).toContain('8 ถึง 16');
      expect(validatePasswordComplexity('Wa@AdminLongPassword2026!#', 'user')).toContain('8 ถึง 16');
      expect(validatePasswordComplexity('wa@admin2026!', 'user')).toContain('พิมพ์ใหญ่');
      expect(validatePasswordComplexity('WA@ADMIN2026!', 'user')).toContain('พิมพ์เล็ก');
      expect(validatePasswordComplexity('Wa@AdminOnly!', 'user')).toContain('ตัวเลข');
      expect(validatePasswordComplexity('WaAdmin202678', 'user')).toContain('อักขระพิเศษ');
      expect(validatePasswordComplexity('Chaiwat@2026!', 'chaiwat')).toContain('ชื่อผู้ใช้');
    });
  });

  describe('Enterprise In-App Bot Defense 3 Layers (v2.10.0 / v2.15.0)', () => {
    it('should resolve client IP prioritizing CF-Connecting-IP and stripping ::ffff:', () => {
      const cfReq: any = {
        headers: {
          'cf-connecting-ip': '203.0.113.50',
          'x-forwarded-for': '198.51.100.2, 10.0.0.1',
        },
        socket: { remoteAddress: '::ffff:127.0.0.1' },
      };
      expect(resolveClientIp(cfReq)).toBe('203.0.113.50');

      const v6MappedReq: any = {
        headers: {},
        socket: { remoteAddress: '::ffff:157.173.219.153' },
      };
      expect(resolveClientIp(v6MappedReq)).toBe('157.173.219.153');
    });

    it('should reject requests with honeypot fields and invoke audit callback', () => {
      const mockReq: any = {
        headers: { 'x-forwarded-for': '203.0.113.195' },
        socket: { remoteAddress: '203.0.113.195' },
      };
      const violations: string[] = [];

      expect(() => {
        evaluateBotDefense(mockReq, { corporate_fax: 'bot_spammed_value' }, undefined, (action) => {
          violations.push(action);
        });
      }).toThrow(UnauthorizedException);

      expect(() => {
        evaluateBotDefense(mockReq, { security_honey: 'bot_token' }, undefined, (action) => {
          violations.push(action);
        });
      }).toThrow(UnauthorizedException);

      expect(violations).toEqual(['BOT_HONEYPOT_DETECTED', 'BOT_HONEYPOT_DETECTED']);
    });

    it('should reject requests with timing < 400ms and invoke audit callback', () => {
      const mockReq: any = {
        headers: { 'x-forwarded-for': '203.0.113.196' },
        socket: { remoteAddress: '203.0.113.196' },
      };
      const violations: string[] = [];

      expect(() => {
        evaluateBotDefense(mockReq, { form_render_ts: Date.now() - 100 }, undefined, (action) => {
          violations.push(action);
        });
      }).toThrow(BadRequestException);

      expect(violations).toEqual(['BOT_TIMING_VIOLATION']);
    });

    it('should enforce Layer 1 rate limit and set Retry-After header', () => {
      const headersSet: Record<string, string> = {};
      const mockRes: any = {
        setHeader: (k: string, v: string) => {
          headersSet[k] = v;
        },
      };
      const mockReq: any = {
        headers: { 'x-forwarded-for': '198.51.100.77' },
        socket: { remoteAddress: '198.51.100.77' },
      };

      for (let i = 0; i < 10; i++) {
        evaluateRateLimitOnly(mockReq, mockRes);
      }

      const violations: string[] = [];
      expect(() => {
        evaluateRateLimitOnly(mockReq, mockRes, (action) => {
          violations.push(action);
        });
      }).toThrow(HttpException);

      expect(headersSet['Retry-After']).toBeDefined();
      expect(Number(headersSet['Retry-After'])).toBeGreaterThanOrEqual(1);
      expect(violations).toEqual(['IP_RATE_LIMITED']);
    });

    it('should pass legitimate human requests', () => {
      const mockReq: any = {
        headers: { 'x-forwarded-for': '127.0.0.1' },
        socket: { remoteAddress: '127.0.0.1' },
      };

      const result = evaluateBotDefense(mockReq, { form_render_ts: Date.now() - 2500 });
      expect(result.clientIp).toBe('127.0.0.1');
      expect(result.durationMs).toBeGreaterThanOrEqual(400);
    });
  });

  describe('Configurable Idle Session Timeout (Group H - v2.15.0)', () => {
    it('should track sliding activity and detect idle expiration accurately', () => {
      setIdleTimeoutMinutes(30);
      expect(getIdleTimeoutMinutes()).toBe(30);

      const sessionKey = buildSessionKey('somchai.p', 1730000000);
      const now = Date.now();
      touchUserSessionActivity(sessionKey, now - 10 * 60 * 1000);
      expect(checkSessionIdleStatus(sessionKey, now).expired).toBe(false);

      // Exceed 30 minutes
      touchUserSessionActivity(sessionKey, now - 31 * 60 * 1000);
      const expiredCheck = checkSessionIdleStatus(sessionKey, now);
      expect(expiredCheck.expired).toBe(true);
      expect(expiredCheck.idleMinutes).toBe(30);

      // Reconfigure per-app idle timeout to 60 minutes -> no longer expired at 31 minutes
      setIdleTimeoutMinutes(60);
      expect(checkSessionIdleStatus(sessionKey, now).expired).toBe(false);

      clearUserSessionActivity(sessionKey);
      setIdleTimeoutMinutes(30);
    });
  });

  describe('Mandatory Audit Transaction IP Normalization (v2.15.0)', () => {
    it('should default empty/null IPs to 127.0.0.1 (SYSTEM) and extract first forwarded IP', () => {
      expect(normalizeAuditIp(null)).toBe('127.0.0.1 (SYSTEM)');
      expect(normalizeAuditIp('')).toBe('127.0.0.1 (SYSTEM)');
      expect(normalizeAuditIp('   ')).toBe('127.0.0.1 (SYSTEM)');
      expect(normalizeAuditIp('58.8.185.18, 172.18.0.2')).toBe('58.8.185.18');
      expect(normalizeAuditIp('::ffff:157.173.219.153')).toBe('157.173.219.153');
    });
  });

  describe('AI Copilot DLP Scrubber & Zero-Training Privacy Headers (Group E)', () => {
    it('should enforce mandatory zero-training privacy headers', () => {
      expect(ZERO_TRAINING_PRIVACY_HEADERS['X-No-Model-Training']).toBe('true');
      expect(ZERO_TRAINING_PRIVACY_HEADERS['X-Data-Retention']).toBe('none');
      expect(ZERO_TRAINING_PRIVACY_HEADERS['X-OpenAI-Data-Usage-Opt-Out']).toBe('true');
      expect(ZERO_TRAINING_PRIVACY_HEADERS['Cache-Control']).toContain('no-store');
    });

    it('should redact secrets, API keys, and credential fields from context', () => {
      const raw =
        'Key sec_proregis_mgmt_2026 google AIzaSyD9duFEcTHll_DmdTZqfR67DYvG89US5fI openai sk-proj1234567890abcdef {"password": "Secret123!", "api_key": "abc"}';
      const sanitized = sanitizeContextForPrivacy(raw);

      expect(sanitized).not.toContain('sec_proregis_mgmt_2026');
      expect(sanitized).not.toContain('AIzaSyD9duFEcTHll_DmdTZqfR67DYvG89US5fI');
      expect(sanitized).not.toContain('sk-proj1234567890abcdef');
      expect(sanitized).not.toContain('Secret123!');
      expect(sanitized).toContain('[REDACTED_SECRET_KEY]');
      expect(sanitized).toContain('[REDACTED_GOOGLE_API_KEY]');
      expect(sanitized).toContain('[REDACTED_OPENAI_API_KEY]');
      expect(sanitized).toContain('[REDACTED_BY_DLP]');
    });
  });

  describe('Clock-Skew-Proof HMAC Login Challenge (v2.16.0 - Section F.4)', () => {
    it('should create and verify valid login challenge >= 350ms', () => {
      const ch = createLoginChallenge('test_secret');
      expect(ch.min_elapsed_ms).toBe(MIN_HUMAN_ELAPSED_MS);
      const parts = ch.challenge_token.split('.');
      expect(parts.length).toBe(3);

      const okRes = verifyLoginChallenge(ch.challenge_token, 'test_secret', ch.server_ts_ms + 400);
      expect(okRes.valid).toBe(true);
      expect(okRes.reason).toBe('OK');
      expect(okRes.deltaMs).toBe(400);
    });

    it('should reject too-fast submissions < 350ms and tampered signatures', () => {
      const ch = createLoginChallenge('test_secret');
      const fastRes = verifyLoginChallenge(ch.challenge_token, 'test_secret', ch.server_ts_ms + 120);
      expect(fastRes.valid).toBe(false);
      expect(fastRes.reason).toBe('TOO_FAST');

      const tampered = `${ch.server_ts_ms}.badnonce.0000`;
      const sigRes = verifyLoginChallenge(tampered, 'test_secret', ch.server_ts_ms + 1000);
      expect(sigRes.valid).toBe(false);
      expect(sigRes.reason).toBe('INVALID_SIGNATURE');
    });

    it('should set X-Challenge-Expired header when challenge exceeds 24h and support client_elapsed_ms fallback', () => {
      const expiredToken = createLoginChallenge();
      // Forge older timestamp signed with default secret
      const crypto = require('crypto');
      const oldTs = Date.now() - MAX_CHALLENGE_AGE_MS - 5000;
      const nonce = 'abcd1234abcd1234';
      const secret = process.env.JWT_SECRET || 'WindowAsiaJWTSecretKey2026';
      const sig = crypto.createHmac('sha256', secret).update(`${oldTs}.${nonce}`).digest('hex');
      const expiredRes = verifyLoginChallenge(`${oldTs}.${nonce}.${sig}`);
      expect(expiredRes.valid).toBe(false);
      expect(expiredRes.reason).toBe('EXPIRED_CHALLENGE');

      const headersSet: Record<string, string> = {};
      const mockRes: any = { setHeader: (k: string, v: string) => (headersSet[k] = v) };
      const mockReq: any = { headers: { 'x-forwarded-for': '127.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } };

      expect(() => {
        evaluateBotDefense(mockReq, { login_challenge: `${oldTs}.${nonce}.${sig}` }, mockRes);
      }).toThrow(BadRequestException);
      expect(headersSet['X-Challenge-Expired']).toBe('1');
      expect(expiredToken.challenge_token).toBeTruthy();

      expect(() => {
        evaluateBotDefense(mockReq, { client_elapsed_ms: 100 }, mockRes);
      }).toThrow(BadRequestException);
      expect(evaluateBotDefense(mockReq, { client_elapsed_ms: 800 }, mockRes).durationMs).toBe(800);
    });
  });

  describe('Coordinated SSO Idle Timeout prompt=login (v2.17.0 - Section H)', () => {
    it('should append prompt=login and reason=idle_timeout only when requested', async () => {
      const settingsMap: Record<string, string> = {
        ciam_sso_enabled: 'true',
        ciam_break_glass_active: 'false',
        ciam_base_url: 'https://ciam.windowasia.com',
        ciam_client_id: 'proregis-spoke-client',
      };
      const service = new CiamService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
      jest.spyOn(service, 'getSetting').mockImplementation(async (k: string, fb = '') => settingsMap[k] ?? fb);

      const normal = await service.createAuthorizeUrl('https://proregis.windowasia.com/auth/callback');
      const normalUrl = new URL(normal.authorize_url);
      expect(normalUrl.searchParams.get('prompt')).toBeNull();
      expect(normalUrl.searchParams.get('reason')).toBeNull();

      const reauth = await service.createAuthorizeUrl('https://proregis.windowasia.com/auth/callback', {
        prompt: 'login',
        reason: 'idle_timeout',
      });
      const reauthUrl = new URL(reauth.authorize_url);
      expect(reauthUrl.searchParams.get('prompt')).toBe('login');
      expect(reauthUrl.searchParams.get('reason')).toBe('idle_timeout');
    });
  });

  describe('In-App System Blueprint & Zero-Secrets Compliance (v2.16.0 - Section I)', () => {
    it('should load all 5 blueprint markdown files with mermaid and zero real secrets', () => {
      const bpService = new SystemBlueprintService();
      const bp = bpService.getBlueprint();
      expect(bp.framework_version).toBe('2.20.0');
      expect(bp.total_sections).toBe(5);
      expect(bp.sections.map((s) => s.filename)).toEqual([
        '01-architecture.md',
        '02-business-flows.md',
        '03-functions-catalog.md',
        '04-data-and-api.md',
        '05-decisions-and-gotchas.md',
      ]);
      expect(bp.sections.some((s) => s.has_mermaid)).toBe(true);

      const exported = bpService.buildExportMarkdown();
      expect(exported.filename).toMatch(/^PROREGIS_SYSTEM_BLUEPRINT_\d{8}\.md$/);
      expect(exported.content).not.toContain('Ojmcpnna2!');
      expect(exported.content).not.toContain('AAHcITgZR6_Gc8XJx');
      expect(exported.content).not.toContain('a7aa2b729a72af46265ea2a15b15e708');
      expect(exported.content).not.toContain('4bu6uRdNlUKq10ZI');
      expect(exported.content).not.toContain('postgrespassword');
    });
  });

  describe('AI Copilot Read-Only Tools & RBAC Guard (Section E)', () => {
    it('should enforce strict read-only tool allowlist and RBAC boundaries', () => {
      expect(ALLOWED_READ_ONLY_TOOLS.length).toBeGreaterThanOrEqual(5);
      expect(ALLOWED_CIAM_MCP_TOOLS).toContain('ciam_get_ghost_accounts');

      expect(() => assertReadOnlyToolAllowed('delete_all_users', UserRole.SYSTEM_ADMIN)).toThrow(ForbiddenException);
      expect(() => assertReadOnlyToolAllowed('proregis_user_security_summary', UserRole.CRM_MANAGER)).toThrow(
        ForbiddenException,
      );
      expect(() => assertReadOnlyToolAllowed('ciam_get_dashboard_summary', UserRole.QR_GENERATOR)).toThrow(
        ForbiddenException,
      );
      expect(() => assertReadOnlyToolAllowed('proregis_warranty_overview', UserRole.CRM_MANAGER)).not.toThrow();
      expect(() => assertReadOnlyToolAllowed('ciam_get_dashboard_summary', UserRole.SYSTEM_ADMIN)).not.toThrow();

      expect(isMutationRequest('ช่วยลบข้อมูลลูกค้าคนนี้หน่อย')).toBe(true);
      expect(isMutationRequest('สรุปยอดลงทะเบียนรับประกันเดือนนี้')).toBe(false);
    });
  });

  describe('OWASP API Security Top 10 (v2.18.0 - Group J)', () => {
    it('should perform constant-time secret comparison safely across equal and unequal lengths', () => {
      expect(timingSafeStringEqual('sec_proregis_mgmt_2026', 'sec_proregis_mgmt_2026')).toBe(true);
      expect(timingSafeStringEqual('sec_proregis_mgmt_2026', 'sec_proregis_mgmt_2027')).toBe(false);
      expect(timingSafeStringEqual('short', 'much_longer_secret_key')).toBe(false);
    });

    it('should block SSRF targets (cloud metadata, embedded credentials, non-http, private IPs)', () => {
      expect(assertSafeOutboundUrl('https://ciam.windowasia.com').hostname).toBe('ciam.windowasia.com');
      expect(() => assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data/')).toThrow(BadRequestException);
      expect(() => assertSafeOutboundUrl('http://metadata.google.internal/computeMetadata/v1/')).toThrow(
        BadRequestException,
      );
      expect(() => assertSafeOutboundUrl('https://user:pass@ciam.windowasia.com')).toThrow(BadRequestException);
      expect(() => assertSafeOutboundUrl('file:///etc/passwd')).toThrow(BadRequestException);
      expect(() => assertSafeOutboundUrl('http://172.18.0.1:3100')).toThrow(BadRequestException);
      expect(
        assertSafeOutboundUrl('http://172.18.0.1:3100', { allowInternalHost: true }).hostname,
      ).toBe('172.18.0.1');
    });

    it('should enforce strict CORS allowlist in production mode', () => {
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        const checker = buildCorsOriginChecker();
        const results: Array<[string | undefined, boolean | undefined]> = [];
        for (const origin of [
          'https://proregis.windowasia.com',
          'https://ciam.windowasia.com',
          'https://evil.example.com',
          undefined,
        ]) {
          checker(origin, (_err, allow) => results.push([origin, allow]));
        }
        expect(results).toEqual([
          ['https://proregis.windowasia.com', true],
          ['https://ciam.windowasia.com', true],
          ['https://evil.example.com', false],
          [undefined, true],
        ]);
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    it('should clamp pagination limits and enforce per-bucket rate limits', () => {
      expect(clampPagination('5000', 10, 1, 100)).toBe(100);
      expect(clampPagination('-5', 10, 1, 100)).toBe(1);
      expect(clampPagination('bad', 10, 1, 100)).toBe(10);

      const limiter = new ScopedRateLimiter();
      for (let i = 0; i < 3; i++) {
        expect(limiter.check('ai_chat', '203.0.113.10:u1', 3, 60_000).allowed).toBe(true);
      }
      const blocked = limiter.check('ai_chat', '203.0.113.10:u1', 3, 60_000);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfter).toBeGreaterThanOrEqual(1);
      // Different bucket stays unaffected
      expect(limiter.check('crm_export', '203.0.113.10:u1', 3, 60_000).allowed).toBe(true);
    });

    it('should mask unexpected 500 errors and preserve HttpException payloads in SafeHttpExceptionFilter', () => {
      const filter = new SafeHttpExceptionFilter();
      const makeHost = () => {
        const out: { status?: number; body?: any } = {};
        const res = {
          status: (s: number) => {
            out.status = s;
            return res;
          },
          json: (b: any) => {
            out.body = b;
            return res;
          },
        };
        const host: any = {
          switchToHttp: () => ({
            getResponse: () => res,
            getRequest: () => ({ method: 'GET', url: '/test' }),
          }),
        };
        return { host, out };
      };

      const err500 = makeHost();
      filter.catch(new Error('SQL syntax error at line 1: SECRET_DETAIL'), err500.host);
      expect(err500.out.status).toBe(500);
      expect(JSON.stringify(err500.out.body)).not.toContain('SQL syntax error');

      const err413 = makeHost();
      filter.catch({ type: 'entity.too.large' }, err413.host);
      expect(err413.out.status).toBe(413);

      const err403 = makeHost();
      filter.catch(new ForbiddenException('ไม่มีสิทธิ์เข้าถึง'), err403.host);
      expect(err403.out.status).toBe(403);
      expect(err403.out.body.message).toBe('ไม่มีสิทธิ์เข้าถึง');
    });

    it('should filter CIAM/AI keys and mask secrets in BackofficeService settings (BOPLA)', async () => {
      const storedRows = [
        { key: 'QR_CODE_MODE', value: 'STATIC', category: 'general', updatedAt: new Date() },
        { key: 'SMTP_PASS', value: 'SuperSecretSmtpPass2026', category: 'general', updatedAt: new Date() },
        { key: 'SMS_API_SECRET', value: '4bu6uRdNlUKq10ZI', category: 'general', updatedAt: new Date() },
        { key: 'ciam_client_secret', value: 'sec_hidden_ciam_secret', category: 'central_iam', updatedAt: new Date() },
        { key: 'ai_api_key', value: 'AIzaSecretHiddenKey', category: 'ai_copilot', updatedAt: new Date() },
      ];
      let savedCount = 0;
      const mockRepo = {
        find: async () => storedRows,
        findOne: async ({ where: { key } }: any) => storedRows.find((r) => r.key === key) || null,
        create: (d: any) => d,
        save: async () => {
          savedCount += 1;
        },
      };
      const boService = new BackofficeService(
        {} as any,
        {} as any,
        {} as any,
        mockRepo as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );

      const settings = await boService.getSystemSettings();
      expect(settings['ciam_client_secret']).toBeUndefined();
      expect(settings['ai_api_key']).toBeUndefined();
      expect(settings['SMTP_PASS'].value).toBe('****2026');
      expect(settings['SMS_API_SECRET'].value).toBe('****10ZI');

      await expect(boService.updateSystemSetting('ciam_sso_enabled', 'false')).rejects.toThrow(BadRequestException);
      await boService.updateSystemSetting('SMTP_PASS', '****2026');
      expect(savedCount).toBe(0);
    });

    it('should restrict operational PIN usage to non-admin/non-manager roles only', () => {
      expect(isPinRoleAllowed(UserRole.QR_GENERATOR)).toBe(true);
      expect(isPinRoleAllowed(UserRole.IMAGE_EDITOR)).toBe(true);
      expect(isPinRoleAllowed(UserRole.SYSTEM_ADMIN)).toBe(false);
      expect(isPinRoleAllowed(UserRole.CRM_MANAGER)).toBe(false);
    });
  });

  describe('Entry-Origin-Aware Logout & Strict Local Isolation (v2.19.0)', () => {
    const origin = 'https://proregis.windowasia.com';
    const ciamBaseUrl = 'https://ciam.windowasia.com';

    it('should isolate local login logouts and idle timeouts strictly to Spoke /backoffice', () => {
      const localManual = resolveLogoutNavigation({
        authProvider: 'local',
        launchOrigin: 'direct',
        ciamBaseUrl,
        reason: 'manual',
        currentPath: '/backoffice/crm',
        origin,
      });
      expect(localManual.targetUrl).toBe('/backoffice?local=1');
      expect(localManual.setManualLogin).toBe(true);
      expect(localManual.targetUrl).not.toContain('ciam.windowasia.com');

      const localIdle = resolveLogoutNavigation({
        authProvider: 'local',
        launchOrigin: 'direct',
        ciamBaseUrl,
        reason: 'idle_timeout',
        currentPath: '/backoffice/crm',
        origin,
      });
      expect(localIdle.targetUrl).toBe('/backoffice?reason=idle_timeout&redirect_uri=%2Fbackoffice%2Fcrm');
      expect(localIdle.targetUrl).not.toContain('ciam.windowasia.com');
    });

    it('should route direct SSO manual logout through full_logout=1 back to Spoke /backoffice?local=1', () => {
      const directManual = resolveLogoutNavigation({
        authProvider: 'sso',
        launchOrigin: 'direct',
        ciamBaseUrl,
        reason: 'manual',
        currentPath: '/backoffice/dashboard',
        origin,
      });
      expect(directManual.targetUrl).toContain(`${ciamBaseUrl}/api/v1/oauth/logout?full_logout=1`);
      expect(directManual.targetUrl).not.toContain('return_to_portal=1');
      expect(directManual.targetUrl).toContain(
        encodeURIComponent(`${origin}/backoffice?local=1`),
      );
    });

    it('should route portal-launched SSO manual logout through return_to_portal=1 and idle timeout through full_logout=1', () => {
      const portalManual = resolveLogoutNavigation({
        authProvider: 'sso',
        launchOrigin: 'portal',
        ciamBaseUrl,
        reason: 'manual',
        currentPath: '/backoffice/dashboard',
        origin,
      });
      expect(portalManual.targetUrl).toContain(`${ciamBaseUrl}/api/v1/oauth/logout?return_to_portal=1`);
      expect(portalManual.targetUrl).toContain(
        encodeURIComponent(`${origin}/backoffice?local=1`),
      );

      const portalIdle = resolveLogoutNavigation({
        authProvider: 'sso',
        launchOrigin: 'portal',
        ciamBaseUrl,
        reason: 'idle_timeout',
        currentPath: '/backoffice/settings',
        origin,
      });
      expect(portalIdle.targetUrl).toContain(`${ciamBaseUrl}/api/v1/oauth/logout?full_logout=1&reason=idle_timeout`);
    });
  });

  describe('Group K: Admin-Only Settings, Windows Event IDs, Log Ingestion & Export (v2.20.0)', () => {
    it('should map all Windows-aligned Event IDs accurately including SSO-04 vs 4725', () => {
      expect(resolveStandardEventMeta({ category: 'auth', action: 'local_login_success' }).eventId).toBe(4624);
      expect(resolveStandardEventMeta({ category: 'auth', action: 'login_failed' }).eventId).toBe(4625);
      expect(resolveStandardEventMeta({ category: 'auth', action: 'manual_logout' }).eventId).toBe(4634);
      expect(resolveStandardEventMeta({ category: 'ciam_sso', action: 'session_idle_timeout', details: { event_code: 'TO-01' } }).eventId).toBe(4647);
      expect(resolveStandardEventMeta({ category: 'ciam_sso', action: 'login_success', details: { event_code: 'SSO-01' } }).eventId).toBe(4648);
      expect(resolveStandardEventMeta({ category: 'ciam_sso', action: 'account_deactivated', details: { event_code: 'SSO-04' } })).toMatchObject({ eventId: 4625, severity: 'MEDIUM' });
      expect(resolveStandardEventMeta({ category: 'ciam_sso', action: 'account_deactivated' })).toMatchObject({ eventId: 4725, severity: 'HIGH' });
      expect(resolveStandardEventMeta({ category: 'system_setting', action: 'update_ciam_settings' }).eventId).toBe(4719);
      expect(resolveStandardEventMeta({ category: 'ciam_sso', action: 'auto_provision_user' }).eventId).toBe(4720);
      expect(resolveStandardEventMeta({ category: 'identity', action: 'user_enabled' }).eventId).toBe(4722);
      expect(resolveStandardEventMeta({ category: 'ciam_sso', action: 'local_password_rotated' }).eventId).toBe(4723);
      expect(resolveStandardEventMeta({ category: 'identity', action: 'admin_password_reset' }).eventId).toBe(4724);
      expect(resolveStandardEventMeta({ category: 'identity', action: 'user_deleted' }).eventId).toBe(4726);
      expect(resolveStandardEventMeta({ category: 'identity', action: 'user_role_changed' }).eventId).toBe(4728);
      expect(resolveStandardEventMeta({ category: 'identity', action: 'user_updated' }).eventId).toBe(4738);
      expect(resolveStandardEventMeta({ category: 'auth', action: 'account_locked' }).eventId).toBe(4740);
      expect(resolveStandardEventMeta({ category: 'system_blueprint', action: 'view_system_blueprint' }).eventId).toBe(5105);
      expect(resolveStandardEventMeta({ category: 'ciam_sso', action: 'ciam_directory_sync' }).eventId).toBe(5301);
      expect(resolveStandardEventMeta({ category: 'security_break_glass', action: 'toggle_break_glass' })).toMatchObject({ eventId: 5601, severity: 'CRITICAL' });
      expect(resolveStandardEventMeta({ category: 'spoke_app', action: 'export_crm_csv' }).eventId).toBe(5602);
      expect(resolveStandardEventMeta({ category: 'spoke_app', action: 'custom_event' }).eventId).toBe(5603);
    });

    it('should redact nested secret fields and known token formats', () => {
      const sanitized: any = redactSecretsInValue({
        username: 'admin',
        password: 'MyPassword!',
        nested: {
          client_secret: 'abc',
          api_key: 'xyz',
          token: 'jwt_value',
          pinCode: '123456',
          cookie: 'sid=1',
          note: 'key sec_proregis_mgmt_2026 and sk-proj1234567890abcdef',
        },
      });
      expect(sanitized.username).toBe('admin');
      expect(sanitized.password).toBe('***REDACTED***');
      expect(sanitized.nested.client_secret).toBe('***REDACTED***');
      expect(sanitized.nested.api_key).toBe('***REDACTED***');
      expect(sanitized.nested.token).toBe('***REDACTED***');
      expect(sanitized.nested.pinCode).toBe('***REDACTED***');
      expect(sanitized.nested.cookie).toBe('***REDACTED***');
      expect(sanitized.nested.note).not.toContain('sec_proregis_mgmt_2026');
      expect(sanitized.nested.note).not.toContain('sk-proj1234567890abcdef');
    });

    it('should build CIAM ingest payload and export CSV, ECS 8.11 JSON, and CEF', () => {
      const sampleLog: any = {
        id: 42,
        category: 'ciam_sso',
        action: 'login_success',
        status: 'success',
        ipAddress: '10.8.0.14',
        message: 'เข้าสู่ระบบสำเร็จ',
        details: JSON.stringify({ event_code: 'SSO-01', password: 'leak', username: 'chaiwat.n' }),
        triggeredBy: 'user:chaiwat.n',
        eventId: 4648,
        severity: 'INFO',
        actorUsername: 'chaiwat.n',
        targetUsername: 'chaiwat.n',
        shippedToCiam: true,
        shippedAt: new Date('2026-12-27T03:00:00Z'),
        createdAt: new Date('2026-12-27T03:00:00Z'),
      };

      const ingest = buildCiamIngestEvent(sampleLog);
      expect(ingest.external_event_id).toBe('proregis-tx-42');
      expect(ingest.event_id).toBe(4648);
      expect(ingest.status).toBe('SUCCESS');
      expect(ingest.details?.password).toBe('***REDACTED***');

      const csv = formatTransactionLogsExport([sampleLog], 'csv');
      expect(csv.extension).toBe('csv');
      expect(csv.content).toContain('4648');
      expect(csv.content).toContain('chaiwat.n');

      const ecs = formatTransactionLogsExport([sampleLog], 'json');
      const parsed = JSON.parse(ecs.content);
      expect(parsed[0].ecs.version).toBe('8.11.0');
      expect(parsed[0].service.version).toBe('2.20.0');
      expect(parsed[0].event.code).toBe('4648');
      expect(parsed[0].proregis.details.password).toBe('***REDACTED***');

      const cef = formatTransactionLogsExport([sampleLog], 'cef');
      expect(cef.extension).toBe('cef');
      expect(cef.content).toContain('CEF:0|WindowAsia|ProRegis|2.20.0|4648|');
      expect(cef.content).toContain('externalId=proregis-tx-42');
    });

    it('should ship logs non-blockingly, mark shipped on 200, and open circuit breaker on failure', async () => {
      const marked: number[][] = [];
      const mockAudit: any = {
        markTransactionLogsShipped: async (ids: number[]) => {
          marked.push(ids);
        },
      };
      const service = new CiamService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        mockAudit,
        {} as any,
      );
      jest.spyOn(service, 'getSetting').mockImplementation(async (k: string, fb = '') => {
        const m: Record<string, string> = {
          ciam_log_shipping_enabled: 'true',
          ciam_break_glass_active: 'false',
          ciam_base_url: 'https://ciam.windowasia.com',
          ciam_m2m_key: 'sec_test_key',
        };
        return m[k] ?? fb;
      });

      const log: any = {
        id: 101,
        category: 'auth',
        action: 'local_login_success',
        status: 'success',
        ipAddress: '127.0.0.1',
        message: 'login ok',
        details: null,
        triggeredBy: 'user:admin',
        eventId: 4624,
        severity: 'INFO',
        createdAt: new Date(),
      };

      const prevFetch = global.fetch;
      try {
        global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 }) as any;
        expect(await service.shipTransactionLogBestEffort(log)).toBe(true);
        expect(marked).toEqual([[101]]);

        global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 }) as any;
        expect(await service.shipTransactionLogBestEffort({ ...log, id: 102 })).toBe(false);
        // Circuit breaker should prevent immediate second fetch
        expect(await service.shipTransactionLogBestEffort({ ...log, id: 103 })).toBe(false);
        expect((global.fetch as jest.Mock).mock.calls.length).toBe(1);
      } finally {
        global.fetch = prevFetch;
      }
    });

    it('should strip settings menu permission for non-SYSTEM_ADMIN roles', async () => {
      let saved: any = null;
      const mockRoleRepo: any = {
        findOne: async () => null,
        create: (d: any) => d,
        save: async (d: any) => {
          saved = d;
          return d;
        },
      };
      const usersService = new UsersService({} as any, mockRoleRepo, {} as any);
      await usersService.updateRolePermissions(UserRole.CRM_MANAGER, ['dashboard', 'crm', 'settings']);
      expect(saved.allowedMenus).toEqual(['dashboard', 'crm']);

      await usersService.updateRolePermissions(UserRole.SYSTEM_ADMIN, ['dashboard', 'settings']);
      expect(saved.allowedMenus).toEqual(['dashboard', 'settings']);
    });
  });
});
