# ProRegis — AI & Developer Engineering Rules (AGENTS.md)

## 1. Session Startup Protocol (บังคับทุกครั้ง)
ก่อนตอบคำถามหรือแก้ไขโค้ด AI Agent ต้องอ่านไฟล์ต่อไปนี้ก่อนเสมอ:
- `.agents/AGENTS.md` (Business Logic, Customer vs Backoffice Boundary, Deployment Workflow)
- `docs/blueprint/01-architecture.md`
- `docs/blueprint/02-business-flows.md`
- `docs/blueprint/03-functions-catalog.md`
- `docs/blueprint/04-data-and-api.md`
- `docs/blueprint/05-decisions-and-gotchas.md`

## 2. Post-Modification Rule (No Doc, No Done)
ทุกครั้งที่มีการเพิ่ม/แก้ไข API Route, Database Model, Service, Function หรือ Business Flow:
- ต้องอัปเดตไฟล์ที่เกี่ยวข้องใน `docs/blueprint/*.md` ให้ตรงกับโค้ดจริง 100% ก่อน `git commit`
- ห้ามใส่ Secret Key, Password, API Key หรือ Token จริงลงใน `docs/blueprint/` เด็ดขาด (ให้ระบุเฉพาะชื่อตัวแปร Environment หรือชื่อคีย์ใน `system_settings`)

## 3. Verification & Safety Guardrails
- ห้ามแก้ไข `api/.env` เพื่อเก็บคอนฟิก Central IAM / AI Copilot / Idle Timeout (ใช้ `system_settings` เท่านั้น)
- ห้ามนำ Central IAM SSO หรือ Backoffice Idle Timeout ไปปะปนกับหน้า Customer (`/p/[token]`, `/my-warranty`)
- รันทดสอบและ Build ให้ผ่าน 100% ก่อน `git push origin main`:
  - `npm --prefix api run test`
  - `npm --prefix api run build`
  - `npm --prefix web run build`
