# 03 — Functions & Modules Catalog (ProRegis)

---

## 1. Backend Controllers & Core Services (`api/src/`)

| Module / File | Class / Function | Responsibility & Business Rules |
| :--- | :--- | :--- |
| **Auth** (`api/src/auth/auth.controller.ts`) | `AuthController` (`getLoginChallenge`, `login`, `changeLocalPassword`, `pingSession`, `logout`) | จัดการ Login (DB/AD), ออก HMAC Challenge (`GET /login-challenge`), เปลี่ยนรหัสผ่าน 90 วัน, Ping/Logout + Audit `TO-01` |
| **Bot Defense** (`api/src/auth/bot-defense.ts`) | `createLoginChallenge`, `verifyLoginChallenge`, `evaluateBotDefense`, `evaluateRateLimitOnly`, `resolveClientIp` | ป้องกันบอท 3 ชั้น: Sliding-Window IP Rate Limit (10/60s + `Retry-After`), Honeypot (`corporate_fax`, `security_honey`), Server-Signed HMAC Timing Guard (>=350ms, `X-Challenge-Expired`) |
| **JWT Guard** (`api/src/auth/jwt-auth.guard.ts`) | `JwtAuthGuard`, `revokeUserActiveSessions`, `checkSessionIdleStatus` | Zero-DI Guard ตรวจ JWT, Session Revocation, Sliding Idle Timeout (`X-Session-Expired: idle_timeout` + `TO-01` callback) |
| **Roles Guard** (`api/src/auth/roles.guard.ts`) | `RolesGuard`, `@Roles(...)` | ตรวจ Role (`SYSTEM_ADMIN`, `QR_GENERATOR`, `CRM_MANAGER`, `IMAGE_EDITOR`) |
| **CIAM Core** (`api/src/ciam/ciam.service.ts`) | `CiamService` (Groups A–E) | อ่าน/เขียน `system_settings` แบบ Real-time, OIDC PKCE `S256`, JWKS `RS256`, JIT Provisioning (`IMAGE_EDITOR`), Break-Glass + Telegram Alert, Mode A/C Sync + 120s Heartbeat Worker, AI Copilot |
| **CIAM Endpoints** (`api/src/ciam/ciam.controller.ts`) | `CiamSettingsController`, `CiamSsoAuthController`, `CiamDirectoryController`, `CiamAgentController`, `AiCopilotController` | เปิด API หมวด A–E และ `/backoffice/transaction-logs` พร้อม M2M IP Whitelist + `X-CIAM-Framework-Version: 2.17.0` |
| **AI Tools & MCP** (`api/src/ciam/ai-tools.service.ts`) | `AiToolsService` (`gatherScopedToolContext`, `invokeCentralIamMcpTool`, `isMutationRequest`) | Read-Only Analytics Tools ภายใน ProRegis กรองตาม RBAC + เชื่อมต่อ Central IAM MCP SSE + บล็อก Mutation 100% |
| **System Blueprint** (`api/src/ciam/system-blueprint.service.ts`, `system-blueprint.controller.ts`) | `SystemBlueprintService`, `SystemBlueprintController` | อ่านและ Export เอกสาร `docs/blueprint/*.md` เฉพาะ `SYSTEM_ADMIN` พร้อมบันทึก Audit (`BP-01`, `BP-02`) |
| **Audit** (`api/src/audit/audit.service.ts`) | `AuditService`, `normalizeAuditIp` | บันทึก `audit_logs` และ `transaction_logs` (บังคับ IP Address ไม่เป็น NULL, fallback `'127.0.0.1 (SYSTEM)'`) |
| **Users** (`api/src/users/users.service.ts`, `users.controller.ts`) | `UsersService`, `validatePasswordComplexity`, `isPasswordExpired` | จัดการบัญชี Admin, ตรวจ Password Complexity 6 ข้อ (8–16 ตัวอักษร), ตรวจอายุรหัสผ่าน 90 วัน |
| **Backoffice** (`api/src/backoffice/backoffice.controller.ts`, `backoffice.service.ts`) | `BackofficeController`, `BackofficeService` | สร้าง/ถอดรหัส QR Dynamic AES, Production Tracker, Dashboard Summary, Image Upload, Settings (General/SMS/Email/Telegram/SAP), Reset Test Data |
| **CRM** (`api/src/crm/crm.controller.ts`, `crm.service.ts`) | `CrmController`, `CrmService` | ค้นหา/Export ทะเบียนรับประกัน, Normalize ชื่อจังหวัด (`Bangkok` -> `กรุงเทพมหานคร`) |
| **Customer Flows** (`products/`, `otp/`, `registration/`, `sap/`, `telegram/`) | `ProductsService`, `OtpService`, `RegistrationService`, `SapService`, `TelegramService` | Flow ลูกค้าลงทะเบียนรับประกัน Static/Dynamic QR, OTP SMSMKT/TEST, SAP B1 Fallback, แจ้งเตือน Telegram |

---

## 2. Frontend App Router Modules (`web/src/app/`)

| Route / Component | Responsibility |
| :--- | :--- |
| `p/[token]/page.tsx` + `QrScannerModal.tsx` + `my-warranty/page.tsx` | หน้าลงทะเบียนรับประกันและประวัติลูกค้า (แยกขาดจาก Backoffice/CIAM) |
| `backoffice/page.tsx` | หน้า Login หลังบ้าน: Auto-SSO 1-Click Launch, `?local=1`, `?reason=idle_timeout` + `prompt=login`, HMAC `login-challenge`, Honeypot, Password Manager fields |
| `auth/start/page.tsx` & `backoffice/auth/start/page.tsx` | RFC 9700 Seamless SSO Initiation Bounce (ส่งต่อ `prompt=login` & `reason=idle_timeout` เมื่อต้อง Re-Auth) |
| `auth/callback/page.tsx` & `backoffice/auth/callback/page.tsx` | OAuth2 Callback แลกเปลี่ยน Token, เก็บ session และพาไปหน้าเป้าหมายหรือหน้าแรกตาม Role |
| `backoffice/layout.tsx` | Sidebar Guard, Global `401 X-Session-Expired: idle_timeout` Interceptor, Coordinated SSO Logout, `IdleTimeoutModal`, `ForcedPasswordChangeModal`, `SpokeCopilotWidget` |
| `backoffice/useIdleTimeout.ts` & `IdleTimeoutModal.tsx` | จับ Activity แบบ Throttled + Cross-Tab Sync (`bo_last_activity_at`) + Countdown Modal `"ขยายเวลาใช้งาน"` |
| `backoffice/ForcedPasswordChangeModal.tsx` | Modal บังคับเปลี่ยนรหัสผ่านเมื่อครบ 90 วัน พร้อม Real-time Checklist 6 ข้อ |
| `backoffice/SpokeCopilotWidget.tsx` | Floating AI Chat Widget แสดงเฉพาะเมื่อเปิดใช้งานและพร้อมใช้งานเท่านั้น |
| `backoffice/settings/page.tsx` & `SystemBlueprintTab.tsx` | หน้าตั้งค่าระบบ 9 แท็บ (General, CIAM, AI, SMS, Email, Telegram, SAP, System Blueprint, Danger Zone) |
| `backoffice/logs/page.tsx` | แสดง Audit Logs และ Transaction Logs Central IAM พร้อมคอลัมน์ `IP Address` |
