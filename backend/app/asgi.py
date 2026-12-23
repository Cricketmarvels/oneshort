"""Module-level ASGI app, for hosts that import ``app`` instead of calling the factory (Vercel)."""

from app.main import create_app

app = create_app()
