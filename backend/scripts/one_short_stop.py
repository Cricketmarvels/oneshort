"""Emergency stop for "One Short?": end every running search and close its open invitations.

Confirmed players are never touched: only searches still looking are ended, and only invitations still waiting
for an answer are closed. Run it after switching dispatch off (ONE_SHORT_DISPATCH_ENABLED=false) so nothing new
starts while it works.

    cd backend && uv run python -m scripts.one_short_stop          # dry run: list what would be stopped
    cd backend && uv run python -m scripts.one_short_stop --run    # stop them

It uses the database named by the environment (MONGODB_URI / MONGODB_DB), like the API itself.
"""

import asyncio
import sys

from app.core.config import get_settings
from app.core.container import build_container
from app.modules.one_short.service import OneShortService


async def main() -> None:
    run = "--run" in sys.argv
    c = build_container(get_settings())
    svc = OneShortService(c)
    stopped = 0
    async for s in svc.searches.find({"state": "active"}):
        waiting = await svc.inv.count_documents({"search_id": s["_id"], "invitation_status": "pending"})
        print(f"search {s['_id']}  match {s['match_id']}  filled {s['filled']}/{s['requested']}  waiting {waiting}")
        if run:
            stopped += int(await svc._end(s["_id"], "cancelled", "cancelled"))
    print(f"{stopped} search(es) stopped." if run else "Dry run: add --run to stop them.")
    await c.mongo.close()


if __name__ == "__main__":
    asyncio.run(main())
