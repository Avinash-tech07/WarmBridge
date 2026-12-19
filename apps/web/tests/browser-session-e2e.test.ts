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

  async waitForText(expected: string, timeoutMs = 20_000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const state = await this.evalExpr<{
        href: string;
        h1: string;
        body: string;
      }>(
        `({ href: location.href, h1: document.querySelector("h1")?.textContent || "", body: document.body?.innerText?.slice(0, 800) || "" })`
      );
      if (state.h1.includes(expected) || state.body.includes(expected)) {
        return state;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    return this.evalExpr<{ href: string; h1: string; body: string }>(
      `({ href: location.href, h1: document.querySelector("h1")?.textContent || "", body: document.body?.innerText?.slice(0, 800) || "" })`
    );
  }

  close(): void {
    this.ws.close();
  }
}

test(
  "real browser session persists across deep links, hard reload, manual URL navigation, and back/forward with role isolation",
  { timeout: 120_000 },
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

      req.on("data", () => {});
      req.on("end", () => {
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
                  userId: "user-ngo-1",
                  email: "ngo@example.org",
                  emailVerified: true,
                  name: "Pet Foundation Admin",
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
