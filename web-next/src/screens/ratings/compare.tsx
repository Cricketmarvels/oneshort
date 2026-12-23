/** Head-to-head: two players' ratings side by side. /compare?a=<id>&b=<id> (b defaults to me). */
import { toTen } from "@/lib/format";
import type { S } from "@cm/shared";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import { Link, useSearchParams } from "react-router";

import { Notice, Section } from "@/components/account-bits";
import { Reveal } from "@/components/motion";
import { Sparkline } from "@/components/player-bits";
import { score } from "@/components/rating-card";
import { Header } from "@/components/shell";
import { Avatar, Card, Empty, Skeleton, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type PR = S<"PlayerRatingOut">;
const norm = (outOfTen: number | null | undefined) => (outOfTen ?? 0) / 10;
const ten = (v: number) => v.toFixed(1);
const avg = (v: number[]) => (v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0);
const first = (n: string) => n.split(" ")[0] ?? n;

function Radar({ axes, a, b, size = 280 }: { axes: string[]; a: number[]; b: number[]; size?: number }) {
  const reduce = useReducedMotion();
  const c = size / 2;
  const R0 = size / 2 - 40;
  const pt = (i: number, v: number) => { const ang = -Math.PI / 2 + (i * 2 * Math.PI) / axes.length; return [c + Math.cos(ang) * R0 * v, c + Math.sin(ang) * R0 * v] as const; };
  const poly = (vals: number[]) => vals.map((v, i) => pt(i, Math.max(0.05, Math.min(1, v))).join(",")).join(" ");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto w-full max-w-[300px]" role="img" aria-label="Skill comparison radar">
      {[0.25, 0.5, 0.75, 1].map((k) => <polygon key={k} points={axes.map((_, i) => pt(i, k).join(",")).join(" ")} fill="none" stroke="var(--line)" />)}
      {axes.map((ax, i) => {
        const [x, y] = pt(i, 1);
        const [lx, ly] = pt(i, 1.2);
        return (
          <g key={ax}>
            <line x1={c} y1={c} x2={x} y2={y} stroke="var(--line)" />
            <text x={lx} y={ly + 4} fontSize={12} fontWeight={600} fill="var(--ink-2)" textAnchor="middle" style={{ fontFamily: "inherit" }}>{ax}</text>
          </g>
        );
      })}
      <motion.polygon points={poly(b)} fill="var(--ink)" fillOpacity={0.08} stroke="var(--ink)" strokeWidth={1.5}
        initial={reduce ? false : { opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, delay: 0.15 }} style={{ transformOrigin: `${c}px ${c}px` }} />
      <motion.polygon points={poly(a)} fill="var(--accent)" fillOpacity={0.22} stroke="var(--accent)" strokeWidth={2}
        initial={reduce ? false : { opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7 }} style={{ transformOrigin: `${c}px ${c}px` }} />
    </svg>
  );
}

function Bar({ label, a, b, fmt = (v: number) => String(Math.round(v)) }: { label: string; a: number | null; b: number | null; fmt?: (v: number) => string }) {
  const av = a ?? 0;
  const bv = b ?? 0;
  const total = av + bv || 1;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className={cx("text-lead font-semibold tabular", av >= bv ? "text-ink" : "text-muted")}>{a == null ? "—" : fmt(av)}</span>
        <span className="kicker text-muted text-center">{label}</span>
        <span className={cx("text-lead font-semibold tabular", bv > av ? "text-ink" : "text-muted")}>{b == null ? "—" : fmt(bv)}</span>
      </div>
      <div className="flex h-2 gap-[3px] overflow-hidden rounded-full">
        <motion.div className={cx("rounded-full", av >= bv ? "bg-accent" : "bg-line-strong")} initial={{ flexGrow: 0 }} whileInView={{ flexGrow: av / total }} viewport={{ once: true }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} style={{ flexBasis: 0 }} />
        <motion.div className={cx("rounded-full", bv > av ? "bg-ink" : "bg-line")} initial={{ flexGrow: 0 }} whileInView={{ flexGrow: bv / total }} viewport={{ once: true }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} style={{ flexBasis: 0 }} />
      </div>
    </div>
  );
}

