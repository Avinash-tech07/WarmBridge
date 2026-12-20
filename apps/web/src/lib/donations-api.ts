import {
  apiRequest,
  assertAccessTokenJwt,
  type ApiRequestOptions
} from "./api-client";
import type { PublicCentreItem } from "./onboarding-api";
export type { PublicCentreItem, PublicCentreItem as PublicCentreSummary } from "./onboarding-api";

export type DonationCategory = "blankets";
export type DonationSource = "PLEDGE" | "WALK_IN";
export type DonationStatus =
  | "PLEDGED"
  | "ACCEPTED"
  | "PARTIALLY_ACCEPTED"
  | "REJECTED"
  | "CLOSED";

export interface DonationRecord {
  donationId: string;
  organisationId: string;
  organisationName?: string;
  centreId: string;
  centreName?: string;
  donorId?: string;
  source: DonationSource;
  category: DonationCategory;
  pledgedQty: number;
  receivedQty?: number;
  acceptedQty?: number;
  rejectedQty?: number;
  donorNote?: string;
  rejectionReason?: string;
  inspectionNotes?: string;
  status: DonationStatus;
  inspectedBy?: string;
  inspectedAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryBalanceRecord {
  organisationId: string;
  centreId: string;
  centreName?: string;
  category: DonationCategory;
  available: number;
  reserved: number;
  inTransit: number;
  delivered: number;
  writtenOff: number;
  acceptedTotal: number;
  version: number;
  updatedAt: string;
}

export interface InventoryMovementRecord {
  movementId: string;
  organisationId: string;
  centreId: string;
  category: DonationCategory;
  quantity: number;
  movementType: string;
  linkedEntityId: string;
  actorId: string;
  note?: string;
  timestamp: string;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
}

export const DONATION_STATUS_LABELS: Record<DonationStatus, string> = {
  PLEDGED: "Pledged (Awaiting Drop-off)",
  ACCEPTED: "Accepted into Stock",
  PARTIALLY_ACCEPTED: "Partially Accepted",
  REJECTED: "Rejected at Inspection",
  CLOSED: "Cancelled"
};

export function createClientIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `wb-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function validateBlanketPledgeInput(input: {
  organisationId: string;
  centreId: string;
  category: string;
  pledgedQty: number;
}): string | null {
  if (!input.organisationId.trim()) {
    return "Select an approved organisation.";
  }
  if (!input.centreId.trim()) {
    return "Select an active collection centre.";
  }
  if (input.category !== "blankets") {
    return "WarmBridge MVP accepts blankets only.";
  }
  if (
    !Number.isInteger(input.pledgedQty) ||
    input.pledgedQty < 1 ||
    input.pledgedQty > 10000
  ) {
    return "Enter a blanket quantity between 1 and 10,000.";
  }
  return null;
}

export function validateInspectionQuantities(input: {
  receivedQty: number;
  acceptedQty: number;
  rejectedQty: number;
}): string | null {
  if (
    !Number.isInteger(input.receivedQty) ||
    input.receivedQty < 1 ||
    input.receivedQty > 10000
  ) {
    return "Physically received quantity must be an integer between 1 and 10,000.";
  }
  if (!Number.isInteger(input.acceptedQty) || input.acceptedQty < 0) {
    return "Accepted quantity must be 0 or greater.";
  }
  if (!Number.isInteger(input.rejectedQty) || input.rejectedQty < 0) {
    return "Rejected quantity must be 0 or greater.";
  }
  if (input.acceptedQty + input.rejectedQty !== input.receivedQty) {
    return `Accepted (${input.acceptedQty}) + Rejected (${input.rejectedQty}) must equal Received (${input.receivedQty}).`;
  }
  return null;
}

export function isAccountingInvariantValid(
  balance: InventoryBalanceRecord
): boolean {
  const sum =
    balance.available +
    balance.reserved +
    balance.inTransit +
    balance.delivered +
    balance.writtenOff;
  return (
    balance.available >= 0 &&
    balance.reserved >= 0 &&
    balance.inTransit >= 0 &&
    balance.delivered >= 0 &&
    balance.writtenOff >= 0 &&
    balance.acceptedTotal === sum
  );
}

export async function fetchApprovedPublicCentres(
  options: ApiRequestOptions = {}
): Promise<PublicCentreItem[]> {
  const res = await apiRequest<{ items: PublicCentreItem[] }>(
    "/public/centres?limit=100",
    {
      ...options,
      method: "GET"
    }
  );
  return res.data.items;
}

export async function createBlanketPledge(
  accessToken: string,
  payload: {
    origin?:{latitude:number;longitude:number};
    organisationId: string;
    centreId: string;
    category: "blankets";
    pledgedQty: number;
  },
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<DonationRecord> {
  assertAccessTokenJwt(accessToken);
  const validationError = validateBlanketPledgeInput(payload);
  if (validationError) {
    throw new Error(validationError);
  }
  const res = await apiRequest<{ donation: DonationRecord }>(
    "/donations/pledges",
    {
      ...options,
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Idempotency-Key": idempotencyKey,
        ...(options.headers ?? {})
      },
      body: JSON.stringify(payload)
    }
  );
  return res.data.donation;
}

export async function fetchMyDonations(
  accessToken: string,
  params: { status?: DonationStatus; limit?: number; cursor?: string } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<DonationRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams({ mine: "true" });
  if (params.status) search.set("status", params.status);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const res = await apiRequest<PaginatedResult<DonationRecord>>(
    `/donations?${search.toString()}`,
    {
      ...options,
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(options.headers ?? {})
      }
    }
  );
  return res.data;
}

export async function fetchDonationDetail(
  accessToken: string,
  donationId: string,
  organisationId?: string,
  options: ApiRequestOptions = {}
): Promise<DonationRecord> {
  assertAccessTokenJwt(accessToken);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    ...(options.headers ?? {})
  };
  if (organisationId) {
    headers["X-Organisation-Id"] = organisationId;
  }
  const res = await apiRequest<{ donation: DonationRecord }>(
    `/donations/${encodeURIComponent(donationId)}`,
    {
      ...options,
      method: "GET",
      headers
    }
  );
  return res.data.donation;
}

export async function cancelBlanketPledge(
  accessToken: string,
  donationId: string,
  reason?: string,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<DonationRecord> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{ donation: DonationRecord }>(
    `/donations/${encodeURIComponent(donationId)}/cancel`,
    {
      ...options,
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Idempotency-Key": idempotencyKey,
        ...(options.headers ?? {})
      },
      body: JSON.stringify(reason ? { reason } : {})
    }
  );
  return res.data.donation;
}

export async function fetchCentreDonations(
  accessToken: string,
  organisationId: string,
  params: {
    centreId?: string;
    status?: DonationStatus;
    limit?: number;
    cursor?: string;
  } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<DonationRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams();
  if (params.centreId) search.set("centreId", params.centreId);
  if (params.status) search.set("status", params.status);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const qs = search.toString();
  const res = await apiRequest<PaginatedResult<DonationRecord>>(
    `/donations${qs ? `?${qs}` : ""}`,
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

export async function recordWalkInDonation(
  accessToken: string,
  organisationId: string,
  centreId: string,
  payload: {
    category: "blankets";
    receivedQty: number;
    acceptedQty: number;
    rejectedQty: number;
    donorNote?: string;
    rejectionReason?: string;
  },
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<{ donation: DonationRecord; balance: InventoryBalanceRecord }> {
  assertAccessTokenJwt(accessToken);
  const validationError = validateInspectionQuantities(payload);
  if (validationError) {
    throw new Error(validationError);
  }
  const res = await apiRequest<{
    donation: DonationRecord;
    balance: InventoryBalanceRecord;
  }>(`/centres/${encodeURIComponent(centreId)}/donations/walk-in`, {
    ...options,
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Organisation-Id": organisationId,
      "Idempotency-Key": idempotencyKey,
      ...(options.headers ?? {})
    },
    body: JSON.stringify(payload)
  });
  return res.data;
}

export async function inspectAndReceiveDonation(
  accessToken: string,
  organisationId: string,
  donationId: string,
  payload: {
    receivedQty: number;
    acceptedQty: number;
    rejectedQty: number;
    rejectionReason?: string;
    inspectionNotes?: string;
  },
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<{ donation: DonationRecord; balance: InventoryBalanceRecord }> {
  assertAccessTokenJwt(accessToken);
  const validationError = validateInspectionQuantities(payload);
  if (validationError) {
    throw new Error(validationError);
  }
  const res = await apiRequest<{
    donation: DonationRecord;
    balance: InventoryBalanceRecord;
  }>(`/donations/${encodeURIComponent(donationId)}/inspect-and-receive`, {
    ...options,
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Organisation-Id": organisationId,
      "Idempotency-Key": idempotencyKey,
      ...(options.headers ?? {})
    },
    body: JSON.stringify(payload)
  });
  return res.data;
}

export async function fetchInventoryBalances(
  accessToken: string,
  organisationId: string,
  centreId?: string,
  options: ApiRequestOptions = {}
): Promise<InventoryBalanceRecord[]> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams({ category: "blankets" });
  if (centreId) search.set("centreId", centreId);
  const res = await apiRequest<{ items: InventoryBalanceRecord[] }>(
    `/inventory?${search.toString()}`,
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
  return res.data.items;
}

export async function fetchInventoryMovements(
  accessToken: string,
  organisationId: string,
  params: { centreId?: string; limit?: number; cursor?: string } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<InventoryMovementRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams({ category: "blankets" });
  if (params.centreId) search.set("centreId", params.centreId);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const res = await apiRequest<PaginatedResult<InventoryMovementRecord>>(
    `/inventory/movements?${search.toString()}`,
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
