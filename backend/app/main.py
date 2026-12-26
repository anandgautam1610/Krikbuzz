import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import database
from app.config import get_settings
from app.rate_limit import chat_rate_limiter
from app.routers import auth, chat, health, matches, ws
from app.seed import seed_data
from app.simulator import run_demo_simulator_loop, simulator
from app.ws import hub


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize DB, seed data, run demo simulator loop, and clean up on shutdown."""
    settings = get_settings()
    database.Base.metadata.create_all(bind=database.engine)
    db = database.SessionLocal()
    try:
        seed_data(db)
    finally:
        db.close()

    sim_task: asyncio.Task[None] | None = None
    if settings.simulator_enabled:
        sim_task = asyncio.create_task(
            run_demo_simulator_loop(
                match_id="demo",
                interval_seconds=settings.simulator_interval_seconds,
            )
        )

    try:
        yield
    finally:
        if sim_task is not None:
            sim_task.cancel()
            with suppress(asyncio.CancelledError):
                await sim_task
        await simulator.shutdown()
        await hub.reset()
        chat_rate_limiter.reset()


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application."""
    settings = get_settings()
    application = FastAPI(
        title="Krikbuzz Live API",
        version="0.3.0",
        description="Phase 3 backend for Krikbuzz Live real-time cricket match centre.",
        lifespan=lifespan,
    )

    required_origins = [
        "https://krikbuzz-zeta-dun.vercel.app",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    allowed_origins = list(
        dict.fromkeys(
            origin.rstrip("/")
            for origin in [*settings.cors_origins, *required_origins]
            if origin and origin != "*"
        )
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(health.router)
    application.include_router(auth.router)
    application.include_router(matches.router)
    application.include_router(chat.router)
    application.include_router(ws.router)

    return application


app = create_app()
