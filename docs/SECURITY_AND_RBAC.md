# Security and RBAC
**Approved security baseline (17 Dec 2026, WB-P1-T04).**

## Authentication & Token Verification
- Backend validates Cognito **access token** JWT signature (JWKS), `iss`, `exp`, `token_use === "access"`, and `client_id` match on every protected route.
- Cognito App Client must enable `aws.cognito.signin.user.admin` scope so the API can call Cognito `GetUser` server-side with the caller's access token to obtain verified `email` (`email_verified === true`) and profile attributes (`name`, `phone_number`) during `POST /auth/profile-sync` and `POST /memberships/invitations/accept`.
- Never trust client-supplied `userId`, `role`, `email`, or `organisationId` ownership. `X-Organisation-Id` is only an untrusted candidate context selector; backend verifies active organisation status (`APPROVED`, or `PENDING_REVIEW`/`NEEDS_INFO`/`REJECTED` for applicant self-view) and authoritative DynamoDB membership on every request. Client route guards are UX-only.

## Roles & Scopes
Valid roles: `DONOR`, `APPLICANT`, `NGO_ADMIN`, `CENTRE_MANAGER`, `SHELTER_MANAGER`, `VOLUNTEER`, `SUPER_ADMIN`.
Valid membership `scopeType`: `PLATFORM` (Super Admin only), `ORGANISATION` (`NGO_ADMIN`, `VOLUNTEER`), `CENTRE` (`CENTRE_MANAGER`), `SHELTER` (`SHELTER_MANAGER`).

| Role | Scope & Allowed Actions |
|---|---|
| `DONOR` | Own profile, pledges, own test payments; public `APPROVED` org/`ACTIVE` centre discovery. |
| `APPLICANT` | Own NGO application status, private evidence upload/view, `NEEDS_INFO` resubmission; no operational privileges. |
| `NGO_ADMIN` | Approved own NGO (`scopeType=ORGANISATION`): centres, shelters, invitations, volunteer applications, membership suspension/revocation, stock overview, shelter request review, allocations, release/cancel unpicked tasks/allocations, analytics, audit. |
| `CENTRE_MANAGER` | Assigned centre (`scopeType=CENTRE`): walk-in receipts, pledge inspect-and-receive, centre stock/movements, pickup handover confirmation. |
| `SHELTER_MANAGER` | Assigned shelter (`scopeType=SHELTER`): create/view/cancel shelter requests, inspect arriving blankets, and generate/regenerate 6-digit delivery OTPs for tasks targeting assigned shelter. |
| `VOLUNTEER` | Approved own NGO (`scopeType=ORGANISATION`): view/claim `AVAILABLE` tasks, release own `CLAIMED` task, request delivery OTP on shelter arrival (`IN_TRANSIT`), and submit the Shelter-issued 6-digit OTP to complete delivery. |
| `SUPER_ADMIN` | `PLATFORM` scope: list/review NGO applications (`APPROVE`/`REJECT`/`NEEDS_INFO`/`SUSPEND`), view platform audit. Controlled offline bootstrap only; never publicly registrable or invitable. |

## Policy Parameters (Approved)
- **Super Admin Bootstrap:** Restricted, auditable CLI/runbook bootstrap procedure writes `Membership` (`ORG#PLATFORM` or `PLATFORM` / `SUPER_ADMIN`) for a pre-verified Cognito `sub` and records an immutable `AuditEvent`. Public APIs reject `SUPER_ADMIN` creation or invitation.
- **Invitations:** **24-hour** expiry (`INVITATION_TTL_HOURS = 24`), cryptographically random 32-byte token, server-side HMAC-SHA256 hash (`INVITE_HMAC_SECRET`), one-time atomic consumption, and strict case-insensitive match against Cognito `GetUser` verified `email` (`email_verified === true`).
- **Delivery OTP (Recipient-Owned):** Cryptographically random **6-digit** numeric code, **10-minute** expiry (`OTP_TTL_MINUTES = 10`), **maximum 5 attempts** (`OTP_MAX_ATTEMPTS = 5`), server-side keyed HMAC-SHA256 (`OTP_HMAC_SECRET`, bound to `organisationId:taskId:otp`), rate-limited regeneration (30s cooldown) and verification, one-time atomic invalidation (`VERIFIED` on match; `LOCKED` when attempts reach 5). Assigned `VOLUNTEER` initiates request after handover (`POST /deliveries/:taskId/request-otp`, no OTP returned); destination `SHELTER_MANAGER` generates/reads OTP (`POST /deliveries/:taskId/generate-otp`, returned only to destination shelter manager); assigned `VOLUNTEER` submits OTP (`POST /deliveries/:taskId/verify`) to atomically complete delivery. Never stored in plaintext, never returned by `GET` or Volunteer endpoints, and never logged in CloudWatch or audit metadata.
- **Volunteer Claim Expiry:** **2 hours** (`CLAIM_TTL_HOURS = 2`) before physical pickup (`CLAIMED` state only). Stock already `IN_TRANSIT` after handover is never auto-released.
- **Private S3 Uploads:** Block all public access; presigned PUT URLs (60–120s TTL) scoped to caller `userId` key prefix, **max 5 MB** (`5242880` bytes), allowed types **`image/jpeg`, `image/png`, `application/pdf`** only. Server validates `HeadObject` size/content-type and leading file magic bytes (`FF D8 FF`, `89 50 4E 47`, `%PDF-`) before accepting `evidenceKeys[]` on application submission/resubmission; authorized short-lived presigned GET only for owning `APPLICANT` or `SUPER_ADMIN`.
- **Payments & Webhooks:** Razorpay Test Mode (`INR` only). Server verifies `HMAC-SHA256` signatures with constant-time comparison (`crypto.timingSafeEqual`) using raw webhook body for `/payments/webhook` and deduplicates by `providerEventId`. Never expose secrets in logs or responses.
- **Data Protection & Transport:** Strict CORS (`APP_ORIGIN`), schema validation on all inputs, structured request-ID logging with PII/token/OTP redaction, least-privilege IAM, and ignored local `.env` files.
