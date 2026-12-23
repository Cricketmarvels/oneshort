/** Admin Web Push: subscribe this browser so "<name> opened OneShort" arrives even when the panel is closed. */
import { api } from "./api";

function toKey(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export async function enablePush(): Promise<"on" | "denied" | "unavailable"> {
  if (!pushSupported()) return "unavailable";
  const { public_key } = await api<{ public_key: string | null }>("/admin/presence/push/vapid");
  if (!public_key) return "unavailable";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return "denied";
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(public_key) }));
  const j = sub.toJSON();
  await api("/admin/presence/push/subscriptions", { method: "POST", body: { endpoint: j.endpoint, keys: j.keys } });
  return "on";
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api("/admin/presence/push/subscriptions", { method: "DELETE", query: { endpoint: sub.endpoint } }).catch(() => undefined);
  await sub.unsubscribe();
}
