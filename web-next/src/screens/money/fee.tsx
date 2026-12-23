/**
 * Split a match fee. Works for pickup matches (ledger = match id) and team-vs-team matches (ledger = this team's
 * fee side, opened from the match centre: /fee?fixture=…&team=…). OneShort only records who has paid: money goes
 * directly to the captain (cash/UPI); no payment is processed here.
 *
 * Route: /fee?ledger=<match or side id>&title=…   or   /fee?fixture=<id>&team=<id>
 */
import { formatPaise, rupeesToPaise, type S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";

import { CountUp, Page, Reveal } from "@/components/motion";
import { Badge, breakdown, CATS, Check, ErrorBox, matchPerson, METHODS, Money, Note, parseDuesList, Row, Section, ShareBox, Sheet, Prompt, STATUS, UPI_RE, type Person } from "@/components/money-bits";
import { Header } from "@/components/shell";
import { Avatar, Button, Card, Chip, Empty, Field, Icon, Kicker, Muted, Segmented, Skeleton, TextArea, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ago, when } from "@/lib/format";

type Expense = S<"ExpenseOut">;
type Settlement = S<"SettlementOut">;
type Dashboard = S<"CaptainDashboardOut">;
type Side = S<"FeeSideOut">;
type Record_ = S<"PaymentRecordOut">;
type Due = S<"PreviousDueOut">;
type Other = { name: string; amount_paise: number; note: string | null };
type Extra = { key: string; name: string; user_id?: string; guest_id?: string };
type Manual = { player_id?: string; name?: string; amount_paise: number; note: string | null };
type WhoPays = { ticked?: string[]; extras: Extra[]; carry: string[]; manual: Manual[]; others: Other[]; waived: string[]; custom: { player_id: string; amount_paise: number }[] };
/** A different fee typed for one person, in rupees as typed: "" = equal share, "0" = waived, "250" = pays ₹250. */
type Fees = Record<string, string>;
const feeOf = (typed: string | undefined): number | null => { const t = (typed ?? "").trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : null; };
/** One earlier balance from the pasted list. key = who in this split it lands on; null = not playing this match. */
type Outside = { id: string; name: string; key: string | null; amountPaise: number; note: string; check: boolean; raw: string };

const norm = (n: string) => n.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
const shortDay = (iso?: string | null) => (iso ? when(iso, { day: "numeric", month: "short" }) : "");
const extrasOf = (st?: Settlement): Extra[] => (st?.lines ?? []).filter((l) => l.added).map((l) => (
  l.guest ? { key: l.player.id, name: l.player.full_name, guest_id: l.player.id } : { key: l.player.id, name: l.player.full_name, user_id: l.player.id }));

export default function SplitFee() {
  const [sp] = useSearchParams();
  const p = { ledger: sp.get("ledger") ?? undefined, fixture: sp.get("fixture") ?? undefined, team: sp.get("team") ?? undefined, title: sp.get("title") ?? undefined };
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  // A ledger id is either a pickup match or a team-vs-team fee side; work out which.
  const match = useQuery({ queryKey: ["match", p.ledger], enabled: !!p.ledger, retry: false, queryFn: () => api<S<"MatchOut">>(`/matches/${p.ledger}`) });
  const isSide = !!p.fixture || (!!p.ledger && match.isError);
  const side = useQuery({
    queryKey: ["fee-side", p.fixture ?? p.ledger, p.team], enabled: isSide,
    queryFn: () => (p.fixture ? api<Side>(`/fixtures/${p.fixture}/fees/${p.team}`, { method: "POST", body: {} }) : api<Side>(`/fees/${p.ledger}`)),
  });
  const ledger = p.ledger ?? side.data?.id;
  const expenses = useQuery({ queryKey: ["fee", ledger, "expenses"], enabled: !!ledger, staleTime: 0, queryFn: () => api<Expense[]>(`/matches/${ledger}/expenses`) });
  const versions = useQuery({ queryKey: ["fee", ledger, "settlements"], enabled: !!ledger, staleTime: 0, queryFn: () => api<Settlement[]>(`/matches/${ledger}/settlements`) });
  const published = versions.data?.find((v) => v.settlement_status === "published");
  const draft = versions.data?.find((v) => v.settlement_status === "draft");
  const dash = useQuery({ queryKey: ["fee", published?.id, "dash"], enabled: !!published, queryFn: () => api<Dashboard>(`/settlements/${published!.id}/payments`) });
  const manager = isSide ? !!side.data?.can_manage : match.data?.viewer_relation === "manager";
  const title = p.title ?? side.data?.title ?? match.data?.title ?? "Match fee";
  const start = side.data?.start_at ?? match.data?.start_at;
  const venue = match.data?.venue?.name ?? undefined;
  const reload = () => { for (const k of [["fee", ledger], ["fee-side", p.fixture ?? p.ledger], ["payments"], ["spend"], ["fee", published?.id], ["fees-to-collect"], ["dashboard"]]) void qc.invalidateQueries({ queryKey: k }); };

  if (!p.ledger && !p.fixture) return <Frame title="Match fee"><Empty icon="receipt_long" title="No match chosen" body="Open a match and tap its fee to split or pay it." /></Frame>;
  if (side.isError) return <Frame title={title}><ErrorBox error={side.error} /></Frame>;
  if (!ledger || (p.ledger && match.isPending) || (isSide && side.isPending) || expenses.isPending || versions.isPending) {
    return <Frame title={title}><div className="flex flex-col gap-3"><Skeleton className="h-40" /><Skeleton className="h-24" /><Skeleton className="h-48" /></div></Frame>;
  }
  if (expenses.isError) return <Frame title={title}><ErrorBox error={expenses.error} onRetry={reload} /></Frame>;

  const total = (expenses.data ?? []).reduce((a, e) => a + e.amount_paise, 0);
  return (
    <Frame title={title} start={start} venue={venue}>
      <Summary total={dash.data?.total_paise ?? total} collected={dash.data?.collected_paise ?? 0} outstanding={dash.data?.outstanding_paise ?? 0}
        perHead={(published ?? draft)?.individual_contribution_paise} payers={(published ?? draft)?.eligible_players} state={published ? "published" : draft ? "draft" : "none"}
        records={dash.data?.records} me={user?.id} />
      {manager ? (
        <Manager ledger={ledger} side={side.data} expenses={expenses.data ?? []} draft={draft} published={published} dash={dash.data} onChange={reload} syncing={versions.isFetching || expenses.isFetching} />
      ) : published && dash.data ? (
        <PlayerView dash={dash.data} me={user?.id} onChange={reload} />
      ) : (
        <Empty icon="account_balance_wallet" title="No fee published yet" body="Your captain hasn't shared the match fee split. You'll be notified when they do." />
      )}
      <Muted>OneShort doesn't process payments. Pay your captain directly by cash or UPI; they mark it paid here. Never share a UPI PIN.</Muted>
    </Frame>
  );
}

/** Page chrome: both teams face to face for a team-vs-team match, else the match title. */
function Frame({ title, children, start, venue }: { title: string; children: ReactNode; start?: string; venue?: string }) {
  const [a, b] = title.includes(" vs ") ? title.split(" vs ") : [null, null];
  return (
    <Page className="flex flex-col gap-7 pb-8">
      <Header title="Match expenses" back kicker="Fee" />
      {a && b ? (
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex items-start justify-center gap-3">
            <Crest name={a} /><span className="pt-6 text-lead text-muted">vs</span><Crest name={b} />
          </div>
          {start ? <p className="text-body font-semibold">{when(start, { weekday: "short", day: "numeric", month: "short" })} · {when(start, { hour: "numeric", minute: "2-digit" })}</p> : null}
          {venue ? <Muted>{venue}</Muted> : null}
        </div>
      ) : (
        <div>
          <h2 className="text-display">{title}</h2>
          {start ? <Muted className="mt-1">{when(start)}{venue ? ` · ${venue}` : ""}</Muted> : null}
        </div>
      )}
      {children}
    </Page>
  );
}

function Crest({ name }: { name: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <div className="flex w-36 flex-col items-center gap-2">
      <span className="grid size-[70px] place-items-center rounded-[22px] bg-accent text-on-accent shadow-card text-title">{initials}</span>
      <span className="text-body font-semibold leading-tight line-clamp-2">{name}</span>
    </div>
  );
}

function Summary({ total, collected, outstanding, perHead, payers, state, records, me }: { total: number; collected: number; outstanding: number; perHead?: number; payers?: number; state: "none" | "draft" | "published"; records?: Record_[]; me?: string }) {
  const mine = records?.find((r) => r.player.id === me);
  const people = records ?? [];
  return (
    <div className="flex flex-col gap-4">
      <Reveal>
        <div className="flex flex-col items-center gap-1.5 rounded-card bg-accent-soft px-5 py-6 text-center">
          <Kicker className="text-accent-deep">Total match cost</Kicker>
          <CountUp value={total} format={(n) => formatPaise(Math.round(n))} className="text-hero tabular text-ink" />
          <Badge tone={state === "published" ? "ok" : state === "draft" ? "warn" : "neutral"}>
            {state === "published" ? `Shared · ${formatPaise(collected)} collected · ${formatPaise(outstanding)} to go` : state === "draft" ? "Draft — not shared yet" : "Not split yet"}
          </Badge>
        </div>
      </Reveal>
      {people.length || payers ? (
        <div className="flex items-center gap-3">
          <div className="flex items-center">
            {people.slice(0, 5).map((r, i) => <span key={r.id} className={cx("rounded-full ring-[3px] ring-bg", i > 0 && "-ml-2")}><Avatar src={mediaUrl(r.player.profile_image)} name={r.player.full_name} size={40} /></span>)}
            {people.length > 5 ? <span className="-ml-2 grid size-10 place-items-center rounded-full bg-surface-2 text-micro font-semibold text-muted ring-[3px] ring-bg">+{people.length - 5}</span> : null}
          </div>
          <span className="text-body font-semibold">{people.length || payers} participants</span>
        </div>
      ) : null}
      {mine || perHead ? (
        <Card className="flex items-center justify-between gap-3">
          <div>
            <Muted>{mine ? "Your share" : "Share per player"}</Muted>
            <Money paise={mine?.amount_paise ?? perHead ?? 0} className="text-display" />
          </div>
          {mine ? <Badge tone={STATUS[mine.status]?.[0] ?? "neutral"}>{STATUS[mine.status]?.[1] ?? mine.status}</Badge> : null}
        </Card>
      ) : null}
      {mine?.status === "paid" ? <Muted>Marked paid by {mine.captain.full_name}. This is a manual record — OneShort doesn't process or verify payments.</Muted> : null}
    </div>
  );
}

// ---------------------------------------------------------------- captain
function Manager({ ledger, side, expenses, draft, published, dash, onChange, syncing }: { ledger: string; side?: Side; expenses: Expense[]; draft?: Settlement; published?: Settlement; dash?: Dashboard; onChange: () => void; syncing: boolean }) {
  const [tab, setTab] = useState<"setup" | "collect">(published ? "collect" : "setup");
  const base = draft ?? published;
  // Pickup match: the squad comes from the roster and the captain ticks who shares the fee.
  const roster = useQuery({ queryKey: ["roster", ledger], enabled: !side, staleTime: 0, queryFn: () => api<S<"RosterOut">>(`/matches/${ledger}/roster`) });
  const squad = useMemo(() => roster.data?.active ?? [], [roster.data]);
  const defaultTicked = squad.filter((e) => !base || base.lines.some((l) => l.player.id === e.player.id)).map((e) => e.player.id);
  const [ticked, setTicked] = useState<string[] | null>(null);
  // Players added by hand come from the saved split until the captain changes them here. (Held as state they
  // went stale when the split loaded after this screen did: the guests vanished from the next calculation and
  // everyone else's share went up.)
  const [extraEdit, setExtras] = useState<Extra[] | null>(null);
  const extras = extraEdit ?? extrasOf(base);
  const qc = useQueryClient();
  const resetEdits = () => { setChanged(false); setTicked(null); setCarry(null); setOutside(null); setFees(null); setExtras(null); };
  const [changed, setChanged] = useState(false);
  const [adding, setAdding] = useState(false);
  const picked = ticked ?? defaultTicked;
  // Earlier unpaid fees of this team, for players in this split. The captain ticks which to add here.
  const dues = useQuery({ queryKey: ["fee", ledger, "dues"], staleTime: 0, queryFn: () => api<Due[]>(`/matches/${ledger}/previous-dues`) });
  const [carry, setCarry] = useState<string[] | null>(null);
  const inSplit = new Set([...(side ? side.members.filter((m) => m.in_squad).map((m) => m.user.id) : picked), ...extras.flatMap((x) => (x.user_id ? [x.user_id] : []))]);
  const guestNames = new Set(extras.filter((x) => !x.user_id).map((x) => norm(x.name)));
  const isHere = (d: Due) => (d.guest ? guestNames.has(norm(d.name)) : inSplit.has(d.player_id));
  const allDues = dues.data ?? [];
  const chosen = carry ?? (base?.lines ?? []).flatMap((l) => (l.carried ?? []).map((c) => c.record_id));
  const carryIds = allDues.filter(isHere).flatMap((d) => d.items.map((i) => i.record_id)).filter((id) => chosen.includes(id));
  // Dues kept outside OneShort (a pasted WhatsApp list): matched to people in this split, advances negative.
  const people: Person[] = [
    ...(side ? side.members.filter((m) => m.in_squad).map((m) => ({ key: m.user.id, name: m.user.full_name }))
      : squad.filter((e) => picked.includes(e.player.id)).map((e) => ({ key: e.player.id, name: e.player.full_name }))),
    ...extras.map((x) => ({ key: x.user_id ?? x.guest_id ?? `name:${x.name}`, name: x.name })),
  ];
  const [outside, setOutside] = useState<Outside[] | null>(null);
  // A fresh match starts from the people still owing after the team's last split, so the list is never lost.
  const rolled = useQuery({ queryKey: ["fee", ledger, "outside-dues"], enabled: !base, queryFn: () => api<Other[]>(`/matches/${ledger}/outside-dues`) });
  const outsideRows: Outside[] = outside ?? (base
    ? [...base.lines.filter((l) => l.prior_paise).map((l) => ({ id: l.player.id, name: l.player.full_name, key: l.player.id, amountPaise: l.prior_paise ?? 0, note: l.prior_note ?? "", check: false, raw: "" })),
      ...(base.other_dues ?? []).map((o, i) => ({ id: `other-${i}`, name: o.name, key: null, amountPaise: o.amount_paise, note: o.note ?? "", check: false, raw: "" }))]
    : (rolled.data ?? []).map((o, i) => ({ id: `rolled-${i}`, name: o.name, key: null, amountPaise: o.amount_paise, note: o.note ?? "", check: false, raw: "" })));
  const editOutside = (rows: Outside[]) => { setOutside(rows); setChanged(true); };
  const [upiFromList, setUpiFromList] = useState<string | null>(null);
  const live = new Set(people.map((x) => x.key));
  const playing = outsideRows.filter((r) => r.key && live.has(r.key) && r.amountPaise);
  const manual: Manual[] = playing.map((r) => (
    r.key!.startsWith("name:") ? { name: r.key!.slice(5), amount_paise: r.amountPaise, note: r.note || null } : { player_id: r.key!, amount_paise: r.amountPaise, note: r.note || null }));
  // Everyone else on the list (not in this match, or unticked since) is kept: listed in the message, charged nowhere.
  const others: Other[] = outsideRows.filter((r) => !playing.includes(r) && r.amountPaise).map((r) => ({ name: r.name, amount_paise: r.amountPaise, note: r.note || null }));
  // A different fee for someone: waived (0) or their own amount; everyone else shares what is left equally.
  const savedFees: Fees = Object.fromEntries((base?.lines ?? []).filter((l) => l.contribution_type === "payee" && (l.exempt || l.adjusted)).map((l) => [l.player.id, l.exempt ? "0" : String((l.share_paise ?? 0) / 100)]));
  const [fees, setFees] = useState<Fees | null>(null);
  const feeMap = fees ?? savedFees;
  const free = new Set(side ? side.members.filter((m) => m.contribution_type === "non_payee").map((m) => m.user.id) : squad.filter((e) => e.contribution_type === "non_payee").map((e) => e.player.id));
  const priced = people.filter((x) => !x.key.startsWith("name:") && !free.has(x.key)).flatMap((x) => { const n = feeOf(feeMap[x.key]); return n === null ? [] : [{ id: x.key, rupees: n }]; });
  const waived = priced.filter((x) => x.rupees === 0).map((x) => x.id);
  const custom = priced.filter((x) => x.rupees > 0).map((x) => ({ player_id: x.id, amount_paise: rupeesToPaise(String(x.rupees)) }));
  const who: WhoPays = { ticked: side ? undefined : picked, extras, carry: carryIds, manual, others, waived, custom };
  const toggleCarry = (ids: string[], on: boolean) => { setCarry(on ? [...new Set([...chosen, ...ids])] : chosen.filter((id) => !ids.includes(id))); setChanged(true); };
  const step = (n: number) => n + (side ? 1 : 0);
  const duesStep = allDues.length ? 1 : 0;
  return (
    <div className="flex flex-col gap-7">
      <Segmented label="Fee" value={tab} onChange={setTab} options={[{ value: "setup", label: published ? "Revise split" : "Set up split", icon: "tune" }, { value: "collect", label: "Collect payments", icon: "payments" }]} />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3 }} className="flex flex-col gap-7">
          {tab === "setup" ? (
            <>
              <Expenses ledger={ledger} expenses={expenses} onChange={onChange} />
              {side ? <Squad key={side.members.map((m) => `${m.user.id}${m.in_squad}${m.contribution_type}`).join()} side={side} onChange={onChange} /> : null}
              <Players step={step(2)} adding={adding} setAdding={setAdding} squad={side ? null : squad} loading={!side && roster.isPending} ticked={picked} extras={extras}
                onTick={(id) => { setTicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]); setChanged(true); }}
                onAll={(on) => { setTicked(on ? squad.map((e) => e.player.id) : []); setChanged(true); }}
                onAdd={(x) => { setExtras([...extras, x]); setChanged(true); }}
                onRemove={(key) => { setExtras(extras.filter((x) => x.key !== key)); setChanged(true); }} />
              <CustomFees people={people} free={free} fees={feeMap} equalPaise={base?.individual_contribution_paise}
                onFee={(key, typed) => { setFees({ ...feeMap, [key]: typed }); setChanged(true); }} />
              {allDues.length ? <PreviousDues step={step(3)} here={allDues.filter(isHere)} away={allDues.filter((d) => !isHere(d))} chosen={carryIds} onToggle={toggleCarry} /> : null}
              <OutsideDues step={step(3) + duesStep} people={people} rows={outsideRows} onRows={editOutside} onUpi={setUpiFromList}
                onAddGuest={(name) => { setExtras([...extras, { key: `guest-${name.toLowerCase()}`, name }]); setChanged(true); return `name:${name}`; }} />
              <Split syncing={syncing || roster.isFetching} step={step(4) + duesStep} upiFromList={upiFromList} ledger={ledger} draft={draft} published={published} hasExpenses={expenses.length > 0} who={who} changed={changed} onAddPlayer={() => setAdding(true)}
                onCalculated={(st) => {
                  // the saved split is the source of truth from here: put it in place before dropping the edits
                  qc.setQueryData<Settlement[]>(["fee", ledger, "settlements"], (old) => [st, ...(old ?? []).filter((v) => v.id !== st.id)]);
                  resetEdits();
                }}
                onStatusQuo={(st) => {
                  qc.setQueryData<Settlement[]>(["fee", ledger, "settlements"], (old) => [st, ...(old ?? []).filter((v) => v.id !== st.id && v.settlement_status !== "draft")]);
                  resetEdits();
                }}
                onChange={onChange} onPublished={() => setTab("collect")} />
            </>
          ) : dash ? <Collect dash={dash} ledger={ledger} onChange={onChange} /> : (
            <Empty icon="account_balance_wallet" title="Nothing to collect yet" body="Publish the split first. Every paying player is notified with their amount and your payment instructions." action={<Button variant="secondary" onClick={() => setTab("setup")}>Set up the split</Button>} />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Expenses({ ledger, expenses, onChange }: { ledger: string; expenses: Expense[]; onChange: () => void }) {
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [cat, setCat] = useState<S<"ExpenseCategory">>("ground");
  const [err, setErr] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => api(`/matches/${ledger}/expenses`, { method: "POST", body: { label: label || CATS.find((c) => c.v === cat)!.l, category: cat, amount_paise: rupeesToPaise(amount) } }),
    onSuccess: () => { setLabel(""); setAmount(""); setErr(null); onChange(); },
    onError: (e) => setErr(errorText(e)),
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`/matches/${ledger}/expenses/${id}`, { method: "DELETE" }), onSuccess: onChange, onError: (e) => setErr(errorText(e)) });
  const valid = rupeesToPaise(amount) > 0;
  const total = expenses.reduce((a, e) => a + e.amount_paise, 0);
  return (
    <Section title="1 · Expenses" action={expenses.length ? <Money paise={total} className="text-lead" /> : undefined}>
      <Card className="py-2">
        {expenses.length ? expenses.map((e, i) => (
          <Row key={e.id} first={i === 0}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-body font-semibold">{e.label}</p>
              <Muted>{CATS.find((c) => c.v === e.category)?.l ?? e.category}</Muted>
            </div>
            <Money paise={e.amount_paise} />
            <button type="button" aria-label={`Remove ${e.label}`} onClick={() => remove.mutate(e.id)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="delete" size={20} /></button>
          </Row>
        )) : <Muted className="py-2">No expenses yet. Add the ground booking, balls, umpire and so on.</Muted>}
      </Card>
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-1.5">{CATS.map((c) => <Chip key={c.v} on={cat === c.v} onClick={() => setCat(c.v)}>{c.l}</Chip>)}</div>
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <Field label="Description (optional)" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={CATS.find((c) => c.v === cat)!.l} maxLength={60} />
          <Field label="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="3000" onKeyDown={(e) => { if (e.key === "Enter" && valid) add.mutate(); }} />
        </div>
        <Button size="sm" variant="secondary" icon="add" disabled={!valid} loading={add.isPending} onClick={() => add.mutate()}>Add expense</Button>
        <Note text={err} tone="bad" />
      </Card>
    </Section>
  );
}

