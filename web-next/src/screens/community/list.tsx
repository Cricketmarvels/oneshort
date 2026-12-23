/**
 * Community: a local, sport-relevant feed (For you / Following / Nearby) with hide, report and block on every
 * post, plus your communities and ones nearby. No invented engagement counts: the backend has no likes, so a
 * card offers Reply (in the community) and Share. Mirrors mobile/src/app/(tabs)/community.tsx.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";

import { type Community, type Post, CommunityPill, PLACES, PostCard, PostOptions, Sheet, shareText } from "@/components/community-bits";
import { Page, Reveal } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Empty, Icon, Kicker, Muted, Segmented, Skeleton } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Scope = "for_you" | "following" | "nearby";
type Place = { label: string; lat: number; lng: number };
const PAGE = 15;
const RADIUS = 25;
const KEY = "oneshort.place";

function loadPlace(): Place {
  try { const p = JSON.parse(localStorage.getItem(KEY) ?? "null") as Place | null; if (p && typeof p.lat === "number") return p; } catch { /* ignore */ }
  return PLACES[0]!;
}

export default function CommunityList() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const [place, setPlaceState] = useState<Place>(loadPlace);
  const [scope, setScope] = useState<Scope>("for_you");
  const [locOpen, setLocOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [focus, setFocus] = useState<Post | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const { lat, lng } = place;

  const setPlace = (p: Place) => { setPlaceState(p); localStorage.setItem(KEY, JSON.stringify(p)); setLocOpen(false); };
  const locateMe = () => {
    if (!("geolocation" in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); setPlace({ label: "Near you", lat: pos.coords.latitude, lng: pos.coords.longitude }); },
      () => setLocating(false),
      { timeout: 8000, maximumAge: 600_000 },
    );
  };

  const mine = useQuery({ queryKey: ["communities", "mine"], queryFn: () => api<Community[]>("/communities/discover", { query: { mine: true } }) });
  const near = useQuery({ queryKey: ["communities", "near", lat, lng], queryFn: () => api<Community[]>("/communities/discover", { query: { lat, lng, radius_km: RADIUS } }) });
  const feed = useInfiniteQuery({
    queryKey: ["community-feed", scope, lat, lng],
    initialPageParam: undefined as string | undefined,
    // api() unwraps the envelope to the posts array; a full page means there may be more.
    queryFn: ({ pageParam }) => api<Post[]>("/communities/feed", { query: { scope, lat, lng, radius_km: RADIUS, before: pageParam, limit: PAGE } }),
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1]?.id : undefined),
  });
  const posts = feed.data?.pages.flat() ?? [];
  const joined = (mine.data ?? []).filter((c) => c.my_role);
  const others = (near.data ?? []).filter((c) => !joined.some((j) => j.id === c.id));
  const pills = [...joined, ...others].slice(0, 10);

  const act = useMutation({
    mutationFn: async (a: { kind: "hide" | "report" | "block"; reason?: string }) => {
      if (!focus) return;
      if (a.kind === "hide") await api(`/communities/posts/${focus.id}/hide`, { method: "POST" });
      if (a.kind === "report") await api(`/communities/${focus.community_id}/posts/${focus.id}/report`, { method: "POST", body: { reason: a.reason } });
      if (a.kind === "block") await api(`/users/${focus.author.id}/block`, { method: "POST" });
    },
    onSuccess: (_r, a) => {
      setResult(a.kind === "hide" ? "Hidden from your feeds." : a.kind === "report" ? "Thanks. Moderators will review it." : `Blocked. You won't see ${focus?.author.full_name.split(" ")[0]}'s posts.`);
      void qc.invalidateQueries({ queryKey: ["community-feed"] });
      setTimeout(() => setFocus(null), 1200);
    },
    onError: (e) => setResult(errorText(e)),
  });
  const vote = useMutation({
    mutationFn: ({ p, i }: { p: Post; i: number }) => api(`/communities/${p.community_id}/posts/${p.id}/vote`, { method: "POST", body: { option: i } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["community-feed"] }),
    onError: (e) => setToast(errorText(e)),
  });

  const open = (id: string) => nav(`/community/${id}`);
  const share = async (p: Post) => {
    const r = await shareText(`${p.author.full_name} in ${p.community_name ?? "OneShort"}: ${p.body}`, `${location.origin}/community/${p.community_id}`);
    if (r === "copied") { setToast("Copied to clipboard"); setTimeout(() => setToast(null), 1800); }
  };
  const compose = () => (joined[0] ? open(joined[0].id) : nav("/community/new"));

  return (
    <Page>
      <Header kicker="Local games, teams and match moments" title="Community"
        trailing={<button type="button" onClick={compose} aria-label={joined[0] ? "Write a post" : "Create a community"} className="mt-1 grid size-11 shrink-0 place-items-center rounded-full bg-accent text-on-accent shadow-card active:scale-95 transition-transform"><Icon name="add" size={24} /></button>} />

      <button type="button" onClick={() => setLocOpen(true)} className="-mt-3 mb-4 inline-flex min-h-11 items-center gap-1.5 rounded-full text-small font-semibold text-accent-deep">
        <Icon name="pin_drop" size={18} />{place.label} · {RADIUS} km<Icon name="expand_more" size={18} />
      </button>

      <Segmented label="feed" value={scope} onChange={setScope} options={[{ value: "for_you", label: "For you" }, { value: "following", label: "Following" }, { value: "nearby", label: "Nearby" }]} />

      {pills.length ? (
        <Reveal className="mt-7">
          <div className="mb-3 flex items-end justify-between">
            <Kicker>{joined.length ? "Your communities" : "Communities near you"}</Kicker>
            <button type="button" onClick={() => nav("/community/new")} className="min-h-11 px-1 text-small font-semibold text-accent-deep">Create</button>
          </div>
          <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {pills.map((c) => <CommunityPill key={c.id} c={c} onClick={() => open(c.id)} />)}
          </div>
        </Reveal>
      ) : null}

      <section className="mt-7 flex flex-col gap-3">
        <Kicker>{{ for_you: "For you", nearby: "Nearby", following: "Following" }[scope]}</Kicker>
        {feed.isPending ? (
          <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-card" />)}</div>
        ) : feed.isError ? (
          <div className="rounded-card bg-bad-soft p-4 text-small text-bad">{errorText(feed.error)} <button type="button" className="ml-1 font-semibold underline" onClick={() => void feed.refetch()}>Retry</button></div>
        ) : !posts.length ? (
          scope === "following"
            ? <Empty icon="diversity_3" title="Nothing from your communities yet" body="Join a community to follow its match days, player requests and announcements." action={<Button variant="secondary" onClick={() => setScope("nearby")}>See nearby</Button>} />
            : <Empty icon="forum" title="It's quiet around here" body={`No public posts within ${RADIUS} km yet. Start a community for your sector, society or office.`} action={<Button icon="add" onClick={() => nav("/community/new")}>Create a community</Button>} />
        ) : (
          <>
            {posts.map((p) => (
              <PostCard key={p.id} p={p} inFeed onOpen={() => open(p.community_id)} onShare={() => void share(p)}
                onVote={p.community_joined ? (i) => vote.mutate({ p, i }) : undefined}
                onMore={() => { setFocus(p); setResult(null); }} />
            ))}
            {feed.hasNextPage ? <Button variant="secondary" loading={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>Load more</Button> : null}
          </>
        )}
      </section>

      <Muted className="mt-8 text-muted">Be respectful: community guidelines apply. OneShort doesn't verify posts, so report anything that looks wrong.</Muted>

      {toast ? <div role="status" className="fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-40 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-small text-bg shadow-card">{toast}</div> : null}

      <Sheet open={!!focus} onClose={() => setFocus(null)} title="Post options">
        {focus ? (
          <PostOptions post={focus} mine={focus.author.id === me?.id} busy={act.isPending} result={result}
            onHide={() => act.mutate({ kind: "hide" })} onReport={(reason) => act.mutate({ kind: "report", reason })} onBlock={() => act.mutate({ kind: "block" })} />
        ) : null}
      </Sheet>

      <Sheet open={locOpen} onClose={() => setLocOpen(false)} title="Search near">
        <Button variant="secondary" icon="my_location" loading={locating} onClick={locateMe}>Use my location</Button>
        <div className="flex flex-col">
          {PLACES.map((p) => (
            <button key={p.label} type="button" onClick={() => setPlace(p)} className="flex min-h-12 items-center justify-between border-b border-line text-left text-body last:border-0">
              {p.label}{place.label === p.label ? <Icon name="check" size={20} className="text-accent-deep" /> : null}
            </button>
          ))}
        </div>
      </Sheet>
    </Page>
  );
}
