import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { SimpleJwksCache } from "aws-jwt-verify/jwk";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { ApiEnv } from "../src/config/env.js";
import type {
  AllowedAvatarContentType,
  AllowedUploadContentType
} from "../src/domain/types.js";
import {
  AwsCognitoAccessTokenVerifier,
  type CognitoUserAttributes
} from "../src/modules/auth/cognito.js";
import {
  AwsGeoPlacesProvider,
  classifyPlacesV2Precision,
  createUnconfiguredGeoPlacesProvider,
  type AddressSuggestion,
  type GeoPlacesProvider,
  type ResolvedPlaceResult
} from "../src/modules/locations/geoPlacesProvider.js";
import type {
  ObjectStorageAdapter,
  VerifiedS3Object
} from "../src/modules/uploads/s3Storage.js";
import { DynamoUserRepository } from "../src/repositories/dynamodb.repositories.js";
import { createInMemoryTestRepositories } from "../src/repositories/inMemory.repositories.js";

const TEST_POOL_ID = "ap-south-1_WarmBridge";
const TEST_CLIENT_ID = "warmbridge-web-client";
const TEST_ISSUER = `https://cognito-idp.ap-south-1.amazonaws.com/${TEST_POOL_ID}`;
const TEST_SECRET = "test-profile-hmac-secret-at-least-32-chars!!";

const testEnv: ApiEnv = {
  nodeEnv: "test",
  port: 4000,
  allowedOrigins: ["http://localhost:3000"],
  awsRegion: "ap-south-1",
  cognitoUserPoolId: TEST_POOL_ID,
  cognitoClientId: TEST_CLIENT_ID,
  inviteHmacSecret: TEST_SECRET,
  otpHmacSecret: TEST_SECRET
};

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d
]);
const VALID_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50
]);

function signJwt(params: {
  privateKey: KeyObject;
  kid: string;
  sub: string;
  scope?: string;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid: params.kid })
  ).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      sub: params.sub,
      iss: TEST_ISSUER,
      client_id: TEST_CLIENT_ID,
      token_use: "access",
      scope: params.scope ?? "aws.cognito.signin.user.admin openid email",
      auth_time: nowSec,
      iat: nowSec,
      exp: nowSec + 3600,
      username: params.sub
    })
  ).toString("base64url");
  const signingInput = `${header}.${body}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  return `${signingInput}.${signer.sign(params.privateKey, "base64url")}`;
}

class InMemoryAvatarStorageDouble implements ObjectStorageAdapter {
  readonly objects = new Map<
    string,
    { contentLength: number; contentType: string; bytes: Uint8Array }
  >();
  readonly deletedKeys: string[] = [];

  isConfigured(): boolean {
    return true;
  }

  putTestObject(
    s3Key: string,
    contentType: string,
    bytes: Uint8Array,
    reportedLength = bytes.length
  ): void {
    this.objects.set(s3Key, {
      contentLength: reportedLength,
      contentType,
      bytes
    });
  }

  async createPresignedUploadUrl(params: {
    s3Key: string;
    contentType: AllowedUploadContentType | AllowedAvatarContentType;
    sizeBytes: number;
  }): Promise<{ uploadUrl: string; expiresAt: string }> {
    return {
      uploadUrl: `https://s3-upload.example.test/${params.s3Key}`,
      expiresAt: new Date(Date.now() + 120_000).toISOString()
    };
  }

  async inspectUploadedObject(s3Key: string): Promise<VerifiedS3Object> {
    const obj = this.objects.get(s3Key);
    if (!obj) {
      throw new Error("Missing object");
    }
    return {
      contentLength: obj.contentLength,
      contentType: obj.contentType,
      magicBytes: obj.bytes.slice(0, 16)
    };
  }

  async createPresignedDownloadUrl(params: {
    s3Key: string;
  }): Promise<{ downloadUrl: string; expiresAt: string }> {
    return {
      downloadUrl: `https://s3-signed.example.test/${params.s3Key}?X-Amz-Signature=test`,
      expiresAt: new Date(Date.now() + 120_000).toISOString()
    };
  }

  async deleteObject(s3Key: string): Promise<void> {
    this.deletedKeys.push(s3Key);
    this.objects.delete(s3Key);
  }
}

