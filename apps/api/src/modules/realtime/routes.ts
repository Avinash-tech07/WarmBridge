import { Router, type RequestHandler, type Request } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { getAuthenticatedUserId as user, parseCandidateOrganisationId as org, requireMembership } from "../../middleware/rbac.js";
import { requireEffectiveDonorAccount } from "../../middleware/effectiveRole.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import type { ApiRepositories } from "../../repositories/contracts.js";
import { point, nearby, km, facility } from "./geo.js";
import { fresh, ttl, type Store } from "./store.js";
import { issue } from "./socket.js";
import { authorize, changeTracking, snapshot, denied } from "./tracking.js";

export function realtimeRoutes(db: Store, r: ApiRepositories, verifier: AccessTokenVerifier, secret?: string) {
  const routes = Router(), auth = requireAuth(verifier);
  const handle = (fn: (req: Request) => Promise<unknown>): RequestHandler => async (req, res, next) => {
    try { res.set("Cache-Control", "no-store").json({ data: await fn(req) }); } catch (e) { next(e); }
  };
  routes.post("/realtime/ticket", auth, handle(req => issue(db, user(req))));
  const inbox = async (req: Request) => {
    const uid = user(req), pk = "USER#" + uid;
    const cursor = String(req.query.cursor ?? "");
    if (cursor && !/^NOTICE#[\dT:Z.-]+#[a-f0-9]{64}$/.test(cursor)) throw denied();
    const limit = Math.min(50, Math.max(1, Math.floor(Number(req.query.limit) || 20)));
    const [seen, rows, all, memberships] = await Promise.all([
      db.get(pk, "READ"), db.list(pk, "NOTICE#", limit, "", cursor || undefined),
      db.list(pk, "NOTICE#", 100), r.memberships.listByUserId(uid)
    ]);
    const active = new Set<string>();
    const scoped = memberships.filter(m => m.status === "ACTIVE" && [...rows, ...all].some(n => n.scope === m.membershipId));
    await Promise.all(scoped.map(async m => {
      if (m.role === "SUPER_ADMIN" || (await r.organisations.getById(m.organisationId))?.status === "APPROVED") active.add(m.membershipId);
    }));
    const allowed = (row: typeof rows[number]) => fresh(row) && (!row.scope || active.has(String(row.scope)));
    const read = (row: typeof rows[number]) => !!row.readAt || String(row.createdAt) <= String(seen?.through ?? "");
    return {
      items: rows.filter(allowed).map(row => ({
        noticeId: row.noticeId,
        title: row.title,
        message: row.message,
        href: row.href,
        createdAt: row.createdAt,
        read: read(row)
      })),
      unread: all.filter(row => allowed(row) && !read(row)).length,
      nextCursor: rows.length === limit ? rows.at(-1)?.SK : null
    };
  };
  routes.get("/notifications", auth, handle(inbox));
  routes.get("/notifications/unread-count", auth, handle(async req => ({ unread: (await inbox(req)).unread })));
  routes.post("/notifications/read-all", auth, handle(async req => {
    const PK = "USER#" + user(req);
    await db.put({ PK, SK: "READ", through: new Date().toISOString() }, await db.get(PK, "READ"));
    return { read: true };
  }));
  routes.post("/notifications/:id/read", auth, handle(async req => {
    const row = await db.get("USER#" + user(req), "NOTICE#" + req.params.id);
    if (!row || !fresh(row)) throw denied();
    if (!row.readAt) await db.put({ ...row, readAt: new Date().toISOString() }, row);
    return { read: true };
  }));
  routes.post("/centres/nearby", auth, requireEffectiveDonorAccount(r.memberships, "discover nearby centres"), handle(async req => {
    const origin = point(req.body);
    const candidates = (await r.centres.candidates(origin)).filter(c => nearby(origin, c.location))
      .sort((a, b) => km(origin, a.location!) - km(origin, b.location!)).slice(0, 60);
    const verified = await Promise.all(candidates.map(async c => {
      const [centre, ngo] = await Promise.all([r.centres.getById(c.organisationId, c.centreId), r.organisations.getById(c.organisationId)]);
      if (ngo?.status !== "APPROVED" || centre?.status !== "ACTIVE" || !nearby(origin, centre.location)) return null;
      const { name, city, address, centreId, organisationId, location } = centre;
      return {
        name,
        city,
        address,
        centreId,
        organisationId,
        organisationName: ngo.name,
        location: point(location),
        distanceKm: km(origin, location!)
      };
    }));
    return { items: verified.filter(Boolean) };
  }));
  routes.post("/pickups/discovery", auth, requireMembership({ membershipRepo: r.memberships, organisationRepo: r.organisations, allowedRoles: ["VOLUNTEER"] }), handle(async req => {
    const PK = "USER#" + user(req), SK = "DISCOVERY";
    await db.put({ PK, SK, origin: point(req.body), expiresAtEpochSec: ttl(900) }, await db.get(PK, SK));
    return { saved: true };
  }));
  const admin = requireMembership({ membershipRepo: r.memberships, organisationRepo: r.organisations, allowedRoles: ["NGO_ADMIN"] });
  for (const kind of ["centres", "shelters"] as const) {
    routes.patch("/organisations/:orgId/" + kind + "/:id/location", auth, admin, handle(async req => {
      if (req.params.orgId !== org(req)) throw denied();
      const location = facility(req.body ?? {}, user(req), secret);
      const record = await r[kind].getById(org(req), String(req.params.id));
      if (!record || record.updatedAt !== req.body.expectedUpdatedAt) throw new AppError(409, "CONFLICT", "Reload facility before editing.");
      const updated = {
        ...record,
        address: location.formattedAddress,
        city: location.city ?? record.city,
        location,
        updatedAt: location.updatedAt
      };
      if ("centreId" in updated) await r.centres.saveLocation(updated, record.updatedAt);
      else await r.shelters.saveLocation(updated, record.updatedAt);
      return updated;
    }));
  }
  routes.get("/tracking/tasks/:id", auth, handle(async req => {
    const { task, role } = await authorize(r, user(req), org(req), String(req.params.id));
    return snapshot(db, r, task, role);
  }));
  routes.post("/tracking/tasks/:id/:action", auth, handle(async req => {
    const { task } = await authorize(r, user(req), org(req), String(req.params.id), true);
    return changeTracking(db, task, String(req.params.action), req.body ?? {});
  }));
  return routes;
}
