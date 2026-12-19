# AI HANDOFF - WarmBridge
Updated: 19 Dec 2026 ~12:55 IST; Agent: Antigravity; Phase/task: WB-PREAWS-UAT-FIX-01; status: COMPLETE LOCALLY (awaiting Vercel rebuild + both human developers' live UAT retest and explicit AWS green signal).

## Goal / acceptance
Resolve pre-AWS website UAT defects without touching AWS, OTP distribution, Cognito Forgot Password, or real-time notifications: fix Donate Money badge/CTA (`Active Flow`, `/donor/donate-money`), strip outdated milestone/`Phase` copy including `public-footer.tsx`, replace Next.js `favicon.ico` with WarmBridge brand vector `icon.svg`, eliminate silent `http://localhost:4000` calls in unconfigured production builds (L-11), verify via tests + headless Chrome, commit, and push.

## Completed
- **UI Copy, CTA & Footer Fixes:** `apps/web/src/components/landing/landing-data.ts`, `apps/web/src/app/page.tsx`, `apps/web/src/components/layout/public-footer.tsx`, `apps/web/src/components/layout/app-shell.tsx` (`Active Flow` badge on Donate Money -> `/donor/donate-money`, explicit `"Razorpay Test Mode — No Real Money"`, zero `Phase` / `Upcoming` / `opens next` / `follow next` copy).
- **Favicon Branding:** Removed default `apps/web/src/app/favicon.ico`; added `apps/web/src/app/icon.svg` (`#006BA6`, `#0496FF`, `#FFBC42`) + `metadata.icons` in `apps/web/src/app/layout.tsx`.
- **L-11 Production Network Fix:** `apps/web/src/lib/env.ts`, `apps/web/src/lib/api-client.ts`, `apps/web/src/components/landing/api-connectivity-status.tsx`, `apps/web/src/app/centres/page.tsx` — when `NODE_ENV === "production"` and `NEXT_PUBLIC_API_BASE_URL` is unset/placeholder, `apiBaseUrl` is `""` (`isApiConfigured: false`) and callers short-circuit with `BACKEND_NOT_CONFIGURED` (`"Backend not connected yet"`) with zero unreachable `localhost:4000` requests. Local `development` retains `http://localhost:4000`.
- **Verification:** `npm run typecheck`, `npm run lint`, `npm run test` (**`66/66`**: `30` web + `36` api), `npm run build`, `npm audit --omit=dev` (`0` vulnerabilities), and headless Chrome `1440px`/`390px` UAT suite (`ICON_SVG 200`, `NETWORK_FAILURES: []`, `RUNTIME_EXCEPTIONS: []`) all passed.

## Approved Sequence & Unchanged Discussion-Only Topics
- **Approved Sequence:** **Pre-AWS UAT fixes → Both developers retest live Vercel → Human green signal → AWS deployment → Live integration → Post-AWS improvements.**
- **Explicitly Unchanged (Discussion-Only):**
  1. Delivery OTP distribution method explained (volunteer-issued 6-digit OTP post-handover, shelter-verified); unchanged.
  2. Cognito Forgot Password email-code flow explained; live verification follows AWS setup.
  3. Real-time notifications design/timing awaiting human decision.
- **AWS Status:** **NOT AUTHORIZED / NOT DEPLOYED.** Zero AWS CLI/SAM/cloud operations executed.

## Immediate Next Action: Human Live Vercel UAT Retest
1. Verify Vercel Production deployment builds the newly pushed commit (`Ready` status) in Vercel Dashboard.
2. Both developers test `https://warmbridge-weld.vercel.app/` in a private browser window (`Active Flow` + `/donor/donate-money`, evergreen footer, custom `/icon.svg` favicon, `"Backend not connected yet"` state with zero `ERR_CONNECTION_REFUSED`).
3. Only after human green signal, begin post-AWS deployment (`WB-P3-T07` -> full `ap-south-1` setup -> live integration).
