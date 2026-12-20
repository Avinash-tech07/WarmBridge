import { publicEnv } from "./env";

export interface ApiEnvelopeSuccess<T> {
  data: T;
}

export interface ApiEnvelopeError {
  error: {
    code: string;
    message: string;
    requestId?: string;
    details?: unknown;
  };
}

export interface HealthStatusData {
  status: "ok";
  timestamp: string;
}

export interface HealthCheckResult {
  data: HealthStatusData;
  requestId: string | null;
}

export type AddressValidationStatus =
  | "PROVIDER_MATCHED"
  | "APPROXIMATE"
  | "MANUAL_UNVERIFIED";

export interface GeoAddress {
  formattedAddress: string;
  addressLine1?: string;
  addressLine2?: string;
  landmark?: string;
  locality?: string;
  city?: string;
  district?: string;
  state?: string;
  postalCode?: string;
  countryCode: string;
  latitude?: number;
  longitude?: number;
  provider?: "AWS_LOCATION_PLACES_V2";
  providerPlaceId?: string;
  accuracy?: string;
  validationStatus: AddressValidationStatus;
  confirmedByUserAt?: string;
  geocodedAt?: string;
}

export interface UserProfile {
  userId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  phone: string | null;
  phoneVerified?: boolean;
  hasAvatar?: boolean;
  address?: GeoAddress | null;
  version?: number;
  createdAt: string;
  updatedAt: string;
}

export type Role =
  | "DONOR"
  | "APPLICANT"
  | "NGO_ADMIN"
  | "CENTRE_MANAGER"
  | "SHELTER_MANAGER"
  | "VOLUNTEER"
  | "SUPER_ADMIN";

export type MembershipScopeType =
  | "PLATFORM"
  | "ORGANISATION"
  | "CENTRE"
  | "SHELTER";

export type MembershipStatus =
  | "INVITED"
  | "PENDING"
  | "ACTIVE"
  | "SUSPENDED"
  | "REVOKED"
  | "REJECTED";

export interface MembershipSummary {
  organisationSuspended?:boolean;
  membershipId: string;
  organisationId: string;
  userId: string;
  role: Role;
  scopeType: MembershipScopeType;
  scopeId: string;
  status: MembershipStatus;
  createdAt: string;
  updatedAt: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown;

