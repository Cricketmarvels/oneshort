/**
 * Community profile: join (with guidelines) or leave, then Events / Announcements / Discussion / Members /
 * Teams / Rankings. Members post, vote in polls, report and block; moderators approve requests, set roles,
 * remove or ban, and remove posts. Mirrors mobile/src/app/community/[id].tsx.
 */
import { fmtRating } from "@/lib/format";
import type { S } from "@cm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { type Community, type Post, type PostType, EventCard, PostCard, PostOptions, Sheet, Tag, cap, shareText } from "@/components/community-bits";
import { Page, Reveal } from "@/components/motion";
import { BackButton } from "@/components/shell";
import { Avatar, Button, Card, Empty, Field, Icon, Kicker, Muted, Segmented, Skeleton, cx } from "@/components/ui";
import { api, errorText, mediaUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Tab = "events" | "announcements" | "discussion" | "members" | "teams" | "rankings";
const TABS: { v: Tab; l: string }[] = [
  { v: "events", l: "Events" }, { v: "announcements", l: "Announcements" }, { v: "discussion", l: "Discussion" },
  { v: "members", l: "Members" }, { v: "teams", l: "Teams" }, { v: "rankings", l: "Rankings" },
];

function useFlash() {
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const show = (text: string, bad = false) => { setMsg({ text, bad }); window.setTimeout(() => setMsg(null), 2600); };
  const node = (
    <AnimatePresence>{msg ? (
      <motion.div key="flash" role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
        className={cx("fixed inset-x-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[520px] rounded-2xl px-4 py-3 text-small font-semibold shadow-card", msg.bad ? "bg-bad-soft text-bad" : "bg-ink text-bg")}>
        {msg.text}
      </motion.div>
    ) : null}</AnimatePresence>
  );
  return { show, node };
}

export default function CommunityDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const flash = useFlash();
  const c = useQuery({ queryKey: ["community", id], queryFn: () => api<Community>(`/communities/${id}`) });
  const [tab, setTab] = useState<Tab>("events");
  const [joinOpen, setJoinOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["community", id] }); void qc.invalidateQueries({ queryKey: ["communities"] }); void qc.invalidateQueries({ queryKey: ["community-feed"] }); };
  const join = useMutation({
    mutationFn: () => api<Community>(`/communities/${id}/join`, { method: "POST", body: { accept_guidelines: true } }),
    onSuccess: (r) => { setJoinOpen(false); refresh(); flash.show(r.my_status === "pending" ? "Request sent. A moderator will review it." : `Welcome to ${r.name}.`); },
    onError: (e) => { setJoinOpen(false); flash.show(`Couldn't join: ${errorText(e)}`, true); },
  });
  const leave = useMutation({
    mutationFn: () => api(`/communities/${id}/leave`, { method: "POST" }),
    onSuccess: () => { setLeaveOpen(false); refresh(); flash.show("You left the community."); },
    onError: (e) => { setLeaveOpen(false); flash.show(`Couldn't leave: ${errorText(e)}`, true); },
  });

  if (c.isPending) return <Page><div className="pt-2"><BackButton to="/community" /></div><Skeleton className="mt-4 h-44 rounded-card" /><Skeleton className="mt-4 h-8 w-2/3" /><Skeleton className="mt-2 h-5 w-1/2" /></Page>;
  if (c.isError) return <Page><div className="pt-2"><BackButton to="/community" /></div><Empty icon="cloud_off" title="Couldn't load this community" body={errorText(c.error)} action={<Button variant="secondary" onClick={() => void c.refetch()}>Try again</Button>} /></Page>;
  const com = c.data;
  const member = !!com.my_role;
  const canRead = com.visibility === "public" || member;
  const where = [...new Set([com.area, com.city].filter(Boolean))].join(", ");
  const share = async () => {
    const r = await shareText(`${com.name} on OneShort, ${com.member_count} members`, `${location.origin}/community/${com.id}`);
    if (r === "copied") flash.show("Link copied");
  };

  return (
    <Page>
      <div className="flex items-center justify-between pt-2">
        <BackButton to="/community" />
        <Button variant="ghost" size="sm" icon="ios_share" onClick={() => void share()}>Share</Button>
      </div>

      <Reveal className="mt-4">
        <div className="relative h-40 overflow-hidden rounded-card hairline">
          <img src="/images/club-ground.jpg" alt="" className="size-full object-cover" />
        </div>
        <div className="-mt-10 ml-4 grid size-20 place-items-center rounded-full bg-surface ring-4 ring-bg shadow-card">
          <span className="grid size-16 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name="diversity_3" size={32} /></span>
        </div>
      </Reveal>

      <Reveal delay={0.05} className="mt-3 flex flex-col gap-3">
        <div>
          <h1 className="text-display break-words">{com.name}</h1>
          <p className="text-small text-ink-2">{com.member_count} member{com.member_count === 1 ? "" : "s"}{where ? ` · ${where}` : ""}{com.team_count ? ` · ${com.team_count} teams` : ""}</p>
        </div>
        {com.description ? <p className="text-body text-ink-2 whitespace-pre-line">{com.description}</p> : null}
        <div className="flex flex-wrap gap-1.5">
          <Tag>{cap(com.kind)}</Tag>
          {com.visibility === "private" ? <Tag icon="lock">Private</Tag> : <Tag icon="public">Public</Tag>}
          {com.my_role ? <Tag tone="accent">You: {cap(com.my_role)}</Tag> : null}
        </div>
        {!member ? (
          com.my_status === "pending" ? <Tag tone="warn" icon="hourglass_top">Request pending approval</Tag>
            : com.my_status === "banned" ? <Tag tone="bad" icon="block">You can't join this community</Tag>
            : <Button size="lg" full icon="how_to_reg" onClick={() => setJoinOpen(true)}>{com.visibility === "private" ? "Request to join" : "Join community"}</Button>
        ) : null}
      </Reveal>

      <div className="mt-7">
        {!canRead ? (
          <Empty icon="lock" title="Private community" body="Members see events, announcements and discussions. Request to join to take part." />
        ) : (
          <>
            <div role="tablist" aria-label="Community sections" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto border-b border-line px-4">
              {TABS.map((t) => (
                <button key={t.v} role="tab" type="button" aria-selected={tab === t.v} onClick={() => setTab(t.v)}
                  className={cx("relative min-h-11 shrink-0 px-3 text-small font-semibold transition-colors", tab === t.v ? "text-ink" : "text-muted")}>
                  {t.l}
                  {tab === t.v ? <motion.span layoutId="community-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" /> : null}
                </button>
              ))}
            </div>
            <div className="mt-5">
              {tab === "events" ? <Feed com={com} only={["match", "tournament"]} flash={flash.show} />
                : tab === "announcements" ? <Feed com={com} only={["announcement"]} flash={flash.show} />
                : tab === "discussion" ? <Feed com={com} only={["post", "poll"]} flash={flash.show} />
                : tab === "members" ? <Members com={com} flash={flash.show} />
                : tab === "teams" ? <Teams com={com} flash={flash.show} />
                : <Rankings id={com.id} />}
            </div>
          </>
        )}
      </div>

      <Card className="mt-8 flex flex-col gap-2 bg-surface-2 p-4 shadow-none">
        <div className="flex items-center gap-1.5 text-muted"><Icon name="shield" size={18} /><Kicker>Safety</Kicker></div>
        {com.guidelines ? <Muted>Guidelines: {com.guidelines}</Muted> : null}
        <Muted className="text-muted">{com.disclaimer}</Muted>
        {member && com.my_role !== "owner" ? <Button variant="ghost" size="sm" icon="logout" className="self-start -ml-3" onClick={() => setLeaveOpen(true)}>Leave community</Button> : null}
      </Card>

      <Sheet open={joinOpen} onClose={() => setJoinOpen(false)} title={`Join ${com.name}?`}>
        {com.guidelines ? <><Kicker>Community guidelines</Kicker><p className="text-body whitespace-pre-line">{com.guidelines}</p></> : null}
        <p className="text-small text-ink-2">{com.disclaimer}</p>
        <div className="mt-2 flex flex-col gap-2">
          <Button full loading={join.isPending} onClick={() => join.mutate()}>I agree, join</Button>
          <Button full variant="secondary" onClick={() => setJoinOpen(false)}>Not now</Button>
        </div>
      </Sheet>
      <Sheet open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Leave this community?">
        <Muted>You can join again later.</Muted>
        <div className="mt-2 flex flex-col gap-2">
          <Button full variant="danger" loading={leave.isPending} onClick={() => leave.mutate()}>Leave</Button>
          <Button full variant="secondary" onClick={() => setLeaveOpen(false)}>Stay</Button>
        </div>
      </Sheet>
      {flash.node}
    </Page>
  );
}

