import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const CHROME_PATH =
  process.env.CHROME_BIN ??
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const API_PORT = 4029;
const WEB_PORT = 3029;
const CDP_PORT = 9239;
const CLIENT_ID = "testclient123";
const POOL_ID = "ap-south-1_TestPool1";

function makeJwt(payload: Record<string, unknown>): string {
  const h = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString(
    "base64url"
  );
  const b = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${h}.${b}.sig`;
}

async function waitForHttp(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      // Retry until ready.
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  private readonly ws: WebSocket;
  private id = 0;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  private readonly ready: Promise<void>;

  constructor(wsUrl: string) {
    this.ws = new WebSocket(wsUrl);
    this.ready = new Promise<void>((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error("CDP WebSocket error"));
    });
    this.ws.onmessage = (evt) => {
      const msg = JSON.parse(String(evt.data)) as {
        id?: number;
        result?: unknown;
        error?: { message?: string };
      };
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message ?? "CDP error"));
        else entry.resolve(msg.result);
      }
    };
  }

  async send(method: string, params: Record<string, unknown> = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalExpr<T>(expression: string): Promise<T> {
    const res = (await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true
    })) as {
      exceptionDetails?: { text?: string };
      result?: { value?: T };
    };
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text ?? "Browser eval failed");
    }
    return res.result?.value as T;
  }

  async waitForText(expected: string, timeoutMs = 25_000) {
    const start = Date.now();
    let lastState = { href: "", h1: "", body: "" };
    while (Date.now() - start < timeoutMs) {
      lastState = await this.evalExpr<{
        href: string;
        h1: string;
        body: string;
      }>(
        `({ href: location.href, h1: document.querySelector("h1")?.textContent || "", body: document.body?.innerText || "" })`
      );
      if (
        lastState.h1.includes(expected) ||
        lastState.body.includes(expected)
      ) {
        return lastState;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(
      `Timed out waiting for "${expected}" at ${lastState.href} (h1="${lastState.h1}", body="${lastState.body.slice(0, 400).replace(/\s+/g, " ")}")`
    );
  }

  close(): void {
    this.ws.close();
  }
}

test(
  "real browser session persists across deep links, hard reload, manual URL navigation, and back/forward with role isolation",
  { timeout: 240_000 },
  async (t) => {
    if (!fs.existsSync(CHROME_PATH)) {
      t.skip(`Headless Chrome not found at ${CHROME_PATH}`);
      return;
    }

    const accessJwt = makeJwt({
      sub: "user-ngo-1",
      token_use: "access",
      client_id: CLIENT_ID,
      scope: "aws.cognito.signin.user.admin",
      exp: Math.floor(Date.now() / 1000) + 3600
    });
    const idJwt = makeJwt({
      sub: "user-ngo-1",
      token_use: "id",
      email: "ngo@example.org",
      exp: Math.floor(Date.now() / 1000) + 3600
    });

    let currentMemberships: Array<Record<string, string>> = [];
    let currentUser = {
      userId: "user-ngo-1",
      email: "ngo@example.org",
      name: "Pet Foundation Admin"
    };
    let journey="AVAILABLE", activated=false;
    let gps:unknown;
    let otpTaskStatus: "IN_TRANSIT" | "DELIVERED" = "IN_TRANSIT";
    let otpFlowStatus: "NONE" | "REQUESTED" | "ACTIVE" | "VERIFIED" = "NONE";
    let otpRequestedAt: string | undefined;
    let otpIssuedAt: string | undefined;
    let otpExpiresAt: string | undefined;
    let otpVerifiedAt: string | undefined;
    const expectedOtp = "583921";

    const TINY_PNG_BASE64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    const TINY_PNG_BUF = Buffer.from(TINY_PNG_BASE64, "base64");

    interface MockProfileState {
      userId: string;
      email: string;
      emailVerified: true;
      name: string;
      phone: string | null;
      phoneVerified: boolean;
      hasAvatar: boolean;
      avatarUrl: string | null;
      avatarExpiresAt: string | null;
      address: Record<string, unknown> | null;
      version: number;
      createdAt: string;
      updatedAt: string;
    }

    const mockProfiles = new Map<string, MockProfileState>();
    const pendingAvatars = new Map<string, string>();
    const getOrInitMockProfile = (u: {
      userId: string;
      email: string;
      name: string;
    }): MockProfileState => {
      const existing = mockProfiles.get(u.userId);
      if (existing) return existing;
      const created: MockProfileState = {
        userId: u.userId,
        email: u.email,
        emailVerified: true,
        name: u.name,
        phone: null,
        phoneVerified: false,
        hasAvatar: false,
        avatarUrl: null,
        avatarExpiresAt: null,
        address: null,
        version: 1,
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z"
      };
      mockProfiles.set(u.userId, created);
      return created;
    };

    const serializeProfilePayload = (p: MockProfileState) => ({
      user: {
        userId: p.userId,
        email: p.email,
        emailVerified: p.emailVerified,
        name: p.name,
        phone: p.phone,
        phoneVerified: p.phoneVerified,
        hasAvatar: p.hasAvatar,
        address: p.address,
        version: p.version,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt
      },
      avatarUrl: p.avatarUrl,
      avatarExpiresAt: p.avatarExpiresAt
    });

    const apiServer = http.createServer((req, res) => {
      res.setHeader(
        "Access-Control-Allow-Origin",
        `http://localhost:${WEB_PORT}`
      );
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type,Authorization,X-Organisation-Id,Idempotency-Key,X-Request-Id"
      );
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET,POST,PUT,PATCH,DELETE,OPTIONS"
      );
      res.setHeader("X-Request-Id", "req-browser-e2e");

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const rawBody = Buffer.concat(chunks).toString("utf8");
        const url = req.url ?? "/";
        res.setHeader("Content-Type", "application/json");
        if (url.startsWith("/health")) {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: { status: "ok", timestamp: new Date().toISOString() }
            })
          );
          return;
        }
        if (url.startsWith("/mock-avatar.png")) {
          res.writeHead(200, { "Content-Type": "image/png" });
          res.end(TINY_PNG_BUF);
          return;
        }
        if (url.startsWith("/avatar-put/") && req.method === "PUT") {
          res.writeHead(200);
          res.end();
          return;
        }
        if (url.startsWith("/auth/profile-sync")) {
          const p = getOrInitMockProfile(currentUser);
          res.writeHead(200);
          res.end(JSON.stringify({ data: serializeProfilePayload(p) }));
          return;
        }
        if (url === "/me/profile" && req.method === "GET") {
          const p = getOrInitMockProfile(currentUser);
          res.writeHead(200);
          res.end(JSON.stringify({ data: serializeProfilePayload(p) }));
          return;
        }
        if (url === "/me/profile" && req.method === "PATCH") {
          const p = getOrInitMockProfile(currentUser);
          const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
          if (typeof body.name === "string" && body.name.trim()) {
            p.name = body.name.trim();
          }
          if ("phone" in body) {
            p.phone = typeof body.phone === "string" ? body.phone : null;
            p.phoneVerified = false;
          }
          if ("address" in body) {
            p.address =
              body.address && typeof body.address === "object"
                ? (body.address as Record<string, unknown>)
                : null;
          }
          p.version += 1;
          p.updatedAt = new Date().toISOString();
          res.writeHead(200);
          res.end(JSON.stringify({ data: serializeProfilePayload(p) }));
          return;
        }
        if (url === "/me/avatar/presign" && req.method === "POST") {
          const uploadId = `up_e2e_${Date.now()}`;
          pendingAvatars.set(uploadId, currentUser.userId);
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                uploadId,
                s3Key: `profile-avatars/${currentUser.userId}/${uploadId}.png`,
                uploadUrl: `http://127.0.0.1:${API_PORT}/avatar-put/${uploadId}`,
                expiresAt: new Date(Date.now() + 120_000).toISOString()
              }
            })
          );
          return;
        }
        if (url === "/me/avatar/confirm" && req.method === "POST") {
          const body = rawBody ? (JSON.parse(rawBody) as { uploadId?: string }) : {};
          const p = getOrInitMockProfile(currentUser);
          if (!body.uploadId || !pendingAvatars.has(body.uploadId)) {
            res.writeHead(400);
            res.end(
              JSON.stringify({
                error: { code: "VALIDATION_ERROR", message: "Unknown uploadId" }
              })
            );
            return;
          }
          p.hasAvatar = true;
          p.version += 1;
          p.avatarUrl = `http://127.0.0.1:${API_PORT}/mock-avatar.png?v=${p.version}`;
          p.avatarExpiresAt = new Date(Date.now() + 120_000).toISOString();
          p.updatedAt = new Date().toISOString();
          res.writeHead(200);
          res.end(JSON.stringify({ data: serializeProfilePayload(p) }));
          return;
        }
        if (url === "/me/avatar" && req.method === "DELETE") {
          const p = getOrInitMockProfile(currentUser);
          p.hasAvatar = false;
          p.avatarUrl = null;
          p.avatarExpiresAt = null;
          p.version += 1;
          p.updatedAt = new Date().toISOString();
          res.writeHead(200);
          res.end(JSON.stringify({ data: serializeProfilePayload(p) }));
          return;
        }
        if (url.startsWith("/locations/suggestions")) {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                items: [
                  {
                    placeId: "place_e2e_bandra",
                    label: "14 Pali Hill, Bandra West, Mumbai 400050, Maharashtra, India",
                    secondaryText: "Bandra West, Mumbai, Maharashtra, 400050",
                    placeType: "PointAddress",
                    validationPreview: "PROVIDER_MATCHED"
                  }
                ]
              }
            })
          );
          return;
        }
        if (url === "/locations/resolve" && req.method === "POST") {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                address: {
                  formattedAddress:
                    "14 Pali Hill, Bandra West, Mumbai 400050, Maharashtra, India",
                  addressLine1: "14 Pali Hill",
                  locality: "Bandra West",
                  city: "Mumbai",
                  district: "Mumbai Suburban",
                  state: "Maharashtra",
                  postalCode: "400050",
                  countryCode: "IN",
                  latitude: 19.0644,
                  longitude: 72.8271,
                  provider: "AWS_LOCATION_PLACES_V2",
                  providerPlaceId: "place_e2e_bandra",
                  validationStatus: "PROVIDER_MATCHED",
                  accuracy: "EXACT_OR_STREET",
                  geocodedAt: "2026-12-20T10:00:00.000Z"
                },
                placeType: "PointAddress",
                placeProofToken: "e2e-place-proof-token"
              }
            })
          );
          return;
        }
        const ok=(data:unknown)=>{res.writeHead(200);res.end(JSON.stringify({data}))};
        const location={latitude:19.07,longitude:72.87,validationStatus:"PROVIDER_MATCHED",formattedAddress:"Synthetic hub"};
        const centre={name:"Nearby Test Hub",address:"Synthetic hub",location,centreId:"centre-1",organisationId:"org_pet_1",organisationName:"Test NGO",distanceKm:0.42};
        const task={taskId:"task-otp-1",quantity:5,category:"blankets",requestId:"request",allocationId:"alloc",organisationId:"org_pet_1",centreId:"centre-1",centreName:centre.name,shelterName:"North Shelter",shelterId:"shelter-1",volunteerId:"user-vol-1",status:journey,centreLocation:location,distanceKm:0.42,createdAt:new Date().toISOString(),claimExpiresAt:new Date(Date.now()+7200000).toISOString()};
        if(url==="/realtime/ticket")return ok({ticket:"cdp-only"});
        if(url==="/notifications")return ok({unread:activated?1:0,items:activated?[{noticeId:"sample",href:"/workspaces",title:"Workspace access",message:"Volunteer active",createdAt:new Date().toISOString()}]:[]});
        if(url==="/centres/nearby")return ok({items:[centre]});
        if(url==="/pickups/discovery")return ok({});
        if(url.startsWith("/pickups?"))return ok({items:[task]});
        if(url==="/pickups/task-otp-1/claim"){journey="CLAIMED";return ok({task:{...task,status:journey}})}
        if(url.startsWith("/inventory?"))return ok({items:[]});
        if(url==="/pickups/task-otp-1/confirm-handover"){
          journey="IN_TRANSIT";return ok({task:{...task,status:journey},balance:{reserved:0,inTransit:5,available:4,delivered:0}});
        }
        if(url==="/tracking/tasks/task-otp-1/start")return ok({sessionId:"test"});
        if(url==="/tracking/tasks/task-otp-1/location"){gps=JSON.parse(rawBody);return ok({})}
        if(url==="/tracking/tasks/task-otp-1/stop"){gps=undefined;return ok({})}
        if(url==="/tracking/tasks/task-otp-1")return ok({task,centre,shelter:{name:"North Shelter",address:"Test shelter",location:{...location,latitude:19.08}},role:currentMemberships[0]?.role,sharing:!!gps,position:gps,volunteerName:"Test driver"});
        if(url==="/pickups/task-otp-1"&&journey==="CLAIMED")return ok({task});
        if (url.startsWith("/me/memberships")) {
          res.writeHead(200);
          res.end(JSON.stringify({ data: { items: currentMemberships } }));
          return;
        }
        if (url === "/pickups/task-otp-1") {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                task: {
                  taskId: "task-otp-1",
                  organisationId: "org_pet_1",
                  allocationId: "alloc-otp-1",
                  requestId: "req-otp-1",
                  centreId: "centre-1",
                  centreName: "Central Blanket Hub",
                  shelterId: "shelter-1",
                  shelterName: "North Shelter",
                  category: "blankets",
                  quantity: 5,
                  volunteerId: "user-vol-1",
                  status: otpTaskStatus,
                  deliveredAt: otpVerifiedAt,
                  createdAt: "2026-12-19T09:00:00.000Z",
                  updatedAt: "2026-12-19T10:00:00.000Z"
                }
              }
            })
          );
          return;
        }
        if (url === "/deliveries/task-otp-1/otp-status") {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                taskId: "task-otp-1",
                otpStatus: otpFlowStatus,
                requestedBy: otpRequestedAt ? "user-vol-1" : undefined,
                requestedAt: otpRequestedAt,
                issuedAt: otpIssuedAt,
                expiresAt: otpExpiresAt,
                attemptCount: 0,
                maxAttempts: 5,
                verifiedAt: otpVerifiedAt
              }
            })
          );
          return;
        }
        if (url === "/deliveries/task-otp-1/request-otp" && req.method === "POST") {
          otpFlowStatus = "REQUESTED";
          otpRequestedAt = new Date().toISOString();
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                taskId: "task-otp-1",
                status: "REQUESTED",
                requestedBy: "user-vol-1",
                requestedAt: otpRequestedAt
              }
            })
          );
          return;
        }
        if (url === "/deliveries/task-otp-1/generate-otp" && req.method === "POST") {
          otpFlowStatus = "ACTIVE";
          otpIssuedAt = new Date().toISOString();
          otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                taskId: "task-otp-1",
                code: expectedOtp,
                expiresAt: otpExpiresAt,
                regenerated: false
              }
            })
          );
          return;
        }
        if (url === "/deliveries/task-otp-1/verify" && req.method === "POST") {
          const parsed = rawBody ? (JSON.parse(rawBody) as { otp?: string }) : {};
          if (parsed.otp !== expectedOtp) {
            res.writeHead(400);
            res.end(
              JSON.stringify({
                error: {
                  code: "OTP_INVALID",
                  message: "Incorrect verification code. 4 attempt(s) remaining.",
                  requestId: "req-otp-bad"
                }
              })
            );
            return;
          }
          otpFlowStatus = "VERIFIED";
          journey="DELIVERED";gps=undefined;
          otpTaskStatus = "DELIVERED";
          otpVerifiedAt = new Date().toISOString();
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                task: {
                  taskId: "task-otp-1",
                  organisationId: "org_pet_1",
                  allocationId: "alloc-otp-1",
                  requestId: "req-otp-1",
                  centreId: "centre-1",
                  centreName: "Central Blanket Hub",
                  shelterId: "shelter-1",
                  shelterName: "North Shelter",
                  category: "blankets",
                  quantity: 5,
                  volunteerId: "user-vol-1",
                  status: "DELIVERED",
                  deliveredAt: otpVerifiedAt,
                  createdAt: "2026-12-19T09:00:00.000Z",
                  updatedAt: otpVerifiedAt
                },
                allocation: { allocationId: "alloc-otp-1", status: "DELIVERED" },
                request: {
                  requestId: "req-otp-1",
                  fulfilledQty: 5,
                  status: "FULFILLED"
                },
                balance: {
                  available: 4,
                  reserved: 0,
                  inTransit: 0,
                  delivered: 5,
                  writtenOff: 0,
                  acceptedTotal: 9,
                  version: 3
                }
              }
            })
          );
          return;
        }
        if (url.startsWith("/inventory/balances")) {
          res.writeHead(200);
          res.end(JSON.stringify({ data: { balances: [] } }));
          return;
        }
        res.writeHead(200);
        res.end(JSON.stringify({ data: { items: [], nextCursor: null } }));
      });
    });

    await new Promise<void>((resolve) =>
      apiServer.listen(API_PORT, "127.0.0.1", resolve)
    );

    const webRoot = path.resolve(import.meta.dirname, "..");
    const webProc = spawn(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["run", "dev", "--", "-p", String(WEB_PORT)],
      {
        cwd: webRoot,
        env: {
          ...process.env,
          NEXT_PUBLIC_WEBSOCKET_URL:"ws://localhost:4029/realtime",
          NEXT_PUBLIC_API_BASE_URL: `http://localhost:${API_PORT}`,
          NEXT_PUBLIC_AWS_REGION: "ap-south-1",
          NEXT_PUBLIC_COGNITO_USER_POOL_ID: POOL_ID,
          NEXT_PUBLIC_COGNITO_CLIENT_ID: CLIENT_ID
        },
        shell: process.platform === "win32",
        stdio: "ignore"
      }
    );

    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-e2e-"));
    const chromeProc = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        "--disable-gpu",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        "--window-size=1440,900",
        "about:blank"
      ],
      { stdio: "ignore" }
    );

    try {
      await waitForHttp(`http://localhost:${WEB_PORT}/login`, 60_000);
      await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20_000);

      const targets = (await (
        await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)
      ).json()) as Array<{ type?: string; webSocketDebuggerUrl: string }>;
      const pageTarget =
        targets.find((target) => target.type === "page") ?? targets[0]!;
      const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
      await cdp.send("Page.enable");
      // Keep the browser regression deterministic without requesting public tiles.
      await cdp.send("Network.enable");
      await cdp.send("Network.setBlockedURLs", { urls: ["https://tiles.openfreemap.org/*"] });
      // Simulated socket and GPS only in the isolated CDP test browser.
      await cdp.send("Page.addScriptToEvaluateOnNewDocument",{source:`
        const NativeSocket=window.WebSocket;
        window.WebSocket=class {
          constructor(url,...args){
            if(!String(url).startsWith("ws://localhost:4029/realtime"))return new NativeSocket(url,...args);
            window.testSocket=this;this.readyState=1;setTimeout(()=>this.onopen?.(),5);
          }
          send(){} close(){this.readyState=3;this.onclose?.()}
        };
        const pos=()=>({coords:{latitude:19.07,longitude:72.87,accuracy:8},timestamp:Date.now()});
        Object.defineProperty(navigator,"geolocation",{value:{
          getCurrentPosition(cb){cb(pos())},watchPosition(cb){cb(pos());return 1},clearWatch(){}
        }});
      `});
      const emit=async (type:string)=>cdp.evalExpr(`window.testSocket.onmessage({data:JSON.stringify({type:${JSON.stringify(type)}})})`);
      const click=async(text:string)=>cdp.evalExpr(`Array.from(document.querySelectorAll("button")).find(b=>b.innerText.includes(${JSON.stringify(text)})).click()`);
      const responsive=async()=>{
        for(const width of [390,1440]){
          await cdp.send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width===390});
          await new Promise(resolve=>setTimeout(resolve,120));
          assert.equal(await cdp.evalExpr<boolean>("document.documentElement.scrollWidth>window.innerWidth"),false,"Overflow at "+width+" on "+await cdp.evalExpr("location.pathname"));
        }
      };
      await cdp.send("Runtime.enable");

      // Seed authenticated Cognito localStorage state on origin
      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/` });
      await new Promise((r) => setTimeout(r, 1200));
      await cdp.evalExpr(`(() => {
        const prefix = "CognitoIdentityServiceProvider.${CLIENT_ID}";
        localStorage.setItem(prefix + ".LastAuthUser", "user-ngo-1");
        localStorage.setItem(prefix + ".user-ngo-1.accessToken", ${JSON.stringify(accessJwt)});
        localStorage.setItem(prefix + ".user-ngo-1.idToken", ${JSON.stringify(idJwt)});
        localStorage.setItem(prefix + ".user-ngo-1.refreshToken", "dummy-refresh-token");
      })()`);

      // Multi-role SUPER_ADMIN + NGO_ADMIN checks
      currentMemberships = [
        {
          membershipId: "m_super",
          organisationId: "PLATFORM",
          userId: "user-ngo-1",
          role: "SUPER_ADMIN",
          scopeType: "PLATFORM",
          scopeId: "PLATFORM",
          status: "ACTIVE",
          createdAt: "2026-12-19T00:00:00.000Z",
          updatedAt: "2026-12-19T00:00:00.000Z"
        },
        {
          membershipId: "m_ngo",
          organisationId: "org_pet_1",
          userId: "user-ngo-1",
          role: "NGO_ADMIN",
          scopeType: "ORGANISATION",
          scopeId: "ORGANISATION",
          status: "ACTIVE",
          createdAt: "2026-12-19T00:00:00.000Z",
          updatedAt: "2026-12-19T00:00:00.000Z"
        }
      ];

      // Deep link + hard reload on /admin
      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/admin`
      });
      let view = await cdp.waitForText("Platform Governance Overview");
      assert.equal(view.href, `http://localhost:${WEB_PORT}/admin`);
      assert.ok(view.h1.includes("Platform Governance Overview"));

      await cdp.send("Page.reload", { ignoreCache: true });
      view = await cdp.waitForText("Platform Governance Overview");
      assert.equal(view.href, `http://localhost:${WEB_PORT}/admin`);

      // Manual URL navigation to /ngo/overview + zero donor links in NGO sidebar + hard reload
      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/ngo/overview?orgId=org_pet_1`
      });
      view = await cdp.waitForText("NGO Operations Overview");
      assert.ok(view.h1.includes("NGO Operations Overview"));
      const ngoHrefs = await cdp.evalExpr<string[]>(
        `Array.from(document.querySelectorAll('nav[aria-label="NGO Admin navigation"] a')).map((a) => a.getAttribute('href') || '')`
      );
      assert.ok(ngoHrefs.includes("/ngo/centres?orgId=org_pet_1"));
      assert.equal(
        ngoHrefs.some((href) => href.startsWith("/donor")),
        false
      );

      await cdp.send("Page.reload", { ignoreCache: true });
      view = await cdp.waitForText("NGO Operations Overview");
      assert.ok(view.h1.includes("NGO Operations Overview"));

      // Navigate to /ngo/centres then browser Back & Forward
      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/ngo/centres?orgId=org_pet_1`
      });
      view = await cdp.waitForText("Collection Centres");
      assert.ok(view.h1.includes("Collection Centres"));

      await cdp.evalExpr(`history.back()`);
      view = await cdp.waitForText("NGO Operations Overview");
      assert.ok(view.href.includes("/ngo/overview"));

      await cdp.evalExpr(`history.forward()`);
      view = await cdp.waitForText("Collection Centres");
      assert.ok(view.href.includes("/ngo/centres"));

      // Authenticated public home header retains Dashboard / Workspaces
      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/` });
      view = await cdp.waitForText("Dashboard");
      assert.ok(view.body.includes("Workspaces"));

      // Donor-only role boundary blocks /admin and /ngo/overview
      currentMemberships = [];
      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/admin`
      });
      view = await cdp.waitForText("Super Admin access required");
      assert.ok(view.body.includes("Super Admin access required"));

      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/ngo/overview`
      });
      view = await cdp.waitForText("NGO Admin Membership Required");
      assert.ok(view.body.includes("NGO Admin Membership Required"));

      // Two-user Recipient-Owned Delivery OTP E2E + responsive (1440px / 390px) checks:
      // 1. Assigned Volunteer arrives & requests OTP (never receives OTP code)
      const volAccessJwt = makeJwt({
        sub: "user-vol-1",
        token_use: "access",
        client_id: CLIENT_ID,
        scope: "aws.cognito.signin.user.admin",
        exp: Math.floor(Date.now() / 1000) + 3600
      });
      const volIdJwt = makeJwt({
        sub: "user-vol-1",
        token_use: "id",
        email: "vol@example.org",
        exp: Math.floor(Date.now() / 1000) + 3600
      });
      currentUser = {
        userId: "user-vol-1",
        email: "vol@example.org",
        name: "Asha Volunteer"
      };
      currentMemberships = [
        {
          membershipId: "m_vol",
          organisationId: "org_pet_1",
          userId: "user-vol-1",
          role: "VOLUNTEER",
          scopeType: "ORGANISATION",
          scopeId: "ORGANISATION",
          status: "ACTIVE",
          createdAt: "2026-12-19T00:00:00.000Z",
          updatedAt: "2026-12-19T00:00:00.000Z"
        }
      ];
      await cdp.evalExpr(`(() => {
        const prefix = "CognitoIdentityServiceProvider.${CLIENT_ID}";
        localStorage.setItem(prefix + ".LastAuthUser", "user-vol-1");
        localStorage.setItem(prefix + ".user-vol-1.accessToken", ${JSON.stringify(volAccessJwt)});
        localStorage.setItem(prefix + ".user-vol-1.idToken", ${JSON.stringify(volIdJwt)});
        localStorage.setItem(prefix + ".user-vol-1.refreshToken", "dummy-refresh-token");
      })()`);

      const volMembership=currentMemberships;
      const go=async(path:string)=>cdp.send("Page.navigate",{url:"http://localhost:"+WEB_PORT+path});
      await go("/volunteer/pickups?orgId=org_pet_1");
      await cdp.waitForText("Use current location");await click("Use current location");
      await cdp.waitForText("Claim Pickup");await responsive();await click("Claim Pickup");
      await cdp.waitForText("Start live location sharing");await click("Start live location sharing");
      await cdp.waitForText("Live · volunteer");await responsive();
      assert.equal(journey,"CLAIMED");
      currentMemberships=[{...volMembership[0]!,role:"CENTRE_MANAGER",scopeId:"centre-1",scopeType:"CENTRE"}];
      await go("/centre/pickups?orgId=org_pet_1&centreId=centre-1");
      await cdp.waitForText("Live pickup");
      gps={latitude:19.07,longitude:72.87,accuracyMeters:11,observedAt:new Date().toISOString()};
      await emit("tracking.changed");await cdp.waitForText("±11 m");await responsive();
      await go("/centre/handover/task-otp-1?orgId=org_pet_1&centreId=centre-1");
      await cdp.waitForText("Confirm Physical Handover");
      await cdp.evalExpr('document.querySelector("input[type=checkbox]").click()');
      await new Promise(resolve=>setTimeout(resolve,150));
      await click("Confirm Physical Handover");await cdp.waitForText("Handover Recorded");
      assert.equal(journey,"IN_TRANSIT");
      currentMemberships=[{...volMembership[0]!,role:"SHELTER_MANAGER",scopeId:"shelter-1",scopeType:"SHELTER"}];
      gps={latitude:19.08,longitude:72.87,accuracyMeters:12,observedAt:new Date().toISOString()};
      await go("/shelter/deliveries?orgId=org_pet_1&shelterId=shelter-1");
      await cdp.waitForText("±12 m");await responsive();
      currentMemberships=volMembership;
      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/volunteer/otp/task-otp-1?orgId=org_pet_1`
      });
      view = await cdp.waitForText("Request Delivery OTP");
      const volDesktopOverflow = await cdp.evalExpr<boolean>(
        `document.documentElement.scrollWidth > window.innerWidth`
      );
      assert.equal(volDesktopOverflow, false);

      await cdp.evalExpr(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) =>
          (b.textContent || '').includes('Request Delivery OTP')
        );
        if (btn) btn.click();
      })()`);
      view = await cdp.waitForText(
        "OTP requested — Ask Shelter Manager to open their dashboard"
      );
      assert.equal(view.body.includes(expectedOtp), false);

      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true
      });
      const volMobileOverflow = await cdp.evalExpr<boolean>(
        `document.documentElement.scrollWidth > window.innerWidth`
      );
      assert.equal(volMobileOverflow, false);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false
      });

      // 2. Destination Shelter Manager reviews blankets & generates 6-digit OTP
      const smAccessJwt = makeJwt({
        sub: "user-sm-1",
        token_use: "access",
        client_id: CLIENT_ID,
        scope: "aws.cognito.signin.user.admin",
        exp: Math.floor(Date.now() / 1000) + 3600
      });
      const smIdJwt = makeJwt({
        sub: "user-sm-1",
        token_use: "id",
        email: "shelter@example.org",
        exp: Math.floor(Date.now() / 1000) + 3600
      });
      currentUser = {
        userId: "user-sm-1",
        email: "shelter@example.org",
        name: "North Shelter Manager"
      };
      currentMemberships = [
        {
          membershipId: "m_sm",
          organisationId: "org_pet_1",
          userId: "user-sm-1",
          role: "SHELTER_MANAGER",
          scopeType: "SHELTER",
          scopeId: "shelter-1",
          status: "ACTIVE",
          createdAt: "2026-12-19T00:00:00.000Z",
          updatedAt: "2026-12-19T00:00:00.000Z"
        }
      ];
      await cdp.evalExpr(`(() => {
        const prefix = "CognitoIdentityServiceProvider.${CLIENT_ID}";
        localStorage.setItem(prefix + ".LastAuthUser", "user-sm-1");
        localStorage.setItem(prefix + ".user-sm-1.accessToken", ${JSON.stringify(smAccessJwt)});
        localStorage.setItem(prefix + ".user-sm-1.idToken", ${JSON.stringify(smIdJwt)});
        localStorage.setItem(prefix + ".user-sm-1.refreshToken", "dummy-refresh-token");
      })()`);

      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/shelter/verify/task-otp-1?orgId=org_pet_1&shelterId=shelter-1`
      });
      view = await cdp.waitForText("Volunteer Requested Delivery OTP");
      const smDesktopOverflow = await cdp.evalExpr<boolean>(
        `document.documentElement.scrollWidth > window.innerWidth`
      );
      assert.equal(smDesktopOverflow, false);

      await cdp.evalExpr(`(() => {
        const cb = document.getElementById('physical-verify-checkbox');
        if (cb) cb.click();
      })()`);
      await cdp.evalExpr(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) =>
          (b.textContent || '').includes('Approve & Generate OTP')
        );
        if (btn) btn.click();
      })()`);
      view = await cdp.waitForText("583 921");
      assert.ok(view.body.includes("583 921"));

      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true
      });
      const smMobileOverflow = await cdp.evalExpr<boolean>(
        `document.documentElement.scrollWidth > window.innerWidth`
      );
      assert.equal(smMobileOverflow, false);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false
      });

      // Reloading shelter page must NOT overwrite active OTP & shows controlled Regenerate OTP
      await cdp.send("Page.reload", { ignoreCache: true });
      view = await cdp.waitForText("Active Delivery OTP Awaiting Volunteer Entry");
      assert.ok(view.body.includes("Regenerate OTP"));

      // 3. Volunteer enters shelter-generated OTP & verifies delivery atomically
      currentUser = {
        userId: "user-vol-1",
        email: "vol@example.org",
        name: "Asha Volunteer"
      };
      currentMemberships = [
        {
          membershipId: "m_vol",
          organisationId: "org_pet_1",
          userId: "user-vol-1",
          role: "VOLUNTEER",
          scopeType: "ORGANISATION",
          scopeId: "ORGANISATION",
          status: "ACTIVE",
          createdAt: "2026-12-19T00:00:00.000Z",
          updatedAt: "2026-12-19T00:00:00.000Z"
        }
      ];
      await cdp.evalExpr(`(() => {
        const prefix = "CognitoIdentityServiceProvider.${CLIENT_ID}";
        localStorage.setItem(prefix + ".LastAuthUser", "user-vol-1");
        localStorage.setItem(prefix + ".user-vol-1.accessToken", ${JSON.stringify(volAccessJwt)});
        localStorage.setItem(prefix + ".user-vol-1.idToken", ${JSON.stringify(volIdJwt)});
        localStorage.setItem(prefix + ".user-vol-1.refreshToken", "dummy-refresh-token");
      })()`);

      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/volunteer/otp/task-otp-1?orgId=org_pet_1`
      });
      view = await cdp.waitForText("6-Digit OTP Ready at Shelter");
      await cdp.evalExpr(`(() => {
        const input = document.getElementById('volunteer-otp-input');
        if (!input) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, '${expectedOtp}');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await cdp.evalExpr(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) =>
          (b.textContent || '').includes('Verify & Complete Delivery')
        );
        if (btn) btn.click();
      })()`);
      view = await cdp.waitForText("Delivery completed successfully");
      assert.ok(view.body.includes("5 blankets delivered"));

      // 4. Shelter Manager confirms DELIVERED state cleanly
      currentUser = {
        userId: "user-sm-1",
        email: "shelter@example.org",
        name: "North Shelter Manager"
      };
      currentMemberships = [
        {
          membershipId: "m_sm",
          organisationId: "org_pet_1",
          userId: "user-sm-1",
          role: "SHELTER_MANAGER",
          scopeType: "SHELTER",
          scopeId: "shelter-1",
          status: "ACTIVE",
          createdAt: "2026-12-19T00:00:00.000Z",
          updatedAt: "2026-12-19T00:00:00.000Z"
        }
      ];
      await cdp.evalExpr(`(() => {
        const prefix = "CognitoIdentityServiceProvider.${CLIENT_ID}";
        localStorage.setItem(prefix + ".LastAuthUser", "user-sm-1");
        localStorage.setItem(prefix + ".user-sm-1.accessToken", ${JSON.stringify(smAccessJwt)});
        localStorage.setItem(prefix + ".user-sm-1.idToken", ${JSON.stringify(smIdJwt)});
        localStorage.setItem(prefix + ".user-sm-1.refreshToken", "dummy-refresh-token");
      })()`);

      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/shelter/verify/task-otp-1?orgId=org_pet_1&shelterId=shelter-1`
      });
      view = await cdp.waitForText("5 blankets received — DELIVERED");
      assert.ok(view.body.includes("5 blankets received — DELIVERED"));

      // Six-role UX & route-restriction E2E across desktop (1440px) & mobile (390px)
      const setRoleSession = async (params: {
        sub: string;
        email: string;
        name: string;
        memberships: Array<Record<string, string>>;
      }) => {
        const aJwt = makeJwt({
          sub: params.sub,
          token_use: "access",
          client_id: CLIENT_ID,
          scope: "aws.cognito.signin.user.admin",
          exp: Math.floor(Date.now() / 1000) + 3600
        });
        const iJwt = makeJwt({
          sub: params.sub,
          token_use: "id",
          email: params.email,
          exp: Math.floor(Date.now() / 1000) + 3600
        });
        currentUser = {
          userId: params.sub,
          email: params.email,
          name: params.name
        };
        currentMemberships = params.memberships;
        await cdp.evalExpr(`(() => {
          const prefix = "CognitoIdentityServiceProvider.${CLIENT_ID}";
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix)) localStorage.removeItem(k);
          }
          localStorage.setItem(prefix + ".LastAuthUser", ${JSON.stringify(params.sub)});
          localStorage.setItem(prefix + "." + ${JSON.stringify(params.sub)} + ".accessToken", ${JSON.stringify(aJwt)});
          localStorage.setItem(prefix + "." + ${JSON.stringify(params.sub)} + ".idToken", ${JSON.stringify(iJwt)});
          localStorage.setItem(prefix + "." + ${JSON.stringify(params.sub)} + ".refreshToken", "dummy-refresh-token");
        })()`);
      };

      const assertNoDonorOnboardingCtas = async (context: string) => {
        const snapshot = await cdp.evalExpr<{
          hrefs: string[];
          actionTexts: string[];
        }>(`({
          hrefs: Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href') || ''),
          actionTexts: Array.from(document.querySelectorAll('a, button')).map((el) => (el.textContent || '').trim())
        })`);

        for (const prefix of ["/donor", "/ngo/apply", "/volunteer/apply", "/invitations/accept"]) {
          const badHref = snapshot.hrefs.find((h) => h.startsWith(prefix));
          assert.equal(
            badHref,
            undefined,
            `${context} unexpectedly rendered restricted link href="${badHref}"`
          );
        }

        for (const forbidden of [
          "Donate Blankets",
          "Donate Money",
          "Apply as Volunteer",
          "Become a Volunteer",
          "Register Your NGO"
        ]) {
          const badText = snapshot.actionTexts.find((t) => t.includes(forbidden));
          assert.equal(
            badText,
            undefined,
            `${context} unexpectedly rendered restricted CTA "${badText}"`
          );
        }
      };

      // Role 1: DONOR -> allowed full personal & onboarding CTAs on desktop & mobile
      await setRoleSession({
        sub: "user-donor-e2e",
        email: "donor-e2e@example.org",
        name: "Diya Donor",
        memberships: []
      });
      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/` });
      view = await cdp.waitForText("Open your Donor Dashboard");
      assert.ok(view.body.includes("Donate Blankets"));
      assert.ok(view.body.includes("Become a Volunteer"));
      assert.ok(view.body.includes("Register Your NGO"));
      assert.ok(view.body.includes("Donate Money (Test Mode)"));
      assert.equal(
        await cdp.evalExpr<boolean>(`document.documentElement.scrollWidth > window.innerWidth`),
        false
      );

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/welcome` });
      view = await cdp.waitForText("Choose Your WarmBridge Path");
      assert.ok(view.body.includes("Donate Blankets"));
      assert.ok(view.body.includes("Register Your NGO"));

      activated=true;
      currentMemberships=[{...volMembership[0]!,userId:currentUser.userId}];
      await emit("membership.changed");
      await cdp.waitForText("Volunteer");
      await cdp.evalExpr('document.querySelector("button[aria-label^=Notifications]").click()');
      view=await cdp.waitForText("Volunteer active");
      assert.equal(view.body.includes("Donate Blankets"),false);
      assert.equal(await cdp.evalExpr('document.querySelector("button[aria-label^=Notifications]").getAttribute("aria-label")'),"Notifications, 1 unread");
      activated=false;currentMemberships=[];
      await emit("membership.changed");await cdp.waitForText("Donate Blankets");
      await go("/donor/pledge");
      await cdp.waitForText("Use current location");await click("Use current location");
      await cdp.waitForText("0.42 km");
      assert.ok(await cdp.evalExpr<boolean>(`Boolean(document.querySelector('[aria-label="Interactive map"]'))`));
      await responsive();
      // Role 2: SUPER_ADMIN -> zero Donor/Volunteer/NGO registration CTAs; direct /donor/pledge & /ngo/apply blocked
      await setRoleSession({
        sub: "user-super-e2e",
        email: "super-e2e@warmbridge.org",
        name: "Platform Admin",
        memberships: [
          {
            membershipId: "m_super_e2e",
            organisationId: "PLATFORM",
            userId: "user-super-e2e",
            role: "SUPER_ADMIN",
            scopeType: "PLATFORM",
            scopeId: "PLATFORM",
            status: "ACTIVE",
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z"
          }
        ]
      });
      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/` });
      view = await cdp.waitForText("Open Super Admin Workspace");
      await assertNoDonorOnboardingCtas("SUPER_ADMIN /");
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true
      });
      assert.equal(
        await cdp.evalExpr<boolean>(`document.documentElement.scrollWidth > window.innerWidth`),
        false
      );
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false
      });

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/welcome` });
      view = await cdp.waitForText("Open Super Admin Dashboard");
      await assertNoDonorOnboardingCtas("SUPER_ADMIN /welcome");

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/donor/pledge` });
      view = await cdp.waitForText("Personal Blanket Pledges Restricted");
      assert.equal(view.href.includes("/donor/pledge"), true);

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/ngo/apply` });
      view = await cdp.waitForText("NGO Registration Restricted");
      assert.equal(view.href.includes("/ngo/apply"), true);

      // Role 3: NGO_ADMIN (even with legacy DONOR membership) -> Donor/NGO apply blocked; multi-centre/shelter pages open cleanly
      await setRoleSession({
        sub: "user-ngo-dual-e2e",
        email: "ngo-dual@example.org",
        name: "Neha NGO",
        memberships: [
          {
            membershipId: "m_donor_legacy",
            organisationId: "org_pet_1",
            userId: "user-ngo-dual-e2e",
            role: "DONOR",
            scopeType: "ORGANISATION",
            scopeId: "ORGANISATION",
            status: "ACTIVE",
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z"
          },
          {
            membershipId: "m_ngo_e2e",
            organisationId: "org_pet_1",
            userId: "user-ngo-dual-e2e",
            role: "NGO_ADMIN",
            scopeType: "ORGANISATION",
            scopeId: "ORGANISATION",
            status: "ACTIVE",
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z"
          }
        ]
      });
      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/workspaces` });
      view = await cdp.waitForText("Role: NGO_ADMIN");
      assert.ok(view.body.includes("Open Workspace"));
      await assertNoDonorOnboardingCtas("NGO_ADMIN /workspaces");

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/donor/donate-money` });
      view = await cdp.waitForText("Personal Financial Donations Restricted");

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/ngo/apply` });
      view = await cdp.waitForText("One account may own only one NGO");
      await cdp.send("Page.reload", { ignoreCache: true });
      view = await cdp.waitForText("One account may own only one NGO");

      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/ngo/shelters?orgId=org_pet_1`
      });
      view = await cdp.waitForText("Register Partner Shelter");
      assert.ok(view.body.includes("Register Partner Shelter"));

      // Role 4: CENTRE_MANAGER -> scoped workspace only, Donor history blocked
      await setRoleSession({
        sub: "user-cm-e2e",
        email: "cm-e2e@example.org",
        name: "Chetan Centre",
        memberships: [
          {
            membershipId: "m_cm_e2e",
            organisationId: "org_pet_1",
            userId: "user-cm-e2e",
            role: "CENTRE_MANAGER",
            scopeType: "CENTRE",
            scopeId: "centre-1",
            status: "ACTIVE",
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z"
          }
        ]
      });
      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/welcome` });
      view = await cdp.waitForText("Open Collection Centre Manager Workspace");
      await assertNoDonorOnboardingCtas("CENTRE_MANAGER /welcome");

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/donor/donations` });
      view = await cdp.waitForText("Personal Donation History Restricted");

      // Role 5: SHELTER_MANAGER -> /welcome clean, /volunteer/apply blocked
      await setRoleSession({
        sub: "user-sm-e2e",
        email: "sm-e2e@example.org",
        name: "Sara Shelter",
        memberships: [
          {
            membershipId: "m_sm_e2e",
            organisationId: "org_pet_1",
            userId: "user-sm-e2e",
            role: "SHELTER_MANAGER",
            scopeType: "SHELTER",
            scopeId: "shelter-1",
            status: "ACTIVE",
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z"
          }
        ]
      });
      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/welcome` });
      view = await cdp.waitForText("Open Shelter Manager Workspace");
      await assertNoDonorOnboardingCtas("SHELTER_MANAGER /welcome");

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/volunteer/apply` });
      view = await cdp.waitForText("Volunteer Application Restricted");

      // Role 6: VOLUNTEER -> /volunteer clean (no apply-other-NGO card), / & /invitations/accept restricted
      await setRoleSession({
        sub: "user-vol-e2e",
        email: "vol-e2e@example.org",
        name: "Vikram Volunteer",
        memberships: [
          {
            membershipId: "m_vol_e2e",
            organisationId: "org_pet_1",
            userId: "user-vol-e2e",
            role: "VOLUNTEER",
            scopeType: "ORGANISATION",
            scopeId: "ORGANISATION",
            status: "ACTIVE",
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z"
          }
        ]
      });
      await cdp.send("Page.navigate", {
        url: `http://localhost:${WEB_PORT}/volunteer?orgId=org_pet_1`
      });
      view = await cdp.waitForText("Welcome, Vikram Volunteer");
      await assertNoDonorOnboardingCtas("VOLUNTEER /volunteer");
      assert.equal(view.body.includes("Apply to Volunteer with Another NGO"), false);

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/` });
      view = await cdp.waitForText("Open Volunteer Workspace");
      await assertNoDonorOnboardingCtas("VOLUNTEER /");

      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/invitations/accept` });
      view = await cdp.waitForText("Role Invitation Acceptance Restricted");

      // Six-Role My Profile E2E: /profile link visibility, 6-role rendering, keyboard autocomplete, manual toggle, avatar upload/reload/remove, 1440px + 390px
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false
      });

      const sixRoleProfiles = [
        {
          label: "DONOR",
          sub: "user-donor-prof",
          email: "donor-prof@example.org",
          name: "Diya Donor",
          roleBadge: "Donor",
          specialized: false,
          memberships: [] as Array<Record<string, string>>
        },
        {
          label: "SUPER_ADMIN",
          sub: "user-super-prof",
          email: "super-prof@warmbridge.org",
          name: "Platform Admin",
          roleBadge: "Super Admin",
          specialized: true,
          memberships: [
            {
              membershipId: "m_super_prof",
              organisationId: "PLATFORM",
              userId: "user-super-prof",
              role: "SUPER_ADMIN",
              scopeType: "PLATFORM",
              scopeId: "PLATFORM",
              status: "ACTIVE",
              createdAt: "2026-12-20T00:00:00.000Z",
              updatedAt: "2026-12-20T00:00:00.000Z"
            }
          ]
        },
        {
          label: "NGO_ADMIN",
          sub: "user-ngo-prof",
          email: "ngo-prof@example.org",
          name: "Meera NGO",
          roleBadge: "NGO Admin",
          specialized: true,
          memberships: [
            {
              membershipId: "m_ngo_prof",
              organisationId: "org_pet_1",
              userId: "user-ngo-prof",
              role: "NGO_ADMIN",
              scopeType: "ORGANISATION",
              scopeId: "ORGANISATION",
              status: "ACTIVE",
              createdAt: "2026-12-20T00:00:00.000Z",
              updatedAt: "2026-12-20T00:00:00.000Z"
            }
          ]
        },
        {
          label: "CENTRE_MANAGER",
          sub: "user-cm-prof",
          email: "cm-prof@example.org",
          name: "Rohan Centre",
          roleBadge: "Centre Manager",
          specialized: true,
          memberships: [
            {
              membershipId: "m_cm_prof",
              organisationId: "org_pet_1",
              userId: "user-cm-prof",
              role: "CENTRE_MANAGER",
              scopeType: "CENTRE",
              scopeId: "centre-1",
              status: "ACTIVE",
              createdAt: "2026-12-20T00:00:00.000Z",
              updatedAt: "2026-12-20T00:00:00.000Z"
            }
          ]
        },
        {
          label: "SHELTER_MANAGER",
          sub: "user-sm-prof",
          email: "sm-prof@example.org",
          name: "Sana Shelter",
          roleBadge: "Shelter Manager",
          specialized: true,
          memberships: [
            {
              membershipId: "m_sm_prof",
              organisationId: "org_pet_1",
              userId: "user-sm-prof",
              role: "SHELTER_MANAGER",
              scopeType: "SHELTER",
              scopeId: "shelter-1",
              status: "ACTIVE",
              createdAt: "2026-12-20T00:00:00.000Z",
              updatedAt: "2026-12-20T00:00:00.000Z"
            }
          ]
        },
        {
          label: "VOLUNTEER",
          sub: "user-vol-prof",
          email: "vol-prof@example.org",
          name: "Vikram Volunteer",
          roleBadge: "Volunteer",
          specialized: true,
          memberships: [
            {
              membershipId: "m_vol_prof",
              organisationId: "org_pet_1",
              userId: "user-vol-prof",
              role: "VOLUNTEER",
              scopeType: "ORGANISATION",
              scopeId: "ORGANISATION",
              status: "ACTIVE",
              createdAt: "2026-12-20T00:00:00.000Z",
              updatedAt: "2026-12-20T00:00:00.000Z"
            }
          ]
        }
      ];

      await waitForHttp(`http://localhost:${WEB_PORT}/profile`, 60_000);

      for (const r of sixRoleProfiles) {
        await setRoleSession(r);
        await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/workspaces` });
        await cdp.waitForText("My Profile");
        assert.ok(
          await cdp.evalExpr<boolean>(
            `Array.from(document.querySelectorAll('a')).some((a) => (a.getAttribute('href') || '') === '/profile')`
          ),
          `${r.label} missing /profile link on /workspaces`
        );

        await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/profile` });
        await cdp.waitForText("Verified Email Lock Active");
        view = await cdp.waitForText(r.name);
        assert.equal(
          await cdp.evalExpr<string>(
            `(document.getElementById('profile-email')?.value || '')`
          ),
          r.email,
          `${r.label} email mismatch on /profile`
        );
        assert.ok(view.body.includes(r.roleBadge), `${r.label} role badge missing on /profile`);
        assert.ok(
          await cdp.evalExpr<boolean>(
            `Array.from(document.querySelectorAll('aside a')).some((a) => (a.getAttribute('href') || '') === '/profile')`
          ),
          `${r.label} missing My Profile link in sidebar on /profile`
        );
        if (r.specialized) {
          await assertNoDonorOnboardingCtas(`${r.label} /profile`);
        }
        assert.equal(
          await cdp.evalExpr<boolean>(`document.documentElement.scrollWidth > window.innerWidth`),
          false,
          `${r.label} /profile overflow on 1440px`
        );
      }

      // Interactive E2E on NGO_ADMIN /profile: avatar upload, edit name/phone, manual toggle + keyboard autocomplete, Save, reload, remove avatar, and 390px mobile check
      await setRoleSession(sixRoleProfiles[2]!);
      await cdp.send("Page.navigate", { url: `http://localhost:${WEB_PORT}/profile` });
      await cdp.waitForText("Verified Email Lock Active");
      await cdp.waitForText("Meera NGO");

      // Upload profile avatar via CDP DOM.setFileInputFiles
      const tempPngPath = path.join(userDataDir, "e2e-avatar.png");
      fs.writeFileSync(tempPngPath, TINY_PNG_BUF);
      const doc = (await cdp.send("DOM.getDocument", { depth: -1 })) as {
        root: { nodeId: number };
      };
      const fileInputNode = (await cdp.send("DOM.querySelector", {
        nodeId: doc.root.nodeId,
        selector: 'input[type="file"][aria-label="Upload profile photo"]'
      })) as { nodeId: number };
      assert.ok(fileInputNode.nodeId > 0);
      await cdp.send("DOM.setFileInputFiles", {
        nodeId: fileInputNode.nodeId,
        files: [tempPngPath]
      });
      await cdp.waitForText("Remove Photo");

      const headerAvatarLoaded = await cdp.evalExpr<boolean>(`
        Array.from(document.querySelectorAll('header img')).some((img) => img.complete && img.naturalWidth > 0)
      `);
      assert.equal(headerAvatarLoaded, true);

      // Enter edit mode
      await cdp.evalExpr(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Edit Profile'));
        if (!btn) throw new Error('Edit Profile button missing');
        btn.click();
      })()`);
      await cdp.waitForText("Save Changes");

      // Update name and phone
      await cdp.evalExpr(`(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        const nameEl = document.getElementById('profile-fullname');
        const phoneEl = document.getElementById('profile-phone');
        setter.call(nameEl, 'Meera NGO Updated');
        nameEl.dispatchEvent(new Event('input', { bubbles: true }));
        setter.call(phoneEl, '+919820455190');
        phoneEl.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);

      // Toggle Manual / Unverified Address on and off
      await cdp.evalExpr(`(() => {
        const label = Array.from(document.querySelectorAll('label')).find((l) => (l.textContent || '').includes('Use Manual / Unverified Address'));
        const cb = label?.querySelector('input[type="checkbox"]');
        if (!cb) throw new Error('Manual address toggle missing');
        cb.click();
      })()`);
      await cdp.waitForText("Street / Village / Full Address Line");

      await cdp.evalExpr(`(() => {
        const label = Array.from(document.querySelectorAll('label')).find((l) => (l.textContent || '').includes('Use Manual / Unverified Address'));
        const cb = label?.querySelector('input[type="checkbox"]');
        if (!cb) throw new Error('Manual address toggle missing');
        cb.click();
      })()`);
      await cdp.waitForText("Smart Address Search");

      // Keyboard-navigable address autocomplete (type "Bandra", ArrowDown, Enter)
      await cdp.evalExpr(`(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        const input = document.getElementById('wb-address-autocomplete');
        input.focus();
        setter.call(input, 'Bandra');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await cdp.waitForText("14 Pali Hill, Bandra West");
      await cdp.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "ArrowDown",
        code: "ArrowDown",
        windowsVirtualKeyCode: 40
      });
      await cdp.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13
      });
      await cdp.waitForText("Provider Matched");

      // Save profile and verify live update in header + persistence across Page.reload
      await cdp.evalExpr(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Save Changes'));
        if (!btn) throw new Error('Save Changes button missing');
        btn.click();
      })()`);
      await cdp.waitForText("Profile and address saved.");
      assert.ok(
        await cdp.evalExpr<boolean>(
          `(document.querySelector('header')?.textContent || '').includes('Meera NGO Updated')`
        )
      );

      await cdp.send("Page.reload", {});
      await cdp.waitForText("Verified Email Lock Active");
      view = await cdp.waitForText("Meera NGO Updated");
      assert.equal(
        await cdp.evalExpr<string>(
          `(document.getElementById('profile-phone')?.value || '')`
        ),
        "+919820455190"
      );
      assert.ok(view.body.includes("Provider Matched"));

      // Verify 390px mobile layout has zero overflow
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true
      });
      await cdp.waitForText("Meera NGO Updated");
      assert.equal(
        await cdp.evalExpr<boolean>(`document.documentElement.scrollWidth > window.innerWidth`),
        false,
        "/profile horizontal overflow on 390px mobile"
      );

      // Remove avatar cleans up header image and returns to Upload Photo
      await cdp.evalExpr(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Remove Photo'));
        if (!btn) throw new Error('Remove Photo button missing');
        btn.click();
      })()`);
      await cdp.waitForText("Upload Photo");

      cdp.close();
    } finally {
      if (process.platform === "win32") {
        if (chromeProc.pid) {
          spawn("taskkill", ["/PID", String(chromeProc.pid), "/T", "/F"], {
            shell: true
          });
        }
        if (webProc.pid) {
          spawn("taskkill", ["/PID", String(webProc.pid), "/T", "/F"], {
            shell: true
          });
        }
      } else {
        chromeProc.kill("SIGTERM");
        webProc.kill("SIGTERM");
      }
      apiServer.close();
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors on locked temp files.
      }
    }
  }
);
