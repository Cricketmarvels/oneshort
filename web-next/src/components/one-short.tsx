/**
 * Is Auto invite (the "One Short?" engine) switched on for this site, and may it send invitations?
 * Both come from the server (GET /auth/options); the screens themselves live in components/player-discovery.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";

export function useOneShort() {
  const o = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000 });
  return { on: !!o.data?.one_short, dispatch: !!o.data?.one_short_dispatch, loaded: !o.isLoading };
}
