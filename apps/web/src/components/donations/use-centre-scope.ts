"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import type { AuthenticatedContextState } from "@/components/auth/session-header";

export function useCentreMembershipScope(
  session: AuthenticatedContextState
): {
  orgId: string;
  centreId: string;
  isCentreManager: boolean;
  isNgoAdmin: boolean;
  authorized: boolean;
  roleLabel: string;
} {
  const searchParams = useSearchParams();
  const queryOrgId = searchParams.get("orgId")?.trim() || undefined;
  const queryCentreId = searchParams.get("centreId")?.trim() || undefined;

  return React.useMemo(() => {
    const memberships = (session.memberships ?? []).filter(
      (m) =>
        !m.organisationSuspended && m.status === "ACTIVE" &&
        (m.role === "CENTRE_MANAGER" || m.role === "NGO_ADMIN")
    );

    const exact = memberships.find(
      (m) =>
        (!queryOrgId || m.organisationId === queryOrgId) &&
        (!queryCentreId ||
          m.role === "NGO_ADMIN" ||
          m.scopeId === queryCentreId)
    );
    const chosen =
      exact ??
      memberships.find((m) => m.role === "CENTRE_MANAGER") ??
      memberships[0];

    if (!chosen) {
      return {
        orgId: "",
        centreId: "",
        isCentreManager: false,
        isNgoAdmin: false,
        authorized: false,
        roleLabel: "Unauthorized"
      };
    }

    const isCentreManager = chosen.role === "CENTRE_MANAGER";
    const isNgoAdmin = chosen.role === "NGO_ADMIN";
    return {
      orgId: chosen.organisationId,
      centreId: isCentreManager ? chosen.scopeId : (queryCentreId ?? ""),
      isCentreManager,
      isNgoAdmin,
      authorized: true,
      roleLabel: isCentreManager ? "Centre Manager" : "NGO Admin (Oversight)"
    };
  }, [session.memberships, queryOrgId, queryCentreId]);
}
