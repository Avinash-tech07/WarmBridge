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

type ConnectivityState =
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
  const [state, setState] = React.useState<ConnectivityState>({
    status: "checking"
  });
  const activeControllerRef = React.useRef<AbortController | null>(null);

  const handleRecheck = React.useCallback(() => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;

    setState({ status: "checking" });
    void probeBackendHealth(controller.signal).then((nextState) => {
      if (nextState) setState(nextState);
    });
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    activeControllerRef.current = controller;

    void probeBackendHealth(controller.signal).then((nextState) => {
      if (nextState) setState(nextState);
    });

    return () => {
      controller.abort();
    };
  }, []);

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
          {state.status === "checking" ? (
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

        {state.status === "checking" ? (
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
        disabled={state.status === "checking"}
        className="w-full shrink-0 gap-wb-xs sm:w-auto"
      >
        <RefreshCw size={ICON_SIZES.badge} aria-hidden="true" />
        <span>{state.status === "checking" ? "Checking..." : "Recheck"}</span>
      </Button>
    </div>
  );
}
