"use client";
import { NotificationInbox } from "@/components/live/realtime";
import { PublicHeader } from "@/components/layout/public-header";
import { useAuthenticatedSession } from "@/components/auth/session-header";
export default function Inbox() {
  const session = useAuthenticatedSession();
  return <><PublicHeader /><main className="mx-auto max-w-2xl p-4 lg:py-10">
    {session.status === "authenticated" ? <NotificationInbox /> : <p>Sign in to read notifications.</p>}
  </main></>;
}
