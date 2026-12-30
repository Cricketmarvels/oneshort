/**
 * Match fees. One address, three captain screens and one player screen:
 *   /fee?ledger=<id>                 Match fees     what the match cost, what is still to collect
 *   /fee?ledger=<id>&view=payments   Player payments   who has paid, mark as paid, remind
 *   /fee?ledger=<id>&view=edit       Edit player shares   costs → players → check and share
 *   a player opening the same link   My match fee   only their own amount, and where to pay
 * A ledger is a pickup match or one team's side of a team-vs-team match (/fee?fixture=…&team=…).
 *
 * OneShort only records who has paid: money goes straight to the captain by UPI or cash. Every total on these
 * screens comes from the server (see FeeSummaryOut); nothing is added up here.
 */
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";

import { ArrowIcon } from "@/components/dashboard/icons";
import { SlidersIcon } from "@/components/leaderboard/art";
import { PlayerAvatar } from "@/components/leaderboard/parts";
import { MessageIcon, HistoryIcon, CopyIcon, AlertIcon, ChevronIcon } from "@/components/fees/art";
import { EditShares, type EditStep } from "@/components/fees/edit";
import {
  ActionRow, AmountRow, AvatarStack, Breakdown, ConfirmPaymentSheet, CorrectPaymentSheet, FeeSkeleton, FeesHeader, GreenCard, GreenOutlineButton, MatchCard, MessageSheet,
  Notice, PaymentFilters, PaymentHistory, PaymentRow, RemindButton, ReminderSheet, StatusBadge, TextAction, UpiRow, UpiSheet, friendly, methodLabel, plural, rs, statusOf,
  useCopy, useFeeReload, type Dashboard, type Filter, type Rec,
} from "@/components/fees/parts";
import { Prompt, Sheet } from "@/components/money-bits";
import { Page } from "@/components/motion";
import { Skeleton, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ago, when } from "@/lib/format";

type Expense = S<"ExpenseOut">;
type Settlement = S<"SettlementOut">;
type Side = S<"FeeSideOut">;
type View = "fees" | "payments" | "edit";
type Info = { name: string; line: string; short: string; photo?: string | null; to?: string };

