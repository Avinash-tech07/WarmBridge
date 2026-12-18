# Demo & Submission Preparation (`WB-P10-T01`)

**Strict integrity notice:**
- Local offline end-to-end integration tests (`61/61`) and Vercel public frontend HTTP (`200`) are verified.
- Live AWS backend deployment (`ap-south-1`), live Cognito/DynamoDB/S3, live Razorpay Test Mode Checkout/webhooks, and the final live `< 3:00` demo video recording are **NOT YET EXECUTED** (scheduled immediately after Phase 10).
- **Do not record or mark the final demo video/submission complete until the live AWS stack is deployed and end-to-end smoke checks pass against real cloud endpoints.**

---

## 1. Narrative Arc (Target Runtime: `2:55`, Strictly `< 3:00`)
**Problem → WarmBridge Solution → Donor Pledge → Centre Inspection → Inventory → Shelter Request → NGO Allocation → Volunteer Pickup → OTP-Verified Delivery → Impact & Trust**

All accounts and metrics below use **synthetic demo fixtures** (`Hope Winter Relief Trust`, `North Delhi Blanket Hub`, `Yamuna Bank Night Shelter`) once seeded in the live post-Phase-10 environment — never claim fictional demo data represents real-world distributions.

---

## 2. Role & Fixture Checklist (Synthetic Demo Environment)
Prepare these 100% synthetic identities after post-Phase-10 AWS Cognito + `WarmBridgeTable` bootstrap:
- **Super Admin (CLI-bootstrapped):** `super@warmbridge.example` (`PLATFORM` / `SUPER_ADMIN`)
- **NGO Founder / Admin:** `founder@hopewinter.example` (uploads synthetic sample PDF registration `< 5 MB`)
- **Collection Centre Manager:** `centre@hopewinter.example` (invited via 24h scoped token -> `North Delhi Blanket Hub`)
- **Shelter Manager:** `shelter@hopewinter.example` (invited via 24h scoped token -> `Yamuna Bank Night Shelter`)
- **Volunteer:** `volunteer@hopewinter.example` (applies and approved by `NGO_ADMIN`)
- **Donor:** `donor@citizen.example` (regular verified Cognito user, default Donor role)

---

## 3. Timed Shot List & Narration Guide (`0:00–2:55`)

| Window | Narrative Stage | Live Screen / AWS Evidence | Key Talking Points (Narration Cues) |
|---|---|---|---|
| **0:00–0:20** | Problem & Solution | `/` & `/centres` | Winter blanket relief breaks down in fragmented chats/spreadsheets with zero accountability. WarmBridge enforces a single verified custody chain for blankets (`blankets`-only P0) backed by Cognito, DynamoDB, S3, Lambda, and Next.js. |
| **0:20–0:45** | NGO Approval & Setup | `/ngo/apply`, `/admin/applications/[orgId]`, `/ngo/centres`, `/ngo/shelters` | Founder uploads PDF registration to private S3 (validated by magic bytes); Super Admin approves, atomically creating the first `NGO_ADMIN`. Admin sets up the active centre (visible on `/centres`) and private shelter (hidden from public). Scoped 24h invites onboard managers; volunteer is approved. |
| **0:45–1:15** | Donor Pledge -> Inspection -> Stock | `/donor/pledge`, `/centre/incoming`, `/centre/inspect/[donationId]` | Donor pledges **10 blankets** (`POST /donations/pledges`). Show stock still equals **0**. Centre manager inspects delivery: **9 accepted, 1 rejected**. Atomic transaction credits **only 9** to `available` (`acceptedTotal = 9`). |
| **1:15–1:45** | Shelter Request & Allocation | `/shelter/request`, `/ngo/requests`, `/ngo/allocations` | Shelter requests **5 blankets**. NGO Admin approves and checks deterministic read-only centre suggestions, then allocates **5** atomically: `available` drops **9 → 4**, `reserved` moves **0 → 5**, creating an `AVAILABLE` `PickupTask`. |
| **1:45–2:20** | Pickup -> Handover -> 6-Digit OTP Delivery | `/volunteer/pickups`, `/centre/handover/[taskId]`, `/volunteer/otp/[taskId]`, `/shelter/verify/[taskId]` | Approved volunteer claims task (2h pre-handover expiry protects reservations without dropping `IN_TRANSIT` stock). Centre manager confirms handover (`reserved 5 → inTransit 5`). Assigned volunteer requests a **6-digit 10m HMAC OTP** (`POST /deliveries/:taskId/code`). Shelter manager enters the code (5-attempt cap): `inTransit 5 → delivered 5`, request becomes `FULFILLED`. |
| **2:20–2:40** | Real AWS & Security Evidence | AWS Console / CloudWatch / DynamoDB + `/admin/audit` | Show real `WarmBridgeTable` items, redacted `AuditEvent` trail, and CloudWatch Logs from `WarmBridgeApiFunction` proving zero fake mocks, zero plaintext OTPs, and conditional transactions. |
| **2:40–2:55** | Impact & Trust (+ Isolated Test Payment) | `/ngo/overview`, `/ngo/ledger`, `/donor/donate-money` | Final physical balance reconciles (`4 available + 5 delivered = 9 accepted`). Optional brief view of Razorpay Test Mode `₹500 INR` order/ledger showing strict isolation from blanket inventory. Close on WarmBridge's verified custody promise. |

