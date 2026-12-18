# Decisions

## Human-Approved Decisions
Approved jointly by the human team (Member A & Member B) on **17 Dec 2026** (`WB-P1-T04`), subject to remaining deployment feasibility checks:

| Decision | Status | Reason / Impact |
|---|---|---|
| Retain WarmBridge Master Execution Playbook v1.2 product scope & architecture; monorepo `apps/web`, `apps/api`, `infra`, `docs` | **Approved** (17 Dec 2026) | Single coherent codebase and P0 MVP delivery scope |
| Frontend: Next.js, TypeScript, Tailwind CSS, shadcn/ui, Lucide on Vercel | **Approved, subject to eligibility & preflight** (17 Dec 2026) | Fast UI build; verify Vercel account eligibility and plan limits before deploy |
| Backend & Infra: Express modular monolith on AWS Lambda (Node.js 22), API Gateway HTTP API, Cognito, DynamoDB, private S3, CloudWatch, AWS SAM in `ap-south-1` (Mumbai) | **Approved, subject to deployment preflight** (17 Dec 2026) | Serverless cost safety under Free Plan / $100 credits; no paid plan upgrade authorized; no CloudFront/VPC/RDS/EC2 |
| DynamoDB single-table design (`WarmBridgeTable`, `GSI1`–`GSI3`, lookup/uniqueness/dedup/idempotency items) | **Approved** (17 Dec 2026) | Zero table scans; conditional `TransactWriteItems` enforce stock, claim, and delivery invariants |
| Cognito access-token authorization + server-side `GetUser` (`aws.cognito.signin.user.admin` scope) | **Approved** (17 Dec 2026) | Access tokens omit `email`/`email_verified`; `GetUser` provides verified identity attributes without trusting client claims |
| Primary MVP category `"blankets"` (category-ready model); `SUPER_ADMIN` created via restricted, auditable bootstrap only | **Approved** (17 Dec 2026) | Focused demo while preventing public privilege escalation |
| Razorpay Test Mode only (`INR`, `organisationId` attribution, separate financial ledger, `100`–`5000000` paise / `₹1`–`₹50,000` per order) | **Approved** (17 Dec 2026) | Clean test-payment bounds and strict isolation from physical stock |
| Invitation expiry `24h`; Delivery OTP `6 digits`, `10m` TTL, max `5` attempts, keyed HMAC hash, issued post-handover (`IN_TRANSIT`) to assigned volunteer only via `:taskId` | **Approved** (17 Dec 2026) | Secure, rate-limited one-time shelter delivery verification |
| Volunteer claim expiry `2h` before physical pickup (`CLAIMED` only); never automatically release stock already `IN_TRANSIT` | **Approved** (17 Dec 2026) | Prevents stale claims without risking in-flight physical stock |
| Private S3 uploads: max `5 MB`, `image/jpeg`, `image/png`, `application/pdf` with server authorization and content validation | **Approved** (17 Dec 2026) | Bounds storage and blocks spoofed uploads |
| Team ownership (Member A: backend & AWS; Member B: frontend, Stitch & UI integration) & rebaselined Phase 1–10 schedule (`EXECUTION_PLAN.md`) | **Approved** (17 Dec 2026) | Parallel tracks preserving 16h submission buffer (20 Dec 08:00–24:00 IST) |
| Brand palette (`#006BA6`, `#0496FF`, `#FFBC42`, `#D81159`, `#8F2D56`) & supporting tokens (`#F8FAFC`, `#FFFFFF`, `#0F172A`, `#475569`, `#E2E8F0`, `#15803D`, `Plus Jakarta Sans`, `Inter`, `Lucide`, card `12–16px`, button `8–10px`) | **Approved** (17 Dec 2026, `WB-P2-T09`) | Supersedes Phase 1 draft palette ("navy/blue, restrained warm orange"); matches `warmbridge_design_system.md` & Coolors baseline |
| Complete Google Stitch Design System specification (`WB-P3-T02A`: all 15 typography tokens, 30 color tokens, 9 spacing tokens, 7 radii, 2 shadow tokens, light-mode-only, container widths, header `80px`/`64px`, sidebar `256px`/`288px`, padding-derived button/input/card sizing, 5 Lucide icon sizes, `tabular-nums`, and mandatory design fidelity rules in `UI_UX_GUIDE.md` & `AGENTS.md`) | **Approved** (17 Dec 2026, `WB-P3-T02A`) | Centralizes Stitch system into Tailwind v4 `globals.css` and shared React primitives (`apps/web/src/components/{ui,shared,layout}`) |
| **Proposed SAM Health Path Defaults (`WB-P3-T06`):** `@codegenie/serverless-express@4.17.1`, `x86_64` architecture, `256 MB` memory, `10s` timeout, `7`-day CloudWatch log retention, `esbuild` CJS single-file bundle (`lambda.js`) | **Proposed** (17 Dec 2026, `WB-P3-T06`) | `@codegenie/serverless-express@4.17.1` preserves Node.js 22 support (v5.0.0 requires Node `>=24`); single-file CJS `esbuild` artifact cleanly solves npm workspace hoisting; `256 MB` / `10s` / `7d` minimize cost exposure |
| **Superseded:** Phase 1 draft UI palette ("navy/blue, restrained warm orange" in `UI_UX_GUIDE.md`) | **Superseded** (17 Dec 2026, `WB-P2-T09`) | Replaced by approved 5-color Coolors brand palette above |

