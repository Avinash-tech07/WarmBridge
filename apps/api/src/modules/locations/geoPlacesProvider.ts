import { createHmac, timingSafeEqual } from "node:crypto";
import {
  AutocompleteCommand,
  GeoPlacesClient,
  GetPlaceCommand,
  type Address as AwsPlaceAddress
} from "@aws-sdk/client-geo-places";
import type { ApiEnv } from "../../config/env.js";
import type { AddressValidationStatus, GeoAddress } from "../../domain/types.js";
import { AppError } from "../../middleware/errorHandler.js";

export interface AddressSuggestion {
  placeId: string;
  label: string;
  secondaryText?: string;
  placeType: string;
  validationPreview: Exclude<AddressValidationStatus, "MANUAL_UNVERIFIED">;
}

export interface ResolvedPlaceResult {
  address: GeoAddress;
  placeType: string;
  approximateReason?: string;
}

export interface GeoPlacesProvider {
  isConfigured(): boolean;
  searchSuggestions(query: string): Promise<AddressSuggestion[]>;
  resolvePlace(placeId: string, nowIso: string): Promise<ResolvedPlaceResult>;
}

const PRECISE_PLACE_TYPES = new Set([
  "PointAddress",
  "SecondaryAddress",
  "InferredSecondaryAddress",
  "InterpolatedAddress",
  "PointOfInterest",
  "Street",
  "Block",
  "SubBlock",
  "Intersection"
]);

export function classifyPlacesV2Precision(placeType: string): {
  validationStatus: Exclude<AddressValidationStatus, "MANUAL_UNVERIFIED">;
  approximateReason?: string;
} {
  if (PRECISE_PLACE_TYPES.has(placeType)) {
    return { validationStatus: "PROVIDER_MATCHED" };
  }
  return {
    validationStatus: "APPROXIMATE",
    approximateReason:
      "Location resolved at area, locality, or PIN centroid granularity rather than an exact street building. Add flat/house details and landmark."
  };
}

function mapAwsAddressToGeoAddress(params: {
  placeId: string;
  title: string;
  placeType: string;
  awsAddress?: AwsPlaceAddress;
  position?: number[];
  nowIso: string;
}): ResolvedPlaceResult {
  const { awsAddress, position } = params;
  const formattedAddress =
    awsAddress?.Label?.trim() || params.title.trim() || params.placeId;
  const streetPart = [awsAddress?.AddressNumber, awsAddress?.Street]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ")
    .trim();
  const addressLine1 =
    streetPart ||
    awsAddress?.Building?.trim() ||
    awsAddress?.SubBlock?.trim() ||
    awsAddress?.Block?.trim() ||
    undefined;

  const lon = Array.isArray(position) && position.length >= 2 ? position[0] : undefined;
  const lat = Array.isArray(position) && position.length >= 2 ? position[1] : undefined;
  const hasValidCoords =
    typeof lat === "number" &&
    Number.isFinite(lat) &&
    lat >= -90 &&
    lat <= 90 &&
    typeof lon === "number" &&
    Number.isFinite(lon) &&
    lon >= -180 &&
    lon <= 180;

  const precision = hasValidCoords
    ? classifyPlacesV2Precision(params.placeType)
    : {
        validationStatus: "APPROXIMATE" as const,
        approximateReason:
          "Provider match did not include exact coordinates; treated as approximate."
      };

  const countryCode =
    awsAddress?.Country?.Code2?.trim().toUpperCase() || "IN";

  const address: GeoAddress = {
    formattedAddress,
    ...(addressLine1 ? { addressLine1 } : {}),
    ...(awsAddress?.SubDistrict?.trim()
      ? { locality: awsAddress.SubDistrict.trim() }
      : awsAddress?.Locality?.trim()
        ? { locality: awsAddress.Locality.trim() }
        : {}),
    ...(awsAddress?.Locality?.trim()
      ? { city: awsAddress.Locality.trim() }
      : awsAddress?.SubRegion?.Name?.trim()
        ? { city: awsAddress.SubRegion.Name.trim() }
        : {}),
    ...(awsAddress?.District?.trim()
      ? { district: awsAddress.District.trim() }
      : awsAddress?.SubRegion?.Name?.trim()
        ? { district: awsAddress.SubRegion.Name.trim() }
        : {}),
    ...(awsAddress?.Region?.Name?.trim()
      ? { state: awsAddress.Region.Name.trim() }
      : {}),
    ...(awsAddress?.PostalCode?.trim()
      ? { postalCode: awsAddress.PostalCode.trim() }
      : {}),
    countryCode,
    ...(hasValidCoords ? { latitude: lat, longitude: lon } : {}),
    provider: "AWS_LOCATION_PLACES_V2",
    providerPlaceId: params.placeId,
    accuracy: params.placeType,
    validationStatus: precision.validationStatus,
    geocodedAt: params.nowIso
  };

  return {
    address,
    placeType: params.placeType,
    ...(precision.approximateReason
      ? { approximateReason: precision.approximateReason }
      : {})
  };
}

export class AwsGeoPlacesProvider implements GeoPlacesProvider {
  private readonly client: GeoPlacesClient;

  constructor(region: string) {
    this.client = new GeoPlacesClient({ region });
  }

  isConfigured(): boolean {
    return true;
  }

