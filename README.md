# WarmBridge

Auditable winter-relief blanket coordination platform connecting donors, collection centres, NGOs, partner shelters, and verified volunteers through a single traceable physical chain of custody — plus isolated Razorpay Test Mode financial support.

**Current Status (`WB-P10-T01`, 18 Dec 2026):** Pre-cloud application development, offline integration suites, design system implementation, and release documentation are **complete locally** (`61/61` automated tests passing; zero lint, typecheck, production build, or runtime dependency-audit failures). The Next.js frontend is hosted at [https://warmbridge-weld.vercel.app/](https://warmbridge-weld.vercel.app/) (public routes verified HTTP `200`). **Live AWS infrastructure (`ap-south-1` Cognito, DynamoDB, private S3, full API Gateway routes), live Razorpay Test Mode keys/webhooks, live E2E cloud verification, demo video recording, and hackathon submission remain intentionally pending post-Phase-10 cloud deployment.**

---

## Problem & Solution
Winter relief efforts frequently rely on disconnected phone messages and spreadsheets, making it hard to verify whether pledged blankets are physically usable, reserved accurately for genuine shelter demand, or actually delivered to recipients.

WarmBridge enforces one auditable flow for **blankets** (primary MVP category):
1. **Authenticated Identity & Scoped Governance:** One personal Cognito account per user with default Donor context, restricted offline `SUPER_ADMIN` bootstrap, and NGO application review (`PENDING_REVIEW` -> `NEEDS_INFO` -> `APPROVED`).
2. **Scoped Onboarding:** Approved NGOs create collection centres and private partner shelters, issue 24-hour email-verified scoped manager invitations, and review volunteer applications.
3. **Physical Pledge & Inspection Reconciliation:** Donor pledges (`POST /donations/pledges`) never inflate stock; only physically inspected and accepted blankets enter `InventoryBalance.available`.
4. **Atomic Shelter Allocation:** Shelters request blankets, NGO Admins review and inspect real-time centre availability (`POST /allocations/suggestions`), and reserve stock atomically (`available -> reserved`) alongside a `PickupTask`.
5. **Conditional Pickup & 6-Digit Shelter OTP Delivery:** Approved volunteers claim tasks (`CLAIMED`, 2-hour pre-handover TTL without auto-releasing `IN_TRANSIT` stock). Collection centres confirm physical handover (`reserved -> inTransit`), the assigned volunteer requests a one-time 6-digit OTP (10-minute TTL, keyed HMAC-SHA256, max 5 failed attempts), and the destination shelter manager verifies delivery (`inTransit -> delivered`).
6. **Isolated Financial Ledger (Razorpay Test Mode):** Donors can make test-mode `INR` contributions (`₹1`–`₹50,000`) attributed to an `APPROVED` NGO via Checkout + server-side signature & webhook verification, stored completely separately from physical blanket counts.

---

## Monorepo Architecture & Stack
- **`apps/web`** — Next.js `16.5.3` (App Router, TypeScript), React `19.2.4`, Tailwind CSS `4.3.3`, shadcn/ui `4.24.1`, `lucide-react` `0.511.0`, `amazon-cognito-identity-js` `10.0.3` (port `3000`). Includes 53 routes rebuilt natively from the Google Stitch design system (`#006BA6`, `#0496FF`, `#FFBC42`, `#D81159`, `#8F2D56`; `Plus Jakarta Sans` + `Inter`).
- **`apps/api`** — Express `4.22.3` modular monolith (TypeScript, Node.js `>=22` compatible ESM/NodeNext, Vitest `3.2.7`, Supertest `7.3.2`, `@codegenie/serverless-express` `4.17.1`, `aws-jwt-verify` `5.2.1`, AWS SDK v3 for Cognito/DynamoDB/S3) on port `4000`.
- **`infra`** — AWS SAM baseline (`infra/template.yaml`) prepared for `ap-south-1` (Mumbai) `GET /health` verification path; see [AWS_RUNBOOK.md](docs/AWS_RUNBOOK.md) and [DEPLOYMENT.md](docs/DEPLOYMENT.md) for the complete post-Phase-10 cloud deployment manifest requirements.
- **`design-references`** — 52 desktop/mobile HTML screen pairs (`104` HTMLs), WarmBridge design system Markdown, and [INDEX.md](design-references/INDEX.md).

---

## Security & Data-Integrity Guarantees
- **Authoritative Server RBAC:** Cognito access tokens (`token_use === "access"`) verified against User Pool JWKS + server-side Cognito `GetUser` (`aws.cognito.signin.user.admin`) for verified email matching. Self-assigned privileged roles (`SUPER_ADMIN`, `NGO_ADMIN`) are rejected (`403`).
- **Continuous Inventory Accounting Invariant:** Every stock mutation preserves:
  `acceptedTotal = available + reserved + inTransit + delivered + writtenOff`
- **Concurrency & Idempotency:** Required `Idempotency-Key` headers on mutating endpoints, conditional DynamoDB `TransactWriteCommand` updates, strict 5 MB PDF/JPEG/PNG S3 magic-byte checks, constant-time HMAC comparisons (`crypto.timingSafeEqual`) for OTP & Razorpay webhook bodies, and redacted audit logging.
- **Fail-Closed Runtime:** Production startup/adapters fail closed (`500 INTERNAL_ERROR`) when `DYNAMODB_TABLE_NAME`, `UPLOAD_BUCKET_NAME`, `INVITE_HMAC_SECRET`, `OTP_HMAC_SECRET`, or `RAZORPAY_*` Test Mode credentials are missing, and explicitly reject `rzp_live_*` keys.
- **Privacy Boundaries:** Private shelter names/addresses never appear on `/public/centres` (`GET /public/centres`), and plaintext OTPs are never stored in DynamoDB or returned in `GET` responses.

---

## Local Setup & Commands
1. Install workspace dependencies (Node.js `22+` / `24.x`, npm `11+`):
   ```bash
   npm install
   ```
2. Copy placeholder env files into gitignored `.env.local` / `.env` when running local integration against configured services (never commit real secrets):
   - Root reference: [`.env.example`](.env.example)
   - Frontend: [`apps/web/.env.example`](apps/web/.env.example) (`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_AWS_REGION`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`)
   - Backend: [`apps/api/.env.example`](apps/api/.env.example) (`PORT`, `NODE_ENV`, `APP_ORIGIN`, `AWS_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `DYNAMODB_TABLE_NAME`, `UPLOAD_BUCKET_NAME`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `OTP_HMAC_SECRET`, `INVITE_HMAC_SECRET`)
3. Run development servers or quality checks:
   ```bash
   npm run dev:api       # Express API on http://localhost:4000
   npm run dev:web       # Next.js frontend on http://localhost:3000
   npm run typecheck     # TypeScript checks across apps/web and apps/api
   npm run lint          # ESLint across apps/web and apps/api
   npm run test          # Runs all 61 offline automated tests (25 web + 36 API)
   npm run build         # Production Next.js + Express builds
   npm audit --omit=dev  # Production dependency security audit
   ```

---

## Verification & Known Limitations
- **Verified Locally (`WB-P10-T01`):**
  - **`61/61` automated tests passing:** `25/25` frontend (`tsx --test`) covering API clients, session sync, validators, and end-to-end client header/security flows; `36/36` backend (Vitest + Supertest across `9` suites) covering health, Lambda adapter, JWT/RBAC, NGO onboarding/uploads/invites, blanket donations/inspection invariants, atomic allocations, 2h pickup claims/handover/6-digit OTP verification, Razorpay Test Mode ledger isolation, concurrency races, and unified multi-role E2E integration.
  - **Local AWS SAM & Browser Checks:** `sam validate --lint` + `sam build` + packaged `.aws-sam/build/WarmBridgeApiFunction/lambda.js` smoke checks pass; headless Chrome `1440px` and `390px` audits pass with zero horizontal overflow across public, auth, and protected routes; read-only HTTP `200` confirmed on [https://warmbridge-weld.vercel.app/](https://warmbridge-weld.vercel.app/) and `/centres`.
- **Not Yet Executed (Post-Phase-10 Cloud Scope):**
  - Live AWS provisioning/deployment (`infra/template.yaml` currently declares only `GET /health` and CloudWatch Logs; full HTTP API routing, Cognito User Pool/App Client, `WarmBridgeTable`, private S3 bucket, IAM policies, and env vars are documented in [AWS_RUNBOOK.md](docs/AWS_RUNBOOK.md)).
  - Live Cognito `GetUser`, live DynamoDB `TransactWriteItems`, live S3 presign upload, live Razorpay Test Mode Checkout/webhooks, exact Node.js `22.x` Lambda runtime execution (local machine runs Node.js `v24.22.1`), manual human visual QA, and `<3m` demo video recording.
  - Refer to [DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) for the timed hackathon demonstration walkthrough and submission checklist.

---

## Control Documents
- **Product & Flows:** [PRD](docs/PRD.md) · [MVP Scope](docs/MVP_SCOPE.md) · [User Flows](docs/USER_FLOWS.md)
- **Technical Contracts:** [Architecture](docs/ARCHITECTURE.md) · [Data Model](docs/DATA_MODEL.md) · [API Contract](docs/API_CONTRACT.md) · [Security & RBAC](docs/SECURITY_AND_RBAC.md)
- **Operations & QA:** [AWS Runbook](docs/AWS_RUNBOOK.md) · [Deployment](docs/DEPLOYMENT.md) · [Test Plan](docs/TEST_PLAN.md) · [Demo & Submission](docs/DEMO_SCRIPT.md) · [UI/UX Guide](docs/UI_UX_GUIDE.md)
- **Project Tracking:** [Execution Plan](docs/EXECUTION_PLAN.md) · [Progress](docs/PROGRESS.md) · [Decisions](docs/DECISIONS.md) · [AI Handoff](docs/AI_HANDOFF.md) · [Agent Rules](AGENTS.md)
