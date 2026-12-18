import type {
  MembershipRecord,
  OrganisationRecord,
  Role,
  UserProfile
} from "../domain/types.js";
import type {
  ApiRepositories,
  MembershipRepository,
  OrganisationRepository,
  UpsertUserProfileInput,
  UserRepository
} from "./contracts.js";

/**
 * Deterministic in-memory test repositories matching the single-table
 * DynamoDB schema in docs/DATA_MODEL.md.
 * Intended strictly for automated unit and integration tests.
 */
export class InMemoryUserRepository implements UserRepository {
  private readonly usersByKey = new Map<string, UserProfile>();

  seed(user: UserProfile): void {
    this.usersByKey.set(`USER#${user.userId}#PROFILE`, { ...user });
  }

  async getById(userId: string): Promise<UserProfile | null> {
    const existing = this.usersByKey.get(`USER#${userId}#PROFILE`);
    return existing ? { ...existing } : null;
  }

  async upsertFromCognito(
    input: UpsertUserProfileInput
  ): Promise<UserProfile> {
    const key = `USER#${input.userId}#PROFILE`;
    const existing = this.usersByKey.get(key);

    const record: UserProfile = {
      userId: input.userId,
      email: input.email,
      emailVerified: input.emailVerified,
      name: input.name,
      phone: input.phone,
      createdAt: existing ? existing.createdAt : input.nowIso,
      updatedAt: input.nowIso
    };

    this.usersByKey.set(key, { ...record });
    return { ...record };
  }
}

export class InMemoryMembershipRepository implements MembershipRepository {
  private readonly itemsByKey = new Map<string, MembershipRecord>();

  seed(record: MembershipRecord): void {
    const key = `ORG#${record.organisationId}#MEMBER#${record.userId}#${record.role}#${record.scopeId}`;
    this.itemsByKey.set(key, { ...record });
  }

  async listByUserId(userId: string): Promise<MembershipRecord[]> {
    const result: MembershipRecord[] = [];
    for (const item of this.itemsByKey.values()) {
      if (item.userId === userId) {
        result.push({ ...item });
      }
    }
    return result;
  }

  async getAuthoritativeMembership(params: {
    organisationId: string;
    userId: string;
    role: Role;
    scopeId: string;
  }): Promise<MembershipRecord | null> {
    const key = `ORG#${params.organisationId}#MEMBER#${params.userId}#${params.role}#${params.scopeId}`;
    const item = this.itemsByKey.get(key);
    return item ? { ...item } : null;
  }
}

export class InMemoryOrganisationRepository implements OrganisationRepository {
  private readonly orgsByKey = new Map<string, OrganisationRecord>();

  seed(org: OrganisationRecord): void {
    this.orgsByKey.set(`ORG#${org.organisationId}#META`, { ...org });
  }

  async getById(organisationId: string): Promise<OrganisationRecord | null> {
    const item = this.orgsByKey.get(`ORG#${organisationId}#META`);
    return item ? { ...item } : null;
  }
}

export interface InMemoryTestStore extends ApiRepositories {
  users: InMemoryUserRepository;
  memberships: InMemoryMembershipRepository;
  organisations: InMemoryOrganisationRepository;
}

export function createInMemoryTestRepositories(): InMemoryTestStore {
  return {
    users: new InMemoryUserRepository(),
    memberships: new InMemoryMembershipRepository(),
    organisations: new InMemoryOrganisationRepository()
  };
}
