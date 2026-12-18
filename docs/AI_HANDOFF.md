# AI HANDOFF - WarmBridge
Updated: 18 Dec 2026 ~13:55 IST; Agent: Antigravity; Phase/task: WB-P4-T02; status: COMPLETE LOCALLY (ready for WB-P4-T03; live Cognito provisioning deferred with T07).

## Goal / acceptance
Implement frontend Cognito authentication screens (`/login`, `/register`, `/verify-email`, `/forgot-password`, `/welcome`), AWS-supported Cognito client integration (`amazon-cognito-identity-js`), access-token-only backend synchronization (`POST /auth/profile-sync` & `GET /me/memberships`), session restore/expiry/sign-out handling, and working landing navigation with tests, validation, docs, commit, and push.

## Completed
- Configured `NEXT_PUBLIC_AWS_REGION`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, and `NEXT_PUBLIC_COGNITO_CLIENT_ID` in `.env.example`, `apps/web/.env.example`, and `apps/web/src/lib/env.ts` (placeholders resolve to unconfigured fail-closed state).
- Added `amazon-cognito-identity-js@10.0.3` and created `apps/web/src/lib/cognito-auth.ts` (`AmazonCognitoAuthAdapter`, email/password/6-digit validators, safe error mapping, non-enumerating password recovery, `getValidSession`, `signOut`).
- Extended `apps/web/src/lib/api-client.ts` (`assertAccessTokenJwt` blocking Cognito ID tokens, `syncUserProfile`, `fetchMyMemberships`) and created `apps/web/src/lib/session.ts` (`signInAndEstablishSession`, `restoreAndSyncSession`, 401 expiry cleanup, `clearSession`).
- Built Stitch-faithful responsive auth views using centralized tokens: `apps/web/src/components/auth/auth-shell.tsx`, `apps/web/src/components/ui/input.tsx` (`FormField`/`FormError`), `apps/web/src/app/login/page.tsx`, `apps/web/src/app/register/page.tsx`, `apps/web/src/app/verify-email/page.tsx`, `apps/web/src/app/forgot-password/page.tsx`, and `apps/web/src/app/welcome/page.tsx`.
- Connected landing header/footer/banner auth links (`/login`, `/register`) in `public-header.tsx`, `public-footer.tsx`, and `apps/web/src/app/page.tsx`.
- Added 7 automated tests in `apps/web/tests/auth.test.ts`; verified `typecheck`, `lint`, `test` (`28/28`), `build`, `npm audit --omit=dev` (`0` vulnerabilities), and headless Chrome desktop (`1440px`) + mobile (`390px`) layout/redirect behavior.

## Mocked / Local Verification vs. Live AWS Setup
- **Verified offline:** Client validation, fail-closed unconfigured behavior, ID-token rejection, `POST /auth/profile-sync` & `GET /me/memberships` request/response contracts, session restoration, 401 session expiry cleanup, sign-out (`tsx --test` with deterministic adapter/fetch doubles), plus real built Next.js pages at `1440px`/`390px` in headless Chrome.
- **Still requires live AWS Cognito & API provisioning:** Configuring real `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID` (with Cognito `aws.cognito.signin.user.admin` scope + email verification enabled), provisioned DynamoDB table (`DYNAMODB_TABLE_NAME`), and `WB-P3-T07` API deployment.
- **Not Run:** Manual human visual inspection; Node.js 22 runtime execution (`v24.22.1` locally).

## Immediate Next Task: `WB-P4-T03` — Organization Membership, Invitations & Administrative Approval Flows
1. Implement backend & frontend endpoints/workflows per `API_CONTRACT.md` & `DATA_MODEL.md`:
   - `POST /uploads/presign`, `GET /uploads/:uploadId/download` (<= 5 MB JPEG/PNG/PDF + server `HeadObject` / magic-byte verification)
   - `POST /organisations/applications`, `GET /organisations/applications/me`, `POST /organisations/:orgId/resubmit` (`APPLICANT` onboarding & `/ngo/apply`, `/ngo/application`)
   - `GET /admin/organisations`, `POST /admin/organisations/:orgId/review` (`SUPER_ADMIN` `APPROVE`/`REJECT`/`NEEDS_INFO`/`SUSPEND`, atomically activating first `NGO_ADMIN` membership)
   - Scoped 24h invitations (`POST /memberships/invitations`, `GET /memberships/invitations`, `POST /memberships/invitations/accept` verifying `GetUser` `email_verified=true` match) + `/invitations/accept` & role/org switcher (`/workspaces`)
   - Volunteer applications (`POST /volunteer-applications`, `GET /volunteer-applications`, `review`, `GET /memberships`, `POST /memberships/:membershipId/status`).
