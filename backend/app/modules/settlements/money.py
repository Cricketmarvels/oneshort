"""Adding up one match fee. Pure integer paise, one place, used by every screen and message.

A fee record's ``amount_paise`` can hold two things: this match's share and earlier dues the captain added to it.
These helpers keep the two apart so no total ever mixes them without saying so.

Rule for part payments: money received on a part-paid fee counts towards this match first, then earlier dues.
(A fully paid fee needs no rule: both parts are paid.)
"""

from typing import Any

from app.common.enums import PaymentStatus as P

OWED = (P.PENDING.value, P.DISPUTED.value, P.PAID.value)
OPEN = (P.PENDING.value, P.DISPUTED.value)


def split_amount(r: dict[str, Any]) -> tuple[int, int]:
    """(this match, earlier dues) inside ``amount_paise``. An advance held for the player comes off this match."""
    amount = int(r["amount_paise"])
    earlier = min(amount, max(0, int(r.get("carried_paise", 0)) + max(0, int(r.get("prior_paise", 0)))))
    return amount - earlier, earlier


def received(r: dict[str, Any]) -> int:
    return int(r["amount_paise"]) if r["status"] == P.PAID else int(r.get("credited_paise", 0))


def balance(r: dict[str, Any]) -> int:
    return max(0, int(r["amount_paise"]) - int(r.get("credited_paise", 0))) if r["status"] in OPEN else 0


def split_balance(r: dict[str, Any]) -> tuple[int, int]:
    """(this match, earlier dues) still to pay."""
    left = balance(r)
    match_part, _ = split_amount(r)
    match_left = min(left, max(0, match_part - int(r.get("credited_paise", 0))))
    return match_left, left - match_left


def remindable(r: dict[str, Any], viewer_id: Any = None) -> bool:
    """Gets a reminder from 'remind all': owes money, has an account, hasn't already said they paid, and is not
    in a dispute. The captain never reminds themselves."""
    return (
        r["status"] == P.PENDING
        and balance(r) > 0
        and not r.get("is_guest")
        and not r.get("paid_claim")
        and r["player_id"] != viewer_id
    )


def summarise(recs: list[dict[str, Any]], match_cost: int, rounding_extra: int, viewer_id: Any) -> dict[str, int]:
    owed = [r for r in recs if r["status"] in OWED]
    match_payable = sum(split_amount(r)[0] for r in owed)
    earlier_payable = sum(split_amount(r)[1] for r in owed)
    match_out = sum(split_balance(r)[0] for r in owed)
    earlier_out = sum(split_balance(r)[1] for r in owed)
    not_collected = sum(split_amount(r)[0] for r in recs if r["status"] == P.EXEMPTED)
    moved = sum(split_amount(r)[0] for r in recs if r["status"] == P.CARRIED)
    out = {
        "match_cost_paise": match_cost,
        "payable_paise": match_payable + earlier_payable,
        "match_payable_paise": match_payable,
        "earlier_payable_paise": earlier_payable,
        "received_paise": match_payable + earlier_payable - match_out - earlier_out,
        "match_received_paise": match_payable - match_out,
        "earlier_received_paise": earlier_payable - earlier_out,
        "outstanding_paise": match_out + earlier_out,
        "match_outstanding_paise": match_out,
        "earlier_outstanding_paise": earlier_out,
        "disputed_paise": sum(balance(r) for r in recs if r["status"] == P.DISPUTED),
        "overpaid_paise": sum(int(r.get("overpaid_paise", 0)) for r in recs),
        "not_collected_paise": not_collected,
        "moved_paise": moved,
        "advance_used_paise": max(0, match_cost + rounding_extra - match_payable - not_collected - moved),
        "rounding_extra_paise": rounding_extra,
        "player_count": len(recs),
        "paid_count": sum(1 for r in recs if r["status"] == P.PAID),
        "unpaid_count": sum(1 for r in recs if balance(r) > 0),
        "part_paid_count": sum(1 for r in recs if balance(r) > 0 and int(r.get("credited_paise", 0)) > 0),
        "waiting_count": sum(1 for r in recs if balance(r) > 0 and r.get("paid_claim")),
        "disputed_count": sum(1 for r in recs if r["status"] == P.DISPUTED),
        "no_fee_count": sum(1 for r in recs if r["status"] == P.EXEMPTED),
        "moved_count": sum(1 for r in recs if r["status"] == P.CARRIED),
        "remindable_count": sum(1 for r in recs if remindable(r, viewer_id)),
    }
    return out
