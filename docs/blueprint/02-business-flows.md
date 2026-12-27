# 02 — Business & Security Flows (ProRegis)

---

## 1. Backoffice Seamless SSO & v2.17.0 Coordinated Idle Timeout Re-Auth

```mermaid
sequenceDiagram
    autonumber
    actor Emp as Employee Browser
    participant Web as ProRegis Web (/backoffice)
    participant Api as ProRegis API (NestJS)
    participant CIAM as Central IAM (ciam.windowasia.com)

    Emp->>Web: เปิด /backoffice หรือคลิกจาก CIAM Portal
    Web->>Api: GET /api/auth/sso/config
    Api-->>Web: { sso_enabled: true, break_glass_active: false, idle_timeout_minutes: 30 }
    Web->>Api: POST /api/auth/sso/authorize-url
    Api-->>Web: authorize_url (PKCE S256 + state)
    Web->>CIAM: Redirect /oauth/authorize
    CIAM-->>Web: 302 /auth/callback?code=...&state=...
    Web->>Api: POST /api/auth/sso/callback
    Api->>CIAM: POST /api/v1/oauth/token + GET /.well-known/jwks.json
    Api-->>Web: JWT Spoke Token + user + allowedMenus

    Note over Emp,CIAM: เมื่อ Idle ครบกำหนด (Frontend Countdown หรือ Backend 401 X-Session-Expired: idle_timeout)
    Web->>Api: POST /api/auth/logout { reason: "idle_timeout" } (Audit TO-01)
    Web->>Web: Clear sessionStorage & localStorage
    Web->>CIAM: GET /api/v1/oauth/logout?full_logout=1&reason=idle_timeout&post_logout_redirect_uri=/backoffice?reason=idle_timeout
    CIAM-->>Web: Redirect /backoffice?reason=idle_timeout&redirect_uri=...

    Note over Emp,CIAM: ผู้ใช้กดเข้าสู่ระบบด้วย Window Asia SSO อีกครั้ง
    Web->>Api: POST /api/auth/sso/authorize-url { prompt: "login", reason: "idle_timeout" }
    Api-->>Web: authorize_url (...&prompt=login&reason=idle_timeout)
    Web->>CIAM: Redirect บังคับกรอกรหัสผ่านใหม่เสมอ
```

### 1.1 Entry-Origin-Aware Logout & Strict Local Logout Isolation (v2.19.0)

```mermaid
flowchart TD
    Event["Logout / Idle Timeout / 401"] --> CheckProv{"auth_provider == 'sso'?"}
    CheckProv -->|"No (Local / Break-Glass)"| LocalOut["ล้าง Session Spoke<br/>กลับ /backoffice?local=1 หรือ ?reason=idle_timeout<br/>(ห้ามเรียก CIAM /portal)"]
    CheckProv -->|"Yes (SSO)"| CheckReason{"reason == 'idle_timeout'?"}
    CheckReason -->|"Yes (Idle / 401)"| IdleCiam["GET /api/v1/oauth/logout?full_logout=1&reason=idle_timeout<br/>-> กลับ /backoffice?reason=idle_timeout"]
    CheckReason -->|"No (Manual Logout)"| CheckOrigin{"launch_origin == 'portal'?"}
    CheckOrigin -->|"Yes (?launch=portal)"| PortalOut["GET /api/v1/oauth/logout?return_to_portal=1<br/>-> กลับ /portal (ถ้ายังมี CIAM Session)"]
    CheckOrigin -->|"No (Direct Spoke SSO)"| DirectOut["GET /api/v1/oauth/logout?full_logout=1<br/>-> ล้าง CIAM Session แล้วหยุดที่ /backoffice?local=1"]
```

---

## 2. Local / AD Login, Bot Defense 3 Layers & 90-Day Rotation

```mermaid
sequenceDiagram
    autonumber
    actor User as Backoffice User
    participant Web as Login Page (/backoffice)
    participant Api as AuthController (/api/v1/auth)

    Web->>Api: GET /api/v1/auth/login-challenge (no-store)
    Api-->>Web: { challenge_token: "ts.nonce.hmac", min_elapsed_ms: 350 }
    User->>Web: กรอก Username/Password (หรือ Password Manager Autofill)
    Web->>Api: POST /api/auth/login { ..., login_challenge, corporate_fax?, security_honey? }
    Note right of Api: Layer 1: IP Rate Limit (10/60s)<br/>Layer 2: Honeypot Trap<br/>Layer 3: Server HMAC Delta >= 350ms
    alt DB Account & (mustChangePassword || >= 90 days)
        Api-->>Web: { token, user: { mustChangePassword: true } }
        Web->>Web: แสดง ForcedPasswordChangeModal (ห้ามข้าม)
        User->>Api: POST /api/auth/local/change-password
    else AD Account (Break-Glass / Manual)
        Api->>Api: Verify via ciam_ad_gateway_url (/api/v2/login)
    end
```

---

## 3. Mode A Inbound & Mode C Two-Way Directory Sync

