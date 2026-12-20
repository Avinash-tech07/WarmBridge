"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  BadgeCheck,
  Camera,
  CheckCircle2,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  Trash2
} from "lucide-react";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  NgoAdminSidebar,
  ShelterSidebar,
  VolunteerSidebar
} from "@/components/allocations/role-sidebars";
import { CentreSidebar, DonorSidebar } from "@/components/donations/role-sidebars";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent, DashboardPanelGrid } from "@/components/layout/containers";
import {
  addressDraftFromGeo,
  toGeoAddressSubmission,
  VerifiedAddressSelector,
  type AddressDraftState
} from "@/components/location/verified-address-selector";
import { SuperAdminSidebar } from "@/components/platform/super-admin-sidebar";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormField, FormLabel, Input } from "@/components/ui/input";
import type { UserProfile } from "@/lib/api-client";
import {
  formatRoleDisplayName,
  resolveEffectiveAccountCapabilities
} from "@/lib/effective-role";
import {
  confirmMyAvatar,
  deleteMyAvatar,
  fetchMyProfile,
  presignMyAvatar,
  updateMyProfile,
  uploadAvatarToPresignedUrl,
  validateAvatarFile,
  validateProfileFormInput,
  type AllowedAvatarMimeType
} from "@/lib/profile-api";
import { clearSession, updateCachedSessionProfile } from "@/lib/session";

function formatJoinedDate(iso?: string): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function resolveRoleSidebar(memberships: ReturnType<typeof useAuthenticatedSession>["memberships"]) {
  const caps = resolveEffectiveAccountCapabilities(memberships ?? []);
  const primary = caps.activeSpecializedMemberships[0];

  switch (caps.effectiveAccountRole) {
    case "SUPER_ADMIN":
      return SuperAdminSidebar({ activeRoute: "profile" });
    case "NGO_ADMIN":
      return NgoAdminSidebar({
        activeRoute: "profile",
        orgId: primary?.organisationId
      });
    case "CENTRE_MANAGER":
      return CentreSidebar({
        activeRoute: "profile",
        orgId: primary?.organisationId,
        centreId: primary?.scopeId
      });
    case "SHELTER_MANAGER":
      return ShelterSidebar({
        activeRoute: "profile",
        orgId: primary?.organisationId,
        shelterId: primary?.scopeId
      });
    case "VOLUNTEER":
      return VolunteerSidebar({
        activeRoute: "profile",
        orgId: primary?.organisationId
      });
    case "DONOR":
    default:
      return DonorSidebar({ activeRoute: "profile" });
  }
}

