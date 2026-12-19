import { apiRequest, assertAccessTokenJwt, type ApiRequestOptions } from "./api-client";
import {
  createClientIdempotencyKey,
  type PaginatedResult,
  type PublicCentreSummary
} from "./donations-api";

export type PaymentStatus =
  | "CREATED"
  | "PENDING"
  | "SUCCESS"
  | "FAILED"
  | "REFUNDED";

export type PaymentSignatureStatus = "NOT_VERIFIED" | "VERIFIED" | "FAILED";

export interface PaymentRecord {
  paymentId: string;
  organisationId: string;
  organisationName?: string;
  donorId: string;
  provider: "RAZORPAY_TEST";
  providerOrderId: string;
  providerPaymentId?: string;
  amount: number;
  currency: "INR";
  signatureStatus: PaymentSignatureStatus;
  paymentStatus: PaymentStatus;
  failureReason?: string;
  lastWebhookEventId?: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentConfigStatus {
  mode: "RAZORPAY_TEST";
  currency: "INR";
  minAmountPaise: number;
  maxAmountPaise: number;
  checkoutConfigured: boolean;
  keyId: string | null;
}

export interface AuditEventRecord {
  eventId: string;
  orgScope: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  requestId: string;
  createdAt: string;
}

export interface OrganisationAnalyticsOverview {
  scope: "ORGANISATION";
  organisationId: string;
  counts: {
    facilities: {
      activeCentres: number;
      activeShelters: number;
      activeVolunteers: number;
    };
    donations: {
      totalRecords: number;
      pledgedCount: number;
      pledgedBlankets: number;
      acceptedBlankets: number;
      rejectedBlankets: number;
    };
    inventory: {
      available: number;
      reserved: number;
      inTransit: number;
      delivered: number;
      writtenOff: number;
      acceptedTotal: number;
    };
    requests: {
      total: number;
      submitted: number;
      approved: number;
      fulfilled: number;
      requestedBlankets: number;
      approvedBlankets: number;
      allocatedBlankets: number;
      fulfilledBlankets: number;
    };
    allocations: {
      total: number;
      reserved: number;
      inProgress: number;
      delivered: number;
      cancelled: number;
    };
    pickups: {
      available: number;
      claimed: number;
      inTransit: number;
      delivered: number;
      cancelled: number;
    };
    payments: {
      currency: "INR";
      mode: "RAZORPAY_TEST";
      totalRecords: number;
      succeededCount: number;
      succeededPaise: number;
      pendingCount: number;
      pendingPaise: number;
      failedCount: number;
      failedPaise: number;
    };
  };
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  CREATED: "Order Created",
  PENDING: "Verification Pending",
  SUCCESS: "Succeeded (Test Mode)",
  FAILED: "Failed",
  REFUNDED: "Refunded"
};

export function validatePaymentAmountInr(rawAmount: number): string | null {
  if (!Number.isFinite(rawAmount) || !Number.isInteger(rawAmount)) {
    return "Enter a whole rupee amount between ₹1 and ₹50,000.";
  }
  if (rawAmount < 1 || rawAmount > 50_000) {
    return "Test-mode amount must be between ₹1 and ₹50,000.";
  }
  return null;
}

export function inrToPaise(rupees: number): number {
  const err = validatePaymentAmountInr(rupees);
  if (err) {
    throw new Error(err);
  }
  return Math.round(rupees * 100);
}

export function formatInrFromPaise(paise: number): string {
  if (!Number.isFinite(paise)) return "₹0";
  return `₹${(paise / 100).toLocaleString("en-IN", {
    maximumFractionDigits: 2
  })}`;
}

export interface ApprovedOrganisationOption {
  id: string;
  name: string;
}

export function extractApprovedOrganisationOptions(
  centres: PublicCentreSummary[]
): ApprovedOrganisationOption[] {
  const map = new Map<string, string>();
  for (const centre of centres) {
    if (typeof centre.organisationId !== "string") continue;
    const id = centre.organisationId.trim();
    if (!id) continue;
    if (!map.has(id)) {
      const orgName =
        typeof centre.organisationName === "string" &&
        centre.organisationName.trim()
          ? centre.organisationName.trim()
          : id;
      map.set(id, orgName);
    }
  }
  return [...map.entries()].map(([id, name]) => ({ id, name }));
}

export function buildCreatePaymentOrderPayload(input: {
  organisationId: unknown;
  amountRupees: number;
}): {
  organisationId: string;
  amount: number;
  currency: "INR";
} {
  if (
    typeof input.organisationId !== "string" ||
    input.organisationId.trim().length === 0
  ) {
    throw new Error("Select a valid approved NGO before starting checkout.");
  }

  return {
    organisationId: input.organisationId.trim(),
    amount: inrToPaise(input.amountRupees),
    currency: "INR"
  };
}

export async function fetchFilteredPublicCentres(
  params: {
    city?: string;
    organisationId?: string;
    q?: string;
    limit?: number;
    cursor?: string;
  } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<PublicCentreSummary>> {
  const search = new URLSearchParams();
  if (params.city) search.set("city", params.city);
  if (params.organisationId) search.set("organisationId", params.organisationId);
  if (params.q) search.set("q", params.q);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const qs = search.toString();
  const res = await apiRequest<PaginatedResult<PublicCentreSummary>>(
    `/public/centres${qs ? `?${qs}` : ""}`,
    { ...options, method: "GET" }
  );
  return res.data;
}

export async function fetchAnalyticsOverview(
  accessToken: string,
  organisationId: string,
  params: { centreId?: string; shelterId?: string } = {},
  options: ApiRequestOptions = {}
): Promise<OrganisationAnalyticsOverview> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams();
  if (params.centreId) search.set("centreId", params.centreId);
  if (params.shelterId) search.set("shelterId", params.shelterId);
  const qs = search.toString();
  const res = await apiRequest<OrganisationAnalyticsOverview>(
    `/analytics/overview${qs ? `?${qs}` : ""}`,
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

export async function fetchAuditEvents(
  accessToken: string,
  params: {
    organisationId?: string;
    orgScope?: string;
    action?: string;
    entityType?: string;
    limit?: number;
    cursor?: string;
  } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<AuditEventRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams();
  if (params.orgScope) search.set("orgScope", params.orgScope);
  if (params.action) search.set("action", params.action);
  if (params.entityType) search.set("entityType", params.entityType);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);
  const qs = search.toString();

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    ...(options.headers ?? {})
  };
  if (params.organisationId) {
    headers["X-Organisation-Id"] = params.organisationId;
  }

  const res = await apiRequest<PaginatedResult<AuditEventRecord>>(
    `/audit-events${qs ? `?${qs}` : ""}`,
    {
      ...options,
      method: "GET",
      headers
    }
  );
  return res.data;
}

export async function fetchPaymentConfig(
  accessToken: string,
  options: ApiRequestOptions = {}
): Promise<PaymentConfigStatus> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<PaymentConfigStatus>("/payments/config", {
    ...options,
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.headers ?? {})
    }
  });
  return res.data;
}

