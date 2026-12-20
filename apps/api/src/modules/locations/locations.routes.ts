import { Router } from "express";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import {
  signPlaceProofToken,
  type AddressSuggestion,
  type GeoPlacesProvider
} from "./geoPlacesProvider.js";

const SUGGESTION_RATE_WINDOW_MS = 60_000;
const SUGGESTION_RATE_LIMIT = 30;
const SUGGESTION_CACHE_TTL_MS = 60_000;

export function createLocationsRouter(deps: {
  verifier: AccessTokenVerifier;
  geoProvider: GeoPlacesProvider;
  placeProofSecret?: string;
  now?: () => Date;
}): Router {
  const router = Router();
  const rateHistoryByUser = new Map<string, number[]>();
  const suggestionCache = new Map<
    string,
    { expiresAtMs: number; items: AddressSuggestion[] }
  >();

  const nowFn = () => (deps.now ? deps.now() : new Date());

  function requireProofSecret(): string {
    const secret = deps.placeProofSecret?.trim();
    if (!secret || secret.length < 16 || secret.startsWith("replace-with-")) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Location verification secret is not configured."
      );
    }
    return secret;
  }

  function enforceRateLimit(userId: string, nowMs: number): void {
    const existing = (rateHistoryByUser.get(userId) ?? []).filter(
      (ts) => nowMs - ts < SUGGESTION_RATE_WINDOW_MS
    );
    if (existing.length >= SUGGESTION_RATE_LIMIT) {
      throw new AppError(
        429,
        "RATE_LIMITED",
        "Too many address search requests. Wait a few seconds and try again."
      );
    }
    existing.push(nowMs);
    rateHistoryByUser.set(userId, existing);
  }

  router.get(
    "/locations/suggestions",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        if (!deps.geoProvider.isConfigured()) {
          throw new AppError(
            503,
            "LOCATION_PROVIDER_UNCONFIGURED",
            "Address autocomplete provider is not configured. Use Manual / Unverified address entry instead."
          );
        }

        const rawQuery = typeof req.query.q === "string" ? req.query.q : "";
        const query = rawQuery.replace(/\s+/g, " ").trim();
        if (query.length < 3 || query.length > 200) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Search query must be between 3 and 200 characters."
          );
        }

        const nowMs = nowFn().getTime();
        enforceRateLimit(auth.userId, nowMs);

        const cacheKey = `IND:${query.toLowerCase()}`;
        const cached = suggestionCache.get(cacheKey);
        if (cached && cached.expiresAtMs > nowMs) {
          res.status(200).json({ data: { items: cached.items } });
          return;
        }

        const items = await deps.geoProvider.searchSuggestions(query);
        suggestionCache.set(cacheKey, {
          expiresAtMs: nowMs + SUGGESTION_CACHE_TTL_MS,
          items
        });
        if (suggestionCache.size > 200) {
          const oldestKey = suggestionCache.keys().next().value;
          if (oldestKey) suggestionCache.delete(oldestKey);
        }

        res.status(200).json({ data: { items } });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/locations/resolve",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        if (!deps.geoProvider.isConfigured()) {
          throw new AppError(
            503,
            "LOCATION_PROVIDER_UNCONFIGURED",
            "Address autocomplete provider is not configured. Use Manual / Unverified address entry instead."
          );
        }

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        const placeId =
          typeof body.placeId === "string" ? body.placeId.trim() : "";
        if (!placeId || placeId.length > 512) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Valid placeId is required."
          );
        }

        const secret = requireProofSecret();
        const nowDate = nowFn();
        enforceRateLimit(auth.userId,nowDate.getTime());
        const nowIso = nowDate.toISOString();
        const resolved = await deps.geoProvider.resolvePlace(placeId, nowIso);
        const placeProofToken = signPlaceProofToken({
          secret,
          userId: auth.userId,
          address: resolved.address,
          nowMs: nowDate.getTime()
        });

        res.status(200).json({
          data: {
            address: resolved.address,
            placeType: resolved.placeType,
            ...(resolved.approximateReason
              ? { approximateReason: resolved.approximateReason }
              : {}),
            placeProofToken
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
