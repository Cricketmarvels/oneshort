/** Choose your sport, then sign up or log in. The choice is kept on this device and attached to the account. */
import { motion } from "motion/react";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router";

import { Wordmark } from "@/components/brand";
import { InstallButton } from "@/components/install";
import { Item, Page, Stagger } from "@/components/motion";
import { Button, Icon, cx } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { SINGLE_SPORT, SPORT_ORDER, SPORTS, type SportId, useSport } from "@/lib/sports";

export default function Welcome() {
  const user = useAuth((s) => s.user);
  const nav = useNavigate();
  const { sport, choose } = useSport();
  const [picked, setPicked] = useState<SportId>(sport ?? "cricket");
  if (user) return <Navigate to="/" replace />;
  const go = (to: string) => { choose(picked); nav(to); };
  return (
    <Page className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-5 safe-top pb-8 paper">
      <div className="pt-3"><Wordmark size={22} /></div>
      <div className="mt-10">
        <div className="kicker text-muted">Welcome</div>
        <h1 className="text-hero mt-2">Never one<br />short again.</h1>
        <p className="text-lead text-ink-2 mt-4 max-w-md">Fill your squad, split the fee, find the ground.{SINGLE_SPORT ? "" : " Pick a sport to begin; you can switch any time."}</p>
      </div>
      <Stagger className="mt-8 flex flex-col gap-3" delay={0.08}>
        {(SINGLE_SPORT ? [] : SPORT_ORDER).map((s) => {
          const on = picked === s;
          return (
            <Item key={s}>
              <button type="button" role="radio" aria-checked={on} onClick={() => setPicked(s)}
                className={cx("flex w-full items-center gap-4 rounded-card p-4 text-left transition-colors hairline", on ? "bg-surface shadow-card" : "bg-surface/60 hover:bg-surface")}>
                <span className={cx("grid size-13 place-items-center rounded-full transition-colors", on ? "bg-accent text-on-accent" : "bg-accent-soft text-accent-deep")}><Icon name={SPORTS[s].icon} size={26} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-title">{SPORTS[s].name}</span>
                  <span className="block text-small text-ink-2">{SPORTS[s].tagline}</span>
                </span>
                <motion.span animate={{ scale: on ? 1 : 0.8, opacity: on ? 1 : 0.35 }} className={cx("grid size-7 place-items-center rounded-full", on ? "bg-accent text-on-accent" : "hairline")}>{on ? <Icon name="check" size={18} /> : null}</motion.span>
              </button>
            </Item>
          );
        })}
      </Stagger>
      <div className="flex-1" />
      <div className="mt-8 flex flex-col gap-3">
        <Button size="lg" full onClick={() => go("/signup")} trailing="arrow_forward">Create account</Button>
        <Button size="lg" full variant="secondary" onClick={() => go("/login")}>Log in</Button>
        <InstallButton />
      </div>
    </Page>
  );
}
