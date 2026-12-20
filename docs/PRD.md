# Product requirements
**Approved Phase 1 baseline (17 Dec 2026, WB-P1-T04).** Winter relief currently relies on disconnected handovers, spreadsheets and messages. WarmBridge connects donors, collection centres, NGOs, shelters and volunteers through traceable physical distribution.

## Users and outcomes
One personal account with scoped memberships. Donor pledges or contributes test money; centre manager logs pledge/walk-in and accepts usable stock; shelter manager requests goods and generates the delivery code; NGO admin manages centres/shelters, invitations, volunteer approval and allocation; platform Super Admin reviews NGOs (trusted bootstrap only).

## Functional requirements and acceptance
- Identity: registration/login; server-side profile sync via Cognito `GetUser` (`aws.cognito.signin.user.admin` scope); active role/organisation switching; pending NGO only sees application status for that NGO.
- NGO onboarding: application with basic private evidence (max 5 MB, JPEG/PNG/PDF), admin review (`APPROVE`/`REJECT`/`NEEDS_INFO`) and resubmission; first `NGO_ADMIN` membership activated only by platform approval.
- Operations: NGO creates centre and shelter, invites managers to specific scopes (24h expiring token, verified email match); volunteer applies/invited and is approved before claim.
- Donation: pledge never affects inventory; physical receipt and accepted/rejected quantities, including walk-in; ledger records accepted stock only.
- Request: shelter requests category/quantity (blankets primary MVP category); NGO reviews and allocates available stock atomically; remaining demand visible.
- Delivery: only one eligible volunteer claims task (2h claim expiry before pickup); centre confirms handover (`IN_TRANSIT`, never auto-released); assigned volunteer requests a code, shelter manager generates it and volunteer verifies the one-time code (10-min TTL, max 5 attempts); duplicate delivery does not change stock twice.
- Payment: Razorpay Test Mode in INR (`organisationId`-attributed), server signature/webhook verification, separate financial ledger; no real money or procurement.
- AWS: real cloud path demonstrated in app and video. Essential operational counts, not advanced analytics.

## Success scenario
10 blankets pledged, 10 inspected, 9 accepted, 1 rejected; request 5, reserve 5, pick up and deliver 5 exactly once; 4 available remain. Test payment leaves stock unchanged. Negative checks in TEST_PLAN.

- Improvement 03 adds role synchronization, scoped notifications, 10 km physical discovery and opt-in live pickup and delivery maps.

## Non-goals
Route optimization, chat, forecasting/AI, native apps, real procurement, real payments, complex KYC or external messaging. Use synthetic demo data.