export default function MatchFees() {
  const [sp, setSp] = useSearchParams();
  const p = { ledger: sp.get("ledger") ?? undefined, fixture: sp.get("fixture") ?? undefined, team: sp.get("team") ?? undefined, title: sp.get("title") ?? undefined };
  const view = (["payments", "edit"].includes(sp.get("view") ?? "") ? sp.get("view") : "fees") as View;
  const step = (Number(sp.get("step")) === 2 ? 2 : Number(sp.get("step")) === 3 ? 3 : 1) as EditStep;
  const go = (v: View, s?: EditStep, replace = false) => {
    const next = new URLSearchParams(sp);
    if (v === "fees") next.delete("view"); else next.set("view", v);
    if (v === "edit" && s) next.set("step", String(s)); else next.delete("step");
    setSp(next, { replace });
    window.scrollTo({ top: 0 });
  };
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
  const dash = useQuery({ queryKey: ["fee", published?.id, "dash"], enabled: !!published, staleTime: 0, queryFn: () => api<Dashboard>(`/settlements/${published!.id}/payments`) });
  const manager = isSide ? !!side.data?.can_manage : match.data?.viewer_relation === "manager";
  const reload = useFeeReload(ledger, published?.id);
  const qc = useQueryClient();
  const reloadAll = async () => { void qc.invalidateQueries({ queryKey: ["fee-side", p.fixture ?? p.ledger] }); await reload(); };

  const start = side.data?.start_at ?? match.data?.start_at;
  const title = p.title ?? side.data?.title ?? match.data?.title ?? "Match";
  const venue = match.data?.venue?.name?.trim();
  const format = match.data?.format && match.data.format !== "OTHER" ? match.data.format : null;
  const info: Info = {
    name: venue || title,
    line: [start ? when(start, { weekday: "short", day: "numeric", month: "short" }) : null, start ? when(start, { hour: "numeric", minute: "2-digit" }) : null, format].filter(Boolean).join(" · "),
    short: [venue || title, start ? when(start, { day: "numeric", month: "short" }) : null].filter(Boolean).join(" · "),
    photo: match.data?.cover_image,
    to: match.data ? `/match/${match.data.id}` : undefined,
  };

  const frame = (heading: string, body: React.ReactNode, opts: { sub?: string; onBack?: () => void } = {}) => (
    <Page className="dash font-ui flex flex-col gap-4 pb-10"><FeesHeader title={heading} sub={opts.sub} onBack={opts.onBack} />{body}</Page>
  );
  const heading = manager === false ? "My match fee" : view === "payments" ? "Player payments" : view === "edit" ? "Edit player shares" : "Match fees";

  if (!p.ledger && !p.fixture) return frame("Match fees", <EmptyCard title="No match chosen" body="Open a match and tap its fees." />);
  if (side.isError) return frame("Match fees", <Notice tone="bad">We couldn't open the fees for this match. You may not be part of it.</Notice>);
  if (!ledger || (p.ledger && match.isPending) || (isSide && side.isPending) || expenses.isPending || versions.isPending || (published && dash.isPending)) return frame(heading, <FeeSkeleton />);
  if (expenses.isError || versions.isError || dash.isError) {
    return frame(heading, <Notice tone="bad" action={<button type="button" className="font-semibold underline" onClick={() => void reloadAll()}>Try again</button>}>We couldn't load the fees. Check your connection.</Notice>);
  }

  if (!manager) return frame("My match fee", <PlayerFee info={info} dash={published ? dash.data : undefined} me={user?.id} onChange={reloadAll} />);

  if (view === "edit") {
    return frame("Edit player shares", (
      <EditShares ledger={ledger} side={side.data} expenses={expenses.data ?? []} draft={draft} published={published} onChange={() => void reloadAll()} syncing={versions.isFetching || expenses.isFetching}
        step={step} onStep={(s) => go("edit", s, true)} onShared={() => go("payments", undefined, true)} />
    ), { sub: info.short, onBack: () => go("fees", undefined, true) });
  }
  if (view === "payments" && published && dash.data?.summary) {
    return frame("Player payments", <Payments dash={dash.data} ledger={ledger} me={user?.id} onChange={reloadAll} />, { sub: info.short, onBack: () => go("fees", undefined, true) });
  }
  return frame("Match fees", (
    <FeesHome info={info} ledger={ledger} dash={published ? dash.data : undefined} draft={draft} expensesTotal={(expenses.data ?? []).reduce((a, e) => a + e.amount_paise, 0)}
      me={user?.id} onEdit={(s) => go("edit", s)} onPayments={() => go("payments")} onChange={reloadAll} />
  ));
}

function EmptyCard({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return <div className="d-card flex flex-col items-center gap-2 px-5 py-8 text-center"><h2 className="d-h2">{title}</h2><p className="d-sub">{body}</p>{children}</div>;
}

// ------------------------------------------------------------------ captain: Match fees
function FeesHome({ info, ledger, dash, draft, expensesTotal, me, onEdit, onPayments, onChange }: {
  info: Info; ledger: string; dash?: Dashboard; draft?: Settlement; expensesTotal: number; me?: string; onEdit: (step?: EditStep) => void; onPayments: () => void; onChange: () => Promise<unknown>;
}) {
  const s = dash?.summary;
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState(false);
  const [unpaid, setUnpaid] = useState(false);
  const [about, setAbout] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const mine = dash?.records.find((r) => r.player.id === me);
  const discard = useMutation({
    mutationFn: () => api(`/matches/${ledger}/settlements/status-quo`, { method: "POST", body: {} }),
    onSuccess: async () => { await onChange(); setNote("Changes discarded. Players still see the last shared fees."); },
    onError: (e) => setNote(friendly(e)),
  });
  const shareId = dash?.settlement.id ?? draft?.id;
  return (
    <>
      <MatchCard photo={info.photo} name={info.name} line={info.line} to={info.to} />
      {s ? (
        s.outstanding_paise > 0 ? (
          <GreenCard testId="fee-summary" label="Still to collect" amount={rs(s.outstanding_paise)} line={s.earlier_outstanding_paise > 0 ? `${plural(s.unpaid_count, "player")} · Includes earlier dues` : `${plural(s.unpaid_count, "player")} yet to pay`}>
            {s.earlier_outstanding_paise > 0 || s.disputed_paise > 0 ? (
              <>
                <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="mt-1 flex min-h-11 items-center gap-1 text-[0.9375rem] font-semibold underline underline-offset-4">{more ? "Hide breakdown" : "See breakdown"}<ChevronIcon up={more} size={16} /></button>
                {more ? (
                  <dl className="relative mt-1 rounded-[10px] bg-[#0b3a26] px-3.5 py-1 text-[0.9375rem]" data-testid="fee-breakdown">
                    <div className="flex justify-between gap-3 py-2"><dt>This match remaining</dt><dd className="font-semibold tabular-nums">{rs(s.match_outstanding_paise)}</dd></div>
                    <div className="flex justify-between gap-3 border-t border-white/15 py-2"><dt>Earlier unpaid fees</dt><dd className="font-semibold tabular-nums">{rs(s.earlier_outstanding_paise)}</dd></div>
                    <div className="flex justify-between gap-3 border-t border-white/15 py-2 font-bold"><dt>Total still to collect</dt><dd className="tabular-nums">{rs(s.outstanding_paise)}</dd></div>
                    {s.disputed_paise > 0 ? <div className="flex justify-between gap-3 border-t border-white/15 py-2"><dt>Of this, questioned by {plural(s.disputed_count, "player")}</dt><dd className="font-semibold tabular-nums">{rs(s.disputed_paise)}</dd></div> : null}
                  </dl>
                ) : null}
              </>
            ) : null}
          </GreenCard>
        ) : <GreenCard testId="fee-summary" label="All fees collected" amount={rs(s.received_paise)} line={`received from ${plural(s.paid_count, "player")}`} />
      ) : (
        <GreenCard testId="fee-summary" label="Match fees not shared yet" line={draft ? `You have a draft of ${rs(draft.total_expenses_paise)}. Players have not been told.` : expensesTotal ? `${rs(expensesTotal)} of costs added so far.` : "Add what the match cost and who played."}>
          <button type="button" onClick={() => onEdit(draft ? 3 : 1)} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-[11px] bg-white px-4 text-[1rem] font-bold text-[var(--d-green)]">{draft ? "Check and share fees" : "Calculate and share fees"}<ArrowIcon size={20} /></button>
        </GreenCard>
      )}
      {s && draft ? (
        <Notice tone="warn" action={<button type="button" className="shrink-0 font-semibold underline" disabled={discard.isPending} onClick={() => discard.mutate()}>Discard changes</button>}>
          You have changes that are not shared yet. Players still see the last shared fees. <button type="button" className="font-semibold underline" onClick={() => onEdit(3)}>Continue editing</button>
        </Notice>
      ) : null}
      {s && s.waiting_count > 0 ? <Notice tone="ok" action={<button type="button" className="shrink-0 font-semibold underline" onClick={onPayments}>Check</button>}>{s.waiting_count === 1 ? "1 player says they've paid." : `${s.waiting_count} players say they've paid.`} Check and mark them as paid.</Notice> : null}
      {note ? <Notice>{note}</Notice> : null}
      {s && dash ? (
        <section aria-label="This match" className="d-card px-4 pb-1 pt-3.5" data-testid="this-match">
          <h2 className="d-h2">This match</h2>
          <div className="mt-1 divide-y divide-[var(--d-line)]">
            <AmountRow label="Match cost" value={rs(s.match_cost_paise)} strong />
            <AmountRow label="Marked as paid" value={rs(s.match_received_paise)} strong />
            <AmountRow label="Left for this match" value={rs(s.match_outstanding_paise)} strong />
            {s.rounding_extra_paise > 0 ? <AmountRow label="Extra from rounding up" value={rs(s.rounding_extra_paise)} /> : null}
            {s.advance_used_paise > 0 ? <AmountRow label="Covered by advances" sub="Paid to you before this match" value={rs(s.advance_used_paise)} /> : null}
            {s.not_collected_paise > 0 ? <AmountRow label="Not being collected" sub="Players you made free after sharing" value={rs(s.not_collected_paise)} /> : null}
            {s.moved_paise > 0 ? <AmountRow label="Moved to a later match" value={rs(s.moved_paise)} /> : null}
            {s.overpaid_paise > 0 ? <AmountRow label="Paid extra" sub="Paid before you lowered the fee. Settle it with them." value={rs(s.overpaid_paise)} /> : null}
            <div className="flex items-center justify-between gap-3 py-1.5">
              <span className="text-[0.9688rem] text-[var(--d-ink-2)]">{plural(s.player_count, "player")}</span>
              <AvatarStack people={dash.records.map((r) => ({ id: r.id, name: r.player.full_name, image: r.player.profile_image }))} onOpen={onPayments} />
            </div>
          </div>
        </section>
      ) : null}
      {mine ? <MyShare r={mine} /> : null}
      <div className="d-card divide-y divide-[var(--d-line)]">
        <ActionRow icon={<SlidersIcon size={24} />} label={s ? "Edit player shares" : "Add match costs and players"} onClick={() => onEdit(1)} />
        {shareId ? <ActionRow icon={<MessageIcon size={24} />} label="Preview WhatsApp message" onClick={() => setMessage(true)} /> : null}
        {dash && s && s.unpaid_count > 0 ? <ActionRow icon={<MessageIcon size={24} />} label="Share unpaid list on WhatsApp" onClick={() => setUnpaid(true)} /> : null}
      </div>
      {s ? <button type="button" className="d-btn d-press d-serif !text-[1.1875rem]" onClick={onPayments}>View payments<ArrowIcon size={22} /></button> : null}
      <p className="d-sub text-center">Players pay you directly by UPI or cash. <button type="button" aria-expanded={about} onClick={() => setAbout((v) => !v)} className="font-semibold text-[var(--d-action)] underline underline-offset-2">How it works</button></p>
      {about ? <Notice>OneShort records payment updates. It does not process or verify payments. You mark a player as paid after the money reaches you. Never share a UPI PIN.</Notice> : null}
      {shareId ? <MessageSheet open={message} onClose={() => setMessage(false)} title="Preview WhatsApp message" path={`/settlements/${shareId}/share`} queryKey={["fee", ledger, "share", shareId, dash?.records.map((r) => `${r.status}${r.credited_paise}`).join() ?? "draft"]}
        note={s ? "For your team group: who has paid and who hasn't. It lists every player's amount, so share it only with your team." : "This is the draft. Players have not been told yet."} /> : null}
      {dash && s && s.unpaid_count > 0 ? <MessageSheet open={unpaid} onClose={() => setUnpaid(false)} title="Unpaid players only" path={`/settlements/${dash.settlement.id}/share/unpaid`}
        queryKey={["fee", ledger, "unpaid", dash.settlement.id, dash.records.map((r) => `${r.status}${r.balance_paise}${r.paid_claim_at ?? ""}`).join()]} note="Only the players who have not paid yet, with what each still owes. Nobody who has paid is named. Share on WhatsApp opens WhatsApp for you to send it yourself." /> : null}
    </>
  );
}

function MyShare({ r }: { r: Rec }) {
  const st = statusOf(r);
  const label = st.label === "Says they paid" ? "Waiting for captain" : st.label;
  return (
    <section aria-label="Your share" className="d-card flex items-center gap-3.5 p-3.5">
      <PlayerAvatar src={r.player.profile_image} name={r.player.full_name} size={56} eager />
      <div className="min-w-0 flex-1">
        <p className="text-[0.9688rem] text-[var(--d-ink)]">Your share</p>
        <p className="d-serif text-[1.625rem] font-semibold leading-tight tabular-nums">{r.status === "exempted" ? "No fee" : rs(r.amount_paise)}</p>
        {r.status !== "paid" && r.credited_paise > 0 && r.balance_paise > 0 ? <p className="d-sub">{rs(r.balance_paise)} left to pay</p> : null}
      </div>
      <span className="self-stretch border-l border-[var(--d-line)]" />
      <StatusBadge tone={st.tone === "neutral" && r.status === "pending" ? "warn" : st.tone} icon={r.status === "paid"}>{label}</StatusBadge>
    </section>
  );
}

// ------------------------------------------------------------------ captain: Player payments
function Payments({ dash, ledger, me, onChange }: { dash: Dashboard; ledger: string; me?: string; onChange: () => Promise<unknown> }) {
  const s = dash.summary!;
  const sid = dash.settlement.id;
  const [chosen, setChosen] = useState<Filter | null>(null);
  const filter: Filter = chosen ?? (s.unpaid_count > 0 ? "unpaid" : "all");
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [paying, setPaying] = useState<Rec | null>(null);
  const [fixing, setFixing] = useState<Rec | null>(null);
  const [message, setMessage] = useState<Rec | null>(null);
  const [freeing, setFreeing] = useState<Rec | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [reminding, setReminding] = useState(false);
  const [unpaidList, setUnpaidList] = useState(false);
  const [upi, setUpi] = useState(false);
  const [flash, setFlash] = useState<{ text: string; tone: "ok" | "bad" } | null>(null);
  const done = async (text: string) => { setPaying(null); setFixing(null); setFreeing(null); setReminding(false); await onChange(); setFlash({ text, tone: "ok" }); };
  const fail = async (e: unknown) => { await onChange(); setFlash({ text: friendly(e), tone: "bad" }); };

  const rank = (r: Rec) => (r.paid_claim_at && r.balance_paise > 0 ? 0 : r.status === "disputed" ? 1 : r.balance_paise > 0 ? 2 : r.status === "paid" ? 3 : 4);
  const sorted = dash.records.slice().sort((a, b) => rank(a) - rank(b) || b.balance_paise - a.balance_paise || a.player.full_name.localeCompare(b.player.full_name));
  const inFilter = (r: Rec) => (filter === "all" ? true : filter === "paid" ? r.status === "paid" : filter === "waiting" ? !!r.paid_claim_at && r.balance_paise > 0 : r.balance_paise > 0);
  const rows = sorted.filter(inFilter);
  const LIMIT = 5;
  const shown = all || rows.length <= LIMIT + 1 ? rows : rows.slice(0, LIMIT);
  const options: Array<{ value: Filter; label: string; count: number }> = [
    { value: "unpaid", label: "Unpaid", count: s.unpaid_count }, { value: "paid", label: "Paid", count: s.paid_count }, { value: "all", label: "All", count: s.player_count },
  ];
  if (s.waiting_count > 0) options.splice(1, 0, { value: "waiting", label: "Says paid", count: s.waiting_count });

  const remind = useMutation({
    mutationFn: (r: Rec) => api(`/settlements/${sid}/payments/${r.player.id}/remind`, { method: "POST", body: {} }),
    onSuccess: (_d, r) => setFlash({ text: `Reminder queued for ${r.player.full_name}.`, tone: "ok" }),
    onError: (e) => void fail(e),
  });
  const free = useMutation({
    mutationFn: (r: Rec) => api(`/settlements/${sid}/payments/${r.player.id}/mark-exempted`, { method: "POST", body: {} }),
    onSuccess: (_d, r) => void done(`${r.player.full_name} has no fee for this match.`),
    onError: (e) => { setFreeing(null); void fail(e); },
  });
  const restore = useMutation({
    mutationFn: (r: Rec) => api(`/settlements/${sid}/payments/${r.player.id}/correct`, { method: "POST", body: { status: "pending", reason: "Fee put back" } }),
    onSuccess: (_d, r) => void done(`${r.player.full_name} is asked to pay again.`),
    onError: (e) => void fail(e),
  });

  return (
    <>
      <PaymentFilters value={filter} onChange={(f) => { setChosen(f); setOpen(null); setAll(false); }} options={options} />
      {flash ? <Notice tone={flash.tone}>{flash.text}</Notice> : null}
      {s.waiting_count > 0 && filter !== "waiting" ? <Notice tone="warn">{s.waiting_count === 1 ? "1 player says they've paid." : `${s.waiting_count} players say they've paid.`} Check your UPI or cash, then mark them as paid.</Notice> : null}
      {rows.length ? (
        <div className="d-card px-4">
          <ul aria-label={`${options.find((o) => o.value === filter)?.label} players`}>
            {shown.map((r) => {
              const unpaid = r.balance_paise > 0 && (r.status === "pending" || r.status === "disputed");
              const first = r.player.full_name.split(" ")[0];
              return (
                <PaymentRow key={r.id} r={r} inFilter={filter} open={open === r.id} onToggle={() => { setOpen(open === r.id ? null : r.id); setHistory(null); }}>
                  {r.status === "carried_forward" ? <p className="d-sub">This fee was added to the {r.carried_to_match_title ?? "next match"} fee. Mark it as paid there.</p> : <Breakdown r={r} />}
                  {r.paid_claim_at && unpaid ? <Notice tone="warn">{first} said they paid{methodLabel(r.paid_claim_method) ? ` by ${methodLabel(r.paid_claim_method)}` : ""} {ago(r.paid_claim_at)}. Check, then mark as paid.</Notice> : null}
                  {r.status === "disputed" && r.dispute_reason ? <Notice tone="bad">{first} reported a problem: “{r.dispute_reason}”</Notice> : null}
                  {r.status === "paid" ? <p className="d-sub">Paid{methodLabel(r.method) ? ` by ${methodLabel(r.method)}` : ""} · {when(r.updated_at, { day: "numeric", month: "short" })}{r.remarks ? ` · ${r.remarks}` : ""}</p> : null}
                  {r.status === "exempted" ? <p className="d-sub">{first} is not asked to pay for this match.</p> : null}
                  {r.overpaid_paise > 0 ? <Notice tone="warn">{first} paid {rs(r.overpaid_paise)} extra before the fee was lowered. Give it back or settle it with them.</Notice> : null}
                  {unpaid ? <GreenOutlineButton onClick={() => { setFlash(null); setPaying(r); }}>Mark as paid</GreenOutlineButton> : null}
                  <div className="flex flex-wrap items-center justify-center gap-x-5">
                    {unpaid && r.remindable ? <TextAction onClick={() => remind.mutate(r)}>Send reminder</TextAction> : null}
                    {unpaid ? <TextAction onClick={() => setMessage(r)}>Preview message</TextAction> : null}
                    {r.status === "paid" || (unpaid && r.credited_paise > 0 && (r.receipts ?? []).some((x) => !x.full && !x.taken_back_at)) ? <TextAction onClick={() => { setFlash(null); setFixing(r); }}>Correct payment</TextAction> : null}
                    {(r.receipts ?? []).length ? <TextAction tone="quiet" onClick={() => setHistory(history === r.id ? null : r.id)}>Payment history</TextAction> : null}
                    {unpaid && r.credited_paise === 0 ? <TextAction tone="quiet" onClick={() => setFreeing(r)}>No fee for {first}</TextAction> : null}
                    {r.status === "exempted" && r.amount_paise > 0 ? <TextAction onClick={() => restore.mutate(r)}>Ask {first} to pay</TextAction> : null}
                  </div>
                  {history === r.id ? <div className="rounded-[12px] border border-[var(--d-line)] px-3.5 py-1.5"><PaymentHistory r={r} /></div> : null}
                  {!r.player_is_guest && r.player.id !== me ? <Notes recordId={r.id} /> : null}
                </PaymentRow>
              );
            })}
          </ul>
          {shown.length < rows.length ? <button type="button" className="flex min-h-12 w-full items-center justify-center border-t border-[var(--d-line)] text-[1rem] font-semibold text-[var(--d-green)]" onClick={() => setAll(true)}>Show {plural(rows.length - shown.length, "more player")}</button> : null}
        </div>
      ) : (
        <div className="d-card px-5 py-8 text-center"><p className="d-h2">{filter === "unpaid" ? "All paid" : filter === "paid" ? "Nobody has paid yet" : "Nobody here"}</p><p className="d-sub mt-1">{filter === "unpaid" ? "Everyone who owed something has paid." : filter === "paid" ? "Players you mark as paid show here." : "No players match this filter."}</p></div>
      )}
      <UpiRow has={!!dash.settlement.upi_id} onOpen={() => setUpi(true)} />
      {s.unpaid_count > 0 ? <RemindButton count={s.remindable_count} pausedUntil={s.remind_next_at} onClick={() => { setFlash(null); setReminding(true); }} /> : null}
      {s.unpaid_count > 0 ? <button type="button" className="d-btn-2 d-press" onClick={() => { setFlash(null); setUnpaidList(true); }}><MessageIcon size={20} />Share unpaid list on WhatsApp</button> : null}
      {s.unpaid_count > 0 && s.remindable_count === 0 && !s.remind_next_at ? <p className="d-sub text-center">Nobody to remind in the app: the players left are guests or waiting for you to confirm.</p> : null}
      <p className="d-sub text-center">Only mark a payment after you receive it.</p>

      <ConfirmPaymentSheet r={paying} settlementId={sid} onClose={() => setPaying(null)} onDone={(m) => void done(m)} onStale={onChange} />
      <CorrectPaymentSheet r={fixing} settlementId={sid} onClose={() => setFixing(null)} onDone={(m) => void done(m)} onStale={onChange} />
      <ReminderSheet open={reminding} onClose={() => setReminding(false)} settlementId={sid} records={dash.records} summary={s} onDone={(m) => void done(m)} />
      <UpiSheet open={upi} onClose={() => setUpi(false)} current={dash.settlement.upi_id} onSaved={() => void onChange()} />
      <MessageSheet open={unpaidList} onClose={() => setUnpaidList(false)} title="Unpaid players only" path={`/settlements/${sid}/share/unpaid`}
        queryKey={["fee", ledger, "unpaid", sid, dash.records.map((r) => `${r.status}${r.balance_paise}${r.paid_claim_at ?? ""}`).join()]} note="Only the players who have not paid yet, with what each still owes. Nobody who has paid is named. Share on WhatsApp opens WhatsApp for you to send it yourself." />
      <MessageSheet open={!!message} onClose={() => setMessage(null)} title="Preview WhatsApp message" path={`/settlements/${sid}/payments/${message?.player.id}/message`}
        queryKey={["fee", ledger, "message", message?.id, message?.balance_paise]} note={`Only for ${message?.player.full_name ?? "this player"}: their own amount. Share on WhatsApp opens WhatsApp for you to send it yourself.`} />
      <Sheet open={!!freeing} onClose={() => setFreeing(null)} title={freeing ? `No fee for ${freeing.player.full_name}?` : undefined}>
        {freeing ? (
          <div className="dash font-ui flex flex-col gap-4">
            <p className="text-[1rem]">{freeing.player.full_name.split(" ")[0]} will not be asked to pay {rs(freeing.balance_paise)}. The others' amounts stay the same, so you collect that much less. To share it among the others instead, use Edit player shares.</p>
            <div className="grid grid-cols-[auto_1fr] gap-2.5"><button type="button" className="d-btn-2 px-5" onClick={() => setFreeing(null)}>Cancel</button><button type="button" className="d-btn" disabled={free.isPending} onClick={() => free.mutate(freeing)}>{free.isPending ? "Saving…" : "Confirm"}</button></div>
          </div>
        ) : null}
      </Sheet>
    </>
  );
}

/** Notes between captain and player on one fee (e.g. "paid in cash on Sunday"). Opens on request. */
function Notes({ recordId, label = "Notes" }: { recordId: string; label?: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const q = useQuery({ queryKey: ["fee-discussion", recordId], enabled: open, queryFn: () => api<S<"DiscussionOut">[]>(`/payments/${recordId}/discussion`) });
  const post = useMutation({
    mutationFn: () => api(`/payments/${recordId}/discussion`, { method: "POST", body: { message: text.trim() } }),
    onSuccess: () => { setText(""); void qc.invalidateQueries({ queryKey: ["fee-discussion", recordId] }); },
  });
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="min-h-11 self-center text-[0.9375rem] font-semibold text-[var(--d-ink-2)] underline underline-offset-2">{label}</button>;
  const items = q.data ?? [];
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--d-line)] pt-3">
      <p className="text-[0.9375rem] font-semibold">{label}</p>
      {q.isPending ? <Skeleton className="h-10" /> : items.length ? (
        <ul className="flex max-h-40 flex-col gap-2 overflow-y-auto">
          {items.map((m) => <li key={m.id} className="text-[0.9063rem]"><span className="font-semibold">{m.author.full_name}</span> <span className="text-[var(--d-ink-2)]">· {when(m.created_at, { day: "numeric", month: "short" })}</span><br />{m.message}</li>)}
        </ul>
      ) : <p className="d-sub">No notes yet.</p>}
      <div className="flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note" aria-label="Add a note" maxLength={500} onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) post.mutate(); }}
          className="h-11 min-w-0 flex-1 rounded-[11px] border border-[var(--d-line)] bg-white px-3.5 text-[0.9375rem] outline-none focus:border-[var(--d-green)]" />
        <button type="button" className="d-btn-2 px-4" disabled={!text.trim() || post.isPending} onClick={() => post.mutate()}>Send</button>
      </div>
      {post.isError ? <Notice tone="bad">{friendly(post.error, "We couldn't send your note. Please try again.")}</Notice> : null}
    </div>
  );
}

