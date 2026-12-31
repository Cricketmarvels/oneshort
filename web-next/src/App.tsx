import { lazy, Suspense, useEffect, type ReactNode } from "react";

import { peekReturnTo, setReturnTo, takeReturnTo } from "@/lib/return-to";
import { Navigate, Outlet, Route, Routes as RRoutes, useLocation, useParams } from "react-router";

import { MotionTrialGate } from "./components/fx/gate";
import { Routes as Animated } from "./components/motion";
import { Shell } from "./components/shell";
import { Spinner } from "./components/ui";
import { api } from "./lib/api";
import { isAdmin, useAuth } from "./lib/auth";
import { rememberInvite, reportOpen, trackTime } from "./lib/presence";
import { RACKET_ON } from "./lib/sports";
import { ProfileScreenLazy } from "./screens/profile/lazy";

const S = {
  Opening: lazy(() => import("./screens/opening")),
  Welcome: lazy(() => import("./screens/auth/welcome")),
  Login: lazy(() => import("./screens/auth/login")),
  Signup: lazy(() => import("./screens/auth/signup")),
  Career: lazy(() => import("./screens/career")),
  Register: lazy(() => import("./screens/auth/register")),
  Agreement: lazy(() => import("./screens/auth/agreement")),
  Home: lazy(() => import("./screens/home")),
  Matches: lazy(() => import("./screens/matches/list")),
  Match: lazy(() => import("./screens/matches/detail")),
  NewMatch: lazy(() => import("./screens/matches/new")),
  Join: lazy(() => import("./screens/join")),
  TeamJoin: lazy(() => import("./screens/team-join")),
  Fee: lazy(() => import("./screens/money/fee")),
  Payments: lazy(() => import("./screens/money/payments")),
  Teams: lazy(() => import("./screens/teams/list")),
  Team: lazy(() => import("./screens/teams/detail")),
  NewTeam: lazy(() => import("./screens/teams/new")),
  Players: lazy(() => import("./screens/players/find")),
  Profile2: ProfileScreenLazy,
  PlayerRating: lazy(() => import("./screens/players/detail")),
  Notifications: lazy(() => import("./screens/notifications")),
  Me: lazy(() => import("./screens/me")),
  Legal: lazy(() => import("./screens/legal")),
  Admin: lazy(() => import("./screens/admin")),
  Communities: lazy(() => import("./screens/community/list")),
  NewCommunity: lazy(() => import("./screens/community/new")),
  Community: lazy(() => import("./screens/community/detail")),
  Chat: lazy(() => import("./screens/chat")),
  Profile: lazy(() => import("./screens/account/profile")),
  Privacy: lazy(() => import("./screens/account/privacy")),
  Sessions: lazy(() => import("./screens/account/sessions")),
  VerifyEmail: lazy(() => import("./screens/account/verify-email")),
  AddPhone: lazy(() => import("./screens/account/add-phone")),
  ChangePassword: lazy(() => import("./screens/account/change-password")),
  WhereIPlay: lazy(() => import("./screens/account/where-i-play")),
  Availability: lazy(() => import("./screens/account/availability")),
  AboutRatings: lazy(() => import("./screens/ratings/about")),
  Compare: lazy(() => import("./screens/ratings/compare")),
  NewChallenge: lazy(() => import("./screens/challenges/new")),
  Challenge: lazy(() => import("./screens/challenges/detail")),
  Fixture: lazy(() => import("./screens/fixtures/detail")),
  FixtureResult: lazy(() => import("./screens/fixtures/result")),
  FindPlayers: lazy(() => import("./screens/players/discover")),
  MatchRequests: lazy(() => import("./screens/matches/requests")),
  AddTeam: lazy(() => import("./screens/matches/add-team")),
  FindPlayerForMatch: lazy(() => import("./screens/matches/find-player")),
  Racket: lazy(() => import("./screens/racket/profile")),
  RacketPlayer: lazy(() => import("./screens/racket/player")),
  Courts: lazy(() => import("./screens/racket/courts")),
  Grounds: lazy(() => import("./screens/grounds")),
  QuickMatch: lazy(() => import("./screens/quick-match")),
  NewPoll: lazy(() => import("./screens/polls/new")),
  OneShortInvite: lazy(() => import("./screens/one-short-invite")),
  Search: lazy(() => import("./screens/search")),
  Games: lazy(() => import("./screens/games")),
  WhatsAppSim: lazy(() => import("./screens/whatsapp-sim")),
  Onboarding: lazy(() => import("./screens/onboarding")),
  Create: lazy(() => import("./screens/create")),
  Soon: lazy(() => import("./screens/soon")),
  MotionTrial: lazy(() => import("./screens/motion-trial")),
};

