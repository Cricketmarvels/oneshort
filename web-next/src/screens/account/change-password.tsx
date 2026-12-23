/** Change password: type the current one, then the new one twice. This phone stays signed in; other devices are
 * signed out. Accounts made with Google or a texted code have no password yet and are pointed to "Forgot password". */
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/account-bits";
import { Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Card, Field, Icon } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { passwordError } from "@/lib/validation";

const RULE = "At least 8 characters, with an uppercase letter, a lowercase letter, a number and a special character.";

export default function ChangePassword() {
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [err, setErr] = useState<{ current?: string; next?: string; confirm?: string; form?: string }>({});
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF((o) => ({ ...o, [k]: e.target.value })); setErr({}); };
  const save = useMutation({
    mutationFn: () => api("/auth/change-password", { method: "POST", body: { current_password: f.current, new_password: f.next } }),
    onSuccess: () => { setDone(true); setF({ current: "", next: "", confirm: "" }); },
    onError: (e) => {
      const text = errorText(e);
      if (/current password/i.test(text)) setErr({ current: text });
      else if (/different from the current/i.test(text)) setErr({ next: text });
      else setErr({ form: text });
    },
  });
  if (!user) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const bad = { current: f.current ? undefined : "Enter your current password", next: passwordError(f.next) ?? undefined,
      confirm: f.confirm === f.next ? undefined : "The two new passwords don't match" };
    if (!bad.next && f.next === f.current) bad.next = "The new password must be different from the current one.";
    if (bad.current || bad.next || bad.confirm) { setErr(bad); return; }
    save.mutate();
  };

  return (
    <div>
      <Header back kicker="Account" title={done ? "Password updated" : "Change password"} sub={done ? "Use your new password next time you log in." : "Enter your current password, then choose a new one."} />
      <Reveal>
        <Card className="space-y-5">
          <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={done ? "verified_user" : "password"} size={28} /></span>
          {done ? (
            <>
              <Notice tone="ok" role="status">Your password has been changed. You&apos;re still signed in here; any other phones or computers have been signed out.</Notice>
              <Button size="lg" full onClick={() => nav("/me")}>Done</Button>
            </>
          ) : !user.has_password ? (
            <Notice tone="warn">Your account doesn&apos;t have a password yet because you joined with Google or a texted code. To set one, log out and tap “Forgot password” on the log-in screen.</Notice>
          ) : (
            <form className="space-y-4" onSubmit={submit} noValidate>
              <Field label="Current password" type="password" autoComplete="current-password" value={f.current} onChange={set("current")} error={err.current} leading="lock" autoFocus />
              <Field label="New password" type="password" autoComplete="new-password" value={f.next} onChange={set("next")} error={err.next} hint={RULE} leading="key" />
              <Field label="Confirm new password" type="password" autoComplete="new-password" value={f.confirm} onChange={set("confirm")} error={err.confirm} leading="key" />
              {err.form ? <Notice tone="bad" role="alert">{err.form}</Notice> : null}
              <Button type="submit" size="lg" full icon="check" loading={save.isPending}>Update password</Button>
            </form>
          )}
        </Card>
      </Reveal>
    </div>
  );
}
