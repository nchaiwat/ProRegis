# 03 — Functions & Modules Catalog (ProRegis)

---

## 1. Backend Controllers & Core Services (`api/src/`)

| Module / File | Class / Function | Responsibility & Business Rules |
| :--- | :--- | :--- |
| **Auth** (`api/src/auth/auth.controller.ts`) | `AuthController` (`getLoginChallenge`, `login`, `changeLocalPassword`, `pingSession`, `logout`) | จัดการ Login (DB/AD พร้อม `redirect: 'manual'` & Timeout, PIN เฉพาะ Role หน้างานผ่าน `bcrypt`), ออก HMAC Challenge, เปลี่ยนรหัสผ่าน 90 วัน, Ping/Logout + Audit `TO-01` |
| **API Security & Filter** (`api/src/common/api-security.ts`, `http-exception.filter.ts`) | `timingSafeStringEqual`, `assertSafeOutboundUrl`, `buildCorsOriginChecker`, `clampPagination`, `ScopedRateLimiter`, `SafeHttpExceptionFilter` | ป้องกัน SSRF/Metadata, CORS Allowlist, Constant-Time Secret Compare, Rate Limit ราย Endpoint (`ai_chat`, `crm_export`, `qr_generate`, `otp_request`, `test_*`), Pagination Clamp, ซ่อน Error 500 Stack Trace |
| **Bot Defense** (`api/src/auth/bot-defense.ts`) | `createLoginChallenge`, `verifyLoginChallenge`, `evaluateBotDefense`, `evaluateRateLimitOnly`, `resolveClientIp` | ป้องกันบอท 3 ชั้น: Sliding-Window IP Rate Limit (10/60s + `Retry-After`), Honeypot (`corporate_fax`, `security_honey`), Server-Signed HMAC Timing Guard (>=350ms, `X-Challenge-Expired`) |
| **JWT Guard** (`api/src/auth/jwt-auth.guard.ts`) | `JwtAuthGuard`, `revokeUserActiveSessions`, `checkSessionIdleStatus` | Zero-DI Guard ตรวจ JWT, Session Revocation, Sliding Idle Timeout (`X-Session-Expired: idle_timeout` + `TO-01` callback) |
| **Roles Guard** (`api/src/auth/roles.guard.ts`) | `RolesGuard`, `@Roles(...)` | ตรวจ Role (`SYSTEM_ADMIN`, `QR_GENERATOR`, `CRM_MANAGER`, `IMAGE_EDITOR`) |
| **CIAM Core** (`api/src/ciam/ciam.service.ts`) | `CiamService` (Groups A–E, K, Framework `2.20.0`) | อ่าน/เขียน `system_settings` แบบ Real-time + SSRF Guard, OIDC PKCE `S256`, JWKS `RS256`, JIT Provisioning (`IMAGE_EDITOR`), Constant-Time M2M Key, Mode A/C Sync + 120s Heartbeat Worker (`logs[]`), Non-Blocking Log Shipper (`ciam_log_shipping_enabled` + Circuit Breaker), AI Copilot & `getAiCopilotReadyStatus` |
| **CIAM Endpoints** (`api/src/ciam/ciam.controller.ts`) | `CiamSettingsController`, `CiamSsoAuthController`, `CiamDirectoryController`, `CiamAgentController`, `AiCopilotController` | เปิด API หมวด A–E, K (`GET /settings/ai` ล็อก `SYSTEM_ADMIN`, `GET /ai/status` คืนเฉพาะ `{ ready }`), `GET /backoffice/transaction-logs` (Filter) & `/export` (`csv`/`json` ECS/`cef`), Rate Limit `/auth/sso/authorize-url` & `/ai/chat`, `X-CIAM-Framework-Version: 2.20.0` |
| **AI Tools & MCP** (`api/src/ciam/ai-tools.service.ts`) | `AiToolsService` (`gatherScopedToolContext`, `invokeCentralIamMcpTool`, `isMutationRequest`) | Read-Only Analytics Tools ภายใน ProRegis กรองตาม RBAC + เชื่อมต่อ Central IAM MCP SSE (`redirect: 'manual'` + SSRF Check) + บล็อก Mutation 100% |
| **System Blueprint** (`api/src/ciam/system-blueprint.service.ts`, `system-blueprint.controller.ts`) | `SystemBlueprintService`, `SystemBlueprintController` | อ่านและ Export เอกสาร `docs/blueprint/*.md` เฉพาะ `SYSTEM_ADMIN` พร้อมบันทึก Audit (`BP-01`, `BP-02`) |
| **Audit & Event Taxonomy** (`api/src/audit/audit.service.ts`, `event-taxonomy.ts`) | `AuditService`, `normalizeAuditIp`, `resolveStandardEventMeta`, `redactSecretsInValue`, `buildCiamIngestEvent`, `formatTransactionLogsExport` | บันทึก `audit_logs` และ `transaction_logs` (Event ID `4624`–`5603`, Severity, IP ไม่เป็น NULL, Secret Redaction), Non-blocking Shipper Callback, Filtered Query, Export CSV / ECS 8.11 JSON / CEF |
| **Users** (`api/src/users/users.service.ts`, `users.controller.ts`) | `UsersService`, `validatePasswordComplexity`, `isPasswordExpired`, `isPinRoleAllowed` | จัดการบัญชี Admin, ตรวจ Password Complexity 6 ข้อ (8–16 ตัวอักษร), อายุรหัสผ่าน 90 วัน, Hash `pin_hash` ด้วย `bcrypt` เฉพาะ Role หน้างาน และไม่ส่งคืน PIN ผ่าน `GET /users` |
| **Backoffice** (`api/src/backoffice/backoffice.controller.ts`, `backoffice.service.ts`) | `BackofficeController`, `BackofficeService` | สร้าง/ถอดรหัส QR Dynamic AES, Production Tracker, Dashboard, Image Upload (`10MB`), `GET /backoffice/ui-config`, Settings Allowlist + Secret Masking (ซ่อน `ciam_*`/`ai_*`), Enforce `@Roles` ครบทุก Endpoint |
| **CRM** (`api/src/crm/crm.controller.ts`, `crm.service.ts`) | `CrmController`, `CrmService` | ค้นหา (`limit <= 100`), Export CSV (Rate Limited 10/60s), Normalize ชื่อจังหวัด (`Bangkok` -> `กรุงเทพมหานคร`) |
| **Customer Flows** (`products/`, `otp/`, `registration/`, `sap/`, `telegram/`) | `ProductsService`, `OtpService`, `RegistrationService`, `SapService`, `TelegramService` | Flow ลูกค้าลงทะเบียนรับประกัน Static/Dynamic QR, OTP SMSMKT/TEST (Rate Limit `/otp/request`), SAP B1 Fallback, แจ้งเตือน Telegram |