function Splash() {
  return <div className="grid min-h-dvh place-items-center paper"><Spinner className="text-accent" /></div>;
}

/** Personal link: remember who this device belongs to, then continue into the app. */
function Invite() {
  const { token = "" } = useParams();
  useEffect(() => { if (token) rememberInvite(token); }, [token]);
  return <Navigate to={`/welcome?i=${encodeURIComponent(token)}`} replace />;
}

/** The location link from a shared message. The web server normally redirects it before the app loads; this covers
 *  phones whose installed app answers the address itself. */
function MapLink() {
  const { code = "" } = useParams();
  useEffect(() => {
    void api<{ url: string }>(`/join/${code}/map`).then(
      (d) => { if (/^https:\/\/www\.google\.com\/maps\//.test(d.url)) location.replace(d.url); else location.replace(`/join/${code}`); },
      () => location.replace(`/join/${code}`),
    );
  }, [code]);
  return <Splash />;
}

/** The link in a poll notification or WhatsApp share: opens the poll as a pop-up on home. */
function PollLink() {
  const { id = "" } = useParams();
  return <Navigate to={`/?poll=${encodeURIComponent(id)}`} replace />;
}

function Gate({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user);
  const loc = useLocation();
  const here = loc.pathname + loc.search;
  // a shared link (e.g. a fee page) opened while signed out: remember it through welcome, login, sign-up and
  // the agreement, then forget it once the player has arrived
  useEffect(() => {
    if (!user) { if (here !== "/") setReturnTo(here); }
    else if (peekReturnTo() === here) takeReturnTo();
  }, [user, here]);
  if (!user) return <Navigate to="/welcome" replace state={{ from: here }} />;
  if (!user.agreement.satisfied && loc.pathname !== "/agreement") return <Navigate to="/agreement" replace />;
  if (user.agreement.satisfied && !user.registration_completed_at && loc.pathname !== "/register") return <Navigate to="/register" replace />;
  return <>{children}</>;
}

function AdminGate() {
  const user = useAuth((s) => s.user);
  return isAdmin(user) ? <Outlet /> : <Navigate to="/" replace />;
}

export default function App() {
  const { ready, boot } = useAuth();
  const userId = useAuth((s) => s.user?.id ?? null);
  const loc = useLocation();
  useEffect(() => { void boot(); }, [boot]);
  useEffect(() => { if (ready) void reportOpen(loc.pathname, userId); }, [ready, userId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { trackTime(() => useAuth.getState().user?.id ?? null); }, []);
  if (!ready) return <Splash />;
  return (
    <Suspense fallback={<Splash />}>
      <MotionTrialGate />
      <Animated>
        <RRoutes location={loc}>
          <Route path="/i/:token" element={<Invite />} />
          <Route path="/welcome" element={<S.Opening />} />
          <Route path="/start" element={<S.Welcome />} />
          <Route path="/login" element={<S.Login />} />
          <Route path="/signup" element={<S.Signup />} />
          <Route path="/join/:code" element={<S.Join />} />
          <Route path="/t/:code" element={<S.TeamJoin />} />
          <Route path="/map/:code" element={<MapLink />} />
          <Route path="/legal/:doc" element={<S.Legal />} />
          <Route path="/agreement" element={<Gate><S.Agreement /></Gate>} />
          <Route path="/career" element={<Gate><S.Career /></Gate>} />
          <Route path="/register" element={<Gate><S.Register /></Gate>} />
          <Route path="/onboarding" element={<Gate><S.Onboarding /></Gate>} />
          <Route path="/whatsapp-sim" element={<S.WhatsAppSim />} />
          <Route path="/motion-trial" element={<S.MotionTrial />} />
          <Route element={<Gate><Shell /></Gate>}>
            <Route index element={<S.Home />} />
            <Route path="/matches" element={<S.Matches />} />
            <Route path="/match/new" element={<S.NewMatch />} />
            <Route path="/one-short/invite/:id" element={<S.OneShortInvite />} />
            <Route path="/match/players" element={<S.FindPlayers />} />
            <Route path="/match/:id/players" element={<S.FindPlayers />} />
            <Route path="/match/:id/requests" element={<S.MatchRequests />} />
            <Route path="/match/:id/team" element={<S.AddTeam />} />
            <Route path="/match/:id/find" element={<S.FindPlayerForMatch />} />
            <Route path="/match/:id" element={<S.Match />} />
            <Route path="/challenge/new" element={<S.NewChallenge />} />
            <Route path="/challenge/:id" element={<S.Challenge />} />
            <Route path="/fixture/:id/result" element={<S.FixtureResult />} />
            <Route path="/fixture/:id" element={<S.Fixture />} />
            <Route path="/racket" element={RACKET_ON ? <S.Racket /> : <Navigate to="/" replace />} />
            <Route path="/racket/player/:id" element={RACKET_ON ? <S.RacketPlayer /> : <Navigate to="/" replace />} />
            <Route path="/courts" element={RACKET_ON ? <S.Courts /> : <Navigate to="/" replace />} />
            <Route path="/grounds" element={<S.Grounds />} />
            <Route path="/quick-match" element={<S.QuickMatch />} />
            <Route path="/poll/new" element={<S.NewPoll />} />
            <Route path="/poll/:id" element={<PollLink />} />
            <Route path="/search" element={<S.Search />} />
            <Route path="/games" element={<S.Games />} />
            <Route path="/create" element={<S.Create />} />
            <Route path="/fee" element={<S.Fee />} />
            <Route path="/payments" element={<S.Payments />} />
            <Route path="/teams" element={<S.Teams />} />
            <Route path="/team/new" element={<S.NewTeam />} />
            <Route path="/team/:id" element={<S.Team />} />
            <Route path="/players" element={<S.Players />} />
            <Route path="/find-players" element={<S.FindPlayers />} />
            <Route path="/player/:id/rating" element={<S.PlayerRating />} />
            <Route path="/player/:id" element={<S.Profile2 view="player" />} />
            <Route path="/captain/:id" element={<S.Profile2 view="captain" />} />
            <Route path="/notifications" element={<S.Notifications />} />
            <Route path="/me" element={<S.Me />} />
            <Route path="/community" element={<S.Communities />} />
            <Route path="/community/new" element={<S.NewCommunity />} />
            <Route path="/community/:id" element={<S.Community />} />
            <Route path="/chat/:id" element={<S.Chat />} />
            <Route path="/profile" element={<S.Profile />} />
            <Route path="/privacy" element={<S.Privacy />} />
            <Route path="/sessions" element={<S.Sessions />} />
            <Route path="/verify-email" element={<S.VerifyEmail />} />
            <Route path="/add-phone" element={<S.AddPhone />} />
            <Route path="/change-password" element={<S.ChangePassword />} />
            <Route path="/where-i-play" element={<S.WhereIPlay />} />
            <Route path="/availability" element={<S.Availability />} />
            <Route path="/about-ratings" element={<S.AboutRatings />} />
            <Route path="/compare" element={<S.Compare />} />
            <Route path="/leaderboard" element={<Navigate to="/players" replace />} />
            <Route path="/find/players" element={<Navigate to="/players" replace />} />
            <Route path="/find/teams" element={<Navigate to="/teams" replace />} />
            <Route element={<AdminGate />}>
              <Route path="/admin/*" element={<S.Admin />} />
            </Route>
            <Route path="*" element={<S.Soon />} />
          </Route>
        </RRoutes>
      </Animated>
    </Suspense>
  );
}
