# ProRegis — Engineering Handoff Document (HANDOFF.md)

**อัปเดตล่าสุด:** 27 ธันวาคม 2026  
**สถานะระบบ:** Production Ready (Full Compliance with Central IAM Standard Specification v2.20.0 + Admin-Only Settings + Event ID Taxonomy + Spoke Log Ingestion)  
**Latest Feature:** อัปเกรดมาตรฐานจาก v2.19.0 เป็น **v2.20.0** (หมวด K: Strict Admin-Only Settings Visibility, Windows-Aligned Event IDs `4624`–`5603`, Centralized Spoke-to-CIAM Log Ingestion, Expandable Audit Log Explorer & CSV/ECS/CEF Export)  
**สถาปัตยกรรมหลัก (Architecture Mode):** **Mode A: Cloud Two-Way (Full Two-Way Integration)** พร้อมกลไกเสริม **Mode C (Outbound Reverse Heartbeat 120s & Instant Sync)**  
**ขอบเขตงาน:** ระบบหลังบ้าน (Backoffice) — Enterprise Central IAM Integration (v2.20.0), Admin-Only Settings & Log Ingestion (หมวด K), Entry-Origin-Aware Logout (หมวด 5.3), OWASP API Security Top 10 (หมวด J), Coordinated SSO Idle Timeout & `prompt=login` (หมวด H), Clock-Skew-Proof HMAC Login Challenge (หมวด F), In-App System Blueprint (หมวด I), In-App AI Copilot Read-Only Tools & CIAM MCP SSE (หมวด E), Mandatory Audit IP Logging, 90-Day Password Rotation (หมวด G)

---

## 1. กฎเหล็กในการพัฒนาและ Deploy (Critical Golden Rules)

> **⚠️ กฎสำคัญที่สุด:**
> 1. **Local Automated Testing & Autonomous Git Push:**
>    - ผู้พัฒนา/AI ต้องทำการทดสอบบนเครื่อง Local ให้ผ่าน 100% ทุกครั้งก่อน Push:
>      - Unit Tests: `npm --prefix api run test`
>      - Backend Build: `npm --prefix api run build`
>      - Frontend Build: `npm --prefix web run build`
>    - เมื่อผ่านทั้งหมดแล้ว AI สามารถดำเนินการ `git add .`, `git commit` และ `git push origin main` ได้ทันที
> 2. **VPS Execution โดย USER เท่านั้น:**
>    - USER จะเป็นผู้สั่งการรันคำสั่งบนเซิร์ฟเวอร์ VPS Production เท่านั้น:
>      ```bash
>      cd /var/www/Proregis
>      git pull origin main
>      docker compose up -d --build
>      ```
>    - **ห้ามรัน `docker-compose.local.yml` บน VPS เด็ดขาด** (VPS ใช้ Traefik Reverse Proxy บน `root_default` network)
> 3. **Zero `.env` Dependency:**
>    - **ห้ามแก้ไฟล์ `api/.env`** เพื่อใส่ค่าคอนฟิก Central IAM, AI Copilot หรือ Session/Idle Timeout — ค่าคอนฟิกทั้งหมดต้องเก็บในตาราง `system_settings` เพื่อเปลี่ยนได้แบบ Real-time โดยไม่ต้อง Rebuild Container และไม่เกิด Merge Conflict บน VPS
> 4. **ขอบเขตการทำงาน (Customer vs Backoffice Boundary):**
>    - **Customer Flow (`/`, `/p/[token]`, `/my-warranty`):** สำหรับลูกค้าลงทะเบียนรับประกันสินค้าผ่านมือถือ (OTP SMS / LINE / Profile & OTP Session Storage) **ห้ามแตะต้องหรือนำระบบ Central IAM SSO หรือ Idle Timeout ไปปะปนโดยเด็ดขาด**
>    - **Backoffice Flow (`/backoffice/*`, `/auth/*`):** สำหรับผู้ดูแลระบบและพนักงาน Window Asia เท่านั้น ใช้ระบบ Central IAM SSO (v2.20.0) ควบคู่กับ Local DB และ Active Directory (AD)

---

## 2. สรุปการส่งมอบล่าสุด (Latest Release Summary: v2.20.0)

การอัปเกรดจากมาตรฐาน Central IAM **v2.19.0 &rarr; v2.20.0** (หมวด K ข้อ 17) ดำเนินการครบทั้ง 5 ขั้นตอนแล้ว:
- **Strict Admin-Only Settings Visibility (ข้อ 17.1):**
  - ล็อก `GET /api/settings/ai` เป็น `@Roles('SYSTEM_ADMIN')` และเปิด `GET /api/ai/status` คืนเฉพาะ `{ ready: boolean }` สำหรับ [`SpokeCopilotWidget.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/SpokeCopilotWidget.tsx)
  - บังคับ Redirect Non-Admin ทันทีใน [`settings/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/settings/page.tsx) และ [`logs/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/logs/page.tsx), Hard-guard เมนู Admin ใน [`layout.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/layout.tsx) และตัด `'settings'` ออกอัตโนมัติใน `UsersService.updateRolePermissions()` สำหรับ Role ที่ไม่ใช่ `SYSTEM_ADMIN`
