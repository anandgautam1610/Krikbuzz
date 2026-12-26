"""Load & reconnect-replay verification script for Krikbuzz Live Phase 2.

Usage:
    # Self-contained run (spawns ephemeral local server with fast auto-simulator):
    python scripts/load_replay_test.py

    # Against an already running server:
    python scripts/load_replay_test.py --url http://127.0.0.1:8000 --clients 15
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import socket
import sys
import tempfile
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path

import httpx
import uvicorn
import websockets
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import database  # noqa: E402
from app.main import create_app  # noqa: E402


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@asynccontextmanager
async def _ephemeral_server():
    with tempfile.TemporaryDirectory() as tmp_dir:
        db_path = Path(tmp_dir) / "load_test.db"
        db_url = f"sqlite:///{db_path.as_posix()}"
        os.environ["DATABASE_URL"] = db_url
        os.environ["SIMULATOR_ENABLED"] = "true"
        os.environ["SIMULATOR_INTERVAL_SECONDS"] = "0.25"

        test_engine = database.create_db_engine(db_url)
        database.engine = test_engine
        database.SessionLocal = sessionmaker(
            bind=test_engine, autocommit=False, autoflush=False, expire_on_commit=False
        )

        port = _find_free_port()
        app = create_app()
        server = uvicorn.Server(
            uvicorn.Config(
                app,
                host="127.0.0.1",
                port=port,
                log_level="warning",
                ws="websockets-sansio",
            )
        )
        task = asyncio.create_task(server.serve())
        base_url = f"http://127.0.0.1:{port}"
        async with httpx.AsyncClient(base_url=base_url) as client:
            for _ in range(50):
                try:
                    if (await client.get("/api/health")).status_code == 200:
                        break
                except httpx.HTTPError:
                    pass
                await asyncio.sleep(0.05)

        try:
            yield base_url
        finally:
            server.should_exit = True
            with suppress(asyncio.TimeoutError):
                await asyncio.wait_for(task, timeout=5.0)
            test_engine.dispose()


async def run_replay_check(base_url: str, num_clients: int) -> None:
    ws_base = base_url.replace("http://", "ws://").replace("https://", "wss://")
    ws_url = f"{ws_base}/ws?matchId=demo"
    received: list[list[int]] = [[] for _ in range(num_clients)]
    stop_event = asyncio.Event()

    async def client_loop(idx: int, since: int, stop_after_seq: int | None = None) -> None:
        async with websockets.connect(f"{ws_url}&since={since}") as ws:
            async for raw in ws:
                msg = json.loads(raw)
                if msg.get("type") == "ball":
                    seq = int(msg["seq"])
                    received[idx].append(seq)
                    if stop_after_seq and seq >= stop_after_seq:
                        return
                if stop_event.is_set():
                    return

    print(f"Connecting {num_clients} WebSocket clients to {ws_url}...")
    first_target = 2
    client0 = asyncio.create_task(client_loop(0, since=0, stop_after_seq=first_target))
    others = [asyncio.create_task(client_loop(i, since=0)) for i in range(1, num_clients)]

    await asyncio.wait_for(client0, timeout=15.0)
    last_seq = received[0][-1]
    print(f"Client 0 disconnected at seq={last_seq}; waiting for 3 new balls...")

    target_seq = last_seq + 3
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        if all(received[i] and received[i][-1] >= target_seq for i in range(1, num_clients)):
            break
        await asyncio.sleep(0.05)
    else:
        raise TimeoutError("Timed out waiting for 3 live balls")

    print(f"Reconnecting Client 0 with since={last_seq}...")
    final_seq = target_seq + 1
    client0_reconnected = asyncio.create_task(
        client_loop(0, since=last_seq, stop_after_seq=final_seq)
    )
    await asyncio.wait_for(client0_reconnected, timeout=15.0)

    deadline = time.monotonic() + 10.0
    while time.monotonic() < deadline:
        if all(received[i] and received[i][-1] >= final_seq for i in range(1, num_clients)):
            break
        await asyncio.sleep(0.05)

    stop_event.set()
    await asyncio.gather(*others, return_exceptions=True)

    for idx, seqs in enumerate(received):
        assert seqs, f"Client {idx} received 0 balls"
        assert len(seqs) == len(set(seqs)), f"Client {idx} saw duplicate balls: {seqs}"
        expected = list(range(seqs[0], seqs[-1] + 1))
        assert seqs == expected, f"Client {idx} missed or reordered balls: {seqs}"

    print(
        f"PASS: All {num_clients} clients (including reconnected Client 0 from seq={last_seq} -> {received[0][-1]}) "
        f"received contiguous, deduplicated ball sequences!"
    )


async def main() -> None:
    parser = argparse.ArgumentParser(description="Krikbuzz Live WS load/replay test")
    parser.add_argument("--url", help="Base HTTP URL of running server (spawns one if omitted)")
    parser.add_argument("--clients", type=int, default=12, help="Number of concurrent WS clients")
    args = parser.parse_args()

    if args.url:
        await run_replay_check(args.url.rstrip("/"), args.clients)
    else:
        async with _ephemeral_server() as base_url:
            await run_replay_check(base_url, args.clients)


if __name__ == "__main__":
    asyncio.run(main())
