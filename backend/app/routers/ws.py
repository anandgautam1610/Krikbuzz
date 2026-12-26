import asyncio
from contextlib import suppress

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app import database
from app.models import Ball, Match
from app.simulator import build_ball_ws_message, build_scoreboard_snapshot
from app.ws import hub

router = APIRouter(tags=["websocket"])


@router.websocket("/ws")
async def match_websocket(
    websocket: WebSocket,
    matchId: str = Query(...),
    since: int = Query(default=0),
) -> None:
    """Stream ball and leaderboard events for a match with reconnect replay."""
    db = database.SessionLocal()
    try:
        match = db.scalar(select(Match).where(Match.id == matchId))
        if match is None:
            await websocket.close(code=1008, reason=f"Match '{matchId}' not found")
            return
    finally:
        db.close()

    await websocket.accept()
    sub = await hub.register(websocket, matchId, since)

    try:
        # Query missed balls AFTER registering in hub so live events are buffered.
        db = database.SessionLocal()
        try:
            match = db.scalar(select(Match).where(Match.id == matchId))
            fallback_scoreboard = build_scoreboard_snapshot(match) if match is not None else {}
            missed_balls = list(
                db.scalars(
                    select(Ball)
                    .where(Ball.match_id == matchId, Ball.seq > since)
                    .order_by(Ball.seq.asc())
                ).all()
            )
            replay_messages = []
            for ball in missed_balls:
                raw_sb = (
                    ball.raw_event.get("scoreboard")
                    if isinstance(ball.raw_event, dict)
                    else None
                )
                scoreboard = raw_sb if isinstance(raw_sb, dict) else fallback_scoreboard
                replay_messages.append(build_ball_ws_message(ball, scoreboard))
        finally:
            db.close()

        # 1. Replay all missed balls strictly in ascending seq order first.
        for msg in replay_messages:
            await websocket.send_json(msg)
            sub.last_sent_seq = int(msg["seq"])

        # 2. Stream live events buffered/arriving after replay, deduplicating by seq.
        async def sender_loop() -> None:
            try:
                while True:
                    msg = await sub.queue.get()
                    if msg.get("type") == "ball":
                        seq = int(msg["seq"])
                        if seq <= sub.last_sent_seq:
                            continue
                        await websocket.send_json(msg)
                        sub.last_sent_seq = seq
                    else:
                        await websocket.send_json(msg)
            except (WebSocketDisconnect, RuntimeError):
                return

        async def receiver_loop() -> None:
            try:
                while True:
                    await websocket.receive_text()
            except (WebSocketDisconnect, RuntimeError):
                return

        sender_task = asyncio.create_task(sender_loop())
        receiver_task = asyncio.create_task(receiver_loop())
        try:
            done, pending = await asyncio.wait(
                {sender_task, receiver_task},
                return_when=asyncio.FIRST_COMPLETED,
            )
            for task in pending:
                task.cancel()
                with suppress(asyncio.CancelledError, WebSocketDisconnect, RuntimeError):
                    await task
            for task in done:
                if not task.cancelled():
                    task.exception()
        finally:
            for task in (sender_task, receiver_task):
                if not task.done():
                    task.cancel()
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await hub.unregister(sub)