function Squad({ side, onChange }: { side: Side; onChange: () => void }) {
  type St = "pays" | "free" | "out";
  const initial = useMemo(() => Object.fromEntries(side.members.map((m) => [m.user.id, (m.in_squad ? (m.contribution_type === "non_payee" ? "free" : "pays") : "out") as St])), [side]);
  const [state, setState] = useState<Record<string, St>>(initial);
  const [err, setErr] = useState<string | null>(null);
  const dirty = side.members.some((m) => state[m.user.id] !== initial[m.user.id]);
  const save = useMutation({
    mutationFn: () => api(`/fees/${side.id}/squad`, { method: "PUT", body: {
      player_ids: Object.entries(state).filter(([, v]) => v !== "out").map(([k]) => k),
      non_payee_ids: Object.entries(state).filter(([, v]) => v === "free").map(([k]) => k),
    } }),
    onSuccess: onChange, onError: (e) => setErr(errorText(e)),
  });
  const payers = Object.values(state).filter((v) => v === "pays").length;
  return (
    <Section title="2 · Who shares the fee" hint={`${side.team_name} pays its own share. Pick the players splitting it; mark anyone playing for free.`}>
      <Card className="py-2">
        {side.members.map((m, i) => (
          <Row key={m.user.id} first={i === 0}>
            <Avatar src={mediaUrl(m.user.profile_image)} name={m.user.full_name} size={34} />
            <span className="min-w-0 flex-1 truncate text-body font-semibold">{m.user.full_name}</span>
            <div className="flex gap-1">
              {(["pays", "free", "out"] as const).map((v) => <Chip key={v} on={state[m.user.id] === v} onClick={() => setState({ ...state, [m.user.id]: v })}>{{ pays: "Pays", free: "Free", out: "Out" }[v]}</Chip>)}
            </div>
          </Row>
        ))}
      </Card>
      {dirty ? <Button size="sm" disabled={!payers} loading={save.isPending} onClick={() => save.mutate()}>Save squad · {payers} paying</Button> : null}
      <Note text={err} tone="bad" />
    </Section>
  );
}

