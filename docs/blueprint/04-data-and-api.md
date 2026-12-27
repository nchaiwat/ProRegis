# 04 — Data Schema, API Matrix & RBAC (ProRegis)

---

## 1. Entity Relationship Diagram (PostgreSQL / TypeORM)

```mermaid
erDiagram
    USERS {
        uuid id PK
        int system_seq_id UK
        varchar username UK
        varchar password_hash
        varchar pin_code
        varchar pin_hash
        varchar role
        varchar status
        boolean is_ad_auth
        timestamp password_changed_at
        boolean must_change_password
        timestamp last_login
    }
    ROLE_PERMISSIONS {
        varchar role PK
        simple_array allowed_menus
    }
    SYSTEM_SETTINGS {
        varchar key PK
        varchar value
        varchar category
        varchar data_type
        timestamp updated_at
    }
    TRANSACTION_LOGS {
        serial id PK
        varchar category
        varchar action
        varchar status
        varchar ip_address
        int event_id
        varchar severity
        varchar actor_username
        varchar target_username
        boolean shipped_to_ciam
        timestamptz shipped_at
        varchar message
        text details
        varchar triggered_by
        timestamptz created_at
    }
    AUDIT_LOGS {
        uuid id PK
        varchar actor_username
        varchar action
        varchar resource
        varchar resource_id
        varchar ip_address
        timestamptz logged_at
    }
    PRODUCTION_ORDERS {
        varchar doc_num PK
        varchar item_code
        varchar item_name
        int planned_qty
        int completed_qty
        varchar status
    }
    PRODUCTS_METADATA {
        varchar item_code PK
        varchar item_name
        text image_base64
    }
    GENERATION_LOGS {
        uuid id PK
        varchar username
        varchar doc_num
        int start_seq
        int quantity
    }
    REGISTRATIONS {
        varchar id PK
        varchar token
        varchar phone
        varchar province
        varchar doc_num
        varchar seq_num
        varchar status
        timestamptz registered_at
    }

    USERS }o--|| ROLE_PERMISSIONS : "role"
    PRODUCTION_ORDERS ||--o{ REGISTRATIONS : "doc_num"
    PRODUCTION_ORDERS ||--o{ GENERATION_LOGS : "doc_num"
    PRODUCTION_ORDERS }o--|| PRODUCTS_METADATA : "item_code"
```

---

## 2. Complete API Inventory (OWASP API9:2023 & Central IAM v2.20.0)

