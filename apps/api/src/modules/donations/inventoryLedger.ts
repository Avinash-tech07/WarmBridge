import type {
  DonationCategory,
  DonationStatus,
  InventoryBalanceRecord
} from "../../domain/types.js";
import { AppError } from "../../middleware/errorHandler.js";

/**
 * Validates positive integer quantities for donation pledges/receipts.
 */
export function requirePositiveQuantity(
  value: unknown,
  fieldName: string,
  max = 10000
): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be an integer between 1 and ${max}.`
    );
  }
  return value;
}

/**
 * Validates non-negative integer counts (acceptedQty / rejectedQty).
 */
export function requireNonNegativeQuantity(
  value: unknown,
  fieldName: string,
  max = 10000
): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be an integer between 0 and ${max}.`
    );
  }
  return value;
}

/**
 * Validates inspection math and maps accepted vs rejected counts to the
 * authoritative DonationStatus outcome per docs/DATA_MODEL.md.
 */
export function resolveInspectionOutcome(input: {
  receivedQty: unknown;
  acceptedQty: unknown;
  rejectedQty: unknown;
}): {
  receivedQty: number;
  acceptedQty: number;
  rejectedQty: number;
  status: Extract<DonationStatus, "ACCEPTED" | "PARTIALLY_ACCEPTED" | "REJECTED">;
} {
  const receivedQty = requirePositiveQuantity(input.receivedQty, "receivedQty");
  const acceptedQty = requireNonNegativeQuantity(input.acceptedQty, "acceptedQty");
  const rejectedQty = requireNonNegativeQuantity(input.rejectedQty, "rejectedQty");

  if (acceptedQty + rejectedQty !== receivedQty) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "acceptedQty + rejectedQty must equal receivedQty."
    );
  }

  let status: Extract<
    DonationStatus,
    "ACCEPTED" | "PARTIALLY_ACCEPTED" | "REJECTED"
  >;
  if (acceptedQty === receivedQty) {
    status = "ACCEPTED";
  } else if (acceptedQty > 0) {
    status = "PARTIALLY_ACCEPTED";
  } else {
    status = "REJECTED";
  }

  return {
    receivedQty,
    acceptedQty,
    rejectedQty,
    status
  };
}

/**
 * Creates a zeroed centre inventory balance record.
 */
export function createEmptyInventoryBalance(
  organisationId: string,
  centreId: string,
  category: DonationCategory,
  updatedAt: string,
  centreName?: string
): InventoryBalanceRecord {
  return {
    organisationId,
    centreId,
    centreName,
    category,
    available: 0,
    reserved: 0,
    inTransit: 0,
    delivered: 0,
    writtenOff: 0,
    acceptedTotal: 0,
    version: 0,
    updatedAt
  };
}

/**
 * Enforces docs/DATA_MODEL.md & docs/API_CONTRACT.md stock invariant:
 * acceptedTotal === available + reserved + inTransit + delivered + writtenOff,
 * with all buckets non-negative integers.
 */
export function assertInventoryInvariant(balance: InventoryBalanceRecord): void {
  const buckets = [
    balance.available,
    balance.reserved,
    balance.inTransit,
    balance.delivered,
    balance.writtenOff,
    balance.acceptedTotal,
    balance.version
  ];
  if (buckets.some((n) => !Number.isInteger(n) || n < 0)) {
    throw new AppError(
      409,
      "CONFLICT",
      "Inventory ledger contains invalid negative or non-integer balances."
    );
  }

  const bucketSum =
    balance.available +
    balance.reserved +
    balance.inTransit +
    balance.delivered +
    balance.writtenOff;

  if (balance.acceptedTotal !== bucketSum) {
    throw new AppError(
      409,
      "CONFLICT",
      "Inventory accounting invariant violated: acceptedTotal mismatch."
    );
  }
}

/**
 * Computes the next inventory balance after inspection-accepted intake.
 * Physical pledge or handover alone never calls this; only inspected acceptedQty > 0 increments available.
 */
export function applyAcceptedInventoryDelta(
  current: InventoryBalanceRecord | null,
  params: {
    organisationId: string;
    centreId: string;
    centreName?: string;
    category: DonationCategory;
    acceptedQty: number;
    nowIso: string;
  }
): InventoryBalanceRecord {
  const base =
    current ??
    createEmptyInventoryBalance(
      params.organisationId,
      params.centreId,
      params.category,
      params.nowIso,
      params.centreName
    );
  assertInventoryInvariant(base);

  const next: InventoryBalanceRecord = {
    organisationId: base.organisationId,
    centreId: base.centreId,
    centreName: params.centreName ?? base.centreName,
    category: base.category,
    available: base.available + params.acceptedQty,
    reserved: base.reserved,
    inTransit: base.inTransit,
    delivered: base.delivered,
    writtenOff: base.writtenOff,
    acceptedTotal: base.acceptedTotal + params.acceptedQty,
    version: base.version + (params.acceptedQty > 0 ? 1 : 0),
    updatedAt: params.nowIso
  };
  assertInventoryInvariant(next);
  return next;
}