type Hit = { id: string; name: string; area: string | null; city: string | null; image: string | null };

/** Who shares the fee: tick squad players, and add anyone who turned up last minute (by name, or found on OneShort). */
function Players({ step, adding, setAdding, squad, loading, ticked, extras, onTick, onAll, onAdd, onRemove }: {
  step: number; adding: boolean; setAdding: (v: boolean) => void; squad: S<"RosterEntryOut">[] | null; loading: boolean; ticked: string[]; extras: Extra[];
  onTick: (id: string) => void; onAll: (on: boolean) => void; onAdd: (x: Extra) => void; onRemove: (key: string) => void;
}) {
  const [q, setQ] = useState("");
  const typed = q.trim();
  const taken = new Set([...(squad ?? []).map((e) => e.player.id), ...extras.map((x) => x.user_id ?? x.key)]);
  const search = useQuery({
    queryKey: ["fee-player-search", typed], enabled: adding && typed.length >= 2, staleTime: 30_000,
    queryFn: () => api<{ players: Hit[] }>("/search", { query: { q: typed, types: "players", limit: 6 } }),
  });
  const hits = (search.data?.players ?? []).filter((h) => !taken.has(h.id));
  const add = (x: Omit<Extra, "key">) => { onAdd({ ...x, key: x.user_id ?? `guest-${x.name.toLowerCase()}` }); setQ(""); };
  const guestTaken = extras.some((x) => x.name.toLowerCase() === typed.toLowerCase());
  const count = ticked.length + extras.length;
  const allOn = !!squad?.length && squad.every((e) => ticked.includes(e.player.id));
  return (
    <Section title={`${step} · Who's paying (${count})`} hint={squad ? "Untick anyone who didn't play. Add last-minute players below." : "Add anyone outside the squad who should share the fee."}>
      {squad ? (
        <Card className="py-2">
          {loading ? <div className="flex flex-col gap-2 py-2"><Skeleton className="h-10" /><Skeleton className="h-10" /></div> : !squad.length ? <Muted className="py-2">Nobody is in the squad yet. Add players below.</Muted> : (
            <>
              <Row first onClick={() => onAll(!allOn)} checked={allOn} label={allOn ? "Untick all" : "Tick all"}>
                <Check on={allOn} /><span className="text-small font-semibold text-ink-2">{allOn ? "Untick all" : "Tick all"} · {ticked.length}/{squad.length} from the squad</span>
              </Row>
              {squad.map((e) => {
                const on = ticked.includes(e.player.id);
                return (
                  <Row key={e.player.id} onClick={() => onTick(e.player.id)} checked={on} label={e.player.full_name} className={cx(!on && "opacity-55")}>
                    <Check on={on} />
                    <Avatar src={mediaUrl(e.player.profile_image)} name={e.player.full_name} size={30} />
                    <span className="min-w-0 flex-1 truncate text-body font-semibold">{e.player.full_name}{e.is_captain ? " (C)" : ""}</span>
                    {e.contribution_type === "non_payee" ? <Badge tone="neutral">Plays free</Badge> : null}
                  </Row>
                );
              })}
            </>
          )}
        </Card>
      ) : null}
      {extras.length ? (
        <Card className="py-2">
          <Kicker className="pb-1 pt-1">Added for this match</Kicker>
          {extras.map((x) => (
            <Row key={x.key}>
              <Check on />
              <Avatar name={x.name} size={30} />
              <span className="min-w-0 flex-1 truncate text-body font-semibold">{x.name}</span>
              <Badge tone="info">{x.user_id ? "On OneShort" : "Guest"}</Badge>
              <button type="button" aria-label={`Remove ${x.name}`} onClick={() => onRemove(x.key)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="close" size={20} /></button>
            </Row>
          ))}
        </Card>
      ) : null}
      {!adding ? (
        <Button variant="secondary" size="sm" icon="person_add" onClick={() => setAdding(true)}>Add player</Button>
      ) : (
        <Card className="flex flex-col gap-3">
          <Field label="Player name" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name, e.g. Anshul" maxLength={80} autoFocus
            onKeyDown={(e) => { if (e.key === "Enter" && typed.length >= 2 && !guestTaken) add({ name: typed }); }} />
          {typed.length >= 2 ? (
            <div className="flex flex-col gap-3">
              <Button size="sm" disabled={guestTaken} icon="person_add" onClick={() => add({ name: typed })}>{guestTaken ? `${typed} is already added` : `Add “${typed}”`}</Button>
              <Muted>Not on OneShort? That's fine: they're added by name and you mark their payment yourself.</Muted>
              {hits.length ? <Kicker>Or pick them on OneShort</Kicker> : search.isFetching ? <Muted>Checking OneShort…</Muted> : null}
              <div>
                {hits.map((h) => (
                  <Row key={h.id} onClick={() => add({ name: h.name, user_id: h.id })} label={`Add ${h.name}`}>
                    <Avatar src={mediaUrl(h.image)} name={h.name} size={30} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold">{h.name}</span>
                      {h.area || h.city ? <Muted className="truncate">{[h.area, h.city].filter(Boolean).join(", ")}</Muted> : null}
                    </span>
                    <Icon name="add" size={20} className="text-accent-deep" />
                  </Row>
                ))}
              </div>
            </div>
          ) : <Muted>Type at least 2 letters.</Muted>}
          <Button variant="ghost" size="sm" onClick={() => { setAdding(false); setQ(""); }}>Done</Button>
        </Card>
      )}
    </Section>
  );
}

/** Waive one person's fee or give them their own amount before the split; the others share the rest equally. */
function CustomFees({ people, free, fees, equalPaise, onFee }: { people: Person[]; free: Set<string>; fees: Fees; equalPaise?: number; onFee: (key: string, typed: string) => void }) {
  const set = people.filter((x) => feeOf(fees[x.key]) !== null && !free.has(x.key)).length;
  const [open, setOpen] = useState(set > 0);
  if (!people.length) return null;
  if (!open) return <Button variant="secondary" size="sm" icon="price_change" className="self-start" onClick={() => setOpen(true)}>Waive or change someone's fee</Button>;
  return (
    <Card className="py-3">
      <div className="flex items-center pb-1"><Kicker className="flex-1">A different fee for someone{set ? ` (${set})` : ""}</Kicker>
        <button type="button" aria-label="Hide different fees" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="expand_less" size={22} /></button></div>
      <Muted className="pb-2">Leave blank for the equal share{equalPaise ? ` (now ${formatPaise(equalPaise)})` : ""}. Type 0 to waive the fee, or an amount such as 250. The others share what is left.</Muted>
      {people.map((x, i) => {
        const typed = fees[x.key] ?? "";
        const n = feeOf(typed);
        const bad = typed.trim() !== "" && n === null;
        const unsaved = x.key.startsWith("name:"); // a guest added a moment ago; gets an id when the split saves
        return (
          <Row key={x.key} first={i === 0}>
            <Avatar name={x.name} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-semibold">{x.name}</span>
              {free.has(x.key) ? null : bad ? <span className="block text-small text-bad">Type a number, e.g. 250</span>
                : n === 0 ? <span className="block text-small text-ink-2">Fee waived</span> : n ? <span className="block text-small text-ink-2">Pays {formatPaise(rupeesToPaise(String(n)))}</span> : null}
            </span>
            {free.has(x.key) ? <Badge tone="neutral">Plays free</Badge> : (
              <label className={cx("flex h-11 w-28 items-center gap-1 rounded-xl bg-surface-2 px-3 hairline focus-within:ring-2 focus-within:ring-accent", unsaved && "opacity-50")}>
                <span className="text-body text-muted">₹</span>
                <input aria-label={`Fee for ${x.name}`} value={typed} disabled={unsaved} inputMode="decimal" placeholder="Equal" maxLength={8}
                  onChange={(e) => onFee(x.key, e.target.value.replace(/[^0-9.]/g, ""))}
                  className="w-full min-w-0 bg-transparent text-right text-body font-semibold outline-none placeholder:font-normal placeholder:text-muted" />
              </label>
            )}
          </Row>
        );
      })}
    </Card>
  );
}

/** Earlier unpaid fees of players in this split; ticking adds the old amount to what they pay now. */
function PreviousDues({ step, here, away, chosen, onToggle }: { step: number; here: Due[]; away: Due[]; chosen: string[]; onToggle: (ids: string[], on: boolean) => void }) {
  const ids = (d: Due) => d.items.map((i) => i.record_id);
  const allIds = here.flatMap(ids);
  const allOn = allIds.length > 0 && allIds.every((id) => chosen.includes(id));
  const added = here.filter((d) => ids(d).every((id) => chosen.includes(id))).reduce((a, d) => a + d.total_paise, 0);
  return (
    <Section title={`${step} · Earlier unpaid fees`} hint={here.length ? "These players still owe from earlier matches. Tick to add it to what they pay for this match." : "Nobody in this split owes from earlier matches."}>
      {here.length ? (
        <Card className="py-2">
          <Row first onClick={() => onToggle(allIds, !allOn)} checked={allOn} label={allOn ? "Remove all" : "Add all"}>
            <Check on={allOn} /><span className="flex-1 text-small font-semibold text-ink-2">{allOn ? "Remove all" : "Add all to this match fee"}</span>
            {added ? <span className="text-small font-semibold text-warn">+{formatPaise(added)}</span> : null}
          </Row>
          {here.map((d) => {
            const on = ids(d).every((id) => chosen.includes(id));
            return (
              <Row key={d.player_id} onClick={() => onToggle(ids(d), !on)} checked={on} label={`${d.name} owes ${formatPaise(d.total_paise)}`}>
                <Check on={on} />
                <Avatar name={d.name} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{d.name}{d.guest ? " · Guest" : ""}</span>
                  {d.items.map((i) => <Muted key={i.record_id} className="line-clamp-2">{formatPaise(i.amount_paise)} · {i.match_title}{i.match_start_at ? ` (${shortDay(i.match_start_at)})` : ""}</Muted>)}
                </span>
                <Money paise={d.total_paise} />
              </Row>
            );
          })}
        </Card>
      ) : null}
      {away.length ? <Muted>Also unpaid, not in this split: {away.slice(0, 6).map((d) => `${d.name} ${formatPaise(d.total_paise)}`).join(", ")}{away.length > 6 ? ` and ${away.length - 6} more` : ""}. Remind them from their old match.</Muted> : null}
    </Section>
  );
}

/**
 * Dues kept outside OneShort: paste the WhatsApp list of pending fees. Each line is matched to a player in this
 * split; what they owe is added to their fee here, an advance is taken off. Everyone else on the list is kept as
 * "not playing this match": shown in the group message under their own heading, charged nowhere, and carried to
 * the team's next split.
 */
function OutsideDues({ step, people, rows, onRows, onUpi, onAddGuest }: { step: number; people: Person[]; rows: Outside[]; onRows: (r: Outside[]) => void; onUpi: (u: string) => void; onAddGuest: (name: string) => string }) {
  const [text, setText] = useState("");
  const [read, setRead] = useState<string | null>(null);
  const [upi, setUpi] = useState<string | null>(null);
  const live = new Set(people.map((p) => p.key));
  const nameOf = (key: string | null) => people.find((p) => p.key === key)?.name;
  const taken = new Set(rows.map((r) => r.key).filter(Boolean));
  const same = (a: string, b: string) => norm(a) === norm(b);
  const parse = () => {
    const out = parseDuesList(text);
    const next = [...rows];
    let matched = 0;
    out.rows.forEach((r, i) => {
      const key = matchPerson(r.name, people);
      if (key) matched++;
      const row: Outside = { id: `${Date.now()}-${i}`, name: r.name, key, amountPaise: r.amountPaise, note: r.note, check: r.check, raw: r.raw };
      // Pasting the list again updates people already on it instead of adding them twice.
      const at = key ? next.findIndex((x) => x.key === key) : next.findIndex((x) => !x.key && same(x.name, r.name));
      if (at >= 0) next[at] = row; else next.push(row);
    });
    onRows(next);
    setUpi(out.upi);
    const rest = out.rows.length - matched;
    setRead(out.rows.length ? `Read ${out.rows.length} line${out.rows.length === 1 ? "" : "s"}: ${matched} playing this match${rest ? `, ${rest} not playing (kept on the list)` : ""}.` : "No names with amounts found. Each line needs a name and an amount, e.g. “Ajay Sinha - 600”.");
    setText("");
  };
  const set = (id: string, patch: Partial<Outside>) => onRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const here = rows.filter((r) => r.key && live.has(r.key));
  const away = rows.filter((r) => !here.includes(r));
  const sum = (xs: Outside[]) => xs.reduce((a, r) => a + r.amountPaise, 0);
  const signed = (n: number) => (n >= 0 ? `+${formatPaise(n)}` : `−${formatPaise(-n)}`);
  const row = (r: Outside) => {
    const ok = !!r.key && live.has(r.key);
    const advance = r.amountPaise < 0;
    return (
      <div key={r.id} className="flex flex-col gap-2 border-t border-line py-3">
        <div className="flex items-center gap-3">
          <Avatar name={nameOf(r.key) ?? r.name} size={30} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-body font-semibold">{nameOf(r.key) ?? r.name}</p>
            {ok && r.raw && nameOf(r.key) !== r.name ? <Muted className="truncate">From “{r.name}”</Muted> : null}
            {!ok ? <Muted>{advance ? "Advance held. Taken off when they next play." : "Listed in the group message and carried to your next match."}</Muted> : null}
            {r.check ? <p className="text-small text-warn">Check this amount: the list said “{r.raw}”.</p> : null}
          </div>
          <button type="button" aria-label={`Remove ${r.name}`} onClick={() => onRows(rows.filter((x) => x.id !== r.id))} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="close" size={20} /></button>
        </div>
        <div className="flex items-end gap-2">
          <div className="flex gap-1.5">
            <Chip on={!advance} onClick={() => set(r.id, { amountPaise: Math.abs(r.amountPaise), note: r.note === "Advance" ? "Previous dues" : r.note, check: false })}>Owes</Chip>
            <Chip on={advance} onClick={() => set(r.id, { amountPaise: -Math.abs(r.amountPaise), note: "Advance", check: false })}>Advance</Chip>
          </div>
          <Field className="flex-1" label="Amount (₹)" id={`out-${r.id}`} inputMode="decimal" value={r.amountPaise ? String(Math.abs(r.amountPaise) / 100) : ""}
            onChange={(e) => { const n = rupeesToPaise(e.target.value.replace(/[^\d.]/g, "")) || 0; set(r.id, { amountPaise: advance ? -n : n, check: false }); }} />
        </div>
        {!ok ? (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            <Chip onClick={() => set(r.id, { key: onAddGuest(r.name) })} icon="person_add">Add “{r.name}” as guest</Chip>
            {people.filter((p) => !taken.has(p.key)).map((p) => <Chip key={p.key} onClick={() => set(r.id, { key: p.key })}>It's {p.name}</Chip>)}
          </div>
        ) : null}
      </div>
    );
  };
  return (
    <Section title={`${step} · Dues from outside OneShort`} hint="Paste your WhatsApp list of pending fees. Anyone playing this match gets their dues added to their fee here, and advances are taken off. Everyone else stays on the list: the group message shows them under “still pending”, and they carry to your next match.">
      <Card className="flex flex-col gap-3">
        <TextArea label="Paste list" value={text} onChange={(e) => setText(e.target.value)} placeholder={"2. Ajay Sinha - 600\n5. Mohit - 588 + 500 = 1088\n10. Abhishek Tyagi - 577 (advance)"} />
        <Button size="sm" icon="content_paste" disabled={!text.trim()} onClick={parse}>Read list</Button>
        <Note text={read} />
        {upi ? <Button variant="secondary" size="sm" onClick={() => { onUpi(upi); setUpi(null); }}>Use UPI ID {upi} for this split</Button> : null}
      </Card>
      {here.length ? (
        <Card className="py-3">
          <div className="flex gap-3 pb-1"><Kicker className="flex-1">Playing this match ({here.length}) · added to their fee</Kicker><Kicker>{signed(sum(here))}</Kicker></div>
          {here.map(row)}
        </Card>
      ) : null}
      {away.length ? (
        <Card className="py-3">
          <div className="flex gap-3 pb-1"><Kicker className="flex-1">Not playing this match ({away.length}) · kept on the list</Kicker><Kicker>{signed(sum(away))}</Kicker></div>
          {away.map(row)}
        </Card>
      ) : null}
    </Section>
  );
}

function Split({ syncing, step, upiFromList, ledger, draft, published, hasExpenses, who, changed, onAddPlayer, onCalculated, onStatusQuo, onChange, onPublished }: {
  /** The saved split or squad is still being re-read: nothing is calculated from a copy that may be out of date. */
  syncing: boolean;
  step: number; upiFromList?: string | null; ledger: string; draft?: Settlement; published?: Settlement; hasExpenses: boolean; who: WhoPays; changed: boolean; onAddPlayer: () => void;
  onCalculated: (st: Settlement) => void; onStatusQuo: (st: Settlement) => void; onChange: () => void; onPublished: () => void;
}) {
  const base = draft ?? published;
  const user = useAuth((s) => s.user);
  // Each of these follows the saved split until the captain changes it here, so a split that loads late is never overwritten.
  const [roundingEdit, setRounding] = useState<S<"RoundingMode"> | null>(null);
  const rounding = roundingEdit ?? base?.rounding_mode ?? "exact_paise";
  const [instructionsEdit, setInstructions] = useState<string | null>(null);
  const instructions = instructionsEdit ?? base?.payment_instructions ?? "";
  const [upiEdit, setUpi] = useState<string | null>(null);
  const upi = upiEdit ?? base?.upi_id ?? user?.fee_upi_id ?? "";
  const upiOk = !upi.trim() || UPI_RE.test(upi.trim());
  // "Use UPI ID from the list": take it once, when the captain asks (adjusted during render, not in an effect).
  const [usedUpi, setUsedUpi] = useState(upiFromList);
  if (upiFromList && upiFromList !== usedUpi) { setUsedUpi(upiFromList); setUpi(upiFromList); }
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<{ text: string; tone: "neutral" | "bad" } | null>(null);
  const nobody = (who.ticked?.length ?? 1) + who.extras.length === 0;
  const calc = useMutation({
    mutationFn: () => api<Settlement>(`/matches/${ledger}/settlements`, { method: "POST", body: {
      rounding_mode: rounding, player_ids: who.ticked ?? null,
      extra_players: who.extras.map(({ name, user_id, guest_id }) => ({ name, user_id: user_id ?? null, guest_id: guest_id ?? null })),
      carry_record_ids: who.carry, manual_dues: who.manual, other_dues: who.others, exempt_player_ids: who.waived, adjustments: who.custom,
      payment_instructions: instructions || null, upi_id: upi.trim() || null, revision_reason: published ? reason || "Updated split" : null,
    } }),
    onSuccess: (st) => { setNote(null); onCalculated(st); onChange(); },
    onError: (e) => setNote({ text: errorText(e), tone: "bad" }),
  });
  // Status quo: throw the revision away and go back to the split exactly as it was shared.
  const quo = useMutation({
    mutationFn: () => api<Settlement>(`/matches/${ledger}/settlements/status-quo`, { method: "POST", body: {} }),
    onSuccess: (st) => { setRounding(null); setInstructions(null); setUpi(null); setReason(""); onStatusQuo(st); onChange(); setNote({ text: "Back to the split you shared. Nothing changed for players.", tone: "neutral" }); },
    onError: (e) => setNote({ text: errorText(e), tone: "bad" }),
  });
  const revising = !!published && (!!draft || changed);
  // Adding or unticking a player saves the split straight away, so the preview always shows who is in it.
  const { mutate, isPending, isError } = calc;
  const auto = changed && hasExpenses && !nobody && upiOk && !isError && !quo.isPending && !syncing;
  useEffect(() => {
    if (!auto || isPending) return;
    const t = setTimeout(() => mutate(), 600);
    return () => clearTimeout(t);
  }, [auto, isPending, who, mutate]);
  const publish = useMutation({
    mutationFn: (id: string) => api<Settlement>(`/settlements/${id}/publish`, { method: "POST", body: {} }),
    onSuccess: () => { onChange(); onPublished(); setNote({ text: "Split shared. Every paying player with the app has been notified; send the group message for everyone else.", tone: "neutral" }); },
    onError: (e) => setNote({ text: errorText(e), tone: "bad" }),
  });
  const upiBlank = upi.trim() === "";
  return (
    <Section title={`${step} · ${published ? "Revise the split" : "Split & share"}`} hint={!hasExpenses ? "Add at least one expense first." : undefined}>
      <Card className="flex flex-col gap-4">
        <div>
          <Kicker className="mb-2">Rounding</Kicker>
          <Segmented label="Rounding" value={rounding} onChange={setRounding} options={[{ value: "exact_paise", label: "Exact" }, { value: "round_up_rupee", label: "Round up to ₹1" }]} />
        </div>
        <Field label="Your UPI ID" value={upi} onChange={(e) => setUpi(e.target.value.replace(/\s/g, ""))} placeholder="e.g. rahul@okaxis or 9876543210@ybl" autoCapitalize="none" autoCorrect="off" inputMode="email" maxLength={100} leading="qr_code_2"
          error={upiOk ? null : "That doesn't look like a UPI ID. It should look like name@bank."} hint={upiOk ? "Shown in the WhatsApp message so players can pay you straight away. Remembered for next time. Never share your UPI PIN." : undefined} />
        <Field label="Other payment note (optional)" value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Cash at the ground is fine too" maxLength={300} />
        {published ? <Field label="Reason for revising" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Umpire fee added" maxLength={120} /> : null}
        <Button variant={changed || !draft ? "primary" : "secondary"} disabled={!hasExpenses || nobody || !upiOk || syncing} loading={calc.isPending} icon="calculate" onClick={() => calc.mutate()}>{draft ? "Recalculate split" : "Calculate split"}</Button>
        {revising ? (
          <Button variant="secondary" icon="undo" loading={quo.isPending} disabled={calc.isPending || publish.isPending} onClick={() => quo.mutate()} aria-label="Status quo: go back to the split you shared">Status quo · back to the shared split</Button>
        ) : null}
        {nobody ? <p className="text-small text-warn">Tick or add at least one player.</p> : null}
        {note ? <Note text={note.text} tone={note.tone} /> : null}
      </Card>
      {draft ? (
        <Card className="py-3">
          <div className="flex pb-2"><Kicker className="flex-1">Preview · {draft.eligible_players} paying</Kicker><Kicker>{formatPaise(draft.lines.reduce((a, l) => a + l.amount_paise, 0))}</Kicker></div>
          {draft.lines.map((l) => (
            <Row key={l.player.id}>
              <Avatar src={mediaUrl(l.player.profile_image)} name={l.player.full_name} size={30} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold">{l.player.full_name}</span>
                {l.carried_paise || l.prior_paise ? <span className="block text-small text-warn line-clamp-2">{breakdown(l)}</span> : null}
              </span>
              {l.guest ? <Badge tone="info">Guest</Badge> : l.added ? <Badge tone="info">Added</Badge> : null}
              {!l.eligible ? <Badge tone="neutral">{l.contribution_type === "non_payee" ? "Plays free" : "Fee waived"}</Badge> : l.adjusted ? <Badge tone="info">Own amount</Badge> : null}
              <Money paise={l.amount_paise} muted={!l.eligible && !l.amount_paise} />
            </Row>
          ))}
          {draft.rounding_adjustment_paise ? <Muted className="pt-2">Rounding adds {formatPaise(draft.rounding_adjustment_paise)} in total.</Muted> : null}
          {draft.carried_paise ? <Muted className="pt-2">Includes {formatPaise(draft.carried_paise)} unpaid from earlier matches. Once you share, those old fees show as moved here.</Muted> : null}
          <Button variant="ghost" size="sm" icon="person_add" className="mt-2" onClick={onAddPlayer}>Someone missing? Add player</Button>
          {changed ? <Muted className="pt-2">Updating the split…</Muted> : null}
          <Button full className="mt-4" loading={publish.isPending} disabled={changed || syncing} icon="send" onClick={() => publish.mutate(draft.id)}>{published ? "Share revised split" : "Share with players"}</Button>
          {upiBlank ? <Muted className="pt-2">Tip: add your UPI ID above so players know where to pay.</Muted> : null}
        </Card>
      ) : null}
      {draft && !changed ? <GroupMessage ledger={ledger} settlementId={draft.id} stamp={`${draft.total_assigned_paise}-${draft.carried_paise}-${draft.prior_paise}-${draft.lines.length}-${draft.payment_instructions ?? ""}-${draft.upi_id ?? ""}`}
        note="Ready to paste in your team group. Also tap “Share with players” so everyone on OneShort can track what they owe." defaultOpen /> : null}
    </Section>
  );
}

/** The split as one tidy WhatsApp message (built by the server), with Copy and WhatsApp buttons. */
/** The ready-to-paste group message, in a section that opens and closes (closed while collecting, so the
 * dashboard stays on top). The message is only fetched once it is opened. */
function GroupMessage({ ledger, settlementId, stamp, note, defaultOpen = false }: { ledger: string; settlementId: string; stamp: string; note?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const msg = useQuery({ queryKey: ["fee", ledger, "share", settlementId, stamp], queryFn: () => api<S<"ShareOut">>(`/settlements/${settlementId}/share`), enabled: open });
  const id = `group-msg-${settlementId}`;
  return (
    <Card className="p-0">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="forum" size={22} /></span>
        <span className="min-w-0 flex-1"><span className="block text-lead font-semibold">WhatsApp message</span><span className="block text-micro text-ink-2">{open ? (note ?? "Ready to paste in your team group.") : "Tap to open the message"}</span></span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }} className="text-ink-2"><Icon name="expand_more" size={24} /></motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div id={id} key="body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
            <div className="border-t border-line px-4 pb-4 pt-3">
              {msg.isPending ? <Skeleton className="h-32" /> : msg.isError ? <ErrorBox error={msg.error} onRetry={() => void msg.refetch()} /> : <ShareBox text={msg.data.text} url={msg.data.whatsapp_url} />}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </Card>
  );
}

function Collect({ dash, ledger, onChange }: { dash: Dashboard; ledger: string; onChange: () => void }) {
  const [focus, setFocus] = useState<Record_ | null>(null);
  const [method, setMethod] = useState<S<"PaymentMethod">>("upi");
  const [err, setErr] = useState<string | null>(null);
  const sid = dash.settlement.id;
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); setFocus(null); onChange(); } catch (e) { setErr(errorText(e)); } };
  const remind = async (playerId: string) => {
    try { const s = await api<S<"ShareOut">>(`/settlements/${sid}/payments/${playerId}/remind`, { method: "POST", body: {} }); window.open(s.whatsapp_url, "_blank", "noopener"); setFocus(null); }
    catch (e) { setErr(errorText(e)); }
  };
  const order: Record<string, number> = { disputed: 0, pending: 1, paid: 2, exempted: 3, carried_forward: 4 };
  const rank = (r: Record_) => (r.paid_claim_at ? -1 : order[r.status] ?? 9);
  const records = dash.records.slice().sort((a, b) => rank(a) - rank(b));
  const claims = dash.records.filter((r) => r.paid_claim_at).length;
  const pct = dash.total_paise ? Math.min(100, Math.round((dash.collected_paise / dash.total_paise) * 100)) : 0;
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-2">
        <div className="flex items-end justify-between"><Kicker>Collected</Kicker><span className="text-small font-semibold text-ink-2">{pct}%</span></div>
        <div className="h-2.5 overflow-hidden rounded-full bg-surface-2"><motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} /></div>
        <div className="flex justify-between text-small text-ink-2"><span>{formatPaise(dash.collected_paise)} in</span><span>{formatPaise(dash.outstanding_paise)} to go</span></div>
      </Card>
      <GroupMessage ledger={ledger} settlementId={sid} stamp={dash.records.map((r) => r.status).join()} note="Who has paid and who hasn't, ready to paste in your team group." />
      <UpiCard current={dash.settlement.upi_id} onSaved={onChange} />
      <RemindAll settlementId={sid} unpaid={dash.records.filter((r) => r.status === "pending").length} />
      {dash.settlement.payment_instructions ? <Muted>Players were told: “{dash.settlement.payment_instructions}”</Muted> : null}
      <Note text={err} tone="bad" />
      {claims ? <p role="status" className="flex items-start gap-2 rounded-2xl bg-ok-soft px-4 py-3 text-small text-ok"><Icon name="price_check" size={18} className="mt-0.5" />{claims === 1 ? "1 player says they've" : `${claims} players say they've`} paid. Check your UPI or cash, then tap them to mark it paid.</p> : null}
      <div className="flex flex-col gap-2">
        {records.map((r) => (
          <Card key={r.id} onClick={() => { setErr(null); setFocus(r); if (r.paid_claim_method) setMethod(r.paid_claim_method); }} className="flex items-center gap-3 p-4" role="button" aria-label={`${r.player.full_name}, ${STATUS[r.status]?.[1]}`}>
            <Avatar src={mediaUrl(r.player.profile_image)} name={r.player.full_name} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-body font-semibold">{r.player.full_name}{r.player_is_guest ? " · Guest" : ""}</p>
              <Muted className="line-clamp-2">{r.paid_claim_at ? `Says paid${r.paid_claim_method ? ` by ${METHODS.find((m) => m.v === r.paid_claim_method)?.l ?? r.paid_claim_method}` : ""} · ${ago(r.paid_claim_at)}` : r.carried_to_match_title ? `Added to the ${r.carried_to_match_title} fee` : r.status === "paid" && r.method ? `Paid by ${METHODS.find((m) => m.v === r.method)?.l ?? r.method}` : r.dispute_reason ? `“${r.dispute_reason}”` : r.balance_paise ? `${formatPaise(r.balance_paise)} to collect` : " "}</Muted>
              {r.carried_paise || r.prior_paise ? <p className="text-small text-warn line-clamp-2">{breakdown({ share_paise: r.amount_paise - (r.carried_paise ?? 0) - (r.prior_paise ?? 0), carried_paise: r.carried_paise, prior_paise: r.prior_paise, prior_note: r.prior_note })}</p> : null}
            </div>
            <div className="flex flex-col items-end gap-1">
              <Money paise={r.amount_paise} />
              {r.paid_claim_at ? <Badge tone="ok">Says paid</Badge> : <Badge tone={STATUS[r.status]?.[0] ?? "neutral"}>{STATUS[r.status]?.[1] ?? r.status}</Badge>}
            </div>
          </Card>
        ))}
      </div>
      <Sheet open={!!focus} onClose={() => setFocus(null)} title={focus ? `${focus.player.full_name} · ${formatPaise(focus.amount_paise)}` : undefined}>
        {focus?.status === "carried_forward" ? (
          <p className="text-body text-ink-2">This fee was added to the {focus.carried_to_match_title ?? "next match"} fee. Mark it paid there, or revise that split to bring it back here.</p>
        ) : focus ? (
          <div className="flex flex-col gap-3">
            {focus.status !== "paid" ? (
              <>
                {focus.paid_claim_at ? <p className="rounded-2xl bg-ok-soft px-4 py-3 text-small text-ok">{focus.player.full_name} said they paid {ago(focus.paid_claim_at)}. Check you received it, then mark it paid.</p> : null}
                <Kicker>Received by</Kicker>
                <div className="flex flex-wrap gap-1.5">{METHODS.map((m) => <Chip key={m.v} on={method === m.v} onClick={() => setMethod(m.v)}>{m.l}</Chip>)}</div>
                <Button full icon="verified" onClick={() => void act(() => api(`/settlements/${sid}/payments/${focus.player.id}/mark-paid`, { method: "POST", body: { method } }))}>Mark as paid</Button>
                <Button full variant="secondary" icon="notifications_active" onClick={() => void remind(focus.player.id)}>Send reminder (WhatsApp)</Button>
              </>
            ) : (
              <Button full variant="secondary" icon="undo" onClick={() => void act(() => api(`/settlements/${sid}/payments/${focus.player.id}/correct`, { method: "POST", body: { status: "pending", reason: "Marked paid by mistake" } }))}>Undo: mark as pending</Button>
            )}
            {focus.status !== "exempted" ? <Button full variant="ghost" icon="block" onClick={() => void act(() => api(`/settlements/${sid}/payments/${focus.player.id}/mark-exempted`, { method: "POST", body: {} }))}>Exempt from paying</Button> : null}
            <Discussion recordId={focus.id} />
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}

/** One tap: every unpaid player on OneShort gets a personal reminder (amount + UPI ID) in the app, as a push and on WhatsApp. */
function RemindAll({ settlementId, unpaid }: { settlementId: string; unpaid: number }) {
  const [note, setNote] = useState<{ text: string; tone: "neutral" | "bad" } | null>(null);
  const send = useMutation({
    mutationFn: () => api<S<"RemindAllOut">>(`/settlements/${settlementId}/remind-all`, { method: "POST", body: {} }),
    onSuccess: (r) => {
      const who = r.reminded === 1 ? "1 player" : `${r.reminded} players`;
      const guests = r.guests.length ? ` ${r.guests.join(", ")} ${r.guests.length === 1 ? "isn't" : "aren't"} on OneShort, so send them the group message.` : "";
      setNote({ text: `Reminder sent to ${who} on WhatsApp and in the app, each with their own amount and your UPI ID.${guests}`, tone: "neutral" });
    },
    onError: (e) => setNote({ text: errorText(e), tone: "bad" }),
  });
  if (!unpaid) return null;
  return (
    <div className="flex flex-col gap-2">
      <Button full icon="notifications_active" loading={send.isPending} onClick={() => send.mutate()}>Remind everyone who hasn't paid ({unpaid})</Button>
      {note ? <Note text={note.text} tone={note.tone} /> : null}
    </div>
  );
}

/** Where players pay the captain. Saved on the account so it shows in the message and reminders straight away. */
function UpiCard({ current, onSaved }: { current?: string | null; onSaved: () => void }) {
  const reload = useAuth((s) => s.reload);
  const [editing, setEditing] = useState(!current);
  const [upi, setUpi] = useState(current ?? "");
  const [err, setErr] = useState<string | null>(null);
  const ok = UPI_RE.test(upi.trim());
  const save = useMutation({
    mutationFn: () => api("/users/me", { method: "PUT", body: { fee_upi_id: upi.trim() } }),
    onSuccess: () => { setEditing(false); setErr(null); void reload(); onSaved(); },
    onError: (e) => setErr(errorText(e)),
  });
  if (!editing && current) {
    return (
      <Card className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Muted>Players pay you on UPI</Muted>
          <p className="truncate text-title select-all">{current}</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => { setUpi(current); setEditing(true); }}>Change</Button>
      </Card>
    );
  }
  return (
    <Card className={cx("flex flex-col gap-3", !current && "bg-warn-soft")}>
      <h3 className="text-title">{current ? "Change your UPI ID" : "Add your UPI ID"}</h3>
      {!current ? <Muted>So the WhatsApp message and reminders tell players exactly where to pay.</Muted> : null}
      <Field label="Your UPI ID" value={upi} onChange={(e) => setUpi(e.target.value.replace(/\s/g, ""))} placeholder="e.g. rahul@okaxis or 9876543210@ybl" autoCapitalize="none" autoCorrect="off" inputMode="email" maxLength={100}
        error={upi.trim() && !ok ? "That doesn't look like a UPI ID. It should look like name@bank." : err} hint="Never share your UPI PIN." />
      <div className="flex gap-2">
        <Button size="sm" full disabled={!ok} loading={save.isPending} onClick={() => save.mutate()}>Save UPI ID</Button>
        {current ? <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button> : null}
      </div>
    </Card>
  );
}

