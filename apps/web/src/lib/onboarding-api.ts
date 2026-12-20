import {
  apiRequest,
  assertAccessTokenJwt,
  type ApiRequestOptions,
  type MembershipSummary
} from "./api-client";

export const MAX_EVIDENCE_FILE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_EVIDENCE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "application/pdf"
] as const;

export type AllowedEvidenceMimeType =
  (typeof ALLOWED_EVIDENCE_MIME_TYPES)[number];

export type OrganisationStatus =
  | "PENDING_REVIEW"
  | "NEEDS_INFO"
  | "APPROVED"
  | "REJECTED"
  | "SUSPENDED";

export type OrganisationReviewDecision =
  | "APPROVE"
  | "REJECT"
  | "NEEDS_INFO"
  | "SUSPEND";

export type InvitableRole =
  | "NGO_ADMIN"
  | "CENTRE_MANAGER"
  | "SHELTER_MANAGER"
  | "VOLUNTEER";

export interface OrganisationApplication {
  organisationId: string;
  name: string;
  registrationType?: string;
  registrationNumber?: string;
  representative: string;
  contact: {
    email: string;
    phone: string;
    city?: string;
    state?: string;
    description?: string;
  };
  address: string;
  evidenceKeys: string[];
  status: OrganisationStatus;
  reviewReason?: string;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceFileSummary {
  uploadId: string;
  s3Key: string;
  contentType: AllowedEvidenceMimeType;
  sizeBytes: number;
  status: string;
}

export interface PublicCentreItem {
  centreId: string;
  organisationId: string;
  organisationName: string;
  name: string;
  address: string;
  city: string;
  status: "ACTIVE" | "INACTIVE";
}

export interface CentreSummary {
  location?: import("@/components/live/map").Place;
  centreId: string;
  organisationId: string;
  name: string;
  address: string;
  city: string;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
}

export interface ShelterSummary {
  location?: import("@/components/live/map").Place;
  shelterId: string;
  organisationId: string;
  name: string;
  address: string;
  city: string;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
}

export interface InvitationSummary {
  inviteId: string;
  organisationId: string;
  email: string;
  role: InvitableRole;
  scopeType: "ORGANISATION" | "CENTRE" | "SHELTER";
  scopeId: string;
  expiresAt: string;
  status: "INVITED" | "ACCEPTED" | "REVOKED";
  deliveryStatus: "PENDING_MANUAL_HANDOFF";
  invitedBy: string;
  acceptedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VolunteerApplicationSummary {
  applicationId: string;
  organisationId: string;
  userId: string;
  availability: string;
  transport?: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewReason?: string;
  reviewedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export function validateEvidenceFile(file: {
  type: string;
  size: number;
}): string | null {
  if (
    !(ALLOWED_EVIDENCE_MIME_TYPES as readonly string[]).includes(file.type)
  ) {
    return "Unsupported file type. Upload a PDF, JPEG, or PNG document.";
  }
  if (file.size < 1 || file.size > MAX_EVIDENCE_FILE_BYTES) {
    return "File size must be between 1 byte and 5 MB.";
  }
  return null;
}

function authHeaders(
  accessToken: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const token = assertAccessTokenJwt(accessToken);
  return {
    Authorization: `Bearer ${token}`,
    ...extra
  };
}

function makeIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `wb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function presignEvidenceUpload(
  accessToken: string,
  input: { contentType: AllowedEvidenceMimeType; sizeBytes: number },
  options: ApiRequestOptions = {}
): Promise<{
  uploadId: string;
  s3Key: string;
  uploadUrl: string;
  expiresAt: string;
}> {
  const res = await apiRequest<{
    uploadId: string;
    s3Key: string;
    uploadUrl: string;
    expiresAt: string;
  }>("/uploads/presign", {
    ...options,
    method: "POST",
    headers: authHeaders(accessToken, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      purpose: "NGO_EVIDENCE",
      contentType: input.contentType,
      sizeBytes: input.sizeBytes
    })
  });
  return res.data;
}

export async function uploadFileToPresignedUrl(
  uploadUrl: string,
  file: File,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const response = await fetchImpl(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": file.type
    },
    body: file
  });
  if (!response.ok) {
    throw new Error(`Storage upload failed with HTTP ${response.status}.`);
  }
}

export async function getEvidenceDownloadUrl(
  accessToken: string,
  uploadId: string,
  options: ApiRequestOptions = {}
): Promise<{ downloadUrl: string; expiresAt: string }> {
  const res = await apiRequest<{ downloadUrl: string; expiresAt: string }>(
    `/uploads/${encodeURIComponent(uploadId)}/download`,
    {
      ...options,
      method: "GET",
      headers: authHeaders(accessToken)
    }
  );
  return res.data;
}

export async function submitOrganisationApplication(
  accessToken: string,
  payload: {
    name: string;
    registrationType?: string;
    registrationNumber?: string;
    representative: string;
    contact: {
      email: string;
      phone: string;
      city?: string;
      state?: string;
      description?: string;
    };
    address: string;
    evidenceKeys: string[];
  },
  options: ApiRequestOptions & { idempotencyKey?: string } = {}
): Promise<OrganisationApplication> {
  const res = await apiRequest<{ organisation: OrganisationApplication }>(
    "/organisations/applications",
    {
      ...options,
      method: "POST",
      headers: authHeaders(accessToken, {
        "Content-Type": "application/json",
        "Idempotency-Key": options.idempotencyKey ?? makeIdempotencyKey()
      }),
      body: JSON.stringify(payload)
    }
  );
  return res.data.organisation;
}

export async function fetchMyOrganisationApplications(
  accessToken: string,
  options: ApiRequestOptions = {}
): Promise<OrganisationApplication[]> {
  const res = await apiRequest<{
    items: OrganisationApplication[];
    nextCursor: string | null;
  }>("/organisations/applications/me?limit=50", {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken)
  });
  return res.data.items;
}

export async function resubmitOrganisationApplication(
  accessToken: string,
  orgId: string,
  payload: Record<string, unknown>,
  options: ApiRequestOptions = {}
): Promise<OrganisationApplication> {
  const res = await apiRequest<{ organisation: OrganisationApplication }>(
    `/organisations/${encodeURIComponent(orgId)}/resubmit`,
    {
      ...options,
      method: "POST",
      headers: authHeaders(accessToken, {
        "Content-Type": "application/json",
        "Idempotency-Key": makeIdempotencyKey()
      }),
      body: JSON.stringify(payload)
    }
  );
  return res.data.organisation;
}

export async function fetchOrganisationDetail(
  accessToken: string,
  orgId: string,
  options: ApiRequestOptions = {}
): Promise<{
  organisation: OrganisationApplication;
  evidenceFiles: EvidenceFileSummary[];
}> {
  const res = await apiRequest<{
    organisation: OrganisationApplication;
    evidenceFiles: EvidenceFileSummary[];
  }>(`/organisations/${encodeURIComponent(orgId)}`, {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken)
  });
  return res.data;
}

export async function fetchAdminOrganisations(
  accessToken: string,
  status?: OrganisationStatus,
  options: ApiRequestOptions = {}
): Promise<OrganisationApplication[]> {
  const query = status
    ? `?status=${encodeURIComponent(status)}&limit=50`
    : "?limit=50";
  const res = await apiRequest<{
    items: OrganisationApplication[];
    nextCursor: string | null;
  }>(`/admin/organisations${query}`, {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken)
  });
  return res.data.items;
}

export async function reviewOrganisationApplication(
  accessToken: string,
  orgId: string,
  input: { decision: OrganisationReviewDecision; reason?: string },
  options: ApiRequestOptions = {}
): Promise<{
  organisation: OrganisationApplication;
  membership?: MembershipSummary;
}> {
  const res = await apiRequest<{
    organisation: OrganisationApplication;
    membership?: MembershipSummary;
  }>(`/admin/organisations/${encodeURIComponent(orgId)}/review`, {
    ...options,
    method: "POST",
    headers: authHeaders(accessToken, {
      "Content-Type": "application/json",
      "Idempotency-Key": makeIdempotencyKey()
    }),
    body: JSON.stringify(input)
  });
  return res.data;
}

export async function fetchPublicCentres(
  options: ApiRequestOptions = {}
): Promise<PublicCentreItem[]> {
  const res = await apiRequest<{
    items: PublicCentreItem[];
    nextCursor: string | null;
  }>("/public/centres?limit=100", {
    ...options,
    method: "GET"
  });
  return res.data.items;
}

export async function createOrganisationCentre(
  accessToken: string,
  orgId: string,
  input: { name: string; address: string; city: string; location?:import("./api-client").GeoAddress; placeProofToken?:string; pin?:{latitude:number;longitude:number} },
  options: ApiRequestOptions = {}
): Promise<CentreSummary> {
  const res = await apiRequest<{ centre: CentreSummary }>(
    `/organisations/${encodeURIComponent(orgId)}/centres`,
    {
      ...options,
      method: "POST",
      headers: authHeaders(accessToken, {
        "Content-Type": "application/json",
        "X-Organisation-Id": orgId
      }),
      body: JSON.stringify(input)
    }
  );
  return res.data.centre;
}

export async function listOrganisationCentres(
  accessToken: string,
  orgId: string,
  options: ApiRequestOptions = {}
): Promise<CentreSummary[]> {
  const res = await apiRequest<{
    items: CentreSummary[];
    nextCursor: string | null;
  }>(`/organisations/${encodeURIComponent(orgId)}/centres?limit=100`, {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken, { "X-Organisation-Id": orgId })
  });
  return res.data.items;
}

export async function createOrganisationShelter(
  accessToken: string,
  orgId: string,
  input: { name: string; address: string; city: string; location?:import("./api-client").GeoAddress; placeProofToken?:string; pin?:{latitude:number;longitude:number} },
  options: ApiRequestOptions = {}
): Promise<ShelterSummary> {
  const res = await apiRequest<{ shelter: ShelterSummary }>(
    `/organisations/${encodeURIComponent(orgId)}/shelters`,
    {
      ...options,
      method: "POST",
      headers: authHeaders(accessToken, {
        "Content-Type": "application/json",
        "X-Organisation-Id": orgId
      }),
      body: JSON.stringify(input)
    }
  );
  return res.data.shelter;
}

export async function listOrganisationShelters(
  accessToken: string,
  orgId: string,
  options: ApiRequestOptions = {}
): Promise<ShelterSummary[]> {
  const res = await apiRequest<{
    items: ShelterSummary[];
    nextCursor: string | null;
  }>(`/organisations/${encodeURIComponent(orgId)}/shelters?limit=100`, {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken, { "X-Organisation-Id": orgId })
  });
  return res.data.items;
}

export async function issueInvitation(
  accessToken: string,
  orgId: string,
  input: { email: string; role: InvitableRole; scopeId: string },
  options: ApiRequestOptions = {}
): Promise<{ invitation: InvitationSummary; inviteToken: string }> {
  const res = await apiRequest<{
    invitation: InvitationSummary;
    inviteToken: string;
  }>("/memberships/invitations", {
    ...options,
    method: "POST",
    headers: authHeaders(accessToken, {
      "Content-Type": "application/json",
      "X-Organisation-Id": orgId,
      "Idempotency-Key": makeIdempotencyKey()
    }),
    body: JSON.stringify(input)
  });
  return res.data;
}

export async function listOrganisationInvitations(
  accessToken: string,
  orgId: string,
  options: ApiRequestOptions = {}
): Promise<InvitationSummary[]> {
  const res = await apiRequest<{
    items: InvitationSummary[];
    nextCursor: string | null;
  }>("/memberships/invitations?limit=100", {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken, { "X-Organisation-Id": orgId })
  });
  return res.data.items;
}

export async function acceptInvitation(
  accessToken: string,
  token: string,
  options: ApiRequestOptions = {}
): Promise<MembershipSummary> {
  const res = await apiRequest<{ membership: MembershipSummary }>(
    "/memberships/invitations/accept",
    {
      ...options,
      method: "POST",
      headers: authHeaders(accessToken, {
        "Content-Type": "application/json",
        "Idempotency-Key": makeIdempotencyKey()
      }),
      body: JSON.stringify({ token })
    }
  );
  return res.data.membership;
}

export async function listOrganisationMemberships(
  accessToken: string,
  orgId: string,
  options: ApiRequestOptions = {}
): Promise<MembershipSummary[]> {
  const res = await apiRequest<{
    items: MembershipSummary[];
    nextCursor: string | null;
  }>("/memberships?limit=100", {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken, { "X-Organisation-Id": orgId })
  });
  return res.data.items;
}

export async function updateOrganisationMembershipStatus(
  accessToken: string,
  orgId: string,
  membershipId: string,
  input: { status: "ACTIVE" | "SUSPENDED" | "REVOKED"; reason?: string },
  options: ApiRequestOptions = {}
): Promise<MembershipSummary> {
  const res = await apiRequest<{ membership: MembershipSummary }>(
    `/memberships/${encodeURIComponent(membershipId)}/status`,
    {
      ...options,
      method: "POST",
      headers: authHeaders(accessToken, {
        "Content-Type": "application/json",
        "X-Organisation-Id": orgId
      }),
      body: JSON.stringify(input)
    }
  );
  return res.data.membership;
}

export async function submitVolunteerApplication(
  accessToken: string,
  input: { organisationId: string; availability: string; transport?: string },
  options: ApiRequestOptions = {}
): Promise<VolunteerApplicationSummary> {
  const res = await apiRequest<{ application: VolunteerApplicationSummary }>(
    "/volunteer-applications",
    {
      ...options,
      method: "POST",
      headers: authHeaders(accessToken, {
        "Content-Type": "application/json",
        "Idempotency-Key": makeIdempotencyKey()
      }),
      body: JSON.stringify(input)
    }
  );
  return res.data.application;
}

export async function fetchMyVolunteerApplications(
  accessToken: string,
  options: ApiRequestOptions = {}
): Promise<VolunteerApplicationSummary[]> {
  const res = await apiRequest<{
    items: VolunteerApplicationSummary[];
    nextCursor: string | null;
  }>("/volunteer-applications?mine=true&limit=100", {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken)
  });
  return res.data.items;
}

export async function listOrgVolunteerApplications(
  accessToken: string,
  orgId: string,
  options: ApiRequestOptions = {}
): Promise<VolunteerApplicationSummary[]> {
  const res = await apiRequest<{
    items: VolunteerApplicationSummary[];
    nextCursor: string | null;
  }>("/volunteer-applications?limit=100", {
    ...options,
    method: "GET",
    headers: authHeaders(accessToken, { "X-Organisation-Id": orgId })
  });
  return res.data.items;
}

export async function reviewVolunteerApplication(
  accessToken: string,
  orgId: string,
  applicationId: string,
  input: { decision: "APPROVE" | "REJECT"; reason?: string },
  options: ApiRequestOptions = {}
): Promise<{
  application: VolunteerApplicationSummary;
  membership?: MembershipSummary;
}> {
  const res = await apiRequest<{
    application: VolunteerApplicationSummary;
    membership?: MembershipSummary;
  }>(`/volunteer-applications/${encodeURIComponent(applicationId)}/review`, {
    ...options,
    method: "POST",
    headers: authHeaders(accessToken, {
      "Content-Type": "application/json",
      "X-Organisation-Id": orgId
    }),
    body: JSON.stringify(input)
  });
  return res.data;
}
