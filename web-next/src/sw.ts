/// <reference lib="webworker" />
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst, NetworkOnly } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";

declare const self: ServiceWorkerGlobalScope;

// A new version takes over as soon as it is installed instead of waiting for every OneShort tab to close
// (on phones that can be never); the page then reloads itself once onto the new version.
void self.skipWaiting();
clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

registerRoute(({ url }) => url.pathname.startsWith("/api/") || url.pathname.startsWith("/uploads/"), new NetworkOnly());
registerRoute(({ url }) => url.pathname.startsWith("/api/v1/media/"), new CacheFirst({ cacheName: "media", plugins: [new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 7 * 86_400 })] }));
registerRoute(new NavigationRoute(async ({ request }) => (await caches.match("/index.html")) ?? fetch(request), { denylist: [/^\/api\//, /^\/uploads\//, /^\/classic\//] }));

self.addEventListener("message", (e) => { if (e.data?.type === "SKIP_WAITING") void self.skipWaiting(); });

/** Admin alerts: "<name> opened OneShort". */
self.addEventListener("push", (e) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try { data = e.data?.json() ?? {}; } catch { data = { title: "OneShort", body: e.data?.text() ?? "" }; }
  e.waitUntil(self.registration.showNotification(data.title ?? "OneShort", { body: data.body, tag: data.tag ?? "oneshort", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: data.url ?? "/" } }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data as { url?: string })?.url ?? "/";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = all.find((c) => "focus" in c);
    if (open) { await open.focus(); await open.navigate(url); } else await self.clients.openWindow(url);
  })());
});
