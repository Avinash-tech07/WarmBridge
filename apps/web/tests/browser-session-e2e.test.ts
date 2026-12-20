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
    let otpTaskStatus: "IN_TRANSIT" | "DELIVERED" = "IN_TRANSIT";
    let otpFlowStatus: "NONE" | "REQUESTED" | "ACTIVE" | "VERIFIED" = "NONE";
    let otpRequestedAt: string | undefined;
    let otpIssuedAt: string | undefined;
    let otpExpiresAt: string | undefined;
    let otpVerifiedAt: string | undefined;
    const expectedOtp = "583921";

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
        if (url.startsWith("/auth/profile-sync")) {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              data: {
                user: {
                  userId: currentUser.userId,
                  email: currentUser.email,
                  emailVerified: true,
                  name: currentUser.name,
                  phone: null,
                  createdAt: "2026-12-19T00:00:00.000Z",
                  updatedAt: "2026-12-19T00:00:00.000Z"
                }
              }
            })
          );
          return;
        }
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
