import { randomUUID } from "node:crypto";
import type { ApiRepositories } from "../../repositories/contracts.js";
import type { PickupTaskRecord, Role } from "../../domain/types.js";
import { AppError } from "../../middleware/errorHandler.js";
import { point } from "./geo.js";
import { fresh, ttl, type Store, type Row } from "./store.js";

export function denied() { return new AppError(403, "FORBIDDEN", "Task access denied."); }
export function active(t: PickupTaskRecord) {
  return t.status === "IN_TRANSIT" || (t.status === "CLAIMED" && Date.parse(t.claimExpiresAt ?? "") > Date.now());
}
export async function roleFor(repo: ApiRepositories, uid: string, t: PickupTaskRecord, publish = false) {
  const org = await repo.organisations.getById(t.organisationId);
  if (org?.status !== "APPROVED" || !active(t)) throw denied();
  const roles: [Role, string][] = [];
  if (uid === t.volunteerId) roles.push(["VOLUNTEER", "ORGANISATION"]);
  if (!publish) {
    roles.push(["NGO_ADMIN", "ORGANISATION"]);
    if (t.status === "CLAIMED") roles.push(["CENTRE_MANAGER", t.centreId]);
    if (t.status === "IN_TRANSIT") roles.push(["SHELTER_MANAGER", t.shelterId]);
  }
  for (const [role, scopeId] of roles) {
    const member = await repo.memberships.getAuthoritativeMembership({ userId: uid, organisationId: t.organisationId, role, scopeId });
    if (member?.status === "ACTIVE") return role;
  }
  throw denied();
}
export async function authorize(repo: ApiRepositories, uid: string, org: string, id: string, publish = false) {
  const task = await repo.pickupTasks.getById(org, id);
  if (!task) throw denied();
  const role = await roleFor(repo, uid, task, publish);
  return { task, role };
}
export function sameTrip(row: Row | undefined, t: PickupTaskRecord) {
  return fresh(row) && row?.userId === t.volunteerId && row?.claimedAt === t.claimedAt && row?.phase === t.status;
}
export async function changeTracking(store: Store, t: PickupTaskRecord, action: string, body: Record<string, unknown>) {
  const PK = "ORG#" + t.organisationId, SK = "GPS#" + t.taskId;
  const old = await store.get(PK, SK);
  const now = Date.now();
  const interval = Math.min(20, Math.max(10, Number(process.env.GPS_MIN_INTERVAL_SECONDS) || 10)) * 1000;
  const base = {
    PK,
    SK,
    userId: t.volunteerId,
    claimedAt: t.claimedAt,
    phase: t.status,
    updatedAt: new Date(now).toISOString(),
    expiresAtEpochSec: ttl(1800)
  };
  if (action === "start") {
    if (sameTrip(old, t) && old?.sharing && now - Date.parse(String(old.updatedAt)) < 10000)
      throw new AppError(429, "RATE_LIMITED", "Sharing already started.");
    const sessionId = randomUUID();
    await store.put({ ...base, sharing: true, sessionId, lastSent: old?.lastSent, observed: old?.observed }, old);
    return { sessionId };
  }
  if (!old || !sameTrip(old, t) || !old.sharing || old.sessionId !== body.sessionId) throw denied();
  if (action === "stop") {
    await store.put({ ...base, sharing: false, lastSent: old.lastSent, observed: old.observed }, old);
    return { sharing: false };
  }
  if (action !== "location") throw denied();
  const accuracy = body.accuracyMeters;
  const observed = Date.parse(String(body.observedAt));
  if (typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 500 ||
    !Number.isFinite(observed) || observed < now - 60000 || observed > now + 5000 || observed <= Number(old.observed ?? 0))
    throw new AppError(400, "VALIDATION_ERROR", "Waiting for a recent GPS fix within 500 metres.");
  if (now - Number(old.lastSent ?? 0) < interval) throw new AppError(429, "RATE_LIMITED", "Please wait between GPS updates.");
  const position = {
    ...point(body),
    accuracyMeters: accuracy,
    observedAt: new Date(observed).toISOString(),
    receivedAt: base.updatedAt
  };
  await store.put({ ...base, sharing: true, sessionId: old.sessionId, position, observed, lastSent: now }, old);
  return { position };
}
export async function snapshot(store: Store, repo: ApiRepositories, t: PickupTaskRecord, role: Role) {
  const [row, centre, shelter, person, volunteer] = await Promise.all([
    store.get("ORG#" + t.organisationId, "GPS#" + t.taskId),
    role === "SHELTER_MANAGER" ? null : repo.centres.getById(t.organisationId, t.centreId),
    role === "CENTRE_MANAGER" ? null : repo.shelters.getById(t.organisationId, t.shelterId),
    repo.users.getById(t.volunteerId!),
    repo.memberships.getAuthoritativeMembership({
      userId: t.volunteerId!,
      organisationId: t.organisationId,
      role: "VOLUNTEER",
      scopeId: "ORGANISATION"
    })
  ]);
  const sharing = !!(sameTrip(row, t) && row?.sharing && volunteer?.status === "ACTIVE");
  return {
    task: t,
    role,
    centre,
    shelter,
    volunteerName: person?.name,
    sharing,
    position: sharing && Date.now() - Number(row?.lastSent) < 120000 ? row?.position : null
  };
}