export async function createPaymentOrder(
  accessToken: string,
  payload: {
    organisationId: string;
    amountPaise: number;
  },
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<{
  payment: PaymentRecord;
  providerOrder: {
    id: string;
    amount: number;
    currency: "INR";
    keyId?: string;
  };
}> {
  assertAccessTokenJwt(accessToken);
  if (
    typeof payload.organisationId !== "string" ||
    payload.organisationId.trim().length === 0
  ) {
    throw new Error("Select a valid approved NGO before starting checkout.");
  }
  const normalizedOrgId = payload.organisationId.trim();
  const res = await apiRequest<{
    payment: PaymentRecord;
    providerOrder: {
      id: string;
      amount: number;
      currency: "INR";
      keyId?: string;
    };
  }>("/payments/orders", {
    ...options,
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "Idempotency-Key": idempotencyKey,
      ...(options.headers ?? {})
    },
    body: JSON.stringify({
      organisationId: normalizedOrgId,
      amount: payload.amountPaise,
      currency: "INR"
    })
  });
  return res.data;
}

export async function verifyRazorpayPayment(
  accessToken: string,
  payload: {
    orderId: string;
    paymentId: string;
    signature: string;
  },
  idempotencyKey = createClientIdempotencyKey(),
  options: ApiRequestOptions = {}
): Promise<PaymentRecord> {
  assertAccessTokenJwt(accessToken);
  const res = await apiRequest<{ payment: PaymentRecord }>("/payments/verify", {
    ...options,
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "Idempotency-Key": idempotencyKey,
      ...(options.headers ?? {})
    },
    body: JSON.stringify(payload)
  });
  return res.data.payment;
}

export async function fetchMyPayments(
  accessToken: string,
  params: { status?: PaymentStatus; limit?: number; cursor?: string } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<PaymentRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams({ mine: "true" });
  if (params.status) search.set("status", params.status);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const res = await apiRequest<PaginatedResult<PaymentRecord>>(
    `/payments?${search.toString()}`,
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

export async function fetchOrganisationPayments(
  accessToken: string,
  organisationId: string,
  params: { status?: PaymentStatus; limit?: number; cursor?: string } = {},
  options: ApiRequestOptions = {}
): Promise<PaginatedResult<PaymentRecord>> {
  assertAccessTokenJwt(accessToken);
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);

  const qs = search.toString();
  const res = await apiRequest<PaginatedResult<PaymentRecord>>(
    `/payments${qs ? `?${qs}` : ""}`,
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
