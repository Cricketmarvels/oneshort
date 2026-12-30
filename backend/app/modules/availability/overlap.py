"""Pure time-overlap helpers (half-open intervals [start, end)).

A player is only "available" for a match when their slot actually overlaps the match
window. Matching calendar dates is NOT sufficient (FR-FP-3).
"""

from datetime import datetime
from typing import Any


def overlap_seconds(a_start: datetime, a_end: datetime, b_start: datetime, b_end: datetime) -> float:
    latest_start = max(a_start, b_start)
    earliest_end = min(a_end, b_end)
    return max(0.0, (earliest_end - latest_start).total_seconds())


def intervals_overlap(a_start: datetime, a_end: datetime, b_start: datetime, b_end: datetime) -> bool:
    return a_start < b_end and b_start < a_end


def coverage_ratio(slot_start: datetime, slot_end: datetime, match_start: datetime, match_end: datetime) -> float:
    """Fraction of the match window covered by the slot (0.0 – 1.0)."""
    duration = (match_end - match_start).total_seconds()
    if duration <= 0:
        return 0.0
    return min(1.0, overlap_seconds(slot_start, slot_end, match_start, match_end) / duration)


def merged_coverage(slots: list[tuple[datetime, datetime]], match_start: datetime, match_end: datetime) -> float:
    """Coverage of the match window by the union of several (non-overlapping) slots."""
    total = sum(overlap_seconds(s, e, match_start, match_end) for s, e in slots)
    duration = (match_end - match_start).total_seconds()
    return min(1.0, total / duration) if duration > 0 else 0.0


def contribution_for(slots: list[dict[str, Any]], match_start: datetime, match_end: datetime) -> str:
    """The fee choice a player declared for this window.

    Slots are the discovery pipeline's ``{"s", "e", "st", "c"}`` rows. If any slot that overlaps the
    match says ``non_payee`` the player asked to play free, so the captain sees that before inviting;
    everything else (including slots saved before the field existed) means they pay their share.
    """
    from app.common.types import ensure_utc

    for s in slots:
        if s.get("c") != "non_payee":
            continue
        if intervals_overlap(ensure_utc(s["s"]), ensure_utc(s["e"]), match_start, match_end):
            return "non_payee"
    return "payee"


Span = tuple[datetime, datetime]


def merge_spans(spans: list[Span]) -> list[Span]:
    """Join spans that touch or overlap; the result is sorted and has no two spans touching."""
    out: list[Span] = []
    for s, e in sorted(x for x in spans if x[1] > x[0]):
        if out and s <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], e))
        else:
            out.append((s, e))
    return out


def subtract_spans(span: Span, busy: list[Span], min_seconds: float = 0) -> list[Span]:
    """What is left of ``span`` once every ``busy`` span is cut out. Pieces shorter than ``min_seconds`` are dropped."""
    pieces: list[Span] = []
    cursor, end = span
    for b_start, b_end in merge_spans(busy):
        if b_end <= cursor or b_start >= end:
            continue
        if b_start > cursor:
            pieces.append((cursor, b_start))
        cursor = max(cursor, b_end)
        if cursor >= end:
            break
    if cursor < end:
        pieces.append((cursor, end))
    return [(s, e) for s, e in pieces if (e - s).total_seconds() >= max(min_seconds, 1)]
