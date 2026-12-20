"use client";
import * as React from "react";
import type { PickupTaskRecord as Task } from "@/lib/allocations-api";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import type { Fix } from "../../../../api/src/domain/realtime";
import { LiveMap, Directions, precise, action, type Place, type Marker } from "./map";
import { request, useLive } from "./realtime";

type Facility = { name: string; address: string; location?: Place; };
type Trip = {
  task: Task; centre?: Facility; shelter?: Facility; role: string; volunteerName?: string;
  sharing: boolean; position?: Fix;
};
export function Tracking({ tasks, org, phase }: { tasks: Task[]; org: string; phase?: string; }) {
  const [id, select] = React.useState("");
  const auth = useOptionalAuthSession()?.state;
  const eligible = tasks.filter(t => (!phase || phase === t.status) && (t.status === "CLAIMED" || t.status === "IN_TRANSIT"));
  const task = eligible.find(t => t.taskId === id) ?? eligible[0];
  if (auth?.status !== "authenticated") return null;
  if (!task) return tasks.length === 1 && tasks[0]?.status === "DELIVERED" ? <p role="status" className="text-label-md text-primary-blue">Delivered · tracking ended</p> : null;
  return <section
    aria-label="Assignment tracking"
    className="col-span-full min-w-0 space-y-3 rounded-card border border-light-border bg-light-surface p-4 shadow-card">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-title-lg">{task.status === "CLAIMED" ? "Live pickup" : "Live delivery"}</h2>
      {eligible.length > 1 && <select
        className="max-w-full rounded-btn border border-light-border p-2"
        aria-label="Track assignment"
        value={task.taskId}
        onChange={e => select(e.target.value)}>
        {eligible.map(t => <option key={t.taskId} value={t.taskId}>{t.centreName} → {t.shelterName} · {t.taskId.slice(-6)}</option>)}
      </select>}
    </div>
    <TripMap
      key={[auth.user.userId, org, task.taskId, task.claimedAt, task.status].join(":")}
      task={task}
      org={org}
      token={auth.accessToken} />
  </section>;
}
function TripMap({ task, org, token }: { task: Task; org: string; token: string; }) {
  const live = useLive();
  const path = "/tracking/tasks/" + encodeURIComponent(task.taskId);
  const subscribe = live?.subscribe, version = live?.version, tracking = live?.tracking, online = live?.online;
  const [trip, set] = React.useState<Trip>();
  const [sharing, share] = React.useState(false);
  const [error, say] = React.useState("");
  const [now, tick] = React.useState(() => Date.now());
  const seq = React.useRef(0);
  const [missed, fail] = React.useState(false);
  const load = React.useCallback(async () => {
    const n = ++seq.current;
    try {
      const res = await request<Trip>(token, path, org);
      if (seq.current === n) {
        set(res);
        fail(false);
      }
    } catch {
      if (seq.current === n) {
        set(undefined);
        fail(true);
        share(false);
      }
    }
  }, [org, path, token]);
  React.useEffect(() => {
    subscribe?.({ orgId: org, taskId: task.taskId });
    const timer = setInterval(() => tick(Date.now()), 5000);
    return () => {
      clearInterval(timer);
      subscribe?.(null);
    };
  }, [org, task.taskId, subscribe, online]);
  React.useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load, version, tracking, online]);
  const expired = task.status === "CLAIMED" && Date.parse(task.claimExpiresAt ?? "") <= now;
  React.useEffect(() => {
    if (!sharing || expired) return;
    let cancelled = false, watch: number | undefined, sessionId = "", last = 0, busy = false;
    const stop = async () => {
      if (!sessionId) return;
      try { await request(token, path + "/stop", org, { sessionId }); }
      catch {
        // A final in-flight fix can win the revision check. Retry once for this session only.
        await new Promise(resolve => setTimeout(resolve, 500));
        await request(token, path + "/stop", org, { sessionId }).catch(() => { });
      }
      void load();
    };
    async function start() {
      try {
        if (!navigator.geolocation) throw Error("GPS is unavailable.");
        sessionId = (await request<{ sessionId: string; }>(token, path + "/start", org, {})).sessionId;
        if (cancelled) {
          void stop();
          return;
        }
        watch = navigator.geolocation.watchPosition(async pos => {
          if (cancelled || busy || !navigator.onLine || Date.now() - last < 15000) return;
          busy = true;
          last = Date.now();
          try {
            await request(token, path + "/location", org, {
              sessionId,
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracyMeters: pos.coords.accuracy,
              observedAt: new Date(pos.timestamp).toISOString()
            });
            if (!cancelled) {
              say("");
              void load();
            } else void stop();
          } catch (e) {
            if (!cancelled) {
              say(e instanceof Error ? e.message : "GPS update unavailable.");
              if (e && typeof e === "object" && "status" in e && [401, 403, 409].includes(Number(e.status))) share(false);
            }
          } finally { busy = false; }
        }, e => {
          if (!cancelled) {
            say(e.code === 1 ? "Location permission denied." : "GPS unavailable. Tracking paused.");
            if (e.code === 1) share(false);
          }
        },
          { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
      } catch (e) {
        if (!cancelled) {
          say(e instanceof Error ? e.message : "Could not start sharing.");
          share(false);
        }
      }
    }
    void start();
    return () => {
      cancelled = true;
      if (watch != null) navigator.geolocation.clearWatch(watch);
      void stop();
    };
  }, [sharing, expired, token, path, org, load]);
  if (expired) return <p>Claim expired · tracking stopped.</p>;
  if (!trip) return <p>{missed ? "Tracking unavailable or assignment ended." : "Loading tracking…"}</p>;
  const { centre, shelter, position: p } = trip;
  const destination = task.status === "CLAIMED" ? centre : shelter;
  const age = p ? Math.max(0, Math.floor((now - Date.parse(p.observedAt)) / 1000)) : Infinity;
  const points: Marker[] = [];
  if (precise(centre?.location)) points.push({ ...centre.location, id: "centre", label: centre.name, kind: "centre" });
  if (precise(shelter?.location)) points.push({ ...shelter.location, id: "shelter", label: shelter.name, kind: "shelter" });
  if (p && age < 120) points.push({ ...p, id: "volunteer", label: "Volunteer", kind: "user" });
  return <>
    <p className="text-body-md">{trip.volunteerName ?? "Volunteer"} · {task.quantity} blankets · {task.status.replace("_", " ")}</p>
    <LiveMap points={points} selected={task.status === "CLAIMED" ? "centre" : "shelter"} />
    <div className="grid gap-3 text-body-sm sm:grid-cols-2">
      {[centre, shelter].map((place, i) => place && <div key={i}><strong>{i ? "S · Shelter" : "C · Centre"} · {place.name}</strong><p>{place.address}</p>{!precise(place.location) && <p>Location needs confirmation</p>}</div>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-btn bg-primary-tint p-3">
      <div role="status" className="text-body-sm">
        <strong>{!navigator.onLine ? "Offline" : p && age <= 45 ? "Live · volunteer" : trip.sharing ? "Tracking paused · waiting for GPS" : "Sharing off"}</strong>
        {p && age < 120 && <p>Updated {age}s ago · ±{Math.round(p.accuracyMeters)} m {p.accuracyMeters > 100 ? "· low accuracy" : ""}</p>}
        {!online && <p>Live connection unavailable · periodic updates</p>}
      </div>
      {trip.role === "VOLUNTEER" && <>
        <button type="button" className={action} onClick={() => {
          say("");
          share(!sharing);
        }}>{sharing ? "Stop sharing" : "Start live location sharing"}</button>
        {precise(destination?.location) && <Directions to={destination.location} label={task.status === "CLAIMED" ? "Navigate to centre" : "Navigate to shelter"} />}
      </>}
    </div>
    {trip.role === "VOLUNTEER" && <p className="text-body-sm">Share on this screen with your NGO and the {task.status === "CLAIMED" ? "centre" : "shelter"} manager. Sharing ends when you leave or this stage ends.</p>}
    {error && <p role="alert">{error}</p>}
  </>;
}