---

## 4. Verification Split: Offline Verified vs. Cloud Pending

### A. Verified Offline (`WB-P9-T01` & `WB-P10-T01`)
- End-to-end backend multi-role workflow (`apps/api/tests/e2e-integration.test.ts`): **PASS** (`3/3` suites — full 10->9->5->OTP->Delivered + ₹500 Razorpay Test Mode isolated ledger + concurrency/security/fail-closed checks).
- Frontend multi-role typed API client chain (`apps/web/tests/integration-flows.test.ts`) + `61/61` workspace tests: **PASS**.
- Responsive UI layout (`1440px`/`390px`) & auth-gate checks via headless Chrome + Vercel `https://warmbridge-weld.vercel.app/` HTTP `200`: **PASS**.

### B. Required After Post-Phase-10 Cloud Deploy Before Filming
- [ ] Deploy full AWS infrastructure (`WarmBridgeHttpApi` all-route proxy, `WarmBridgeApiFunction` Node.js 22, Cognito User Pool/Client with `aws.cognito.signin.user.admin`, `WarmBridgeTable`, private S3 bucket, env vars).
- [ ] Configure Vercel `NEXT_PUBLIC_*` environment variables pointing to deployed `ApiBaseUrl` & Cognito IDs, plus `APP_ORIGIN=https://warmbridge-weld.vercel.app`.
- [ ] Run end-to-end live manual walkthrough using real Cognito sign-in, real S3 PDF upload, real DynamoDB writes, and Razorpay Test Mode Checkout.
- [ ] Capture CloudWatch Logs & DynamoDB item evidence during the walkthrough.

---

## 5. Pre-Submission Hackathon Checklist (Do Not Claim Submitted Yet)
- [ ] Verify public GitHub repository opens cleanly **while signed out**.
- [ ] Re-verify zero secrets, `.env` values, AWS account IDs, or personal documents in tracked files and commit history (`README.md` setup instructions match actual repo commands).
- [ ] Upload `< 3:00` video to YouTube (`Unlisted` or `Public`) and confirm the URL plays while signed out.
- [ ] Complete hackathon write-up covering: problem/solution, AWS + frontend architecture, AI coding tools & external license credits, testing evidence, and demo instructions.
- [ ] Complete per-member student verification (check official hackathon form & rules at https://www.wemakedevs.org/aws/winter and `/rules`) and submit once per team before **20 Dec midnight IST**.
