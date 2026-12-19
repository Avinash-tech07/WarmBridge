import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck,
  Boxes,
  Building,
  Building2,
  Car,
  ClipboardCheck,
  Coins,
  HeartHandshake,
  History,
  KeyRound,
  Layers,
  LockKeyhole,
  MapPin,
  PackagePlus,
  SearchCheck,
  ShieldCheck,
  Truck,
  UserCheck,
  Users
} from "lucide-react";

export interface ImpactMetricItem {
  label: string;
  value: number;
  description: string;
  icon: LucideIcon;
  iconBg: string;
  iconColor: string;
}

/**
 * Honest baseline values (0 live records while cloud backend is unconfigured).
 * No fabricated impact figures.
 */
export const impactMetrics: ImpactMetricItem[] = [
  {
    label: "Blankets Donated",
    value: 0,
    description: "Accepted blanket intake logged across verified collection hubs.",
    icon: Layers,
    iconBg: "bg-primary-tint",
    iconColor: "text-primary-blue"
  },
  {
    label: "Verified Deliveries",
    value: 0,
    description: "Blanket deliveries confirmed at shelters with a 6-digit code.",
    icon: ShieldCheck,
    iconBg: "bg-bright-blue-tint",
    iconColor: "text-primary-blue"
  },
  {
    label: "Partner NGOs",
    value: 0,
    description: "Approved NGOs managing collection centres and shelter requests.",
    icon: Building2,
    iconBg: "bg-berry-tint",
    iconColor: "text-deep-berry"
  },
  {
    label: "Active Volunteers",
    value: 0,
    description: "NGO-approved couriers eligible to claim blanket pickups.",
    icon: Users,
    iconBg: "bg-amber-tint",
    iconColor: "text-on-amber-tint"
  }
];

export interface WorkflowStepItem {
  step: number;
  title: string;
  description: string;
  icon: LucideIcon;
  badgeClass: string;
}

export const workflowSteps: WorkflowStepItem[] = [
  {
    step: 1,
    title: "Donate Blankets",
    description:
      "Donors pledge winter blankets to an approved NGO collection centre.",
    icon: HeartHandshake,
    badgeClass: "bg-primary-blue text-on-primary-blue"
  },
  {
    step: 2,
    title: "Receive and Inspect",
    description:
      "Centre managers receive pledged or walk-in blankets and record accepted vs. rejected counts.",
    icon: ClipboardCheck,
    badgeClass: "bg-primary-blue text-on-primary-blue"
  },
  {
    step: 3,
    title: "Manage Stock Ledger",
    description:
      "Only physically accepted blankets enter available centre inventory with auditable movements.",
    icon: Boxes,
    badgeClass: "bg-primary-blue text-on-primary-blue"
  },
  {
    step: 4,
    title: "Allocate to Shelters",
    description:
      "NGO admins review shelter blanket requests and reserve available stock atomically.",
    icon: MapPin,
    badgeClass: "bg-primary-blue text-on-primary-blue"
  },
  {
    step: 5,
    title: "Volunteer Pickup",
    description:
      "Approved NGO volunteers claim tasks (2-hour claim expiry applies before handover only; in-transit stock is never auto-released).",
    icon: Truck,
    badgeClass: "bg-warm-amber text-on-warm-amber"
  },
  {
    step: 6,
    title: "Verified Delivery",
    description:
      "Upon shelter arrival after centre handover, the volunteer requests a delivery OTP; the shelter manager verifies the blankets, generates the one-time 6-digit code, and the volunteer enters it once to complete delivery.",
    icon: KeyRound,
    badgeClass: "bg-deep-berry text-on-deep-berry"
  }
];

export interface RoleActionCard {
  id: string;
  title: string;
  description: string;
  readinessNote: string;
  ctaLabel: string;
  ctaHref: string;
  icon: LucideIcon;
  iconBoxClass: string;
  ctaVariant: "default" | "secondary" | "bright" | "berry";
}

export const roleActionCards: RoleActionCard[] = [
  {
    id: "role-donor",
    title: "Donate Blankets",
    description:
      "Pledge winter blankets to an approved NGO collection centre and follow inspection status.",
    readinessNote: "Blanket pledge & history live (requires configured backend)",
    ctaLabel: "Donate Blankets",
    ctaHref: "/donor/pledge",
    icon: PackagePlus,
    iconBoxClass: "bg-primary-tint text-primary-blue",
    ctaVariant: "default"
  },
  {
    id: "role-volunteer",
    title: "Become a Volunteer",
    description:
      "Apply with an approved NGO to claim pickup tasks and transport allocated blankets to shelters.",
    readinessNote:
      "Application, pickup claiming & OTP handover ready (requires backend config)",
    ctaLabel: "Apply as Volunteer",
    ctaHref: "/volunteer/apply",
    icon: Car,
    iconBoxClass: "bg-amber-tint text-on-amber-tint",
    ctaVariant: "secondary"
  },
  {
    id: "role-ngo",
    title: "Register Your NGO",
    description:
      "Submit organization details for platform review to operate centres, shelters, and stock.",
    readinessNote: "NGO application & Super Admin review active",
    ctaLabel: "Register Your NGO",
    ctaHref: "/ngo/apply",
    icon: Building,
    iconBoxClass: "bg-bright-blue-tint text-on-bright-blue-tint",
    ctaVariant: "bright"
  },
  {
    id: "role-financial",
    title: "Donate Money",
    description:
      "Razorpay Test Mode donation flow is implemented (Razorpay Test Mode — No Real Money, separate from blanket stock). Checkout becomes available after secure backend and test credentials are connected.",
    readinessNote: "Razorpay Test Mode — No Real Money (separate from stock)",
    ctaLabel: "Donate Money (Test Mode)",
    ctaHref: "/donor/donate-money",
    icon: Coins,
    iconBoxClass: "bg-berry-tint text-deep-berry",
    ctaVariant: "berry"
  }
];

export interface TrustPillar {
  title: string;
  description: string;
  icon: LucideIcon;
  iconBoxClass: string;
}

export const trustPillars: TrustPillar[] = [
  {
    title: "Verified NGO onboarding",
    description:
      "Organizations submit registration evidence for Super Admin review before receiving or allocating blanket stock.",
    icon: BadgeCheck,
    iconBoxClass: "bg-primary-tint text-primary-blue"
  },
  {
    title: "Physical inventory inspection",
    description:
      "Blankets are inspected at collection centres; pledges never inflate inventory until physically accepted.",
    icon: SearchCheck,
    iconBoxClass: "bg-primary-tint text-primary-blue"
  },
  {
    title: "Transparent donation history",
    description:
      "Timestamped status checkpoints track intake, atomic reservations, handover, and final delivery.",
    icon: History,
    iconBoxClass: "bg-primary-tint text-primary-blue"
  },
  {
    title: "Approved volunteer pickups",
    description:
      "Only active NGO-approved volunteers can claim tasks, with atomic locking and a 2-hour claim expiry before handover only.",
    icon: UserCheck,
    iconBoxClass: "bg-amber-tint text-on-amber-tint"
  },
  {
    title: "Secure one-time-code delivery verification",
    description:
      "Upon arrival after centre handover, the assigned volunteer requests an OTP, and the destination shelter manager generates a short-lived 6-digit code for the volunteer to enter once.",
    icon: LockKeyhole,
    iconBoxClass: "bg-berry-tint text-deep-berry"
  }
];
