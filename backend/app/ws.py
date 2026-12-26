import asyncio
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket


@dataclass(eq=False)
class ClientSubscription:
    """Tracks a single WebSocket subscriber for a match."""

    websocket: WebSocket
    match_id: str
    queue: asyncio.Queue[dict[str, Any]] = field(
        default_factory=lambda: asyncio.Queue(maxsize=1000)
    )
    last_sent_seq: int = 0


class MatchHub:
    """Thread-safe / async-safe pub-sub hub for match WebSocket connections."""

    def __init__(self) -> None:
        self._clients: dict[str, set[ClientSubscription]] = {}
        self._lock: asyncio.Lock | None = None

    def _get_lock(self) -> asyncio.Lock:
        if self._lock is None:
            self._lock = asyncio.Lock()
        return self._lock

    async def reset(self) -> None:
        """Clear all active clients and reset loop-bound primitives on shutdown."""
        self._clients.clear()
        self._lock = None

    async def register(
        self, websocket: WebSocket, match_id: str, since: int
    ) -> ClientSubscription:
        """Register a client before DB replay so no live broadcasts are missed."""
        sub = ClientSubscription(
            websocket=websocket,
            match_id=match_id,
            last_sent_seq=since,
        )
        async with self._get_lock():
            self._clients.setdefault(match_id, set()).add(sub)
        return sub

    async def unregister(self, sub: ClientSubscription) -> None:
        """Remove a disconnected client from the match hub."""
        async with self._get_lock():
            subscribers = self._clients.get(sub.match_id)
            if subscribers is not None:
                subscribers.discard(sub)
                if not subscribers:
                    self._clients.pop(sub.match_id, None)

    async def broadcast(self, match_id: str, message: dict[str, Any]) -> None:
        """Enqueue a message to all connected clients for a match without blocking."""
        async with self._get_lock():
            targets = list(self._clients.get(match_id, ()))

        stale: list[ClientSubscription] = []
        for sub in targets:
            try:
                sub.queue.put_nowait(message)
            except asyncio.QueueFull:
                stale.append(sub)

        if stale:
            async with self._get_lock():
                subscribers = self._clients.get(match_id)
                if subscribers is not None:
                    for sub in stale:
                        subscribers.discard(sub)

    async def client_count(self, match_id: str | None = None) -> int:
        """Return active WebSocket subscriber count (overall or per match)."""
        async with self._get_lock():
            if match_id is not None:
                return len(self._clients.get(match_id, ()))
            return sum(len(s) for s in self._clients.values())


hub = MatchHub()
