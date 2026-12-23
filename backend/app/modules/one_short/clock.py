"""The feature's clock. Batch timing and expiry read the time from here so tests can freeze it."""

from datetime import datetime

from app.common.types import utcnow


def now() -> datetime:
    return utcnow()
