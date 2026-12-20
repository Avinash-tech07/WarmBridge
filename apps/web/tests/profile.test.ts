import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/lib/api-client";
import {
  addressDraftFromGeo,
  applyStandardizedAddressFieldEdit,
  confirmMyAvatar,
  deleteMyAvatar,
  fetchAddressSuggestions,
  fetchMyProfile,
  formatCoordinatesSummary,
  MAX_AVATAR_FILE_BYTES,
  presignMyAvatar,
  resolveAddressPlace,
  toGeoAddressSubmission,
  updateMyProfile,
  validateAvatarFile,
  validateProfileFormInput,
  type GeoAddress
} from "../src/lib/profile-api";

function makeAccessJwt(sub = "user-profile-1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString(
    "base64url"
  );
  const body = Buffer.from(
    JSON.stringify({
      sub,
      token_use: "access",
      scope: "aws.cognito.signin.user.admin"
    })
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

test("validateAvatarFile enforces MIME allowlist and 3 MB cap", () => {
  assert.equal(validateAvatarFile({ type: "image/jpeg", size: 1024 }), null);
  assert.equal(validateAvatarFile({ type: "image/png", size: 2048 }), null);
  assert.equal(
    validateAvatarFile({ type: "image/webp", size: MAX_AVATAR_FILE_BYTES }),
    null
  );

  assert.match(
    validateAvatarFile({ type: "image/svg+xml", size: 1024 }) ?? "",
    /Unsupported image format/
  );
  assert.match(
    validateAvatarFile({ type: "text/html", size: 512 }) ?? "",
    /Unsupported image format/
  );
  assert.match(
    validateAvatarFile({ type: "image/png", size: MAX_AVATAR_FILE_BYTES + 1 }) ?? "",
    /3 MB/
  );
  assert.match(
    validateAvatarFile({ type: "image/jpeg", size: 0 }) ?? "",
    /1 byte and 3 MB/
  );
});

test("validateProfileFormInput validates name, optional phone, and address rules", () => {
  assert.equal(
    validateProfileFormInput({
      name: "Ananya शर्मा",
      phone: "+919820455190",
      includeAddress: true,
      address: {
        formattedAddress: "14 Pali Hill, Mumbai 400050",
        city: "Mumbai",
        state: "Maharashtra",
        postalCode: "400050",
        countryCode: "IN",
        validationStatus: "PROVIDER_MATCHED"
      }
    }),
    null
  );

  assert.match(
    validateProfileFormInput({
      name: "A",
      phone: "",
      includeAddress: false
    }) ?? "",
    /between 2 and 120/
  );

  assert.match(
    validateProfileFormInput({
      name: "Aarav Patel",
      phone: "bad",
      includeAddress: false
    }) ?? "",
    /valid phone number/
  );

  assert.match(
    validateProfileFormInput({
      name: "Aarav Patel",
      phone: "",
      includeAddress: true,
      address: {
        formattedAddress: "Near Market",
        city: "",
        state: "Maharashtra",
        postalCode: "400050",
        countryCode: "IN",
        validationStatus: "MANUAL_UNVERIFIED"
      }
    }) ?? "",
    /City and State are required/
  );

  assert.match(
    validateProfileFormInput({
      name: "Aarav Patel",
      phone: "",
      includeAddress: true,
      address: {
        formattedAddress: "14 Pali Hill",
        city: "Mumbai",
        state: "Maharashtra",
        postalCode: "4000",
        countryCode: "IN",
        validationStatus: "MANUAL_UNVERIFIED"
      }
    }) ?? "",
    /6 digits/
  );
});

test("addressDraftFromGeo, toGeoAddressSubmission, and applyStandardizedAddressFieldEdit handle verified and stale edits cleanly", () => {
  const emptyDraft = addressDraftFromGeo(null);
  assert.equal(emptyDraft.validationStatus, "MANUAL_UNVERIFIED");
  assert.deepEqual(toGeoAddressSubmission(emptyDraft), { address: null });

  const verifiedGeo: GeoAddress = {
    formattedAddress: "14 Pali Hill, Bandra West, Mumbai 400050",
    addressLine1: "14 Pali Hill",
    locality: "Bandra West",
    city: "Mumbai",
    state: "Maharashtra",
    postalCode: "400050",
    countryCode: "IN",
    latitude: 19.0644,
    longitude: 72.8271,
    provider: "AWS_LOCATION_PLACES_V2",
    providerPlaceId: "place_123",
    accuracy: "EXACT_OR_STREET",
    validationStatus: "PROVIDER_MATCHED",
    geocodedAt: "2026-12-20T10:00:00.000Z"
  };

  const draft = {
    ...addressDraftFromGeo(verifiedGeo),
    addressLine2: "Flat 302",
    landmark: "Near Carter Rd",
    placeProofToken: "proof.sig"
  };

  const submission = toGeoAddressSubmission(draft);
  assert.equal(submission.placeProofToken, "proof.sig");
  assert.equal(submission.address?.validationStatus, "PROVIDER_MATCHED");
  assert.equal(submission.address?.latitude, 19.0644);
  assert.equal(submission.address?.addressLine2, "Flat 302");

  // Materially modifying city invalidates verified provider metadata and coordinates
  const staleEdited = applyStandardizedAddressFieldEdit(draft, "city", "Pune");
  assert.equal(staleEdited.validationStatus, "MANUAL_UNVERIFIED");
  assert.equal(staleEdited.latitude, undefined);
  assert.equal(staleEdited.longitude, undefined);
  assert.equal(staleEdited.provider, undefined);
  assert.equal(staleEdited.placeProofToken, undefined);

  const manualSubmission = toGeoAddressSubmission(staleEdited);
  assert.equal(manualSubmission.placeProofToken, undefined);
  assert.equal(manualSubmission.address?.validationStatus, "MANUAL_UNVERIFIED");
  assert.equal(manualSubmission.address?.latitude, undefined);

  assert.equal(formatCoordinatesSummary(verifiedGeo), "19.0644° N, 72.8271° E");
  assert.equal(formatCoordinatesSummary(null), null);
});

test("profile and location API client methods send Bearer access tokens and propagate server errors", async () => {
  const token = makeAccessJwt("user-client-1");
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; auth: string | null; body?: string }> = [];

  globalThis.fetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      auth: headers.get("Authorization"),
      body: typeof init?.body === "string" ? init.body : undefined
    });

    if (url.includes("/locations/suggestions")) {
      return new Response(
        JSON.stringify({
          data: {
            items: [
              {
                placeId: "place_1",
                label: "Bandra West, Mumbai",
                placeType: "Locality",
                validationPreview: "APPROXIMATE"
              }
            ]
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("/locations/resolve")) {
      return new Response(
        JSON.stringify({
          data: {
            address: {
              formattedAddress: "Bandra West, Mumbai",
              countryCode: "IN",
              validationStatus: "APPROXIMATE",
              latitude: 19.06,
              longitude: 72.83
            },
            placeType: "Locality",
            placeProofToken: "proof.token"
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("/me/avatar/presign")) {
      return new Response(
        JSON.stringify({
          data: {
            uploadId: "up_1",
            s3Key: "profile-avatars/user-client-1/up_1.png",
            uploadUrl: "https://s3.example.test/put",
            expiresAt: "2026-12-20T10:05:00.000Z"
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("/me/profile") && (init?.method ?? "GET") === "PATCH") {
      return new Response(
        JSON.stringify({
          error: {
            code: "CONFLICT",
            message: "Profile was updated in another session."
          }
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        data: {
          user: {
            userId: "user-client-1",
            email: "client@example.org",
            emailVerified: true,
            name: "Client User",
            phone: null,
            phoneVerified: false,
            hasAvatar: false,
            version: 1,
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z"
          },
          avatarUrl: null,
          avatarExpiresAt: null
        }
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const profile = await fetchMyProfile(token);
    assert.equal(profile.user.userId, "user-client-1");

    const suggestions = await fetchAddressSuggestions(token, "Bandra");
    assert.equal(suggestions.length, 1);

    const resolved = await resolveAddressPlace(token, "place_1");
    assert.equal(resolved.placeProofToken, "proof.token");

    const presigned = await presignMyAvatar(token, {
      contentType: "image/png",
      sizeBytes: 2048
    });
    assert.equal(presigned.uploadId, "up_1");

    await confirmMyAvatar(token, "up_1");
    await deleteMyAvatar(token);

    await assert.rejects(
      () => updateMyProfile(token, { name: "Conflict Name", expectedVersion: 1 }),
      (err: unknown) => err instanceof ApiError && err.status === 409 && err.code === "CONFLICT"
    );

    for (const c of calls) {
      assert.equal(c.auth, `Bearer ${token}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