- **Windows-Aligned Event ID Taxonomy & Secret Redaction (ข้อ 17.2):**
  - เพิ่มคอลัมน์แบบ Additive-Only ใน `transaction_logs` (`event_id`, `severity`, `actor_username`, `target_username`, `shipped_to_ciam`, `shipped_at`) ปลอดภัยต่อ `synchronize: true`
  - สร้าง [`event-taxonomy.ts`](file:///d:/Python/ProRegis/api/src/audit/event-taxonomy.ts) แปลงรหัส `4624`–`5603` (แยก `SSO-04` -> `4625` ออกจาก `account_deactivated` -> `4725`), กรองความลับก่อนบันทึก/ส่งออก และผูก Audit Hooks ใน `AuthController`, `UsersController`, `BackofficeController`, `CrmController`, `CiamAgentController`
- **Centralized Spoke-to-CIAM Log Ingestion (ข้อ 17.3):**
  - เชื่อม `AuditService` → `CiamService` ผ่าน Callback `setTransactionLogShipper` (Zero-DI / No Circular Dependency) ส่ง Log แบบ Fire-and-Forget ไปยัง `POST /api/v1/logs/ingest` พร้อม `external_event_id: proregis-tx-{id}`, Circuit Breaker 60 วินาที, Rate Cap `110/min` และสวิตช์ `ciam_log_shipping_enabled` ในแท็บ Central IAM
  - รอบ Heartbeat 120 วินาทีแนบ `logs[]` สูงสุด 100 รายการที่ยังไม่ได้ส่ง (เฉพาะรายการใหม่ตั้งแต่ `serviceStartedAt`)
- **Expandable Audit Log Explorer & Export (ข้อ 17.4–17.5):**
  - อัปเกรด [`logs/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/logs/page.tsx) เป็นตารางคลิกขยายแถว (Expandable Drawer), กรอง `Search` / `Event ID` / `Category` / `Severity` / `Status`, แสดง badge `CIAM Sync` และ Export `CSV` / `JSON (ECS 8.11)` / `CEF` ผ่าน `GET /api/backoffice/transaction-logs/export`
- **Framework Compliance Handshake:** อัปเดต `CIAM_FRAMEWORK_VERSION` เป็น `'2.20.0'` ใน [`ciam.service.ts`](file:///d:/Python/ProRegis/api/src/ciam/ciam.service.ts) และ [`ciam_agent.py`](file:///d:/Python/ProRegis/ciam_agent.py)

### สรุปรุ่นก่อนหน้า (v2.19.0)

การอัปเกรดจากมาตรฐาน Central IAM **v2.17.0 &rarr; v2.19.0** (ครอบคลุม v2.18.0 OWASP API Security Top 10 และ v2.19.0 Entry-Origin-Aware Logout) ดำเนินการครบถ้วนแล้ว:
- **Entry-Origin-Aware Logout & Strict Local Logout Isolation (หมวด 5.3, 10.6, 14.3 — v2.19.0):**
  - แยกต้นทางการเข้าสู่ระบบชัดเจน 3 กรณีผ่าน [`auth-logout.ts`](file:///d:/Python/ProRegis/web/src/lib/auth-logout.ts), [`auth/start/page.tsx`](file:///d:/Python/ProRegis/web/src/app/auth/start/page.tsx), [`auth/callback/page.tsx`](file:///d:/Python/ProRegis/web/src/app/auth/callback/page.tsx), [`backoffice/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/page.tsx), [`layout.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/layout.tsx), และ [`useIdleTimeout.ts`](file:///d:/Python/ProRegis/web/src/app/backoffice/useIdleTimeout.ts):
    1. **Local / Break-Glass (`auth_provider = "local"`):** ทั้ง Manual Logout และ Idle Timeout กลับ `/backoffice?local=1` หรือ `/backoffice?reason=idle_timeout` เท่านั้น ห้ามผ่าน CIAM เด็ดขาด
    2. **SSO เข้าตรง (`launch_origin = "direct"`):** Manual Logout ผ่าน `{ciam_base_url}/api/v1/oauth/logout?full_logout=1&post_logout_redirect_uri=.../backoffice?local=1` เพื่อล้าง CIAM Session แล้วหยุดที่หน้า Login ของ ProRegis
    3. **SSO จาก CIAM Portal (`?launch=portal`, `launch_origin = "portal"`):** Manual Logout ผ่าน `{ciam_base_url}/api/v1/oauth/logout?return_to_portal=1&post_logout_redirect_uri=.../backoffice?local=1` เพื่อกลับ `/portal` เฉพาะเมื่อยังมี CIAM Session
  - ขยาย Global `window.fetch` 401 Interceptor ใน [`layout.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/layout.tsx) ให้จับทั้ง `401 idle_timeout` และ `401 expired` และอ่าน `qrMode` ผ่าน `GET /backoffice/ui-config`
  - อัปเดต `CIAM_FRAMEWORK_VERSION` เป็น `'2.19.0'` ใน [`ciam.service.ts`](file:///d:/Python/ProRegis/api/src/ciam/ciam.service.ts) และ [`ciam_agent.py`](file:///d:/Python/ProRegis/ciam_agent.py)
- **OWASP API Security Top 10 Compliance (หมวด J — v2.18.0):**
  - **API2 (Constant-Time & Operational PIN):** เปลี่ยน `verifyCiamM2MRequest()` ใช้ `timingSafeStringEqual()`, จำกัด Quick PIN 6 หลักเฉพาะ Role หน้างาน (`QR_GENERATOR`, `IMAGE_EDITOR`) เก็บเป็น `bcrypt` Hash ใน `users.pin_hash` พร้อม Lazy Migration และไม่ส่งคืน PIN ใน `GET /users`
  - **API3 (BOPLA Settings Isolation):** `GET /backoffice/settings` กรองคีย์ `ciam_*` / `ai_*` ออกและ Mask ความลับ (`TELEGRAM_BOT_TOKEN`, `SAP_PASSWORD`, `SMS_API_SECRET`, `SMTP_PASS`) พร้อม Allowlist บน `POST /backoffice/settings`
  - **API4 / API6 (Rate Limiting, Payload & Pagination Caps):** เพิ่ม Per-Endpoint Rate Limit (`/auth/sso/authorize-url`, `/ai/chat`, `/crm/export`, `/backoffice/generate`, `/test-email`, `/test-telegram`, `/otp/request`), Clamp Pagination (`crm <= 100`, `logs <= 500`), และจำกัด Body Size (`2 MB` ทั่วไป / `10 MB` เฉพาะ `/backoffice/upload-image`)
  - **API5 (BFLA):** เพิ่ม `@Roles(...)` บน `next-sequence`, `dashboard-summary`, `production-tracker`, `check-product`, `lot-summary/:docNum`
  - **API7 / API10 (SSRF & Outbound Guard):** เพิ่ม `assertSafeOutboundUrl()` บล็อก Cloud Metadata (`169.254.0.0/16`, `metadata.google.internal`) & Embedded Credentials และบังคับ `redirect: 'manual'` + Timeout บน Outbound `fetch`
  - **API8 / API9 (Production Hardening & API Inventory):** CORS Allowlist (`buildCorsOriginChecker`), Security Headers (`nosniff`, `DENY`, `no-store` ใน [`main.ts`](file:///d:/Python/ProRegis/api/src/main.ts) และ [`docker-compose.yml`](file:///d:/Python/ProRegis/docker-compose.yml)), `SafeHttpExceptionFilter` ซ่อน Error 500 Stack Trace และจัดทำทะเบียน API ครบทุก Endpoint ใน [`04-data-and-api.md`](file:///d:/Python/ProRegis/docs/blueprint/04-data-and-api.md)

---

## 3. ภาพรวมมาตรฐาน Central IAM Integration (v2.20.0) ครบทั้ง 11 หมวด (Groups A–K)

### 3.1 ตารางสรุปความสอดคล้องรายหมวด (Groups A–K)

| หมวด | รายละเอียดและกลไกการทำงาน | Endpoints & ไฟล์หลักที่รับผิดชอบ |
|---|---|---|
| **Group A: Settings Channel** | • ดึงและแก้ไขคอนฟิก Central IAM แบบ Real-time จาก DB (Zero `.env` Dependency)<br>• Masking รหัสลับ `ciam_client_secret` และ `ciam_m2m_key` ไม่ส่งคืนค่าเต็มผ่าน GET API<br>• ทดสอบการเชื่อมต่อ OIDC Discovery & Asymmetric JWKS Keys จากเซิร์ฟเวอร์ | `GET /api/settings/ciam-sso`<br>`PUT /api/settings/ciam-sso`<br>`POST /api/settings/ciam-sso/test-connection` |
| **Group B: SSO Execution Flow** | • OIDC Authorization Code Flow with PKCE (`S256`) และ Asymmetric RS256 Signature Verification ผ่าน JWKS<br>• **Framework Version Handshake:** ส่ง `"framework_version": "2.20.0"` และค่า `idle_timeout_minutes`, `idle_warning_seconds`, `session_ttl_minutes` ใน `GET /api/auth/sso/config`<br>• รองรับ `?launch=portal` สำหรับ Entry-Origin-Aware Logout และ `prompt=login` / `reason=idle_timeout` สำหรับ Idle Re-Auth<br>• Just-In-Time (JIT) Auto-Provisioning สิทธิ์เริ่มต้น `IMAGE_EDITOR` (Least Privilege)<br>• **SSO Inactive Guard (`SSO-04`):** ปฏิเสธการล็อกอินทันทีหากบัญชีในระบบลูกถูกระงับสิทธิ์ (`is_active: false`) แม้จะถือ Token ที่ถูกต้องจาก CIAM<br>• สวิตช์ฉุกเฉิน Break-Glass พร้อมแจ้งเตือน Telegram ผู้บริหารไอที | `GET /api/auth/sso/config`<br>`GET /api/auth/sso/login` & `/start`<br>`POST /api/auth/sso/authorize-url`<br>`POST /api/auth/sso/callback`<br>`POST /api/auth/sso/break-glass-toggle` |
| **Group C: Inbound Directory (Mode A)** | • M2M Directory Governance ตรวจสอบ `X-Management-API-Key` แบบ Constant-Time, IP Whitelist (`157.173.219.153` ฯลฯ) และ Replay Timestamp (5 นาที)<br>• ลำดับการอ่าน IP Headers: `x-ciam-origin-ip` &rarr; `x-origin-ip` &rarr; `cf-connecting-ip` &rarr; `x-forwarded-for`<br>• **Framework Version Handshake:** ส่ง `"framework_version": "2.20.0"` ใน Root JSON และ Header `X-CIAM-Framework-Version: 2.20.0` | `GET /api/v1/directory/accounts`<br>`POST /api/v1/directory/accounts`<br>`PATCH /api/v1/directory/accounts/:username/status` |
| **Group D: Outbound Agent & True 2-Way Sync (Mode C)** | • Reverse Heartbeat Background Worker ยิง Outbound HTTPS 443 ไปยัง CIAM ทุก 120 วินาที พร้อม `"framework_version": "2.20.0"`, แนบ `logs[]` ที่ยังไม่ได้ส่ง (สูงสุด 100 รายการตั้งแต่ `serviceStartedAt`) และรับค่า `idle_timeout_minutes` จาก CIAM อัตโนมัติ<br>• **True 2-Way Status Sync:** ส่ง Payload `accounts` ระบุ `status_origin: 'SPOKE_APP'`, `status_updated_at` (ทั้งใน Worker และ [`ciam_agent.py`](file:///d:/Python/ProRegis/ciam_agent.py))<br>• **Timestamp Reconciliation & Authority Lock:** เปรียบเทียบเวลาแก้ไขล่าสุด และเคารพการล็อคสิทธิ์ (`is_status_locked`) จาก CIAM<br>• รองรับคำสั่ง `PROVISION_USER`, `DISABLE_USER`, `ENABLE_USER`, `REQUEST_FULL_SYNC`<br>• ปุ่ม `[ ⚡ ซิงก์บัญชีผู้ใช้กับ CIAM ทันที ]` บนหน้า Settings (บันทึก Event `5301`) | `POST /api/settings/ciam-agent/sync-now`<br>[`api/src/ciam/ciam.service.ts`](file:///d:/Python/ProRegis/api/src/ciam/ciam.service.ts)<br>[`ciam_agent.py`](file:///d:/Python/ProRegis/ciam_agent.py) |
| **Group E: In-App AI Copilot & MCP Tools** | • ผู้ช่วย AI ประจำระบบหลังบ้าน รองรับ Google Gemini, OpenAI, Anthropic, Ollama, Custom และ Zero-Cost Local Assistant Fallback<br>• **Read-Only ProRegis Tools & CIAM MCP SSE:** ดึงข้อมูลเชิงวิเคราะห์ตาม RBAC (`proregis_warranty_overview`, `proregis_production_summary`, `proregis_lookup_docnum`, `proregis_user_security_summary`, `proregis_image_catalog_summary`) และเรียก `${ciam_base_url}/api/v1/mcp/sse` สำหรับ `SYSTEM_ADMIN` พร้อม `isMutationRequest` & `assertReadOnlyToolAllowed` Guard<br>• Zero-Training DLP Headers (`X-No-Model-Training: true`, `X-Data-Retention: none`, `X-OpenAI-Data-Usage-Opt-Out: true`, `store: false`) และ `sanitizeContextForPrivacy()`<br>• Strict Admin-Only `/api/settings/ai` และใช้ `GET /api/ai/status` (`{ ready }`) สำหรับซ่อน/แสดง Widget | `GET /api/settings/ai` (`SYSTEM_ADMIN` only)<br>`PUT /api/settings/ai`<br>`POST /api/settings/ai/test`<br>`GET /api/ai/status` (`{ ready }`)<br>`POST /api/ai/chat`<br>[`api/src/ciam/ai-tools.service.ts`](file:///d:/Python/ProRegis/api/src/ciam/ai-tools.service.ts)<br>[`api/src/ciam/privacy-dlp.ts`](file:///d:/Python/ProRegis/api/src/ciam/privacy-dlp.ts)<br>[`web/src/app/backoffice/SpokeCopilotWidget.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/SpokeCopilotWidget.tsx) |
| **Group F: In-App Bot Defense 3 ชั้น (v2.10.0 – v2.16.0)** | • **Layer 1 (IP Rate Limiting):** Sliding-Window 10 requests / 60 วินาที ต่อ IP (รวมถึง `/auth/sso/callback`) พร้อม HTTP Header `Retry-After`, รองรับ `CF-Connecting-IP` และ Corporate IP Whitelist<br>• **Layer 2 (Decoy Honeypot Trap):** ฟิลด์หลอก `corporate_fax` และ `security_honey` ซ่อนจากมนุษย์ด้วย CSS `left: -9999px` และ `tabIndex={-1}` หากมีบอทกรอกเข้ามาจะ Reject ทันทีด้วย HTTP 401<br>• **Layer 3 (Clock-Skew-Proof HMAC Login Challenge v2.16.0):** Endpoint `GET /api/v1/auth/login-challenge` ออก Token `{server_ts_ms}.{nonce}.{hmac_sha256}` ตรวจ Server Delta >= 350ms, หมดอายุ > 24 ชม. ส่ง Header `X-Challenge-Expired: 1`, รองรับ `client_elapsed_ms` (`performance.now()`) fallback และ `id`/`name`/`autoComplete` สำหรับ Password Manager<br>• บันทึก Audit Log (`IP_RATE_LIMITED`, `BOT_HONEYPOT_DETECTED`, `BOT_TIMING_VIOLATION`) ครบทุกเหตุการณ์ | `GET /api/v1/auth/login-challenge`<br>[`api/src/auth/bot-defense.ts`](file:///d:/Python/ProRegis/api/src/auth/bot-defense.ts)<br>`POST /auth/login`<br>[`web/src/app/backoffice/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/page.tsx) |
| **Group G: Local Password Policy & 90-Day Rotation (v2.12.0)** | • **90-Day Forced Rotation:** ตาราง `users` เพิ่มฟิลด์ `password_changed_at` และ `must_change_password`<br>• **Password Complexity (6 ข้อ):** ความยาว 8–16 ตัวอักษร, พิมพ์ใหญ่ (A-Z) &ge; 1, พิมพ์เล็ก (a-z) &ge; 1, ตัวเลข (0-9) &ge; 1, อักขระพิเศษ &ge; 1, และห้ามมี Username อยู่ในรหัสผ่าน<br>• **Forced Interception Modal:** บล็อกหน้าจอไม่ให้กดข้ามหรือเข้าเมนูใดๆ จนกว่าจะเปลี่ยนรหัสผ่านใหม่สำเร็จ | [`api/src/users/user.entity.ts`](file:///d:/Python/ProRegis/api/src/users/user.entity.ts)<br>`POST /auth/local/change-password`<br>[`web/src/app/backoffice/ForcedPasswordChangeModal.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/ForcedPasswordChangeModal.tsx)<br>[`web/src/app/backoffice/layout.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/layout.tsx) |
| **Group H: Zero-Trust Idle Timeout & Coordinated SSO Logout (v2.15.0 – v2.17.0)** | • **Dynamic Idle Timeout (`ciam_idle_timeout_minutes` / `ciam_idle_warning_seconds`):** ตั้งค่าได้อิสระจากหน้า Settings หรือรับจาก CIAM Heartbeat (ค่าเริ่มต้น 30 นาที / แจ้งเตือนล่วงหน้า 60 วินาที)<br>• **Frontend Hook, Modal & Global 401 Interceptor:** ดัก Activity แบบ throttled + Cross-Tab Sync (`bo_last_activity_at`), แสดง Countdown Modal `"ขยายเวลาใช้งาน"`, และ Backoffice `window.fetch` Interceptor จับ `401 X-Session-Expired: idle_timeout`<br>• **Coordinated SSO Logout & `prompt=login` (v2.17.0):** เมื่อหมดเวลาสำหรับผู้ใช้ SSO จะล้าง Session ภายในและนำทางผ่าน `{ciam_base_url}/api/v1/oauth/logout?full_logout=1&reason=idle_timeout&post_logout_redirect_uri=...` และเมื่อกดเข้าด้วย SSO ใหม่จะส่ง `prompt=login&reason=idle_timeout` บังคับยืนยันตัวตนใหม่<br>• **Mandatory Audit IP (`transaction_logs.ip_address NOT NULL` + `idx_trans_logs_ip`):** บันทึก Client IP จริงหรือ `'127.0.0.1 (SYSTEM)'` ในทุก Event (`SSO-01..04`, `BG-01..02`, `CFG-01`, `TO-01`, `BP-01..02`) | [`api/src/auth/jwt-auth.guard.ts`](file:///d:/Python/ProRegis/api/src/auth/jwt-auth.guard.ts)<br>`POST /auth/session/ping`<br>`POST /auth/logout`<br>[`web/src/app/backoffice/useIdleTimeout.ts`](file:///d:/Python/ProRegis/web/src/app/backoffice/useIdleTimeout.ts)<br>[`web/src/app/backoffice/IdleTimeoutModal.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/IdleTimeoutModal.tsx)<br>[`api/src/audit/transaction-log.entity.ts`](file:///d:/Python/ProRegis/api/src/audit/transaction-log.entity.ts) |
| **Group I: In-App System Blueprint & Docs-as-Code (v2.16.0)** | • **5-File System Blueprint (`docs/blueprint/*.md`):** ครอบคลุม Architecture, Business Flows, Functions Catalog, Complete API Inventory (API9), และ ADRs/Gotchas พร้อม Mermaid Diagrams และ Zero-Secrets Rule<br>• **Admin-Only Blueprint API & Audit:** อ่าน/Export Markdown ผ่าน `SYSTEM_ADMIN` Guard พร้อมบันทึก Audit Log `BP-01`/`BP-02` + Client IP และ Mount `./docs/blueprint:/app/docs/blueprint:ro` ใน Docker<br>• **Settings Tab (`System Blueprint`):** สารบัญ 5 หมวด, ค้นหา, Mermaid Render, Export `.md`, พิมพ์ / Save PDF<br>• **AI Docs-as-Code (`AGENTS.md`):** บังคับอ่าน Blueprint ก่อนแก้โค้ดและอัปเดตเอกสารก่อน Commit ("No Doc, No Done") | `GET /api/v1/system/blueprint`<br>`GET /api/v1/system/blueprint/export`<br>[`api/src/ciam/system-blueprint.controller.ts`](file:///d:/Python/ProRegis/api/src/ciam/system-blueprint.controller.ts)<br>[`api/src/ciam/system-blueprint.service.ts`](file:///d:/Python/ProRegis/api/src/ciam/system-blueprint.service.ts)<br>[`web/src/app/backoffice/settings/SystemBlueprintTab.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/settings/SystemBlueprintTab.tsx)<br>[`AGENTS.md`](file:///d:/Python/ProRegis/AGENTS.md) |
| **Group J: OWASP API Security Top 10 (v2.18.0)** | • **BOPLA & Operational PIN:** กรอง `ciam_*`/`ai_*` ออกจาก `/backoffice/settings`, Mask Secrets, PIN Hash (`bcrypt` ใน `pin_hash`) เฉพาะ Role หน้างานเท่านั้น<br>• **BFLA & Rate/Payload Caps:** บังคับ `@Roles` ครบทุก Route, จำกัด Body `2MB`/`10MB` (`413`), Clamp Pagination, Rate Limit `/ai/chat`, `/crm/export`, `/generate`, `/otp/request`<br>• **SSRF & Hardening:** `assertSafeOutboundUrl()`, `redirect: 'manual'`, CORS Allowlist, Security Headers, `SafeHttpExceptionFilter` และ API Inventory | [`api/src/common/api-security.ts`](file:///d:/Python/ProRegis/api/src/common/api-security.ts)<br>[`api/src/common/http-exception.filter.ts`](file:///d:/Python/ProRegis/api/src/common/http-exception.filter.ts)<br>[`api/src/main.ts`](file:///d:/Python/ProRegis/api/src/main.ts)<br>[`docker-compose.yml`](file:///d:/Python/ProRegis/docker-compose.yml) |
| **Group K: Admin-Only Settings, Windows Event IDs, Log Ingestion & Explorer (v2.20.0)** | • **Strict Admin-Only Settings (17.1):** ล็อก `GET /api/settings/ai` เป็น `SYSTEM_ADMIN` (`SpokeCopilotWidget` ใช้ `GET /api/ai/status` คืนเฉพาะ `{ ready }`), Redirect Non-Admin ทันทีใน `/backoffice/settings` & `/backoffice/logs`, Hard-guard เมนู Admin และตัด `'settings'` สำหรับ Role อื่นใน `updateRolePermissions()`<br>• **Windows-Aligned Event IDs & Secret Redaction (17.2):** คอลัมน์ Additive-Only ใน `transaction_logs` (`event_id`, `severity`, `actor_username`, `target_username`, `shipped_to_ciam`, `shipped_at`), รหัส `4624`–`5603` (แยก `SSO-04`→`4625` vs `account_deactivated`→`4725`), Secret Redaction และ Audit Hooks ครบทุก Controller<br>• **Centralized Log Ingestion (17.3):** Non-blocking Fire-and-Forget Push (`POST /api/v1/logs/ingest`, `timeout: 2.5s`, Circuit Breaker `60s`, Rate Cap `110/min`, Kill Switch `ciam_log_shipping_enabled`) + Heartbeat `logs[]` (เฉพาะแถวใหม่ตั้งแต่ `serviceStartedAt`)<br>• **Expandable Audit Log Explorer & Export (17.4–17.5):** กรอง `Search`/`Event ID`/`Category`/`Severity`/`Status`, Expandable Row Drawer, Badge `CIAM Sync` และ Export `CSV`/`JSON (ECS 8.11)`/`CEF` | `GET /api/ai/status`<br>`GET /api/backoffice/transaction-logs`<br>`GET /api/backoffice/transaction-logs/export`<br>[`api/src/audit/event-taxonomy.ts`](file:///d:/Python/ProRegis/api/src/audit/event-taxonomy.ts)<br>[`api/src/audit/audit.service.ts`](file:///d:/Python/ProRegis/api/src/audit/audit.service.ts)<br>[`web/src/app/backoffice/logs/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/logs/page.tsx) |

### 3.2 การทำงานของ 1-Click Seamless SSO & Idle Timeout Redirect
1. **เข้าสู่ระบบจาก CIAM Portal (`https://ciam.windowasia.com/portal`):**
   - เมื่อผู้ใช้คลิกการ์ด ProRegis (ชี้มาที่ `/backoffice`, `/backoffice/dashboard`, `/auth/start`, `/backoffice/auth/start` หรือ `/api/auth/sso/login`) หน้า [`web/src/app/backoffice/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/page.tsx) จะเรียก `handleCiamSso()` อัตโนมัติเมื่อ `sso_enabled == true && !break_glass_active`
   - หาก CIAM ส่ง `?code=...` เข้ามาที่ `/backoffice` ระบบจะส่งต่อไปยัง `/auth/callback` เพื่อแลก Token ทันที
2. **เมื่อเซสชันหมดเวลาเนื่องจาก Idle Timeout (`?reason=idle_timeout` — v2.17.0):**
   - Frontend (Countdown / Global `401 X-Session-Expired: idle_timeout` Interceptor) จะยิง `POST /auth/logout` (`TO-01`) และล้าง Session ของ ProRegis แล้ว:
     - หากเป็น **SSO User:** นำทางผ่าน `{ciam_base_url}/api/v1/oauth/logout?full_logout=1&reason=idle_timeout&post_logout_redirect_uri=<encoded_spoke_login_url>` เพื่อเพิกถอน Session กลางที่ Central IAM ก่อนกลับมาที่ `/backoffice?reason=idle_timeout&redirect_uri=...`
     - หากเป็น **Local User:** นำทางมายัง `/backoffice?reason=idle_timeout&redirect_uri=...` โดยตรง
   - หน้า Login จะ **หยุด Auto-SSO ชั่วคราว** บันทึก `bo_idle_reauth = "1"` และแสดงแบนเนอร์แจ้งเตือนสีเหลือง หากผู้ใช้กดเข้าด้วย SSO อีกครั้ง ระบบจะแนบ `prompt=login&reason=idle_timeout` เพื่อบังคับกรอกรหัสผ่านใหม่ที่ CIAM เสมอ และหลัง `/auth/callback` สำเร็จจะพากลับไปยัง `redirect_uri` เดิม (หากขึ้นต้นด้วย `/backoffice/`)
3. **การออกจากระบบแบบ Entry-Origin-Aware (v2.19.0):**
   - **Local / Break-Glass (`bo_auth_provider !== "sso"`):** กลับไปยัง `/backoffice?local=1` (Manual) หรือ `/backoffice?reason=idle_timeout` (Idle) โดยไม่ผ่าน CIAM
   - **SSO เข้าตรง (`bo_launch_origin === "direct"`):** Manual Logout ผ่าน `{ciam_base_url}/api/v1/oauth/logout?full_logout=1&post_logout_redirect_uri=.../backoffice?local=1` เพื่อล้าง CIAM Session แล้วหยุดที่หน้า Login ของ ProRegis
   - **SSO จาก CIAM Portal (`?launch=portal`):** Manual Logout ผ่าน `{ciam_base_url}/api/v1/oauth/logout?return_to_portal=1&post_logout_redirect_uri=.../backoffice?local=1` เพื่อกลับ `/portal` เฉพาะเมื่อยังมี CIAM Session อยู่จริงเท่านั้น
4. **การล็อกอินด้วย Local DB / AD โดยตรง:**
   - เข้าผ่าน `/backoffice?local=1` หรือเมื่อ Logout จากบัญชี Local ระบบจะตั้งค่า `bo_manual_login = "1"` เพื่อเปิดฟอร์ม Login ปกติค้างไว้

### 3.3 การจัดการ One-Way AD และ Local Account (Matrix 4 กรณี)

| กรณี | แหล่งสร้างบัญชี | ค่า `isAdAuth` / `use_ad_auth` | รหัสผ่านที่ใช้ Login | พฤติกรรมการยืนยันตัวตน |
|---|---|:---:|---|---|
| **กรณีที่ 1** | มอบสิทธิ์จาก CIAM (พนักงาน AD) | `true` | รหัสผ่าน Windows/AD (`wa.net`) | เข้าผ่านปุ่ม SSO หรือ Portal Launch 100% |
| **กรณีที่ 2** | สร้าง Local Account จาก CIAM | `false` | รหัสผ่านเริ่มต้นที่ CIAM ส่งมา | เข้าผ่าน SSO ได้ และเข้าตรงผ่านฟอร์ม Local หน้าเว็บ ProRegis ได้ทันที (Hash ลง DB แล้ว) |
| **กรณีที่ 3** | สร้างบน ProRegis ติ๊ก AD | `true` | รหัสผ่าน Windows/AD (`wa.net`) | ซิงก์ขึ้น CIAM และจับคู่ตัวตน AD ให้อัตโนมัติ |
| **กรณีที่ 4** | สร้างบน ProRegis เป็น Local | `false` | รหัสผ่านที่ตั้งใน ProRegis | Login ตรงบน ProRegis หรือกดอนุมัติเป็น Portal Account บน CIAM |

### 3.4 คีย์การตั้งค่า Central IAM & AI ในตาราง `system_settings`
- **หมวด `central_iam`:** `ciam_base_url`, `ciam_client_id`, `ciam_client_secret`, `ciam_m2m_key`, `ciam_sso_enabled`, `ciam_break_glass_active`, `ciam_ad_gateway_url`, `ciam_auto_provision_group` (`IMAGE_EDITOR`), `ciam_session_ttl_minutes` (`480`), `ciam_idle_timeout_minutes` (`30`), `ciam_idle_warning_seconds` (`60`), `ciam_log_shipping_enabled` (`true`)
- **หมวด `ai_copilot`:** `ai_copilot_enabled`, `ai_provider`, `ai_model`, `ai_api_key`, `ai_base_url`, `ai_system_prompt`, `ai_allow_mcp_tools`

---

## 4. ข้อควรระวังทางสถาปัตยกรรมสำหรับรอบพัฒนาถัดไป (Critical Architecture & Pitfalls)

> **⚠️ อ่านส่วนนี้ก่อนแก้ไข Guard, Database Entity, CORS หรือ Login Flow:**

1. **ห้ามฉีด Dependencies เข้า Constructor ของ `JwtAuthGuard`:**
   - `JwtAuthGuard` ถูกนำไปใช้ผ่าน `@UseGuards(JwtAuthGuard)` ในหลาย Module (`AuthModule`, `BackofficeModule`, `CiamModule`, `CrmModule`, `UsersModule`) ที่ไม่ได้ import `AuditModule` หรือ `CiamModule` ทั้งหมด
   - หากเพิ่ม constructor dependency ใน `JwtAuthGuard` จะเกิด NestJS DI startup crash (`Nest can't resolve dependencies`) ทันที
   - **Pattern ที่ถูกต้อง:** ใช้ Module-level state/callbacks (`setIdleTimeoutMinutes`, `setIdleTimeoutAuditHandler`, `revokedUserTimestamps`) และเชื่อมจาก `CiamService.onModuleInit()` เท่านั้น
2. **TypeORM `synchronize: true` Safety บนฐานข้อมูล VPS Production:**
   - ห้ามเปลี่ยนชนิด Primary Key หรือคอลัมน์เดิมของตารางที่มีข้อมูลบน VPS (เช่น `system_settings.key` ต้องเป็น `varchar`, `system_settings.value` ต้องเป็น `varchar`)
   - ทุกคอลัมน์ใหม่ที่เป็น `NOT NULL` บนตารางเดิมที่มีข้อมูลอยู่แล้ว (เช่น `transaction_logs.ip_address`) **ต้องมี `default` เสมอ** มิฉะนั้น TypeORM `ALTER TABLE ... ADD COLUMN NOT NULL` จะล้มเหลวและทำให้ API container ไม่สตาร์ท
3. **CORS `exposedHeaders` ใน `api/src/main.ts`:**
   - ต้องคง `exposedHeaders: ['X-Session-Expired', 'Retry-After', 'X-CIAM-Framework-Version', 'X-Challenge-Expired']` ไว้ใน `app.enableCors(...)` เพื่อให้ Frontend สามารถอ่าน `res.headers.get('X-Session-Expired')`, `X-Challenge-Expired` และ `Retry-After` ข้าม Origin ได้
4. **ป้องกัน Auto-SSO Redirect Loop เมื่อเกิด Idle Timeout:**
   - ใน `web/src/app/backoffice/page.tsx` เมื่อมี Query `?reason=idle_timeout` ห้ามปล่อยให้ `handleCiamSso()` ทำงานอัตโนมัติ มิฉะนั้นถ้าเซสชัน CIAM บนเบราว์เซอร์ยังอยู่ ผู้ใช้จะถูกเด้งกลับเข้าระบบทันทีโดยไม่เห็นข้อความแจ้งเตือน Idle Timeout และเมื่อกด SSO หลัง Idle Timeout ต้องส่ง `prompt=login&reason=idle_timeout` เสมอ
5. **SSO Callback ใช้เฉพาะ Rate Limit Layer 1 (`evaluateRateLimitOnly`):**
   - ห้ามนำ Honeypot หรือ Timing Guard (`evaluateBotDefense`) ไปติดที่ `POST /auth/sso/callback` เพราะการ Redirect กลับจาก OIDC ไม่มีฟิลด์ฟอร์ม `corporate_fax` / `login_challenge`
6. **Strict Admin-Only `/settings/ai` Split (v2.20.0 Section 17.1):**
   - `GET /api/settings/ai` ล็อก `@Roles('SYSTEM_ADMIN')` เท่านั้น (ตอบ `403` สำหรับ Non-Admin)
   - [`SpokeCopilotWidget.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/SpokeCopilotWidget.tsx) เรียกเฉพาะ `GET /api/ai/status` ที่คืน `{ ready: boolean }` เท่านั้น เพื่อไม่เปิดเผย `provider`, `model` หรือ config ใดๆ ให้ผู้ใช้ทั่วไป
   - `UsersService.updateRolePermissions()` ตัด `'settings'` ออกอัตโนมัติสำหรับทุก Role ที่ไม่ใช่ `SYSTEM_ADMIN`
7. **`docs/blueprint` Docker Read-Only Mount & Zero-Secrets Rule:**
   - ทั้ง [`docker-compose.yml`](file:///d:/Python/ProRegis/docker-compose.yml) และ [`docker-compose.local.yml`](file:///d:/Python/ProRegis/docker-compose.local.yml) mount `./docs/blueprint:/app/docs/blueprint:ro` เข้า Container `api` ห้ามลบออก และห้ามใส่รหัสผ่าน/Token จริงลงใน `docs/blueprint/*.md`
   - ใน [`SystemBlueprintTab.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/settings/SystemBlueprintTab.tsx) ต้อง Dynamic Import `mermaid` ภายใน Client `useEffect` เท่านั้น เพื่อไม่ให้ SSR พังและไม่เพิ่มขนาด Bundle ของฝั่ง Customer
8. **Backoffice Global `window.fetch` Interceptor Safety:**
   - ตัวดัก `401 X-Session-Expired: idle_timeout` ใน [`layout.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/layout.tsx) ต้องคืนค่า `window.fetch` เดิมตอน unmount, ยกเว้น `/auth/logout` กับ `/auth/login`, และป้องกันการ Redirect ซ้ำด้วย `idleRedirectTriggeredRef`
9. **v2.20.0 Additive Schema & Non-Blocking Log Shipper (`transaction_logs`):**
   - คอลัมน์ใหม่บน `transaction_logs` (`event_id`, `severity`, `actor_username`, `target_username`, `shipped_to_ciam`, `shipped_at`) ต้องเป็น Nullable หรือมี `default` เสมอเพื่อความปลอดภัยกับ `synchronize: true`
   - ใช้ Module-level Callback `setTransactionLogShipper(...)` ใน `AuditService` ผูกจาก `CiamService.onModuleInit()` แทนการ import `CiamModule` เข้า `AuditModule` (ป้องกัน Circular DI)
   - การส่ง Log ไป `POST /api/v1/logs/ingest` เป็น Fire-and-Forget (`timeout: 2.5s`, Circuit Breaker `60s`, Rate Cap `110/min`, Kill Switch `ciam_log_shipping_enabled`) และ Heartbeat 120s ส่งเฉพาะแถวที่ `shipped_to_ciam = false` ตั้งแต่ `serviceStartedAt` เพื่อไม่กวาดประวัติเก่าชน Rate Limit CIAM
10. **Constructor Signature Stability สำหรับ Unit Tests:**
    - ห้ามเพิ่ม required constructor parameter เข้า `CiamService` หรือ `BackofficeService` โดยไม่ปรับ direct instantiation mocks ใน [`api/src/auth/ciam-v213.spec.ts`](file:///d:/Python/ProRegis/api/src/auth/ciam-v213.spec.ts) (ให้ฉีด `AuditService` เข้า Controller แทน)

---

## 5. รายการไฟล์สำคัญในระบบ (Key Files Reference)

### Backend (`api/`)
- [`api/src/main.ts`](file:///d:/Python/ProRegis/api/src/main.ts) — Bootstrap NestJS & CORS (`exposedHeaders: X-Session-Expired, Retry-After, X-CIAM-Framework-Version, X-Challenge-Expired`)
- [`api/src/auth/bot-defense.ts`](file:///d:/Python/ProRegis/api/src/auth/bot-defense.ts) — ระบบป้องกันบอท 3 ชั้น (`createLoginChallenge`, `verifyLoginChallenge`, `evaluateBotDefense`, `evaluateRateLimitOnly`, `resolveClientIp`, `Retry-After` Header)
- [`api/src/auth/ciam-v213.spec.ts`](file:///d:/Python/ProRegis/api/src/auth/ciam-v213.spec.ts) — Automated Unit Test Suite สำหรับ CIAM v2.20.0 (35 tests: HMAC Challenge, `prompt=login`, System Blueprint Zero-Secrets, AI RBAC, Idle Timeout, Mandatory IP Normalization, AI DLP, Password Policy, OWASP API Top 10, Entry-Origin Logout, Event ID Taxonomy, Secret Redaction, ECS/CEF Export, Log Shipper Circuit Breaker, `settings` Menu Guard)
- [`api/src/auth/auth.controller.ts`](file:///d:/Python/ProRegis/api/src/auth/auth.controller.ts) — Login Controller รองรับ `GET /login-challenge`, Bot Defense, 90-Day Policy, `POST /auth/local/change-password`, `POST /auth/session/ping`, `POST /auth/logout`
- [`api/src/auth/jwt-auth.guard.ts`](file:///d:/Python/ProRegis/api/src/auth/jwt-auth.guard.ts) — Zero-DI Guard ดูแล Session Revocation + Sliding Idle Timeout (`X-Session-Expired: idle_timeout` + `TO-01` Audit)
- [`api/src/users/user.entity.ts`](file:///d:/Python/ProRegis/api/src/users/user.entity.ts) — ตาราง `users` (`password_changed_at`, `must_change_password`)
- [`api/src/users/users.service.ts`](file:///d:/Python/ProRegis/api/src/users/users.service.ts) — `validatePasswordComplexity()` (6 กฎ) และ `isPasswordExpired()` (90 วัน)
- [`api/src/ciam/ciam.module.ts`](file:///d:/Python/ProRegis/api/src/ciam/ciam.module.ts) — NestJS Module สำหรับ Central IAM, AI Copilot, AI Tools และ System Blueprint
- [`api/src/ciam/ciam.controller.ts`](file:///d:/Python/ProRegis/api/src/ciam/ciam.controller.ts) — Controllers รองรับ Group A–E & K (`GET /settings/ai` Admin-only, `GET /ai/status`, `GET /backoffice/transaction-logs(/export)`), `/api/directory/accounts`, `prompt=login`, IP Header Extraction และ `X-CIAM-Framework-Version: 2.20.0`
- [`api/src/ciam/ciam.service.ts`](file:///d:/Python/ProRegis/api/src/ciam/ciam.service.ts) — Core Service ดูแล OIDC PKCE, JWKS RS256, JIT Provisioning, Reverse Heartbeat 120s (`logs[]`), Non-Blocking Log Shipper (`ciam_log_shipping_enabled`), True 2-Way Sync, AI Copilot (`getAiCopilotReadyStatus`) และ Idle Timeout Sync
- [`api/src/ciam/ai-tools.service.ts`](file:///d:/Python/ProRegis/api/src/ciam/ai-tools.service.ts) — Read-Only ProRegis Analytics Tools (RBAC-Scoped), Central IAM MCP SSE Client และ Read-Only/Mutation Guard
- [`api/src/ciam/privacy-dlp.ts`](file:///d:/Python/ProRegis/api/src/ciam/privacy-dlp.ts) — `ZERO_TRAINING_PRIVACY_HEADERS` และ `sanitizeContextForPrivacy()` DLP Scrubber
- [`api/src/ciam/system-blueprint.service.ts`](file:///d:/Python/ProRegis/api/src/ciam/system-blueprint.service.ts) & [`api/src/ciam/system-blueprint.controller.ts`](file:///d:/Python/ProRegis/api/src/ciam/system-blueprint.controller.ts) — Admin-Only API `GET /api/v1/system/blueprint` และ `/export` พร้อม Audit `BP-01`/`BP-02`
- [`api/src/audit/event-taxonomy.ts`](file:///d:/Python/ProRegis/api/src/audit/event-taxonomy.ts) — Windows-Aligned Event ID Mapper (`4624`–`5603`), `redactSecretsInValue()`, `buildCiamIngestEvent()`, และ `formatTransactionLogsExport()` (`csv`/`json` ECS 8.11/`cef`)
- [`api/src/audit/transaction-log.entity.ts`](file:///d:/Python/ProRegis/api/src/audit/transaction-log.entity.ts) — Entity `transaction_logs` (`ip_address NOT NULL`, `event_id`, `severity`, `actor_username`, `target_username`, `shipped_to_ciam`, `shipped_at` พร้อม Indexes)
- [`api/src/audit/audit.service.ts`](file:///d:/Python/ProRegis/api/src/audit/audit.service.ts) — `normalizeAuditIp()`, `recordTransactionLog()`, `setTransactionLogShipper()`, `queryTransactionLogs()`, `getUnshippedTransactionLogs()`, `markTransactionLogsShipped()`
- [`api/src/backoffice/system-setting.entity.ts`](file:///d:/Python/ProRegis/api/src/backoffice/system-setting.entity.ts) — Entity `system_settings` สำหรับคอนฟิกแบบ Zero `.env`
- [`ciam_agent.py`](file:///d:/Python/ProRegis/ciam_agent.py) — Outbound Python Agent สอดคล้องกับ Framework v2.20.0

### Frontend (`web/`)
- [`web/src/app/backoffice/useIdleTimeout.ts`](file:///d:/Python/ProRegis/web/src/app/backoffice/useIdleTimeout.ts) — React Hook ตรวจจับความไม่เคลื่อนไหว (throttled + cross-tab sync + Coordinated SSO Logout fallback)
- [`web/src/app/backoffice/IdleTimeoutModal.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/IdleTimeoutModal.tsx) — Countdown Modal แจ้งเตือนก่อนตัดเซสชันพร้อมปุ่ม `"ขยายเวลาใช้งาน"`
- [`web/src/app/backoffice/ForcedPasswordChangeModal.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/ForcedPasswordChangeModal.tsx) — Fullscreen Modal บังคับเปลี่ยนรหัสผ่านเมื่อครบ 90 วัน พร้อม Real-time Checklist 6 ข้อ
- [`web/src/app/backoffice/layout.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/layout.tsx) — Layout หลังบ้าน ตรวจสอบสถานะ `mustChangePassword`, Global `401 X-Session-Expired` Interceptor, Coordinated SSO Logout, `IdleTimeoutModal`, Dynamic TTL และ `SpokeCopilotWidget`
- [`web/src/app/backoffice/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/page.tsx) — หน้า Login หลังบ้าน รองรับ Auto-SSO Launch, `?reason=idle_timeout` (`prompt=login`), HMAC `login-challenge`, Honeypot Decoy และ Password Manager
- [`web/src/app/auth/start/page.tsx`](file:///d:/Python/ProRegis/web/src/app/auth/start/page.tsx) & [`web/src/app/backoffice/auth/start/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/auth/start/page.tsx) — Endpoint เริ่มต้น RFC 9700 Seamless SSO Bounce (รองรับ `prompt=login` & `reason=idle_timeout`)
- [`web/src/app/auth/callback/page.tsx`](file:///d:/Python/ProRegis/web/src/app/auth/callback/page.tsx) & [`web/src/app/backoffice/auth/callback/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/auth/callback/page.tsx) — OAuth2 Callback แลก Token RS256 และพากลับ `redirect_uri` เดิม
- [`web/src/app/backoffice/settings/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/settings/page.tsx) & [`web/src/app/backoffice/settings/SystemBlueprintTab.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/settings/SystemBlueprintTab.tsx) — หน้าตั้งค่าระบบ 9 แท็บ (รวม System Blueprint Viewer/Mermaid/Export/PDF และ Idle Timeout)
- [`web/src/lib/auth-logout.ts`](file:///d:/Python/ProRegis/web/src/lib/auth-logout.ts) — `resolveLogoutNavigation()` แยกปลายทาง Logout ตาม Entry-Origin v2.19.0 (`local` vs `sso/direct` vs `sso/portal`)
- [`web/src/app/backoffice/logs/page.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/logs/page.tsx) — Expandable Audit Log Explorer (Redirect Non-Admin, Filter `Search`/`Event ID`/`Category`/`Severity`/`Status`, `CIAM Sync` badge, Export `CSV`/`JSON ECS`/`CEF`)
- [`web/src/app/backoffice/SpokeCopilotWidget.tsx`](file:///d:/Python/ProRegis/web/src/app/backoffice/SpokeCopilotWidget.tsx) — Floating Chat Widget สำหรับ AI Copilot (อ่านสถานะผ่าน `GET /ai/status` และแสดง Badge ของ Read-Only Tools ที่ใช้)

### Governance & System Blueprint Docs
- [`AGENTS.md`](file:///d:/Python/ProRegis/AGENTS.md) & [`.agents/AGENTS.md`](file:///d:/Python/ProRegis/.agents/AGENTS.md) — กฎบังคับ Session Startup & Post-Modification *"No Doc, No Done"*
- [`docs/blueprint/01-architecture.md`](file:///d:/Python/ProRegis/docs/blueprint/01-architecture.md) — Tech Stack, Network Topology & Customer/Backoffice Isolation
- [`docs/blueprint/02-business-flows.md`](file:///d:/Python/ProRegis/docs/blueprint/02-business-flows.md) — Mermaid Sequence/Flow Diagrams ของทุก Flow หลัก
- [`docs/blueprint/03-functions-catalog.md`](file:///d:/Python/ProRegis/docs/blueprint/03-functions-catalog.md) — สารบัญ API Controllers, Services, Guards และ Frontend Routes
- [`docs/blueprint/04-data-and-api.md`](file:///d:/Python/ProRegis/docs/blueprint/04-data-and-api.md) — ER Diagram (9 ตาราง), API Matrix และ RBAC Matrix
- [`docs/blueprint/05-decisions-and-gotchas.md`](file:///d:/Python/ProRegis/docs/blueprint/05-decisions-and-gotchas.md) — Architecture Decisions, Critical Guardrails & Pre-Commit Checklist

---

## 6. คู่มือการทดสอบและการ Deploy (Operations Runbook)

### 6.1 การทดสอบบนเครื่อง Local ก่อน Push
ทุกครั้งที่มีการแก้ไขโค้ด ให้รันคำสั่งเหล่านี้บนเครื่องพัฒนา:
*(หมายเหตุสำหรับ Windows PowerShell 5.1: ใช้ `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };` แทน `&&`)*
```powershell
# 1. รัน Unit Tests (Backend)
npm --prefix api run test

# 2. รัน Compile Build (Backend)
npm --prefix api run build

# 3. รัน Production Build (Frontend)
npm --prefix web run build
```

### 6.2 การ Push โค้ดขึ้น GitHub
เมื่อ Build และ Test ผ่าน 100% แล้ว:
```powershell
git add .
git commit -m "คำอธิบายการแก้ไข"
git push origin main
```

### 6.3 การ Deploy บนเซิร์ฟเวอร์ VPS Production (`proregis.windowasia.com`)
ให้ USER เป็นผู้รันบนเครื่อง VPS:
```bash
cd /var/www/Proregis
git pull origin main
docker compose up -d --build
```
*(หากติด Conflict ที่ไฟล์ `api/.env` บน VPS ให้สั่ง `git checkout -- api/.env` ก่อน `git pull origin main`)*

---

## 7. แผนงานพัฒนาต่อยอดในอนาคต (Future Enhancements Roadmap)

1. **ต่อยอด In-App AI Copilot (Native LLM Function-Calling Loop):**
   - ขยาย `chatWithCopilot()` ให้รองรับ Native Function Calling แบบ Multi-Turn (ส่ง Tool Schema ของ ProRegis และ Central IAM MCP ให้ LLM เลือกเรียกแบบ Dynamic พร้อม Query กรองช่วงวันที่/จังหวัดแบบเจาะลึก) โดยยังคง RBAC & Strict Read-Only Guard
2. **ปรับปรุงประสิทธิภาพ CRM & Analytics หลังบ้าน (`/backoffice/crm`, `/backoffice/dashboard`):**
   - พัฒนา Export รายงานประวัติรับประกันในรูปแบบ Excel / PDF รายเดือน
   - เพิ่มระบบแจ้งเตือนลูกค้าล่วงหน้าก่อนการรับประกันสินค้าหมดอายุผ่าน SMS / LINE OA
3. **การเชื่อมโยง SAP B1 Service Layer:**
   - ขยาย Endpoint Fallback Cache สำหรับข้อมูลคำสั่งผลิตและ Barcode ในกรณีที่ SAP B1 Service Layer ภายในโรงงานปิดปรับปรุง
