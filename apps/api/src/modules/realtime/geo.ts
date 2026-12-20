import { AppError } from "../../middleware/errorHandler.js";
import type { GeoAddress } from "../../domain/types.js";
import { validateAndNormalizeAddressInput } from "../profile/profile.routes.js";

export interface Point { latitude: number; longitude: number; }
export type FacilityLocation = GeoAddress & Point & {
  pinConfirmedAt?: string; pinConfirmedBy?: string; updatedAt: string;
};

export function valid(p: unknown): p is Point {
  const v = p as Point;
  return !!v && Number.isFinite(v.latitude) && Math.abs(v.latitude) <= 90 &&
    Number.isFinite(v.longitude) && Math.abs(v.longitude) <= 180;
}
export function point(p: unknown): Point {
  if (!valid(p)) throw new AppError(400, "VALIDATION_ERROR", "Choose a valid current location.");
  return { latitude: p.latitude, longitude: p.longitude };
}
export function ready(p?: FacilityLocation): p is FacilityLocation {
  return valid(p) && (p.validationStatus === "PROVIDER_MATCHED" ||
    (p.validationStatus === "APPROXIMATE" && !!p.pinConfirmedAt));
}
export function km(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 12742.0176 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function nearby(origin: Point, location?: FacilityLocation) {
  return ready(location) && km(origin, location) <= 10 + 1e-9;
}
export function requireNearby(origin: unknown, location?: FacilityLocation) {
  if (!nearby(point(origin), location)) throw new AppError(409, "CONFLICT", "Choose a confirmed centre within 10 km.");
}
export function facility(body: Record<string, unknown>, userId: string, proofSecret?: string): FacilityLocation {
  const nowIso = new Date().toISOString();
  const address = validateAndNormalizeAddressInput({
    rawAddress: body.location,
    placeProofToken: body.placeProofToken,
    existingAddress: null,
    userId,
    proofSecret,
    nowMs: Date.now(),
    nowIso
  });
  if (!address || !valid(address) || !["IND", "IN"].includes(address.countryCode))
    throw new AppError(400, "VALIDATION_ERROR", "Select an Indian provider location.");
  // Profile precision allows streets. A pickup entrance requires a building or a confirmed pin.
  if (!["PointAddress", "SecondaryAddress", "PointOfInterest"].includes(address.accuracy ?? ""))
    address.validationStatus = "APPROXIMATE";
  if (address.validationStatus === "APPROXIMATE" && body.pin) {
    const pin = point(body.pin);
    if (km(address, pin) > 10) throw new AppError(400, "VALIDATION_ERROR", "Choose a closer address before confirming the pin.");
    return { ...address, ...pin, pinConfirmedAt: nowIso, pinConfirmedBy: userId, updatedAt: nowIso };
  }
  return { ...address, updatedAt: nowIso };
}
// 0.25 degree cells. Across India a 10 km circle intersects at most 9 cells.
export function cells(p: Point, adjacent = false) {
  const x = Math.floor(p.longitude * 4), y = Math.floor(p.latitude * 4);
  const offsets = adjacent ? [-1, 0, 1] : [0];
  return offsets.flatMap(i => offsets.map(j => "GEO#" + (x + i) + "#" + (y + j)));
}
export function geoIndex(id: string, location?: FacilityLocation) {
  return ready(location) ? { GSI1PK: cells(location)[0], GSI1SK: "CENTRE#" + id } : {};
}
