# WarmBridge — Every Blanket Counts

**A winter-relief platform that makes every blanket donation traceable, from the first pledge to a verified shelter handover.**

Winter relief often depends on scattered messages, spreadsheets and manual coordination. Donors may struggle to find nearby collection centres, shelters may have difficulty communicating their needs, and NGOs can lose visibility into stock and delivery status.

WarmBridge connects these people through one coordinated workflow. It brings physical donations, inventory, shelter requests, volunteer logistics and delivery verification into a shared application, so each participant can see the information they need and act with confidence.

## Live Demo

**[Explore WarmBridge](https://warmbridge-weld.vercel.app)** · [Meet the team](https://warmbridge-weld.vercel.app/team)

WarmBridge is focused on blanket relief in India. The monetary donation flow uses Razorpay Test Mode for demonstration.

## Key Features

| Feature | What it does |
| --- | --- |
| Blanket donation pledges | Donors pledge blankets and choose an eligible collection centre. Physical receipt and inspection verify the donation before it enters stock. |
| Collection centre inventory | Centre managers record accepted and rejected quantities, walk-in donations and physical handovers. |
| Shelter demand and allocation | Shelters submit blanket requests and NGO admins reserve available stock against approved demand. |
| Volunteer coordination | Approved volunteers find nearby pickup opportunities, claim tasks and transport reserved blankets. |
| Secure delivery confirmation | A shelter manager generates a six-digit, time-limited OTP for the assigned volunteer to verify at delivery. |
| Six-role access control | Cognito authentication and server-side membership and scope checks protect each role's actions. |
| Nearby centre discovery | Approved, active centres with confirmed coordinates are filtered within a 10 km straight-line radius. The server enforces eligibility. |
| Real-time updates | WebSocket invalidations refresh memberships and role-specific notifications. A durable inbox supports unread counts and read status. |
| Optional live GPS tracking | Volunteers can consent to location sharing for an active assignment. Authorized participants can follow recent positions when connectivity and device permissions permit. |
| Financial contributions | Razorpay Test Mode demonstrates monetary donations and signature-verified payment events in a separate financial ledger. |
| User profiles and address search | All six roles can manage their own profiles, private avatars and geocoded addresses using Amazon Location Places V2 autocomplete. |

## Six User Roles

| Role | Responsibility |
| --- | --- |
| **Donor** | Discover nearby centres, pledge blankets, make test-mode monetary contributions and apply for onboarding. |
| **Super Admin** | Review NGO applications, oversee organisations and inspect platform audit activity. |
| **NGO Admin** | Manage an approved NGO, its collection centres and shelters, memberships, volunteer approvals, stock and allocations. |
| **Centre Manager** | Inspect donations, manage stock and confirm physical handover at an assigned centre. |
| **Shelter Manager** | Request blankets, receive allocated deliveries and generate recipient-owned delivery OTPs for an assigned shelter. |
| **Volunteer** | Claim eligible assignments, collect and transport blankets, optionally share location, and verify delivery using the shelter-issued OTP. |

Operational access is scoped to authorized organisations, facilities and assignments. Active specialized accounts have restricted personal donor and onboarding capabilities.

## End-to-End Blanket Delivery Workflow

```mermaid
flowchart TD
    A["Donor pledges blankets"] --> B["Centre inspects physical receipt"]
    B --> C["Accepted blankets enter available stock"]
    D["Shelter requests blankets"] --> E["NGO reviews demand"]
    C --> E
    E --> F["NGO allocates and reserves stock"]
    F --> G["Approved volunteer claims pickup"]
    G --> H["Centre confirms handover"]
    H --> I["Blankets in transit"]
    I --> J["Shelter generates six-digit OTP"]
    J --> K["Assigned volunteer verifies OTP"]
    K --> L["Delivery recorded and stock reconciled"]
```

Conditional DynamoDB transactions and idempotency keys protect stock reservations, pickup claims and delivery completion. The OTP expires after 10 minutes and permits at most five failed attempts. GPS sharing is optional and delivery completion requires OTP verification.

The physical inventory follows the accounting invariant:

```text
acceptedTotal = available + reserved + inTransit + delivered + writtenOff
```

Monetary donations use a separate ledger and do not change blanket inventory.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, Lucide |
| Backend | Express, TypeScript, AWS Lambda (Node.js 22) |
| APIs | Amazon API Gateway HTTP API and WebSocket API |
| Authentication | Amazon Cognito User Pools, JWT verification, scoped role-based access control |
| Persistence | Amazon DynamoDB single-table design, conditional transactions, Streams and TTL |
| Storage | Private Amazon S3 for profile avatars and NGO evidence, with presigned access |
| Geocoding | Amazon Location Service Places V2 |
| Maps | MapLibre GL JS with OpenFreeMap Liberty vector tiles |
| Payments | Razorpay Test Mode with server-side signature and webhook verification |
| Infrastructure and hosting | AWS SAM / CloudFormation, Amazon CloudWatch Logs, Vercel |
| Testing | Vitest, Supertest, Node.js test runner and Chrome DevTools Protocol browser tests |

## High-Level Architecture

```mermaid
flowchart LR
    Web["Next.js frontend · Vercel"]
    Auth["Amazon Cognito"]
    Http["API Gateway HTTP API"]
    Ws["API Gateway WebSocket API"]
    Api["Express HTTP Lambda"]
    Socket["Socket Lambda"]
    Events["Events Lambda"]
    Db[("DynamoDB")]
    S3["Private S3"]
    Places["Amazon Location Places V2"]
    Maps["OpenFreeMap"]
    Pay["Razorpay Test Mode"]

    Web <-->|"Sign-in and tokens"| Auth
    Web <-->|"Authenticated requests"| Http
    Http <--> Api
    Web <-->|"Single-use ticket and invalidations"| Ws
    Ws --> Socket
    Api <--> Db
    Socket <--> Db
    Db -->|"Streams"| Events
    Events -->|"Targeted signals"| Ws
    Api <--> S3
    Api <--> Places
    Web -->|"Vector tiles"| Maps
    Api <--> Pay
    Pay -->|"Signed webhooks"| Http
```

The HTTP API remains authoritative for business operations and protected reads. Stream processing creates durable notifications from committed events, and WebSocket signals tell the browser when to fetch fresh authorized data. This design keeps GPS coordinates and privileged account state out of socket messages.

| Repository path | Purpose |
| --- | --- |
| [apps/web](apps/web) | Public website, profiles and role-specific workspaces |
| [apps/api](apps/api) | Express modules, authorization, repositories and Lambda handlers |
| [infra](infra) | AWS SAM infrastructure template |
| [docs](docs) | Product requirements, architecture, contracts, deployment and QA |
| [design-references](design-references) | WarmBridge desktop/mobile design references |

## Running Locally

### Prerequisites

- Node.js 22 or newer and npm 10 or newer.
- Configured development AWS resources and Razorpay Test Mode settings for end-to-end integration. The public interface can be started locally before these services are configured, while protected operations require valid backend configuration.

From the repository root, install the existing npm workspace dependencies:

```bash
npm install
```

Use the checked-in templates to create local environment files. Configure development resources using your own values and keep the resulting files out of Git.

### Frontend environment

Create `apps/web/.env.local` from [apps/web/.env.example](apps/web/.env.example).

| Variable | Local or deployment value |
| --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:4000` for the local API, or your deployed HTTP API URL |
| `NEXT_PUBLIC_AWS_REGION` | `ap-south-1` |
| `NEXT_PUBLIC_COGNITO_USER_POOL_ID` | Configured Cognito user pool identifier |
| `NEXT_PUBLIC_COGNITO_CLIENT_ID` | Configured Cognito public app client identifier |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Razorpay Test Mode public key ID |
| `NEXT_PUBLIC_WEBSOCKET_URL` | Full deployed WebSocket stage URL for real-time updates, or blank while using REST recovery |

OpenFreeMap Liberty requires no frontend map API key.

### Backend environment

Create `apps/api/.env` from [apps/api/.env.example](apps/api/.env.example).

| Variables | Purpose |
| --- | --- |
| `PORT`, `NODE_ENV`, `APP_ORIGIN`, `AWS_REGION` | Local runtime, permitted frontend origin and AWS region |
| `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` | Cognito identity configuration |
| `DYNAMODB_TABLE_NAME`, `UPLOAD_BUCKET_NAME` | Development database and private upload bucket |
| `LOCATION_PLACES_ENABLED` | Enable the configured Places V2 provider |
| `INVITE_HMAC_SECRET`, `OTP_HMAC_SECRET` | Server-only invitation and delivery verification configuration |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Server-only Test Mode payment integration |

For local development, use port `4000`, origin `http://localhost:3000`, environment `development` and the region of your configured AWS resources. Provide server-only values through your development environment. In the deployed Lambda, runtime secrets are loaded through AWS Systems Manager Parameter Store using `SSM_PARAM_PREFIX`.

### Start the development servers

Run these commands in separate terminals from the repository root:

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Open [http://localhost:3000](http://localhost:3000). The API runs on port `4000` by default.

## Deployment Overview

The [AWS SAM template](infra/template.yaml) defines the Mumbai-region backend, including HTTP API Gateway, Cognito, DynamoDB, private S3, WebSocket routes, stream processing and Lambda permissions. The Express HTTP handler, socket lifecycle handler and event processor are bundled separately.

For deployment, review and deploy the backend changeset first. Preserve existing data and identity resources. Configure the Vercel frontend using the matching HTTP API, Cognito configuration, Test Mode key ID and `WebSocketUrl` stack output, then rebuild the frontend. The realtime rollout also requires confirming locations for legacy facilities before they can appear in nearby discovery.

See the [AWS runbook](docs/AWS_RUNBOOK.md), [deployment guide](docs/DEPLOYMENT.md) and [realtime operating guide](docs/REALTIME.md) for configuration, rollout, cost controls and live acceptance checks.

## Testing and Limitations

The root workspace exposes the following quality checks:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

| Most recent recorded verification | Result |
| --- | --- |
| Backend API tests (map-provider hotfix) | 88/88 passed |
| Frontend tests (final Team page change) | 40 passed, 1 existing long-running browser journey timed out |
| Frontend TypeScript, lint and production build | Passed |
| Team page browser checks | Passed at 1440px and 390px |
| AWS SAM validation and build (map-provider hotfix) | Passed for all three handlers |

The preceding map-provider hotfix passed all 129 automated tests. The latest frontend run had the timeout noted above. See [project progress](docs/PROGRESS.md) and the [test plan](docs/TEST_PLAN.md) for the recorded results.

Important limitations:

- The project focuses on physical blanket relief. Razorpay operates in Test Mode, so demonstration contributions represent test transactions.
- Nearby eligibility is measured by straight-line distance. Existing facilities need confirmed coordinates before appearing in discovery.
- GPS requires explicit consent, a supported device, fresh readings and connectivity. Permission denial, closed or suspended tabs, and poor networks can interrupt sharing. Stale positions are aged out.
- Socket connections and stream delivery are best effort, with bounded retries, recipient limits and REST recovery. Durable notifications help users recover missed updates, but a failed event-processing retry sequence can lose an alert.
- Local browser tests simulate GPS and socket events. Production deployment parity, actual map tiles and field GPS tracking require real-device acceptance testing.

## Meet the Team

WarmBridge is a collaboration between two creators with a shared mission. Both jointly handled product planning, workflow decisions, feature design, AI-assisted implementation direction, testing, debugging and deployment.

| <img src="apps/web/public/team/avinash.webp" width="160" alt="Avinash Kumar Sharma"> | <img src="apps/web/public/team/prajwal.webp" width="160" alt="Prajwal"> |
| :---: | :---: |
| **Avinash Kumar Sharma** | **Prajwal** |
| Full-Stack Developer (Java & React) & AI Engineer | Full-Stack Developer & AI Engineer |
| [GitHub](https://github.com/Avinash-tech07) · [LinkedIn](https://www.linkedin.com/in/avinashkumarsharmaa/) | [GitHub](https://github.com/Prajwal-dev-dsa) · [LinkedIn](https://www.linkedin.com/in/prajwald01/) |

[Visit the WarmBridge Team page](https://warmbridge-weld.vercel.app/team) to read their bios and shared journey.

## AI-assisted Development Acknowledgement

WarmBridge was developed with AI assistance using **Google Antigravity** and **OpenAI Codex**. Both creators guided implementation, made project decisions, reviewed and tested the results, debugged issues and collaborated on deployment.

The project reflects their shared direction and effort to make every blanket count.
