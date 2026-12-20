"use client";
import * as React from "react";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { apiRequest } from "@/lib/api-client";

export async function request<T>(token: string, path: string, org?: string, body?: unknown, method?: "PATCH") {
  return (await apiRequest<T>(path, {
    headers: { Authorization: "Bearer " + token, ...(org ? { "X-Organisation-Id": org } : {}) },
    method: method ?? (body === undefined ? "GET" : "POST"),
    body: JSON.stringify(body)
  })).data;
}
type Notice = { noticeId: string; title: string; message: string; createdAt: string; href: string; read: boolean; };
type Inbox = { items: Notice[]; unread: number; nextCursor?: string; };
import type { Signal, Subscription } from "../../../../api/src/domain/realtime";
const url = process.env.NEXT_PUBLIC_WEBSOCKET_URL;
type Live = {
  online: boolean; version: number; tracking: number; inbox: Inbox; error: string;
  subscribe: (s: Subscription | null) => void; read: (id?: string) => Promise<void>; more: () => void; refresh: () => void;
};
const Context = React.createContext<Live | null>(null);
export const useLive = () => React.useContext(Context);
export function RealtimeProvider({ children }: { children: React.ReactNode; }) {
  const auth = useOptionalAuthSession();
  const session = auth?.state.status === "authenticated" ? auth.state : null;
  const token = session?.accessToken;
  const uid = session?.user.userId;
  const refreshRoles = auth?.refreshRoles;
  const ensure = auth?.ensureSession;
  const [online, setOnline] = React.useState(false);
  const [version, bump] = React.useReducer(n => n + 1, 0);
  const [tracking, move] = React.useReducer(n => n + 1, 0);
  const [error, setError] = React.useState("");
  const [box, setBox] = React.useState<Inbox & { uid?: string; }>({ items: [], unread: 0 });
  const inbox = box.uid === uid ? box : { items: [], unread: 0 };
  const ws = React.useRef<WebSocket | null>(null);
  const target = React.useRef<Subscription | null>(null);
  const sequence = React.useRef(0);
  const load = React.useCallback(async (cursor?: string) => {
    if (!token) return;
    const seq = ++sequence.current;
    try {
      const data = await request<Inbox>(token, "/notifications" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
      if (seq !== sequence.current) return;
      setBox(old => ({ ...data, uid, items: cursor ? [...old.items, ...data.items] : data.items }));
      setError("");
    } catch { if (seq === sequence.current) setError("Inbox unavailable. Try again."); }
  }, [token, uid]);
  const subscribe = React.useCallback((s: Subscription | null) => {
    target.current = s;
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(s ? { action: "subscribe", ...s } : { action: "unsubscribe" }));
  }, []);
  React.useEffect(() => {
    if (!token) return;
    let done = false;
    const cancelPending = () => { sequence.current++; };
    let attempt = 0, retry = 0, debounce = 0, verify = 0, connecting = false;
    function sync(roles = true) {
      clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        void load();
        bump();
      }, 150);
      if (roles) {
        void refreshRoles?.();
        clearTimeout(verify);
        verify = window.setTimeout(() => void refreshRoles?.(), 1400);
      }
    }
    function schedule() {
      clearTimeout(retry);
      if (!done) retry = window.setTimeout(open, Math.min(30000, 1000 * 2 ** Math.min(5, attempt++)) * (0.75 + Math.random() / 4));
    }
    async function open() {
      if (done || !url || connecting || ws.current || !navigator.onLine || !token) return;
      connecting = true;
      try {
        const { ticket } = await request<{ ticket: string; }>(token, "/realtime/ticket", undefined, {});
        if (done) return;
        const socket = new WebSocket(url + "?ticket=" + encodeURIComponent(ticket));
        ws.current = socket;
        socket.onopen = () => {
          if (done) return;
          attempt = 0;
          setOnline(true);
          sync();
        };
        socket.onmessage = e => {
          if (done) return;
          try {
            const { type }: { type: Signal; } = JSON.parse(e.data);
            if (type === "tracking.changed") move();
            else if (type === "notification.read") void load();
            else if (["membership.changed", "pickup.changed", "notification.created"].includes(type)) sync(type === "membership.changed");
          } catch {/* Never render untrusted socket data. */ }
        };
        socket.onclose = () => {
          if (done) return;
          ws.current = null;
          setOnline(false);
          schedule();
        };
        socket.onerror = () => socket.close();
      } catch { schedule(); } finally { connecting = false; }
    }
    const resume = () => {
      if (!document.hidden) {
        sync();
        void open();
      }
    };
    const offline = () => ws.current?.close();
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("wb-access") : null;
    if (channel) channel.onmessage = () => sync();
    const timer = setInterval(() => {
      if (!document.hidden && navigator.onLine) {
        void ensure?.();
        if (ws.current?.readyState !== 1) sync();
      }
    }, 25000);
    const heartbeat = setInterval(() => {
      if (ws.current?.readyState === 1) {
        ws.current.send('{"action":"ping"}');
        void refreshRoles?.();
      }
    }, 240000);
    window.addEventListener("online", resume);
    window.addEventListener("offline", offline);
    window.addEventListener("wb-membership-changed", resume);
    window.addEventListener("focus", resume);
    const initial = window.setTimeout(() => {
      void load();
      void open();
    }, 0);
    return () => {
      done = true;
      cancelPending();
      clearTimeout(initial);
      clearInterval(timer);
      clearInterval(heartbeat);
      clearTimeout(retry);
      clearTimeout(verify);
      clearTimeout(debounce);
      channel?.close();
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      window.removeEventListener("wb-membership-changed", resume);
      window.removeEventListener("focus", resume);
      ws.current?.close();
      ws.current = null;
      setOnline(false);
    };
  }, [token, load, ensure, refreshRoles, subscribe]);
  async function read(id?: string) {
    if (!token) return;
    try {
      await request(token, "/notifications/" + (id ? encodeURIComponent(id) + "/read" : "read-all"), undefined, {});
      await load();
    } catch { setError("Could not mark notifications read."); }
  }
  return <Context.Provider
    value={token ? {
      online,
      version,
      tracking,
      inbox,
      error,
      subscribe,
      read,
      more: () => void load(inbox.nextCursor),
      refresh: () => void load()
    } : null}>{children}</Context.Provider>;
}
export function NotificationInbox({ compact = false, close }: { compact?: boolean; close?: () => void; }) {
  const live = useLive();
  if (!live) return null;
  const { inbox, error, online } = live;
  return <section
    aria-label="Notifications"
    className="rounded-card border border-light-border bg-light-surface shadow-card">
    <div className="flex items-center justify-between gap-2 p-4">
      <div><h2 className="text-title-md">Notifications</h2><p className="text-label-sm text-light-on-surface-muted">{online ? "Connected" : url ? "Reconnecting · periodic updates" : "Live updates not configured"}</p></div>
      <button
        disabled={!inbox.unread}
        className="inline-flex items-center gap-1 text-label-sm text-primary-blue disabled:opacity-50"
        onClick={() => void live.read()}><CheckCheck size={16} />Read all</button>
    </div>
    {error ? <button onClick={live.refresh} className="p-4 text-body-sm">{error}</button> : !inbox.items.length ? <p className="p-4 text-body-md">No updates here yet.</p> : null}
    {inbox.items.slice(0, compact ? 5 : undefined).map(n => <article key={n.noticeId} className={"border-t border-light-border p-4 " + (!n.read ? "bg-primary-tint" : "")}>
      <Link
        href={n.href}
        onClick={() => {
          if (!n.read) void live.read(n.noticeId);
          close?.();
        }}
        className="block break-words text-body-sm">
        <strong className="block text-primary-blue">{n.title}</strong>{n.message}
      </Link>
      <div className="mt-2 flex justify-between gap-2 text-label-sm text-light-on-surface-muted">
        <time dateTime={n.createdAt}>{new Date(n.createdAt).toLocaleString()}</time>
        {!n.read && <button className="text-primary-blue" onClick={() => void live.read(n.noticeId)}>Mark read</button>}
      </div>
    </article>)}
    {compact ? <Link
      href="/notifications"
      className="block p-4 text-center text-label-md text-primary-blue"
      onClick={close}>View inbox</Link> : inbox.nextCursor ? <button className="p-4 text-primary-blue" onClick={live.more}>Load older updates</button> : null}
  </section>;
}
export function NotificationBell() {
  const live = useLive();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const dismiss = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  if (!live) return null;
  return <div ref={ref} onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
    <button
      type="button"
      aria-label={"Notifications, " + live.inbox.unread + " unread"}
      aria-expanded={open}
      className="relative grid size-9 place-items-center rounded-full bg-primary-tint text-primary-blue"
      onClick={() => setOpen(!open)}>
      <Bell size={19} />{!!live.inbox.unread && <span
        className="absolute -right-1 -top-1 rounded-full bg-primary-blue px-1.5 text-label-sm text-on-primary-blue">{Math.min(99, live.inbox.unread)}{live.inbox.unread > 99 ? "+" : ""}</span>}
    </button>
    {open && <div
      className="fixed right-3 top-16 z-50 max-h-[75dvh] w-[min(23rem,94vw)] overflow-auto shadow-card lg:top-20"><NotificationInbox compact close={() => setOpen(false)} /></div>}
  </div>;
}
