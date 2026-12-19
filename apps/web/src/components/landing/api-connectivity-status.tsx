"use client";

import * as React from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  RefreshCw
} from "lucide-react";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import { ApiError, fetchHealthStatus } from "@/lib/api-client";
import { publicEnv } from "@/lib/env";

type ConnectivityState =
  | { status: "unconfigured" }
  | { status: "checking" }
  | { status: "connected"; checkedTimestamp: string }
  | { status: "unavailable"; errorMessage: string };

async function probeBackendHealth(
  signal: AbortSignal
): Promise<ConnectivityState | null> {
  try {
    const result = await fetchHealthStatus({
      signal,
      timeoutMs: 5000
    });

    if (signal.aborted) return null;

    return {
      status: "connected",
      checkedTimestamp: result.data.timestamp
    };
  } catch (error) {
    if (signal.aborted) return null;

    if (error instanceof ApiError && error.code === "BACKEND_NOT_CONFIGURED") {
      return { status: "unconfigured" };
    }

    return {
      status: "unavailable",
      errorMessage:
        error instanceof ApiError
          ? error.message
          : "Unable to reach backend /health endpoint."
    };
  }
}

export function ApiConnectivityStatus() {
  const apiConfigured = Boolean(publicEnv.isApiConfigured);
  const [state, setState] = React.useState<ConnectivityState>(() =>
    apiConfigured ? { status: "checking" } : { status: "unconfigured" }
  );
  const activeControllerRef = React.useRef<AbortController | null>(null);

  const handleRecheck = React.useCallback(() => {
    if (!apiConfigured) {
      setState({ status: "unconfigured" });
      return;
    }

    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;

    setState({ status: "checking" });
    void probeBackendHealth(controller.signal).then((nextState) => {
      if (nextState) setState(nextState);
    });
  }, [apiConfigured]);

  React.useEffect(() => {
    if (!apiConfigured) return;

    const controller = new AbortController();
    activeControllerRef.current = controller;

    void probeBackendHealth(controller.signal).then((nextState) => {
      if (nextState) setState(nextState);
    });

    return () => {
      controller.abort();
    };
  }, [apiConfigured]);

  return (
    <div
      role="status"
      aria-live="polite"
      data-connectivity-state={state.status}
      className="flex flex-col gap-wb-md rounded-md border border-light-border bg-light-surface-subtle p-wb-base sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-col gap-wb-xs">
        <div className="flex flex-wrap items-center gap-wb-sm">
          <span className="text-label-md text-light-on-surface">
            API Connectivity (<code className="font-mono">GET /health</code>)
          </span>
          {state.status === "unconfigured" ? (
            <StatusPill
              tone="amber"
              icon={AlertTriangle}
              label="Backend not connected yet"
            />
          ) : state.status === "checking" ? (
            <StatusPill
              tone="amber"
              icon={Activity}
              label="Checking"
            />
          ) : state.status === "connected" ? (
            <StatusPill
              tone="success"
              icon={CheckCircle2}
              label="Connected"
            />
          ) : (
            <StatusPill
              tone="urgent"
              icon={AlertTriangle}
              label="Unavailable"
            />
          )}
        </div>

        {state.status === "unconfigured" ? (
          <p className="text-body-sm text-light-on-surface-muted">
            Backend not connected yet. Live API responses activate once{" "}
            <code className="font-mono">NEXT_PUBLIC_API_BASE_URL</code> points to
            the deployed AWS API.
          </p>
        ) : state.status === "checking" ? (
          <p className="text-body-sm text-light-on-surface-muted">
            Contacting backend health endpoint...
          </p>
        ) : state.status === "connected" ? (
          <p className="text-body-sm text-light-on-surface-muted">
            Express API responded <code className="font-mono">ok</code> at{" "}
            <span className="text-numeric font-medium text-light-on-surface">
              {state.checkedTimestamp}
            </span>
            .
          </p>
        ) : (
          <p className="text-body-sm text-on-raspberry-tint">
            {state.errorMessage}
          </p>
        )}
      </div>

      <Button
        type="button"
        variant="outline"
        size="compact"
        onClick={handleRecheck}
        disabled={state.status === "checking" || state.status === "unconfigured"}
        className="w-full shrink-0 gap-wb-xs sm:w-auto"
      >
        <RefreshCw size={ICON_SIZES.badge} aria-hidden="true" />
        <span>
          {state.status === "unconfigured"
            ? "Awaiting AWS URL"
            : state.status === "checking"
              ? "Checking..."
              : "Recheck"}
        </span>
      </Button>
    </div>
  );
}
