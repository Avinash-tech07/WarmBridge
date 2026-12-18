import { createHash } from "node:crypto";
import type { Request } from "express";
import { AppError } from "../middleware/errorHandler.js";

export function parseIdempotencyKeyHeader(
  req: Request,
  options: { required?: boolean } = {}
): string | undefined {
  const raw = req.header("idempotency-key")?.trim();
  if (!raw) {
    if (options.required) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Idempotency-Key header is required for this operation."
      );
    }
    return undefined;
  }

  if (raw.length > 128) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Idempotency-Key header must be at most 128 characters."
    );
  }

  return raw;
}

export function computeRequestHash(payload: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(payload ?? null))
    .digest("hex");
}
