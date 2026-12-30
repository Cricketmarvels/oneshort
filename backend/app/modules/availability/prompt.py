"""The "Ready to play?" question on the player's home screen.

A pure decision: the same inputs always give the same question, so every rule here is covered by plain unit tests.
Nothing is made up. The count of teams looking for a player comes from the open-games search the app already runs
(or is ``None`` when it could not be worked out, in which case the card says nothing about demand), and a day is
never offered once it is over, already has availability on it, or already has a confirmed match.
"""

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

FALLBACK_TZ = "Asia/Kolkata"
Kind = Literal["released", "demand", "weekend", "day"]
DismissAction = Literal["not_this_week", "later", "close"]


def zone(name: str | None) -> ZoneInfo:
    """The player's timezone, or India time when the name is missing or unknown."""
    try:
        return ZoneInfo(name or FALLBACK_TZ)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return ZoneInfo(FALLBACK_TZ)


@dataclass(frozen=True)
class PromptConfig:
    same_day_cutoff_hour: int = 19  # from this local hour on, today is no longer offered
    inactive_days: int = 21
    later_hours: int = 24
    close_hours: int = 72
    demand_days: int = 2  # "a team near you needs a player" is only said about today and tomorrow


@dataclass(frozen=True)
class Option:
    key: str
    label: str
    dates: list[date]


@dataclass(frozen=True)
class Prompt:
    key: str  # stable for one question, e.g. "weekend:2027-01-02"; sent back on dismissal and in events
    kind: Kind
    title: str
    body: str
    options: list[Option]
    demand_count: int | None = None  # open games near the player on the offered days; None = not known


@dataclass(frozen=True)
class Context:
    now: datetime  # timezone-aware
    tz: ZoneInfo
    busy_days: set[date] = field(default_factory=set)  # local days with availability or a confirmed match
    snooze_until: datetime | None = None
    demand: dict[date, int] | None = None  # open games nearby per local day; None = could not be worked out
    inactive_days: int | None = None  # days since the player last shared a slot or took a place; None = never
    released: list[date] = field(default_factory=list)  # days whose match was called off (slot handed back, off)


def _label(d: date, today: date) -> str:
    if d == today:
        return "Today"
    if d == today + timedelta(days=1):
        return "Tomorrow"
    return d.strftime("%a")


def _teams(n: int) -> str:
    return "1 team" if n == 1 else f"{n} teams"


def decide(ctx: Context, cfg: PromptConfig | None = None) -> Prompt | None:
    cfg = cfg or PromptConfig()
    if ctx.snooze_until is not None and ctx.now < ctx.snooze_until:
        return None
    local = ctx.now.astimezone(ctx.tz)
    today = local.date()

    def is_open(d: date) -> bool:
        if d < today or d in ctx.busy_days:
            return False
        return d > today or local.hour < cfg.same_day_cutoff_hour

    def demand_for(days: list[date]) -> int | None:
        return None if ctx.demand is None else sum(ctx.demand.get(d, 0) for d in days)

    def body_for(days: list[date]) -> str:
        n = demand_for(days)
        if n:
            return f"{_teams(n)} near you {'is' if n == 1 else 'are'} looking for players."
        if ctx.inactive_days is not None and ctx.inactive_days >= cfg.inactive_days:
            return "It's been a while. Let nearby captains know you're available."
        return "Let nearby captains know you're available."

    # 1. A match was called off: the player's time came back switched off. Ask, never assume.
    back = sorted({d for d in ctx.released if d >= today and (d > today or local.hour < cfg.same_day_cutoff_hour)})
    if back:
        d = back[0]
        when = _label(d, today).lower() if d <= today + timedelta(days=1) else f"on {d.strftime('%A')}"
        return Prompt(
            key=f"released:{d.isoformat()}",
            kind="released",
            title=f"Still free {when}?",
            body="Your match was called off. Your availability stays off until you say so.",
            options=[Option("day", _label(d, today), [d])],
            demand_count=demand_for([d]),
        )

    # 2. Real demand today or tomorrow comes before the weekend question.
    near = [today + timedelta(days=i) for i in range(cfg.demand_days)]
    wanted = [d for d in near if is_open(d) and ctx.demand and ctx.demand.get(d, 0) > 0]
    if wanted:
        n = sum((ctx.demand or {}).get(d, 0) for d in wanted)
        when = " or ".join(_label(d, today).lower() for d in wanted)
        return Prompt(
            key=f"demand:{wanted[0].isoformat()}",
            kind="demand",
            title=f"{_teams(n)} near you {'needs' if n == 1 else 'need'} a player {when}",
            body="Free to play? Let them know.",
            options=[Option(f"d{i}", _label(d, today), [d]) for i, d in enumerate(wanted)],
            demand_count=n,
        )

    # 3. This weekend. On a Sunday "this weekend" is today only.
    wd = today.weekday()  # Monday = 0
    sat = today + timedelta(days=(5 - wd) % 7)
    weekend = [today] if wd == 6 else [sat, sat + timedelta(days=1)]
    free = [d for d in weekend if is_open(d)]
    if len(free) == 2:
        s, u = free
        return Prompt(
            key=f"weekend:{s.isoformat()}",
            kind="weekend",
            title="Up for a game this weekend?",
            body=body_for(free),
            options=[
                Option("sat", _label(s, today), [s]),
                Option("sun", _label(u, today), [u]),
                Option("both", "Both days", [s, u]),
            ],
            demand_count=demand_for(free),
        )
    if len(free) == 1:
        d = free[0]
        if d == today:
            title = "Free to play today?"
        elif d == today + timedelta(days=1):
            title = "Up for a game tomorrow?"
        else:
            title = f"Up for a game this {d.strftime('%A')}?"
        return Prompt(
            key=f"day:{d.isoformat()}",
            kind="day",
            title=title,
            body=body_for([d]),
            options=[Option("day", _label(d, today), [d])],
            demand_count=demand_for([d]),
        )
    return None


def snooze_until(action: DismissAction, now: datetime, tz: ZoneInfo, cfg: PromptConfig | None = None) -> datetime:
    """When the card may ask again. "Not this week" lasts until Monday morning in the player's own timezone."""
    cfg = cfg or PromptConfig()
    if action == "later":
        return now + timedelta(hours=cfg.later_hours)
    if action == "close":
        return now + timedelta(hours=cfg.close_hours)
    local = now.astimezone(tz)
    monday = local.date() + timedelta(days=7 - local.weekday())
    return datetime(monday.year, monday.month, monday.day, tzinfo=tz)