| Domain / Group | Method & Path | Auth / Min Role | Status | Description |
| :---: | :--- | :--- | :---: | :--- |
| **Core** | `GET /` | Public | `ACTIVE` | Health/hello check |
| **A** | `GET / PUT /api/settings/ciam-sso` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | อ่าน/แก้ไขคอนฟิก Central IAM แบบ Real-time (Mask Secrets, SSRF Guard) |
| **A** | `POST /api/settings/ciam-sso/test-connection` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | ทดสอบ OIDC Discovery & JWKS Latency (`redirect: 'manual'`) |
| **B** | `GET /api/auth/sso/config` | Public | `ACTIVE` | ส่งสถานะ SSO, Break-Glass, `framework_version: 2.20.0`, Idle Config |
| **B** | `GET /api/auth/sso/login` & `/start` | Public | `ACTIVE` | RFC 9700 Bounce ส่งต่อ `prompt`, `reason`, `launch` ไปยัง `/auth/start` |
| **B** | `POST /api/auth/sso/authorize-url` | Public (Rate Limit 30/60s) | `ACTIVE` | สร้าง OIDC PKCE `S256` URL (รองรับ `prompt=login` & `reason`) |
| **B** | `POST /api/auth/sso/callback` | Rate Limit L1 (10/60s) | `ACTIVE` | แลก Code -> ตรวจ `RS256` JWKS -> JIT Provision -> `SSO-01..04` |
| **B** | `POST /api/auth/sso/break-glass-toggle` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | เปิด/ปิดโหมดฉุกเฉิน Break-Glass + Telegram Alert (`BG-01`) |
| **C** | `GET / POST / PATCH /api/v1/directory/accounts` | `X-Management-API-Key` (Timing-Safe) + IP Whitelist | `ACTIVE` | Mode A Directory Governance & 1-Click Offboarding |
| **C (Alias)** | `GET / POST / PATCH /api/directory/accounts` | `X-Management-API-Key` (Timing-Safe) + IP Whitelist | `ACTIVE` | Fallback alias ของ Directory Governance สำหรับ CIAM |
| **D** | `POST /api/settings/ciam-agent/sync-now` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | สั่ง Full Sync Mode C ทันทีนอกรอบ 120s |
| **E/K** | `GET / PUT / POST /api/settings/ai(/test)` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | ตั้งค่า AI Copilot + SSRF Guard (Strict Admin-Only ตาม v2.20.0) |
| **E/K** | `GET /api/ai/status` | `JwtAuthGuard` | `ACTIVE` | คืนเฉพาะ `{ ready: boolean }` สำหรับ `SpokeCopilotWidget` (ไม่เปิดเผย Config/Secret) |
| **E** | `POST /api/ai/chat` | `JwtAuthGuard` (Rate Limit 20/60s, RBAC Scoped) | `ACTIVE` | สนทนา Read-Only Copilot + ProRegis Tools + CIAM MCP SSE |
| **K** | `GET /api/backoffice/transaction-logs(/export)` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | Audit Log Explorer พร้อม Filter (`event_id`, `category`, `severity`, `status`, `search`) และ Export `csv`/`json` (ECS 8.11)/`cef` (Rate Limit 10/60s) |
| **F** | `GET /api/v1/auth/login-challenge` | Public (`no-store`) | `ACTIVE` | ออก HMAC-SHA256 Login Challenge (`min_elapsed_ms: 350`) |
| **F/G/H** | `POST /api/auth/login`, `local/change-password`, `session/ping`, `logout` | Bot Defense / `JwtAuthGuard` | `ACTIVE` | Login DB/AD (PIN เฉพาะ Role หน้างาน), 90-Day Rotation, Idle Timeout & `TO-01` |
| **I** | `GET /api/v1/system/blueprint(/export)` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | อ่าน/Export เอกสาร Blueprint + Audit `BP-01`/`BP-02` |
| **Backoffice** | `GET /api/backoffice/ui-config` | `JwtAuthGuard` (All Roles) | `ACTIVE` | อ่านค่า `qrMode` สำหรับ Layout โดยไม่เปิดเผย Settings อื่น |
| **Backoffice** | `GET / POST /api/backoffice/settings(/test-email)` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | ตั้งค่าทั่วไป (ซ่อน `ciam_*`/`ai_*`, Mask Secrets, Key Allowlist, Rate Limit Test Email) |
| **Backoffice** | `POST /api/backoffice/generate`, `GET next-sequence` | `JwtAuthGuard` + `SYSTEM_ADMIN`/`QR_GENERATOR` | `ACTIVE` | สร้าง CSV Dynamic QR (Rate Limit 15/60s) และอ่าน Seq ถัดไป |
| **Backoffice** | `GET /api/backoffice/dashboard-summary` | `JwtAuthGuard` + `SYSTEM_ADMIN`/`CRM_MANAGER` | `ACTIVE` | สรุปสถิติภาพรวม Backoffice |
| **Backoffice** | `GET /api/backoffice/production-tracker` | `JwtAuthGuard` + `SYSTEM_ADMIN`/`QR_GENERATOR`/`CRM_MANAGER` | `ACTIVE` | ติดตามคำสั่งผลิต Static/Dynamic |
| **Backoffice** | `POST /api/backoffice/check-product`, `GET lot-summary/:docNum` | `JwtAuthGuard` + All 4 Backoffice Roles | `ACTIVE` | ตรวจสอบสินค้า/Token และสรุป Lot |
| **Backoffice** | `POST /upload-image`, `GET /custom-images`, `DELETE /product-image/:itemCode` | `JwtAuthGuard` + `SYSTEM_ADMIN`/`IMAGE_EDITOR` | `ACTIVE` | จัดการรูปสินค้า (Upload จำกัด `10 MB`) |
| **Backoffice** | `GET /api/backoffice/logs`, `auth-logs`, `POST clear-test-data` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | Audit/Auth Logs (`limit <= 500`) และล้างข้อมูลทดสอบ |
| **Backoffice** | `POST /api/backoffice/decrypt` | Public (Customer Flow Helper) | `ACTIVE` | ถอดรหัส Token 12 หลักโหมด Dynamic สำหรับหน้าลงทะเบียน |
| **Users** | `GET/POST/PUT/DELETE /users`, `PUT :id/password-pin`, `POST :id/test-telegram`, `GET/PUT users/roles` | `JwtAuthGuard` + `SYSTEM_ADMIN` | `ACTIVE` | จัดการผู้ใช้/สิทธิ์ (`pinCode` ไม่ถูกส่งออก; Test Telegram Rate Limit 10/60s) |
| **CRM** | `GET /crm/registrations(/provinces/:id)`, `POST /crm/export`, `DELETE /crm/customer/:id` | `JwtAuthGuard` + `SYSTEM_ADMIN`/`CRM_MANAGER` | `ACTIVE` | ทะเบียนลูกค้า (`limit <= 100`, Export Rate Limit 10/60s, Mask PII, Audit PII) |
| **Customer** | `GET /products/:token` | Public (Customer Isolated) | `ACTIVE` | ดึงข้อมูลสินค้า (DB -> SAP B1 Fallback) |
| **Customer** | `POST /otp/request`, `POST /otp/verify` | Public (Rate Limit `/request` 20/5m IP & 5/5m Contact) | `ACTIVE` | ขอ/ยืนยัน OTP SMSMKT/Email |
| **Customer** | `POST /registration(/*)` | Public (Customer Isolated) | `ACTIVE` | ลงทะเบียน, `by-phone`, `by-contact`, `check-phone`, `check-contact`, `check-status`, `add-unit` |

