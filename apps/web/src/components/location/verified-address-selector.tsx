"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Info, Loader2, MapPin } from "lucide-react";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { FormField, FormLabel, Input } from "@/components/ui/input";
import {
  addressDraftFromGeo,
  applyStandardizedAddressFieldEdit,
  fetchAddressSuggestions,
  formatCoordinatesSummary,
  hasNonEmptyAddressDraft,
  resolveAddressPlace,
  toGeoAddressSubmission,
  type AddressDraftState,
  type AddressSuggestionItem,
  type AddressValidationStatus
} from "@/lib/profile-api";
import { cn } from "@/lib/utils";

export {
  addressDraftFromGeo,
  hasNonEmptyAddressDraft,
  toGeoAddressSubmission,
  type AddressDraftState,
  type AddressValidationStatus
};

/**
 * Reusable map-ready India-focused address autocomplete and geocoded confirmation
 * selector backed by /locations/suggestions and /locations/resolve.
 * Designed for shared reuse in Profile (Improvement #2) and upcoming Maps (Improvement #3).
 */
export function VerifiedAddressSelector({
  accessToken,
  value,
  onChange,
  disabled = false
}: {
  accessToken?: string;
  value: AddressDraftState;
  onChange: (next: AddressDraftState) => void;
  disabled?: boolean;
}) {
  const listboxId = React.useId();
  const [searchText, setSearchText] = React.useState(value.formattedAddress);
  const [suggestions, setSuggestions] = React.useState<AddressSuggestionItem[]>(
    []
  );
  const [open, setOpen] = React.useState(false);
  const [searching, setSearching] = React.useState(false);
  const [resolving, setResolving] = React.useState(false);
  const [providerError, setProviderError] = React.useState<string | null>(null);
  const [noMatches, setNoMatches] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);

  const lastQueryRef = React.useRef<string>("");
  const skipNextSearchRef = React.useRef(false);

  const [manualEntryOpen, setManualEntryOpen] = React.useState(false);

  React.useEffect(() => {
    if (disabled || !accessToken || manualEntryOpen) {
      return;
    }

    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }

    const trimmed = searchText.replace(/\s+/g, " ").trim();
    if (trimmed.length < 3) {
      return;
    }

    if (trimmed === lastQueryRef.current) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      lastQueryRef.current = trimmed;
      setSearching(true);
      setProviderError(null);
      setNoMatches(false);

      void fetchAddressSuggestions(accessToken, trimmed, {
        signal: controller.signal
      })
        .then((items) => {
          if (controller.signal.aborted) return;
          setSuggestions(items);
          setActiveIndex(items.length > 0 ? 0 : -1);
          setOpen(true);
          setNoMatches(items.length === 0);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setSuggestions([]);
          setOpen(false);
          setNoMatches(false);
          setProviderError(
            err instanceof Error
              ? err.message
              : "Unable to reach location lookup service. You can switch to Manual / Unverified Address."
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearching(false);
          }
        });
    }, 380);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [accessToken, disabled, manualEntryOpen, searchText]);

  async function handleSelectSuggestion(item: AddressSuggestionItem) {
    if (!accessToken || disabled) return;
    setResolving(true);
    setProviderError(null);
    setOpen(false);
    setManualEntryOpen(false);

    try {
      const resolved = await resolveAddressPlace(accessToken, item.placeId);
      const next = addressDraftFromGeo(resolved.address);
      skipNextSearchRef.current = true;
      lastQueryRef.current = resolved.address.formattedAddress;
      setSearchText(resolved.address.formattedAddress);
      onChange({
        ...next,
        // Retain supplemental house/flat and landmark the user already typed.
        addressLine2: value.addressLine2,
        landmark: value.landmark,
        placeProofToken: resolved.placeProofToken,
        approximateReason: resolved.approximateReason
      });
    } catch (err) {
      setProviderError(
        err instanceof Error
          ? err.message
          : "Unable to resolve selected place. Try another suggestion or switch to Manual / Unverified."
      );
    } finally {
      setResolving(false);
    }
  }

  function handleSwitchManual(enabled: boolean) {
    setOpen(false);
    setSuggestions([]);
    setNoMatches(false);
    setProviderError(null);
    setManualEntryOpen(enabled);
    if (enabled) {
      onChange({
        ...value,
        validationStatus: "MANUAL_UNVERIFIED",
        latitude: undefined,
        longitude: undefined,
        provider: undefined,
        providerPlaceId: undefined,
        accuracy: undefined,
        geocodedAt: undefined,
        placeProofToken: undefined,
        approximateReason: undefined
      });
    } else {
      lastQueryRef.current = "";
    }
  }

  function updateStandardizedField(
    field:
      | "formattedAddress"
      | "addressLine1"
      | "city"
      | "district"
      | "state"
      | "postalCode",
    nextVal: string
  ) {
    // Material edits to standardized/geocoded location fields invalidate stale provider metadata.
    onChange(applyStandardizedAddressFieldEdit(value, field, nextVal));
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || suggestions.length === 0) {
      if (event.key === "Escape") {
        setOpen(false);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) =>
        prev <= 0 ? suggestions.length - 1 : prev - 1
      );
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      const target = suggestions[activeIndex];
      if (target) {
        void handleSelectSuggestion(target);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  const coordsSummary = formatCoordinatesSummary(value);
  const statusTone =
    value.validationStatus === "PROVIDER_MATCHED"
      ? "success"
      : value.validationStatus === "APPROXIMATE"
        ? "amber"
        : "neutral";
  const statusLabel =
    value.validationStatus === "PROVIDER_MATCHED"
      ? "Provider Matched"
      : value.validationStatus === "APPROXIMATE"
        ? "Approximate"
        : "Manual / Unverified";

  return (
    <div className="flex flex-col gap-wb-md">
      <div className="flex flex-wrap items-center justify-between gap-wb-sm">
        <span className="text-body-sm text-light-on-surface-muted">
          Private address used only for your profile and authorized map coordination.
        </span>
        <label className="inline-flex cursor-pointer items-center gap-wb-sm">
          <input
            type="checkbox"
            checked={manualEntryOpen}
            disabled={disabled}
            onChange={(e) => handleSwitchManual(e.target.checked)}
            className="h-4 w-4 rounded border-light-border text-primary-blue focus:ring-bright-blue"
          />
          <span className="text-label-sm text-light-on-surface">
            Use Manual / Unverified Address
          </span>
        </label>
      </div>

      {!manualEntryOpen ? (
        <div className="relative flex flex-col gap-wb-xs">
          <FormLabel htmlFor="wb-address-autocomplete">
            Smart Address Search (type 3+ characters)
          </FormLabel>
          <div className="relative">
            <MapPin
              size={ICON_SIZES.ui}
              className="pointer-events-none absolute left-3 top-3 text-primary-blue"
              aria-hidden="true"
            />
            <Input
              id="wb-address-autocomplete"
              role="combobox"
              aria-autocomplete="list"
              aria-controls={listboxId}
              aria-expanded={open}
              aria-activedescendant={
                open && activeIndex >= 0
                  ? `${listboxId}-opt-${activeIndex}`
                  : undefined
              }
              disabled={disabled || resolving}
              value={searchText}
              onChange={(e) => {
                const nextText = e.target.value;
                setSearchText(nextText);
                setNoMatches(false);
                if (nextText.replace(/\s+/g, " ").trim().length < 3) {
                  setSuggestions([]);
                  setOpen(false);
                  setProviderError(null);
                  lastQueryRef.current = "";
                }
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search Indian village, locality, street, landmark, or PIN code..."
              className="pl-10 pr-10"
            />
            {searching || resolving ? (
              <Loader2
                size={ICON_SIZES.ui}
                className="absolute right-3 top-3 animate-spin text-primary-blue"
                aria-hidden="true"
              />
            ) : null}
          </div>

          {open && suggestions.length > 0 ? (
            <ul
              id={listboxId}
              role="listbox"
              aria-label="Address suggestions"
              className="z-20 divide-y divide-light-border overflow-hidden rounded-md border border-light-border bg-light-surface shadow-card"
            >
              {suggestions.map((item, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <li
                    key={item.placeId || `${item.label}-${idx}`}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void handleSelectSuggestion(item);
                    }}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-wb-sm px-wb-md py-wb-sm transition-colors",
                      isSelected
                        ? "bg-primary-tint text-on-primary-tint"
                        : "hover:bg-light-surface-subtle"
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-label-md">{item.label}</p>
                      {item.secondaryText ? (
                        <p className="truncate text-body-sm text-light-on-surface-muted">
                          {item.secondaryText}
                        </p>
                      ) : null}
                    </div>
                    <StatusPill
                      tone={
                        item.validationPreview === "PROVIDER_MATCHED"
                          ? "success"
                          : "amber"
                      }
                      label={
                        item.validationPreview === "PROVIDER_MATCHED"
                          ? "Exact"
                          : "Approx"
                      }
                    />
                  </li>
                );
              })}
            </ul>
          ) : null}

          {noMatches ? (
            <p className="text-body-sm text-light-on-surface-muted">
              No matching address found. Try another town/PIN code or check &ldquo;Use
              Manual / Unverified Address&rdquo; above.
            </p>
          ) : null}

          {providerError ? (
            <AlertBanner tone="warning" icon={AlertCircle} title="Address Lookup Unavailable">
              {providerError}
            </AlertBanner>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col justify-between gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle p-wb-base sm:flex-row sm:items-center">
        <div className="min-w-0">
          <p className="text-label-sm text-light-on-surface-muted">
            Selected Standardized Address
          </p>
          <p className="mt-wb-xs break-words text-label-md text-light-on-surface">
            {value.formattedAddress.trim() || "No address selected yet"}
          </p>
          {coordsSummary ? (
            <p className="mt-wb-xs text-body-sm text-primary-blue text-numeric">
              Geocoded Coordinates: {coordsSummary}
              {value.accuracy ? ` (${value.accuracy})` : ""}
            </p>
          ) : (
            <p className="mt-wb-xs text-body-sm text-light-on-surface-muted">
              No geocoded coordinates saved.
            </p>
          )}
        </div>
        <StatusPill
          tone={statusTone}
          icon={
            value.validationStatus === "PROVIDER_MATCHED"
              ? CheckCircle2
              : value.validationStatus === "APPROXIMATE"
                ? Info
                : undefined
          }
          label={statusLabel}
        />
      </div>

      {value.validationStatus === "APPROXIMATE" && value.approximateReason ? (
        <AlertBanner tone="warning" icon={Info} title="Approximate Location Match">
          {value.approximateReason}
        </AlertBanner>
      ) : null}

      <div className="grid grid-cols-1 gap-wb-md md:grid-cols-2">
        {manualEntryOpen ? (
          <FormField className="md:col-span-2">
            <FormLabel htmlFor="wb-addr-formatted">
              Street / Village / Full Address Line *
            </FormLabel>
            <Input
              id="wb-addr-formatted"
              disabled={disabled}
              value={value.formattedAddress}
              onChange={(e) =>
                updateStandardizedField("formattedAddress", e.target.value)
              }
              placeholder="e.g., Ward 4, Near Primary School, Rampur"
            />
          </FormField>
        ) : null}

        <FormField>
          <FormLabel htmlFor="wb-addr-line2">
            Address Line 2 / House / Flat
          </FormLabel>
          <Input
            id="wb-addr-line2"
            disabled={disabled}
            value={value.addressLine2}
            onChange={(e) => onChange({ ...value, addressLine2: e.target.value })}
            placeholder="e.g., Flat 402, Shanti Niketan"
          />
        </FormField>

        <FormField>
          <FormLabel htmlFor="wb-addr-landmark">Landmark</FormLabel>
          <Input
            id="wb-addr-landmark"
            disabled={disabled}
            value={value.landmark}
            onChange={(e) => onChange({ ...value, landmark: e.target.value })}
            placeholder="e.g., Near Dadar Plaza Market"
          />
        </FormField>

        <FormField>
          <FormLabel htmlFor="wb-addr-city">
            City / Town / Village {manualEntryOpen ? "*" : ""}
          </FormLabel>
          <Input
            id="wb-addr-city"
            disabled={disabled}
            value={value.city}
            onChange={(e) => updateStandardizedField("city", e.target.value)}
            placeholder="e.g., Mumbai"
          />
        </FormField>

        <FormField>
          <FormLabel htmlFor="wb-addr-state">
            State {manualEntryOpen ? "*" : ""}
          </FormLabel>
          <Input
            id="wb-addr-state"
            disabled={disabled}
            value={value.state}
            onChange={(e) => updateStandardizedField("state", e.target.value)}
            placeholder="e.g., Maharashtra"
          />
        </FormField>

        <FormField>
          <FormLabel htmlFor="wb-addr-pin">PIN Code</FormLabel>
          <Input
            id="wb-addr-pin"
            disabled={disabled}
            value={value.postalCode}
            onChange={(e) =>
              updateStandardizedField("postalCode", e.target.value)
            }
            placeholder="e.g., 400028"
            className="text-numeric"
          />
        </FormField>

        <FormField>
          <FormLabel htmlFor="wb-addr-country">Country</FormLabel>
          <Input
            id="wb-addr-country"
            readOnly
            value={value.countryCode === "IN" ? "India (IN)" : value.countryCode}
            className="cursor-not-allowed bg-light-surface-subtle text-light-on-surface-muted"
          />
        </FormField>
      </div>
    </div>
  );
}
