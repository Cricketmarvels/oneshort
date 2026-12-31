/**
 * Motion trial: the server's half of "is this really the test site?". The address alone is not enough; the
 * site's own settings (/auth/options, the app's existing switches) must also say it is the test set-up.
 * Asked only on the UAT address, so production makes no extra request.
 */
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { api } from "@/lib/api";
import { SITE, setServerIsTest } from "@/lib/motion-trial";

export function MotionTrialGate() {
  const o = useQuery({ queryKey: ["auth-options"], queryFn: () => api<S<"AuthOptionsOut">>("/auth/options"), staleTime: 300_000, enabled: SITE === "uat" });
  const confirm = o.data?.phone_confirm;
  useEffect(() => { if (o.data) setServerIsTest(confirm === "test"); }, [o.data, confirm]);
  return null;
}
