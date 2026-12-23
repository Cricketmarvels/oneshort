"""Copy the API's settings into the Vercel project (production environment), with the values a cloud host needs.

    cd backend && uv run python ../scripts/vercel-env.py              # everything except the timer secret
    cd backend && uv run python ../scripts/vercel-env.py --with-cron  # also switch the timed jobs on
    cd backend && uv run python ../scripts/vercel-env.py --uat        # the UAT project (oneshort-uat) instead

UAT gets its own database (cricket_platform_uat), its own address in links, and its own sign-in secret, so a
UAT session can never be used on production. Timed jobs stay off in UAT.

Reads backend/.env and backend/atlas-credentials.env. Values go to the Vercel CLI on stdin and are never printed.
Without --with-cron the timer route answers 404, so a test copy never sends reminders alongside the real site.
"""

import hashlib
import hmac
import re
import secrets
import subprocess
import sys
from pathlib import Path

from dotenv import dotenv_values

BACKEND = Path(__file__).resolve().parents[1] / "backend"
OVERRIDES = {
    "STORAGE_PROVIDER": "mongo",  # no lasting disk: images live in the database
    "SCHEDULER_ENABLED": "false",  # no background loop: Vercel calls /internal/cron/tick (vercel.json)
    "SCHEDULER_INTERVAL_SECONDS": "300",  # matches the */5 timer, so the search re-index window has no gaps
    "TRUST_FORWARDED_FOR": "true",  # Vercel overwrites X-Forwarded-For with the real client address
    "RATE_LIMITER_BACKEND": "mongo",  # several instances share one limit
    "MONGODB_MAX_POOL_SIZE": "10",  # per instance; the free Atlas tier caps total connections
    "WEB_INDEX_DIR": "app/web_static",
    "MAX_UPLOAD_BYTES": "4000000",  # Vercel refuses request bodies over 4.5 MB
}
UAT_PROJECT, UAT_URL, UAT_DB = "oneshort-uat", "https://oneshort-uat.vercel.app", "cricket_platform_uat"
SECRET_NAME = re.compile(r"SECRET|TOKEN|KEY|PASSWORD|_URI|CLOUDINARY_URL|_JSON|_SID")


def main() -> None:
    env = {k: v for k, v in dotenv_values(BACKEND / ".env").items() if v}
    atlas = re.search(r"^MONGODB_URI=(\S+)", (BACKEND / "atlas-credentials.env").read_text(), re.M)
    if not atlas:
        raise SystemExit("no MONGODB_URI in atlas-credentials.env")
    env["MONGODB_URI"] = atlas.group(1).strip("\"'")
    env |= OVERRIDES
    uat = "--uat" in sys.argv
    if uat:
        # derived, so it stays the same between runs (people stay signed in) yet never equals production's
        derived = hmac.new(env["JWT_SECRET"].encode(), b"oneshort-uat", hashlib.sha256).hexdigest()
        # UAT only: the "add your WhatsApp number" code is shown on screen (no real text is sent from UAT)
        env |= {"MONGODB_DB": UAT_DB, "APP_BASE_URL": UAT_URL, "JWT_SECRET": derived, "PHONE_CONFIRM_TEST_MODE": "true"}
        env.pop("CRON_SECRET", None)
    elif "--with-cron" in sys.argv:
        env["CRON_SECRET"] = secrets.token_urlsafe(32)
    project = ["--project", UAT_PROJECT] if uat else []
    failed = []
    for name, value in sorted(env.items()):
        kind = "--sensitive" if SECRET_NAME.search(name) else "--no-sensitive"
        cmd = ["npx", "--yes", "vercel", "env", "add", name, "--environment", "production", "--force", "--yes"]
        cmd += [kind, *project]
        r = subprocess.run(cmd, input=value, text=True, capture_output=True, cwd=BACKEND, check=False)  # noqa: S603
        ok = r.returncode == 0
        print(f"{'ok  ' if ok else 'FAIL'} {name}")
        if not ok:
            failed.append(name)
            print("     ", (r.stderr or r.stdout).replace(value, "***").strip().splitlines()[-1][:200])
    print(f"{len(env) - len(failed)} set, {len(failed)} failed")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
