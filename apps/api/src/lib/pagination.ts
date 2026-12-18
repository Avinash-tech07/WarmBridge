import { AppError } from "../middleware/errorHandler.js";

export interface PaginationParams {
  limit: number;
  offset: number;
}

export function parsePaginationQuery(query: {
  limit?: unknown;
  cursor?: unknown;
}): PaginationParams {
  let limit = 20;
  if (query.limit !== undefined && query.limit !== "") {
    const rawLimit = Number(query.limit);
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Query parameter limit must be an integer between 1 and 100."
      );
    }
    limit = rawLimit;
  }

  let offset = 0;
  if (query.cursor !== undefined && query.cursor !== "") {
    if (typeof query.cursor !== "string") {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid pagination cursor.");
    }
    try {
      const decoded = JSON.parse(
        Buffer.from(query.cursor, "base64url").toString("utf8")
      ) as unknown;
      if (
        typeof decoded !== "object" ||
        decoded === null ||
        !("offset" in decoded) ||
        typeof (decoded as { offset: unknown }).offset !== "number" ||
        !Number.isInteger((decoded as { offset: number }).offset) ||
        (decoded as { offset: number }).offset < 0
      ) {
        throw new Error("Invalid offset");
      }
      offset = (decoded as { offset: number }).offset;
    } catch {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid pagination cursor.");
    }
  }

  return { limit, offset };
}

export function paginateItems<T>(
  items: readonly T[],
  params: PaginationParams
): { items: T[]; nextCursor: string | null } {
  const sliced = items.slice(params.offset, params.offset + params.limit);
  const nextOffset = params.offset + sliced.length;
  const nextCursor =
    nextOffset < items.length
      ? Buffer.from(JSON.stringify({ offset: nextOffset }), "utf8").toString(
          "base64url"
        )
      : null;

  return {
    items: sliced,
    nextCursor
  };
}