export function ProfileWorkspace() {
  const router = useRouter();
  const session = useAuthenticatedSession();
  const sharedAuth = useOptionalAuthSession();
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const memberships = session.memberships ?? [];
  const caps = resolveEffectiveAccountCapabilities(memberships);
  const nav = resolveRoleSidebar(memberships);

  const [profile, setProfile] = React.useState<UserProfile | null>(
    session.user ?? null
  );
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(
    session.avatarUrl ?? null
  );
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [loadingProfile, setLoadingProfile] = React.useState(true);
  const [editing, setEditing] = React.useState(false);

  const [nameInput, setNameInput] = React.useState(session.user?.name ?? "");
  const [phoneInput, setPhoneInput] = React.useState(session.user?.phone ?? "");
  const [addressDraft, setAddressDraft] = React.useState<AddressDraftState>(() =>
    addressDraftFromGeo(session.user?.address)
  );
  const [dirty, setDirty] = React.useState(false);
  const [selectorVersion, setSelectorVersion] = React.useState(0);

  const [saving, setSaving] = React.useState(false);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const [removingAvatar, setRemovingAvatar] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const syncFormFromUser = React.useCallback((user: UserProfile) => {
    setProfile(user);
    setNameInput(user.name);
    setPhoneInput(user.phone ?? "");
    setAddressDraft(addressDraftFromGeo(user.address));
    setDirty(false);
    setSelectorVersion((v) => v + 1);
  }, []);

  React.useEffect(() => {
    if (session.status !== "authenticated" || !session.accessToken) return;
    let active = true;
    void fetchMyProfile(session.accessToken)
      .then((res) => {
        if (!active) return;
        syncFormFromUser(res.user);
        setAvatarUrl(res.avatarUrl);
        updateCachedSessionProfile({
          accessToken: session.accessToken!,
          expiresAtMs: session.expiresAtMs ?? Date.now() + 300_000,
          user: res.user,
          memberships,
          avatarUrl: res.avatarUrl,
          avatarExpiresAt: res.avatarExpiresAt
        });
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (session.user) {
          syncFormFromUser(session.user);
        }
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Unable to load profile details right now."
        );
      })
      .finally(() => {
        if (active) setLoadingProfile(false);
      });
    return () => {
      active = false;
    };
    // Run on authenticated user/token transitions only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.status, session.accessToken]);

  React.useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty]);

  React.useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function pushSessionUpdate(next: {
    user: UserProfile;
    avatarUrl: string | null;
    avatarExpiresAt: string | null;
  }) {
    if (!session.accessToken) return;
    updateCachedSessionProfile({
      accessToken: session.accessToken,
      expiresAtMs: session.expiresAtMs ?? Date.now() + 300_000,
      user: next.user,
      memberships,
      avatarUrl: next.avatarUrl,
      avatarExpiresAt: next.avatarExpiresAt
    });
  }

  async function handleAvatarSelected(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !session.accessToken) return;

    const clientErr = validateAvatarFile(file);
    if (clientErr) {
      setErrorMsg(clientErr);
      setSuccessMsg(null);
      return;
    }

    const objectPreview = URL.createObjectURL(file);
    setPreviewUrl(objectPreview);
    setUploadingAvatar(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const mime = file.type.split(";")[0]!.trim().toLowerCase() as AllowedAvatarMimeType;
      const presigned = await presignMyAvatar(session.accessToken, {
        contentType: mime,
        sizeBytes: file.size
      });
      await uploadAvatarToPresignedUrl(presigned.uploadUrl, file, mime);
      const confirmed = await confirmMyAvatar(
        session.accessToken,
        presigned.uploadId
      );
      setProfile(confirmed.user);
      setAvatarUrl(confirmed.avatarUrl);
      setPreviewUrl(null);
      pushSessionUpdate(confirmed);
      setSuccessMsg("Profile photo updated securely.");
    } catch (err) {
      setPreviewUrl(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to upload profile photo right now."
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleRemoveAvatar() {
    if (!session.accessToken || removingAvatar) return;
    setRemovingAvatar(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await deleteMyAvatar(session.accessToken);
      setProfile(res.user);
      setAvatarUrl(null);
      setPreviewUrl(null);
      pushSessionUpdate(res);
      setSuccessMsg("Profile photo removed.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to remove profile photo right now."
      );
    } finally {
      setRemovingAvatar(false);
    }
  }

  async function handleSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session.accessToken || saving) return;

    const { address, placeProofToken } = toGeoAddressSubmission(addressDraft);
    const clientErr = validateProfileFormInput({
      name: nameInput,
      phone: phoneInput,
      includeAddress: address !== null,
      address: address
        ? {
            formattedAddress: address.formattedAddress,
            city: address.city ?? "",
            state: address.state ?? "",
            postalCode: address.postalCode ?? "",
            countryCode: address.countryCode,
            validationStatus: address.validationStatus
          }
        : undefined
    });
    if (clientErr) {
      setErrorMsg(clientErr);
      setSuccessMsg(null);
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await updateMyProfile(session.accessToken, {
        name: nameInput.replace(/\s+/g, " ").trim(),
        phone: phoneInput.trim() ? phoneInput.trim() : null,
        address,
        ...(placeProofToken ? { placeProofToken } : {}),
        ...(profile?.version ? { expectedVersion: profile.version } : {})
      });
      syncFormFromUser(res.user);
      setAvatarUrl(res.avatarUrl);
      setEditing(false);
      pushSessionUpdate(res);
      setSuccessMsg("Profile and address saved.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to save profile updates right now."
      );
    } finally {
      setSaving(false);
    }
  }

  function handleCancelEdit() {
    if (profile) {
      syncFormFromUser(profile);
    }
    setEditing(false);
    setErrorMsg(null);
  }

  const effectiveRoleLabel = formatRoleDisplayName(caps.effectiveAccountRole);
  const contextMembership = caps.activeSpecializedMemberships[0];
  const displayAvatarSrc = previewUrl || avatarUrl;

  if (
    (session.status === "loading" ||
      (session.status === "authenticated" && loadingProfile)) &&
    !profile
  ) {
    return (
      <DashboardShell
        sidebar={nav.sidebar}
        sidebarFooter={nav.footer}
        headerRight={<StatusPill tone="primary" label={effectiveRoleLabel} />}
      >
        <DashboardContent>
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading your WarmBridge profile...
            </span>
          </Card>
        </DashboardContent>
      </DashboardShell>
    );
  }

  if (session.status === "error" && !profile) {
    return (
      <DashboardShell sidebar={nav.sidebar} sidebarFooter={nav.footer}>
        <DashboardContent>
          <AlertBanner tone="error" icon={AlertCircle} title="Session Sync Error">
            <p>{session.errorMessage}</p>
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => void session.reload()}
              className="mt-wb-sm"
            >
              Retry
            </Button>
          </AlertBanner>
        </DashboardContent>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill
          tone={caps.effectiveAccountRole === "SUPER_ADMIN" ? "berry" : "primary"}
          icon={ShieldCheck}
          label={effectiveRoleLabel}
        />
      }
    >
      <DashboardContent>
        {loadingProfile ? (
          <AlertBanner tone="info" icon={Loader2} title="Synchronizing Profile">
            Loading your saved profile and address details...
          </AlertBanner>
        ) : null}

        {saving ? (
          <AlertBanner tone="info" icon={Loader2} title="Saving Changes">
            Saving your profile and standardized address to WarmBridge...
          </AlertBanner>
        ) : null}

        {successMsg ? (
          <AlertBanner tone="success" icon={CheckCircle2} title="Saved">
            {successMsg}
          </AlertBanner>
        ) : null}

        {errorMsg ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Profile Error">
            {errorMsg}
          </AlertBanner>
        ) : null}

        {/* 1. Profile Header Card */}
        <Card padding="feature" className="flex flex-col gap-wb-md">
          <div className="flex flex-col justify-between gap-wb-lg lg:flex-row lg:items-center">
            <div className="flex flex-col gap-wb-md sm:flex-row sm:items-center">
              <UserAvatar
                name={profile?.name}
                email={profile?.email}
                avatarUrl={displayAvatarSrc}
                size="xl"
              />
              <div className="flex flex-col gap-wb-xs">
                <div className="flex flex-wrap items-center gap-wb-sm">
                  <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                    {profile?.name || "WarmBridge Member"}
                  </h1>
                  <StatusPill
                    tone={
                      caps.effectiveAccountRole === "SUPER_ADMIN"
                        ? "berry"
                        : "primary"
                    }
                    label={effectiveRoleLabel}
                  />
                  {profile?.emailVerified ? (
                    <StatusPill
                      tone="success"
                      icon={BadgeCheck}
                      label="Verified Email"
                    />
                  ) : null}
                </div>

                {contextMembership ? (
                  <p className="text-body-sm text-light-on-surface-muted">
                    Assigned Context:{" "}
                    <span className="inline-flex rounded-full bg-amber-tint px-wb-sm py-wb-xs text-label-sm text-on-amber-tint">
                      {contextMembership.organisationId} ({contextMembership.scopeType}
                      {contextMembership.scopeId &&
                      contextMembership.scopeId !== contextMembership.scopeType
                        ? `: ${contextMembership.scopeId}`
                        : ""}
                      )
                    </span>
                  </p>
                ) : (
                  <p className="text-body-sm text-light-on-surface-muted">
                    Personal WarmBridge Account ({profile?.email})
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-wb-sm pt-wb-xs">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleAvatarSelected(e)}
                    className="sr-only"
                    aria-label="Upload profile photo"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="compact"
                    disabled={uploadingAvatar || removingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                    className="gap-wb-xs"
                  >
                    {uploadingAvatar ? (
                      <Loader2
                        size={ICON_SIZES.badge}
                        className="animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Camera size={ICON_SIZES.badge} aria-hidden="true" />
                    )}
                    <span>
                      {uploadingAvatar
                        ? "Uploading..."
                        : avatarUrl
                          ? "Change Photo"
                          : "Upload Photo"}
                    </span>
                  </Button>
                  {avatarUrl ? (
                    <Button
                      type="button"
                      variant="destructive-outline"
                      size="compact"
                      disabled={uploadingAvatar || removingAvatar}
                      onClick={() => void handleRemoveAvatar()}
                      className="gap-wb-xs"
                    >
                      <Trash2 size={ICON_SIZES.badge} aria-hidden="true" />
                      <span>
                        {removingAvatar ? "Removing..." : "Remove Photo"}
                      </span>
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-wb-sm shrink-0">
              {!editing ? (
                <Button
                  type="button"
                  variant="default"
                  size="action"
                  onClick={() => {
                    setEditing(true);
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                >
                  Edit Profile
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-wb-sm">
                  <Button
                    type="button"
                    variant="outline"
                    size="action"
                    disabled={saving}
                    onClick={handleCancelEdit}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    form="wb-profile-form"
                    variant="default"
                    size="action"
                    disabled={saving}
                  >
                    {saving ? "Saving..." : "Save Changes"}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {editing && dirty ? (
            <AlertBanner
              tone="warning"
              icon={AlertTriangle}
              title="Unsaved Changes"
            >
              You have edited your profile or address. Select Save Changes before
              leaving this page.
            </AlertBanner>
          ) : null}
        </Card>

        {/* Main 2-Column Content Grid */}
        <DashboardPanelGrid className="items-start xl:grid-cols-12">
          <form
            id="wb-profile-form"
            onSubmit={(e) => void handleSaveProfile(e)}
            className="flex flex-col gap-wb-lg xl:col-span-7"
          >
            {/* 2. Personal Information Card */}
            <Card padding="standard" className="flex flex-col gap-wb-md">
              <div className="flex items-center justify-between border-b border-light-border pb-wb-sm">
                <h2 className="text-title-md text-light-on-surface">
                  Personal Information
                </h2>
                <Link
                  href="/forgot-password"
                  className="text-label-sm text-primary-blue hover:underline"
                >
                  Reset Password
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-wb-md md:grid-cols-2">
                <FormField>
                  <FormLabel htmlFor="profile-fullname">Full Name *</FormLabel>
                  <Input
                    id="profile-fullname"
                    disabled={!editing || saving}
                    value={nameInput}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="Enter your full name"
                  />
                </FormField>

                <FormField>
                  <FormLabel htmlFor="profile-phone">
                    Phone Number (+91 E.164)
                  </FormLabel>
                  <Input
                    id="profile-phone"
                    type="tel"
                    disabled={!editing || saving}
                    value={phoneInput}
                    onChange={(e) => {
                      setPhoneInput(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="+919820455190"
                    className="text-numeric"
                  />
                  <p className="text-body-sm text-light-on-surface-muted">
                    Stored in E.164 format.{" "}
                    {profile?.phoneVerified
                      ? "Phone verified."
                      : "New or updated numbers are stored unverified."}
                  </p>
                </FormField>

                <FormField className="md:col-span-2">
                  <FormLabel
                    htmlFor="profile-email"
                    className="flex items-center gap-wb-xs"
                  >
                    <span>Email Address (Read-only)</span>
                    <Lock
                      size={ICON_SIZES.badge}
                      className="text-success"
                      aria-hidden="true"
                    />
                  </FormLabel>
                  <Input
                    id="profile-email"
                    type="email"
                    readOnly
                    value={profile?.email ?? session.user?.email ?? ""}
                    className="cursor-not-allowed bg-light-surface-subtle text-light-on-surface-muted"
                  />
                  <p className="text-body-sm text-light-on-surface-muted">
                    Verified Email Lock: Your sign-in email cannot be modified
                    without re-verification.
                  </p>
                </FormField>

                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Account Role
                  </p>
                  <p className="mt-wb-xs text-label-md text-light-on-surface">
                    {effectiveRoleLabel}
                  </p>
                </div>

                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Joined Date
                  </p>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface text-numeric">
                    {formatJoinedDate(profile?.createdAt)}
                  </p>
                </div>
              </div>
            </Card>

            {/* 3. Map-Ready Private Address Card */}
            <Card padding="standard" className="flex flex-col gap-wb-md">
              <div className="border-b border-light-border pb-wb-sm">
                <h2 className="text-title-md text-light-on-surface">
                  Map-Ready Private Address
                </h2>
                <p className="text-body-sm text-light-on-surface-muted">
                  Standardized address coordinates prepared for WarmBridge mapping
                  (private to your account).
                </p>
              </div>

              <VerifiedAddressSelector
                key={selectorVersion}
                accessToken={session.accessToken}
                value={addressDraft}
                disabled={!editing || saving}
                onChange={(next) => {
                  setAddressDraft(next);
                  setDirty(true);
                }}
              />
            </Card>
          </form>

          {/* 4. Right Column: Account & Governance Card */}
          <aside className="flex flex-col gap-wb-lg xl:col-span-5">
            <Card padding="standard" className="flex flex-col gap-wb-md">
              <div className="border-b border-light-border pb-wb-sm">
                <h2 className="text-title-md text-light-on-surface">
                  Account &amp; Governance
                </h2>
                <p className="text-body-sm text-light-on-surface-muted">
                  Single-identity membership summary across WarmBridge.
                </p>
              </div>

              <AlertBanner
                tone="success"
                icon={ShieldCheck}
                title="Verified Email Lock Active"
              >
                Identity and role memberships are enforced server-side via Amazon
                Cognito and DynamoDB.
              </AlertBanner>

              <div className="flex flex-col gap-wb-sm">
                <p className="text-label-sm text-light-on-surface-muted">
                  Assigned Workspaces &amp; Memberships (Read-only)
                </p>
                <div className="overflow-x-auto rounded-md border border-light-border">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-light-border bg-light-surface-subtle">
                        <th className="px-wb-md py-wb-sm text-label-sm text-light-on-surface-muted">
                          Scope
                        </th>
                        <th className="px-wb-md py-wb-sm text-label-sm text-light-on-surface-muted">
                          Role
                        </th>
                        <th className="px-wb-md py-wb-sm text-right text-label-sm text-light-on-surface-muted">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border text-body-sm">
                      {caps.activeSpecializedMemberships.length === 0 ? (
                        <tr>
                          <td className="px-wb-md py-wb-sm font-medium">
                            Personal Account
                          </td>
                          <td className="px-wb-md py-wb-sm">Donor</td>
                          <td className="px-wb-md py-wb-sm text-right">
                            <StatusPill tone="primary" label="ACTIVE" />
                          </td>
                        </tr>
                      ) : (
                        caps.activeSpecializedMemberships.map((m) => (
                          <tr key={m.membershipId}>
                            <td className="px-wb-md py-wb-sm font-medium">
                              {m.organisationId}
                            </td>
                            <td className="px-wb-md py-wb-sm">
                              {formatRoleDisplayName(m.role)}
                            </td>
                            <td className="px-wb-md py-wb-sm text-right">
                              <StatusPill tone="success" label={m.status} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-col gap-wb-sm border-t border-light-border pt-wb-sm">
                <Link
                  href="/workspaces"
                  className={buttonVariants({
                    variant: "secondary",
                    size: "action"
                  })}
                >
                  <ArrowLeftRight size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Switch Workspace</span>
                </Link>
                <Button
                  type="button"
                  variant="destructive-outline"
                  size="action"
                  onClick={() => {
                    void (sharedAuth
                      ? sharedAuth.signOut()
                      : clearSession()
                    ).then(() => {
                      router.push("/login?signedOut=1");
                    });
                  }}
                >
                  <LogOut size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Sign Out</span>
                </Button>
              </div>
            </Card>
          </aside>
        </DashboardPanelGrid>
      </DashboardContent>
    </DashboardShell>
  );
}