## Design System Implementation Interpretations & Discrepancies (`WB-P3-T02A`)
- **Card shadow discrepancy (`warmbridge_design_system.md` vs. Stitch HTML exports):** `warmbridge_design_system.md` specifies two-layer shadow (`0 1px 3px rgba(15, 23, 42, 0.06), 0 4px 12px rgba(15, 23, 42, 0.04)`), whereas exported Stitch HTML cards predominantly use Tailwind v3 `shadow-sm` (`0 1px 2px 0 rgb(0 0 0 / 0.05)`). Both are preserved (`shadow-card` / overridden `--shadow-sm` as default; `shadow-elevated` for two-layer elevation).
- **Tailwind v4 radius & spacing overrides:** Tailwind v4 default `--radius-md`/`--radius-lg`/`--radius-xl` and `--shadow-sm` differ from Stitch's Tailwind v3 config; overridden explicitly in `apps/web/src/app/globals.css` while preserving Tailwind `--container-*` max-widths (`max-w-sm`..`max-w-7xl`).
- **Font loading (`next/font/google`):** Self-hosts `Plus Jakarta Sans` (600, 700) and `Inter` (400, 500, 600) into `.next/static/media/` at build time (zero runtime CDN requests), with an explicit build-time network requirement documented in `UI_UX_GUIDE.md`.
- **Missing `@components/*.html` sticker sheets:** Referenced in `warmbridge_design_system.md` but absent from export; implemented directly as React/shadcn primitives.

## Confirmed AWS Account Baseline & Migration Notes (Updated 18 Dec 2026, `WB-P3-T06A`)
- Baseline commits on `main`: `858ee44` (Phase 1), `65258dc` (Phase 2), `2d2447d` (app skeleton & Stitch design system), `7a1e09c` (`WB-P3-T06` AWS health path preparation).
- **AWS Account Migration (Human-Reported):** Previous AWS account credits were exhausted. Customer verification completed on a replacement AWS account; no cloud resources were created or deployed during migration.
- **Replacement Account Baseline (Human-Reported):** Profile `warmbridge`, region `ap-south-1` (Mumbai), AWS Free Plan **`FREE` / `ACTIVE`** (reported expiration `2027-06-18 UTC`), displayed remaining credits **`USD 100`**, local AWS CLI `2.44.2` and SAM CLI `1.175.0`.
- **Human-Reported Preflight:** STS authentication succeeded and read-only preflight returned empty resource lists (or equivalent empty output) for Lambda, S3, CloudFormation, DynamoDB, Cognito, API Gateway, and CloudWatch.
- **Temporary Root CLI Workflow Risk:** Human was instructed to log out of the temporary root CLI session before agent work. Root holds unrestricted account privileges; transition to least-privilege IAM credentials before regular deployments and never store account IDs, Root ARNs, login URLs, tokens, or credentials in the repository or agent context.
- **Runtime & Local Container Note:** Approved Lambda runtime remains **Node.js 22**; local development environment uses Node.js `v24.22.1` (`npm` `11.19.1`) and Docker daemon is unavailable (`Node.js 22 runtime execution — NOT RUN`; `sam local invoke` not run).
- **Constraint:** No paid AWS plan upgrade authorized. Live deployment (`WB-P3-T07`) requires explicit human approval, AWS promotional credit eligibility confirmation, and cost review.

## Pending Deployment Verification Items & Unverified Assumptions
- **Promotional credit eligibility** for a previous AWS customer (`USD 100` displayed) still requires explicit AWS confirmation.
- Actual AWS IAM write/deployment permissions (CloudFormation/SAM, Lambda, API Gateway, Cognito, DynamoDB, S3, CloudWatch) and live `warmbridge-dev` deployment (`WB-P3-T07`) are **NOT RUN**.
- Node.js 22 exact Lambda runtime execution and CloudFront restriction status in `ap-south-1` are **NOT RUN / not yet verified**.
- Vercel hosting eligibility, plan limits, and domain/CORS behavior remain **not yet verified**.
- Razorpay Test Mode merchant keys/webhook setup and external hackathon student/fast-track verification remain **not yet verified**.
