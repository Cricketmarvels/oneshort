"""Copy the database from this machine to MongoDB Atlas, and the uploaded images into it.

    cd backend && uv run python ../scripts/atlas-copy.py            # report what would be copied
    cd backend && uv run python ../scripts/atlas-copy.py --run      # replace the Atlas copy with a fresh one

The local database is only read. On Atlas, each collection of the target database is dropped and rewritten,
with its indexes. Images from backend/uploads go into the ``media_files`` collection under their existing keys.
"""

import re
import sys
from datetime import UTC, datetime
from pathlib import Path

from dotenv import dotenv_values
from pymongo import MongoClient

BACKEND = Path(__file__).resolve().parents[1] / "backend"
KEY = re.compile(r"^/uploads/[A-Za-z0-9_-]{1,40}/[a-f0-9]{32}\.(?:jpg|png|webp)$")


def main() -> None:
    run = "--run" in sys.argv
    if run and "--overwrite-production" not in sys.argv:
        # The site moved to Atlas on 2026-12-19; since then this machine's database is the stale one.
        raise SystemExit(
            "Refusing: this would replace the live production database with this machine's old copy.\n"
            "Add --overwrite-production only if that is really what you mean."
        )
    env = dotenv_values(BACKEND / ".env")
    name = env.get("MONGODB_DB") or "cricket_platform"
    src = MongoClient(env.get("MONGODB_URI") or "mongodb://127.0.0.1:27018/?replicaSet=rs0", tz_aware=True)[name]
    atlas = re.search(r"^MONGODB_URI=(\S+)", (BACKEND / "atlas-credentials.env").read_text(), re.M)
    if not atlas:
        raise SystemExit("no MONGODB_URI in atlas-credentials.env")
    dst = MongoClient(atlas.group(1).strip("\"'"), tz_aware=True, w="majority")[name]
    total = 0
    for coll in sorted(src.list_collection_names()):
        if coll.startswith("system."):
            continue
        n = src[coll].estimated_document_count()
        total += n
        if not run:
            print(f"{n:8} {coll}")
            continue
        dst[coll].drop()
        batch: list[dict] = []
        for doc in src[coll].find({}):
            batch.append(doc)
            if len(batch) >= 500:
                dst[coll].insert_many(batch, ordered=False)
                batch = []
        if batch:
            dst[coll].insert_many(batch, ordered=False)
        for ix in src[coll].list_indexes():
            if ix["name"] == "_id_":
                continue
            opts = {k: v for k, v in ix.items() if k not in ("v", "key", "ns", "background")}
            dst[coll].create_index(list(ix["key"].items()), **opts)
        got = dst[coll].count_documents({})
        print(f"{'ok  ' if got == src[coll].count_documents({}) else 'DIFF'} {got:8} {coll}")
    files = [p for p in (BACKEND / "uploads").rglob("*") if p.is_file()]
    images = {f"/uploads/{p.parent.name}/{p.name}": p for p in files}
    images = {k: p for k, p in images.items() if KEY.match(k)}
    print(f"{total} documents, {len(images)} images ({sum(p.stat().st_size for p in images.values()) // 1024} KB)")
    if not run:
        print("nothing written (add --run)")
        return
    now = datetime.now(UTC)
    for key, p in images.items():
        data = p.read_bytes()
        dst["media_files"].replace_one(
            {"_id": key}, {"_id": key, "data": data, "size": len(data), "created_at": now}, upsert=True
        )
    print("images stored:", dst["media_files"].count_documents({}))
    stats = dst.command("dbstats")
    print(f"Atlas size: data {stats['dataSize'] // 1024} KB, storage {stats['storageSize'] // 1024} KB")


if __name__ == "__main__":
    main()
