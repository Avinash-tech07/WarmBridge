# AI HANDOFF - WarmBridge
Updated: 18 Dec 2026 ~13:10 IST; Agent: Antigravity; Phase/task: Phase 3 Complete Locally (`WB-P3-T04` + `WB-P3-T08`); status: READY FOR PHASE 4 (`WB-P4-T01`). `WB-P3-T07` (live AWS deployment) DEFERRED.

## Goal / acceptance
Finish Phase 3 local deliverables cleanly: finalize `WB-P3-T04` (public landing page), implement `WB-P3-T08` (frontend API client + genuine browser-to-API `GET /health` check with offline handling), run full Phase 3 QA + local SAM checks, update docs, commit & push to `main`, and hand off the exact first Phase 4 Authentication/RBAC task (`WB-P4-T01`).

## Completed
- Finalized `WB-P3-T04`: responsive 8-section blankets-only public landing page (`apps/web/src/app/page.tsx`, `public-header.tsx`, `public-footer.tsx`, `hero-logistics-svg.tsx`, `landing-data.ts`, `button.tsx` `bright` variant, `containers.tsx` `id` support), explicitly stating 2h claim expiry applies **before handover only** and delivery 6-digit OTP is **issued after centre handover to the assigned volunteer and verified by the shelter manager once only**.
- Completed `WB-P3-T08`:
  - `apps/web/src/lib/env.ts` (`normalizeApiBaseUrl` using `NEXT_PUBLIC_API_BASE_URL`, fallback `http://localhost:4000`, zero hardcoded AWS/prod URLs).
  - `apps/web/src/lib/api-client.ts` (`ApiError`, `buildApiUrl`, `apiRequest`, `fetchHealthStatus` with `AbortController` timeout, `cache: "no-store"`, and strict `{ data }` / `{ error }` envelope validation).
  - `apps/web/src/components/landing/api-connectivity-status.tsx` (client `checking` / `connected` / `unavailable` status bar with `Recheck` button, mounted in `#impact`).
  - `apps/web/tests/api-client.test.ts` (5 unit tests via `tsx --test`) & CORS `OPTIONS` preflight test in `apps/api/tests/health.test.ts` (8 total API tests via Vitest).
- Verified full Phase 3 QA suite: `typecheck`, `lint`, `test` (`13/13`), `build`, `npm audit --omit=dev` (`0` vulnerabilities), `sam validate --lint`, `sam build` (`lambda.js` `901,747` bytes), packaged `lambda.js` invoke (`200`), and live browser (`http://localhost:3000` <-> `http://localhost:4000/health`) offline/online/responsive/drawer checks in headless Chrome.

## Remaining / unverified (Non-blocking for Phase 4 start)
- **`WB-P3-T07` (First Live AWS Deployment):** Explicitly DEFERRED; awaits human deployment approval, AWS promotional credit eligibility confirmation (`USD 100` displayed), and cost review. Does not block Phase 4 local auth/RBAC implementation.
- **Manual human visual pixel-diff & screen-reader inspection — NOT RUN** (automated headless Chrome computed style, layout, font, overflow, anchor, drawer a11y, and live `/health` network checks passed).
- **Node.js 22 exact Lambda runtime execution — NOT RUN** (local runtime is `v24.22.1`; Docker unavailable for `sam local invoke`).

## Files (Phase 3 completion changes over `ac62841`)
- Web UI & Client: `apps/web/package.json`, `apps/web/src/app/page.tsx`, `apps/web/src/lib/env.ts`, `apps/web/src/lib/api-client.ts`, `apps/web/src/components/landing/landing-data.ts`, `apps/web/src/components/landing/api-connectivity-status.tsx`, `apps/web/src/components/layout/public-footer.tsx`, `apps/web/tests/api-client.test.ts`
- API Test: `apps/api/tests/health.test.ts`
- Docs: `docs/PROGRESS.md`, `docs/AI_HANDOFF.md`, `docs/DECISIONS.md`, `docs/EXECUTION_PLAN.md`, `docs/TEST_PLAN.md`

## Immediate Next Task: Phase 4 (`WB-P4-T01`) — Authentication & RBAC Backend Foundation
1. Implement backend Cognito **access token** JWT verifier (JWKS + `iss`, `exp`, `token_use === "access"`, `client_id` validation) & server-side Cognito `GetUser` caller (`aws.cognito.signin.user.admin` scope) with typed auth context and request-scoped RBAC guard helpers (`requireAuth`, `requireMembership`, `requirePlatformRole`) enforcing DynamoDB `User` + `Membership` rules from `docs/SECURITY_AND_RBAC.md` and `docs/DATA_MODEL.md`.
2. Implement `POST /auth/profile-sync` and `GET /me/memberships` behind authenticated middleware with testable repository/Cognito client interfaces so unit + Supertest integration tests run deterministically offline without live AWS resources before wiring real DynamoDB/Cognito calls in `T07`/cloud integration.
3. Prerequisites: Cognito User Pool/Client IDs optional locally via mocked/injected verifiers in tests; production AWS rollout remains gated on deferred `WB-P3-T07`.
4. Acceptance: Protected endpoints reject missing/invalid/non-access tokens (`401`), `POST /auth/profile-sync` creates/updates user profiles strictly from server-side `GetUser` verified attributes, `GET /me/memberships` returns caller memberships only with zero privilege escalation (`DONOR` default context), `typecheck`/`lint`/`test`/`build` pass.
