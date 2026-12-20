import { randomUUID } from "node:crypto";
import { Router } from "express";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import {
  ADDRESS_VALIDATION_STATUSES,
  ALLOWED_AVATAR_CONTENT_TYPES,
  type AllowedAvatarContentType,
  type GeoAddress,
  type UploadRecord,
  type UserProfile
} from "../../domain/types.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import type {
  UploadRepository,
  UserRepository
} from "../../repositories/contracts.js";
import type {
  AccessTokenVerifier,
  CognitoProfileFetcher
} from "../auth/cognito.js";
import { verifyPlaceProofToken } from "../locations/geoPlacesProvider.js";
import {
  MAX_AVATAR_SIZE_BYTES,
  matchesMagicBytes,
  type ObjectStorageAdapter
} from "../uploads/s3Storage.js";

const REQUIRED_COGNITO_USER_SCOPE = "aws.cognito.signin.user.admin";

const AVATAR_EXT_BY_TYPE: Record<AllowedAvatarContentType, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp"
};

const FORBIDDEN_PROFILE_FIELDS = new Set([
  "userId",
  "sub",
  "email",
  "emailVerified",
  "email_verified",
  "phoneVerified",
  "phone_verified",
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
  "approvalStatus",
  "approved",
  "approvedBy",
  "avatarKey",
  "createdAt",
  "updatedAt"
]);

const ALLOWED_PATCH_FIELDS = new Set([
  "name",
  "phone",
  "address",
  "placeProofToken",
  "expectedVersion"
]);

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;

