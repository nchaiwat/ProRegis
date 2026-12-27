# 05 — Architecture Decisions, Guardrails & Checklist (ProRegis)

---

## 1. Critical Architecture Decisions & Guardrails

1. **Zero-DI `JwtAuthGuard` (`api/src/auth/jwt-auth.guard.ts`):**
   - ห้ามฉีด Service/Repository เข้า Constructor ของ `JwtAuthGuard` เพราะ `@UseGuards(JwtAuthGuard)` ถูกใช้ข้ามหลาย NestJS Module (`AuthModule`, `BackofficeModule`, `CiamModule`, `CrmModule`, `UsersModule`) ที่ไม่ได้ import `AuditModule` หรือ `CiamModule`
   - ใช้ Module-level callbacks (`setIdleTimeoutMinutes`, `setIdleTimeoutAuditHandler`, `revokeUserActiveSessions`) เชื่อมจาก `CiamService.onModuleInit()` เท่านั้น

2. **TypeORM `synchronize: true` Schema Safety:**
   - ห้ามเปลี่ยนชนิด Primary Key หรือคอลัมน์เดิมของตารางที่มีข้อมูลบน VPS Production (เช่น `system_settings.key` ต้องเป็น `varchar`)
   - คอลัมน์ `NOT NULL` ใหม่บนตารางเดิมที่มีข้อมูลอยู่แล้วต้องระบุ `default` เสมอ (เช่น `transaction_logs.ip_address` มี `default: '127.0.0.1 (SYSTEM)'`)

3. **Zero `.env` Dependency สำหรับการเชื่อมต่อ CIAM / AI / Idle Timeout:**
   - ค่าคอนฟิกหมวด `central_iam` และ `ai_copilot` ทั้งหมดเก็บใน `system_settings` เพื่อเปลี่ยนค่าผ่านหน้า Backoffice Settings ได้แบบ Real-time โดยไม่ต้อง Rebuild Container และไม่ชนกับ `api/.env` บน VPS

4. **CORS Allowlist & `exposedHeaders` (`api/src/main.ts`):**
   - ต้องใช้ `buildCorsOriginChecker()` ระบุ Origin ที่อนุญาต (`https://proregis.windowasia.com`, `https://ciam.windowasia.com`, `CORS_ALLOWED_ORIGINS`) คู่กับ `credentials: true` (ห้ามใช้ `origin: '*'`)
   - ต้องคง `X-Session-Expired`, `Retry-After`, `X-CIAM-Framework-Version`, และ `X-Challenge-Expired` ใน `exposedHeaders` เสมอ เพื่อให้ Frontend อ่านค่า Header ข้าม Origin ได้

5. **Entry-Origin-Aware Logout & Anti-Loop (`v2.19.0`):**
   - เมื่อ URL มี `?reason=idle_timeout` หน้า `/backoffice` ต้องหยุด Auto-SSO ทันที และเมื่อผู้ใช้กดปุ่ม SSO ด้วยตนเองต้องแนบ `&prompt=login&reason=idle_timeout`
   - กรณี Manual Logout จาก Local Login (`bo_auth_provider !== 'sso'`) ต้องจบที่ `/backoffice?local=1` เท่านั้น ห้ามส่งไป CIAM `/portal` หรือ `/api/v1/oauth/logout`
   - กรณี Manual Logout จาก Direct SSO (`bo_launch_origin === 'direct'`) ต้องส่ง `full_logout=1&post_logout_redirect_uri=<origin>/backoffice?local=1` (ต้องใส่ `?local=1` เสมอเพื่อไม่ให้ `/backoffice` ทำ Auto-SSO วนกลับเข้า CIAM) และกรณีเปิดจาก CIAM Portal (`?launch=portal`) ให้ส่ง `return_to_portal=1`

6. **SSO Callback Bot Defense Scope:**
   - `POST /auth/sso/callback` ใช้เฉพาะ Layer 1 Rate Limit (`evaluateRateLimitOnly`) เท่านั้น ห้ามใช้ Honeypot หรือ Timing Challenge เพราะ OIDC redirect ไม่มีฟอร์ม Login

