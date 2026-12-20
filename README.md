<div align="center">

<!-- WarmBridge logo artwork sourced from the supplied project landing-page design. -->
<img src="assets/warmbridge-logo.svg" width="380" alt="WarmBridge — blue and amber WarmBridge emblem and wordmark" />

<br />

<img src="assets/warmbridge-hero.gif" width="100%" alt="Animated WarmBridge winter-relief banner: Every Blanket Counts, with the project emblem and gentle snowfall" />

<br />

[![Live App](https://img.shields.io/badge/🌐_LIVE_APP-Visit_WarmBridge-22C3A6?style=for-the-badge)](https://warmbridge-weld.vercel.app/)
[![Meet the Team](https://img.shields.io/badge/👥_OUR_TEAM-Meet_the_Creators-FFB25B?style=for-the-badge)](https://warmbridge-weld.vercel.app/team)
[![GitHub](https://img.shields.io/badge/💻_SOURCE-GitHub-5968D8?style=for-the-badge)](https://github.com/Avinash-tech07/WarmBridge)

<br />

![Next.js](https://img.shields.io/badge/Next.js_16-111827?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-149ECA?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-FF9900?style=flat-square&logo=amazonaws&logoColor=white)
![Serverless](https://img.shields.io/badge/Serverless-EE4C2C?style=flat-square&logo=serverless&logoColor=white)
![DynamoDB](https://img.shields.io/badge/DynamoDB-4053D6?style=flat-square&logo=amazondynamodb&logoColor=white)
![Winter Hacks](https://img.shields.io/badge/Winter_Hacks-2026-5B3FD4?style=flat-square)

### 🧣 A blanket is only a donation when it reaches someone.

**WarmBridge** brings donors, NGOs, collection centres, shelters and volunteers together in one accountable winter-relief workflow — from the first pledge to **OTP-verified handover**.

*Built for Winter Hacks 2026 · India-focused · AWS-powered · AI-assisted development*

**Implementation status:** Code-frozen hackathon build · AWS backend deployed and health-checked · Vercel frontend · Razorpay Test Mode · live GPS depends on connectivity

</div>

---
## 🎬 Live Demo & Project Presentation

🚀 **Live Website:** https://warmbridge-weld.vercel.app/

🎥 **YouTube Demo:**[ [Watch WarmBridge — Winter Hacks 2026 Presentation](YOUR_YOUTUBE_VIDEO_URL)](https://youtu.be/X7OZAQrr9fU)

💻 **Source Code:** https://github.com/Avinash-tech07/WarmBridge

👥 **Meet the Team:** https://warmbridge-weld.vercel.app/team
---

## 🧭 Explore this README

| Discover | Understand | Build & verify |
|:--|:--|:--|
| [💡 Problem & solution](#-the-problem-were-solving) | [🏗️ Architecture](#-system-architecture) | [🧑‍💻 Local setup](#-getting-started-locally) |
| [✨ Features](#-what-warmbridge-does) | [🧩 System design](#-system-design-decisions) | [🧪 Testing](#-testing--verification) |
| [👥 User roles](#-six-roles-one-connected-mission) | [🔄 Workflow](#-the-pledge-to-shelter-workflow) | [🚀 Deployment](#-deployment--operations) |
| [📍 Maps & live updates](#-location-real-time-updates--tracking) | [🔐 Security](#-trust-security--privacy) | [❤️ Team & credits](#-meet-the-people-behind-warmbridge) |
| [🧠 Engineering principles](#-design-goals--product-boundaries) | [⛓️ Consistency & failure modes](#-consistency-failure-modes--auditability) | [🩺 Troubleshooting](#-troubleshooting--operational-faq) |
| [📁 Repository layout](#-repository--file-structure) | [🗃️ Data model](#-system-design-decisions) | [🧪 Test results](#-testing--verification) |
| [🎬 Judge demo walkthrough](#-three-minute-judge-demo) | [🗃️ Data & retention](#-data-classification--retention) | [📦 Release checklist](#-safe-release-checklist) |

---

## 💡 The problem we're solving

Winter-relief logistics are more than collecting donations. A donor may promise blankets; a centre must actually receive them; a shelter must communicate demand; someone must deliver the supplies; and the receiving shelter must confirm the handover.

When these steps happen in separate messages, spreadsheets or informal conversations, it becomes harder to answer:

- **What was pledged, and what was physically accepted?**
- **How many verified blankets are available to allocate?**
- **Which shelter needs them, and who is delivering them?**
- **Did the delivery actually reach the destination?**

> [!IMPORTANT]
> **WarmBridge makes an essential distinction:** a *pledge is not inventory*, and a *delivery assignment is not a completed delivery*. Physical inspection and shelter-issued OTP verification close those two gaps. The OTP confirms handover to the shelter, not individual downstream distribution.

### The solution, at a glance

<div align="center">

| 🤝 **Coordinate** | 📦 **Account** | 🔐 **Verify** |
|:--:|:--:|:--:|
| Connect all six roles | Track inspected inventory and allocation | Confirm the final handover with a six-digit OTP |

</div>


---

## 🧠 Design goals & product boundaries

WarmBridge was designed around a **single, measurable kind of accountability**: a blanket that has been promised, physically inspected, allocated, handed over and accepted must have distinguishable states in the system.

| Goal | Design response | Boundary / trade-off |
|:--|:--|:--|
| **Trustworthy stock** | Physically accepted counts feed the inventory ledger | A donor pledge alone never increases available stock |
| **Traceable custody** | Separate centre, volunteer and shelter handoff checkpoints | A task marked *claimed* is not marked *delivered* |
| **Operational privacy** | Backend NGO/facility/task checks and restricted shelter exposure | Public visitors never receive full private shelter records |
| **Low-friction participation** | Location-aware centres, role-based dashboards and concise forms | Physical drop-offs depend on a confirmed local centre |
| **Near-live coordination** | WebSocket push plus persisted notifications and refetch | Network disconnections can delay visual updates |
| **Simple cloud operation** | AWS managed services, SAM and Vercel | Small-scale hackathon architecture; no uptime/SLA guarantee |
| **Honest scope** | Separate Razorpay Test Mode and no invented impact counters | No claim of live payment collection or real-world beneficiary statistics |

### What WarmBridge is — and is not

It is an **India-focused, blankets-first coordination prototype** with real role-aware workflows and a deployed AWS backend. It is **not** a guarantee of physical NGO verification, a public directory of sensitive shelters, a production payment processor, or a substitute for field-level safeguarding and operational oversight.

---

## ✨ What WarmBridge does

| Feature | Experience and purpose |
|:--|:--|
| 🧣 **Blanket pledges** | Donors pledge blankets to an eligible collection centre. |
| ✅ **Centre inspection** | A centre manager verifies received blankets before adding accepted quantities to stock. |
| 📦 **Verified inventory** | NGOs work with accepted inventory instead of unfulfilled promises. |
| 🏠 **Shelter demand** | Shelter managers request blankets based on their operational needs. |
| 🎯 **NGO allocation** | An NGO admin assigns available stock to shelter requests. |
| 🚚 **Volunteer assignments** | Eligible volunteers claim tasks and coordinate pickups/deliveries. |
| 🔐 **Delivery OTP** | The receiving shelter generates a six-digit code; the volunteer submits it to verify delivery to the shelter. |
| 📍 **Nearby centres** | Physical-donation discovery is restricted to eligible centres within **10 km**. |
| 🔔 **Live notifications** | Role-specific event updates, a notification inbox and reconnect-aware synchronization. |
| 🧭 **Consent-based GPS** | Authorized task participants can view optional, scoped volunteer location updates. |
| 🗺️ **Interactive maps** | MapLibre + OpenFreeMap display maps; Amazon Location Places V2 supports address search. |
| 💳 **Monetary contributions** | Separate Razorpay **Test Mode** checkout demonstration. |
| 🪪 **Role-aware profiles** | Profile details, avatar support and geocoded address selection. |
| 🛡️ **Access boundaries** | Six roles with role-specific UI and server-side authorization. |

> [!NOTE]
> Blanket donations use proximity rules; the separate monetary-donation flow is not limited to the same 10 km radius. Razorpay currently operates in **Test Mode**, not live fundraising.

---

## 👥 Six roles, one connected mission

| Role | Responsible for | Critical permission boundary |
|:--|:--|:--|
| 🙌 **Donor** | Profile, blanket pledges and test-mode financial donations | Can manage their own donor activity, not NGO inventory |
| 🏢 **NGO Admin** | Manage an NGO's centres/shelters, stock, requests and allocations | Scoped to their NGO |
| 📥 **Centre Manager** | Receive/inspect blankets and confirm pickup handover | Scoped to their assigned centre |
| 🛏️ **Shelter Manager** | Request supplies, receive deliveries and generate OTPs | Scoped to their assigned shelter |
| 🚴 **Volunteer** | Claim eligible assignments, perform delivery and enter OTP | Scoped to authorized tasks |
| 🛡️ **Super Admin** | Review NGO applications and perform platform administration | Platform-level administration; not a default GPS viewer |

Specialized roles do not inherit the donor's donation capabilities. The backend rechecks membership, role, organization and task context; the interface is **not** the sole security boundary.

### The authorization rule behind every dashboard

A visible menu item is only a convenience. Authorization is checked again by the server for the **authenticated user, active role, organization membership, assigned facility and delivery task**. Switching roles in the UI does not silently grant backend permissions. The donor-facing flows are intentionally isolated from specialized NGO, centre, shelter and volunteer roles.


---

## 🔄 The pledge-to-shelter workflow

```mermaid
flowchart TD
    A([🧣 Donor creates pledge]) --> B[📥 Centre receives blankets]
    B --> C{✅ Physical inspection}
    C -->|Accepted quantity| D[(📦 Verified inventory)]
    C -->|Not accepted| X[⛔ Not added to stock]
    S([🏠 Shelter requests blankets]) --> N[🏢 NGO reviews demand]
    D --> N
    N --> E[🎯 Stock allocated]
    E --> F[🚴 Volunteer claims task]
    F --> G[🤝 Centre confirms pickup handover]
    G --> H[🚚 In transit to shelter]
    H --> I[🔑 Shelter manager generates 6-digit OTP]
    I --> J{🔐 Volunteer enters valid OTP?}
    J -->|Yes| K([💚 Delivery verified / completed])
    J -->|No| L[↩️ Keep delivery unverified]
    L --> J

    classDef sky fill:#DDF4FF,stroke:#168AC2,color:#12394B,stroke-width:2px;
    classDef warm fill:#FFF0D7,stroke:#E69B3B,color:#593A16,stroke-width:2px;
    classDef green fill:#DDF8E8,stroke:#33A76D,color:#12472F,stroke-width:2px;
    classDef danger fill:#FFE4E6,stroke:#E26B78,color:#6B2532,stroke-width:2px;
    class A,S,B,F,G,H sky;
    class C,N,E,I,J warm;
    class D,K green;
    class X,L danger;
```

### What is verified at each checkpoint?

| Checkpoint | Who performs it | What changes |
|:--|:--|:--|
| Pledge creation | Donor | A pending physical donation is recorded; no stock is added |
| Inspection | Centre Manager | Accepted blankets become verified inventory |
| Shelter demand | Shelter Manager | The receiving shelter's need is recorded |
| Allocation | NGO Admin | Available stock is committed to a delivery plan |
| Pickup handover | Centre Manager | Volunteer receives the blankets; assignment moves forward |
| Final OTP | Shelter Manager → Volunteer | Successful OTP verification completes the delivery |

**The shelter-issued OTP — not GPS proximity — confirms receipt by the destination shelter.** This does not independently verify later distribution to individual beneficiaries.


### Critical edge cases

| Scenario | Expected system behavior |
|:--|:--|
| Pledge created but blankets not received | Remains a pledge; available inventory unchanged |
| A centre rejects part of the donated quantity | Only the accepted physical quantity enters available stock |
| Shelter demand exceeds available stock | NGO allocation must respect the stock actually available |
| Two eligible volunteers try to claim the same task | Server-side atomic task locking decides the winner |
| Volunteer task claim expires **before pickup** | The pre-handover claim can expire/recover without declaring the blankets delivered |
| Blankets are already in transit | Stock is not automatically released just because a prior claim timer expires |
| Incorrect, old or reused delivery OTP | Delivery stays unverified; no successful handover is inferred |
| Live GPS drops out | Continue using authoritative task status; do not auto-complete delivery |

> **Invariant:** A valid, recipient-controlled delivery confirmation is the final checkpoint; neither a moving map marker nor an optimistic browser notification replaces it.


---

## 🏗️ System architecture

WarmBridge uses a **serverless event-driven architecture**, with an independently deployed Next.js frontend and AWS backend.

```mermaid
flowchart TB
  USER[👥 Six user roles]

  subgraph EDGE[🌐 Experience layer]
    WEB[Next.js 16 + React\nVercel]
    MAP[MapLibre GL JS\nOpenFreeMap basemap]
  end

  subgraph AUTH[🔐 Identity]
    COG[Amazon Cognito]
  end

  subgraph AWS[☁️ AWS · ap-south-1]
    HTTP[API Gateway\nHTTP API]
    LIVE[API Gateway\nWebSocket API]
    API[Lambda\nExpress + TypeScript]
    SOCKET[Lambda\nSocket lifecycle]
    DB[(DynamoDB\nsingle-table)]
    STREAM[DynamoDB Streams]
    EVENTS[Lambda\nEvent processor]
    FILES[(Amazon S3\nprivate objects)]
    PLACES[Amazon Location\nPlaces V2]
    MGMT[API Gateway\nManagement API]
  end

  PAY[Razorpay\nTest Mode]

  USER --> WEB
  WEB -->|Sign-in / tokens| COG
  WEB -->|Authenticated HTTPS| HTTP
  WEB <-->|Live connection| LIVE
  WEB --> MAP
  HTTP --> API
  LIVE --> SOCKET
  SOCKET <--> DB
  API <--> DB
  API --> FILES
  API --> PLACES
  API --> PAY
  DB --> STREAM
  STREAM --> EVENTS
  EVENTS --> MGMT
  MGMT -->|Push to authorized sockets| LIVE

  classDef ux fill:#DAF2FF,stroke:#228CBF,color:#173F55,stroke-width:2px;
  classDef backend fill:#FEE5C8,stroke:#E09A45,color:#5D3A15,stroke-width:2px;
  classDef data fill:#E2F8EA,stroke:#36A66A,color:#1B5535,stroke-width:2px;
  classDef ext fill:#EEE7FF,stroke:#8066D1,color:#463483,stroke-width:2px;
  class USER,WEB,MAP ux;
  class HTTP,LIVE,API,SOCKET,EVENTS,MGMT backend;
  class DB,STREAM,FILES data;
  class COG,PLACES,PAY ext;
```


### Request path: from browser to committed state

```mermaid
sequenceDiagram
    autonumber
    actor U as Role-specific user
    participant W as Next.js frontend
    participant C as Cognito
    participant G as API Gateway HTTP API
    participant L as Express Lambda
    participant D as DynamoDB
    U->>W: Open protected action
    W->>C: Authenticate / refresh session
    C-->>W: Authenticated session credentials
    W->>G: HTTPS request with access token
    G->>L: Forward API request
    L->>L: Validate identity and role/org/task scope
    alt Authorized and valid transition
       L->>D: Conditional state/ledger operation
       D-->>L: Commit result
       L-->>W: Updated authoritative state
    else Invalid role or state transition
       L-->>W: Reject request without changing inventory
    end
    W-->>U: Display confirmed result
```

### Infrastructure responsibilities

| Layer | Job | Why it matters |
|:--|:--|:--|
| **Vercel / Next.js** | Responsive pages, dashboards, role-aware client experience | Fast iteration without coupling frontend releases to database changes |
| **Cognito** | Identity and signed-in user context | Access tokens are verified by backend authorization logic |
| **API Gateway HTTP + Lambda** | Authenticated commands and read models | Central place for input validation, tenancy and state checks |
| **DynamoDB** | Durable transactional business state | Supply, demand, claim and delivery operations have a common source of truth |
| **Streams + Events Lambda** | Observe data changes and generate authorized notifications | Business operations do not depend on a browser being online |
| **API Gateway WebSocket + Socket Lambda** | Session connectivity and live delivery of selected updates | Fast UI refresh without exposing private messages to all users |
| **S3** | Private profile/evidence file storage | Keeps sensitive files outside public Next.js assets |
| **Amazon Location Places V2** | Address lookup and geocoding | Coordinates required for physical centre proximity rules |
| **MapLibre / OpenFreeMap** | Client-side interactive base map | No AWS Maps browser API key; tile access remains network-dependent |
| **Razorpay Test Mode** | Separate demonstration financial transactions | No real-money processing is claimed |

### Technology stack

| Concern | Technology |
|:--|:--|
| Frontend | **Next.js 16, React, TypeScript** |
| Backend runtime | **Node.js 22, Express, TypeScript, AWS Lambda** |
| HTTP and live transports | **Amazon API Gateway HTTP API + WebSocket API** |
| Authentication | **Amazon Cognito** |
| Operational data | **Amazon DynamoDB** with Streams, TTL and three GSIs |
| Event fanout | **DynamoDB Streams → event-processing Lambda → WebSocket Management API** |
| Files and evidence | **Private Amazon S3 storage** |
| Address search | **Amazon Location Places V2** |
| Map display | **MapLibre GL JS + OpenFreeMap Liberty** (no AWS Maps browser key needed) |
| Payment demonstration | **Razorpay Test Mode** |
| Infrastructure as code | **AWS SAM / CloudFormation** |
| Frontend delivery | **Vercel** |

---

## 📁 Repository & file structure

The project is organized around three architectural areas: the **Next.js experience**, the **Express/Lambda API**, and the **AWS SAM infrastructure**. This is a **high-level orientation tree**, not a guaranteed exhaustive listing of every generated or nested source file; refer to your checkout for exact internal module names.

```text
WarmBridge/
├── README.md                     # Project overview, architecture and setup
├── package.json                  # Workspace scripts / root tooling
├── apps/                         # Application workspaces
│   ├── web/                       # Next.js + React frontend
│   │   ├── public/                # Static images, including team portraits
│   │   │   └── team/              # avinash.webp, prajwal.webp
│   │   └── [application source]    # Routes, dashboards, components, services
│   └── api/                       # TypeScript Express service on Lambda
│       └── [application source]    # Domain logic, RBAC, HTTP, WebSocket handlers
├── infra/
│   └── template.yaml              # AWS SAM / CloudFormation resources
├── docs/
│   ├── ARCHITECTURE.md            # Technical design (if present in checkout)
│   ├── API_CONTRACT.md            # HTTP API contract
│   ├── DATA_MODEL.md              # DynamoDB entity and access patterns
│   ├── SECURITY_AND_RBAC.md       # Authorization design
│   ├── REALTIME.md                # Notifications, sockets, GPS and discovery
│   ├── TEST_PLAN.md               # QA approach
│   ├── PROGRESS.md                # Project milestones
│   └── AI_HANDOFF.md              # Implementation handoff notes
└── assets/                        # README presentation assets (added separately)
    ├── warmbridge-logo.svg        # WarmBridge brand artwork
    └── warmbridge-hero.gif        # Animated README banner
```

> **Path note:** Only the top-level design and documented key entry points are described here. The `[application source]` labels are intentionally not literal file names. Before publishing a strict source tree, cross-check the actual folders using `git ls-files` or `tree` in your local checkout.

### How the source maps to responsibilities

| Where to look | Primary responsibility | Typical change |
|:--|:--|:--|
| Frontend workspace (`apps/web`) | Website, profiles, dashboards, maps, team page, client-side auth and notifications | UI or accessibility improvement |
| Backend workspace (`apps/api`) | Request validation, organization isolation, inventory, tasks, delivery OTPs and socket lifecycle | Business-rule change |
| `infra/template.yaml` | Lambda functions, IAM, API Gateway, DynamoDB, Streams and CloudFormation outputs | AWS infrastructure change |
| `docs/DATA_MODEL.md` | Key patterns, record families and GSI access patterns | Persistence/data-access review |
| `docs/REALTIME.md` | WebSocket tickets, event fanout and location-sharing behavior | Realtime integration review |
| `docs/SECURITY_AND_RBAC.md` | Six roles and access boundaries | Authorization/security review |
| `assets/` | Images displayed on the GitHub README | README-only branding change |

### Development and deployment boundaries

```mermaid
flowchart LR
    FE[🖥️ Frontend workspace] -->|HTTPS + WSS| BE[⚙️ Backend workspace]
    BE -->|deployed by| IAC[☁️ AWS SAM infrastructure]
    FE -->|deployed to| V[Vercel]
    IAC --> AWS[AWS cloud services]
    DOC[📚 Docs and tests] -.-> FE
    DOC -.-> BE
    DOC -.-> IAC
    classDef blue fill:#DDF3FF,stroke:#1685B8,color:#163D5A,stroke-width:2px;
    classDef green fill:#E1FAED,stroke:#32A471,color:#174C35,stroke-width:2px;
    classDef amber fill:#FFF1D6,stroke:#D99B30,color:#5C411C,stroke-width:2px;
    class FE,V blue;
    class BE,IAC,AWS green;
    class DOC amber;
```

---

## 🧩 System design decisions

### 1. Separate pledge, verified stock, allocation and delivery

The business workflow does not treat these as interchangeable states. A pledge can exist before blankets arrive, stock only increases after inspection, allocation assigns verified inventory, and final delivery requires a recipient-owned OTP.

### 2. Single-table DynamoDB design

The backend uses one operational DynamoDB table, three GSIs and TTL for temporary records. Conceptual entity families include:

| Entity / record family | Purpose |
|:--|:--|
| Users, roles, memberships | Identity linkage, permissions and organization boundaries |
| NGOs, centres, shelters | Managed facilities and confirmed operational locations |
| Pledges, inventory, requests | Physical donation supply and demand |
| Allocations, assignments, deliveries | Transfer and verification lifecycle |
| `TICKET#` | Short-lived single-use WebSocket authentication tickets |
| `WS#` | Active WebSocket connection metadata |
| `NOTICE#` | Persistent recipient notifications |
| `READ` | Notification read-watermark state |
| `DISCOVERY` | Temporary volunteer discovery information |
| `GPS#` | Task-scoped recent volunteer position |

This table is an **overview of record families, not a literal key-schema contract**. For the exact partition/sort-key formats and access patterns, consult [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md).

### 3. Durable state, best-effort push

DynamoDB commits are authoritative. Streams can trigger an event Lambda, which persists/targets notifications and pushes them to connected clients. Reconnect and REST refetch paths help clients recover missed live events. **WebSocket delivery is best effort**, not a guarantee that every push reaches a device.

```mermaid
sequenceDiagram
    autonumber
    participant A as Authorized user
    participant H as HTTP API + Lambda
    participant D as DynamoDB
    participant E as Streams + Events Lambda
    participant W as WebSocket API
    participant B as Recipient browser
    A->>H: Perform authorized action
    H->>H: Recheck role, membership and task scope
    H->>D: Commit domain-state change
    D-->>H: Commit acknowledged
    D-->>E: Stream record
    E->>D: Persist/deduplicate targeted notification
    E->>W: Best-effort push to active recipient connection
    W-->>B: Live notification / invalidation
    B->>H: Re-fetch authoritative state when needed
```

### 4. Explicit permissions over client-side assumptions

Access control follows the user, their organization membership, facility assignment and current task. A live message can prompt a role refresh; it cannot grant a role by itself. Tracking viewers are constrained to authorized participants rather than every signed-in account.

### 5. Minimal infrastructure for a hackathon-scale system

There is no EC2 fleet or dedicated Redis server required for the current design. Managed services keep the deployment focused, while Lambda, WebSocket connections, data access and map/network usage still have **real operational and billing considerations**.


---

## ⛓️ Consistency, failure modes & auditability

### Physical-state consistency

- **Source of truth:** committed DynamoDB domain records, rather than a client-side notification or browser-rendered counter.
- **Atomic claims and reservations:** task claiming and stock allocation should not accept two concurrent conflicting winners; the server performs conditional/atomic operations for those transitions.
- **Auditability:** status changes and stock movements are retained as operational records; a pledge, inventory unit and completed handover represent different facts.
- **Organization isolation:** scoped actors operate on records associated with their authorized NGO, centre, shelter or volunteer assignment.

### Real-time consistency

```mermaid
flowchart LR
  A[Authorized action] --> B[(DynamoDB commit)]
  B --> C[DynamoDB Stream]
  C --> D[Events Lambda]
  D --> E[Recipient-specific notice]
  E --> F{Online now?}
  F -->|Yes| G[WebSocket push]
  F -->|No| H[Persisted inbox]
  G --> I[Re-fetch canonical state]
  H --> I
  I --> J[Consistent user-facing screen]
  classDef blue fill:#DBF3FE,stroke:#1977B4,color:#123F5A;
  classDef gold fill:#FFF0D2,stroke:#D59B30,color:#624A14;
  classDef green fill:#E2F7E8,stroke:#2D9A69,color:#1E5236;
  class A,C,G,I blue;
  class B,D,E,F gold;
  class H,J green;
```

The stream/event processor may retry, and **WebSocket fanout is best effort**. Clients must not interpret a missing push as a failed database action. The read API and notification inbox support recovery after a browser reconnect. The system should be treated as **eventually updated in the UI after an authoritative state commit**.

### Failure handling at a glance

| Failure | User-facing consequence | Recovery principle |
|:--|:--|:--|
| Temporary WebSocket disconnect | Live alerts may appear late | Reconnect and fetch unread notices/current task state |
| Slow / unavailable tile network | Base map may remain blank | Preserve centre/task details separately; retry on a stable network |
| Browser denies geolocation | Nearby selection or task GPS cannot use device coordinates | Offer explicit address selection where supported; get consent before sharing |
| Facility missing confirmed coordinates | Centre excluded from 10 km discovery | Authorized NGO manager confirms location; profile address alone is insufficient |
| Invalid OTP | Delivery cannot be marked complete | Verify the code with the receiving shelter through the official flow |
| Lambda / external API issue | Individual action may fail | Check health and service logs; retry safely without manual inventory edits |

---

## 📍 Location, real-time updates & tracking

### Physical donation discovery

1. Donor uses browser location, a saved geocoded profile address or an explicitly selected location.
2. The server checks eligible centres with **confirmed facility coordinates**.
3. Distance is calculated with the Haversine formula; only centres **within 10 km** qualify.
4. The same proximity restriction is checked during physical pledge creation, not merely on the map.

**Legacy centre records may need NGO Admin location confirmation before appearing in nearby discovery.** A user's profile address does not automatically set a collection centre's official location.

### Live updates

- Single-use, short-lived **45-second WebSocket connection tickets**; Cognito access tokens are not placed in WebSocket URLs.
- Targeted notifications for relevant roles and a persistent inbox; notification records have a **30-day retention policy**.
- Role/membership revalidation, cross-tab synchronization and reconnection-aware refresh.
- Live push is **best effort**; REST-backed state remains the source of truth.

### Optional task GPS

Volunteer location sharing requires browser permission and an eligible assignment. Updates are published at bounded intervals (client-side minimum **15 seconds**) and shown only to the relevant authorized manager(s). Visibility follows the pickup/delivery phase and terminates when tracking is no longer authorized.

> [!WARNING]
> Location updates and map tiles depend on browser permission, network conditions, device behavior and accurately confirmed facility locations. **GPS never marks a delivery complete.**

---

## 🔐 Trust, security & privacy

<div align="center">

![Auth](https://img.shields.io/badge/Identity-Cognito-4E6DD1?style=for-the-badge)
![RBAC](https://img.shields.io/badge/Authorization-Scoped_RBAC-16A085?style=for-the-badge)
![OTP](https://img.shields.io/badge/Delivery-Proof_via_OTP-E59E35?style=for-the-badge)
![Files](https://img.shields.io/badge/Storage-Private_S3-894DCD?style=for-the-badge)

</div>

| Control | Design intention |
|:--|:--|
| Authentication | Cognito-backed sign-in and token-based authenticated API usage |
| Authorization | Role, NGO, facility and assignment checks on backend operations |
| Inventory integrity | Inspection and server-side state transitions before inventory/delivery updates |
| OTP verification | Receiving shelter controls the final six-digit code |
| Temporary connections | Short-lived, single-use WebSocket tickets |
| Real-time targeting | Notification routing and GPS audience limited by authorized context |
| Private evidence | Sensitive uploaded files held in private storage, not a public static folder |
| Secret handling | Backend credentials are not intended for `NEXT_PUBLIC_*` environment variables |
| Payment safety | Razorpay **Test Mode** only; no claim of production payment processing |

For implementation specifics, consult [`docs/SECURITY_AND_RBAC.md`](docs/SECURITY_AND_RBAC.md). This is a hackathon build, **not** a claim of a completed external security audit or production certification.


---

## 🗃️ Data classification & retention

This is a **conceptual safety-oriented summary**, not a complete legal privacy policy or a literal table schema. Only fields necessary for a specific operational action should be exposed to each role.

| Data category | Visibility / purpose | Lifecycle notes |
|:--|:--|:--|
| Public project and approved centre information | Visitors/donors can discover eligible centres | Confirmed operational facility locations are required for map discovery |
| User identity, profile and organization membership | Cognito and authorized role-aware API access | Do not expose sensitive identity details in public repository examples |
| Blanket pledges, inspection and allocation records | Authorized donor/NGO/facility context | Durable operational and audit-oriented state |
| Shelter-specific details | Assigned NGO and authorized delivery participants | Do not publish private shelter/recipient information publicly |
| WebSocket tickets | Short-lived session bootstrap | **Single use, approximately 45 seconds**; never put Cognito tokens into socket URLs |
| WebSocket connections | Live session routing and authorization context | Temporary; disconnect/staleness cleanup must be considered |
| Role-targeted notification records | Recipient inbox and live updates | Designed around **30-day TTL** for notices |
| Volunteer task location | Only authorized centre/shelter/NGO task viewers | Voluntary, bounded updates; not a public tracking feed |
| Uploaded avatar/evidence | Protected private-file access | Stored privately in S3 rather than public build assets |
| Financial test transactions | Razorpay Test Mode demonstration | Logically separate from physical blanket inventory |

**Security note:** Actual retention, consent notices and operational access policies must be reviewed before adapting this hackathon system for real-world deployment.

---

## 🧑‍💻 Getting started locally

### Prerequisites

- Node.js **22** and npm for the project's JavaScript/TypeScript tooling.
- A compatible development environment with the backend's configured AWS services (or a suitably provisioned test account).
- For infrastructure work only: AWS CLI and AWS SAM CLI with properly scoped credentials.
- Test Cognito configuration, authorized facility data and Razorpay **test** credentials where applicable.

```bash
# Clone the project
git clone https://github.com/Avinash-tech07/WarmBridge.git
cd WarmBridge

# Install dependencies (from the repository root)
npm ci

# Inspect the exact scripts available in this checkout
npm run
```

Start the frontend/backend using the scripts defined by the checked-out `package.json` files; run them against **test** configuration. The exact local startup command depends on the repository's workspace layout and enabled AWS integrations. This README intentionally does not invent an unverified `dev` command.

### Frontend environment variable names

Create the appropriate local frontend environment file according to the app's existing configuration; use **your own non-production values**:

```dotenv
NEXT_PUBLIC_API_BASE_URL=https://<your-http-api-endpoint>
NEXT_PUBLIC_AWS_REGION=ap-south-1
NEXT_PUBLIC_COGNITO_USER_POOL_ID=<your-user-pool-id>
NEXT_PUBLIC_COGNITO_CLIENT_ID=<your-public-app-client-id>
NEXT_PUBLIC_RAZORPAY_KEY_ID=<your-razorpay-test-public-key>
NEXT_PUBLIC_WEBSOCKET_URL=wss://<your-websocket-api-endpoint>
```

**No `NEXT_PUBLIC_MAP_API_KEY` is required.** OpenFreeMap supplies the basemap; Amazon Location Places V2 remains a separate backend integration. Never commit `.env` files, API secrets, Cognito private configuration or AWS credentials.

### Validation commands

The following commands were used during project verification; check workspace scripts for the exact invocation required by your checkout:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

For infrastructure changes, the SAM template is [`infra/template.yaml`](infra/template.yaml). Perform SAM validation/build in a properly configured environment before generating a deployment changeset.

---

## 🚀 Deployment & operations

```mermaid
flowchart LR
   SRC[GitHub main branch] --> V[Vercel production build]
   V --> FRONT[🌐 Next.js website]
   SAM[AWS SAM template] --> CF[CloudFormation changeset]
   CF --> REVIEW{Human review}
   REVIEW -->|Approved| STACK[☁️ AWS serverless stack]
   REVIEW -->|Unexpected replacement| STOP[⛔ Do not execute]
   FRONT -->|HTTPS / WebSocket| STACK

   classDef blue fill:#DFF4FF,stroke:#368FD3,color:#14394F,stroke-width:2px;
   classDef green fill:#E0F8E8,stroke:#2B9B69,color:#174D35,stroke-width:2px;
   classDef amber fill:#FFF0D9,stroke:#D99635,color:#654217,stroke-width:2px;
   classDef red fill:#FFE4E5,stroke:#D86672,color:#6C2431,stroke-width:2px;
   class SRC,V,FRONT blue;
   class SAM,CF,STACK green;
   class REVIEW amber;
   class STOP red;
```

| Component | Deployment approach |
|:--|:--|
| Frontend | GitHub `main` → Vercel production deployment |
| AWS resources | AWS SAM / CloudFormation, region `ap-south-1` |
| Runtime | Lambda-backed HTTP API, WebSocket API and DynamoDB Streams processor |
| Persistence | Existing DynamoDB table and private S3 storage |
| Configuration | Public browser variables on Vercel; backend secrets/config in protected AWS configuration |

**Release discipline:** review a CloudFormation changeset before applying infrastructure changes. In particular, do not approve unexpected replacements/deletions of live DynamoDB, Cognito or S3 resources.

**Verified deployment milestone (20 Dec 2026):** AWS CloudFormation returned `UPDATE_COMPLETE`, and the HTTP API `/health` endpoint responded `200 OK`. This is infrastructure/health evidence, not a substitute for real-device GPS and end-to-end live testing.


### 🩺 Troubleshooting & operational FAQ

<details>
<summary><strong>Why do I see “No collection centres within 10 km” although every profile has the same address?</strong></summary>

A user profile address and an NGO-managed collection centre's **confirmed geocoded location** are separate records. The NGO administrator should verify the centre's actual location. Check that the donor uses the intended saved/selected location rather than an unrelated device GPS fix, and that the centre is eligible and within 10 km.

</details>

<details>
<summary><strong>Why does the map sometimes remain blank?</strong></summary>

The MapLibre/OpenFreeMap basemap requires network access to the public tile service. Slow or unstable internet can delay it. The 10 km rule and inventory authorization are backend concerns, not evidence that a map tile has loaded.

</details>

<details>
<summary><strong>Why does an update only appear after refreshing?</strong></summary>

Confirm that the frontend deployment contains the WebSocket URL, the browser can connect over `wss://`, and the current session is authorized. The platform supports fetching persisted/authoritative data after reconnect; do not assume that every push is delivered instantly.

</details>

<details>
<summary><strong>Does the platform process real monetary donations?</strong></summary>

No. The currently documented flow uses **Razorpay Test Mode**. It should not be represented as live payment collection.

</details>

<details>
<summary><strong>Is running the backend `/health` endpoint enough to declare every feature operational?</strong></summary>

No. It confirms API health at the moment of the check. Live role changes, notification delivery, GPS sharing and end-to-end physical custody still need separate functional/real-device testing.

</details>

<details>
<summary><strong>Where should I report a bug or request clarification?</strong></summary>

Use the repository's GitHub Issues tab, if enabled, and omit credentials, private addresses, OTPs and other personal data from public reports.

</details>


### ✅ Safe release checklist

The following is a **human-reviewed release procedure**, not an instruction to run privileged production updates automatically.

1. **Version control:** review changed files, ensure there are no committed secrets, and confirm expected commits.
2. **Frontend:** run the relevant code checks; prepare `NEXT_PUBLIC_*` browser values in Vercel without putting server credentials there.
3. **Infrastructure:** build and validate the SAM template, generate a CloudFormation changeset, and **inspect all replacements/deletions** before execution.
4. **Protected data:** do not approve unexpected replacements or destructive updates for the existing DynamoDB table, Cognito pool or S3 buckets.
5. **Deploy backend:** verify CloudFormation success and a healthy HTTPS `/health` response.
6. **Publish frontend:** release the matching GitHub branch on Vercel, then verify the deployed commit and environment variables.
7. **Smoke-test roles:** run the pledge → inspection → demand → allocation → pickup → OTP completion path with safe test data.
8. **Check optional live features:** verify notification delivery, nearby centre coordinates and consent-based GPS on suitable connectivity.
9. **Document limitations:** preserve the Razorpay Test Mode and best-effort WebSocket/GPS disclosures.

### Production-readiness gaps

The documented project does not claim SOC 2/ISO certification, independent penetration testing, guaranteed map/network uptime, exhaustive performance testing, real payment activation, NGO operational partnerships, or real-world impact counts. Those require separate evidence, review and field operations beyond this hackathon prototype.

---

## 🧪 Testing & verification

| Checkpoint | Recorded result | Context |
|:--|:--|:--|
| Real-time/maps full automated suite | ✅ **129 / 129 passing** | Feature verification run |
| Targeted infrastructure tests | ✅ **6 / 6 passing** | AWS Maps key removal hotfix |
| Team-page desktop check | ✅ Passed | 1440px viewport |
| Team-page mobile check | ✅ Passed | 390px viewport |
| Team-page typecheck / lint / build | ✅ Passed | Production build produced 59 routes |
| Later frontend suite | ⚠️ **40 passed, 1 browser test timed out** | Timeout is not a pass |
| AWS CloudFormation stack update | ✅ `UPDATE_COMPLETE` | 20 Dec 2026 |
| HTTP API `/health` | ✅ `200 OK` | 20 Dec 2026 |
| Physical GPS under low connectivity | ⚠️ Network dependent | Not a guaranteed test result |

These are **results of specific runs**, not continuously updating CI badges or a claim that all tests pass at every commit.

### Suggested acceptance journey

- [ ] Donor creates a real test pledge at a confirmed nearby centre.
- [ ] Centre Manager inspects and accepts the delivered blankets.
- [ ] Shelter Manager creates demand; NGO Admin allocates verified stock.
- [ ] Volunteer claims the task; Centre Manager confirms handover.
- [ ] Shelter Manager generates the OTP; volunteer completes delivery.
- [ ] The final delivery status and inventory state reconcile correctly.
- [ ] Authorized notification recipients receive/recover task updates.
- [ ] Nearby discovery respects the 10 km boundary.
- [ ] Team page displays both creators' real photos and profile links.


---

## 🎬 Three-minute judge demo

The following walkthrough deliberately focuses on **working, observable state changes**, rather than claiming every network-dependent visualization is flawless.

| Segment | Show | Engineering claim demonstrated |
|:--|:--|:--|
| **0:00–0:20** | Homepage and the winter-relief problem | Clear use case and audience |
| **0:20–0:38** | Six role dashboards | Scoped participation and UX |
| **0:38–1:03** | Donor submits blanket pledge | Pledge record, not yet stock |
| **1:03–1:25** | Centre Manager performs inspection | Physically accepted inventory |
| **1:25–1:50** | Shelter demand + NGO allocation | Demand-to-supply coordination |
| **1:50–2:20** | Volunteer task, centre handover and shelter-issued OTP | Verified custody and delivery completion |
| **2:20–2:35** | Notification inbox and separate Razorpay Test Mode | Live coordination and test payments |
| **2:35–2:53** | CloudFormation stack, Lambda and DynamoDB console overview | Actual AWS integration and deployment |
| **2:53–2:58** | Team page, project tagline and closing | Shared creators and mission |

Record a real verified workflow. Avoid exposing personal addresses, credentials, access tokens or live OTP values in a publicly uploaded video. If a feature is temporarily unavailable because of network conditions, **do not present pre-recorded animation as proof of a real-time feature**.

---

## 🗂️ Engineering documentation

| Document | Covers |
|:--|:--|
| [`docs/REALTIME.md`](docs/REALTIME.md) | Notifications, WebSockets, GPS, nearby discovery and realtime limitations |
| [`docs/SECURITY_AND_RBAC.md`](docs/SECURITY_AND_RBAC.md) | Security boundaries and role access |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | DynamoDB design and entity model |
| [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) | Backend API contracts |
| [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) | QA and acceptance test approach |
| [`infra/template.yaml`](infra/template.yaml) | AWS SAM infrastructure definition |

---

## ❤️ Meet the people behind WarmBridge

<div align="center">

### Two minds. One mission.

**Both creators worked together across ideation, product decisions, workflow design, AI-assisted implementation guidance, testing, debugging and deployment.** No artificial split of feature ownership.

| 🧑‍💻 **Avinash Kumar Sharma** | 🧑‍💻 **Prajwal** |
|:--:|:--:|
| Full-Stack Developer (Java & React) & AI Engineer | Full-Stack Developer & AI Engineer |
| [GitHub](https://github.com/Avinash-tech07) · [LinkedIn](https://www.linkedin.com/in/avinashkumarsharmaa/) | [GitHub](https://github.com/Prajwal-dev-dsa) · [LinkedIn](https://www.linkedin.com/in/prajwald01/) |

[![Meet our Team](https://img.shields.io/badge/MEET_THE_CREATORS-Explore_Team_Page-16A6A3?style=for-the-badge)](https://warmbridge-weld.vercel.app/team)

</div>

### 🤖 How AI was used

The developers jointly shaped and validated the product while using **Google Antigravity** and **OpenAI Codex** to assist with implementation. Human work included the vision, requirements, decisions, debugging, acceptance testing and deployment. This acknowledgement does **not** claim that both developers manually authored every source-code line.

---

## 🌨️ About this project

WarmBridge was developed as a **Winter Hacks 2026 hackathon project**, demonstrating accountable winter-relief coordination with an AWS serverless stack. It is not a claim of verified real-world donation volumes, commercial deployment, independent security certification or production payment readiness.

**Future operational readiness** would require additional nonprofit onboarding, production payments, privacy review, scale/load testing, monitoring and field testing under real connectivity conditions.

---

<div align="center">

### 🧣 WarmBridge — Every Blanket Counts.

*Built with shared effort, thoughtful verification and a commitment to make winter relief more accountable.*

[**🌐 Live app**](https://warmbridge-weld.vercel.app/) · [**👥 Team**](https://warmbridge-weld.vercel.app/team) · [**💻 Repository**](https://github.com/Avinash-tech07/WarmBridge)

💙 **From a kind intention to a verified handover.**

</div>
