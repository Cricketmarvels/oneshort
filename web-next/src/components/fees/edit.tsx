/**
 * Edit player shares: the three steps a captain goes through to set a match fee.
 *   1. What did the match cost?   2. Who's sharing the cost?   3. Check the fees
 * Nothing reaches players until "Share fees with players". Changes are saved as a draft as they are made; the
 * fees already shared stay as they are until the draft is shared, and "Discard changes" throws the draft away.
 * All amounts come from the server's calculation: this file only collects the captain's choices.
 */
import { formatPaise, rupeesToPaise, type S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";

import { Badge, CATS, Check, ErrorBox, matchPerson, Money, Note, parseDuesList, Row, Section, ShareBox, Sheet, UPI_RE, type Person } from "@/components/money-bits";
import { Avatar, Button, Card, Chip, Field, Icon, Kicker, Muted, Segmented, Skeleton, TextArea, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { when } from "@/lib/format";

type Expense = S<"ExpenseOut">;
type Settlement = S<"SettlementOut">;
type Side = S<"FeeSideOut">;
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
export type EditStep = 1 | 2 | 3;

const norm = (n: string) => n.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
const shortDay = (iso?: string | null) => (iso ? when(iso, { day: "numeric", month: "short" }) : "");
const extrasOf = (st?: Settlement): Extra[] => (st?.lines ?? []).filter((l) => l.added).map((l) => (
  l.guest ? { key: l.player.id, name: l.player.full_name, guest_id: l.player.id } : { key: l.player.id, name: l.player.full_name, user_id: l.player.id }));

const STEPS: Record<EditStep, { title: string; hint: string }> = {
  1: { title: "What did the match cost?", hint: "Add the ground, balls and anything else you paid for." },
  2: { title: "Who's sharing the cost?", hint: "Everyone ticked splits it equally, unless you set a different amount for someone." },
  3: { title: "Check the fees", hint: "Nothing is sent to players until you share." },
};

export function EditShares({ ledger, side, expenses, draft, published, onChange, syncing, step, onStep, onShared }: {
  ledger: string; side?: Side; expenses: Expense[]; draft?: Settlement; published?: Settlement; onChange: () => void; syncing: boolean;
  step: EditStep; onStep: (s: EditStep) => void; onShared: () => void;
}) {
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
  const total = expenses.reduce((a, e) => a + e.amount_paise, 0);
  const count = people.length;
  const go = (n: EditStep) => { onStep(n); window.scrollTo({ top: 0 }); };
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Steps" className="flex items-center gap-2">
        {([1, 2, 3] as const).map((n) => (
          <button key={n} type="button" aria-current={step === n ? "step" : undefined} aria-label={`Step ${n}: ${STEPS[n].title}`} onClick={() => go(n)}
            className="flex h-11 flex-1 items-center"><span className={cx("h-1.5 w-full rounded-full", n <= step ? "bg-[var(--d-green)]" : "bg-[var(--d-track)]")} /></button>
        ))}
      </nav>
      <div>
        <p className="text-[0.8125rem] font-semibold text-[var(--d-ink-2)]">Step {step} of 3</p>
        <h2 className="d-h2 mt-0.5">{STEPS[step].title}</h2>
        <p className="d-sub mt-1">{STEPS[step].hint}</p>
      </div>
      {step === 1 ? (
        <>
          <Expenses ledger={ledger} expenses={expenses} onChange={onChange} />
          <button type="button" className="d-btn d-press" disabled={!expenses.length} onClick={() => go(2)}>Continue</button>
          {!expenses.length ? <p className="d-sub text-center">Add at least one cost to continue.</p> : null}
        </>
      ) : null}
      {step === 2 ? (
        <>
          {side ? <Squad key={side.members.map((m) => `${m.user.id}${m.in_squad}${m.contribution_type}`).join()} side={side} onChange={onChange} /> : null}
          <Players adding={adding} setAdding={setAdding} squad={side ? null : squad} loading={!side && roster.isPending} ticked={picked} extras={extras}
            onTick={(id) => { setTicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]); setChanged(true); }}
            onAll={(on) => { setTicked(on ? squad.map((e) => e.player.id) : []); setChanged(true); }}
            onAdd={(x) => { setExtras([...extras, x]); setChanged(true); }}
            onRemove={(key) => { setExtras(extras.filter((x) => x.key !== key)); setChanged(true); }} />
          <CustomFees people={people} free={free} fees={feeMap} equalPaise={base?.individual_contribution_paise}
            onFee={(key, typed) => { setFees({ ...feeMap, [key]: typed }); setChanged(true); }} />
          {allDues.length ? <PreviousDues here={allDues.filter(isHere)} away={allDues.filter((d) => !isHere(d))} chosen={carryIds} onToggle={toggleCarry} /> : null}
          <OutsideDues people={people} rows={outsideRows} onRows={editOutside} onUpi={setUpiFromList}
            onAddGuest={(name) => { setExtras([...extras, { key: `guest-${name.toLowerCase()}`, name }]); setChanged(true); return `name:${name}`; }} />
          <div className="d-card flex items-center justify-between px-4 py-3" role="status">
            <span className="text-[0.9375rem] text-[var(--d-ink-2)]">{count} {count === 1 ? "player" : "players"} · match cost</span>
            <Money paise={total} className="text-[1.0625rem]" />
          </div>
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" className="d-btn-2 d-press px-5" onClick={() => go(1)}>Back</button>
            <button type="button" className="d-btn d-press" disabled={!count} onClick={() => go(3)}>Continue</button>
          </div>
        </>
      ) : null}
      {/* Always mounted: it saves the draft as the captain changes things on any step. It only shows on step 3. */}
      <Split show={step === 3} syncing={syncing || roster.isFetching} upiFromList={upiFromList} ledger={ledger} draft={draft} published={published} hasExpenses={expenses.length > 0} who={who} changed={changed}
        onAddPlayer={() => { setAdding(true); go(2); }}
        onCalculated={(st) => {
          // the saved fees are the source of truth from here: put them in place before dropping the edits
          qc.setQueryData<Settlement[]>(["fee", ledger, "settlements"], (old) => [st, ...(old ?? []).filter((v) => v.id !== st.id)]);
          resetEdits();
        }}
        onStatusQuo={(st) => {
          qc.setQueryData<Settlement[]>(["fee", ledger, "settlements"], (old) => [st, ...(old ?? []).filter((v) => v.id !== st.id && v.settlement_status !== "draft")]);
          resetEdits();
        }}
        onChange={onChange} onPublished={onShared} onBack={() => go(2)} />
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
    <Section title="Match costs" action={expenses.length ? <span className="text-[0.9375rem] text-[var(--d-ink-2)]">Total <Money paise={total} className="text-lead" /></span> : undefined}>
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
        )) : <Muted className="py-2">Nothing added yet. Start with the ground booking.</Muted>}
      </Card>
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-1.5">{CATS.map((c) => <Chip key={c.v} on={cat === c.v} onClick={() => setCat(c.v)}>{c.l}</Chip>)}</div>
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <Field label="Description (optional)" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={CATS.find((c) => c.v === cat)!.l} maxLength={60} />
          <Field label="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="3000" onKeyDown={(e) => { if (e.key === "Enter" && valid) add.mutate(); }} />
        </div>
        <Button size="sm" variant="secondary" icon="add" disabled={!valid} loading={add.isPending} onClick={() => add.mutate()}>Add cost</Button>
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
    <Section title="Your squad" hint={`${side.team_name} pays its own share. Pick the players splitting it; mark anyone playing for free.`}>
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
function Players({ adding, setAdding, squad, loading, ticked, extras, onTick, onAll, onAdd, onRemove }: {
  adding: boolean; setAdding: (v: boolean) => void; squad: S<"RosterEntryOut">[] | null; loading: boolean; ticked: string[]; extras: Extra[];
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
    <Section title={`Players (${count})`} hint={squad ? "Untick anyone who didn't play. Add anyone who joined late." : "Add anyone outside the squad who should share the cost."}>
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
  if (!open) return <Button variant="secondary" size="sm" icon="price_change" className="self-start" onClick={() => setOpen(true)}>Set different amounts</Button>;
  return (
    <Card className="py-3">
      <div className="flex items-center pb-1"><Kicker className="flex-1">Different amounts{set ? ` (${set})` : ""}</Kicker>
        <button type="button" aria-label="Hide different fees" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="expand_less" size={22} /></button></div>
      <Muted className="pb-2">Leave blank to split equally{equalPaise ? ` (now ${formatPaise(equalPaise)} each)` : ""}. Type 0 if someone plays free, or an amount such as 250. The others share what is left.</Muted>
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
                : n === 0 ? <span className="block text-small text-ink-2">Plays free</span> : n ? <span className="block text-small text-ink-2">Pays {formatPaise(rupeesToPaise(String(n)))}</span> : null}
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
function PreviousDues({ here, away, chosen, onToggle }: { here: Due[]; away: Due[]; chosen: string[]; onToggle: (ids: string[], on: boolean) => void }) {
  const ids = (d: Due) => d.items.map((i) => i.record_id);
  const allIds = here.flatMap(ids);
  const allOn = allIds.length > 0 && allIds.every((id) => chosen.includes(id));
  const added = here.filter((d) => ids(d).every((id) => chosen.includes(id))).reduce((a, d) => a + d.total_paise, 0);
  return (
    <Section title="Earlier dues" hint={here.length ? "These players still owe from earlier matches. Tick to add it to what they pay now. It is never counted twice: the old fee is marked as moved here." : "Nobody playing this match owes from earlier matches."}>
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
      {away.length ? <Muted>Also unpaid, not playing this match: {away.slice(0, 6).map((d) => `${d.name} ${formatPaise(d.total_paise)}`).join(", ")}{away.length > 6 ? ` and ${away.length - 6} more` : ""}. Remind them from their old match.</Muted> : null}
    </Section>
  );
}

/**
 * Dues kept outside OneShort: paste the WhatsApp list of pending fees. Each line is matched to a player in this
 * split; what they owe is added to their fee here, an advance is taken off. Everyone else on the list is kept as
 * "not playing this match": shown in the group message under their own heading, charged nowhere, and carried to
 * the team's next split.
 */
function OutsideDues({ people, rows, onRows, onUpi, onAddGuest }: { people: Person[]; rows: Outside[]; onRows: (r: Outside[]) => void; onUpi: (u: string) => void; onAddGuest: (name: string) => string }) {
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
    <Section title="Dues from your WhatsApp list" hint="Keep a list of unpaid fees in WhatsApp? Paste it here. Anyone playing this match gets it added to their fee, and advances are taken off. Everyone else stays on the list for your next match.">
      <Card className="flex flex-col gap-3">
        <TextArea label="Paste list" value={text} onChange={(e) => setText(e.target.value)} placeholder={"2. Ajay Sinha - 600\n5. Mohit - 588 + 500 = 1088\n10. Abhishek Tyagi - 577 (advance)"} />
        <Button size="sm" icon="content_paste" disabled={!text.trim()} onClick={parse}>Read list</Button>
        <Note text={read} />
        {upi ? <Button variant="secondary" size="sm" onClick={() => { onUpi(upi); setUpi(null); }}>Use UPI ID {upi} for these fees</Button> : null}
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

function Split({ show, syncing, upiFromList, ledger, draft, published, hasExpenses, who, changed, onAddPlayer, onCalculated, onStatusQuo, onChange, onPublished, onBack }: {
  /** The saved split or squad is still being re-read: nothing is calculated from a copy that may be out of date. */
  syncing: boolean;
  /** Step 3 is on screen. Off screen it still saves the draft. */
  show: boolean; onBack: () => void;
  upiFromList?: string | null; ledger: string; draft?: Settlement; published?: Settlement; hasExpenses: boolean; who: WhoPays; changed: boolean; onAddPlayer: () => void;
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
    onSuccess: (st) => { setRounding(null); setInstructions(null); setUpi(null); setReason(""); onStatusQuo(st); onChange(); setAsking(false); setNote({ text: "Changes discarded. Players still see the last shared fees.", tone: "neutral" }); },
    onError: (e) => { setAsking(false); setNote({ text: errorText(e), tone: "bad" }); },
  });
  const [asking, setAsking] = useState(false);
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
    onSuccess: () => { onChange(); onPublished(); },
    onError: (e) => setNote({ text: errorText(e), tone: "bad" }),
  });
  const upiBlank = upi.trim() === "";
  if (!show) return null;
  const lines = draft?.lines ?? [];
  const asked = lines.reduce((a, l) => a + l.amount_paise, 0);
  const paidAlready = lines.reduce((a, l) => a + (l.credited_paise ?? 0), 0);
  const earlier = (draft?.carried_paise ?? 0) + lines.reduce((a, l) => a + Math.max(0, l.prior_paise ?? 0), 0);
  return (
    <Section title={published ? "Updated fees" : "The fees"} hint={!hasExpenses ? "Add at least one match cost first." : undefined}>
      {draft ? (
        <div className="d-card divide-y divide-[var(--d-line)] px-4" data-testid="fee-review">
          <ReviewRow label="Match cost" value={formatPaise(draft.total_expenses_paise)} />
          <ReviewRow label="Players paying" value={String(draft.eligible_players)} />
          {earlier ? <ReviewRow label="Earlier dues added" value={formatPaise(earlier)} /> : null}
          {paidAlready ? <ReviewRow label="Already paid" value={formatPaise(paidAlready)} /> : null}
          <ReviewRow label="Still to pay in total" value={formatPaise(Math.max(0, asked - paidAlready))} strong />
        </div>
      ) : null}
      <Card className="flex flex-col gap-4">
        <div>
          <Kicker className="mb-2">Rounding</Kicker>
          <Segmented label="Rounding" value={rounding} onChange={setRounding} options={[{ value: "exact_paise", label: "Exact" }, { value: "round_up_rupee", label: "Round up to ₹1" }]} />
        </div>
        <Field label="Your UPI ID" value={upi} onChange={(e) => setUpi(e.target.value.replace(/\s/g, ""))} placeholder="e.g. rahul@okaxis or 9876543210@ybl" autoCapitalize="none" autoCorrect="off" inputMode="email" maxLength={100} leading="qr_code_2"
          error={upiOk ? null : "That doesn't look like a UPI ID. It should look like name@bank."} hint={upiOk ? "Shown in the WhatsApp message so players can pay you straight away. Remembered for next time. Never share your UPI PIN." : undefined} />
        <Field label="Other payment note (optional)" value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Cash at the ground is fine too" maxLength={300} />
        {published ? <Field label="What changed? (optional)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Umpire fee added" maxLength={120} /> : null}
        <Button variant="secondary" disabled={!hasExpenses || nobody || !upiOk || syncing} loading={calc.isPending} onClick={() => calc.mutate(undefined, { onSuccess: () => setNote({ text: "Draft saved. Players have not been told yet.", tone: "neutral" }) })}>Save draft</Button>
        {nobody ? <p className="text-small text-warn">Tick or add at least one player.</p> : null}
        {note ? <Note text={note.text} tone={note.tone} /> : null}
      </Card>
      {draft ? (
        <Card className="py-3">
          <div className="flex pb-2"><Kicker className="flex-1">Each player · {draft.eligible_players} paying</Kicker><Kicker>{formatPaise(asked)}</Kicker></div>
          <ul className="divide-y divide-line">
            {draft.lines.map((l) => {
              const earlier = Math.min(l.amount_paise, l.carried_paise + Math.max(0, l.prior_paise));
              const tag = [l.guest ? "Guest" : null, !l.eligible ? "Plays free" : l.adjusted ? "Own amount" : null].filter(Boolean).join(" · ") || null;
              return (
                <li key={l.player.id} className="flex items-start gap-3 py-2.5">
                  <Avatar src={mediaUrl(l.player.profile_image)} name={l.player.full_name} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold [overflow-wrap:anywhere]">{l.player.full_name}{tag ? <span className="font-normal text-muted"> · {tag}</span> : null}</span>
                    {earlier > 0 ? <span className="block text-small text-muted">Includes {formatPaise(earlier)} earlier dues</span> : null}
                    {l.prior_paise < 0 ? <span className="block text-small text-muted">{formatPaise(-l.prior_paise)} paid in advance taken off</span> : null}
                    {l.credited_paise ? <span className="block text-small text-ok">{l.credited_paise >= l.amount_paise ? "Paid" : `Paid ${formatPaise(l.credited_paise)} · ${formatPaise(l.amount_paise - l.credited_paise)} left`}</span> : null}
                  </span>
                  <Money paise={l.amount_paise} muted={!l.eligible && !l.amount_paise} />
                </li>
              );
            })}
          </ul>
          {draft.rounding_adjustment_paise ? <Muted className="pt-2">Rounding up adds {formatPaise(draft.rounding_adjustment_paise)} in total.</Muted> : null}
          {draft.carried_paise ? <Muted className="pt-2">Includes {formatPaise(draft.carried_paise)} unpaid from earlier matches. Once you share, those old fees show as moved here, so nobody is asked twice.</Muted> : null}
          <Button variant="ghost" size="sm" icon="person_add" className="mt-2" onClick={onAddPlayer}>Someone missing? Add player</Button>
          {changed ? <Muted className="pt-2">Updating the fees…</Muted> : null}
          {upiBlank ? <Muted className="pt-2">Add your UPI ID so players know where to pay.</Muted> : null}
        </Card>
      ) : hasExpenses && !nobody ? <Skeleton className="h-32" /> : null}
      {draft ? (
        <div className="flex flex-col gap-2.5">
          <button type="button" className="d-btn d-press" disabled={changed || syncing || publish.isPending || calc.isPending} onClick={() => publish.mutate(draft.id)}>{publish.isPending ? "Sharing…" : published ? "Share updated fees" : "Share fees with players"}</button>
          <p className="d-sub text-center">Players on OneShort get a notification with their amount.</p>
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" className="d-btn-2 d-press" onClick={onBack}>Back</button>
        {revising ? <button type="button" className="d-btn-2 d-press" disabled={calc.isPending || publish.isPending || quo.isPending} onClick={() => setAsking(true)}>Discard changes</button> : <span />}
      </div>
      <Sheet open={asking} onClose={() => setAsking(false)} title="Discard your changes?">
        <p className="text-body text-ink-2">Players will continue to see the last shared fees. Payments already recorded are not affected.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setAsking(false)}>Keep editing</Button>
          <Button loading={quo.isPending} onClick={() => quo.mutate()}>Discard changes</Button>
        </div>
      </Sheet>
      {draft && !changed ? <GroupMessage ledger={ledger} settlementId={draft.id} stamp={`${draft.total_assigned_paise}-${draft.carried_paise}-${draft.prior_paise}-${draft.lines.length}-${draft.payment_instructions ?? ""}-${draft.upi_id ?? ""}`}
        note="Ready to paste in your team group." /> : null}
    </Section>
  );
}

/** The split as one tidy WhatsApp message (built by the server), with Copy and WhatsApp buttons. */
/** The ready-to-paste group message, in a section that opens and closes (closed while collecting, so the
 * dashboard stays on top). The message is only fetched once it is opened. */
function ReviewRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className="flex items-baseline justify-between gap-3 py-3"><span className={cx("text-[0.9375rem]", strong ? "font-semibold" : "text-[var(--d-ink-2)]")}>{label}</span><span className={cx("tabular font-semibold", strong && "text-[1.0625rem]")}>{value}</span></div>;
}

export function GroupMessage({ ledger, settlementId, stamp, note, defaultOpen = false }: { ledger: string; settlementId: string; stamp: string; note?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const msg = useQuery({ queryKey: ["fee", ledger, "share", settlementId, stamp], queryFn: () => api<S<"ShareOut">>(`/settlements/${settlementId}/share`), enabled: open });
  const id = `group-msg-${settlementId}`;
  return (
    <Card className="p-0">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="forum" size={22} /></span>
        <span className="min-w-0 flex-1"><span className="block text-lead font-semibold">Preview WhatsApp message</span><span className="block text-micro text-ink-2">{open ? (note ?? "Ready to paste in your team group.") : "Tap to open the message"}</span></span>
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