class FakeGeoPlacesProvider implements GeoPlacesProvider {
  searchCallCount = 0;

  isConfigured(): boolean {
    return true;
  }

  async searchSuggestions(query: string): Promise<AddressSuggestion[]> {
    this.searchCallCount += 1;
    const lowered = query.toLowerCase();
    if (lowered.includes("empty")) {
      return [];
    }
    if (lowered.includes("pin") || lowered.includes("400050")) {
      return [
        {
          placeId: "place_pin_400050",
          label: "400050, Mumbai, Maharashtra, India",
          secondaryText: "Mumbai Suburban, Maharashtra, 400050",
          placeType: "PostalCode",
          validationPreview: "APPROXIMATE"
        }
      ];
    }
    return [
      {
        placeId: "place_bandra_precise",
        label: "14 Pali Hill, Bandra West, Mumbai 400050, Maharashtra, India",
        secondaryText: "Bandra West, Mumbai, Maharashtra, 400050",
        placeType: "PointAddress",
        validationPreview: "PROVIDER_MATCHED"
      },
      {
        placeId: "place_locality_approx",
        label: "Bandra West, Mumbai, Maharashtra, India",
        secondaryText: "Mumbai, Maharashtra",
        placeType: "Locality",
        validationPreview: "APPROXIMATE"
      }
    ];
  }

  async resolvePlace(
    placeId: string,
    nowIso: string
  ): Promise<ResolvedPlaceResult> {
    if (placeId === "place_pin_400050" || placeId === "place_locality_approx") {
      return {
        placeType: placeId === "place_pin_400050" ? "PostalCode" : "Locality",
        approximateReason:
          "Location resolved at area, locality, or PIN centroid granularity rather than an exact street building.",
        address: {
          formattedAddress:
            placeId === "place_pin_400050"
              ? "400050, Mumbai, Maharashtra, India"
              : "Bandra West, Mumbai, Maharashtra, India",
          locality: "Bandra West",
          city: "Mumbai",
          district: "Mumbai Suburban",
          state: "Maharashtra",
          postalCode: "400050",
          countryCode: "IN",
          latitude: 19.0607,
          longitude: 72.8362,
          provider: "AWS_LOCATION_PLACES_V2",
          providerPlaceId: placeId,
          validationStatus: "APPROXIMATE",
          accuracy: "APPROXIMATE_CENTROID",
          geocodedAt: nowIso
        }
      };
    }

    return {
      placeType: "PointAddress",
      address: {
        formattedAddress:
          "14 Pali Hill, Bandra West, Mumbai 400050, Maharashtra, India",
        addressLine1: "14 Pali Hill",
        locality: "Bandra West",
        city: "Mumbai",
        district: "Mumbai Suburban",
        state: "Maharashtra",
        postalCode: "400050",
        countryCode: "IN",
        latitude: 19.0644,
        longitude: 72.8271,
        provider: "AWS_LOCATION_PLACES_V2",
        providerPlaceId: placeId,
        validationStatus: "PROVIDER_MATCHED",
        accuracy: "EXACT_OR_STREET",
        geocodedAt: nowIso
      }
    };
  }
}

