import type {
  MembershipRecord,
  OrganisationRecord,
  Role,
  UserProfile
} from "../domain/types.js";

export interface UpsertUserProfileInput {
  userId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  phone: string | null;
  nowIso: string;
}

export interface UserRepository {
  getById(userId: string): Promise<UserProfile | null>;
  upsertFromCognito(input: UpsertUserProfileInput): Promise<UserProfile>;
}

export interface MembershipRepository {
  listByUserId(userId: string): Promise<MembershipRecord[]>;
  getAuthoritativeMembership(params: {
    organisationId: string;
    userId: string;
    role: Role;
    scopeId: string;
  }): Promise<MembershipRecord | null>;
}

export interface OrganisationRepository {
  getById(organisationId: string): Promise<OrganisationRecord | null>;
}

export interface ApiRepositories {
  users: UserRepository;
  memberships: MembershipRepository;
  organisations: OrganisationRepository;
}
