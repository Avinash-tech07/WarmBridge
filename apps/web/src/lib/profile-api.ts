import {
  apiRequest,
  assertAccessTokenJwt,
  type ApiRequestOptions,
  type AddressValidationStatus,
  type GeoAddress,
  type UserProfile
} from "./api-client";

export type { AddressValidationStatus, GeoAddress };

export const ALLOWED_AVATAR_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp"
] as const;
export type AllowedAvatarMimeType = (typeof ALLOWED_AVATAR_MIME_TYPES)[number];
export const MAX_AVATAR_FILE_BYTES = 3 * 1024 * 1024; // 3 MB

export interface ProfilePayloadData {
  user: UserProfile;
  avatarUrl: string | null;
  avatarExpiresAt: string | null;
}

export interface AddressSuggestionItem {
  placeId: string;
  label: string;
  secondaryText?: string;
  placeType: string;
  validationPreview: Exclude<AddressValidationStatus, "MANUAL_UNVERIFIED">;
}

export interface ResolvedAddressResponse {
  address: GeoAddress;
  placeType: string;
  approximateReason?: string;
  placeProofToken: string;
}

export interface UpdateProfilePayload {
  name?: string;
  phone?: string | null;
  address?: GeoAddress | null;
  placeProofToken?: string;
  expectedVersion?: number;
}

export function validateAvatarFile(file: {
  type: string;
  size: number;
}): string | null {
  const mime = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!(ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(mime)) {
    return "Unsupported image format. Upload JPEG, PNG, or WebP (max 3 MB).";
  }
  if (file.size < 1 || file.size > MAX_AVATAR_FILE_BYTES) {
    return "Profile photo must be between 1 byte and 3 MB.";
  }
  return null;
}

export function validateProfileFormInput(params: {
  name: string;
  phone: string;
  includeAddress: boolean;
  address?: {
    formattedAddress: string;
    city: string;
    state: string;
    postalCode: string;
    countryCode: string;
    validationStatus: AddressValidationStatus;
  };
}): string | null {
  const trimmedName = params.name.replace(/\s+/g, " ").trim();
  if (trimmedName.length < 2 || trimmedName.length > 120) {
    return "Full name must be between 2 and 120 characters.";
  }

  const trimmedPhone = params.phone.trim();
  if (trimmedPhone.length > 0) {
    if (!/^[+\d][\d\s\-().]{6,22}$/.test(trimmedPhone)) {
      return "Enter a valid phone number (for example +919820455190).";
    }
  }

  if (params.includeAddress && params.address) {
    const a = params.address;
    if (!a.formattedAddress.trim()) {
      return "Enter or select an address before saving.";
    }
    if (a.validationStatus === "MANUAL_UNVERIFIED") {
      if (!a.city.trim() || !a.state.trim()) {
        return "City and State are required for Manual / Unverified addresses.";
      }
    }
    const pin = a.postalCode.trim();
    if (
      pin &&
      (a.countryCode || "IN").toUpperCase() === "IN" &&
      !/^\d{6}$/.test(pin)
    ) {
      return "Indian PIN codes must be exactly 6 digits.";
    }
  }

  return null;
}

export function formatCoordinatesSummary(address?: GeoAddress | null): string | null {
  if (
    !address ||
    typeof address.latitude !== "number" ||
    typeof address.longitude !== "number"
  ) {
    return null;
  }
  const latLabel = `${Math.abs(address.latitude).toFixed(4)}° ${address.latitude >= 0 ? "N" : "S"}`;
  const lonLabel = `${Math.abs(address.longitude).toFixed(4)}° ${address.longitude >= 0 ? "E" : "W"}`;
  return `${latLabel}, ${lonLabel}`;
}

