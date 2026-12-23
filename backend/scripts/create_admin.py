"""Create (or reset) the owner's admin login: an account that only has the admin role.

It has no player profile, so it never appears in player search, leaderboards or squads. The password is read
from a file and is never printed or logged.

cd backend && PYTHONPATH=. uv run python scripts/create_admin.py admin@example.com /path/to/password-file
"""

import asyncio
import sys
from pathlib import Path

from app.common.types import utcnow
from app.core.config import Settings
from app.core.container import build_container
from app.core.security import hash_secret


async def main(email: str, password: str) -> int:
    if len(password) < 12:
        print("the password file must hold at least 12 characters")
        return 2
    c = build_container(Settings())
    try:
        users = c.mongo["users"]
        now = utcnow()
        email = email.strip().lower()
        existing = await users.find_one({"email": email}, {"_id": 1, "roles": 1})
        if existing:
            if "admin" not in (existing.get("roles") or []):
                print("an account with this email exists and is not an admin; nothing changed")
                return 1
            await users.update_one(
                {"_id": existing["_id"]}, {"$set": {"password_hash": hash_secret(password), "updated_at": now}}
            )
            await c.audit.log(
                actor_id=existing["_id"],
                action="admin.password_reset_by_script",
                entity_type="user",
                entity_id=existing["_id"],
            )
            print("admin account already existed: password replaced")
            return 0
        doc = {
            "full_name": "OneShort Admin",
            "mobile_number": None,
            "email": email,
            "email_verified": False,
            "email_verified_at": None,
            "mobile_verified": False,
            "phone_verified_at": None,
            "verified_via": "password",
            "password_hash": hash_secret(password),
            "auth_providers": ["password"],
            "profile_image": None,
            "roles": ["admin"],
            "city": None,
            "timezone": "Asia/Kolkata",
            "account_status": "active",
            "notification_prefs": {"in_app": True, "push": True, "email": False, "muted_types": []},
            "agreement_version_accepted": None,
            "registration_completed_at": now,
            "created_at": now,
            "updated_at": now,
        }
        res = await users.insert_one(doc)
        await c.audit.log(
            actor_id=res.inserted_id, action="admin.created_by_script", entity_type="user", entity_id=res.inserted_id
        )
        print("admin account created")
        return 0
    finally:
        await c.close() if hasattr(c, "close") else None


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    sys.exit(asyncio.run(main(sys.argv[1], Path(sys.argv[2]).read_text().strip())))