7. **Operational PIN Risk Acceptance & Role Boundary (OWASP API2 — v2.18.0):**
   - Quick PIN 6 หลักอนุญาตให้ตั้งและใช้ล็อกอินได้เฉพาะ Role หน้างาน (`QR_GENERATOR`, `IMAGE_EDITOR`) เท่านั้น ห้ามใช้กับ `SYSTEM_ADMIN` และ `CRM_MANAGER`
   - เก็บ PIN เป็น `bcrypt` Hash ในคอลัมน์ `users.pin_hash` (คงคอลัมน์เดิม `pin_code` ไว้เพื่อ TypeORM `synchronize: true` safety และทำ Lazy Migration อัตโนมัติเมื่อผู้ใช้เก่าล็อกอิน) พร้อม Lockout 5 ครั้ง/15 นาที และไม่ส่งคืนค่า PIN ผ่าน `GET /users`

8. **Payload Size Split & BOPLA Settings Isolation (OWASP API3 / API4 — v2.18.0):**
   - `api/src/main.ts` ใช้ `bodyParser: false` เพื่อจำกัด JSON body ที่ `2 MB` สำหรับ API ทั่วไป และ `10 MB` เฉพาะ `/backoffice/upload-image` (Traefik `maxRequestBodyBytes=10485760`)
   - `GET /backoffice/settings` กรองคีย์ `ciam_*` / `ai_*` ออกและ Mask ความลับ (`TELEGRAM_BOT_TOKEN`, `SAP_PASSWORD`, `SMS_API_SECRET`, `SMTP_PASS`) พร้อมตรวจ Key Allowlist บน `POST /backoffice/settings`

9. **Production VPS Deployment Rule:**
   - บน VPS ต้องใช้ `docker compose up -d --build` (ใช้ `docker-compose.yml` ที่เชื่อม `root_default` Traefik network) **ห้ามรัน `docker-compose.local.yml` บน VPS**

10. **v2.20.0 Additive Schema & Non-Blocking Log Shipping (`transaction_logs`):**
    - คอลัมน์ใหม่บน `transaction_logs` (`event_id`, `severity`, `actor_username`, `target_username`, `shipped_to_ciam`, `shipped_at`) เป็น **Nullable หรือมี `default` เสมอ** เพื่อให้ปลอดภัยกับ `synchronize: true`
    - เชื่อม `AuditService` → `CiamService` ผ่าน Module-level Callback `setTransactionLogShipper(...)` เพื่อหลีกเลี่ยง Circular DI
    - การส่ง Log ขึ้น `POST /api/v1/logs/ingest` เป็น **Fire-and-Forget** (`timeout: 2.5s`, Circuit Breaker 60s, Rate Cap 110/min, Kill Switch `ciam_log_shipping_enabled`) และรอบ Heartbeat 120s ส่งเฉพาะ Log ที่ `shipped_to_ciam = false` **ตั้งแต่ `serviceStartedAt`** เพื่อไม่กวาดประวัติเก่าจนชน Rate Limit `120 req/min` ของ CIAM

11. **Strict Admin-Only `/settings/ai` Split (v2.20.0 Section 17.1):**
    - `GET /api/settings/ai` ล็อก `@Roles('SYSTEM_ADMIN')` เท่านั้น (ตอบ `403` สำหรับ Non-Admin)
    - `SpokeCopilotWidget` อ่านเฉพาะ `GET /api/ai/status` ที่คืน `{ ready: boolean }` เท่านั้น เพื่อไม่เปิดเผย Provider, Model หรือ Secret Config ให้ผู้ใช้ทั่วไป

---

## 2. Pre-Commit & Verification Checklist

- [ ] รัน Backend Unit Tests: `npm --prefix api run test` ผ่าน 100%
- [ ] รัน Backend Build: `npm --prefix api run build` สำเร็จ (Exit Code 0)
- [ ] รัน Frontend Build: `npm --prefix web run build` สำเร็จ (Exit Code 0)
- [ ] ตรวจสอบ `docs/blueprint/*.md` ว่าตรงกับโค้ดล่าสุด (กฎ *"No Doc, No Done"*) และ **ไม่มี Secrets/Passwords จริง**
- [ ] ตรวจสอบ `git status` ว่าไม่มีการแก้ไข `api/.env` โดยไม่ตั้งใจ
- [ ] Push โค้ดขึ้น `origin/main` และแจ้งคำสั่ง Deploy บน VPS ให้ผู้ดูแลระบบ
