import { apiRequest, assertAccessTokenJwt, type ApiRequestOptions } from "./api-client";
import type {
  AllocationRecord,
  PickupTaskRecord,
  PickupTaskStatus,
  ShelterRequestRecord
} from "./allocations-api";
import {
  createClientIdempotencyKey,
  type InventoryBalanceRecord,
  type PaginatedResult
} from "./donations-api";

export type DeliveryOtpStatus =
  | "NONE"
  | "REQUESTED"
  | "ACTIVE"
  | "VERIFIED"
  | "LOCKED";

export interface DeliveryOtpStatusSummary {
  taskId: string;
  otpStatus: DeliveryOtpStatus;
  requestedBy?: string;
  requestedAt?: string;
  issuedAt?: string;
  expiresAt?: string;
  attemptCount: number;
  maxAttempts: number;
  verifiedAt?: string;
}

export interface DeliveryOtpRequestResult {
  taskId: string;
  status: Exclude<DeliveryOtpStatus, "NONE">;
  requestedBy: string;
  requestedAt: string;
  expiresAt?: string;
}

export interface GeneratedDeliveryCode {
  taskId: string;
  code: string;
  expiresAt: string;
  regenerated: boolean;
}

export function validateDeliveryOtpInput(raw: string): string {
  const digits = raw.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(digits)) {
    throw new Error("Enter the exact 6-digit numeric delivery code.");
  }
  return digits;
}

export function isPickupClaimExpired(
  task: Pick<PickupTaskRecord, "status" | "claimExpiresAt">,
  nowMs = Date.now()
): boolean {
  if (task.status !== "CLAIMED" || !task.claimExpiresAt) {
    return false;
  }
  const expMs = Date.parse(task.claimExpiresAt);
  return Number.isFinite(expMs) && expMs <= nowMs;
}

export function formatCountdownRemaining(
  expiresAtIso: string | undefined,
  nowMs = Date.now()
): string {
  if (!expiresAtIso) return "—";
  const targetMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(targetMs)) return "—";
  const diffSec = Math.floor((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return "Expired";
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, "0")}m remaining`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} remaining`;
}

export function formatOtpDisplay(code: string): string {
  const clean = code.replace(/\s+/g, "");
  if (clean.length === 6) {
    return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  }
  return clean;
}

export async function fetchPickups(
  accessToken: string,
  organisationId: string,
  params: {
    status?: PickupTaskStatus;
    origin?:{latitude:number;longitude:number};
    mine?: boolean;
    limit?: number;
    cursor?: string;
  } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<PickupTaskRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams();
  if(params.origin){search.set("lat",String(params.origin.latitude));search.set("lng",String(params.origin.longitude))}
  if (params.status) search.set("status", params.status);
  if (params.mine) search.set("mine", "true");
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const qs = search.toString();
  const res = await apiRequest<PaginatedResult<PickupTaskRecord>>(
    `/pickups${qs ? `?${qs}` : ""}`,
    {
      ...options,
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        ...(options.headers ?? {})
      }
    }
  );
  return res.data;
}

export async function fetchPickupDetail(
  accessToken: string,
  organisationId: string,
  taskId: string,
  options: ApiRequestOptions = {}
): Promise<PickupTaskRecord> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{ task: PickupTaskRecord }>(
    `/pickups/${encodeURIComponent(taskId)}`,
    {
      ...options,
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        ...(options.headers ?? {})
      }
    }
  );
  return res.data.task;
}

export async function claimPickupTask(
  accessToken: string,
  organisationId: string,
  taskId: string,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {},
  origin?:{latitude:number;longitude:number}
): Promise<PickupTaskRecord> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{ task: PickupTaskRecord }>(
    `/pickups/${encodeURIComponent(taskId)}/claim`,
    {
      ...options,
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        "Idempotency-Key": idempotencyKey,
        ...(options.headers ?? {})
      },
      body: JSON.stringify({origin})
    }
  );
  return res.data.task;
}

export async function releasePickupTask(
  accessToken: string,
  organisationId: string,
  taskId: string,
  reason?: string,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<PickupTaskRecord> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{ task: PickupTaskRecord }>(
    `/pickups/${encodeURIComponent(taskId)}/release`,
    {
      ...options,
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        "Idempotency-Key": idempotencyKey,
        ...(options.headers ?? {})
      },
      body: JSON.stringify(reason ? { reason } : {})
    }
  );
  return res.data.task;
}

export async function confirmPickupHandover(
  accessToken: string,
  organisationId: string,
  taskId: string,
  handoverNotes?: string,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<{
  task: PickupTaskRecord;
  allocation: AllocationRecord;
  balance: InventoryBalanceRecord;
}> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{
    task: PickupTaskRecord;
    allocation: AllocationRecord;
    balance: InventoryBalanceRecord;
  }>(`/pickups/${encodeURIComponent(taskId)}/confirm-handover`, {
    ...options,
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Organisation-Id": organisationId,
      "Idempotency-Key": idempotencyKey,
      ...(options.headers ?? {})
    },
    body: JSON.stringify(handoverNotes ? { handoverNotes } : {})
  });
  return res.data;
}

export async function fetchDeliveryOtpStatus(
  accessToken: string,
  organisationId: string,
  taskId: string,
  options: ApiRequestOptions = {}
): Promise<DeliveryOtpStatusSummary> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<DeliveryOtpStatusSummary>(
    `/deliveries/${encodeURIComponent(taskId)}/otp-status`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        ...(options.headers ?? {})
      }
    }
  );
  return res.data;
}

export async function requestDeliveryOtp(
  accessToken: string,
  organisationId: string,
  taskId: string,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<DeliveryOtpRequestResult> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<DeliveryOtpRequestResult>(
    `/deliveries/${encodeURIComponent(taskId)}/request-otp`,
    {
      ...options,
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        "Idempotency-Key": idempotencyKey,
        ...(options.headers ?? {})
      },
      body: JSON.stringify({})
    }
  );
  return res.data;
}

export async function generateDeliveryOtp(
  accessToken: string,
  organisationId: string,
  taskId: string,
  regenerate = false,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<GeneratedDeliveryCode> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<GeneratedDeliveryCode>(
    `/deliveries/${encodeURIComponent(taskId)}/generate-otp`,
    {
      ...options,
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        "Idempotency-Key": idempotencyKey,
        ...(options.headers ?? {})
      },
      body: JSON.stringify(regenerate ? { regenerate: true } : {})
    }
  );
  return res.data;
}

export async function verifyDeliveryOtp(
  accessToken: string,
  organisationId: string,
  taskId: string,
  otpInput: string,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<{
  task: PickupTaskRecord;
  allocation: AllocationRecord;
  request: ShelterRequestRecord;
  balance: InventoryBalanceRecord;
}> {
  assertAccessTokenJwt(accessToken);
  const otp = validateDeliveryOtpInput(otpInput);
  const res = await apiRequest<{
    task: PickupTaskRecord;
    allocation: AllocationRecord;
    request: ShelterRequestRecord;
    balance: InventoryBalanceRecord;
  }>(`/deliveries/${encodeURIComponent(taskId)}/verify`, {
    ...options,
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Organisation-Id": organisationId,
      "Idempotency-Key": idempotencyKey,
      ...(options.headers ?? {})
    },
    body: JSON.stringify({ otp })
  });
  return res.data;
}