function createHarness(options?: {
  nowMs?: () => number;
  geoProvider?: GeoPlacesProvider;
}) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048
  });
  const kid = "wb-profile-key-1";
  const jwk = publicKey.export({ format: "jwk" }) as {
    kty: string;
    n: string;
    e: string;
  };
  const { jwksUri } = CognitoJwtVerifier.parseUserPoolId(TEST_POOL_ID);
  const jwksCache = new SimpleJwksCache();
  jwksCache.addJwks(jwksUri, {
    keys: [{ kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", use: "sig", kid }]
  });

  const verifier = new AwsCognitoAccessTokenVerifier({
    userPoolId: TEST_POOL_ID,
    clientId: TEST_CLIENT_ID,
    jwksCache
  });

  const profilesByToken = new Map<string, CognitoUserAttributes>();
  const tokenFor = (
    sub: string,
    email: string,
    name = `User ${sub}`
  ): string => {
    const token = signJwt({ privateKey, kid, sub });
    profilesByToken.set(token, { sub, email, emailVerified: true, name });
    return token;
  };

  const repositories = createInMemoryTestRepositories();
  const storage = new InMemoryAvatarStorageDouble();
  const geoProvider = options?.geoProvider ?? new FakeGeoPlacesProvider();

  let currentMs = Date.parse("2026-12-20T10:00:00.000Z");
  const nowFn = () => new Date(options?.nowMs ? options.nowMs() : currentMs);

  const app = createApp({
    env: testEnv,
    repositories,
    storage,
    geoProvider,
    inviteHmacSecret: TEST_SECRET,
    otpHmacSecret: TEST_SECRET,
    now: nowFn,
    auth: {
      verifier,
      profileFetcher: {
        async getUserByAccessToken(accessToken) {
          const profile = profilesByToken.get(accessToken);
          if (!profile) {
            throw new Error("Unexpected Cognito lookup");
          }
          return profile;
        }
      }
    }
  });

  return {
    app,
    repositories,
    storage,
    geoProvider,
    tokenFor,
    advanceMs(ms: number) {
      currentMs += ms;
    }
  };
}

describe("Six-Role My Profile, Secure Avatars & AWS Location Places V2", () => {
  it("allows all six WarmBridge roles to read and update their own profile, avatar, and address", async () => {
    const h = createHarness();
    const roles = [
      {
        sub: "user-donor",
        email: "donor@example.org",
        role: null,
        scopeType: null,
        scopeId: null,
        orgId: null
      },
      {
        sub: "user-super-admin",
        email: "super@example.org",
        role: "SUPER_ADMIN" as const,
        scopeType: "PLATFORM" as const,
        scopeId: "PLATFORM",
        orgId: "PLATFORM"
      },
      {
        sub: "user-ngo-admin",
        email: "ngo@example.org",
        role: "NGO_ADMIN" as const,
        scopeType: "ORGANISATION" as const,
        scopeId: "org_1",
        orgId: "org_1"
      },
      {
        sub: "user-centre-mgr",
        email: "centre@example.org",
        role: "CENTRE_MANAGER" as const,
        scopeType: "CENTRE" as const,
        scopeId: "ctr_1",
        orgId: "org_1"
      },
      {
        sub: "user-shelter-mgr",
        email: "shelter@example.org",
        role: "SHELTER_MANAGER" as const,
        scopeType: "SHELTER" as const,
        scopeId: "shl_1",
        orgId: "org_1"
      },
      {
        sub: "user-volunteer",
        email: "volunteer@example.org",
        role: "VOLUNTEER" as const,
        scopeType: "ORGANISATION" as const,
        scopeId: "org_1",
        orgId: "org_1"
      }
    ];

    for (const entry of roles) {
      if (entry.role && entry.scopeType && entry.scopeId && entry.orgId) {
        h.repositories.memberships.seed({
          membershipId: `mem_${entry.sub}`,
          organisationId: entry.orgId,
          userId: entry.sub,
          role: entry.role,
          scopeType: entry.scopeType,
          scopeId: entry.scopeId,
          status: "ACTIVE",
          createdAt: "2026-12-20T09:00:00.000Z",
          updatedAt: "2026-12-20T09:00:00.000Z"
        });
      }

      const token = h.tokenFor(entry.sub, entry.email, `Initial ${entry.sub}`);

      // Initial profile read via GET /me/profile
      const getRes = await request(h.app)
        .get("/me/profile")
        .set("Authorization", `Bearer ${token}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body.data.user.userId).toBe(entry.sub);
      expect(getRes.body.data.user.hasAvatar).toBe(false);
      expect(getRes.body.data.user.avatarKey).toBeUndefined();

      // Suggestions & place resolution
      const sugRes = await request(h.app)
        .get("/locations/suggestions?q=Bandra")
        .set("Authorization", `Bearer ${token}`);
      expect(sugRes.status).toBe(200);
      expect(sugRes.body.data.items.length).toBe(2);

      const resolveRes = await request(h.app)
        .post("/locations/resolve")
        .set("Authorization", `Bearer ${token}`)
        .send({ placeId: "place_bandra_precise" });
      expect(resolveRes.status).toBe(200);
      expect(resolveRes.body.data.address.validationStatus).toBe(
        "PROVIDER_MATCHED"
      );
      expect(typeof resolveRes.body.data.placeProofToken).toBe("string");

      // Update profile with verified address, Unicode name, and E.164 phone
      const patchRes = await request(h.app)
        .patch("/me/profile")
        .set("Authorization", `Bearer ${token}`)
        .send({
          name: `Aarav ${entry.sub}`,
          phone: "9820455190",
          address: {
            ...resolveRes.body.data.address,
            addressLine2: "Flat 302",
            landmark: "Near Carter Road"
          },
          placeProofToken: resolveRes.body.data.placeProofToken,
          expectedVersion: 1
        });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.user.name).toBe(`Aarav ${entry.sub}`);
      expect(patchRes.body.data.user.phone).toBe("+919820455190");
      expect(patchRes.body.data.user.phoneVerified).toBe(false);
      expect(patchRes.body.data.user.version).toBe(2);
      expect(patchRes.body.data.user.address.validationStatus).toBe(
        "PROVIDER_MATCHED"
      );
      expect(patchRes.body.data.user.address.addressLine2).toBe("Flat 302");

      // Avatar presign + upload + confirm + delete
      const presignRes = await request(h.app)
        .post("/me/avatar/presign")
        .set("Authorization", `Bearer ${token}`)
        .send({ contentType: "image/png", sizeBytes: VALID_PNG_BYTES.length });
      expect(presignRes.status).toBe(200);
      expect(presignRes.body.data.s3Key).toMatch(
        new RegExp(`^profile-avatars/${entry.sub}/`)
      );

      h.storage.putTestObject(
        presignRes.body.data.s3Key,
        "image/png",
        VALID_PNG_BYTES
      );

      const confirmRes = await request(h.app)
        .post("/me/avatar/confirm")
        .set("Authorization", `Bearer ${token}`)
        .send({ uploadId: presignRes.body.data.uploadId });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.data.user.hasAvatar).toBe(true);
      expect(confirmRes.body.data.user.avatarKey).toBeUndefined();
      expect(confirmRes.body.data.avatarUrl).toContain(
        `profile-avatars/${entry.sub}/`
      );
    }

    // Improvement #1 DONOR-only boundaries stay intact!
    const ngoToken = h.tokenFor("user-ngo-admin", "ngo@example.org");
    const pledgeAttempt = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${ngoToken}`)
      .send({
        centreId: "ctr_1",
        quantity: 5
      });
    expect(pledgeAttempt.status).toBe(403);
  });

  it("enforces authentication, blocks privilege escalation, and blocks cross-user avatar access", async () => {
    const h = createHarness();
    expect((await request(h.app).get("/me/profile")).status).toBe(401);
    expect((await request(h.app).patch("/me/profile").send({ name: "X" })).status).toBe(401);
    expect((await request(h.app).post("/me/avatar/presign").send({})).status).toBe(401);
    expect((await request(h.app).get("/locations/suggestions?q=Mumbai")).status).toBe(401);

    const tokenA = h.tokenFor("user-alpha", "alpha@example.org", "Alpha");
    const tokenB = h.tokenFor("user-beta", "beta@example.org", "Beta");

    // Protected-field privilege escalation attempts
    for (const forbiddenBody of [
      { role: "SUPER_ADMIN" },
      { roles: ["SUPER_ADMIN"] },
      { userId: "user-super-admin" },
      { email: "hijack@example.org" },
      { emailVerified: true },
      { phoneVerified: true },
      { organisationId: "org_other" },
      { isSuperAdmin: true },
      { avatarKey: "profile-avatars/user-beta/secret.png" },
      { memberships: [] }
    ]) {
      const res = await request(h.app)
        .patch("/me/profile")
        .set("Authorization", `Bearer ${tokenA}`)
        .send(forbiddenBody);
      expect(res.status).toBe(403);
    }

    // Cross-user uploadId spoofing on /me/avatar/confirm and /uploads/:uploadId/download
    const presignB = await request(h.app)
      .post("/me/avatar/presign")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ contentType: "image/jpeg", sizeBytes: VALID_JPEG_BYTES.length });
    expect(presignB.status).toBe(200);
    h.storage.putTestObject(
      presignB.body.data.s3Key,
      "image/jpeg",
      VALID_JPEG_BYTES
    );

    const hijackConfirm = await request(h.app)
      .post("/me/avatar/confirm")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ uploadId: presignB.body.data.uploadId });
    expect(hijackConfirm.status).toBe(403);

    // Even SUPER_ADMIN cannot download another user's private avatar via /uploads/:uploadId/download
    h.repositories.memberships.seed({
      membershipId: "mem-super-privacy",
      organisationId: "PLATFORM",
      userId: "user-super-privacy",
      role: "SUPER_ADMIN",
      scopeType: "PLATFORM",
      scopeId: "PLATFORM",
      status: "ACTIVE",
      createdAt: "2026-12-20T09:00:00.000Z",
      updatedAt: "2026-12-20T09:00:00.000Z"
    });
    const superToken = h.tokenFor("user-super-privacy", "superp@example.org");
    const superDownload = await request(h.app)
      .get(`/uploads/${presignB.body.data.uploadId}/download`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(superDownload.status).toBe(403);
  });

  it("validates phone numbers, Unicode names, stale geocode protection, and manual/approximate addresses", async () => {
    const h = createHarness();
    const token = h.tokenFor("user-val", "val@example.org", "Initial User");

    // Invalid names
    expect(
      (
        await request(h.app)
          .patch("/me/profile")
          .set("Authorization", `Bearer ${token}`)
          .send({ name: "A" })
      ).status
    ).toBe(400);
    expect(
      (
        await request(h.app)
          .patch("/me/profile")
          .set("Authorization", `Bearer ${token}`)
          .send({ name: "X".repeat(121) })
      ).status
    ).toBe(400);

    // Unicode name succeeds
    const unicodeRes = await request(h.app)
      .patch("/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Ananya शर्मा" });
    expect(unicodeRes.status).toBe(200);
    expect(unicodeRes.body.data.user.name).toBe("Ananya शर्मा");

    // Invalid phone rejected, valid normalized, clearing works
    expect(
      (
        await request(h.app)
          .patch("/me/profile")
          .set("Authorization", `Bearer ${token}`)
          .send({ phone: "12345" })
      ).status
    ).toBe(400);

    const phoneRes = await request(h.app)
      .patch("/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ phone: "+91 98204 55190" });
    expect(phoneRes.status).toBe(200);
    expect(phoneRes.body.data.user.phone).toBe("+919820455190");
    expect(phoneRes.body.data.user.phoneVerified).toBe(false);

    const clearPhoneRes = await request(h.app)
      .patch("/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ phone: null });
    expect(clearPhoneRes.status).toBe(200);
    expect(clearPhoneRes.body.data.user.phone).toBeNull();

    // Tampered PROVIDER_MATCHED without placeProofToken rejected
    expect(
      (
        await request(h.app)
          .patch("/me/profile")
          .set("Authorization", `Bearer ${token}`)
          .send({
            address: {
              validationStatus: "PROVIDER_MATCHED",
              formattedAddress: "Fake Road, Mumbai",
              countryCode: "IN",
              latitude: 19.076,
              longitude: 72.8777
            }
          })
      ).status
    ).toBe(400);

    // MANUAL_UNVERIFIED rejects spoofed coordinates
    expect(
      (
        await request(h.app)
          .patch("/me/profile")
          .set("Authorization", `Bearer ${token}`)
          .send({
            address: {
              validationStatus: "MANUAL_UNVERIFIED",
              formattedAddress: "Near Old Post Office, Satara",
              city: "Satara",
              state: "Maharashtra",
              postalCode: "415001",
              countryCode: "IN",
              latitude: 17.68,
              longitude: 74.01
            }
          })
      ).status
    ).toBe(400);

    // Valid MANUAL_UNVERIFIED succeeds with no coordinates
    const manualRes = await request(h.app)
      .patch("/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        address: {
          validationStatus: "MANUAL_UNVERIFIED",
          formattedAddress: "Near Old Post Office, Satara",
          addressLine1: "Near Old Post Office",
          city: "Satara",
          state: "Maharashtra",
          postalCode: "415001",
          countryCode: "IN"
        }
      });
    expect(manualRes.status).toBe(200);
    expect(manualRes.body.data.user.address.validationStatus).toBe(
      "MANUAL_UNVERIFIED"
    );
    expect(manualRes.body.data.user.address.latitude).toBeUndefined();

    // PIN centroid resolves as APPROXIMATE
    const approxResolved = await request(h.app)
      .post("/locations/resolve")
      .set("Authorization", `Bearer ${token}`)
      .send({ placeId: "place_pin_400050" });
    expect(approxResolved.status).toBe(200);
    expect(approxResolved.body.data.address.validationStatus).toBe("APPROXIMATE");
    expect(approxResolved.body.data.approximateReason).toBeTruthy();

    // Save APPROXIMATE address
    const saveApprox = await request(h.app)
      .patch("/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        address: approxResolved.body.data.address,
        placeProofToken: approxResolved.body.data.placeProofToken
      });
    expect(saveApprox.status).toBe(200);
    expect(saveApprox.body.data.user.address.validationStatus).toBe("APPROXIMATE");

    // Editing addressLine2 / landmark preserves existing verified geocode without requiring new token
    const supplementalRes = await request(h.app)
      .patch("/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        address: {
          ...saveApprox.body.data.user.address,
          addressLine2: "Shop 4, Ground Floor",
          landmark: "Opposite Bus Stand"
        }
      });
    expect(supplementalRes.status).toBe(200);
    expect(supplementalRes.body.data.user.address.validationStatus).toBe(
      "APPROXIMATE"
    );
    expect(supplementalRes.body.data.user.address.addressLine2).toBe(
      "Shop 4, Ground Floor"
    );

    // Changing city/formattedAddress while claiming APPROXIMATE without fresh token is blocked
    const staleEditRes = await request(h.app)
      .patch("/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        address: {
          ...supplementalRes.body.data.user.address,
          city: "Pune",
          formattedAddress: "Completely Different City"
        }
      });
    expect(staleEditRes.status).toBe(400);
  });

  it("enforces avatar MIME, 3 MB limit, WebP/PNG/JPEG magic bytes, old avatar deletion, and profile preservation on re-login", async () => {
    const h = createHarness();
    const token = h.tokenFor("user-avatar", "avatar@example.org", "Cognito Default");

    // Unsupported MIME & > 3MB rejected
    expect(
      (
        await request(h.app)
          .post("/me/avatar/presign")
          .set("Authorization", `Bearer ${token}`)
          .send({ contentType: "image/svg+xml", sizeBytes: 1024 })
      ).status
    ).toBe(400);
    expect(
      (
        await request(h.app)
          .post("/me/avatar/presign")
          .set("Authorization", `Bearer ${token}`)
          .send({
            contentType: "image/png",
            sizeBytes: 3 * 1024 * 1024 + 1
          })
      ).status
    ).toBe(400);

    // Spoofed HTML bytes disguised as image/jpeg rejected on confirm
    const badPresign = await request(h.app)
      .post("/me/avatar/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({ contentType: "image/jpeg", sizeBytes: 64 });
    expect(badPresign.status).toBe(200);
    h.storage.putTestObject(
      badPresign.body.data.s3Key,
      "image/jpeg",
      new TextEncoder().encode("<html><script>alert(1)</script></html>")
    );
    expect(
      (
        await request(h.app)
          .post("/me/avatar/confirm")
          .set("Authorization", `Bearer ${token}`)
          .send({ uploadId: badPresign.body.data.uploadId })
      ).status
    ).toBe(400);

    // Valid WebP upload succeeds
    const webpPresign = await request(h.app)
      .post("/me/avatar/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({ contentType: "image/webp", sizeBytes: VALID_WEBP_BYTES.length });
    expect(webpPresign.status).toBe(200);
    h.storage.putTestObject(
      webpPresign.body.data.s3Key,
      "image/webp",
      VALID_WEBP_BYTES
    );
    const confirmWebp = await request(h.app)
      .post("/me/avatar/confirm")
      .set("Authorization", `Bearer ${token}`)
      .send({ uploadId: webpPresign.body.data.uploadId });
    expect(confirmWebp.status).toBe(200);
    expect(confirmWebp.body.data.user.hasAvatar).toBe(true);

    // Replacing avatar with JPEG deletes old WebP key from S3
    const jpgPresign = await request(h.app)
      .post("/me/avatar/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({ contentType: "image/jpeg", sizeBytes: VALID_JPEG_BYTES.length });
    h.storage.putTestObject(
      jpgPresign.body.data.s3Key,
      "image/jpeg",
      VALID_JPEG_BYTES
    );
    const confirmJpg = await request(h.app)
      .post("/me/avatar/confirm")
      .set("Authorization", `Bearer ${token}`)
      .send({ uploadId: jpgPresign.body.data.uploadId });
    expect(confirmJpg.status).toBe(200);
    expect(h.storage.deletedKeys).toContain(webpPresign.body.data.s3Key);

    // GET /me/avatar returns signed URL without raw s3Key property
    const avatarGet = await request(h.app)
      .get("/me/avatar")
      .set("Authorization", `Bearer ${token}`);
    expect(avatarGet.status).toBe(200);
    expect(avatarGet.body.data.avatarUrl).toContain(jpgPresign.body.data.s3Key);
    expect(avatarGet.body.data.s3Key).toBeUndefined();

    // Update name/phone then simulate subsequent /auth/profile-sync login -> custom edits preserved!
    const editRes = await request(h.app)
      .patch("/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Custom Edited Name", phone: "+919820455190" });
    expect(editRes.status).toBe(200);

    const resyncRes = await request(h.app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Should Not Overwrite" });
    expect(resyncRes.status).toBe(200);
    expect(resyncRes.body.data.user.name).toBe("Custom Edited Name");
    expect(resyncRes.body.data.user.phone).toBe("+919820455190");
    expect(resyncRes.body.data.user.hasAvatar).toBe(true);
    expect(resyncRes.body.data.avatarUrl).toContain(jpgPresign.body.data.s3Key);

    // Delete avatar removes remaining S3 object
    const deleteRes = await request(h.app)
      .delete("/me/avatar")
      .set("Authorization", `Bearer ${token}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.user.hasAvatar).toBe(false);
    expect(deleteRes.body.data.avatarUrl).toBeNull();
    expect(h.storage.deletedKeys).toContain(jpgPresign.body.data.s3Key);

    // Public centre discovery never leaks any personal profile data
    const publicRes = await request(h.app).get("/public/centres");
    expect(publicRes.status).toBe(200);
    expect(JSON.stringify(publicRes.body)).not.toContain("+919820455190");
    expect(JSON.stringify(publicRes.body)).not.toContain("Custom Edited Name");
  });

  it("enforces location query validation, unconfigured provider 503, and rate limiting 429", async () => {
    const hUnconfigured = createHarness({
      geoProvider: createUnconfiguredGeoPlacesProvider()
    });
    const tUnconf = hUnconfigured.tokenFor("user-unconf", "unconf@example.org");
    const sug503 = await request(hUnconfigured.app)
      .get("/locations/suggestions?q=Bandra")
      .set("Authorization", `Bearer ${tUnconf}`);
    expect(sug503.status).toBe(503);
    expect(sug503.body.error.code).toBe("LOCATION_PROVIDER_UNCONFIGURED");

    const h = createHarness();
    const token = h.tokenFor("user-rate", "rate@example.org");
    expect(
      (
        await request(h.app)
          .get("/locations/suggestions?q=ab")
          .set("Authorization", `Bearer ${token}`)
      ).status
    ).toBe(400);

    // Cached repeat queries hit the cache but still count toward per-user burst limit
    for (let i = 0; i < 30; i += 1) {
      const okRes = await request(h.app)
        .get(`/locations/suggestions?q=Mumbai+${i}`)
        .set("Authorization", `Bearer ${token}`);
      expect(okRes.status).toBe(200);
    }

    const limitedRes = await request(h.app)
      .get("/locations/suggestions?q=Mumbai+overflow")
      .set("Authorization", `Bearer ${token}`);
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body.error.code).toBe("RATE_LIMITED");
  });

  it("verifies AwsGeoPlacesProvider IntendedUse=Storage, India filter, and precision classification", async () => {
    expect(classifyPlacesV2Precision("PointAddress").validationStatus).toBe(
      "PROVIDER_MATCHED"
    );
    expect(classifyPlacesV2Precision("Street").validationStatus).toBe(
      "PROVIDER_MATCHED"
    );
    expect(classifyPlacesV2Precision("PostalCode").validationStatus).toBe(
      "APPROXIMATE"
    );
    expect(classifyPlacesV2Precision("Locality").validationStatus).toBe(
      "APPROXIMATE"
    );

    const provider = new AwsGeoPlacesProvider("ap-south-1");
    const sentCommands: Array<{ name: string; input: Record<string, unknown> }> =
      [];
    const mockClient = {
      send: vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        sentCommands.push({ name: cmd.constructor.name, input: cmd.input });
        if (cmd.constructor.name === "AutocompleteCommand") {
          return {
            ResultItems: [
              {
                PlaceId: "aws-place-1",
                Title: "MG Road",
                PlaceType: "Street",
                Address: {
                  Label: "MG Road, Bengaluru 560001, Karnataka, India",
                  Locality: "Shivajinagar",
                  District: "Bengaluru Urban",
                  Region: { Name: "Karnataka" },
                  PostalCode: "560001"
                }
              }
            ]
          };
        }
        return {
          PlaceId: "aws-place-1",
          Title: "MG Road",
          PlaceType: "Street",
          Position: [77.6066, 12.9756],
          Address: {
            Label: "MG Road, Bengaluru 560001, Karnataka, India",
            Street: "MG Road",
            Locality: "Shivajinagar",
            District: "Bengaluru Urban",
            Region: { Name: "Karnataka" },
            PostalCode: "560001",
            Country: { Code2: "IN" }
          }
        };
      })
    };
    (provider as unknown as { client: typeof mockClient }).client = mockClient;

    const suggestions = await provider.searchSuggestions("MG Road");
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]?.validationPreview).toBe("PROVIDER_MATCHED");
    expect(sentCommands[0]?.name).toBe("AutocompleteCommand");
    expect(sentCommands[0]?.input).toMatchObject({
      QueryText: "MG Road",
      MaxResults: 5,
      IntendedUse: "SingleUse",
      Filter: { IncludeCountries: ["IND"] }
    });

    const resolved = await provider.resolvePlace(
      "aws-place-1",
      "2026-12-20T10:00:00.000Z"
    );
    expect(sentCommands[1]?.name).toBe("GetPlaceCommand");
    expect(sentCommands[1]?.input).toMatchObject({
      PlaceId: "aws-place-1",
      IntendedUse: "Storage"
    });
    expect(resolved.address.latitude).toBe(12.9756);
    expect(resolved.address.longitude).toBe(77.6066);
    expect(resolved.address.validationStatus).toBe("PROVIDER_MATCHED");
    expect(resolved.address.provider).toBe("AWS_LOCATION_PLACES_V2");
  });

  it("handles legacy DynamoDB user records cleanly and enforces expectedVersion optimistic locking", async () => {
    const sentInputs: Array<{ constructorName: string; input: Record<string, unknown> }> =
      [];
    const fakeDocClient = {
      send: vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        sentInputs.push({
          constructorName: cmd.constructor.name,
          input: cmd.input
        });
        if (cmd.constructor.name === "GetCommand") {
          return {
            Item: {
              PK: "USER#user-legacy",
              SK: "PROFILE",
              userId: "user-legacy",
              email: "legacy@example.org",
              emailVerified: true,
              name: "Legacy User",
              phone: null,
              createdAt: "2026-12-01T00:00:00.000Z",
              updatedAt: "2026-12-01T00:00:00.000Z"
            }
          };
        }
        const condErr = Object.assign(new Error("Conditional check failed"), {
          name: "ConditionalCheckFailedException"
        });
        throw condErr;
      })
    };

    const repo = new DynamoUserRepository(
      fakeDocClient as unknown as ConstructorParameters<typeof DynamoUserRepository>[0],
      "warmbridge-test-table"
    );

    const legacy = await repo.getById("user-legacy");
    expect(legacy).not.toBeNull();
    expect(legacy?.version).toBe(1);
    expect(legacy?.phoneVerified).toBe(false);
    expect(legacy?.avatarKey).toBeNull();
    expect(legacy?.address).toBeNull();

    await expect(
      repo.updateProfile({
        userId: "user-legacy",
        name: "Concurrent Update",
        expectedVersion: 2,
        nowIso: "2026-12-20T10:00:00.000Z"
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "CONFLICT"
    });
  });
});