/** Notes between captain and player on one fee record (e.g. "paid in cash on Sunday"). */
function Discussion({ recordId }: { recordId: string }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const q = useQuery({ queryKey: ["fee-discussion", recordId], queryFn: () => api<S<"DiscussionOut">[]>(`/payments/${recordId}/discussion`) });
  const post = useMutation({
    mutationFn: () => api(`/payments/${recordId}/discussion`, { method: "POST", body: { message: text.trim() } }),
    onSuccess: () => { setText(""); void qc.invalidateQueries({ queryKey: ["fee-discussion", recordId] }); },
  });
  const items = q.data ?? [];
  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
      <Kicker>Notes</Kicker>
      {q.isPending ? <Skeleton className="h-10" /> : items.length ? (
        <ul className="flex max-h-40 flex-col gap-2 overflow-y-auto">
          {items.map((m) => <li key={m.id} className="text-small"><span className="font-semibold">{m.author.full_name}</span> <span className="text-muted">· {when(m.created_at, { day: "numeric", month: "short" })}</span><br />{m.message}</li>)}
        </ul>
      ) : <Muted>No notes yet.</Muted>}
      <div className="flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note" aria-label="Add a note" maxLength={500} onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) post.mutate(); }}
          className="h-11 min-w-0 flex-1 rounded-full bg-surface-2 px-4 text-small outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
        <Button size="sm" variant="secondary" icon="send" disabled={!text.trim()} loading={post.isPending} onClick={() => post.mutate()} aria-label="Send note" />
      </div>
      {post.isError ? <Note text={errorText(post.error)} tone="bad" /> : null}
    </div>
  );
}

