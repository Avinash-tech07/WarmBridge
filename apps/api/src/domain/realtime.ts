/** Socket traffic carries invalidation signals only. REST is authoritative. */
export type Signal = "membership.changed" | "notification.created" | "notification.read" | "tracking.changed" | "pickup.changed";
export type Subscription = { orgId: string; taskId: string; };
export type Command = { action: "ping" | "unsubscribe"; } | ({ action: "subscribe"; } & Subscription);
export type Fix = { latitude: number; longitude: number; accuracyMeters: number; observedAt: string; receivedAt: string; };
