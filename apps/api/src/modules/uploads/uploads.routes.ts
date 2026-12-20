import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  ALLOWED_UPLOAD_CONTENT_TYPES,
  type AllowedUploadContentType,
  type UploadRecord
} from "../../domain/types.js";
import { PLATFORM_ORGANISATION_ID, PLATFORM_SCOPE_ID } from "../../lib/dynamodbKeys.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { requireEffectiveDonorAccount } from "../../middleware/effectiveRole.js";
import type {
  MembershipRepository,
  UploadRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import {
  MAX_UPLOAD_SIZE_BYTES,
  type ObjectStorageAdapter
} from "./s3Storage.js";

const EXTENSION_BY_TYPE: Record<AllowedUploadContentType, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "application/pdf": ".pdf"
};

export function createUploadsRouter(deps: {
  verifier: AccessTokenVerifier;
  uploadsRepo: UploadRepository;
  membershipRepo: MembershipRepository;
  storage: ObjectStorageAdapter;
}): Router {
  const router = Router();

  router.post(
    "/uploads/presign",
    requireAuth(deps.verifier),
    requireEffectiveDonorAccount(
      deps.membershipRepo,
      "upload NGO registration evidence"
    ),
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
            "Private upload storage is not configured."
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

        if (body.purpose !== "NGO_EVIDENCE") {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Upload purpose must be NGO_EVIDENCE."
          );
        }

        if (
          typeof body.contentType !== "string" ||
          !(ALLOWED_UPLOAD_CONTENT_TYPES as readonly string[]).includes(
            body.contentType
          )
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Unsupported contentType. Allowed types: image/jpeg, image/png, application/pdf."
          );
        }

        const contentType = body.contentType as AllowedUploadContentType;
        const sizeBytes = body.sizeBytes;
        if (
          typeof sizeBytes !== "number" ||
          !Number.isInteger(sizeBytes) ||
          sizeBytes < 1 ||
          sizeBytes > MAX_UPLOAD_SIZE_BYTES
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "File size must be between 1 byte and 5 MB (5242880 bytes)."
          );
        }

        const uploadId = randomUUID();
        const ext = EXTENSION_BY_TYPE[contentType];
        const s3Key = `evidence/${auth.userId}/${uploadId}${ext}`;
        const nowIso = new Date().toISOString();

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
          purpose: "NGO_EVIDENCE",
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

  router.get(
    "/uploads/:uploadId/download",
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
            "Private upload storage is not configured."
          );
        }

        const uploadId = String(req.params.uploadId ?? "").trim();
        if (!uploadId) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "uploadId parameter is required."
          );
        }

        const record = await deps.uploadsRepo.getById(uploadId);
        if (!record) {
          throw new AppError(404, "NOT_FOUND", "Upload record not found.");
        }

        const isOwner = record.userId === auth.userId;
        let isSuperAdmin = false;
        if (!isOwner && record.purpose === "NGO_EVIDENCE") {
          const superAdminMembership =
            await deps.membershipRepo.getAuthoritativeMembership({
              organisationId: PLATFORM_ORGANISATION_ID,
              userId: auth.userId,
              role: "SUPER_ADMIN",
              scopeId: PLATFORM_SCOPE_ID
            });
          isSuperAdmin =
            superAdminMembership !== null &&
            superAdminMembership.status === "ACTIVE" &&
            superAdminMembership.role === "SUPER_ADMIN";
        }

        if (!isOwner && !isSuperAdmin) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "You are not authorized to access this private evidence file."
          );
        }

        const { downloadUrl, expiresAt } =
          await deps.storage.createPresignedDownloadUrl({
            s3Key: record.s3Key
          });

        res.status(200).json({
          data: {
            downloadUrl,
            expiresAt
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
