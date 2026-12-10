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

4. **CORS `exposedHeaders` (`api/src/main.ts`):**
   - ต้องคง `X-Session-Expired`, `Retry-After`, `X-CIAM-Framework-Version`, และ `X-Challenge-Expired` ใน `exposedHeaders` เสมอ เพื่อให้ Frontend อ่านค่า Header ข้าม Origin ได้

5. **Preventing Auto-SSO Redirect Loop on Idle Timeout (`v2.17.0`):**
   - เมื่อ URL มี `?reason=idle_timeout` หน้า `/backoffice` ต้องหยุด Auto-SSO ทันที และเมื่อผู้ใช้กดปุ่ม SSO ด้วยตนเองต้องแนบ `&prompt=login&reason=idle_timeout` เพื่อบังคับ Re-Authentication ที่ Central IAM

6. **SSO Callback Bot Defense Scope:**
   - `POST /auth/sso/callback` ใช้เฉพาะ Layer 1 Rate Limit (`evaluateRateLimitOnly`) เท่านั้น ห้ามใช้ Honeypot หรือ Timing Challenge เพราะ OIDC redirect ไม่มีฟอร์ม Login

7. **Production VPS Deployment Rule:**
   - บน VPS ต้องใช้ `docker compose up -d --build` (ใช้ `docker-compose.yml` ที่เชื่อม `root_default` Traefik network) **ห้ามรัน `docker-compose.local.yml` บน VPS**

---

## 2. Pre-Commit & Verification Checklist

- [ ] รัน Backend Unit Tests: `npm --prefix api run test` ผ่าน 100%
- [ ] รัน Backend Build: `npm --prefix api run build` สำเร็จ (Exit Code 0)
- [ ] รัน Frontend Build: `npm --prefix web run build` สำเร็จ (Exit Code 0)
- [ ] ตรวจสอบ `docs/blueprint/*.md` ว่าตรงกับโค้ดล่าสุด (กฎ *"No Doc, No Done"*) และ **ไม่มี Secrets/Passwords จริง**
- [ ] ตรวจสอบ `git status` ว่าไม่มีการแก้ไข `api/.env` โดยไม่ตั้งใจ
- [ ] Push โค้ดขึ้น `origin/main` และแจ้งคำสั่ง Deploy บน VPS ให้ผู้ดูแลระบบ