function PlayerCard({ p, tone }: { p: PR; tone: "accent" | "ink" }) {
  const rated = p.card.overall != null;
  return (
    <Card className="flex min-w-0 flex-1 flex-col items-center gap-2 p-4 text-center">
      <Link to={`/player/${p.user.id}`} className="flex flex-col items-center gap-2">
        <Avatar src={mediaUrl(p.user.profile_image)} name={p.user.full_name} size={60} />
        <span className="line-clamp-2 text-body font-semibold">{p.user.full_name}</span>
      </Link>
      <span className={cx("text-display leading-none tabular", tone === "accent" ? "text-accent-deep" : "text-ink")}>{score(p.card.overall)}</span>
      <span className={cx("rounded-full px-2.5 py-0.5 text-micro font-semibold", !rated ? "bg-surface-2 text-ink-2" : p.overall.provisional ? "bg-warn-soft text-warn" : "bg-ok-soft text-ok")}>
        {!rated ? "Not rated yet" : p.overall.provisional ? "Provisional" : "Proven"}
      </span>
      {p.trend.length > 1 ? <Sparkline data={p.trend} width={100} height={28} stroke={tone === "accent" ? "var(--accent)" : "var(--ink)"} /> : null}
    </Card>
  );
}

export default function Compare() {
  const [sp] = useSearchParams();
  const me = useAuth((s) => s.user);
  const a = sp.get("a") ?? "";
  const b = sp.get("b") ?? (me && me.id !== a ? me.id : "");
  const q = useQuery({ queryKey: ["compare", a, b], enabled: !!a && !!b, queryFn: () => api<{ a: PR; b: PR }>("/players/compare", { query: { a, b } }) });

  if (!a || !b) return <div><Header back kicker="Ratings" title="Compare" /><Empty icon="swap_horiz" title="Pick two players" body="Open a player's profile and choose Compare." /></div>;

  return (
    <div>
      <Header back kicker="Head to head" title="Compare" />
      {q.isPending ? <div className="space-y-4"><div className="flex gap-3"><Skeleton className="h-52 flex-1" /><Skeleton className="h-52 flex-1" /></div><Skeleton className="h-72" /></div>
        : q.isError ? <Notice tone="bad" role="alert">{errorText(q.error)}</Notice> : (() => {
          const { a: pa, b: pb } = q.data;
          const radar = (p: PR) => [norm(p.card.batting), norm(p.card.bowling), norm(p.card.fielding), p.impact.matches ? norm(toTen(p.impact.rating)) : 0, p.consistency ?? 0.3, Math.min(1, p.verified_matches / 30)];
          return (
            <div className="space-y-8">
              <Reveal>
                <div className="flex items-stretch gap-3">
                  <PlayerCard p={pa} tone="accent" />
                  <span className="self-center text-title italic text-muted">vs</span>
                  <PlayerCard p={pb} tone="ink" />
                </div>
              </Reveal>
              <Section kicker="Shape" title="Strengths">
                <Card className="space-y-3">
                  <Radar axes={["Batting", "Bowling", "Fielding", "Impact", "Consistency", "Experience"]} a={radar(pa)} b={radar(pb)} />
                  <div className="flex justify-center gap-5 text-small font-semibold">
                    <span className="inline-flex items-center gap-1.5 text-accent-deep"><span className="size-3 rounded-sm bg-accent" />{first(pa.user.full_name)}</span>
                    <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-ink" />{first(pb.user.full_name)}</span>
                  </div>
                </Card>
              </Section>
              <Section kicker="Numbers" title="Head to head">
                <Card className="space-y-5">
                  <Bar label="Overall" a={pa.card.overall} b={pb.card.overall} fmt={ten} />
                  <Bar label="Batting" a={pa.card.batting} b={pb.card.batting} fmt={ten} />
                  <Bar label="Bowling" a={pa.card.bowling} b={pb.card.bowling} fmt={ten} />
                  <Bar label="Fielding" a={pa.card.fielding} b={pb.card.fielding} fmt={ten} />
                  <Bar label="Recent form" a={pa.recent_form.length ? avg(pa.recent_form) * 100 : null} b={pb.recent_form.length ? avg(pb.recent_form) * 100 : null} />
                  <Bar label="Consistency" a={pa.consistency != null ? pa.consistency * 100 : null} b={pb.consistency != null ? pb.consistency * 100 : null} />
                  <Bar label="Verified matches" a={pa.verified_matches} b={pb.verified_matches} />
                  <Bar label="Runs" a={pa.career.runs ?? 0} b={pb.career.runs ?? 0} />
                  <Bar label="Wickets" a={pa.career.wickets ?? 0} b={pb.career.wickets ?? 0} />
                </Card>
              </Section>
              <p className="text-small text-ink-2">Ratings with low confidence can move a lot. Compare confidence before drawing conclusions. <Link to="/about-ratings" className="text-accent-deep underline">How ratings work</Link></p>
            </div>
          );
        })()}
    </div>
  );
}
