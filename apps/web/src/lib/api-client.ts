import { normalizeApiBaseUrl, publicEnv } from "./env";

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

const DEFAULT_TIMEOUT_MS = 5000;

export function buildApiUrl(
  path: string,
  baseUrl: string = publicEnv.apiBaseUrl
): string {
  const normalizedBase = normalizeApiBaseUrl(baseUrl);
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

  try {
    const response = await fetchImpl(buildApiUrl(path, baseUrl), {
      method,
      headers: {
        Accept: "application/json",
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
        message: "Backend health check timed out before responding."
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
