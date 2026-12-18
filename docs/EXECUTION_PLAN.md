# Execution plan
**Approved Phase 1–10 plan (17 Dec 2026, WB-P1-T04), subject to remaining AWS/Vercel deployment feasibility checks.** Two humans own all decisions. Approved ownership: **Member A** = backend and AWS; **Member B** = frontend, Stitch, and UI integration; jointly review integration. No overlapping edits. ChatGPT/agents coordinate; Stitch design, Antigravity/Codex bounded implementation/review.

## Rebaselined Schedule (from 17 Dec 2026 ~12:40 IST)
Core integration target remains **20 Dec 2026 08:00 IST** (~67h remaining across 17–20 Dec, including rest), preserving the **final 16h submission buffer** (**20 Dec 08:00–24:00 IST**). Phases run with parallel backend (Member A) and frontend (Member B) tracks once Phase 1 is approved:

| Phase | Target Window (IST) | Parallel Track / Exit Gate |
|---|---|---|
| 1 Control pack + preflight | 17 Dec 12:40–14:30 (~2h) | Control pack approved & promoted (`WB-P1-T04`); remaining AWS/Vercel preflight gated before Phase 3 provisioning; no feature code |
| 2 Stitch & design tokens | 17 Dec 14:30–17:30 (3h, Member B; Member A starts Phase 3 infra) | UI tokens and Stitch screen references approved |
| 3 Skeleton & health path | 17 Dec 14:30–20:00 (Member A infra/API + Member B web shell) | Monorepo (`apps/web`, `apps/api`, `infra`), local run, real AWS `/health` reachable |
| 4 Auth/RBAC/onboarding | 17 Dec 20:00–18 Dec 10:00 | Cognito access token + `GetUser`, `SUPER_ADMIN` bootstrap, NGO app/upload/review/resubmit, denial tests |
| 5 NGO operations | 18 Dec 10:00–15:00 | Centres, shelters, 24h scoped invites, volunteer applications, tenant isolation |
| 6 Donation/inventory | 18 Dec 15:00–21:00 | Pledges, walk-in, inspect-and-receive; only accepted stock enters `available` |
| 7 Request/allocation | 18 Dec 21:00–19 Dec 10:00 | Shelter requests, suggestions, atomic reservation, safe cancel before handover |
| 8 Pickup/delivery | 19 Dec 10:00–18:00 | 2h conditional claim/release, handover (`IN_TRANSIT`), volunteer OTP issuance, shelter 6-digit verify |
| 9 Payments/counts | 19 Dec 18:00–22:00 | Razorpay Test Mode (`INR`, `organisationId`-attributed), separate ledger, operational counts |
| 10 Integration/QA/demo | 19 Dec 22:00–20 Dec 08:00 (core freeze); **20 Dec 08:00–24:00 (16h buffer)** | E2E smoke passed; public repo, <3m YouTube video, write-up submitted |

Do not claim phases completed based on clock alone. Time-box blockers; cut P1/P2 polish first while protecting P0 core path. Official rules checked 17 Dec (external reference): https://www.wemakedevs.org/aws/winter and /rules (rules last updated Dec 16). Verify student status per member and separately check fast-track eligibility conditions.

## Current Status (18 Dec 2026, `WB-P8-T01` Complete Locally)
- Phases 1–7 (`d6f3697`, `c07d7b4`, `213c137`, `a1a29cc`, `0dbdb8f`, `401807a`, `e7d66a3`) and **Phase 8 (`WB-P8-T01`: Public Collection Centre Discovery `GET /public/centres` + `/centres`, NGO/Super Admin Operations `/ngo/centres`, `/ngo/shelters`, `/admin`, `/admin/organisations`, Operational Analytics `GET /analytics/overview`, Immutable Audit Logs `GET /audit-events` + `/admin/audit`, and Razorpay Test Mode Financial Donations `POST /payments/orders`, `/verify`, raw-byte `/webhook`, `GET /payments`, `GET /payments/config` + `/donor/donate-money` & `/ngo/ledger`)** are complete locally and verified with `57/57` automated tests, SAM validate/build + packaged Lambda smoke checks, and headless Chrome desktop/mobile UI verification.
- `WB-P3-T07` (first live AWS `/health` deployment) and live AWS/Cognito/DynamoDB/S3/Razorpay Test Mode cloud provisioning remain explicitly **DEFERRED / PENDING** human deployment approval and AWS credit confirmation.
- **Immediate next task:** **Phase 9 (Integration, Live Cloud Provisioning & Final Submission Readiness — `EXECUTION_PLAN.md` Phase 10)**: subject to human AWS/Vercel deployment approval, run `WB-P3-T07` and full stack deployment, configure Cognito + DynamoDB + private S3 + Razorpay Test Mode webhooks, run end-to-end live smoke tests across all roles, capture manual responsive QA, and finalize hackathon submission artifacts (`README`, demo video, write-up).
