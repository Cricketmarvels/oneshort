/** How many notifications are unread: the number on the bell (and on the installed app's icon, where supported). */
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export function useUnread() {
  const signedIn = useAuth((s) => !!s.user);
  const q = useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: () => api<{ meta?: { unread?: number } }>("/notifications", { query: { page_size: 1 } }),
    select: (d) => d.meta?.unread ?? 0,
    enabled: signedIn,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });
  const n = q.data ?? 0;
  useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (!nav.setAppBadge) return;
    void (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge?.())?.catch(() => undefined);
  }, [n]);
  return n;
}

export const badgeText = (n: number) => (n > 99 ? "99+" : String(n));
