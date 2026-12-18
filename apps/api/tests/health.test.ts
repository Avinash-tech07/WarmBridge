import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const testEnv = {
  nodeEnv: "test",
  port: 4000,
  allowedOrigins: ["http://localhost:3000"],
  awsRegion: "ap-south-1"
};

describe("WarmBridge API skeleton", () => {
  const app = createApp(testEnv);

  it("GET /health returns 200 with ok status, ISO timestamp, and no internal secrets", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.headers["x-request-id"]).toBeTruthy();
    expect(res.body).toHaveProperty("data");
    expect(Object.keys(res.body.data).sort()).toEqual(["status", "timestamp"]);
    expect(res.body.data.status).toBe("ok");
    expect(Number.isNaN(Date.parse(res.body.data.timestamp))).toBe(false);
  });

  it("applies restricted CORS for approved origin only", async () => {
    const allowed = await request(app)
      .get("/health")
      .set("Origin", "http://localhost:3000");
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000"
    );

    const blocked = await request(app)
      .get("/health")
      .set("Origin", "https://evil.example.com");
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("handles browser CORS OPTIONS preflight for allowed origin", async () => {
    const preflight = await request(app)
      .options("/health")
      .set("Origin", "http://localhost:3000")
      .set("Access-Control-Request-Method", "GET");

    expect(preflight.status).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000"
    );
  });

  it("returns standard error envelope for unknown routes", async () => {
    const res = await request(app).get("/unknown-route");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Resource not found.",
        requestId: res.headers["x-request-id"]
      }
    });
  });

  it("returns VALIDATION_ERROR envelope on malformed JSON", async () => {
    const res = await request(app)
      .post("/health")
      .set("Content-Type", "application/json")
      .send("{invalid");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
  });
});
