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

## 2. Central IAM & Security API Matrix (v2.17.0)

| Group | Method & Path | Auth / Guard | Description |
| :---: | :--- | :--- | :--- |
| **A** | `GET / PUT /api/settings/ciam-sso` | `JwtAuthGuard` + `SYSTEM_ADMIN` | อ่าน/แก้ไขคอนฟิก Central IAM แบบ Real-time (Mask Secrets) |
| **A** | `POST /api/settings/ciam-sso/test-connection` | `JwtAuthGuard` + `SYSTEM_ADMIN` | ทดสอบ OIDC Discovery & JWKS Latency |
| **B** | `GET /api/auth/sso/config` | Public | ส่งสถานะ SSO, Break-Glass, `framework_version: 2.17.0`, Idle Config |
| **B** | `POST /api/auth/sso/authorize-url` | Public | สร้าง OIDC PKCE `S256` URL (รองรับ `prompt=login` & `reason`) |
| **B** | `POST /api/auth/sso/callback` | Rate Limit L1 | แลก Code -> ตรวจ `RS256` JWKS -> JIT Provision -> `SSO-01..04` |
| **B** | `POST /api/auth/sso/break-glass-toggle` | `JwtAuthGuard` + `SYSTEM_ADMIN` | เปิด/ปิดโหมดฉุกเฉิน Break-Glass + Telegram Alert (`BG-01`) |
| **C** | `GET / POST / PATCH /api/v1/directory/accounts` | `X-Management-API-Key` + IP Whitelist | Mode A Directory Governance & 1-Click Offboarding |
| **D** | `POST /api/settings/ciam-agent/sync-now` | `JwtAuthGuard` + `SYSTEM_ADMIN` | สั่ง Full Sync Mode C ทันทีนอกรอบ 120s |
| **E** | `GET / PUT / POST /api/settings/ai(/test)` | `JwtAuthGuard` (`PUT/test`: Admin) | ตั้งค่า AI Copilot (Non-Admin ได้เฉพาะสถานะเปิด/ปิด) |
| **E** | `POST /api/ai/chat` | `JwtAuthGuard` (RBAC Scoped) | สนทนา Read-Only Copilot + ProRegis Tools + CIAM MCP SSE |
| **F** | `GET /api/v1/auth/login-challenge` | Public (`no-store`) | ออก HMAC-SHA256 Login Challenge (`min_elapsed_ms: 350`) |
| **F/G/H** | `POST /api/auth/login`, `local/change-password`, `session/ping`, `logout` | Bot Defense / `JwtAuthGuard` | Login DB/AD, 90-Day Password Rotation, Sliding Idle Timeout & `TO-01` |
| **I** | `GET /api/v1/system/blueprint(/export)` | `JwtAuthGuard` + `SYSTEM_ADMIN` | อ่าน/Export เอกสาร Blueprint + Audit `BP-01`/`BP-02` |

---

## 3. RBAC Permission Matrix

| Role | Allowed Menus (Default) | AI Copilot Read-Only Scope | System Settings & Blueprint |
| :--- | :--- | :--- | :---: |
| `SYSTEM_ADMIN` | ทุกเมนู (รวม `users`, `groups`, `logs`, `settings`) | ทุก ProRegis Tools + Central IAM MCP SSE | Full Access + Blueprint Viewer/Export |
| `CRM_MANAGER` | `dashboard`, `checker`, `crm` | `proregis_warranty_overview`, `proregis_lookup_docnum` | ปฏิเสธ (`403`) |
| `QR_GENERATOR` | `checker`, `generate` (Dynamic), `production-tracker` | `proregis_production_summary`, `proregis_lookup_docnum` | ปฏิเสธ (`403`) |
| `IMAGE_EDITOR` | `product-images` (Default JIT Least Privilege) | `proregis_image_catalog_summary` | ปฏิเสธ (`403`) |
