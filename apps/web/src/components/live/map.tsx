"use client";
import * as React from "react";
import type { Map as VectorMap } from "maplibre-gl";
import { LocateFixed, Navigation, MapPin } from "lucide-react";
import { VerifiedAddressSelector } from "@/components/location/verified-address-selector";
import { addressDraftFromGeo, toGeoAddressSubmission, type AddressDraftState } from "@/lib/profile-api";
import type { GeoAddress } from "@/lib/api-client";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { request } from "./realtime";

export type Point = { latitude: number; longitude: number; };
export type Place = GeoAddress & { pinConfirmedAt?: string; };
export type Marker = Point & { id: string; label: string; kind: "centre" | "shelter" | "user"; };
export function precise(p?: Place): p is Place & Point {
  return !!p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && (p.validationStatus === "PROVIDER_MATCHED" || !!p.pinConfirmedAt);
}
export const action = "inline-flex min-h-10 items-center justify-center gap-2 rounded-btn border border-light-border bg-light-surface px-3 py-2 text-label-md text-primary-blue hover:bg-primary-tint";
const key = process.env.NEXT_PUBLIC_MAP_API_KEY;
export function Directions({ to, label }: { to: Point; label: string; }) {
  return <a
    target="_blank"
    rel="noopener noreferrer"
    className={action}
    href={"https://www.google.com/maps/dir/?api=1&destination=" + to.latitude + "," + to.longitude}><Navigation size={15} />{label}</a>;
}
export function LiveMap({ points, selected, select, pin }: { points: Marker[]; selected?: string; select?: (id: string) => void; pin?: (p: Point) => void; }) {
  const host = React.useRef<HTMLDivElement>(null);
  const [map, setMap] = React.useState<VectorMap>();
  const [error, setError] = React.useState(false);
  const first = points[0];
  const initial = React.useRef(first);
  const [attempt, retry] = React.useReducer(n => n + 1, 0);
  const active = !!first;
  const onPin = React.useEffectEvent((p: Point) => pin?.(p));
  const onSelect = React.useEffectEvent((id: string) => select?.(id));
  React.useEffect(() => {
    if (!key || !active) return;
    let disposed = false, instance: VectorMap | undefined;
    const timer = setTimeout(() => setError(true), 15000);
    void import("maplibre-gl").then(lib => {
      if (disposed || !host.current) return;
      const p = initial.current;
      instance = new lib.Map({
        container: host.current,
        style: "https://maps.geo.ap-south-1.amazonaws.com/v2/styles/Standard/descriptor?key=" + encodeURIComponent(key),
        center: p ? [p.longitude, p.latitude] : undefined,
        zoom: 14,
        attributionControl: { compact: true }
      });
      instance.addControl(new lib.NavigationControl({ showCompass: false }));
      instance.on("click", e => onPin({ latitude: e.lngLat.lat, longitude: e.lngLat.lng }));
      instance.on("load", () => {
        if (!disposed) {
          clearTimeout(timer);
          setError(false);
          setMap(instance);
        }
      });
    }).catch(() => { if (!disposed) setError(true); });
    return () => {
      disposed = true;
      clearTimeout(timer);
      instance?.remove();
    };
  }, [active, attempt]);
  const serialized = JSON.stringify(points);
  React.useEffect(() => {
    if (!map || !active) return;
    let cancelled = false;
    const markers: import("maplibre-gl").Marker[] = [];
    void import("maplibre-gl").then(lib => {
      if (cancelled) return;
      const bounds = new lib.LngLatBounds();
      for (const p of JSON.parse(serialized) as Marker[]) {
        const el = document.createElement("button");
        el.type = "button";
        el.title = p.label;
        el.setAttribute("aria-label", p.label);
        el.className = "size-8 rounded-full border-2 border-light-surface shadow-card text-label-md " +
          (p.kind === "user" ? "bg-bright-blue text-on-primary-blue" : p.kind === "shelter" ? "bg-warm-amber text-light-on-surface" : "bg-primary-blue text-on-primary-blue") +
          (p.id === selected ? " ring-4 ring-primary-blue/40" : "");
        el.textContent = p.kind === "user" ? "●" : p.kind === "centre" ? "C" : "S";
        el.onclick = e => {
          e.stopPropagation();
          onSelect(p.id);
        };
        const coords: [number, number] = [p.longitude, p.latitude];
        markers.push(new lib.Marker({ element: el }).setLngLat(coords).addTo(map));
        bounds.extend(coords);
      }
      map.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 0 });
    });
    return () => {
      cancelled = true;
      markers.forEach(m => m.remove());
    };
  }, [map, serialized, selected, active]);
  if (!first) return null;
  return <div className="relative overflow-hidden rounded-card border border-light-border bg-light-surface-subtle">
    {error && key && <button type="button" className={action} onClick={() => {
      setError(false);
      setMap(undefined);
      retry();
    }}>Retry map</button>}
    {key && <div ref={host} className="h-72 w-full lg:h-96" aria-label="Interactive map" />}
    {(!key || error || !map) && <p role="status" className="absolute inset-x-0 top-0 bg-light-surface p-3 text-body-sm first:static">{!key ? "Map key not configured. Location details are available below." : error ? "Map unavailable. Check connectivity or map access." : "Loading map…"}</p>}
  </div>;
}
export function LocationPrompt({ choose }: { choose: (p: Point) => void; }) {
  const session = useOptionalAuthSession()?.state;
  const [search, setSearch] = React.useState(false);
  const [draft, set] = React.useState(() => addressDraftFromGeo());
  const [message, say] = React.useState("Choose a location to find options within 10 km.");
  if (session?.status !== "authenticated") return null;
  const saved = session.user.address;
  function gps() {
    if (!navigator.geolocation) {
      say("GPS unavailable. Choose location manually.");
      return;
    }
    say("Locating you…");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      choose({ latitude: coords.latitude, longitude: coords.longitude });
      say("Current location · ±" + Math.round(coords.accuracy) + " m");
    }, () => say("Location denied or unavailable. Use your saved address or choose manually."), { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }
  return <section className="space-y-3 rounded-card border border-light-border bg-light-surface p-4">
    <h2 className="text-title-md">Within 10 km · straight-line distance</h2>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={action} onClick={gps}><LocateFixed size={16} />Use current location</button>
      {saved?.latitude != null && saved.longitude != null && <button
        type="button"
        className={action}
        onClick={() => {
          choose({ latitude: saved.latitude!, longitude: saved.longitude! });
          say("Saved location · " + saved.validationStatus.toLowerCase());
        }}>Use saved address</button>}
      <button type="button" className={action} onClick={() => setSearch(!search)}>Choose location manually</button>
    </div>
    {search && <VerifiedAddressSelector
      allowManual={false}
      accessToken={session.accessToken}
      value={draft}
      onChange={next => {
        set(next);
        if (next.latitude != null && next.longitude != null) {
          choose({ latitude: next.latitude, longitude: next.longitude });
          say((next.validationStatus === "APPROXIMATE" ? "Approximate area · " : "Selected · ") + next.formattedAddress);
        }
        else say("Select a search suggestion with coordinates.");
      }} />}
    <p role="status" className="text-body-sm text-light-on-surface-muted">{message}</p>
  </section>;
}
export type FacilityDraft = { address: AddressDraftState; pin?: Point; };
export const emptyFacility = (): FacilityDraft => ({ address: addressDraftFromGeo() });
export function payload(d: FacilityDraft) {
  const { address, placeProofToken } = toGeoAddressSubmission(d.address);
  return { location: address ?? undefined, placeProofToken, pin: d.pin };
}
export function FacilityEditor({ token, draft, set }: { token: string; draft: FacilityDraft; set: (d: FacilityDraft) => void; }) {
  const a = draft.address;
  return <div className="space-y-3">
    <VerifiedAddressSelector allowManual={false} accessToken={token} value={a} onChange={address => set({ address })} />
    {a.latitude != null && a.longitude != null && (a.validationStatus === "APPROXIMATE" || !["PointAddress", "SecondaryAddress", "PointOfInterest"].includes(a.accuracy ?? "")) && <>
      <p className="text-body-sm">Approximate area. Click the actual entrance to confirm its pin.</p>
      <LiveMap
        points={[{
          latitude: a.latitude,
          longitude: a.longitude,
          ...draft.pin,
          id: "pin",
          kind: "centre",
          label: "Facility pin"
        }]}
        pin={pin => set({ ...draft, pin })} />
      {draft.pin && <p>Confirmed pin · {draft.pin.latitude.toFixed(5)}, {draft.pin.longitude.toFixed(5)}</p>}
    </>}
  </div>;
}
export function EditFacility({ token, org, path, location, updatedAt, reload }: { token: string; org: string; path: string; location?: Place; updatedAt: string; reload: () => void; }) {
  const [draft, set] = React.useState(emptyFacility);
  const [error, say] = React.useState("");
  const [open, toggle] = React.useState(false);
  async function save() {
    try {
      await request(token, "/organisations/" + org + "/" + path + "/location", org, { ...payload(draft), expectedUpdatedAt: updatedAt }, "PATCH");
      toggle(false);
      reload();
    } catch (e) { say(e instanceof Error ? e.message : "Unable to save location."); }
  }
  return <div><button
    className="inline-flex items-center gap-1 text-label-sm text-primary-blue"
    onClick={() => toggle(!open)}><MapPin size={15} />{precise(location) ? location.pinConfirmedAt ? "Confirmed pin · Edit" : "Provider match · Edit" : "Location needs confirmation"}</button>
    {open && <div className="w-72 space-y-2 py-3"><FacilityEditor token={token} draft={draft} set={set} /><button className={action} onClick={save}>Save location</button><p role="alert">{error}</p></div>}
  </div>;
}