---

## 3. RBAC Permission Matrix

| Role | Allowed Menus (Default) | AI Copilot Read-Only Scope | System Settings & Blueprint |
| :--- | :--- | :--- | :---: |
| `SYSTEM_ADMIN` | ทุกเมนู (รวม `users`, `groups`, `logs`, `settings`) | ทุก ProRegis Tools + Central IAM MCP SSE | Full Access + Blueprint Viewer/Export |
| `CRM_MANAGER` | `dashboard`, `checker`, `crm` | `proregis_warranty_overview`, `proregis_lookup_docnum` | ปฏิเสธ (`403`) |
| `QR_GENERATOR` | `checker`, `generate` (Dynamic), `production-tracker` | `proregis_production_summary`, `proregis_lookup_docnum` | ปฏิเสธ (`403`) |
| `IMAGE_EDITOR` | `product-images` (Default JIT Least Privilege) | `proregis_image_catalog_summary` | ปฏิเสธ (`403`) |

---

## 4. Standard Windows-Aligned Event ID Taxonomy (v2.20.0)

| Event ID | Category | Event Description | Default Severity |
| :---: | :---: | :--- | :---: |
| `4624` | `auth` | Local / AD / Break-Glass Login Success | `INFO` |
| `4625` | `auth` / `ciam_sso` | Login Failed / SSO-04 Inactive Account Denied | `MEDIUM` |
| `4634` | `auth` | Manual Logout | `INFO` |
| `4647` | `ciam_sso` | Idle Session Timeout (`TO-01`) | `LOW` |
| `4648` | `ciam_sso` | OIDC / Seamless SSO Login Success (`SSO-01`) | `INFO` |
| `4719` | `system_setting` | Settings / Role Permissions / Policy Updated | `MEDIUM` |
| `4720` | `identity` / `ciam_sso` | User Created / Auto-Provisioned (`SSO-03`) | `LOW` |
| `4722` | `identity` / `ciam_sso` | User Account Enabled / Reactivated | `LOW` |
| `4723` | `ciam_sso` | Local Password Self-Rotated (90-Day Policy) | `LOW` |
| `4724` | `identity` | Admin Password Reset | `MEDIUM` |
| `4725` | `identity` / `ciam_sso` | User Account Disabled / Suspended (Offboarding) | `HIGH` |
| `4726` | `identity` | User Account Deleted | `HIGH` |
| `4728` | `identity` | User Role Changed | `HIGH` |
| `4738` | `identity` | User Profile / PIN Metadata Updated | `LOW` |
| `4740` | `auth` / `security_bot_defense` | Account Locked / Bot Defense Rate Limit & Honeypot | `HIGH` |
| `5105` | `system_blueprint` | System Blueprint Viewed / Exported (`BP-01`/`BP-02`) | `INFO` |
| `5301` | `ciam_sso` | Central IAM Directory Sync | `INFO` |
| `5601` | `security_break_glass` | Break-Glass Emergency Toggle (`BG-01`) | `CRITICAL` |
| `5602` | `spoke_app` | Sensitive Data / Report Export (CRM CSV, QR CSV, Audit Logs) | `LOW` |
| `5603` | `spoke_app` | General / High-Risk Spoke App Operation (`clear_test_data`, `delete_customer`) | `INFO` / `HIGH` |