// ---------------------------------------------------------------- player
function PlayerView({ dash, me, onChange }: { dash: Dashboard; me?: string; onChange: () => void }) {
  const mine = dash.records.find((r) => r.player.id === me);
  const [disputing, setDisputing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const claim = useMutation({
    mutationFn: (method: "upi" | "cash") => api(`/settlements/${dash.settlement.id}/payments/me/paid`, { method: "POST", body: { method } }),
    onSuccess: () => { setErr(null); onChange(); },
    onError: (e) => setErr(errorText(e)),
  });
  const upi = dash.settlement.upi_id;
  const payUrl = upi && mine ? `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(mine.captain.full_name)}&am=${(mine.balance_paise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`${mine.match_title} fee`)}` : null;
  return (
    <div className="flex flex-col gap-5">
      {mine ? (
        <Card className="flex flex-col gap-3 bg-hero text-ink">
          <Kicker className="text-accent">Your share</Kicker>
          <div className="flex items-center justify-between gap-3">
            <CountUp value={mine.amount_paise} format={(n) => formatPaise(Math.round(n))} className="text-hero tabular" />
            <Badge tone={STATUS[mine.status]?.[0] ?? "neutral"}>{STATUS[mine.status]?.[1] ?? mine.status}</Badge>
          </div>
          {mine.carried_paise || mine.prior_paise ? <p className="text-small opacity-80">{breakdown({ share_paise: Math.max(0, mine.amount_paise - (mine.carried_paise ?? 0) - (mine.prior_paise ?? 0)), carried_paise: mine.carried_paise, prior_paise: mine.prior_paise, prior_note: mine.prior_note })}</p> : null}
          {mine.carried_to_match_title ? <p className="text-small opacity-80">Your captain added this to the {mine.carried_to_match_title} fee. Pay it there.</p> : null}
          {upi ? <p className="text-body opacity-90">Pay {mine.captain.full_name} on UPI: <span className="font-semibold select-all">{upi}</span></p> : null}
          {dash.settlement.payment_instructions ? <p className="text-body opacity-90">{upi ? "" : `Pay ${mine.captain.full_name}: `}{dash.settlement.payment_instructions}</p> : !upi ? <p className="text-small opacity-80">Pay {mine.captain.full_name} directly by cash or UPI.</p> : null}
          {payUrl && mine.status === "pending" && mine.balance_paise > 0 ? <Button variant="primary" full icon="qr_code_2" onClick={() => { window.location.href = payUrl; }}>Pay {formatPaise(mine.balance_paise)} with a UPI app</Button> : null}
          {["pending", "disputed"].includes(mine.status) && mine.balance_paise > 0 ? (
            mine.paid_claim_at ? (
              <p role="status" className="flex items-center gap-2 rounded-2xl bg-ok-soft px-4 py-3 text-small text-ok"><Icon name="schedule_send" size={18} />You told {mine.captain.full_name} you paid {ago(mine.paid_claim_at)}. Waiting for them to confirm.</p>
            ) : (
              <div className="flex flex-col gap-2">
                <Kicker>Already paid?</Kicker>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" icon="check" loading={claim.isPending && claim.variables === "upi"} onClick={() => claim.mutate("upi")}>Paid by UPI</Button>
                  <Button variant="secondary" icon="payments" loading={claim.isPending && claim.variables === "cash"} onClick={() => claim.mutate("cash")}>Paid in cash</Button>
                </div>
                <Muted className="text-micro">{mine.captain.full_name} gets a notification to confirm it.</Muted>
              </div>
            )
          ) : null}
          {["pending", "paid"].includes(mine.status) ? <Button variant="ghost" size="sm" onClick={() => setDisputing(true)}>Something's wrong? Raise a dispute</Button> : null}
        </Card>
      ) : null}
      <Note text={err} tone="bad" />
      <Section title="Breakdown">
        <Card className="py-2">
          {dash.settlement.expenses.map((e, i) => <Row key={i} first={i === 0}><span className="flex-1 text-body">{e.label}</span><Money paise={e.amount_paise} className="text-small" /></Row>)}
        </Card>
        <Card className="py-2">
          {dash.records.map((r, i) => (
            <Row key={r.id} first={i === 0}>
              <span className="min-w-0 flex-1 truncate text-body font-semibold">{r.player.full_name}{r.player.id === me ? " (you)" : ""}</span>
              <Money paise={r.amount_paise} className="text-small" />
              <Badge tone={STATUS[r.status]?.[0] ?? "neutral"}>{STATUS[r.status]?.[1] ?? r.status}</Badge>
            </Row>
          ))}
        </Card>
      </Section>
      {mine ? <Card><Discussion recordId={mine.id} /></Card> : null}
      <Prompt open={disputing} onClose={() => setDisputing(false)} title="Raise a payment dispute" body="Your captain is notified and the record is flagged until it's sorted out." placeholder="e.g. I paid ₹300 in cash on Sunday" minLength={3} confirm="Raise dispute"
        onSubmit={async (reason) => { setDisputing(false); try { await api(`/settlements/${mine!.settlement_id}/payments/${mine!.player.id}/dispute`, { method: "POST", body: { reason } }); onChange(); } catch (e) { setErr(errorText(e)); } }} />
    </div>
  );
}