```mermaid
sequenceDiagram
    autonumber
    participant CIAM as Central IAM Cloud
    participant CiamSvc as CiamService (ProRegis API)
    participant Guard as JwtAuthGuard

    loop ทุก 120 วินาที (หรือกดปุ่ม sync-now)
        CiamSvc->>CIAM: POST /api/v1/agent/heartbeat (framework_version: 2.17.0, FULL_SYNC ทุก 720 รอบ)
        CIAM-->>CiamSvc: { idle_timeout_minutes, pending_commands, assigned_accounts }
        CiamSvc->>CiamSvc: PROVISION_USER (Role: IMAGE_EDITOR) / DISABLE_USER / ENABLE_USER
        CiamSvc->>Guard: revokeUserActiveSessions(username) เมื่อระงับสิทธิ์
    end

    Note over CIAM,CiamSvc: Mode A Inbound (X-Management-API-Key + IP Whitelist + Timestamp)
    CIAM->>CiamSvc: GET / POST / PATCH /api/v1/directory/accounts
    CiamSvc-->>CIAM: 200 / 201 / 409 + X-CIAM-Framework-Version: 2.17.0
```

---

## 4. Customer Warranty Registration Flow (Static & Dynamic QR — Isolated)

```mermaid
flowchart TD
    Scan["ลูกค้าสแกน QR (/p/[token])"] --> FetchProd["GET /products/:token (DB / SAP B1 Fallback)"]
    FetchProd --> Mode{"qrMode?"}
    Mode -->|"STATIC (9 หลัก)"| Step2["Step 2: ยอมรับ PDPA Consent"]
    Mode -->|"DYNAMIC (12 หลัก AES)"| Decrypt["Decrypt AES -> ตรวจสิทธิ์ 1 ใบต่อ 1 ชิ้น"] --> Step2
    Step2 --> OtpCheck{"ตรวจ Session 2 ชั้น<br/>Profile 1 ชม. / OTP 30 นาที / LINE"}
    OtpCheck -->|"Bypass ได้"| DupCheck
    OtpCheck -->|"ต้องยืนยัน"| RequestOtp["POST /otp/request & verify"] --> DupCheck
    DupCheck{"Static QR: POST /registration/check-status"} -->|"พบแล้ว & GPS <= 500m"| Modal["Modal: ลงทะเบียนชิ้นที่ N+1 / บ้านหลังใหม่"]
    DupCheck -->|"ไม่พบ / > 500m"| Form["กรอกข้อมูลลงทะเบียน -> POST /registration"]
    Modal -->|"ชิ้นที่ N+1"| AddUnit["POST /registration/add-unit -> Dashboard"]
    Modal -->|"บ้านหลังใหม่"| ResetProfile["ลบ Profile Session (คง OTP Session) -> Step 1"]
    Form --> Dashboard["Step 4: Warranty Dashboard"]
```

---

## 5. AI Copilot Read-Only & Central IAM MCP SSE Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as Backoffice User
    participant Widget as SpokeCopilotWidget
    participant Api as CiamService + AiToolsService
    participant MCP as CIAM MCP Server (/api/v1/mcp/sse)
    participant LLM as External LLM / Ollama / Local Fallback

    User->>Widget: พิมพ์คำถาม (POST /api/ai/chat)
    Api->>Api: isMutationRequest() + RBAC Scope Check
    Api->>Api: Query Read-Only ProRegis Tools (SELECT/Aggregate เท่านั้น)
    alt Role == SYSTEM_ADMIN & ai_allow_mcp_tools == true
        Api->>MCP: SSE Connect + JSON-RPC tools/call (Read-Only ciam_* tools)
        MCP-->>Api: Sanitized MCP Result
    end
    Api->>Api: sanitizeContextForPrivacy() (DLP Scrubber)
    alt มี AI API Key หรือ Ollama
        Api->>LLM: POST + ZERO_TRAINING_PRIVACY_HEADERS + store: false
        LLM-->>Api: Read-Only Response
    else Fallback ภายใน
        Api-->>Widget: Rule-Based Read-Only Summary
    end
```

---

## 6. Centralized Spoke-to-CIAM Log Ingestion & Mode C Retry (v2.20.0)

```mermaid
sequenceDiagram
    autonumber
    participant Ctrl as Backoffice / Auth / Users / CRM
    participant Audit as AuditService + EventTaxonomy
    participant DB as PostgreSQL (transaction_logs)
    participant CiamSvc as CiamService (Log Shipper)
    participant CIAM as Central IAM (/api/v1/logs/ingest)

    Ctrl->>Audit: recordTransactionLog(params)
    Audit->>Audit: resolveStandardEventMeta (4624–5603) + redactSecretsInValue
    Audit->>DB: INSERT transaction_logs (shipped_to_ciam = false)
    Audit-->>Ctrl: Return immediately (Non-blocking)
    Audit-)CiamSvc: setTransactionLogShipper callback (fire-and-forget)
    alt ciam_log_shipping_enabled == true & Circuit Closed
        CiamSvc->>CIAM: POST /api/v1/logs/ingest (X-Spoke-App-Code: proregis, timeout 2.5s)
        alt 2xx OK
            CiamSvc->>DB: UPDATE shipped_to_ciam = true, shipped_at = NOW()
        else 404 / 429 / 5xx / Timeout
            CiamSvc->>CiamSvc: Open Circuit Breaker 60s
        end
    end
    Note over CiamSvc,CIAM: Mode C Heartbeat (120s) ส่งlogs[] ที่ shipped_to_ciam=false ตั้งแต่ serviceStartedAt (สูงสุด 100 รายการ/รอบ)
```
