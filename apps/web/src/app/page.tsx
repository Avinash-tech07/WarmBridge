import {
  ArrowRight,
  CheckCircle2,
  Info,
  Layers,
  ShieldCheck
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import {
  DashboardPanelGrid,
  MetricCardGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { MetricCard } from "@/components/shared/metric-card";
import { StatusPill } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";

export default function HomePage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-wb-lg lg:space-y-wb-xl">
        <div className="flex flex-wrap items-center gap-wb-sm">
          <StatusPill
            label="Design System Active"
            tone="success"
            icon={CheckCircle2}
          />
          <StatusPill label="Winter Relief Coordination" tone="amber" />
        </div>

        <Card padding="feature" spacing="relaxed">
          <div className="space-y-wb-md">
            <h1 className="text-headline-lg-mobile text-light-on-surface lg:text-headline-lg">
              WarmBridge Coordination Platform
            </h1>
            <p className="text-body-md text-light-on-surface-muted">
              Centralized Google Stitch design tokens, Plus Jakarta Sans and
              Inter typography, light-mode semantic colors, and responsive
              layout primitives are configured. Full landing, authentication, and
              role workspaces begin in Phase 4.
            </p>
          </div>

          <AlertBanner
            tone="info"
            icon={Info}
            title="Phase 3 Foundation Ready"
          >
            Illustrative placeholder state only. No live AWS resources,
            authentication flows, or business endpoints are connected yet.
          </AlertBanner>

          <MetricCardGrid className="lg:grid-cols-3">
            <MetricCard
              label="Typography Tokens"
              value={15}
              hint="Plus Jakarta Sans + Inter scale"
              icon={Layers}
              tone="primary"
            />
            <MetricCard
              label="Color Tokens"
              value={30}
              hint="Light-mode verified pairs"
              icon={ShieldCheck}
              tone="berry"
            />
            <MetricCard
              label="Screen Blueprints"
              value={52}
              hint="Desktop & mobile Stitch groups"
              icon={CheckCircle2}
              tone="success"
            />
          </MetricCardGrid>

          <DashboardPanelGrid className="sm:grid-cols-2">
            <Card elevation="elevated" padding="standard" spacing="tight">
              <CardHeader className="p-0 lg:p-0">
                <CardTitle className="text-title-md">
                  Elevated Surface Pattern
                </CardTitle>
                <CardDescription>
                  Uses the documented two-layer elevation token paired with
                  crisp light borders.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0 lg:p-0">
                <div className="flex flex-wrap items-center gap-wb-md">
                  <Button variant="default" size="default">
                    Primary Action
                    <ArrowRight
                      size={ICON_SIZES.ui}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </Button>
                  <Button variant="secondary" size="action">
                    Secondary CTA
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card elevation="default" padding="standard" spacing="tight">
              <CardHeader className="p-0 lg:p-0">
                <CardTitle className="text-title-md">
                  Accessible Controls
                </CardTitle>
                <CardDescription>
                  Padding-derived buttons, tabular numeric metrics, and 2px
                  Lucide icons are shared across roles.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0 lg:p-0">
                <div className="flex flex-wrap items-center gap-wb-sm">
                  <Button variant="outline" size="compact">
                    Filter Ready
                  </Button>
                  <Button variant="destructive-outline" size="compact">
                    Urgent State
                  </Button>
                </div>
              </CardContent>
            </Card>
          </DashboardPanelGrid>
        </Card>
      </div>
    </AppShell>
  );
}