function sanitizeOptionalText(
  raw: unknown,
  field: string,
  maxLength: number
): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", `${field} must be a string.`);
  }
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  if (normalized.length > maxLength || CONTROL_CHAR_PATTERN.test(normalized)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${field} must be at most ${maxLength} characters without control characters.`
    );
  }
  return normalized;
}

export function normalizeAndValidateProfileName(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Full name must be a string."
    );
  }
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (
    normalized.length < 2 ||
    normalized.length > 120 ||
    CONTROL_CHAR_PATTERN.test(normalized)
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Full name must be between 2 and 120 characters."
    );
  }
  return normalized;
}

export function normalizeAndValidateProfilePhone(
  raw: unknown
): string | null {
  if (raw === null) return null;
  if (typeof raw !== "string") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Phone number must be a string or null."
    );
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 30 || CONTROL_CHAR_PATTERN.test(trimmed)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Enter a valid phone number (for example +919820455190)."
    );
  }
  const parsed = parsePhoneNumberFromString(trimmed, "IN");
  if (!parsed || !parsed.isValid()) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Enter a valid phone number in India or international format (for example +919820455190)."
    );
  }
  return parsed.number;
}

function sameProviderCore(a: GeoAddress, b: GeoAddress): boolean {
  return (
    a.validationStatus === b.validationStatus &&
    a.provider === b.provider &&
    a.providerPlaceId === b.providerPlaceId &&
    a.formattedAddress === b.formattedAddress &&
    (a.city ?? undefined) === (b.city ?? undefined) &&
    (a.state ?? undefined) === (b.state ?? undefined) &&
    (a.postalCode ?? undefined) === (b.postalCode ?? undefined) &&
    a.countryCode === b.countryCode &&
    a.latitude === b.latitude &&
    a.longitude === b.longitude &&
    (a.accuracy ?? undefined) === (b.accuracy ?? undefined)
  );
}

export function validateAndNormalizeAddressInput(params: {
  rawAddress: unknown;
  placeProofToken: unknown;
  existingAddress: GeoAddress | null | undefined;
  userId: string;
  proofSecret?: string;
  nowMs: number;
  nowIso: string;
}): GeoAddress | null {
  if (params.rawAddress === null) {
    return null;
  }
  if (
    typeof params.rawAddress !== "object" ||
    params.rawAddress === null ||
    Array.isArray(params.rawAddress)
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "address must be a valid object or null."
    );
  }

  const obj = params.rawAddress as Record<string, unknown>;
  const validationStatus = obj.validationStatus;
  if (
    typeof validationStatus !== "string" ||
    !(ADDRESS_VALIDATION_STATUSES as readonly string[]).includes(validationStatus)
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "address.validationStatus must be PROVIDER_MATCHED, APPROXIMATE, or MANUAL_UNVERIFIED."
    );
  }

  const rawCountry =
    typeof obj.countryCode === "string"
      ? obj.countryCode.trim().toUpperCase()
      : "IN";
  if (!/^[A-Z]{2}$/.test(rawCountry)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "address.countryCode must be a valid 2-letter ISO code."
    );
  }

  const addressLine1 = sanitizeOptionalText(
    obj.addressLine1,
    "addressLine1",
    160
  );
  const addressLine2 = sanitizeOptionalText(
    obj.addressLine2,
    "addressLine2",
    160
  );
  const landmark = sanitizeOptionalText(obj.landmark, "landmark", 160);
  const locality = sanitizeOptionalText(obj.locality, "locality", 100);
  const city = sanitizeOptionalText(obj.city, "city", 100);
  const district = sanitizeOptionalText(obj.district, "district", 100);
  const state = sanitizeOptionalText(obj.state, "state", 100);
  const postalCode = sanitizeOptionalText(obj.postalCode, "postalCode", 20);

  if (postalCode && rawCountry === "IN" && !/^\d{6}$/.test(postalCode)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Indian PIN codes must be exactly 6 digits."
    );
  }

  const explicitFormatted = sanitizeOptionalText(
    obj.formattedAddress,
    "formattedAddress",
    300
  );
  const composedFormatted = [
    addressLine2,
    addressLine1,
    locality,
    city,
    state,
    postalCode
  ]
    .filter((v): v is string => Boolean(v))
    .join(", ");
  const formattedAddress = explicitFormatted || composedFormatted;
  if (!formattedAddress) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "A street/area address or formattedAddress is required."
    );
  }

  if (validationStatus === "MANUAL_UNVERIFIED") {
    if (
      obj.latitude !== undefined ||
      obj.longitude !== undefined ||
      obj.provider !== undefined ||
      obj.providerPlaceId !== undefined ||
      obj.geocodedAt !== undefined ||
      params.placeProofToken !== undefined
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Manual / Unverified addresses cannot include provider coordinates or place metadata."
      );
    }

    if (!city || !state) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "City and State are required for Manual / Unverified addresses."
      );
    }

    return {
      formattedAddress,
      ...(addressLine1 ? { addressLine1 } : {}),
      ...(addressLine2 ? { addressLine2 } : {}),
      ...(landmark ? { landmark } : {}),
      ...(locality ? { locality } : {}),
      city,
      ...(district ? { district } : {}),
      state,
      ...(postalCode ? { postalCode } : {}),
      countryCode: rawCountry,
      validationStatus: "MANUAL_UNVERIFIED",
      confirmedByUserAt: params.nowIso
    };
  }

  // PROVIDER_MATCHED or APPROXIMATE must carry legitimate coordinates + provider verification.
  const latitude = obj.latitude;
  const longitude = obj.longitude;
  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Provider-resolved address must include valid WGS 84 latitude and longitude."
    );
  }

  const providerPlaceId = sanitizeOptionalText(
    obj.providerPlaceId,
    "providerPlaceId",
    512
  );
  const accuracy = sanitizeOptionalText(obj.accuracy, "accuracy", 64);
  if (obj.provider !== "AWS_LOCATION_PLACES_V2" || !providerPlaceId) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Verified addresses must reference a valid AWS Location Places selection."
    );
  }

  const candidate: GeoAddress = {
    formattedAddress,
    ...(addressLine1 ? { addressLine1 } : {}),
    ...(addressLine2 ? { addressLine2 } : {}),
    ...(landmark ? { landmark } : {}),
    ...(locality ? { locality } : {}),
    ...(city ? { city } : {}),
    ...(district ? { district } : {}),
    ...(state ? { state } : {}),
    ...(postalCode ? { postalCode } : {}),
    countryCode: rawCountry,
    latitude,
    longitude,
    provider: "AWS_LOCATION_PLACES_V2",
    providerPlaceId,
    ...(accuracy ? { accuracy } : {}),
    validationStatus: validationStatus as "PROVIDER_MATCHED" | "APPROXIMATE",
    confirmedByUserAt: params.nowIso,
    geocodedAt:
      typeof obj.geocodedAt === "string" ? obj.geocodedAt : params.nowIso
  };

  const token =
    typeof params.placeProofToken === "string" ? params.placeProofToken : "";
  const proofValid =
    token &&
    params.proofSecret &&
    params.proofSecret.length >= 16 &&
    verifyPlaceProofToken({
      token,
      secret: params.proofSecret,
      userId: params.userId,
      address: candidate,
      nowMs: params.nowMs
    });

  const matchesExisting =
    params.existingAddress !== null &&
    params.existingAddress !== undefined &&
    sameProviderCore(candidate, params.existingAddress);

  if (!proofValid && !matchesExisting) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Address coordinates or standardized location did not match a verified provider selection. Select a suggestion again or switch to Manual / Unverified."
    );
  }

  if (matchesExisting && params.existingAddress?.geocodedAt) {
    candidate.geocodedAt = params.existingAddress.geocodedAt;
  }

  return candidate;
}

export async function buildProfileResponsePayload(
  user: UserProfile,
  storage: ObjectStorageAdapter
): Promise<{
  user: Omit<UserProfile, "avatarKey"> & { hasAvatar: boolean };
  avatarUrl: string | null;
  avatarExpiresAt: string | null;
}> {
  let avatarUrl: string | null = null;
  let avatarExpiresAt: string | null = null;

  if (user.avatarKey && storage.isConfigured()) {
    try {
      const signed = await storage.createPresignedDownloadUrl({
        s3Key: user.avatarKey
      });
      avatarUrl = signed.downloadUrl;
      avatarExpiresAt = signed.expiresAt;
    } catch {
      avatarUrl = null;
      avatarExpiresAt = null;
    }
  }

  const { avatarKey, ...publicFields } = user;
  return {
    user: {
      ...publicFields,
      hasAvatar: Boolean(avatarKey)
    },
    avatarUrl,
    avatarExpiresAt
  };
}

export function createProfileRouter(deps: {
  verifier: AccessTokenVerifier;
  profileFetcher: CognitoProfileFetcher;
  userRepo: UserRepository;
  uploadsRepo: UploadRepository;
  storage: ObjectStorageAdapter;
  placeProofSecret?: string;
  now?: () => Date;
}): Router {
  const router = Router();
  const nowFn = () => (deps.now ? deps.now() : new Date());

  async function loadOrInitializeUser(
    req: AuthenticatedRequest
  ): Promise<UserProfile> {
    const auth = req.auth!;
    const existing = await deps.userRepo.getById(auth.userId);
    if (existing) return existing;

    if (auth.scopes.includes(REQUIRED_COGNITO_USER_SCOPE)) {
      const cognitoUser = await deps.profileFetcher.getUserByAccessToken(
        auth.accessToken
      );
      if (cognitoUser.sub !== auth.userId || !cognitoUser.emailVerified || !cognitoUser.email) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Verified Cognito email is required."
        );
      }
      const normalizedEmail = cognitoUser.email.trim().toLowerCase();
      return deps.userRepo.upsertFromCognito({
        userId: auth.userId,
        email: normalizedEmail,
        emailVerified: true,
        name:
          cognitoUser.name?.trim() ||
          normalizedEmail.split("@")[0] ||
          "WarmBridge User",
        phone: cognitoUser.phone?.trim() || null,
        nowIso: nowFn().toISOString()
      });
    }

    throw new AppError(404, "NOT_FOUND", "User profile not found.");
  }

  router.get(
    "/me/profile",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const authReq = req as AuthenticatedRequest;
        if (!authReq.auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }
        const user = await loadOrInitializeUser(authReq);
        const data = await buildProfileResponsePayload(user, deps.storage);
        res.status(200).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    "/me/profile",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const authReq = req as AuthenticatedRequest;
        const auth = authReq.auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        for (const key of Object.keys(body)) {
          if (FORBIDDEN_PROFILE_FIELDS.has(key)) {
            throw new AppError(
              403,
              "FORBIDDEN",
              `Client cannot modify protected profile field: ${key}.`
            );
          }
          if (!ALLOWED_PATCH_FIELDS.has(key)) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              `Unsupported field in profile update: ${key}.`
            );
          }
        }

        const existing = await loadOrInitializeUser(authReq);
        const now = nowFn();
        const nowIso = now.toISOString();

        const nextName =
          "name" in body
            ? normalizeAndValidateProfileName(body.name)
            : undefined;

        let nextPhone: string | null | undefined;
        let nextPhoneVerified: boolean | undefined;
        if ("phone" in body) {
          nextPhone = normalizeAndValidateProfilePhone(body.phone);
          nextPhoneVerified =
            nextPhone !== null && nextPhone === existing.phone
              ? Boolean(existing.phoneVerified)
              : false;
        }

        const nextAddress =
          "address" in body
            ? validateAndNormalizeAddressInput({
                rawAddress: body.address,
                placeProofToken: body.placeProofToken,
                existingAddress: existing.address,
                userId: auth.userId,
                proofSecret: deps.placeProofSecret,
                nowMs: now.getTime(),
                nowIso
              })
            : undefined;

        let expectedVersion: number | undefined;
        if ("expectedVersion" in body && body.expectedVersion !== undefined) {
          if (
            typeof body.expectedVersion !== "number" ||
            !Number.isInteger(body.expectedVersion) ||
            body.expectedVersion < 1
          ) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "expectedVersion must be a positive integer."
            );
          }
          expectedVersion = body.expectedVersion;
        }

        const updated = await deps.userRepo.updateProfile({
          userId: auth.userId,
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(nextPhone !== undefined ? { phone: nextPhone } : {}),
          ...(nextPhoneVerified !== undefined
            ? { phoneVerified: nextPhoneVerified }
            : {}),
          ...(nextAddress !== undefined ? { address: nextAddress } : {}),
          ...(expectedVersion !== undefined ? { expectedVersion } : {}),
          nowIso
        });

        const data = await buildProfileResponsePayload(updated, deps.storage);
        res.status(200).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/me/avatar/presign",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        if (!deps.storage.isConfigured()) {
          throw new AppError(
            500,
            "INTERNAL_ERROR",
            "Private avatar storage is not configured."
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

        if (
          typeof body.contentType !== "string" ||
          !(ALLOWED_AVATAR_CONTENT_TYPES as readonly string[]).includes(
            body.contentType
          )
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Unsupported avatar contentType. Allowed types: image/jpeg, image/png, image/webp."
          );
        }

        const contentType = body.contentType as AllowedAvatarContentType;
        const sizeBytes = body.sizeBytes;
        if (
          typeof sizeBytes !== "number" ||
          !Number.isInteger(sizeBytes) ||
          sizeBytes < 1 ||
          sizeBytes > MAX_AVATAR_SIZE_BYTES
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Avatar image size must be between 1 byte and 3 MB (3145728 bytes)."
          );
        }

        const uploadId = randomUUID();
        const ext = AVATAR_EXT_BY_TYPE[contentType];
        const s3Key = `profile-avatars/${auth.userId}/${uploadId}${ext}`;
        const nowIso = nowFn().toISOString();

        const { uploadUrl, expiresAt } =
          await deps.storage.createPresignedUploadUrl({
            s3Key,
            contentType,
            sizeBytes
          });

        const record: UploadRecord = {
          uploadId,
          userId: auth.userId,
          s3Key,
          contentType,
          sizeBytes,
          purpose: "PROFILE_AVATAR",
          status: "PRESIGNED",
          createdAt: nowIso,
          updatedAt: nowIso
        };

        await deps.uploadsRepo.create(record);

        res.status(200).json({
          data: {
            uploadId,
            s3Key,
            uploadUrl,
            expiresAt
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/me/avatar/confirm",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const authReq = req as AuthenticatedRequest;
        const auth = authReq.auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        if (!deps.storage.isConfigured()) {
          throw new AppError(
            500,
            "INTERNAL_ERROR",
            "Private avatar storage is not configured."
          );
        }

        const body = req.body as Record<string, unknown> | undefined;
        const uploadId =
          body && typeof body.uploadId === "string" ? body.uploadId.trim() : "";
        if (!uploadId) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "uploadId is required to confirm avatar upload."
          );
        }

        const record = await deps.uploadsRepo.getById(uploadId);
        if (!record) {
          throw new AppError(404, "NOT_FOUND", "Avatar upload record not found.");
        }
        if (
          record.userId !== auth.userId ||
          record.purpose !== "PROFILE_AVATAR" ||
          !record.s3Key.startsWith(`profile-avatars/${auth.userId}/`)
        ) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "You are not authorized to attach this avatar upload."
          );
        }

        const inspected = await deps.storage.inspectUploadedObject(record.s3Key);
        if (
          inspected.contentLength < 1 ||
          inspected.contentLength > MAX_AVATAR_SIZE_BYTES
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Uploaded avatar must be between 1 byte and 3 MB."
          );
        }
        if (
          inspected.contentType.split(";")[0]?.trim().toLowerCase() !==
          record.contentType
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Uploaded avatar content-type does not match presigned record."
          );
        }
        if (!matchesMagicBytes(record.contentType, inspected.magicBytes)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Uploaded avatar failed server image signature verification."
          );
        }

        const existing = await loadOrInitializeUser(authReq);
        const oldAvatarKey = existing.avatarKey;
        const updated = await deps.userRepo.updateProfile({
          userId: auth.userId,
          avatarKey: record.s3Key,
          nowIso: nowFn().toISOString()
        });

        if (
          oldAvatarKey &&
          oldAvatarKey !== record.s3Key &&
          oldAvatarKey.startsWith(`profile-avatars/${auth.userId}/`)
        ) {
          await deps.storage.deleteObject?.(oldAvatarKey).catch(() => {});
        }

        const data = await buildProfileResponsePayload(updated, deps.storage);
        res.status(200).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  router.delete(
    "/me/avatar",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const authReq = req as AuthenticatedRequest;
        const auth = authReq.auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const existing = await loadOrInitializeUser(authReq);
        const oldAvatarKey = existing.avatarKey;

        const updated = await deps.userRepo.updateProfile({
          userId: auth.userId,
          avatarKey: null,
          nowIso: nowFn().toISOString()
        });

        if (
          oldAvatarKey &&
          deps.storage.isConfigured() &&
          oldAvatarKey.startsWith(`profile-avatars/${auth.userId}/`)
        ) {
          await deps.storage.deleteObject?.(oldAvatarKey).catch(() => {});
        }

        const data = await buildProfileResponsePayload(updated, deps.storage);
        res.status(200).json({ data });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/me/avatar",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const authReq = req as AuthenticatedRequest;
        if (!authReq.auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }
        const user = await loadOrInitializeUser(authReq);
        const data = await buildProfileResponsePayload(user, deps.storage);
        res.status(200).json({
          data: {
            avatarUrl: data.avatarUrl,
            expiresAt: data.avatarExpiresAt
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
