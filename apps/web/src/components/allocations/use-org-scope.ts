"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import type { AuthenticatedContextState } from "@/components/auth/session-header";

export function useShelterMembershipScope(
  session: AuthenticatedContextState
): {
  orgId: string;
  shelterId: string;
  isShelterManager: boolean;
  isNgoAdmin: boolean;
  authorized: boolean;
} {
  const searchParams = useSearchParams();
  const queryOrgId = searchParams.get("orgId")?.trim() || undefined;
  const queryShelterId = searchParams.get("shelterId")?.trim() || undefined;

  return React.useMemo(() => {
    const memberships = (session.memberships ?? []).filter(
      (m) =>
        !m.organisationSuspended && m.status === "ACTIVE" &&
        (m.role === "SHELTER_MANAGER" || m.role === "NGO_ADMIN")
    );
    const exact = memberships.find(
      (m) =>
        (!queryOrgId || m.organisationId === queryOrgId) &&
        (!queryShelterId ||
          m.role === "NGO_ADMIN" ||
          m.scopeId === queryShelterId)
    );
    const chosen =
      exact ??
      memberships.find((m) => m.role === "SHELTER_MANAGER") ??
      memberships[0];

    if (!chosen) {
      return {
        orgId: "",
        shelterId: "",
        isShelterManager: false,
        isNgoAdmin: false,
        authorized: false
      };
    }

    const isShelterManager = chosen.role === "SHELTER_MANAGER";
    return {
      orgId: chosen.organisationId,
      shelterId: isShelterManager ? chosen.scopeId : (queryShelterId ?? ""),
      isShelterManager,
      isNgoAdmin: chosen.role === "NGO_ADMIN",
      authorized: true
    };
  }, [session.memberships, queryOrgId, queryShelterId]);
}

export function useNgoAdminScope(session: AuthenticatedContextState): {
  orgId: string;
  authorized: boolean;
  organisations: string[];
} {
  const searchParams = useSearchParams();
  const queryOrgId = searchParams.get("orgId")?.trim() || undefined;

  return React.useMemo(() => {
    const adminMemberships = (session.memberships ?? []).filter(
      (m) => !m.organisationSuspended && m.status === "ACTIVE" && m.role === "NGO_ADMIN"
    );
    const chosen =
      (queryOrgId
        ? adminMemberships.find((m) => m.organisationId === queryOrgId)
        : undefined) ?? adminMemberships[0];

    return {
      orgId: chosen?.organisationId ?? "",
      authorized: Boolean(chosen),
      organisations: adminMemberships.map((m) => m.organisationId)
    };
  }, [session.memberships, queryOrgId]);
}

export function useVolunteerScope(session: AuthenticatedContextState): {
  orgId: string;
  authorized: boolean;
  organisations: string[];
} {
  const searchParams = useSearchParams();
  const queryOrgId = searchParams.get("orgId")?.trim() || undefined;

  return React.useMemo(() => {
    const volMemberships = (session.memberships ?? []).filter(
      (m) => !m.organisationSuspended && m.status === "ACTIVE" && m.role === "VOLUNTEER"
    );
    const chosen =
      (queryOrgId
        ? volMemberships.find((m) => m.organisationId === queryOrgId)
        : undefined) ?? volMemberships[0];

    return {
      orgId: chosen?.organisationId ?? "",
      authorized: Boolean(chosen),
      organisations: volMemberships.map((m) => m.organisationId)
    };
  }, [session.memberships, queryOrgId]);
}
