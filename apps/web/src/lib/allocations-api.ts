import { apiRequest, assertAccessTokenJwt, type ApiRequestOptions } from "./api-client";
import {
  createClientIdempotencyKey,
  type DonationCategory,
  type InventoryBalanceRecord,
  type PaginatedResult
} from "./donations-api";

export type ShelterRequestStatus =
  | "SUBMITTED"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "FULFILLED"
  | "CANCELLED";

export type ShelterRequestUrgency = "STANDARD" | "HIGH" | "URGENT";

export type ShelterRequestReviewDecision =
  | "APPROVE"
  | "PARTIALLY_APPROVE"
  | "REJECT";

export interface ShelterRequestRecord {
  requestId: string;
  organisationId: string;
  shelterId: string;
  shelterName?: string;
  category: DonationCategory;
  requestedQty: number;
  approvedQty: number;
  allocatedQty: number;
  fulfilledQty: number;
  status: ShelterRequestStatus;
  urgency?: ShelterRequestUrgency;
  note?: string;
  reason?: string;
  requestedBy: string;
  reviewedBy?: string;
  reviewedAt?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type AllocationStatus =
  | "RESERVED"
  | "PICKUP_IN_PROGRESS"
  | "DELIVERED"
  | "CANCELLED";

export interface AllocationRecord {
  allocationId: string;
  organisationId: string;
  requestId: string;
  centreId: string;
  centreName?: string;
  shelterId: string;
  shelterName?: string;
  category: DonationCategory;
  quantity: number;
  taskId: string;
  status: AllocationStatus;
  cancelReason?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type PickupTaskStatus =
  | "AVAILABLE"
  | "CLAIMED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "CANCELLED";

export interface PickupTaskRecord {
  distanceKm?:number; centreLocation?:import("@/components/live/map").Place; shelterLocation?:import("@/components/live/map").Place;
  taskId: string;
  organisationId: string;
  allocationId: string;
  requestId: string;
  centreId: string;
  centreName?: string;
  shelterId: string;
  shelterName?: string;
  category: DonationCategory;
  quantity: number;
  volunteerId?: string;
  status: PickupTaskStatus;
  claimedAt?: string;
  claimExpiresAt?: string;
  pickedUpAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AllocationSuggestionSource {
  centreId: string;
  centreName: string;
  available: number;
  suggestedQty: number;
}

export const SHELTER_REQUEST_STATUS_LABELS: Record<ShelterRequestStatus, string> =
  {
    SUBMITTED: "Submitted (Pending Review)",
    APPROVED: "Approved",
    PARTIALLY_APPROVED: "Partially Approved",
    REJECTED: "Rejected",
    FULFILLED: "Fulfilled",
    CANCELLED: "Cancelled"
  };

export const ALLOCATION_STATUS_LABELS: Record<AllocationStatus, string> = {
  RESERVED: "Reserved (Pre-Handover)",
  PICKUP_IN_PROGRESS: "In Transit / Pickup in Progress",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled"
};

export const PICKUP_TASK_STATUS_LABELS: Record<PickupTaskStatus, string> = {
  AVAILABLE: "Available for Volunteers",
  CLAIMED: "Claimed by Volunteer",
  IN_TRANSIT: "In Transit",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled"
};

export function validateShelterRequestInput(input: {
  shelterId: string;
  category: string;
  requestedQty: number;
}): string | null {
  if (!input.shelterId.trim()) {
    return "Assigned shelter context is required.";
  }
  if (input.category !== "blankets") {
    return "WarmBridge MVP supports blankets requests only.";
  }
  if (
    !Number.isInteger(input.requestedQty) ||
    input.requestedQty < 1 ||
    input.requestedQty > 10000
  ) {
    return "Enter a blanket quantity between 1 and 10,000.";
  }
  return null;
}

export function validateReviewDecisionInput(input: {
  decision: ShelterRequestReviewDecision;
  requestedQty: number;
  approvedQty?: number;
  reason?: string;
}): string | null {
  if (input.decision === "REJECT") {
    if (!input.reason?.trim()) {
      return "Enter a clear reason when rejecting a shelter request.";
    }
    return null;
  }
  if (input.decision === "PARTIALLY_APPROVE") {
    if (
      typeof input.approvedQty !== "number" ||
      !Number.isInteger(input.approvedQty) ||
      input.approvedQty < 1 ||
      input.approvedQty >= input.requestedQty
    ) {
      return `Partial approval quantity must be between 1 and ${Math.max(1, input.requestedQty - 1)}.`;
    }
  }
  return null;
}

export function validateAllocationQuantity(input: {
  quantity: number;
  remainingDemand: number;
  centreAvailable: number;
}): string | null {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    return "Allocation quantity must be a whole number of at least 1.";
  }
  if (input.quantity > input.remainingDemand) {
    return `Quantity (${input.quantity}) exceeds remaining approved request demand (${input.remainingDemand}).`;
  }
  if (input.quantity > input.centreAvailable) {
    return `Quantity (${input.quantity}) exceeds available blankets at this centre (${input.centreAvailable}).`;
  }
  return null;
}

export async function createShelterRequest(
  accessToken: string,
  organisationId: string,
  payload: {
    shelterId: string;
    category: "blankets";
    requestedQty: number;
    urgency?: ShelterRequestUrgency;
    note?: string;
  },
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<ShelterRequestRecord> {
  assertAccessTokenJwt(accessToken);
  const err = validateShelterRequestInput(payload);
  if (err) throw new Error(err);

  const res = await apiRequest<{ request: ShelterRequestRecord }>(
    "/shelter-requests",
    {
      ...options,
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        "Idempotency-Key": idempotencyKey,
        ...(options.headers ?? {})
      },
      body: JSON.stringify(payload)
    }
  );
  return res.data.request;
}

export async function fetchShelterRequests(
  accessToken: string,
  organisationId: string,
  params: {
    shelterId?: string;
    status?: ShelterRequestStatus;
    limit?: number;
    cursor?: string;
  } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<ShelterRequestRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams();
  if (params.shelterId) search.set("shelterId", params.shelterId);
  if (params.status) search.set("status", params.status);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const qs = search.toString();
  const res = await apiRequest<PaginatedResult<ShelterRequestRecord>>(
    `/shelter-requests${qs ? `?${qs}` : ""}`,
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

export async function fetchShelterRequestDetail(
  accessToken: string,
  organisationId: string,
  requestId: string,
  options: ApiRequestOptions = {}
): Promise<{
  request: ShelterRequestRecord;
  allocations: AllocationRecord[];
}> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{
    request: ShelterRequestRecord;
    allocations: AllocationRecord[];
  }>(`/shelter-requests/${encodeURIComponent(requestId)}`, {
    ...options,
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Organisation-Id": organisationId,
      ...(options.headers ?? {})
    }
  });
  return res.data;
}

export async function reviewShelterRequest(
  accessToken: string,
  organisationId: string,
  requestId: string,
  payload: {
    decision: ShelterRequestReviewDecision;
    approvedQty?: number;
    reason?: string;
  },
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<ShelterRequestRecord> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{ request: ShelterRequestRecord }>(
    `/shelter-requests/${encodeURIComponent(requestId)}/review`,
    {
      ...options,
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Organisation-Id": organisationId,
        "Idempotency-Key": idempotencyKey,
        ...(options.headers ?? {})
      },
      body: JSON.stringify(payload)
    }
  );
  return res.data.request;
}

export async function cancelShelterRequest(
  accessToken: string,
  organisationId: string,
  requestId: string,
  reason?: string,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<ShelterRequestRecord> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{ request: ShelterRequestRecord }>(
    `/shelter-requests/${encodeURIComponent(requestId)}/cancel`,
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
  return res.data.request;
}

export async function fetchAllocationSuggestions(
  accessToken: string,
  organisationId: string,
  requestId: string,
  options: ApiRequestOptions = {}
): Promise<{
  request: ShelterRequestRecord;
  remainingQty: number;
  sources: AllocationSuggestionSource[];
}> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{
    request: ShelterRequestRecord;
    remainingQty: number;
    sources: AllocationSuggestionSource[];
  }>("/allocations/suggestions", {
    ...options,
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Organisation-Id": organisationId,
      ...(options.headers ?? {})
    },
    body: JSON.stringify({ requestId })
  });
  return res.data;
}

