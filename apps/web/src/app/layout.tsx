import {RealtimeProvider} from "@/components/live/realtime";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { AuthSessionProvider } from "@/components/auth/auth-session-provider";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta-sans",
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap"
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap"
});

export const metadata: Metadata = {
  title: "WarmBridge — Winter Relief Coordination",
  description:
    "Auditable winter-relief coordination connecting donors, collection centres, NGOs, shelters, and volunteers.",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: ["/icon.svg"]
  }
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${inter.variable} h-full`}
    >
      <body className="min-h-full flex flex-col bg-light-surface-subtle text-light-on-surface">
        <AuthSessionProvider><RealtimeProvider>{children}</RealtimeProvider></AuthSessionProvider>
      </body>
    </html>
  );
}
