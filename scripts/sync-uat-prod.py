"""Two-way sync of real data between the production and UAT databases (same Atlas cluster). Newest edit wins.

    cd backend && uv run python ../scripts/sync-uat-prod.py          # dry run: show what would change
    cd backend && uv run python ../scripts/sync-uat-prod.py --run    # apply; backs up every production doc first

Rules
- Only business data is synced (COLLECTIONS). Logs, sessions, rate limits, OTPs, caches and notifications are not:
  copying notifications would show alerts that one site never sent.
- A record that exists on one side only is copied to the other. A record on both sides is copied from the side
  with the newer ``updated_at``; equal or missing timestamps are left alone.
- Phone verification never travels from UAT to production (UAT verifies numbers with a test simulator).
- ``--hold=guest,admin`` keeps those accounts out of production: nothing about a user whose name or email
  contains one of the words is copied UAT -> production (their account, profiles, search entry, availability).
- A fee split has no ``updated_at`` change when it is replaced or reminded, so its latest of updated/shared/
  replaced/reminded time counts as its edit time.
- Before any production write, the production version of each touched record goes to .data/sync-backups/.
"""

import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

from bson import json_util
from pymongo import MongoClient

ROOT = Path(__file__).resolve().parents[1]
COLLECTIONS = [
    "users", "player_profiles", "captain_profiles", "teams", "team_members", "matches", "match_rosters",
    "invitations", "availability", "settlements", "payment_records", "media_files", "venues", "search_index",
]
NEVER_TO_PROD = {"users": {"mobile_number", "mobile_verified", "phone_verified_at", "verified_via"}}


def stamp(d: dict):
    """When the record last changed: ``updated_at``, or a later shared/replaced/reminded time on a fee split."""
    times = [d.get(k) for k in ("updated_at", "published_at", "superseded_at", "reminded_all_at")]
    times = [t for t in times if isinstance(t, datetime)]
    return max(times) if times else None


