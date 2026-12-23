"""Refresh the UAT database from production. Both live on the same Atlas cluster.

    cd backend && uv run python ../scripts/uat-refresh.py          # report only
    cd backend && uv run python ../scripts/uat-refresh.py --run    # replace UAT with a fresh copy of production

Production (cricket_platform) is only read. UAT (cricket_platform_uat) is dropped and rewritten: every account,
team, match, photo and setting comes across, so testers sign in with their usual email and password.
Left out on purpose, so UAT can never reach real people or share a session with production:
  devices / push subscriptions, sign-in sessions, one-time codes, queued WhatsApp messages, rate-limit counters.
"""

import re
import sys
from pathlib import Path

from pymongo import MongoClient

BACKEND = Path(__file__).resolve().parents[1] / "backend"
PROD, UAT = "cricket_platform", "cricket_platform_uat"
SKIP = {
    "devices", "push_subscriptions", "push_receipts", "refresh_tokens", "revoked_sessions", "otp_codes",
    "whatsapp_outbox", "whatsapp_events", "rate_limits", "login_failures", "app_opens",
}  # fmt: skip


def main() -> None:
    run = "--run" in sys.argv
    m = re.search(r"^MONGODB_URI=(\S+)", (BACKEND / "atlas-credentials.env").read_text(), re.M)
    if not m:
        raise SystemExit("no MONGODB_URI in atlas-credentials.env")
    client: MongoClient = MongoClient(m.group(1).strip("\"'"), tz_aware=True, w="majority")
    src, dst = client[PROD], client[UAT]
    total = 0
    for coll in sorted(src.list_collection_names()):
        if coll.startswith("system."):
            continue
        n = src[coll].count_documents({})
        skipped = coll in SKIP
        if not run:
            if n:
                print(f"{n:8} {coll}{'  (left out)' if skipped else ''}")
            total += 0 if skipped else n
            continue
        dst[coll].drop()
        docs = [] if skipped else list(src[coll].find({}))
        if docs:
            dst[coll].insert_many(docs, ordered=False)
        for ix in src[coll].list_indexes():
            if ix["name"] != "_id_":
                opts = {k: v for k, v in ix.items() if k not in ("v", "key", "ns", "background")}
                dst[coll].create_index(list(ix["key"].items()), **opts)
        total += len(docs)
        if n and not skipped and dst[coll].count_documents({}) != n:
            print(f"DIFF {coll}")
    for coll in set(dst.list_collection_names()) - set(src.list_collection_names()) if run else ():
        dst[coll].drop()  # collections that no longer exist in production
    print(f"{'copied' if run else 'would copy'} {total} records into {UAT}")
    if run:
        print("users:", dst["users"].count_documents({}), "| photos:", dst["media_files"].count_documents({}))
    else:
        print("nothing written (add --run)")


if __name__ == "__main__":
    main()
