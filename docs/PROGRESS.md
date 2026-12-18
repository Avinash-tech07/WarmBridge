# Progress
Updated: 18 Dec 2026 ~13:10 IST.
Current: **Phase 3 COMPLETE LOCALLY** (`WB-P3-T04` + `WB-P3-T08` + Full QA) — Ready for commit/push to `main` and immediate **Phase 4 (`WB-P4-T01`) Authentication & RBAC** start. **`WB-P3-T07` (live AWS deployment) is explicitly DEFERRED (not blocking Phase 4).**
Completed:
- Previously committed on `main`: Phase 1 (`858ee44`), Phase 2 (`65258dc`), `WB-P3-T01`–`T03` & `T05` (`2d2447d`), `WB-P3-T06` (`7a1e09c`), `WB-P3-T06A` (`2589709`), `WB-P3-T04` initial landing page (`ac62841`).
- `WB-P3-T04` (WarmBridge Public Landing Page — **COMPLETE** locally, manual human visual review pending):
  - Reviewed and refined `ac62841` (`landing-data.ts`, `public-footer.tsx`, `page.tsx`), confirming responsive 8-section blankets-only layout at desktop (`1440px`) and mobile (`390px`).
  - Verified accurate copy: `2-hour` volunteer claim expiry **before handover only**; delivery 6-digit OTP **issued after centre handover to the assigned volunteer and verified by the shelter manager once only**; honest `0` baseline metrics; valid same-page anchors only; no fabricated stats, secrets, or private shelter info.
- `WB-P3-T08` (Frontend–Backend Connectivity — **COMPLETE**):
  - Normalized `NEXT_PUBLIC_API_BASE_URL` in [env.ts](../apps/web/src/lib/env.ts) (no hardcoded AWS account IDs or production URLs).
  - Created typed reusable frontend API client in [api-client.ts](../apps/web/src/lib/api-client.ts) (`ApiError`, `buildApiUrl`, `apiRequest`, `fetchHealthStatus` with `AbortController` timeout and strict `{ data }` / `{ error }` envelope validation).
  - Created genuine client connectivity status widget in [api-connectivity-status.tsx](../apps/web/src/components/landing/api-connectivity-status.tsx) (`checking`, `connected`, `unavailable` states + `Recheck` button) mounted in `#impact` on [page.tsx](../apps/web/src/app/page.tsx).
  - Added 5 frontend API client unit tests in [api-client.test.ts](../apps/web/tests/api-client.test.ts) (`tsx --test tests/*.test.ts` wired in [apps/web/package.json](../apps/web/package.json)) and CORS `OPTIONS` preflight test in [health.test.ts](../apps/api/tests/health.test.ts).
Verification results (18 Dec 2026, Windows 11, Node.js `v24.22.1`, npm `11.19.1`, SAM CLI `1.175.0`, headless Google Chrome):
- `npm run typecheck`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run lint`: **PASS** (`@warmbridge/web` + `@warmbridge/api`, zero warnings/errors).
- `npm run test`: **PASS** (`13/13` total: `@warmbridge/web` `5/5` via `tsx --test`, `@warmbridge/api` `8/8` across `2` Vitest files).
- `npm run build`: **PASS** (`@warmbridge/web` Next.js 16.5.3 Turbopack static prerender `/` & `/_not-found` + `@warmbridge/api` `tsc -p tsconfig.build.json`).
- `npm audit --omit=dev`: **PASS** (`found 0 vulnerabilities`).
- `sam validate --lint --template-file infra/template.yaml --region ap-south-1`: **PASS** (`SAM_CLI_TELEMETRY=0`, valid SAM template).
- `sam build --template-file infra/template.yaml --build-dir .aws-sam/build`: **PASS** (`SAM_CLI_TELEMETRY=0`, `.aws-sam/build/template.yaml` `2,557` bytes, `.aws-sam/build/WarmBridgeApiFunction/lambda.js` `901,747` bytes).
- Packaged `lambda.js` local invocation (`Node v24.22.1`): **PASS** (`200`, `x-request-id: qa-p3-smoke-1`, ACAO `http://localhost:3000`, `{"data":{"status":"ok","timestamp":"2026-12-18T07:36:16.497Z"}}`).
- Headless Chrome E2E (`http://localhost:3000` <-> `http://localhost:4000/health`):
  - Backend offline (`apps/api` stopped): **PASS** (`data-connectivity-state="unavailable"`, honest `Unable to reach backend API (Failed to fetch)` message, zero fake success).
  - Backend online (`apps/api` started, `Recheck` clicked): **PASS** (`GET http://localhost:4000/health` HTTP `200`, ACAO `http://localhost:3000`, `data-connectivity-state="connected"`, verified ISO timestamp displayed).
  - Desktop (`1440x900`) & Mobile (`390x844`): **PASS** (zero horizontal overflow `1425<=1440` & `390<=390`, `Plus Jakarta Sans` & `Inter` loaded, `headerHeight` `80px`/`64px`, `h1` `52px`/`32px`, `tabular-nums`, zero missing `#` targets, mobile nav drawer click/`Escape` focus restoration).
- **Not Run (explicitly recorded):**
  - Manual human visual pixel-diff & screen-reader review of the rendered landing page.
  - Node.js 22 exact Lambda runtime execution (`sam local invoke` / Docker unavailable; local runtime is `v24.22.1`).
  - `WB-P3-T07` live AWS deployment (explicitly deferred; no AWS credentials accessed or cloud resources created).
Next action: **Phase 4 (`WB-P4-T01`) — Authentication & RBAC Foundation**: Cognito access-token JWKS validation middleware, server-side Cognito `GetUser` adapter (`aws.cognito.signin.user.admin`), DynamoDB single-table `User`/`Membership` repository abstraction, `POST /auth/profile-sync`, and `GET /me/memberships`.