---

## 2. Frontend App Router Modules (`web/src/app/`)

| Route / Component | Responsibility |
| :--- | :--- |
| `p/[token]/page.tsx` + `QrScannerModal.tsx` + `my-warranty/page.tsx` | หน้าลงทะเบียนรับประกันและประวัติลูกค้า (แยกขาดจาก Backoffice/CIAM) |
| `backoffice/page.tsx` | หน้า Login หลังบ้าน: Auto-SSO 1-Click Launch (แยก `portal` vs `direct`), `?local=1`, `?reason=idle_timeout` + `prompt=login`, HMAC `login-challenge`, Honeypot, Password Manager fields |
| `auth/start/page.tsx` & `backoffice/auth/start/page.tsx` | RFC 9700 Seamless SSO Initiation Bounce (ตรวจ `?launch=portal` บันทึก `bo_pending_launch_origin`, ส่งต่อ `prompt=login` & `reason=idle_timeout`) |
| `auth/callback/page.tsx` & `backoffice/auth/callback/page.tsx` | OAuth2 Callback แลกเปลี่ยน Token, บันทึก `bo_auth_provider` + `bo_launch_origin`, และพาไปหน้าเป้าหมายตาม Role |
| `web/src/lib/auth-logout.ts` | `resolveLogoutNavigation` — ตัดสินใจปลายทาง Logout ตามต้นทาง v2.19.0 (`local` vs `sso/direct` vs `sso/portal`) |
| `backoffice/layout.tsx` | Sidebar Guard, อ่าน `QR_CODE_MODE` ผ่าน `GET /backoffice/ui-config`, Global `401` Interceptor (Idle & Expired), Entry-Origin-Aware Logout, `IdleTimeoutModal`, `ForcedPasswordChangeModal`, `SpokeCopilotWidget` |
| `backoffice/useIdleTimeout.ts` & `IdleTimeoutModal.tsx` | จับ Activity แบบ Throttled + Cross-Tab Sync (`bo_last_activity_at`) + Countdown Modal `"ขยายเวลาใช้งาน"` |
| `backoffice/ForcedPasswordChangeModal.tsx` | Modal บังคับเปลี่ยนรหัสผ่านเมื่อครบ 90 วัน พร้อม Real-time Checklist 6 ข้อ |
| `backoffice/SpokeCopilotWidget.tsx` | Floating AI Chat Widget อ่านเฉพาะ `GET /ai/status` (`{ ready }`) และแสดงเฉพาะเมื่อเปิดใช้งานพร้อมใช้งาน |
| `backoffice/settings/page.tsx` & `SystemBlueprintTab.tsx` | หน้าตั้งค่าระบบ 9 แท็บ (Redirect Non-Admin ทันที + Toggle `ciam_log_shipping_enabled` + System Blueprint Viewer) |
| `backoffice/logs/page.tsx` | Expandable Audit Log Explorer (Redirect Non-Admin, Filter Event ID/Category/Severity/Status/Search, CIAM Sync badge, Export CSV/JSON ECS/CEF) |
