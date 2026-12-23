"""Close matches whose result is already recorded but that still show as open or live.

Recording a result now closes the match by itself; this tidies up the ones recorded before that change. It marks
each as played exactly as the app does (status, attendance, captain's match count, player stats) and sends no
notification. Matches without a recorded result are not touched.

    cd backend && uv run python -m scripts.close_resulted_matches          # dry run: list them
    cd backend && uv run python -m scripts.close_resulted_matches --run    # close them

It uses the database named by the environment (MONGODB_URI / MONGODB_DB), like the API itself.
"""

import asyncio
import sys

from app.core.config import get_settings
from app.core.container import build_container
from app.modules.teams.record import close_match


async def main() -> None:
    run = "--run" in sys.argv
    c = build_container(get_settings())
    closed = 0
    q = {"result.outcome": {"$exists": True}, "match_status": {"$nin": ["completed", "cancelled"]}}
    async for m in c.mongo["matches"].find(q):
        print(f"match {m['_id']}  {m['match_status']}  result {m['result']['outcome']}  ended {m['end_at']:%Y-%m-%d}")
        if run:
            closed += int(await close_match(c, m, m["result"].get("recorded_by") or m["captain_id"], quiet=True))
    print(f"{closed} match(es) closed." if run else "Dry run: add --run to close them.")
    await c.mongo.close()


if __name__ == "__main__":
    asyncio.run(main())
