import type { Signal } from "../../domain/realtime.js";
import type { DynamoDBStreamEvent } from "aws-lambda";
import { unmarshall } from "@aws-sdk/util-dynamodb";
import type { AttributeValue } from "@aws-sdk/client-dynamodb";
import type { ApiRepositories } from "../../repositories/contracts.js";
import type { MembershipRecord, Role } from "../../domain/types.js";
import { store, repo, hash, push } from "./socket.js";
import { authorize } from "./tracking.js";
import { nearby, valid } from "./geo.js";
import { fresh, ttl, type Store, type Row } from "./store.js";
import { AppError } from "../../middleware/errorHandler.js";

type Target = { uid: string; href: string; scope?: string; signal?: Signal; };
const batch = async<T>(items: T[], fn: (item: T) => Promise<void>) => {
  for (let i = 0; i < items.length; i += 8)await Promise.all(items.slice(i, i + 8).map(fn));
};
export async function processChange(db: Store, r: ApiRepositories, row: Row, old: Row | undefined, eventId: string, time: string, deliver = push) {
  const [kind, id] = row.SK.split("#");
  const org = row.PK.slice(4), status = String(row.status ?? "");
  const alert = async (uid: string, type: Signal) => {
    const connections = await db.list("USER#" + uid, "WS#", 8, "GSI1");
    await batch(connections, c => deliver(db, c, type));
  };
  if (kind === "NOTICE" || kind === "READ") {
    await alert(row.PK.slice(5), old || kind === "READ" ? "notification.read" : row.signal === "membership.changed" ? "membership.changed" : "notification.created");
    return;
  }
  if (kind === "GPS") {
    const subs = await db.list("LIVE#" + org + "#" + id, "WS#", 32, "GSI2");
    await batch(subs, async c => {
      try { await authorize(r, String(c.userId), org, id); }
      catch (e) {
        if (e instanceof AppError) return;
        throw e;
      }
      await deliver(db, c, "tracking.changed");
    });
    return;
  }
  if (!["META", "INVITE", "MEMBER", "VOLAPP", "DONATION", "REQUEST", "TASK", "VERIFY", "PAYMENT", "ALLOCATION"].includes(kind)) return;
  if (old && old.status === status && old.claimedAt === row.claimedAt && old.volunteerId === row.volunteerId && kind !== "PAYMENT" && kind !== "VERIFY") return;
  if (kind === "PAYMENT" && (row.paymentStatus !== "SUCCESS" || old?.paymentStatus === "SUCCESS")) return;
  if (kind === "VERIFY" && (!["ACTIVE", "REQUESTED"].includes(status) || (old?.status === status && old?.issuedAt === row.issuedAt))) return;
  if (kind === "ALLOCATION" && old) return; // task changes own subsequent transitions
  const members = await r.memberships.listByOrganisation(org, { status: "ACTIVE" });
  const targets = new Map<string, Target>();
  const add = (uid: unknown, href: string, m?: MembershipRecord, signal?: Signal) => {
    if (typeof uid !== "string" || !uid) return;
    targets.set(uid, {
      uid,
      href: href + (href.includes("?") ? "&" : "?") + "orgId=" + encodeURIComponent(org),
      scope: m?.membershipId,
      signal
    });
  };
  const approved = org !== "PLATFORM" && (await r.organisations.getById(org))?.status === "APPROVED";
  function group(role: Role, href: string, scope?: unknown) {
    if (approved) for (const m of members) if (m.role === role && (!scope || m.scopeId === scope)) add(m.userId, href, m);
  }
  const ngo = (href = "/ngo/allocations") => group("NGO_ADMIN", href);
  let title = "", message = status.toLowerCase().replaceAll("_", " ");
  let resource = id ?? org;
  switch (kind) {
    case "META": {
      const admins = await r.memberships.listByOrganisation("PLATFORM", { status: "ACTIVE", role: "SUPER_ADMIN" });
      for (const m of admins) add(m.userId, "/admin/applications/" + encodeURIComponent(org), m);
      title = "NGO application";
      if (old) {
        for (const m of members) add(m.userId, "/workspaces", undefined, "membership.changed");
        add(row.createdBy, approved ? "/ngo/overview" : "/ngo/application", undefined, "membership.changed");
      }
      break;
    }
    case "VOLAPP":
      title = "Volunteer application"; ngo("/ngo/volunteers");
      if (old) add(row.userId, status === "APPROVED" ? "/volunteer" : "/volunteer/status", undefined, "membership.changed");
      break;
    case "INVITE": {
      title = "Role invitation";
      ngo("/workspaces");
      if (status === "INVITED") {
        const email = String(row.email).trim().toLowerCase();
        const users = await db.list("EMAIL#" + hash(email), "USER#", 2, "GSI1");
        for (const u of users) {
          const profile = await r.users.getById(String(u.userId));
          if (profile?.emailVerified && profile.email.toLowerCase() === email) add(u.userId, "/invitations/accept");
        }
      } else add(row.acceptedBy, "/workspaces", undefined, "membership.changed");
      break;
    }
    case "MEMBER":
      if (!["NGO_ADMIN", "CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER", "SUPER_ADMIN"].includes(String(row.role))) return;
      resource = String(row.membershipId); title = "Workspace access"; message = String(row.role).replaceAll("_", " ") + " · " + message;
      ngo("/workspaces"); add(row.userId, "/workspaces", undefined, "membership.changed"); break;
    case "DONATION":
      title = status === "PLEDGED" ? "Blanket pledge" : "Blanket receipt updated";
      message += (row.acceptedQty != null ? " · " + row.acceptedQty + " accepted, " + row.rejectedQty + " rejected" : "");
      ngo("/ngo/inventory"); group("CENTRE_MANAGER", "/centre/incoming", row.centreId);
      add(row.donorId, "/donor/donations/" + id); break;
    case "REQUEST":
      title = "Shelter request"; ngo("/ngo/requests"); group("SHELTER_MANAGER", "/shelter/requests/" + id, row.shelterId); break;
    case "ALLOCATION":
      title = "Blankets reserved"; ngo(); group("SHELTER_MANAGER", "/shelter/requests/" + row.requestId, row.shelterId); break;
    case "TASK": {
      title = ({
        AVAILABLE: old ? "Pickup released" : "New pickup available",
        CLAIMED: "Pickup claimed",
        IN_TRANSIT: "Handed over · in transit",
        DELIVERED: "Delivery completed",
        CANCELLED: "Pickup cancelled"
      } as Record<string, string>)[status];
      message = row.quantity + " blankets · " + (row.centreName ?? "Collection centre");
      ngo();
      group("CENTRE_MANAGER", "/centre/pickups", row.centreId);
      group("SHELTER_MANAGER", status === "DELIVERED" ? "/shelter/history" : "/shelter/deliveries", row.shelterId);
      const volunteers = approved ? members.filter(m => m.role === "VOLUNTEER").sort((a, b) => Number([row.volunteerId, old?.volunteerId].includes(b.userId)) - Number([row.volunteerId, old?.volunteerId].includes(a.userId))).slice(0, 100) : [];
      const centre = status === "AVAILABLE" ? await r.centres.getById(org, String(row.centreId)) : null;
      await batch(volunteers, async m => {
        if (m.userId === row.volunteerId || m.userId === old?.volunteerId) {
          add(m.userId, m.userId !== row.volunteerId ? "/volunteer" : status === "CLAIMED" ? "/volunteer/active/" + id : status === "IN_TRANSIT" ? "/volunteer/in-transit/" + id : "/volunteer/history", m);
          return;
        }
        if (status === "AVAILABLE" && centre?.status === "ACTIVE") {
          const temp = await db.get("USER#" + m.userId, "DISCOVERY");
          const p = fresh(temp) ? temp?.origin : (await r.users.getById(m.userId))?.address;
          if (valid(p) && nearby(p, centre.location)) {
            add(m.userId, "/volunteer/pickups", m);
            return;
          }
        }
        if (status === "AVAILABLE" || old?.status === "AVAILABLE") await alert(m.userId, "pickup.changed");
      });
      break;
    }
    case "VERIFY": {
      title = status === "REQUESTED" ? "Delivery code requested" : "Delivery code ready";
      const task = await r.pickupTasks.getById(org, id);
      if (task?.status !== "IN_TRANSIT") return;
      if (status === "REQUESTED") group("SHELTER_MANAGER", "/shelter/verify/" + id, task.shelterId);
      else for (const m of members) if (approved && m.role === "VOLUNTEER" && m.userId === task.volunteerId) add(m.userId, "/volunteer/otp/" + id, m);
      break;
    }
    case "PAYMENT": title = "Donation confirmed"; message = "Your payment was verified."; add(row.donorId, "/donor/donations"); break;
    default: return;
  }
  if (!title) return;
  await batch([...targets.values()].slice(0, 150), async target => {
    const noticeId = time + "#" + hash(eventId);
    try {
      await db.put({
        PK: "USER#" + target.uid,
        SK: "NOTICE#" + noticeId,
        noticeId,
        eventType: kind + "." + (status || "SUCCESS"),
        organisationId: org,
        resource,
        title,
        message,
        createdAt: time,
        ...target,
        expiresAtEpochSec: ttl(30 * 86400)
      });
    } catch (e) { if (!(e instanceof AppError && e.statusCode === 409)) throw e; }
  });
}
export async function handler(event: DynamoDBStreamEvent) {
  for (const change of event.Records) {
    const rec = change.dynamodb;
    if (!rec?.NewImage) continue;
    const decode = (v: unknown) => unmarshall(v as Record<string, AttributeValue>) as Row;
    await processChange(store, repo, decode(rec.NewImage), rec.OldImage ? decode(rec.OldImage) : undefined,
      change.eventID!, new Date(rec.ApproximateCreationDateTime! * 1000).toISOString());
  }
}