export async function fetchMyProfile(
  accessToken: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<ProfilePayloadData> {
  const token = assertAccessTokenJwt(accessToken);
  const res = await apiRequest<ProfilePayloadData>("/me/profile", {
    ...options,
    method: "GET",
    headers: {
      ...(options.headers ?? {}),
      Authorization: `Bearer ${token}`
    }
  });
  return res.data;
}

export async function updateMyProfile(
  accessToken: string,
  payload: UpdateProfilePayload,
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<ProfilePayloadData> {
  const token = assertAccessTokenJwt(accessToken);
  const res = await apiRequest<ProfilePayloadData>("/me/profile", {
    ...options,
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });
  return res.data;
}

export async function presignMyAvatar(
  accessToken: string,
  input: { contentType: AllowedAvatarMimeType; sizeBytes: number },
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<{
  uploadId: string;
  s3Key: string;
  uploadUrl: string;
  expiresAt: string;
}> {
  const token = assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{
    uploadId: string;
    s3Key: string;
    uploadUrl: string;
    expiresAt: string;
  }>("/me/avatar/presign", {
    ...options,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(input)
  });
  return res.data;
}

export async function uploadAvatarToPresignedUrl(
  uploadUrl: string,
  file: Blob,
  contentType: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const res = await fetchImpl(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": contentType
    },
    body: file
  });
  if (!res.ok) {
    throw new Error(`Avatar upload to private storage failed (HTTP ${res.status}).`);
  }
}

export async function confirmMyAvatar(
  accessToken: string,
  uploadId: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<ProfilePayloadData> {
  const token = assertAccessTokenJwt(accessToken);
  const res = await apiRequest<ProfilePayloadData>("/me/avatar/confirm", {
    ...options,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ uploadId })
  });
  return res.data;
}

