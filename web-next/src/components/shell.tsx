import { JoinedToast } from "@/components/joined-toast";
import { motion } from "motion/react";
import { NavLink, Outlet, useLocation } from "react-router";

import { badgeText, useUnread } from "@/lib/unread";
import { isCaptain, useAuth } from "@/lib/auth";
import { useView } from "@/lib/view";

import { Icon, cx } from "./ui";

type Tab = { to: string; label: string; icon: string };
const FOCUSED = [/^\/match\/new\/?$/];

export function Shell() {
  const user = useAuth((s) => s.user);
  const view = useView((s) => s.view);
  const captain = isCaptain(user) && view === "captain";
  const tabs: Tab[] = captain
    ? [{ to: "/", label: "Home", icon: "home" }, { to: "/matches", label: "Matches", icon: "sports_cricket" }, { to: "/teams", label: "Teams", icon: "groups" }, { to: "/players", label: "Leaderboard", icon: "leaderboard" }, { to: "/payments", label: "Money", icon: "payments" }, { to: "/me", label: "Me", icon: "person" }]
    : [{ to: "/", label: "Home", icon: "home" }, { to: "/matches", label: "Matches", icon: "sports_cricket" }, { to: "/players", label: "Leaderboard", icon: "leaderboard" }, { to: "/payments", label: "Money", icon: "payments" }, { to: "/me", label: "Me", icon: "person" }];
  const { pathname } = useLocation();
  // Step-by-step forms carry their own bottom action bar; the tab bar would sit on top of it.
  const focused = FOCUSED.some((re) => re.test(pathname));
  const unread = useUnread();
  return (
    <div className="min-h-dvh paper">
      <div className={cx("mx-auto w-full max-w-[560px] px-4 safe-top", focused ? "pb-4" : "pb-[calc(88px+env(safe-area-inset-bottom))]")}>
        <Outlet />
      </div>
      <JoinedToast show={!focused && tabs.some((t) => t.to === pathname)} />
      {focused ? null : <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex justify-center border-t border-line bg-bg/92 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] sm:border-0 sm:bg-transparent sm:px-3 sm:pb-[max(env(safe-area-inset-bottom),10px)] sm:backdrop-blur-none sm:pointer-events-none">
        <div className="pointer-events-auto flex w-full max-w-[560px] items-stretch px-1 sm:rounded-full sm:bg-surface/90 sm:backdrop-blur-xl sm:hairline sm:shadow-card">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === "/"} className="relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 py-2 text-micro font-semibold text-muted aria-[current=page]:text-accent-deep">
              {({ isActive }) => (
                <>
                  {isActive ? <motion.span layoutId="tab-pill" className="absolute inset-x-2 inset-y-1 rounded-full bg-accent-soft" transition={{ type: "spring", stiffness: 500, damping: 40 }} /> : null}
                  <span className="relative"><Icon name={t.icon} size={24} filled={isActive} />
                    {t.to === "/me" && unread > 0 ? <span aria-label={`${unread} unread notifications`} className="absolute -right-2.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-dot px-1 text-[11px] font-bold leading-none text-white ring-2 ring-surface">{badgeText(unread)}</span> : null}
                  </span>
                  <span className={cx("relative whitespace-nowrap", pathname === t.to && "text-accent-deep")}>{t.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>}
    </div>
  );
}

/** Page header shared by inner screens. */
export function Header({ title, kicker, back, trailing, sub }: { title: string; kicker?: string; back?: boolean; trailing?: React.ReactNode; sub?: string }) {
  return (
    <header className="mb-5 flex items-start gap-3 pt-2">
      {back ? <BackButton /> : null}
      <div className="min-w-0 flex-1">
        {kicker ? <div className="kicker text-muted mb-1">{kicker}</div> : null}
        <h1 className="text-display line-clamp-2">{title}</h1>
        {sub ? <p className="text-small text-ink-2 mt-1">{sub}</p> : null}
      </div>
      {trailing}
    </header>
  );
}

import { useNavigate } from "react-router";
export function BackButton({ to }: { to?: string }) {
  const nav = useNavigate();
  return (
    <button type="button" aria-label="Back" onClick={() => (to ? nav(to) : window.history.length > 1 ? nav(-1) : nav("/"))} className="mt-1 grid size-11 shrink-0 place-items-center rounded-full bg-surface hairline text-ink hover:bg-surface-2">
      <Icon name="arrow_back" size={22} />
    </button>
  );
}