def main() -> None:
    run = "--run" in sys.argv
    hold = [w.lower() for a in sys.argv if a.startswith("--hold=") for w in a[7:].split(",") if w]
    uri = re.search(r"mongodb\+srv://\S+", (ROOT / "backend/atlas-credentials.env").read_text()).group(0).strip("'\"")
    cl = MongoClient(uri, tz_aware=True, w="majority")
    prod, uat = cl["cricket_platform"], cl["cricket_platform_uat"]
    backup: dict[str, list] = {}
    plan = []
    conflicts: list[str] = []
    held: set[str] = set()
    for db in (prod, uat):
        for x in db.users.find({}, {"full_name": 1, "name": 1, "email": 1}):
            text = " ".join(str(x.get(k) or "") for k in ("full_name", "name", "email")).lower()
            if any(w in text for w in hold):
                held.add(str(x["_id"]))

    def is_held(c: str, i, doc: dict) -> bool:
        return bool(held) and (
            str(i) in held or str(i).split(":")[-1] in held or str(doc.get("user_id")) in held
        ) and c in {"users", "player_profiles", "captain_profiles", "search_index", "availability", "team_members"}

    for c in COLLECTIONS:
        p = {d["_id"]: d for d in prod[c].find({})}
        u = {d["_id"]: d for d in uat[c].find({})}
        for i in set(p) | set(u):
            a, b = p.get(i), u.get(i)
            if a == b:
                continue
            if a is None:
                plan.append((c, i, "uat->prod", "new", b))
            elif b is None:
                plan.append((c, i, "prod->uat", "new", a))
            else:
                ta, tb = stamp(a), stamp(b)
                if ta and tb and ta != tb:
                    plan.append((c, i, "uat->prod" if tb > ta else "prod->uat", "update", b if tb > ta else a))
                    continue
                if c == "users" and set(a.get("roles", [])) != set(b.get("roles", [])):
                    # a role added on either side (e.g. captain tools switched on) is kept on both
                    roles = sorted(set(a.get("roles", [])) | set(b.get("roles", [])))
                    if set(a.get("roles", [])) != set(roles):
                        plan.append((c, i, "uat->prod", "roles", {**a, "roles": roles}))
                    if set(b.get("roles", [])) != set(roles):
                        plan.append((c, i, "prod->uat", "roles", {**b, "roles": roles}))
                    continue
                conflicts.append(f"{c}:{i}")
    # The same email registered separately on each side (e.g. the admin login) is two accounts, not one to copy:
    # copying either would break the other side's one-account-per-email rule. Each side keeps its own.
    pe = {x["email"]: str(x["_id"]) for x in prod.users.find({"email": {"$type": "string"}}, {"email": 1})}
    ue = {x["email"]: str(x["_id"]) for x in uat.users.find({"email": {"$type": "string"}}, {"email": 1})}
    twins = {i for e in set(pe) & set(ue) if pe[e] != ue[e] for i in (pe[e], ue[e])}
    USERISH = {"users", "player_profiles", "captain_profiles", "search_index", "availability"}
    apart = [
        x for x in plan
        if x[0] in USERISH
        and (str(x[1]) in twins or str(x[1]).split(":")[-1] in twins or str(x[4].get("user_id")) in twins)
    ]
    plan = [x for x in plan if x not in apart]
    for c, i, _way, _kind, _doc in apart:
        print(f"left alone (separate account with the same email on each side): {c}:{i}")
    # A held account keeps its own sign-in on each side (UAT's guest has its own password): its user record is
    # not copied to UAT either.
    own = [x for x in plan if x[2] == "prod->uat" and x[0] == "users" and str(x[1]) in held and x[3] != "new"]
    plan = [x for x in plan if x not in own]
    for c, i, _way, _kind, _doc in own:
        print(f"left alone (held account keeps its own sign-in on UAT): {c}:{i}")
    kept_out = [x for x in plan if x[2] == "uat->prod" and is_held(x[0], x[1], x[4])]
    plan = [x for x in plan if x not in kept_out]
    for c, i, _way, kind, _doc in kept_out:
        print(f"held back (not copied to production): {kind} {c}:{i}")
    if hold:
        print(f"Holding {len(held)} account(s) out of production; {len(kept_out)} change(s) held back.")
    for c, i, way, kind, doc in sorted(plan, key=lambda x: (x[0], x[2])):
        print(f"{way:9} {kind:6} {c}:{i}")
    for x in conflicts:
        print(f"left alone (differs, no newer side): {x}")
    print(f"\n{len(plan)} change(s). {'Applying…' if run else 'Dry run: add --run to apply.'}")
    if not run:
        return
    # Back up first, so a failed write can never leave production changed without a copy of what was there.
    for c, i, way, _kind, _doc in plan:
        if way == "uat->prod" and (old := prod[c].find_one({"_id": i})):
            backup.setdefault(c, []).append(old)
    if backup:
        d = ROOT / ".data/sync-backups"
        d.mkdir(parents=True, exist_ok=True)
        f = d / f"prod-before-sync-{datetime.now(UTC):%Y%m%dT%H%M%SZ}.json"
        f.write_text(json_util.dumps(backup))
        f.chmod(0o600)
        print(f"Production backup: {f}")
    # A match may hold only one shared fee split: retire the old one before the new shared one arrives.
    plan.sort(key=lambda x: x[4].get("settlement_status") == "published")
    for c, i, way, kind, doc in plan:
        if way == "uat->prod":
            old = prod[c].find_one({"_id": i})
            if old:
                keep = {k: old[k] for k in NEVER_TO_PROD.get(c, set()) if k in old}
                new = {k: v for k, v in doc.items() if k not in NEVER_TO_PROD.get(c, set())} | keep
            else:
                new = {k: v for k, v in doc.items() if k not in NEVER_TO_PROD.get(c, set())}
            prod[c].replace_one({"_id": i}, new, upsert=True)
        else:
            uat[c].replace_one({"_id": i}, doc, upsert=True)
    print("Done.")


if __name__ == "__main__":
    main()