export async function createAllocation(
  accessToken: string,
  organisationId: string,
  payload: {
    requestId: string;
    centreId: string;
    quantity: number;
  },
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<{
  allocation: AllocationRecord;
  task: PickupTaskRecord;
  balance: InventoryBalanceRecord;
  request: ShelterRequestRecord;
}> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{
    allocation: AllocationRecord;
    task: PickupTaskRecord;
    balance: InventoryBalanceRecord;
    request: ShelterRequestRecord;
  }>("/allocations", {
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

export async function fetchAllocations(
  accessToken: string,
  organisationId: string,
  params: {
    requestId?: string;
    centreId?: string;
    status?: AllocationStatus;
    limit?: number;
    cursor?: string;
  } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<AllocationRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams();
  if (params.requestId) search.set("requestId", params.requestId);
  if (params.centreId) search.set("centreId", params.centreId);
  if (params.status) search.set("status", params.status);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const qs = search.toString();
  const res = await apiRequest<PaginatedResult<AllocationRecord>>(
    `/allocations${qs ? `?${qs}` : ""}`,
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

export async function cancelAllocation(
  accessToken: string,
  organisationId: string,
  allocationId: string,
  reason?: string,
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<{
  allocation: AllocationRecord;
  task: PickupTaskRecord;
  balance: InventoryBalanceRecord;
  request: ShelterRequestRecord;
}> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{
    allocation: AllocationRecord;
    task: PickupTaskRecord;
    balance: InventoryBalanceRecord;
    request: ShelterRequestRecord;
  }>(`/allocations/${encodeURIComponent(allocationId)}/cancel`, {
    ...options,
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Organisation-Id": organisationId,
      "Idempotency-Key": idempotencyKey,
      ...(options.headers ?? {})
    },
    body: JSON.stringify(reason ? { reason } : {})
  });
  return res.data;
}

export async function fetchOrgPickups(
  accessToken: string,
  organisationId: string,
  params: { status?: PickupTaskStatus; limit?: number; cursor?: string } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<PickupTaskRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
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