  async searchSuggestions(query: string): Promise<AddressSuggestion[]> {
    try {
      const response = await this.client.send(
        new AutocompleteCommand({
          QueryText: query,
          MaxResults: 5,
          IntendedUse: "SingleUse",
          Language: "en",
          Filter: {
            IncludeCountries: ["IND"]
          }
        })
      );

      return (response.ResultItems ?? []).slice(0, 5).map((item) => {
        const placeType = String(item.PlaceType ?? "Locality");
        const label =
          item.Address?.Label?.trim() || item.Title?.trim() || item.PlaceId || "";
        const secondaryParts = [
          item.Address?.Locality,
          item.Address?.District ?? item.Address?.SubRegion?.Name,
          item.Address?.Region?.Name,
          item.Address?.PostalCode
        ].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
        const precision = classifyPlacesV2Precision(placeType);

        return {
          placeId: String(item.PlaceId ?? ""),
          label,
          ...(secondaryParts.length > 0
            ? { secondaryText: secondaryParts.join(", ") }
            : {}),
          placeType,
          validationPreview: precision.validationStatus
        };
      });
    } catch {
      throw new AppError(
        502,
        "LOCATION_PROVIDER_ERROR",
        "Unable to fetch address suggestions from location provider right now."
      );
    }
  }

  async resolvePlace(
    placeId: string,
    nowIso: string
  ): Promise<ResolvedPlaceResult> {
    try {
      // IntendedUse: "Storage" is required when persisting resolved address/coordinates in DynamoDB.
      const response = await this.client.send(
        new GetPlaceCommand({
          PlaceId: placeId,
          IntendedUse: "Storage",
          Language: "en"
        })
      );

      if (!response.PlaceId) {
        throw new AppError(
          404,
          "NOT_FOUND",
          "Selected address could not be resolved."
        );
      }

      return mapAwsAddressToGeoAddress({
        placeId: response.PlaceId,
        title: response.Title ?? response.PlaceId,
        placeType: String(response.PlaceType ?? "Locality"),
        awsAddress: response.Address,
        position: response.Position,
        nowIso
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        502,
        "LOCATION_PROVIDER_ERROR",
        "Unable to resolve the selected address right now."
      );
    }
  }
}

export function createUnconfiguredGeoPlacesProvider(): GeoPlacesProvider {
  const fail = (): never => {
    throw new AppError(
      503,
      "LOCATION_PROVIDER_UNCONFIGURED",
      "Address autocomplete provider is not configured. You can save a Manual / Unverified address instead."
    );
  };
  return {
    isConfigured: () => false,
    searchSuggestions: fail,
    resolvePlace: fail
  };
}

export function createGeoPlacesProvider(env: ApiEnv): GeoPlacesProvider {
  if (!env.locationPlacesEnabled) {
    return createUnconfiguredGeoPlacesProvider();
  }
  return new AwsGeoPlacesProvider(env.awsRegion);
}

interface PlaceProofClaims {
  uid: string;
  pid: string;
  fmt: string;
  city: string;
  state: string;
  pin: string;
  cc: string;
  lat: number | null;
  lon: number | null;
  vs: string;
  acc: string;
  exp: number;
}

function buildClaimsFromAddress(
  userId: string,
  address: Pick<
    GeoAddress,
    | "providerPlaceId"
    | "formattedAddress"
    | "city"
    | "state"
    | "postalCode"
    | "countryCode"
    | "latitude"
    | "longitude"
    | "validationStatus"
    | "accuracy"
  >,
  expEpochSec: number
): PlaceProofClaims {
  return {
    uid: userId,
    pid: address.providerPlaceId ?? "",
    fmt: address.formattedAddress,
    city: address.city ?? "",
    state: address.state ?? "",
    pin: address.postalCode ?? "",
    cc: address.countryCode,
    lat: typeof address.latitude === "number" ? address.latitude : null,
    lon: typeof address.longitude === "number" ? address.longitude : null,
    vs: address.validationStatus,
    acc: address.accuracy ?? "",
    exp: expEpochSec
  };
}

export function signPlaceProofToken(params: {
  secret: string;
  userId: string;
  address: GeoAddress;
  nowMs: number;
}): string {
  const claims = buildClaimsFromAddress(
    params.userId,
    params.address,
    Math.floor(params.nowMs / 1000) + 1800
  );
  const payloadB64 = Buffer.from(JSON.stringify(claims), "utf8").toString(
    "base64url"
  );
  const sig = createHmac("sha256", params.secret)
    .update(`place-proof:${payloadB64}`)
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

export function verifyPlaceProofToken(params: {
  token: string;
  secret: string;
  userId: string;
  address: GeoAddress;
  nowMs: number;
}): boolean {
  const dotIdx = params.token.indexOf(".");
  if (dotIdx <= 0) return false;
  const payloadB64 = params.token.slice(0, dotIdx);
  const providedSig = params.token.slice(dotIdx + 1);
  if (!payloadB64 || !providedSig) return false;

  const expectedSig = createHmac("sha256", params.secret)
    .update(`place-proof:${payloadB64}`)
    .digest("base64url");
  const a = Buffer.from(expectedSig, "utf8");
  const b = Buffer.from(providedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return false;
  }

  let claims: PlaceProofClaims;
  try {
    claims = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as PlaceProofClaims;
  } catch {
    return false;
  }

  if (claims.exp < Math.floor(params.nowMs / 1000)) {
    return false;
  }

  const expected = buildClaimsFromAddress(
    params.userId,
    params.address,
    claims.exp
  );
  return (
    claims.uid === expected.uid &&
    claims.pid === expected.pid &&
    claims.fmt === expected.fmt &&
    claims.city === expected.city &&
    claims.state === expected.state &&
    claims.pin === expected.pin &&
    claims.cc === expected.cc &&
    claims.lat === expected.lat &&
    claims.lon === expected.lon &&
    claims.vs === expected.vs &&
    claims.acc === expected.acc
  );
}
