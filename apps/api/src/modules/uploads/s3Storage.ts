import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { ApiEnv } from "../../config/env.js";
import type {
  AllowedAvatarContentType,
  AllowedUploadContentType
} from "../../domain/types.js";
import { AppError } from "../../middleware/errorHandler.js";

export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB (NGO evidence)
export const MAX_AVATAR_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB (profile avatar)
export const PRESIGN_PUT_TTL_SECONDS = 120;
export const PRESIGN_GET_TTL_SECONDS = 120;

export interface VerifiedS3Object {
  contentLength: number;
  contentType: string;
  magicBytes: Uint8Array;
}

export interface ObjectStorageAdapter {
  isConfigured(): boolean;
  createPresignedUploadUrl(params: {
    s3Key: string;
    contentType: AllowedUploadContentType | AllowedAvatarContentType;
    sizeBytes: number;
  }): Promise<{ uploadUrl: string; expiresAt: string }>;
  inspectUploadedObject(s3Key: string): Promise<VerifiedS3Object>;
  createPresignedDownloadUrl(params: {
    s3Key: string;
  }): Promise<{ downloadUrl: string; expiresAt: string }>;
  deleteObject?(s3Key: string): Promise<void>;
}

export function matchesMagicBytes(
  contentType: AllowedUploadContentType | AllowedAvatarContentType,
  bytes: Uint8Array
): boolean {
  if (contentType === "image/jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (contentType === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (contentType === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (contentType === "application/pdf") {
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }
  return false;
}

export class AwsS3StorageAdapter implements ObjectStorageAdapter {
  private readonly client: S3Client;
  private readonly bucketName: string;

  constructor(params: { region: string; bucketName: string }) {
    this.client = new S3Client({ region: params.region });
    this.bucketName = params.bucketName;
  }

  isConfigured(): boolean {
    return true;
  }

  async createPresignedUploadUrl(params: {
    s3Key: string;
    contentType: AllowedUploadContentType | AllowedAvatarContentType;
    sizeBytes: number;
  }): Promise<{ uploadUrl: string; expiresAt: string }> {
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: params.s3Key,
      ContentType: params.contentType,
      ContentLength: params.sizeBytes
    });

    const uploadUrl = await getSignedUrl(this.client, command, {
      expiresIn: PRESIGN_PUT_TTL_SECONDS
    });
    const expiresAt = new Date(
      Date.now() + PRESIGN_PUT_TTL_SECONDS * 1000
    ).toISOString();

    return { uploadUrl, expiresAt };
  }

  async inspectUploadedObject(s3Key: string): Promise<VerifiedS3Object> {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: s3Key
        })
      );

      const contentLength = head.ContentLength ?? 0;
      const contentType = head.ContentType ?? "";

      const getRes = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: s3Key,
          Range: "bytes=0-15"
        })
      );

      const byteArray = getRes.Body
        ? await getRes.Body.transformToByteArray()
        : new Uint8Array(0);

      return {
        contentLength,
        contentType,
        magicBytes: byteArray
      };
    } catch (error) {
      const errName =
        typeof error === "object" && error !== null && "name" in error
          ? String((error as { name: unknown }).name)
          : "";
      if (errName === "NotFound" || errName === "NoSuchKey") {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Uploaded evidence object was not found in private storage."
        );
      }
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Unable to verify uploaded evidence object."
      );
    }
  }

  async createPresignedDownloadUrl(params: {
    s3Key: string;
  }): Promise<{ downloadUrl: string; expiresAt: string }> {
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: params.s3Key
    });

    const downloadUrl = await getSignedUrl(this.client, command, {
      expiresIn: PRESIGN_GET_TTL_SECONDS
    });
    const expiresAt = new Date(
      Date.now() + PRESIGN_GET_TTL_SECONDS * 1000
    ).toISOString();

    return { downloadUrl, expiresAt };
  }

  async deleteObject(s3Key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucketName,
        Key: s3Key
      })
    );
  }
}

export function createUnconfiguredStorageAdapter(): ObjectStorageAdapter {
  const fail = (): never => {
    throw new AppError(
      500,
      "INTERNAL_ERROR",
      "Private upload storage is not configured."
    );
  };
  return {
    isConfigured: () => false,
    createPresignedUploadUrl: fail,
    inspectUploadedObject: fail,
    createPresignedDownloadUrl: fail,
    deleteObject: fail
  };
}

export function createStorageAdapter(env: ApiEnv): ObjectStorageAdapter {
  if (!env.uploadBucketName) {
    return createUnconfiguredStorageAdapter();
  }
  return new AwsS3StorageAdapter({
    region: env.awsRegion,
    bucketName: env.uploadBucketName
  });
}