  constructor({
    message,
    status,
    code,
    requestId,
    details
  }: {
    message: string;
    status: number;
    code: string;
    requestId?: string;
    details?: unknown;
  }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 15000;

export function buildApiUrl(
  path: string,
  baseUrl: string = publicEnv.apiBaseUrl
): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return "";
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${trimmed}${normalizedPath}`;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(segment.length / 4) * 4, "=");
    const jsonText =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    const parsed = JSON.parse(jsonText) as unknown;
    return isObjectRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Ensures callers send a Cognito access token (never an ID token) as Bearer auth.
 */
export function assertAccessTokenJwt(token: string): string {
  const trimmed = token.trim();
  const segments = trimmed.split(".");
  if (!trimmed || segments.length !== 3) {
    throw new ApiError({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid Cognito access token format."
    });
  }

  const payload = decodeBase64UrlJson(segments[1] ?? "");
  if (!payload) {
    throw new ApiError({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Malformed Cognito access token payload."
    });
  }

  if (payload.token_use && payload.token_use !== "access") {
    throw new ApiError({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Only Cognito access tokens may authorize API requests."
    });
  }

  return trimmed;
}

async function parseJsonSafely(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<{ data: T; requestId: string | null }> {
  const {
    method = "GET",
    headers = {},
    body,
    signal,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    baseUrl = publicEnv.apiBaseUrl,
    fetchImpl = fetch
  } = options;

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(signal?.reason);
  };

  if (signal) {
    if (signal.aborted) {
      controller.abort(signal.reason);
    } else {
      signal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort(new Error("Request timed out"));
        }, timeoutMs)
      : undefined;

  const resolvedUrl = buildApiUrl(path, baseUrl);
  if (!resolvedUrl) {
    throw new ApiError({
      status: 0,
      code: "BACKEND_NOT_CONFIGURED",
      message:
        "Backend not connected yet. Configure NEXT_PUBLIC_API_BASE_URL after AWS API deployment."
    });
  }

  const hasContentType = Object.keys(headers).some(
    (key) => key.toLowerCase() === "content-type"
  );

  try {
    const response = await fetchImpl(resolvedUrl, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined && !hasContentType
          ? { "Content-Type": "application/json" }
          : {}),
        ...headers
      },
      body,
      cache: "no-store",
      signal: controller.signal
    });

    const headerRequestId = response.headers.get("x-request-id");
    const payload = await parseJsonSafely(response);

    if (!response.ok) {
      if (isObjectRecord(payload) && isObjectRecord(payload.error)) {
        const err = payload.error;
        throw new ApiError({
          status: response.status,
          code:
            typeof err.code === "string" && err.code.length > 0
              ? err.code
              : "HTTP_ERROR",
          message:
            typeof err.message === "string" && err.message.length > 0
              ? err.message
              : `Backend request failed (${response.status}).`,
          requestId:
            typeof err.requestId === "string"
              ? err.requestId
              : (headerRequestId ?? undefined),
          details: err.details
        });
      }

      throw new ApiError({
        status: response.status,
        code: "HTTP_ERROR",
        message: `Backend request failed with HTTP ${response.status}.`,
        requestId: headerRequestId ?? undefined
      });
    }

    if (!isObjectRecord(payload) || !("data" in payload)) {
      throw new ApiError({
        status: response.status,
        code: "INVALID_RESPONSE",
        message: "Backend response did not match the approved API envelope.",
        requestId: headerRequestId ?? undefined
      });
    }

    return {
      data: payload.data as T,
      requestId: headerRequestId
    };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    if (timedOut) {
      throw new ApiError({
        status: 0,
        code: "TIMEOUT",
        message: "Backend request timed out before responding."
      });
    }

    if (signal?.aborted) {
      throw new ApiError({
        status: 0,
        code: "ABORTED",
        message: "Request was cancelled."
      });
    }

    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message:
        error instanceof Error && error.message
          ? `Unable to reach backend API (${error.message}).`
          : "Unable to reach backend API."
    });
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onCallerAbort);
  }
}

export async function fetchHealthStatus(
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<HealthCheckResult> {
  const result = await apiRequest<unknown>("/health", {
    ...options,
    method: "GET"
  });

  if (
    !isObjectRecord(result.data) ||
    result.data.status !== "ok" ||
    typeof result.data.timestamp !== "string" ||
    Number.isNaN(Date.parse(result.data.timestamp))
  ) {
    throw new ApiError({
      status: 200,
      code: "INVALID_RESPONSE",
      message: "Backend /health payload is missing valid status or timestamp.",
      requestId: result.requestId ?? undefined
    });
  }

  return {
    data: {
      status: "ok",
      timestamp: result.data.timestamp
    },
    requestId: result.requestId
  };
}

export async function syncUserProfile(
  accessToken: string,
  fallback: { name?: string; phone?: string } = {},
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<{
  user: UserProfile;
  avatarUrl: string | null;
  avatarExpiresAt: string | null;
  requestId: string | null;
}> {
  const verifiedToken = assertAccessTokenJwt(accessToken);
  const sanitizedBody: Record<string, string> = {};
  if (fallback.name?.trim()) {
    sanitizedBody.name = fallback.name.trim();
  }
  if (fallback.phone?.trim()) {
    sanitizedBody.phone = fallback.phone.trim();
  }

  const result = await apiRequest<unknown>("/auth/profile-sync", {
    ...options,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
      Authorization: `Bearer ${verifiedToken}`
    },
    body: JSON.stringify(sanitizedBody)
  });

  if (
    !isObjectRecord(result.data) ||
    !isObjectRecord(result.data.user) ||
    typeof result.data.user.userId !== "string" ||
    typeof result.data.user.email !== "string"
  ) {
    throw new ApiError({
      status: 200,
      code: "INVALID_RESPONSE",
      message: "Backend profile sync response was invalid.",
      requestId: result.requestId ?? undefined
    });
  }

  return {
    user: result.data.user as unknown as UserProfile,
    avatarUrl:
      typeof result.data.avatarUrl === "string" ? result.data.avatarUrl : null,
    avatarExpiresAt:
      typeof result.data.avatarExpiresAt === "string"
        ? result.data.avatarExpiresAt
        : null,
    requestId: result.requestId
  };
}

export async function fetchMyMemberships(
  accessToken: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {}
): Promise<{ items: MembershipSummary[]; requestId: string | null }> {
  const verifiedToken = assertAccessTokenJwt(accessToken);

  const result = await apiRequest<unknown>("/me/memberships", {
    ...options,
    method: "GET",
    headers: {
      ...(options.headers ?? {}),
      Authorization: `Bearer ${verifiedToken}`
    }
  });

  if (!isObjectRecord(result.data) || !Array.isArray(result.data.items)) {
    throw new ApiError({
      status: 200,
      code: "INVALID_RESPONSE",
      message: "Backend memberships response was invalid.",
      requestId: result.requestId ?? undefined
    });
  }

  return {
    items: result.data.items as MembershipSummary[],
    requestId: result.requestId
  };
}
