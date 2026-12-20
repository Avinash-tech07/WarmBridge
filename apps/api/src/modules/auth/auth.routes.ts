import { Router } from "express";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { UserRepository } from "../../repositories/contracts.js";
import { buildProfileResponsePayload } from "../profile/profile.routes.js";
import type { ObjectStorageAdapter } from "../uploads/s3Storage.js";
import type { AccessTokenVerifier, CognitoProfileFetcher } from "./cognito.js";

const REQUIRED_COGNITO_USER_SCOPE = "aws.cognito.signin.user.admin";

const FORBIDDEN_PROFILE_SYNC_FIELDS = new Set([
  "userId",
  "sub",
  "email",
  "emailVerified",
  "email_verified",
  "role",
  "roles",
  "scope",
  "scopeType",
  "scopeId",
  "organisationId",
  "orgId",
  "membership",
  "memberships",
  "isSuperAdmin",
  "superAdmin",
  "status",
  "approvedBy"
]);

const ALLOWED_PROFILE_SYNC_FIELDS = new Set(["name", "phone"]);

interface ValidatedProfileFallbacks {
  name?: string;
  phone?: string;
}

function parseProfileSyncBody(body: unknown): ValidatedProfileFallbacks {
  if (body === undefined) {
    return {};
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Request body must be a JSON object."
    );
  }

  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_PROFILE_SYNC_FIELDS.has(key)) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Client-supplied identity or role assignment is forbidden."
      );
    }
    if (!ALLOWED_PROFILE_SYNC_FIELDS.has(key)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Unsupported field in profile sync payload: ${key}.`
      );
    }
  }

  const result: ValidatedProfileFallbacks = {};

  if ("name" in record && record.name !== undefined) {
    if (typeof record.name !== "string") {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Fallback name must be a string."
      );
    }
    const trimmed = record.name.trim();
    if (trimmed.length === 0 || trimmed.length > 120) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Fallback name must be between 1 and 120 characters."
      );
    }
    result.name = trimmed;
  }

  if ("phone" in record && record.phone !== undefined) {
    if (typeof record.phone !== "string") {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Fallback phone must be a string."
      );
    }
    const trimmed = record.phone.trim();
    if (trimmed.length > 30) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Fallback phone must be at most 30 characters."
      );
    }
    if (trimmed.length > 0) {
      result.phone = trimmed;
    }
  }

  return result;
}

export function createAuthRouter(deps: {
  verifier: AccessTokenVerifier;
  profileFetcher: CognitoProfileFetcher;
  userRepo: UserRepository;
  storage?: ObjectStorageAdapter;
}): Router {
  const router = Router();

  router.post(
    "/auth/profile-sync",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(
            401,
            "UNAUTHORIZED",
            "Authentication is required."
          );
        }

        if (!auth.scopes.includes(REQUIRED_COGNITO_USER_SCOPE)) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Access token is missing the required aws.cognito.signin.user.admin scope."
          );
        }

        const fallbacks = parseProfileSyncBody(req.body);
        const cognitoUser = await deps.profileFetcher.getUserByAccessToken(
          auth.accessToken
        );

        if (cognitoUser.sub !== auth.userId) {
          throw new AppError(
            401,
            "UNAUTHORIZED",
            "Verified Cognito profile does not match access token subject."
          );
        }

        if (!cognitoUser.emailVerified || !cognitoUser.email) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "A verified Cognito email address is required."
          );
        }

        const normalizedEmail = cognitoUser.email.trim().toLowerCase();
        const emailLocalPart = normalizedEmail.split("@")[0]?.trim();
        const resolvedName =
          cognitoUser.name?.trim() ||
          fallbacks.name ||
          emailLocalPart ||
          "WarmBridge User";
        const resolvedPhone =
          cognitoUser.phone?.trim() || fallbacks.phone || null;

        const user = await deps.userRepo.upsertFromCognito({
          userId: auth.userId,
          email: normalizedEmail,
          emailVerified: true,
          name: resolvedName,
          phone: resolvedPhone,
          nowIso: new Date().toISOString()
        });

        const data = deps.storage
          ? await buildProfileResponsePayload(user, deps.storage)
          : {
              user: {
                userId: user.userId,
                email: user.email,
                emailVerified: user.emailVerified,
                name: user.name,
                phone: user.phone,
                phoneVerified: user.phoneVerified ?? false,
                hasAvatar: Boolean(user.avatarKey),
                address: user.address ?? null,
                version: user.version ?? 1,
                createdAt: user.createdAt,
                updatedAt: user.updatedAt
              },
              avatarUrl: null,
              avatarExpiresAt: null
            };

        res.status(200).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
