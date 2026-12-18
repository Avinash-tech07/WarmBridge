# Demo and submission
Use synthetic accounts/evidence and one NGO, centre, shelter, donor, approved volunteer. Show actual app, not mocked success. Target 2:55 to stay strictly under three minutes.

0:00–0:20 problem/home; 0:20–0:45 NGO application and admin approval; 0:45–1:15 pledge 10, receipt 9 accepted/1 rejected; 1:15–1:45 request and reserve 5; 1:45–2:20 volunteer claim, centre handover (`IN_TRANSIT`), volunteer retrieves 6-digit OTP, shelter verifies delivery; 2:20–2:40 real AWS API/data/log evidence; 2:40–2:55 impact (4 available, 5 delivered), brief `organisationId`-attributed INR test-payment ledger if feasible. Prioritize visible working features; do not claim an unshown/unimplemented feature as demonstrated.

Before release: public repository opens signed out, README setup/architecture accurate, no secrets or PII in history; YouTube public/unlisted link works signed out; write-up problem/build/AWS/AI tools and external licence credits; submit once per team before 20 Dec midnight IST (recheck official form). Student verification per member mandatory. No actual submission yet.

## Offline Verification vs. Cloud Recording Boundaries (`WB-P9-T01`)
- **Locally Verified End-to-End Walkthrough (`apps/api/tests/e2e-integration.test.ts`, Vitest):**
  1. Cognito RS256 access-token sync (`POST /auth/profile-sync`) and default donor isolation (`GET /me/memberships`).
  2. Private evidence upload presign/verify -> NGO application (`POST /organisations/applications`) -> `SUPER_ADMIN` `NEEDS_INFO` -> applicant resubmit -> atomic `APPROVE` activating first `NGO_ADMIN`.
  3. Centre + private shelter creation (`GET /public/centres` exposes active centres only, zero shelter PII), 24h scoped manager invitations, and volunteer approval.
  4. Blanket pledge `10` (zero stock mutation) -> Centre inspection (`9 accepted`, `1 rejected`, `available=9`, `acceptedTotal=9`).
  5. Shelter request `5` -> NGO approve -> read-only suggestions -> atomic allocation (`available=4`, `reserved=5`) -> 2h pre-handover claim expiry without stock loss -> volunteer reclaim -> handover (`IN_TRANSIT`, `inTransit=5`, immune to auto-release/cancel).
  6. Assigned volunteer 6-digit OTP issuance (`POST /deliveries/:taskId/code`, never leaked via `GET`) -> shelter verification (`delivered=5`, `inTransit=0`, `available=4`, request `FULFILLED`, duplicate replay safe).
  7. Isolated ₹500 (`50000` paise) Razorpay Test Mode order -> idempotent replay -> captured verification -> deduplicated webhook, leaving physical blanket stock unchanged.
  8. Run locally via `npm run test --workspace=@warmbridge/api` and `npm run test --workspace=@warmbridge/web` using synthetic fixtures and test doubles (never exposed publicly in production runtime).
- **Requires Post-Phase-10 AWS & Razorpay Cloud Wiring Before Demo Recording:**
  - Live `warmbridge-dev` SAM deploy (`WB-P3-T07`+), Cognito User Pool sign-in (`GetUser`), DynamoDB `WarmBridgeTable` transactions, S3 presigned PDF/image upload, CloudWatch logs inspection, and live Razorpay Test Mode Checkout popup + webhook delivery.
