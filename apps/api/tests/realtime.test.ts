import { signPlaceProofToken } from "../src/modules/locations/geoPlacesProvider.js";
import { facility } from "../src/modules/realtime/geo.js";
import { randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import express from "express";
import { createInMemoryTestRepositories } from "../src/repositories/inMemory.repositories.js";
import { issue, connect, message, disconnect, push, hash } from "../src/modules/realtime/socket.js";
import { conflict, ttl, type Row, type Store } from "../src/modules/realtime/store.js";
import { km, nearby, point, ready } from "../src/modules/realtime/geo.js";
import { processChange } from "../src/modules/realtime/events.js";
import { realtimeRoutes } from "../src/modules/realtime/routes.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import type { MembershipRecord, PickupTaskRecord, Role } from "../src/domain/types.js";

class Memory implements Store {
  rows = new Map<string, Row>();
  async get(pk: string, sk: string) { return structuredClone(this.rows.get(pk + "/" + sk)); }
  async put(row: Row, old?: Row) {
    const key = row.PK + "/" + row.SK;
    if (this.rows.get(key)?.revision !== old?.revision) throw conflict();
    this.rows.set(key, { ...row, revision: randomUUID() });
  }
  async remove(pk: string, sk: string) { this.rows.delete(pk + "/" + sk); }
  async list(pk: string, prefix: string, limit: number, index = "", before?: string) {
    return [...this.rows.values()].filter(v => v[index + "PK"] === pk && String(v[index + "SK"]).startsWith(prefix) && (!before || v.SK < before))
      .sort((a, b) => b.SK.localeCompare(a.SK)).slice(0, limit);
  }
}
const origin = { latitude: 19, longitude: 72 };
const now = new Date().toISOString();
const location = {
  ...origin,
  formattedAddress: "Synthetic hub",
  countryCode: "IN",
  validationStatus: "PROVIDER_MATCHED" as const,
  updatedAt: now
};
const task: PickupTaskRecord = {
  organisationId: "o",
  taskId: "t",
  centreId: "c",
  shelterId: "s",
  requestId: "r",
  allocationId: "a",
  quantity: 5,
  category: "blankets",
  status: "CLAIMED",
  volunteerId: "v",
  claimedAt: now,
  claimExpiresAt: new Date(Date.now() + 7200000).toISOString(),
  createdAt: now,
  updatedAt: now
};
function setup() {
  const db = new Memory(), r = createInMemoryTestRepositories();
  r.organisations.seed({
    organisationId: "o",
    name: "Relief",
    status: "APPROVED",
    createdBy: "n",
    contact: { email: "", phone: "" },
    representative: "",
    address: "",
    evidenceKeys: [],
    createdAt: now,
    updatedAt: now
  });
  function member(userId: string, role: Role, scopeId = "ORGANISATION", status: MembershipRecord["status"] = "ACTIVE") {
    r.memberships.seed({
      userId,
      role,
      scopeId,
      status,
      membershipId: userId,
      organisationId: role === "SUPER_ADMIN" ? "PLATFORM" : "o",
      scopeType: role === "SUPER_ADMIN" ? "PLATFORM" : role === "CENTRE_MANAGER" ? "CENTRE" : role === "SHELTER_MANAGER" ? "SHELTER" : "ORGANISATION",
      createdAt: now,
      updatedAt: now
    });
  }
  member("v", "VOLUNTEER");
  member("other", "VOLUNTEER");
  member("n", "NGO_ADMIN");
  member("cm", "CENTRE_MANAGER", "c");
  member("sm", "SHELTER_MANAGER", "s");
  member("wrong", "SHELTER_MANAGER", "s2");
  member("admin", "SUPER_ADMIN", "PLATFORM");
  r.pickupTasks.tasks.set("o#t", { ...task });
  const app = express().use(express.json()).use(realtimeRoutes(db, r, { verifyAccessToken: async sub => ({ sub, clientId: "test", tokenUse: "access", scopes: [] }) })).use(errorHandler);
  const api = (uid: string, path: string, body?: object, org = "o") => (body ? request(app).post(path).send(body) : request(app).get(path))
    .set("Authorization", "Bearer " + uid).set("X-Organisation-Id", org);
  return { db, r, member, api };
}
describe("Single-use socket and scope", () => {
  it("binds tickets to one user, rejects malformed, missing, expired and replayed tickets", async () => {
    const { db, api } = setup();
    const { ticket } = (await api("v", "/realtime/ticket", {}).expect(200)).body.data;
    for (const invalid of ["", "not-a-ticket", "0".repeat(64)]) await expect(connect(db, "bad", invalid)).rejects.toThrow();
    const results = await Promise.allSettled([connect(db, "one", ticket), connect(db, "two", ticket)]);
    expect(results.filter(v => v.status === "fulfilled")).toHaveLength(1);
    expect((await db.get("WS#one", "SESSION"))?.userId).toBe("v");
    const expired = (await issue(db, "v")).ticket;
    const row = (await db.get("TICKET#" + hash(expired), "ONCE"))!;
    await db.put({ ...row, expiresAtEpochSec: ttl(-1) }, row);
    await expect(connect(db, "expired", expired)).rejects.toThrow();
  });
  it("supports multiple tabs, disconnect, unsubscribe, stale cleanup and revoked access", async () => {
    const { db, r, member } = setup();
    for (const id of ["a", "b"]) await connect(db, id, (await issue(db, "cm")).ticket);
    const subscribe = JSON.stringify({ action: "subscribe", orgId: "o", taskId: "t" });
    for (const input of ["{", '{"action":"publish"}', subscribe.replace('"o"', '"foreign"')]) await expect(message(db, r, "a", input)).rejects.toThrow();
    await message(db, r, "a", subscribe);
    const send = vi.fn();
    const publish = () => processChange(db, r, { PK: "ORG#o", SK: "GPS#t" }, undefined, "1", now, send);
    await publish();
    expect(send).toHaveBeenCalledTimes(1);
    member("cm", "CENTRE_MANAGER", "c", "REVOKED");
    await publish();
    expect(send).toHaveBeenCalledTimes(1);
    await expect(message(db, r, "b", subscribe)).rejects.toThrow();
    await message(db, r, "a", '{"action":"unsubscribe"}');
    await disconnect(db, "a");
    await push(db, (await db.get("WS#b", "SESSION"))!, "notification.created", async () => { throw Object.assign(new Error(), { name: "GoneException" }); });
    expect(await db.list("USER#cm", "WS#", 8, "GSI1")).toHaveLength(0);
  });
});
describe("Nearby", () => {
  it("requires a signed facility match, restricts area pins and keeps manager provenance", () => {
    const secret = "synthetic-test-proof-value";
    const address = {
      ...location,
      provider: "AWS_LOCATION_PLACES_V2" as const,
      providerPlaceId: "synthetic",
      accuracy: "Street"
    };
    const body = {
      location: address,
      placeProofToken: signPlaceProofToken({ secret, userId: "n", address, nowMs: Date.now() })
    };
    expect(ready(facility(body, "n", secret))).toBe(false);
    expect(() => facility(body, "other", secret)).toThrow();
    expect(() => facility({ ...body, pin: { latitude: 20, longitude: 72 } }, "n", secret)).toThrow();
    const confirmed = facility({ ...body, pin: origin }, "n", secret);
    expect(confirmed.pinConfirmedBy).toBe("n");
    expect(ready(confirmed)).toBe(true);
  });
  it.each([0, 9.9, 10, 10.1, 1000])("respects %s km", distance => {
    const dest = { ...location, latitude: 19 + distance * 180 / (Math.PI * 6371.0088) };
    expect(km(origin, dest)).toBeCloseTo(distance);
    expect(nearby(origin, dest)).toBe(distance <= 10);
  });
  it("rejects invalid coordinates and unconfirmed facilities", () => {
    for (const latitude of [NaN, 91, "19", null]) expect(() => point({ latitude, longitude: 0 })).toThrow();
    expect(ready()).toBe(false);
    expect(ready({ ...location, validationStatus: "APPROXIMATE" })).toBe(false);
    expect(ready({ ...location, validationStatus: "APPROXIMATE", pinConfirmedAt: now })).toBe(true);
  });
  it("filters inactive, distant and legacy sites and sorts by distance", async () => {
    const { api, r } = setup();
    const centres = [0.05, 0.01, 0, 10, 0.02].map((delta, i) => ({
      organisationId: "o",
      centreId: String(i),
      name: "Site",
      address: "",
      city: "",
      createdAt: now,
      updatedAt: now,
      status: i === 2 ? "INACTIVE" as const : "ACTIVE" as const,
      location: i === 4 ? undefined : { ...location, latitude: 19 + delta }
    }));
    vi.spyOn(r.centres, "candidates").mockResolvedValue(centres);
    vi.spyOn(r.centres, "getById").mockImplementation(async (_, id) => centres[Number(id)]);
    const result = await api("d", "/centres/nearby", origin).expect(200);
    expect(result.body.data.items.map((i: { centreId: string; }) => i.centreId)).toEqual(["1", "0"]);
    await api("v", "/centres/nearby", origin).expect(403);
  });
});
describe("GPS lifecycle", () => {
  const path = "/tracking/tasks/t";
  it("authorizes the exact participant and phase, rejects spoofed, stale and out-of-order fixes and stops sharing", async () => {
    const { api, r, db, member } = setup();
    for (const id of ["d", "other", "sm", "wrong", "admin"]) await api(id, path).expect(403);
    for (const id of ["other", "d", "n", "cm"]) await api(id, path + "/start", {}).expect(403);
    await api("v", path + "/start", {}, "other").expect(403);
    const { sessionId } = (await api("v", path + "/start", {}).expect(200)).body.data;
    const fix = { ...origin, sessionId, accuracyMeters: 12, observedAt: new Date().toISOString() };
    for (const bad of [{ latitude: 99 }, { longitude: 181 }, { accuracyMeters: 550 }, { observedAt: "2000-01-01" }])
      await api("v", path + "/location", { ...fix, ...bad }).expect(400);
    await api("v", path + "/location", fix).expect(200);
    await api("v", path + "/location", fix).expect(400);
    await api("v", path + "/location", { ...fix, observedAt: new Date(Date.now() + 1000).toISOString() }).expect(429);
    for (const id of ["cm", "n", "v"]) expect((await api(id, path)).body.data.position.latitude).toBe(19);
    const old = (await db.get("ORG#o", "GPS#t"))!;
    await db.put({ ...old, lastSent: Date.now() - 130000 }, old);
    expect((await api("cm", path)).body.data.position).toBeNull();
    await api("v", path + "/stop", { sessionId }).expect(200);
    await api("v", path + "/location", fix).expect(403);
    expect(await r.inventory.getBalance("o", "c", "blankets")).toBeNull();
    expect(r.pickupTasks.tasks.get("o#t")?.status).toBe("CLAIMED");
    r.pickupTasks.tasks.set("o#t", { ...task, status: "IN_TRANSIT" });
    await api("cm", path).expect(403);
    await api("sm", path).expect(200);
    await api("wrong", path).expect(403);
    member("v", "VOLUNTEER", "ORGANISATION", "SUSPENDED");
    await api("v", path + "/start", {}).expect(403);
  });
  it.each(["CANCELLED", "DELIVERED", "CLAIMED"] as const)("blocks closed or reassigned %s", async status => {
    const { api, r } = setup();
    const { sessionId } = (await api("v", path + "/start", {})).body.data;
    r.pickupTasks.tasks.set("o#t", { ...task, status, volunteerId: "other" });
    await api("v", path + "/location", { sessionId }).expect(403);
    expect((await api("n", path)).body.data?.position).toBeFalsy();
  });
});
describe("Committed stream targeting", () => {
  it.each([
    ["META", "PENDING_REVIEW", "admin"], ["INVITE#i", "INVITED", "n"], ["VOLAPP#a", "PENDING", "n"], ["REQUEST#r", "SUBMITTED", "n,sm"],
    ["DONATION#d", "PLEDGED", "cm,d,n"], ["ALLOCATION#a", "RESERVED", "n,sm"], ["TASK#t", "AVAILABLE", "cm,n,sm,v"],
    ["TASK#t", "CLAIMED", "cm,n,sm,v"], ["TASK#t", "IN_TRANSIT", "cm,n,sm,v"], ["TASK#t", "DELIVERED", "cm,n,sm,v"],
    ["VERIFY#t", "REQUESTED", "sm"], ["VERIFY#t", "ACTIVE", "v"], ["PAYMENT#p", "SUCCESS", "d"], ["PAYMENT#p", "FAILED", ""],
    ["MEMBER#x", "ACTIVE", "n,v"]
  ])("%s %s targets only %s and deduplicates", async (SK, status, recipients) => {
    const { db, r } = setup();
    vi.spyOn(r.centres, "getById").mockResolvedValue({
      centreId: "c",
      organisationId: "o",
      name: "",
      city: "",
      address: "",
      status: "ACTIVE",
      location,
      createdAt: now,
      updatedAt: now
    });
    await db.put({ PK: "USER#v", SK: "DISCOVERY", origin, expiresAtEpochSec: ttl(900) });
    r.pickupTasks.tasks.set("o#t", { ...task, status: "IN_TRANSIT" });
    const row = {
      ...task,
      PK: "ORG#o",
      SK,
      status,
      userId: "v",
      role: "VOLUNTEER",
      donorId: "d",
      paymentStatus: status,
      volunteerId: status === "AVAILABLE" ? undefined : "v"
    };
    for (let i = 0; i < 2; i++)await processChange(db, r, row, undefined, "event", now);
    if (SK === "PAYMENT#p") await processChange(db, r, row, row, "retry", now);
    expect([...db.rows.values()].filter(n => n.SK.startsWith("NOTICE#")).map(n => n.uid).sort().join(",")).toBe(recipients);
  });
  it("alerts a verified invitee only, and hides notices after revocation", async () => {
    const { db, r, member, api } = setup();
    r.users.seed({
      userId: "d",
      email: "d@example.org",
      emailVerified: true,
      name: "Test",
      createdAt: now,
      updatedAt: now,
      phone: null
    });
    await db.put({ PK: "USER#d", SK: "PROFILE", GSI1PK: "EMAIL#" + hash("d@example.org"), GSI1SK: "USER#d", userId: "d" });
    await processChange(db, r, { PK: "ORG#o", SK: "INVITE#x", email: "d@example.org", status: "INVITED" }, undefined, "1", now);
    expect((await api("d", "/notifications")).body.data.unread).toBe(1);
    expect((await api("n", "/notifications")).body.data.unread).toBe(1);
    member("n", "NGO_ADMIN", "ORGANISATION", "REVOKED");
    expect((await api("n", "/notifications")).body.data.unread).toBe(0);
  });
  it("supports offline recovery, isolation, pages and both read operations", async () => {
    const { db, r, api } = setup();
    for (const id of ["1", "2"]) await processChange(db, r, { PK: "ORG#o", SK: "PAYMENT#" + id, paymentStatus: "SUCCESS", donorId: "d" }, undefined, id, now);
    const page = (await api("d", "/notifications?limit=1")).body.data;
    expect(page.unread).toBe(2);
    const next = (await api("d", "/notifications?cursor=" + encodeURIComponent(page.nextCursor))).body.data;
    expect(next.items).toHaveLength(1);
    const path = "/notifications/" + encodeURIComponent(page.items[0].noticeId) + "/read";
    await api("other", path, {}).expect(403);
    await api("d", path, {}).expect(200);
    expect((await api("d", "/notifications/unread-count")).body.data.unread).toBe(1);
    await api("d", "/notifications/read-all", {}).expect(200);
    expect((await api("d", "/notifications")).body.data.unread).toBe(0);
  });
});