type Flash = (text: string, bad?: boolean) => void;

function Feed({ com, only, flash }: { com: Community; only: PostType[]; flash: Flash }) {
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const key = ["community", com.id, "feed"];
  const feed = useQuery({ queryKey: key, queryFn: () => api<Post[]>(`/communities/${com.id}/feed`) });
  const types: { v: PostType; l: string; icon: string; staff?: boolean }[] = [
    { v: "post", l: "Post", icon: "edit_note" }, { v: "match", l: "Match", icon: "sports_cricket" }, { v: "announcement", l: "Announcement", icon: "campaign", staff: true },
    { v: "poll", l: "Poll", icon: "ballot", staff: true }, { v: "tournament", l: "Tournament", icon: "trophy", staff: true },
  ];
  const allowed = types.filter((t) => only.includes(t.v) && (!t.staff || com.can_moderate));
  const [type, setType] = useState<PostType>(allowed[0]?.v ?? only[0]!);
  const [body, setBody] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [eventAt, setEventAt] = useState("");
  const [focus, setFocus] = useState<Post | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const reload = () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["community-feed"] }); };
  const isEvent = type === "match" || type === "tournament";
  const pollOk = type !== "poll" || options.filter((o) => o.trim()).length >= 2;

  const post = useMutation({
    mutationFn: () => api<Post>(`/communities/${com.id}/posts`, { method: "POST", body: {
      type, body: body.trim(),
      poll_options: type === "poll" ? options.filter((o) => o.trim()).map((text) => ({ text: text.trim() })) : [],
      event_at: isEvent && eventAt ? new Date(eventAt).toISOString() : null,
    } }),
    onSuccess: () => { setBody(""); setOptions(["", ""]); setEventAt(""); reload(); flash("Posted"); },
    onError: (e) => flash(`Couldn't post: ${errorText(e)}`, true),
  });
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); setResult(done); reload(); window.setTimeout(() => setFocus(null), 900); }
    catch (e) { setResult(errorText(e)); }
    finally { setBusy(false); }
  };
  const vote = (p: Post, i: number) => api(`/communities/${com.id}/posts/${p.id}/vote`, { method: "POST", body: { option: i } }).then(reload, (e: unknown) => flash(errorText(e), true));

  const items = (feed.data ?? []).filter((p) => only.includes(p.type));
  return (
    <div className="flex flex-col gap-3">
      {com.my_role && allowed.length ? (
        <Card className="flex flex-col gap-3 p-4">
          {allowed.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {allowed.map((t) => (
                <button key={t.v} type="button" aria-pressed={type === t.v} onClick={() => setType(t.v)}
                  className={cx("inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-small font-semibold", type === t.v ? "bg-accent text-on-accent" : "bg-surface-2 text-ink-2")}>
                  <Icon name={t.icon} size={16} />{t.l}
                </button>
              ))}
            </div>
          ) : null}
          <textarea aria-label="Write a post" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={3}
            placeholder={type === "poll" ? "Ask a question…" : isEvent ? "What, where, and who should come…" : "Share with the community…"}
            className="w-full resize-none rounded-2xl bg-surface-2 px-4 py-3 text-body outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
          {isEvent ? <Field label="When (optional)" type="datetime-local" value={eventAt} onChange={(e) => setEventAt(e.target.value)} leading="event" /> : null}
          {type === "poll" ? (
            <div className="flex flex-col gap-2">
              {options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input aria-label={`Option ${i + 1}`} value={o} maxLength={80} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`}
                    className="h-11 min-w-0 flex-1 rounded-xl bg-surface px-3.5 text-body hairline outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
                  {options.length > 2 ? <button type="button" aria-label={`Remove option ${i + 1}`} onClick={() => setOptions(options.filter((_, j) => j !== i))} className="grid size-11 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="close" size={20} /></button> : null}
                </div>
              ))}
              {options.length < 6 ? <Button variant="ghost" size="sm" icon="add" className="self-start -ml-3" onClick={() => setOptions([...options, ""])}>Add option</Button> : null}
            </div>
          ) : null}
          <Button size="sm" icon="send" className="self-end" disabled={!body.trim() || !pollOk} loading={post.isPending} onClick={() => post.mutate()}>Post</Button>
        </Card>
      ) : !com.my_role ? <Muted>Join to post, vote and organise games.</Muted> : null}

      {feed.isPending ? [0, 1].map((i) => <Skeleton key={i} className="h-32 rounded-card" />)
        : feed.isError ? <p className="rounded-card bg-bad-soft p-4 text-small text-bad">{errorText(feed.error)}</p>
        : !items.length ? (
          <Empty icon={only.includes("match") ? "event" : only.includes("announcement") ? "campaign" : "forum"}
            title={only.includes("match") ? "No upcoming events" : only.includes("announcement") ? "No announcements yet" : "No discussions yet"}
            body={only.includes("match") ? "Matches and tournaments shared here show up as events." : "Start the conversation: share a game, ask for a player or post an update."} />
        ) : items.map((p) => only.includes("match") ? (
          <div key={p.id} className="relative">
            <EventCard p={p} />
            <button type="button" aria-label="Post options" onClick={() => { setFocus(p); setResult(null); }} className="absolute right-2 top-2 grid size-11 place-items-center rounded-full text-muted hover:bg-surface-2"><Icon name="more_horiz" size={20} /></button>
          </div>
        ) : (
          <PostCard key={p.id} p={p} onVote={com.my_role ? (i) => void vote(p, i) : undefined} onMore={() => { setFocus(p); setResult(null); }} />
        ))}

      <Sheet open={!!focus} onClose={() => setFocus(null)} title="Post options">
        {focus ? (
          <PostOptions post={focus} mine={focus.author.id === me?.id} busy={busy} result={result}
            onRemove={() => void act(() => api(`/communities/${com.id}/posts/${focus.id}`, { method: "DELETE" }), "Post removed.")}
            onHide={() => void act(() => api(`/communities/posts/${focus.id}/hide`, { method: "POST" }), "Hidden from your feeds.")}
            onReport={(reason) => void act(() => api(`/communities/${com.id}/posts/${focus.id}/report`, { method: "POST", body: { reason } }), "Thanks. Moderators will review it.")}
            onBlock={() => void act(() => api(`/users/${focus.author.id}/block`, { method: "POST" }), "Blocked. You won't see their posts.")} />
        ) : null}
      </Sheet>
    </div>
  );
}

const RANK: Record<string, number> = { owner: 4, admin: 3, moderator: 2, member: 1 };

function Members({ com, flash }: { com: Community; flash: Flash }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [status, setStatus] = useState<"active" | "pending">("active");
  const q = useQuery({ queryKey: ["community", com.id, "members", status], queryFn: () => api<S<"CommunityMemberOut">[]>(`/communities/${com.id}/members`, { query: { status } }) });
  const [focus, setFocus] = useState<S<"CommunityMemberOut"> | null>(null);
  const [busy, setBusy] = useState(false);
  const myRank = RANK[com.my_role ?? ""] ?? 0;
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); setFocus(null); flash(done); void qc.invalidateQueries({ queryKey: ["community", com.id] }); }
    catch (e) { flash(`Couldn't do that: ${errorText(e)}`, true); }
    finally { setBusy(false); }
  };
  const base = (uid: string) => `/communities/${com.id}/members/${uid}`;
  const role = (uid: string, r: string, label: string) => void act(() => api(`${base(uid)}/role`, { method: "PUT", body: { role: r } }), label);

  return (
    <div className="flex flex-col gap-3">
      {com.can_moderate ? <Segmented label="members" value={status} onChange={setStatus} options={[{ value: "active", label: "Members" }, { value: "pending", label: "Requests" }]} /> : null}
      {q.isPending ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-card" />)
        : q.isError ? <p className="rounded-card bg-bad-soft p-4 text-small text-bad">{errorText(q.error)}</p>
        : !q.data.length ? <Empty icon="groups" title={status === "pending" ? "No pending requests" : "No members"} />
        : (
          <div className="overflow-hidden rounded-card bg-surface hairline">
            {q.data.map((m) => {
              const manage = status === "active" && myRank > (RANK[m.role] ?? 0);
              return (
                <div key={m.user.id} className="border-b border-line last:border-0">
                  <button type="button" onClick={() => (manage ? setFocus(m) : nav(`/player/${m.user.id}`))} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2">
                    <Avatar src={mediaUrl(m.user.profile_image)} name={m.user.full_name} size={42} />
                    <span className="min-w-0 flex-1 truncate text-body font-semibold">{m.user.full_name}</span>
                    {m.role !== "member" ? <Tag tone={m.role === "owner" ? "ok" : "accent"}>{cap(m.role)}</Tag> : null}
                    <Icon name={manage ? "more_horiz" : "chevron_right"} size={20} className="text-muted" />
                  </button>
                  {status === "pending" ? (
                    <div className="flex gap-2 px-4 pb-3">
                      <Button size="sm" full icon="check" disabled={busy} onClick={() => void act(() => api(`${base(m.user.id)}/approve`, { method: "POST" }), `${m.user.full_name} approved`)}>Approve</Button>
                      <Button size="sm" full variant="secondary" disabled={busy} onClick={() => void act(() => api(`${base(m.user.id)}/decline`, { method: "POST" }), "Request declined")}>Decline</Button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

      <Sheet open={!!focus} onClose={() => setFocus(null)} title={focus?.user.full_name ?? ""}>
        {focus ? (
          <>
            <Button variant="secondary" icon="person" onClick={() => { setFocus(null); nav(`/player/${focus.user.id}`); }}>View profile</Button>
            {com.can_admin && focus.role === "member" ? <Button variant="secondary" icon="gavel" disabled={busy} onClick={() => role(focus.user.id, "moderator", "Now a moderator")}>Make moderator</Button> : null}
            {com.my_role === "owner" && focus.role !== "admin" ? <Button variant="secondary" icon="admin_panel_settings" disabled={busy} onClick={() => role(focus.user.id, "admin", "Now an admin")}>Make admin</Button> : null}
            {com.can_admin && focus.role !== "member" && (focus.role !== "admin" || com.my_role === "owner") ? <Button variant="secondary" icon="person" disabled={busy} onClick={() => role(focus.user.id, "member", "Now a regular member")}>Make regular member</Button> : null}
            <Button variant="danger" icon="do_not_disturb_on" disabled={busy} onClick={() => void act(() => api(base(focus.user.id), { method: "DELETE" }), "Removed from the community")}>Remove from community</Button>
            {com.can_admin ? <Button variant="danger" icon="block" disabled={busy} onClick={() => void act(() => api(base(focus.user.id), { method: "DELETE", query: { ban: true } }), "Banned")}>Ban</Button> : null}
          </>
        ) : null}
      </Sheet>
    </div>
  );
}

function TeamLine({ t, trailing, onClick }: { t: S<"TeamCard">; trailing?: React.ReactNode; onClick: () => void }) {
  return (
    <div className="flex min-h-16 items-center gap-3 border-b border-line px-4 py-2.5 last:border-0">
      <button type="button" onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <Avatar src={mediaUrl(t.logo)} name={t.team_name} size={42} />
        <span className="min-w-0">
          <span className="block truncate text-body font-semibold">{t.team_name}</span>
          <span className="block truncate text-micro text-muted">{[t.area, `${t.matches} verified match${t.matches === 1 ? "" : "es"}`].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
      {trailing}
    </div>
  );
}

function Teams({ com, flash }: { com: Community; flash: Flash }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const home = useQuery({ queryKey: ["home"], queryFn: () => api<S<"HomeOut">>("/home"), enabled: !!com.my_role });
  const myTeam = home.data?.managed_team_ids[0];
  const q = useQuery({ queryKey: ["community", com.id, "teams"], queryFn: () => api<S<"CommunityTeamOut">[]>(`/communities/${com.id}/teams`) });
  const add = useMutation({
    mutationFn: () => api(`/communities/${com.id}/teams`, { method: "POST", body: { team_id: myTeam } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["community", com.id] }); flash("Team added"); },
    onError: (e) => flash(`Couldn't add team: ${errorText(e)}`, true),
  });
  const approve = useMutation({
    mutationFn: (teamId: string) => api(`/communities/${com.id}/teams/${teamId}/approve`, { method: "POST" }),
    onSuccess: () => { void q.refetch(); flash("Team approved"); },
    onError: (e) => flash(errorText(e), true),
  });
  const listed = (q.data ?? []).some((t) => t.team.id === myTeam);
  return (
    <div className="flex flex-col gap-3">
      {com.my_role && myTeam && !listed ? <Button variant="secondary" icon="add_circle" loading={add.isPending} onClick={() => add.mutate()}>Add my team</Button> : null}
      {q.isPending ? [0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-card" />)
        : q.isError ? <p className="rounded-card bg-bad-soft p-4 text-small text-bad">{errorText(q.error)}</p>
        : !q.data.length ? <Empty icon="groups" title="No teams yet" body="Captains can add their team to the community." />
        : (
          <div className="overflow-hidden rounded-card bg-surface hairline">
            {q.data.map((t) => (
              <TeamLine key={t.team.id} t={t.team} onClick={() => nav(`/team/${t.team.id}`)}
                trailing={t.status === "pending"
                  ? (com.can_moderate ? <Button size="sm" loading={approve.isPending && approve.variables === t.team.id} onClick={() => approve.mutate(t.team.id)}>Approve</Button> : <Tag tone="warn">Pending</Tag>)
                  : <span className="text-lead font-semibold tabular">{t.team.rating ? fmtRating(t.team.rating.rating) : "—"}</span>} />
            ))}
          </div>
        )}
    </div>
  );
}

function Rankings({ id }: { id: string }) {
  const nav = useNavigate();
  const me = useAuth((s) => s.user);
  const q = useQuery({ queryKey: ["community", id, "lb"], queryFn: () => api<S<"CommunityLeaderboardOut">>(`/communities/${id}/leaderboard`) });
  if (q.isPending) return <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-card" />)}</div>;
  if (q.isError) return <p className="rounded-card bg-bad-soft p-4 text-small text-bad">{errorText(q.error)}</p>;
  if (!q.data.players.length && !q.data.teams.length) return <Empty icon="leaderboard" title="No verified matches yet" body="Rankings fill in as members play verified team matches." />;
  return (
    <div className="flex flex-col gap-3">
      {q.data.players.length ? (
        <>
          <Kicker>Top members</Kicker>
          <div className="overflow-hidden rounded-card bg-surface hairline">
            {q.data.players.map((e) => (
              <button key={e.user.id} type="button" onClick={() => nav(`/player/${e.user.id}`)}
                className={cx("flex min-h-16 w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left last:border-0 hover:bg-surface-2", e.user.id === me?.id && "bg-accent-soft/50")}>
                <span className="w-7 text-center text-lead font-semibold tabular text-ink-2">{e.rank}</span>
                <Avatar src={mediaUrl(e.user.profile_image)} name={e.user.full_name} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{e.user.full_name}{e.user.id === me?.id ? " (you)" : ""}</span>
                  <span className="block truncate text-micro text-muted">{[e.locality, `${e.matches} match${e.matches === 1 ? "" : "es"}`, e.provisional ? "provisional" : null].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="text-right">
                  <span className="block text-lead font-semibold tabular">{fmtRating(e.rating)}</span>
                  {e.movement ? <span className={cx("inline-flex items-center text-micro", e.movement > 0 ? "text-ok" : "text-bad")}><Icon name={e.movement > 0 ? "trending_up" : "trending_down"} size={14} />{Math.abs(e.movement)}</span> : null}
                </span>
              </button>
            ))}
          </div>
        </>
      ) : null}
      {q.data.teams.length ? (
        <>
          <Kicker className="mt-4">Community teams</Kicker>
          <div className="overflow-hidden rounded-card bg-surface hairline">
            {q.data.teams.map((t, i) => (
              <div key={t.id} className="flex items-center">
                <span className="w-10 shrink-0 pl-4 text-lead font-semibold tabular text-ink-2">{i + 1}</span>
                <div className="min-w-0 flex-1"><TeamLine t={t} onClick={() => nav(`/team/${t.id}`)} trailing={<span className="text-lead font-semibold tabular">{t.rating ? fmtRating(t.rating.rating) : "—"}</span>} /></div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
