# Progress
Updated: 19 Dec 2026 ~12:55 IST.
Current: **`WB-PREAWS-UAT-FIX-01` COMPLETE LOCALLY** — Fixed all pre-AWS live Vercel UAT issues (`Donate Money` `Active Flow` & `/donor/donate-money`, stale `Phase`/`Upcoming`/`opens next`/`follow next` copy removal, evergreen `public-footer.tsx`, custom WarmBridge vector `icon.svg` replacing `favicon.ico`, and production-safe `NEXT_PUBLIC_API_BASE_URL` unconfigured `"Backend not connected yet"` state eliminating `ERR_CONNECTION_REFUSED` localhost calls). **Approved sequence: Pre-AWS UAT fixes → Both developers retest live Vercel → Human green signal → AWS deployment → Live integration → Post-AWS improvements.**
Completed:
- Committed milestones on `main`: Phase 1 (`858ee44`) .. Phase 10 (`0f31887`).
- `WB-PREAWS-UAT-FIX-01` (Pre-AWS UI Fixes & Production Unconfigured Network Behavior):
  - Updated [landing-data.ts](../apps/web/src/components/landing/landing-data.ts) & [page.tsx](../apps/web/src/app/page.tsx) (L-02/L-08/L-12): switched Donate Money badge from `Upcoming` to `Active Flow`, set CTA to `Donate Money (Test Mode)` -> `/donor/donate-money`, disclosed `"Razorpay Test Mode — No Real Money"` & stock separation, and updated participation intro, banner, and volunteer notes to accurately state workflows are implemented locally and live operations require AWS config.
  - Updated [public-footer.tsx](../apps/web/src/components/layout/public-footer.tsx) & [app-shell.tsx](../apps/web/src/components/layout/app-shell.tsx): removed `"Phase 4+"` & `"Phase 3 Design System"`, linked footer `"Donate Money (Test Mode)"` to `/donor/donate-money`.
  - Replaced default [favicon.ico](../apps/web/src/app/favicon.ico) (deleted) with original WarmBridge brand vector [icon.svg](../apps/web/src/app/icon.svg) (`#006BA6`, `#0496FF`, `#FFBC42`) and updated metadata in [layout.tsx](../apps/web/src/app/layout.tsx).
  - Fixed L-11 in [env.ts](../apps/web/src/lib/env.ts), [api-client.ts](../apps/web/src/lib/api-client.ts), [api-connectivity-status.tsx](../apps/web/src/components/landing/api-connectivity-status.tsx), and [centres/page.tsx](../apps/web/src/app/centres/page.tsx): removed silent `http://localhost:4000` fallback when `NODE_ENV === "production"` and `NEXT_PUBLIC_API_BASE_URL` is unset, surfacing `"Backend not connected yet"` (`BACKEND_NOT_CONFIGURED`) cleanly without unreachable network calls while keeping local `development` unchanged.
  - Added regression coverage in [apps/web/tests/api-client.test.ts](../apps/web/tests/api-client.test.ts) (`+2`) and [apps/web/tests/landing-branding.test.ts](../apps/web/tests/landing-branding.test.ts) (`+3`).
- Discussion-only items explicitly **NOT modified**:
  - Delivery OTP distribution method explained (volunteer-issued 6-digit OTP after centre handover, shelter-verified); current implementation unchanged.
  - Cognito Forgot Password email-code flow explained; live verification remains pending AWS deployment.
  - Real-time notifications design/timing awaiting human decision.
Verification results (19 Dec 2026, Windows 11, Node.js `v24.22.1`, npm `11.19.1`, headless Google Chrome):
- `npm run typecheck`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run lint`: **PASS** (`@warmbridge/web` + `@warmbridge/api`).
- `npm run test`: **PASS** (`66/66` total: `@warmbridge/web` `30/30` `tsx --test`; `@warmbridge/api` `36/36` across `9` Vitest suites).
- `npm run build`: **PASS** (`@warmbridge/web` Next.js 16.5.3 Turbopack build with `/icon.svg` + `@warmbridge/api` `tsc -p tsconfig.build.json`).
- `npm audit --omit=dev`: **PASS** (`found 0 vulnerabilities`).
- Headless Chrome UAT verification (`1440x900` & `390x844`): **PASS** (`ICON_SVG` `200 image/svg+xml`, `/` shows `connectivityState="unconfigured"` + `"Backend not connected yet"`, `/centres` shows `"Backend not connected yet"`, `NETWORK_FAILURES: []`, `RUNTIME_EXCEPTIONS: []`, zero stale text, zero overflow).
- **AWS Not Authorized Yet / Still Pending Live:** Zero AWS commands/deploys executed; live Vercel Production deployment of the new commit requires post-push Vercel build + human private-window verification before AWS green signal.
Next action: Both human developers verify the new Vercel Production deployment in a private window using the UAT checklist and give explicit green signal before AWS deployment.
