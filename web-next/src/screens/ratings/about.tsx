/** How OneShort ratings work: verified results only, with visible uncertainty. */
import { Item, Reveal, Stagger } from "@/components/motion";
import { Header } from "@/components/shell";
import { Card, Icon } from "@/components/ui";

const SECTIONS: { icon: string; h: string; b: string }[] = [
  { icon: "star", h: "One rating out of 10", b: "5.5 is a typical club player. Your rating blends your own numbers, scores from captains and teammates, and verified matches. A captain counts twice as much as your own numbers. A teammate counts once, and teammates together are capped so friends can't vote you up. Verified matches count for more with every game." },
  { icon: "shield_person", h: "Who can rate you", b: "Captains of your teams and matches, and people who play alongside you. Each person has one rating per player and can change it or take it back. You're told when you're rated and whether it was a captain or a teammate, but not who." },
  { icon: "verified", h: "Leaderboards: only verified matches count", b: "A result updates leaderboard ratings only after the opposing team's captain or co-captain confirms it, or a OneShort admin resolves a dispute. Disputed or unconfirmed results never count. Stats imported from other apps are shown as \"provided by the team\" and are never ranked." },
  { icon: "functions", h: "Skill ratings (Glicko-2)", b: "Every player has separate batting, bowling, fielding and match-impact ratings, plus an uncertainty (±). They start at 5.5 and settle as verified matches add up. A long break makes a rating less certain again." },
  { icon: "sports_cricket", h: "Cricket-aware scoring", b: "Each match turns your scorecard line into a performance score against a par for the format: 30 runs in a T10 counts for more than 30 in a 40-over game. Batting looks at runs, strike rate, share of the team total and boundaries. Bowling looks at wickets and economy against the format's par. Fielding counts catches, run-outs and stumpings." },
  { icon: "balance", h: "Quality of opposition", b: "The same performance earns more against a stronger team, and less against a weaker one." },
  { icon: "all_inclusive", h: "Role-aware overall rating", b: "The overall rating blends your disciplines by playing role. All-rounders weigh batting 35%, bowling 35%, fielding 15% and match impact 15%. A specialist bowler's overall rating leans on bowling. These starting weights will be tuned against real match data." },
  { icon: "sports_cricket", h: "Starting rating", b: "Before your first verified match you can play an over about your career numbers and get an estimate. It is worked out from what you told us and never counts on leaderboards. It matters less as captains rate you and matches are verified." },
  { icon: "hourglass_top", h: "Confidence and provisional ratings", b: "A rating is provisional until you have at least 5 verified matches and low uncertainty. Leaderboards rank by a conservative estimate (rating − 2 × uncertainty), so two lucky matches can't outrank fifty proven ones." },
  { icon: "edit_note", h: "Explanations", b: "Every \"why your rating moved\" line is filled in from your actual scorecard and the actual rating change. A language model never writes or assigns ratings." },
  { icon: "leaderboard", h: "How leaderboards rank", b: "Leaderboards use proven rating (rating − 2 × uncertainty) inside the area you pick (5–50 km, city, state or national). Players without a verified match aren't ranked; format views need 3+ verified matches in that format. Most Consistent and Rising Stars reward regular play and improvement, not just one big score." },
  { icon: "military_tech", h: "Achievements", b: "Badges such as Debut, Consistent Player, Half-century or Three-for come only from verified scorecards and attendance marked by the captain. Nothing is self-reported. Profiles show earned badges and real progress towards the next one." },
  { icon: "how_to_reg", h: "Attendance", b: "Attendance is the share of pickup games a player turned up for (present or late) out of those the captain marked. It's shown only after 3 marked games." },
  { icon: "gavel", h: "Disputes and corrections", b: "If a result is wrong, the opposing captain disputes it and it's held. If a confirmed result later turns out to be wrong, an admin can void it, and every rating is recalculated without it." },
];

export default function AboutRatings() {
  return (
    <div>
      <Header back kicker="Ratings" title="How ratings work" />
      <Reveal>
        <div className="rounded-sheet bg-surface px-6 py-8 text-center hairline shadow-card">
          <div className="kicker text-accent-deep">OneShort ratings</div>
          <p className="mt-3 text-display italic">Earned, not claimed.</p>
          <div className="mx-auto my-4 h-px w-16 bg-line-strong" />
          <p className="text-lead text-ink-2">Your game out of 10, from the people you play with and the matches you play.</p>
        </div>
      </Reveal>
      <Stagger className="mt-6 space-y-3">
        {SECTIONS.map((s, i) => (
          <Item key={s.h}>
            <Card className="flex gap-4 p-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-deep"><Icon name={s.icon} size={20} /></span>
              <div className="min-w-0">
                <div className="kicker text-muted">{String(i + 1).padStart(2, "0")}</div>
                <h2 className="text-title">{s.h}</h2>
                <p className="mt-1.5 text-small text-ink-2">{s.b}</p>
              </div>
            </Card>
          </Item>
        ))}
      </Stagger>
    </div>
  );
}
