# WarmBridge

Auditable winter-relief blanket coordination platform connecting donors, collection centres, NGOs, partner shelters, and verified volunteers through a single traceable physical chain of custody — plus isolated Razorpay Test Mode financial support.

**Improvement 03/11** adds role synchronization, durable notifications, confirmed facility locations, nearby physical discovery and live task maps. See [backend-first rollout](docs/REALTIME.md) and [local verification](docs/PROGRESS.md).

---

## Problem & Solution
Winter relief efforts frequently rely on disconnected phone messages and spreadsheets, making it hard to verify whether pledged blankets are physically usable, reserved accurately for genuine shelter demand, or actually delivered to recipients.

WarmBridge enforces one auditable flow for **blankets** (primary MVP category):
1. **Authenticated Identity & Scoped Governance:** One personal Cognito account per user with default Donor context, restricted offline `SUPER_ADMIN` bootstrap, and NGO application review (`PENDING_REVIEW` -> `NEEDS_INFO` -> `APPROVED`).
2. **Scoped Onboarding:** Approved NGOs create collection centres and private partner shelters, issue 24-hour email-verified scoped manager invitations, and review volunteer applications.
3. **Physical Pledge & Inspection Reconciliation:** Donor pledges (`POST /donations/pledges`) never inflate stock; only physically inspected and accepted blankets enter `InventoryBalance.available`.
4. **Atomic Shelter Allocation:** Shelters request blankets, NGO Admins review and inspect real-time centre availability (`POST /allocations/suggestions`), and reserve stock atomically (`available -> reserved`) alongside a `PickupTask`.
5. **Conditional Pickup & 6-Digit Shelter OTP Delivery:** Approved volunteers claim tasks (`CLAIMED`, 2-hour pre-handover TTL without auto-releasing `IN_TRANSIT` stock). Collection centres confirm physical handover (`reserved -> inTransit`), the assigned volunteer requests and the shelter manager generates a one-time 6-digit OTP (10-minute TTL, keyed HMAC-SHA256, max 5 failed attempts), and the assigned volunteer verifies delivery (`inTransit -> delivered`).
6. **Isolated Financial Ledger (Razorpay Test Mode):** Donors can make test-mode `INR` contributions (`₹1`–`₹50,000`) attributed to an `APPROVED` NGO via Checkout + server-side signature & webhook verification, stored completely separately from physical blanket counts.

---

## Monorepo Architecture & Stack
- **`apps/web`** — Next.js `16.5.3` (App Router, TypeScript), React `19.3.1`, Tailwind CSS `4.3.3`, shadcn/ui `4.24.1`, `lucide-react` `0.511.0`, `amazon-cognito-identity-js` `10.0.3` (port `3000`). Includes MapLibre GL JS with OpenFreeMap Liberty and routes rebuilt natively from the Google Stitch design system (`#006BA6`, `#0496FF`, `#FFBC42`, `#D81159`, `#8F2D56`; `Plus Jakarta Sans` + `Inter`).
- **`apps/api`** — Express `4.22.3` modular monolith (TypeScript, Node.js `>=22` compatible ESM/NodeNext, Vitest `3.2.7`, Supertest `7.3.2`, `@codegenie/serverless-express` `4.17.1`, `aws-jwt-verify` `5.2.1`, AWS SDK v3 for Cognito/DynamoDB/S3) on port `4000`.
- **`infra`** — SAM in Mumbai with HTTP and WebSocket APIs, Cognito, private S3, single-table DynamoDB, and stream processing. See [REALTIME.md](docs/REALTIME.md).
- **`design-references`** — 53 desktop/mobile HTML screen pairs (`106` HTMLs), WarmBridge design system Markdown, and [INDEX.md](design-references/INDEX.md).

---

## Security & Data-Integrity Guarantees
- **Authoritative Server RBAC:** Cognito access tokens (`token_use === "access"`) verified against User Pool JWKS + server-side Cognito `GetUser` (`aws.cognito.signin.user.admin`) for verified email matching. Self-assigned privileged roles (`SUPER_ADMIN`, `NGO_ADMIN`) are rejected (`403`).
- **Continuous Inventory Accounting Invariant:** Every stock mutation preserves:
  `acceptedTotal = available + reserved + inTransit + delivered + writtenOff`
- **Concurrency & Idempotency:** Required `Idempotency-Key` headers for stock and payment client mutations, conditional DynamoDB `TransactWriteCommand` updates, strict 5 MB PDF/JPEG/PNG S3 magic-byte checks, constant-time HMAC comparisons (`crypto.timingSafeEqual`) for OTP & Razorpay webhook bodies, and redacted audit logging.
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
   - Frontend: [`apps/web/.env.example`](apps/web/.env.example) (`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_AWS_REGION`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `NEXT_PUBLIC_WEBSOCKET_URL`)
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

See [test plan](docs/TEST_PLAN.md) and [handoff](docs/AI_HANDOFF.md). Live AWS, tile rendering and real-device GPS acceptance for Improvement 03 require human rollout.

## Control Documents
- **Product & Flows:** [PRD](docs/PRD.md) · [MVP Scope](docs/MVP_SCOPE.md) · [User Flows](docs/USER_FLOWS.md)
- **Technical Contracts:** [Architecture](docs/ARCHITECTURE.md) · [Data Model](docs/DATA_MODEL.md) · [API Contract](docs/API_CONTRACT.md) · [Security & RBAC](docs/SECURITY_AND_RBAC.md)
- **Operations & QA:** [AWS Runbook](docs/AWS_RUNBOOK.md) · [Deployment](docs/DEPLOYMENT.md) · [Test Plan](docs/TEST_PLAN.md) · [Demo & Submission](docs/DEMO_SCRIPT.md) · [UI/UX Guide](docs/UI_UX_GUIDE.md)
- **Project Tracking:** [Execution Plan](docs/EXECUTION_PLAN.md) · [Progress](docs/PROGRESS.md) · [Decisions](docs/DECISIONS.md) · [AI Handoff](docs/AI_HANDOFF.md) · [Agent Rules](AGENTS.md)
