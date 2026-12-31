/**
 * A person's profile: /player/:id (what they play, when they are free) and /captain/:id (their team and next match).
 * One account, two sides; each side shows only if the account has it. Everything comes from GET /profiles/{id},
 * which already leaves out anything this viewer may not see.
 */
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { PhotoViewer, type ViewerPhoto } from "@/components/fx/photo-viewer";
import { Page } from "@/components/motion";
import { CaptainView } from "@/components/profile/captain";
import { ProfileAvatar, ProfileCover } from "@/components/profile/cover";
import { CameraIcon, ChevronIcon } from "@/components/profile/icons";
import { Identity, ProfileNav, ProfileSkeleton, QuietButton, StatusDot } from "@/components/profile/parts";
import { PlayerView } from "@/components/profile/player";
import { Empty } from "@/components/ui";
import { api, errorCode, errorText, mediaUrl } from "@/lib/api";
import { useFx } from "@/lib/motion-trial";
import { CAPTAIN_STATUS, profilePath, resolveView, type Profile, type ProfileView } from "@/lib/profile";
import { MoreSheet, ReportSheet } from "@/screens/players/detail";

const ShareSheet = lazy(() => import("@/components/profile/share"));

export default function ProfileScreen({ view: asked }: { view: ProfileView }) {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const [share, setShareOpen] = useState(false);
  const [shared, setShared] = useState(false); // the share sheet loads the first time it is asked for
  const setShare = (v: boolean) => { if (v) setShared(true); setShareOpen(v); };
  const [more, setMore] = useState(false);
  const [report, setReport] = useState(false);
  // motion trial: with "tilt" on, tapping the portrait opens a small photograph viewer (see fx/photo-viewer)
  const viewerOn = useFx("tilt");
  const [viewing, setViewing] = useState(false);
  const q = useQuery({
    queryKey: ["profile", id],
    queryFn: () => api<Profile>(`/profiles/${id}`),
    enabled: !!id,
    staleTime: 30_000,
    retry: (n, e) => errorCode(e) !== "NOT_FOUND" && !/NOT_FOUND|MISSING/.test(errorCode(e) ?? "") && n < 2,
  });

  if (q.isPending) return <Page className="profile font-ui"><ProfileNav /><ProfileSkeleton morphId={id} /></Page>;
  if (q.isError) {
    const gone = /NOT_FOUND|MISSING/.test(errorCode(q.error) ?? "");
    return (
      <Page className="profile font-ui">
        <ProfileNav />
        <Empty icon={gone ? "person_off" : "wifi_off"} title={gone ? "This profile isn't available" : "Couldn't load this profile"}
          body={gone ? "It may be private, or the account may have been closed." : errorText(q.error)}
          action={gone ? <QuietButton onClick={() => nav("/")}>Back to home</QuietButton> : <QuietButton onClick={() => void q.refetch()}>Try again</QuietButton>} />
      </Page>
    );
  }

  const p = q.data;
  const view = resolveView(p, asked);
  const other: ProfileView | null = view === "captain" ? (p.player ? "player" : null) : (p.captain ? "captain" : null);
  const status = view === "captain" && p.captain
    ? CAPTAIN_STATUS[p.captain.status]
    : p.player ? { label: p.player.availability.label, on: p.player.availability.status === "available" } : null;
  const first = p.user.full_name.split(" ")[0] ?? p.user.full_name;
  const todo = p.is_self && p.completion && p.completion.percent < 100 ? p.completion : null;
  const portrait = mediaUrl(p.user.profile_image), coverPhoto = mediaUrl(p.user.cover_image);
  const photos: ViewerPhoto[] = viewerOn && portrait
    ? [{ src: portrait, alt: `${p.user.full_name}'s photograph`, round: true }, ...(coverPhoto ? [{ src: coverPhoto, alt: `${p.user.full_name}'s cover photograph` }] : [])]
    : [];

  return (
    <Page className="profile font-ui">
      <ProfileNav onShare={() => setShare(true)} />
      <ProfileCover src={p.user.cover_image} seed={p.user.id} className="-mx-4 h-[188px] min-[561px]:mx-0 min-[561px]:rounded-2xl" />

      <div className="relative -mt-[54px] flex items-end justify-between gap-3">
        <span className="relative">
          {photos.length ? (
            <button type="button" aria-label={`View ${first}'s ${photos.length > 1 ? "photographs" : "photograph"}`} aria-haspopup="dialog" onClick={() => setViewing(true)} className="block rounded-full">
              <ProfileAvatar src={p.user.profile_image} name={p.user.full_name} size={100} morphId={id} />
            </button>
          ) : <ProfileAvatar src={p.user.profile_image} name={p.user.full_name} size={100} morphId={id} />}
          {p.is_self ? (
            <button type="button" aria-label="Change your photographs" onClick={() => nav("/profile")} className="p-press absolute -bottom-0.5 -right-0.5 grid size-9 place-items-center rounded-full bg-accent text-on-accent shadow-[0_0_0_3px_var(--bg)]"><CameraIcon size={18} /></button>
          ) : null}
        </span>
        {status ? <div className="mb-2 min-w-0"><StatusDot on={status.on}>{status.label}</StatusDot></div> : null}
      </div>

      <div className="mt-4">
        <Identity view={view} name={p.user.full_name} place={p.user.place} other={other} onSwitch={other ? () => nav(profilePath(p.user.id, other), { replace: true }) : undefined} />
      </div>

      {todo ? (
        <button type="button" onClick={() => nav(todo.missing[0]?.to ?? "/profile")} className="p-press mt-5 flex min-h-12 w-full items-center gap-3 rounded-2xl bg-accent-soft px-3.5 py-2.5 text-left">
          <Ring percent={todo.percent} />
          <span className="min-w-0 flex-1">
            <span className="block text-[0.875rem] font-semibold text-ink">Profile {todo.percent}% complete</span>
            {todo.missing[0] ? <span className="block truncate text-[0.8125rem] text-ink-2">Next: {todo.missing[0].label.toLowerCase()}</span> : null}
          </span>
          <ChevronIcon size={18} className="shrink-0 text-accent-deep" />
        </button>
      ) : null}

      <div key={view} className="p-fade">
        {view === "captain" && p.captain ? <CaptainView p={p} /> : p.player ? <PlayerView p={p} /> : (
          <Empty icon="sports_cricket" title={p.is_self ? "Finish your player profile" : `${first} hasn't set up a profile yet`}
            action={p.is_self ? <QuietButton onClick={() => nav("/profile")}>Set it up</QuietButton> : undefined} />
        )}
      </div>

      {!p.is_self ? (
        <p className="mt-8 text-center"><button type="button" onClick={() => setMore(true)} className="min-h-11 px-3 text-[0.8125rem] text-ink-2 underline decoration-line-strong underline-offset-4">Report or block {first}</button></p>
      ) : null}

      {shared ? <Suspense fallback={null}><ShareSheet open={share} p={p} view={view} onClose={() => setShare(false)} /></Suspense> : null}
      {!p.is_self ? <MoreSheet open={more} onClose={() => setMore(false)} id={p.user.id} name={first} onReport={() => { setMore(false); setReport(true); }} /> : null}
      {!p.is_self ? <ReportSheet open={report} onClose={() => setReport(false)} id={p.user.id} name={first} /> : null}
      {viewing && photos.length ? <PhotoViewer photos={photos} name={p.user.full_name} onClose={() => setViewing(false)} /> : null}
    </Page>
  );
}

/** A small progress ring for the owner's completion hint. */
function Ring({ percent }: { percent: number }) {
  const r = 13, c = 2 * Math.PI * r;
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden className="shrink-0 -rotate-90">
      <circle cx="17" cy="17" r={r} fill="none" stroke="var(--line-strong)" strokeWidth="3" />
      <circle cx="17" cy="17" r={r} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, Math.max(0, percent)) / 100)} />
    </svg>
  );
}