export async function deleteMyAvatar(
  accessToken: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<ProfilePayloadData> {
  const token = assertAccessTokenJwt(accessToken);
  const res = await apiRequest<ProfilePayloadData>("/me/avatar", {
    ...options,
    method: "DELETE",
    headers: {
      ...(options.headers ?? {}),
      Authorization: `Bearer ${token}`
    }
  });
  return res.data;
}

export async function fetchAddressSuggestions(
  accessToken: string,
  query: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<AddressSuggestionItem[]> {
  const token = assertAccessTokenJwt(accessToken);
  const qs = new URLSearchParams({ q: query.trim() });
  const res = await apiRequest<{ items: AddressSuggestionItem[] }>(
    `/locations/suggestions?${qs.toString()}`,
    {
      ...options,
      method: "GET",
      headers: {
        ...(options.headers ?? {}),
        Authorization: `Bearer ${token}`
      }
    }
  );
  return res.data.items;
}

export async function resolveAddressPlace(
  accessToken: string,
  placeId: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<ResolvedAddressResponse> {
  const token = assertAccessTokenJwt(accessToken);
  const res = await apiRequest<ResolvedAddressResponse>("/locations/resolve", {
    ...options,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ placeId })
  });
  return res.data;
}

export interface AddressDraftState {
  formattedAddress: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  locality: string;
  city: string;
  district: string;
  state: string;
  postalCode: string;
  countryCode: string;
  latitude?: number;
  longitude?: number;
  provider?: "AWS_LOCATION_PLACES_V2";
  providerPlaceId?: string;
  accuracy?: string;
  validationStatus: AddressValidationStatus;
  geocodedAt?: string;
  placeProofToken?: string;
  approximateReason?: string;
}

export function addressDraftFromGeo(
  address?: GeoAddress | null
): AddressDraftState {
  if (!address) {
    return {
      formattedAddress: "",
      addressLine1: "",
      addressLine2: "",
      landmark: "",
      locality: "",
      city: "",
      district: "",
      state: "",
      postalCode: "",
      countryCode: "IN",
      validationStatus: "MANUAL_UNVERIFIED"
    };
  }
  return {
    formattedAddress: address.formattedAddress,
    addressLine1: address.addressLine1 ?? "",
    addressLine2: address.addressLine2 ?? "",
    landmark: address.landmark ?? "",
    locality: address.locality ?? "",
    city: address.city ?? "",
    district: address.district ?? "",
    state: address.state ?? "",
    postalCode: address.postalCode ?? "",
    countryCode: address.countryCode || "IN",
    latitude: address.latitude,
    longitude: address.longitude,
    provider: address.provider,
    providerPlaceId: address.providerPlaceId,
    accuracy: address.accuracy,
    validationStatus: address.validationStatus,
    geocodedAt: address.geocodedAt,
    approximateReason:
      address.validationStatus === "APPROXIMATE"
        ? "Location is resolved at area, locality, or PIN centroid granularity rather than a specific building."
        : undefined
  };
}

export function hasNonEmptyAddressDraft(draft: AddressDraftState): boolean {
  return Boolean(
    draft.formattedAddress.trim() ||
      draft.addressLine1.trim() ||
      draft.addressLine2.trim() ||
      draft.city.trim() ||
      draft.state.trim() ||
      draft.postalCode.trim()
  );
}

/**
 * Editing core location fields (street/city/state/postalCode/formattedAddress)
 * invalidates stale provider verification metadata and coordinates.
 */
export function applyStandardizedAddressFieldEdit(
  value: AddressDraftState,
  field:
    | "formattedAddress"
    | "addressLine1"
    | "locality"
    | "city"
    | "district"
    | "state"
    | "postalCode",
  nextVal: string
): AddressDraftState {
  return {
    ...value,
    [field]: nextVal,
    validationStatus: "MANUAL_UNVERIFIED",
    latitude: undefined,
    longitude: undefined,
    provider: undefined,
    providerPlaceId: undefined,
    accuracy: undefined,
    geocodedAt: undefined,
    placeProofToken: undefined,
    approximateReason: undefined
  };
}

export function toGeoAddressSubmission(
  draft: AddressDraftState
): { address: GeoAddress | null; placeProofToken?: string } {
  if (!hasNonEmptyAddressDraft(draft)) {
    return { address: null };
  }

  if (draft.validationStatus === "MANUAL_UNVERIFIED") {
    const composed = [
      draft.addressLine2.trim(),
      draft.addressLine1.trim(),
      draft.locality.trim(),
      draft.city.trim(),
      draft.state.trim(),
      draft.postalCode.trim()
    ]
      .filter(Boolean)
      .join(", ");
    return {
      address: {
        formattedAddress: draft.formattedAddress.trim() || composed,
        ...(draft.addressLine1.trim()
          ? { addressLine1: draft.addressLine1.trim() }
          : {}),
        ...(draft.addressLine2.trim()
          ? { addressLine2: draft.addressLine2.trim() }
          : {}),
        ...(draft.landmark.trim() ? { landmark: draft.landmark.trim() } : {}),
        ...(draft.locality.trim() ? { locality: draft.locality.trim() } : {}),
        ...(draft.city.trim() ? { city: draft.city.trim() } : {}),
        ...(draft.district.trim() ? { district: draft.district.trim() } : {}),
        ...(draft.state.trim() ? { state: draft.state.trim() } : {}),
        ...(draft.postalCode.trim()
          ? { postalCode: draft.postalCode.trim() }
          : {}),
        countryCode: (draft.countryCode || "IN").toUpperCase(),
        validationStatus: "MANUAL_UNVERIFIED"
      }
    };
  }

  return {
    address: {
      formattedAddress: draft.formattedAddress.trim(),
      ...(draft.addressLine1.trim()
        ? { addressLine1: draft.addressLine1.trim() }
        : {}),
      ...(draft.addressLine2.trim()
        ? { addressLine2: draft.addressLine2.trim() }
        : {}),
      ...(draft.landmark.trim() ? { landmark: draft.landmark.trim() } : {}),
      ...(draft.locality.trim() ? { locality: draft.locality.trim() } : {}),
      ...(draft.city.trim() ? { city: draft.city.trim() } : {}),
      ...(draft.district.trim() ? { district: draft.district.trim() } : {}),
      ...(draft.state.trim() ? { state: draft.state.trim() } : {}),
      ...(draft.postalCode.trim()
        ? { postalCode: draft.postalCode.trim() }
        : {}),
      countryCode: (draft.countryCode || "IN").toUpperCase(),
      latitude: draft.latitude,
      longitude: draft.longitude,
      provider: draft.provider,
      providerPlaceId: draft.providerPlaceId,
      accuracy: draft.accuracy,
      validationStatus: draft.validationStatus,
      geocodedAt: draft.geocodedAt
    },
    ...(draft.placeProofToken ? { placeProofToken: draft.placeProofToken } : {})
  };
}