// ------------------------------------------------------------------ player: My match fee
function PlayerFee({ info, dash, me, onChange }: { info: Info; dash?: Dashboard; me?: string; onChange: () => Promise<unknown> }) {
  const mine = dash?.records.find((r) => r.player.id === me);
  const [claiming, setClaiming] = useState(false);
  const [method, setMethod] = useState<"upi" | "cash" | "other">("upi");
  const [note, setNote] = useState("");
  const [reporting, setReporting] = useState(false);
  const [history, setHistory] = useState(false);
  const [flash, setFlash] = useState<{ text: string; tone: "ok" | "bad" } | null>(null);
  const { copied, copy } = useCopy();
  const claim = useMutation({
    mutationFn: () => api(`/settlements/${dash!.settlement.id}/payments/me/paid`, { method: "POST", body: { method, note: note.trim() || null } }),
    onSuccess: async () => { setClaiming(false); setNote(""); await onChange(); setFlash({ text: "Your captain has been told. They will confirm once they see the money.", tone: "ok" }); },
    onError: async (e) => { setClaiming(false); await onChange(); setFlash({ text: friendly(e, "We couldn't tell your captain. Please try again."), tone: "bad" }); },
  });
  if (!dash) return <><MatchCard photo={info.photo} name={info.name} line={info.line} to={info.to} /><EmptyCard title="Fees not shared yet" body="Your captain hasn't shared the fees for this match. You'll get a notification when they do." /></>;
  if (!mine) return <><MatchCard photo={info.photo} name={info.name} line={info.line} to={info.to} /><GreenCard label="You don't owe anything for this match." /></>;

  const st = dash.settlement;
  const cap = mine.captain.full_name;
  const owes = (mine.status === "pending" || mine.status === "disputed") && mine.balance_paise > 0;
  const upi = st.upi_id;
  const onPhone = typeof navigator !== "undefined" && /Android|iPhone|iPad/i.test(navigator.userAgent);
  const payUrl = upi && owes ? `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(cap)}&am=${(mine.balance_paise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`${mine.match_title} fee`)}` : null;
  const paidOn = mine.status === "paid" ? `${methodLabel(mine.method) ? `Paid by ${methodLabel(mine.method)} · ` : ""}${when(mine.updated_at, { day: "numeric", month: "short" })}` : undefined;
  return (
    <>
      <MatchCard photo={info.photo} name={info.name} line={info.line} to={info.to} />
      {mine.status === "paid" ? <GreenCard testId="my-fee" label="You're all paid up!" amount={rs(mine.amount_paise)} line={paidOn} />
        : mine.status === "exempted" ? <GreenCard testId="my-fee" label="You don't owe anything for this match." />
        : mine.status === "carried_forward" ? <GreenCard testId="my-fee" label="Moved to a later match" amount={rs(mine.amount_paise)} line={`Your captain added this to the ${mine.carried_to_match_title ?? "next match"} fee. Pay it there.`} />
        : mine.status === "disputed" ? <GreenCard testId="my-fee" label="Your captain is reviewing this payment" amount={rs(mine.balance_paise)} line={mine.dispute_reason ? `You said: “${mine.dispute_reason}”` : undefined} />
        : mine.paid_claim_at ? <GreenCard testId="my-fee" label="Waiting for your captain to confirm" amount={rs(mine.balance_paise)} line={`You said you paid ${ago(mine.paid_claim_at)}.`} />
        : mine.balance_paise <= 0 ? <GreenCard testId="my-fee" label="You don't owe anything for this match." />
        : <GreenCard testId="my-fee" label="You need to pay" amount={rs(mine.balance_paise)} line={mine.credited_paise > 0 ? `You paid ${rs(mine.credited_paise)}. ${rs(mine.balance_paise)} left to pay.` : undefined} />}
      {flash ? <Notice tone={flash.tone}>{flash.text}</Notice> : null}
      {mine.status !== "exempted" && mine.amount_paise > 0 ? (
        <section aria-label="Why this amount" className="d-card flex flex-col gap-2 px-4 pb-3 pt-3.5">
          <h2 className="d-h2">Why this amount</h2>
          <Breakdown r={mine} total />
          <p className="d-sub">The match cost {rs(st.total_expenses_paise)}, shared by {plural(st.eligible_players, "player")}.</p>
          {mine.overpaid_paise > 0 ? <Notice tone="warn">You paid {rs(mine.overpaid_paise)} more than the fee is now. Ask {cap.split(" ")[0]} about it.</Notice> : null}
        </section>
      ) : null}
      {owes ? (
        <section aria-label="Pay your captain" className="d-card flex flex-col gap-3 p-4">
          <h2 className="d-h2">Pay your captain</h2>
          <div className="flex items-center gap-3"><PlayerAvatar src={mine.captain.profile_image} name={cap} size={44} /><div className="min-w-0"><p className="text-[1.0625rem] font-semibold [overflow-wrap:anywhere]">{cap}</p><p className="d-sub">By UPI or cash, directly</p></div></div>
          {upi ? (
            <div className="flex items-center gap-2 rounded-[12px] bg-[var(--d-cream)] px-3.5 py-2.5">
              <span className="min-w-0 flex-1"><span className="block text-[0.8125rem] text-[var(--d-ink-2)]">UPI ID</span><span className="block select-all break-all text-[1rem] font-semibold">{upi}</span></span>
              <button type="button" onClick={() => void copy(upi)} className="d-link shrink-0" aria-label="Copy UPI ID"><CopyIcon size={18} />{copied ? "Copied" : "Copy"}</button>
            </div>
          ) : <p className="d-sub">{cap.split(" ")[0]} hasn't added a UPI ID. Ask them how to pay.</p>}
          {st.payment_instructions ? <p className="d-sub">“{st.payment_instructions}”</p> : null}
          {payUrl && onPhone ? <a href={payUrl} className="d-btn-2 d-press">Open a UPI app to pay {rs(mine.balance_paise)}</a> : null}
          {!mine.paid_claim_at && mine.status === "pending" ? <button type="button" className="d-btn d-press" onClick={() => { setFlash(null); setClaiming(true); }}>I've paid</button> : null}
          <p className="d-sub">OneShort doesn't take or check payments. Your captain confirms after the money reaches them. Never share a UPI PIN.</p>
        </section>
      ) : null}
      <div className="d-card divide-y divide-[var(--d-line)]">
        <ActionRow icon={<HistoryIcon size={24} />} label="Payment history" onClick={() => setHistory((v) => !v)} />
        {["pending", "paid"].includes(mine.status) ? <ActionRow icon={<AlertIcon size={24} />} label="Report a problem" onClick={() => setReporting(true)} /> : null}
      </div>
      {history ? <section aria-label="Payment history" className="d-card px-4 py-2"><PaymentHistory r={mine} /></section> : null}
      <Notes recordId={mine.id} label={`Notes with ${cap.split(" ")[0]}`} />

      <Sheet open={claiming} onClose={claim.isPending ? () => undefined : () => setClaiming(false)} title={`Tell ${cap.split(" ")[0]} you've paid`}>
        <div className="dash font-ui flex flex-col gap-4">
          <p className="text-[1rem]">You paid <strong className="tabular-nums">{rs(mine.balance_paise)}</strong>. {cap.split(" ")[0]} gets a notification and confirms it.</p>
          <div role="radiogroup" aria-label="How you paid" className="grid grid-cols-3 gap-2">
            {(["upi", "cash", "other"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)} className={cx("h-11 rounded-[11px] border text-[0.9688rem] font-semibold", method === m ? "border-[var(--d-green)] bg-[#e4f3e7] text-[var(--d-green)]" : "border-[var(--d-line)] bg-white")}>{{ upi: "UPI", cash: "Cash", other: "Other" }[m]}</button>)}
          </div>
          <label className="block"><span className="mb-1.5 block text-[0.9375rem] font-semibold">Note <span className="font-normal text-[var(--d-ink-2)]">(optional)</span></span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Paid from my wife's UPI" className="h-12 w-full rounded-[12px] border border-[var(--d-line)] bg-white px-3.5 text-[1rem] outline-none focus:border-[var(--d-green)]" /></label>
          <div className="grid grid-cols-[auto_1fr] gap-2.5"><button type="button" className="d-btn-2 px-5" disabled={claim.isPending} onClick={() => setClaiming(false)}>Cancel</button><button type="button" className="d-btn" disabled={claim.isPending} onClick={() => claim.mutate()}>{claim.isPending ? "Sending…" : "I've paid"}</button></div>
        </div>
      </Sheet>
      <Prompt open={reporting} onClose={() => setReporting(false)} title="Report a problem" body={`${cap} is told and looks into it. Reminders stop until it's sorted.`} placeholder="e.g. I paid ₹300 in cash on Sunday" minLength={3} confirm="Send to captain"
        onSubmit={async (reason) => { setReporting(false); try { await api(`/settlements/${mine.settlement_id}/payments/${mine.player.id}/dispute`, { method: "POST", body: { reason } }); await onChange(); setFlash({ text: `${cap.split(" ")[0]} has been told.`, tone: "ok" }); } catch (e) { await onChange(); setFlash({ text: friendly(e), tone: "bad" }); } }} />
    </>
  );
}

