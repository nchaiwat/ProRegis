# 01 — System Architecture (ProRegis)

> **Standard:** Enterprise Central IAM Integration v2.20.0 (Mode A Cloud Two-Way + Mode C Outbound Reverse Heartbeat + OWASP API Security Top 10 + Admin-Only Settings & Log Ingestion)  
> **Zero-Secrets Policy:** เอกสารนี้ระบุเฉพาะชื่อ Environment Variable และชื่อคีย์ใน `system_settings` เท่านั้น ห้ามระบุรหัสผ่านหรือ Secret จริง

---

## 1. Technology Stack

| Layer | Technology | Container / Service | Internal Port |
| :--- | :--- | :--- | :---: |
| Frontend (Customer + Backoffice) | Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4 | `proregis-web` | `3000` |
| Backend API | NestJS 11 + TypeScript + TypeORM | `proregis-api` | `3001` |
| Database | PostgreSQL 15 Alpine | `proregis-postgres` | `5432` (Host dev `5439`) |
| Reverse Proxy (Production) | Traefik (`root_default` network, TLS) | External Traefik | `80 / 443` |
| Reverse Proxy (Local Dev) | Nginx Alpine (`nginx.local.conf`) | `proregis-nginx-local` | `8080 / 443` |
| Outbound Agent (Optional Mode C) | Python `requests` (`ciam_agent.py`) | Host / Cron / Systemd | Outbound `443` |

---

## 2. Network & Deployment Topology

```mermaid
flowchart TD
    UserBrowser["Customer / Employee Browser"]
    CIAM["Window Asia Central IAM<br/>(ciam.windowasia.com)"]
    ADGW["Corporate AD Gateway<br/>(ciam_ad_gateway_url)"]
    SAP["SAP B1 Service Layer<br/>(SAP_SERVICE_LAYER_URL)"]
    SMS["SMSMKT / SMTP / Telegram"]

    subgraph VPS["Production Docker Network (Traefik root_default)"]
        Traefik["Traefik Reverse Proxy<br/>TLS Termination"]
        Web["proregis-web<br/>Next.js (:3000)"]
        Api["proregis-api<br/>NestJS (:3001)"]
        DB["proregis-postgres<br/>PostgreSQL 15 (:5432)"]
    end

    UserBrowser -->|"HTTPS 443 (/p/*, /backoffice/*, /auth/*)"| Traefik
    Traefik -->|"/"| Web
    Traefik -->|"/api/* (StripPrefix /api)"| Api
    Web -->|"REST /api/*"| Traefik
    Api -->|"TypeORM"| DB
    Api -->|"OIDC Token, JWKS, Heartbeat (120s), Log Ingest, MCP SSE"| CIAM
    CIAM -->|"Mode A M2M Directory Sync (X-Management-API-Key)"| Traefik
    Api -->|"Break-Glass Direct AD Auth"| ADGW
    Api -->|"Product / ProductionOrder Fallback"| SAP
    Api -->|"Customer OTP / Alerts"| SMS
```

---

## 3. Strict Domain Isolation (Customer vs Backoffice)

| Boundary | Routes | Authentication & Session Mechanism | CIAM / Idle Policy |
| :--- | :--- | :--- | :--- |
| **Customer Flow** | `/`, `/p/[token]`, `/my-warranty` | SMSMKT OTP / Email OTP / LINE + `localStorage` (`proregis_customer_session` 1 ชม., `proregis_otp_session` 30 นาที) | **แยกเด็ดขาด** — ห้ามใช้ Central IAM SSO หรือ Backoffice Idle Timeout |
| **Backoffice Flow** | `/backoffice/*`, `/auth/start`, `/auth/callback` | Central IAM OIDC PKCE (`S256`) + `RS256` JWKS, Local DB (`bcrypt` + 90-day rotation), AD Gateway (Break-Glass) | **บังคับใช้ครบ** — Configurable Idle Timeout, Coordinated SSO Logout, `prompt=login`, Bot Defense 3 ชั้น |

---

## 4. Configuration Sources (Zero `.env` Dependency for CIAM/AI)

- **Infrastructure Env Vars (`api/.env` / `docker-compose.yml`):** `PORT`, `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE`, `JWT_SECRET`, `TELEGRAM_API_BASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_GROUP_ID`, `SAP_SERVICE_LAYER_URL`, `SAP_COMPANY_DB`, `SAP_USERNAME`, `SAP_PASSWORD`, `SAP_REJECT_UNAUTHORIZED`.
- **Dynamic Runtime Settings (`system_settings` table — เปลี่ยนผลทันทีโดยไม่ต้อง Rebuild):**
  - **General / Customer:** `QR_CODE_MODE`, `VERIFICATION_MODE`, `SMS_OTP_MODE`, `SMS_PROVIDER_NAME`, `SMS_API_KEY`, `SMS_API_SECRET`, `SMS_PROJECT_KEY`, `SMS_SEND_URL`, `SMS_VALIDATE_URL`, `EMAIL_OTP_MODE`, `SMTP_*`, `TELEGRAM_*`, `SAP_*`.
  - **Central IAM (`central_iam`):** `ciam_base_url`, `ciam_client_id`, `ciam_client_secret`, `ciam_m2m_key`, `ciam_sso_enabled`, `ciam_break_glass_active`, `ciam_ad_gateway_url`, `ciam_auto_provision_group`, `ciam_session_ttl_minutes`, `ciam_idle_timeout_minutes`, `ciam_idle_warning_seconds`, `ciam_log_shipping_enabled`.
  - **AI Copilot (`ai_copilot`):** `ai_copilot_enabled`, `ai_provider`, `ai_model`, `ai_api_key`, `ai_base_url`, `ai_system_prompt`, `ai_allow_mcp_tools`.

---

## 5. OWASP API Security Top 10 (2023) Edge & Application Controls (v2.18.0)

- **CORS Allowlist (`api/src/main.ts`):** อนุญาตเฉพาะ Origin ที่ลงทะเบียน (`https://proregis.windowasia.com`, `https://ciam.windowasia.com` และ `CORS_ALLOWED_ORIGINS`) คู่กับ `credentials: true` (ในโหมด Dev อนุญาต `localhost` / `127.0.0.1` / LAN เพิ่มเติม)
- **Payload Size Caps (`HTTP 413`):** จำกัด Request Body ที่ `2 MB` สำหรับ API ทั่วไป และ `10 MB` เฉพาะ Endpoint อัปโหลดรูปสินค้า (`/backoffice/upload-image`) โดย Traefik ตั้ง `maxRequestBodyBytes=10485760`
- **Security Headers & Safe Error Handling:** ส่ง `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cache-Control: no-store` บนเส้นทาง Auth/Settings/Users/Directory/Blueprint และซ่อน Stack Trace บน Error 500 ผ่าน `SafeHttpExceptionFilter`
- **SSRF & Outbound HTTP Guard (`api/src/common/api-security.ts`):** บล็อก Cloud Metadata (`169.254.0.0/16`, `metadata.google.internal`, `fd00:ec2::254`), Embedded Credentials (`user:pass@`), ปิดการตาม Redirect อัตโนมัติ (`redirect: 'manual'`) และกำหนด Timeout บนทุก Outbound `fetch`
