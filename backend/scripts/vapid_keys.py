"""Generate VAPID keys for admin Web Push and write them to backend/.env (never printed).

    cd backend && PYTHONPATH=. uv run python scripts/vapid_keys.py

Existing keys are kept: rotating them would silently break every saved browser subscription.
"""

import base64
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

ENV = Path(__file__).resolve().parents[1] / ".env"


def b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def main() -> int:
    text = ENV.read_text() if ENV.exists() else ""
    if "VAPID_PRIVATE_KEY=" in text:
        print("VAPID keys already present in .env; nothing written.")
        return 0
    key = ec.generate_private_key(ec.SECP256R1())
    private = b64url(key.private_numbers().private_value.to_bytes(32, "big"))
    public = b64url(
        key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    )
    with ENV.open("a") as f:
        if text and not text.endswith("\n"):
            f.write("\n")
        f.write(f"VAPID_PUBLIC_KEY={public}\nVAPID_PRIVATE_KEY={private}\n")
    print(f"VAPID keys written to {ENV}. Restart the API to use them.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
