import asyncio
import json
import socket
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path

import httpx
import pytest
import uvicorn
import websockets
from sqlalchemy.orm import sessionmaker

from app import database
from app.main import create_app


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@asynccontextmanager
async def _running_server(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    *,
    simulator_enabled: bool,
    simulator_interval: float = 0.2,
):
    db_path = tmp_path / "ws_test.db"
    db_url = f"sqlite:///{db_path.as_posix()}"

    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("JWT_SECRET", "ws-test-jwt-secret-key-for-replay-tests-99999")
    monkeypatch.setenv("ADMIN_EMAIL", "admin@krikbuzz.test")
    monkeypatch.setenv("ADMIN_PASSWORD", "AdminSecret123!")
    monkeypatch.setenv("SIMULATOR_ENABLED", "true" if simulator_enabled else "false")
    monkeypatch.setenv("SIMULATOR_INTERVAL_SECONDS", str(simulator_interval))

    test_engine = database.create_db_engine(db_url)
    test_session_local = sessionmaker(
        bind=test_engine, autocommit=False, autoflush=False, expire_on_commit=False
    )
    monkeypatch.setattr(database, "engine", test_engine)
    monkeypatch.setattr(database, "SessionLocal", test_session_local)

    port = _find_free_port()
    app = create_app()
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
        ws="websockets-sansio",
    )
    server = uvicorn.Server(config)
    server_task: asyncio.Task[None] | None = None

    try:
        server_task = asyncio.create_task(server.serve())
        async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}") as http_client:
            for _ in range(50):
                if server_task.done():
                    exc = server_task.exception()
                    raise RuntimeError("Uvicorn test server exited unexpectedly") from exc
                try:
                    resp = await http_client.get("/api/health")
                    if resp.status_code == 200:
                        break
                except httpx.HTTPError:
                    pass
                await asyncio.sleep(0.05)
            else:
                raise RuntimeError("Uvicorn test server failed to start in time")

        yield port
    finally:
        server.should_exit = True
        if server_task is not None:
            try:
                await asyncio.wait_for(server_task, timeout=5.0)
            except asyncio.TimeoutError:
                server_task.cancel()
                with suppress(asyncio.CancelledError):
                    await server_task
        test_engine.dispose()


@pytest.mark.anyio
async def test_ws_12_clients_disconnect_replay_and_auto_simulator(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Connect 12 clients, disconnect one, wait 3 auto balls, reconnect with since=<last_seq>."""
    async with _running_server(
        tmp_path,
        monkeypatch,
        simulator_enabled=True,
        simulator_interval=0.18,
    ) as port:
        ws_base = f"ws://127.0.0.1:{port}/ws?matchId=demo"
        client_count = 12
        received_seqs: list[list[int]] = [[] for _ in range(client_count)]
        stop_event = asyncio.Event()

        async def consume_client(idx: int, since: int, target_seq: int | None = None) -> None:
            async with websockets.connect(f"{ws_base}&since={since}") as ws:
                async for raw in ws:
                    msg = json.loads(raw)
                    if msg.get("type") == "ball":
                        seq = int(msg["seq"])
                        received_seqs[idx].append(seq)
                        assert "scoreboard" in msg
                        assert "overs" in msg["scoreboard"]
                        assert "run_rate" in msg["scoreboard"]
                        if target_seq and seq >= target_seq:
                            return
                    if stop_event.is_set():
                        return

        # Connect client 0 separately so we can disconnect it cleanly after >=2 balls
        client0_task = asyncio.create_task(consume_client(0, since=0, target_seq=2))
        other_tasks = [
            asyncio.create_task(consume_client(i, since=0)) for i in range(1, client_count)
        ]

        await asyncio.wait_for(client0_task, timeout=15.0)
        last_seq = received_seqs[0][-1]
        assert last_seq >= 2

        # Wait until remaining 11 clients observe at least 3 newer balls
        target_after_gap = last_seq + 3
        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            if all(
                received_seqs[i] and received_seqs[i][-1] >= target_after_gap
                for i in range(1, client_count)
            ):
                break
            await asyncio.sleep(0.05)
        else:
            pytest.fail("Auto-simulator did not produce 3 balls within timeout")

        # Reconnect client 0 with since=<last_seq> and collect through target_after_gap + 1
        final_target = target_after_gap + 1
        reconnect_task = asyncio.create_task(
            consume_client(0, since=last_seq, target_seq=final_target)
        )
        await asyncio.wait_for(reconnect_task, timeout=15.0)

        # Let peers catch up to final_target as well
        deadline = time.monotonic() + 10.0
        while time.monotonic() < deadline:
            if all(
                received_seqs[i] and received_seqs[i][-1] >= final_target
                for i in range(1, client_count)
            ):
                break
            await asyncio.sleep(0.05)

        stop_event.set()
        await asyncio.gather(*other_tasks, return_exceptions=True)

        # Assert zero missed and zero duplicate balls across all 12 clients
        for idx, seqs in enumerate(received_seqs):
            assert seqs, f"Client {idx} received no balls"
            assert len(seqs) == len(set(seqs)), f"Client {idx} received duplicate seqs: {seqs}"
            expected = list(range(seqs[0], seqs[-1] + 1))
            assert seqs == expected, f"Client {idx} missed/reordered balls: {seqs}"
            assert seqs[0] == 1 and seqs[-1] >= final_target


@pytest.mark.anyio
async def test_ws_55_clients_fanout_under_1s_and_leaderboard_broadcast(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify 55 concurrent WebSocket clients receive broadcasts < 1s + leaderboard on over end."""
    async with _running_server(
        tmp_path,
        monkeypatch,
        simulator_enabled=False,
    ) as port:
        base_url = f"http://127.0.0.1:{port}"
        ws_url = f"ws://127.0.0.1:{port}/ws?matchId=demo&since=0"
        num_clients = 55

        async with httpx.AsyncClient(base_url=base_url) as http_client:
            # Log in as admin and sign up a fan with a prediction on over 1
            admin_login = await http_client.post(
                "/api/auth/login",
                json={"email": "admin@krikbuzz.test", "password": "AdminSecret123!"},
            )
            assert admin_login.status_code == 200
            admin_headers = {"Authorization": f"Bearer {admin_login.json()['token']}"}

            fan_signup = await http_client.post(
                "/api/auth/signup",
                json={"email": "fan@krikbuzz.test", "password": "FanPass123", "name": "Fan"},
            )
            assert fan_signup.status_code == 201
            fan_headers = {"Authorization": f"Bearer {fan_signup.json()['token']}"}

            pred_resp = await http_client.post(
                "/api/matches/demo/predictions",
                headers=fan_headers,
                json={"innings": 1, "over": 1, "bucket": "6-10"},
            )
            assert pred_resp.status_code == 201

            connections = await asyncio.gather(
                *[websockets.connect(ws_url) for _ in range(num_clients)]
            )
            async def _recv_of_type(ws, target_type: str) -> dict:
                while True:
                    payload = json.loads(await ws.recv())
                    if payload.get("type") == target_type:
                        return payload

            try:
                # Bowl 6 legal balls totaling 8 runs -> '6-10' -> exact match (10 points)
                for ball_idx, run in enumerate([1, 2, 1, 0, 4, 0], start=1):
                    t0 = time.monotonic()
                    sim_resp = await http_client.post(
                        "/api/matches/demo/simulate",
                        headers=admin_headers,
                        json={
                            "runs_off_bat": run,
                            "extras": 0,
                            "is_legal": True,
                            "is_wicket": False,
                        },
                    )
                    assert sim_resp.status_code == 200

                    # Every one of the 55 clients must receive this ball in < 1.0s
                    ball_msgs = await asyncio.wait_for(
                        asyncio.gather(*[_recv_of_type(ws, "ball") for ws in connections]),
                        timeout=1.0,
                    )
                    elapsed = time.monotonic() - t0
                    assert elapsed < 1.0, f"Fan-out to {num_clients} clients took {elapsed:.3f}s"

                    for payload in ball_msgs:
                        assert payload["type"] == "ball"
                        assert payload["seq"] == ball_idx

                # After the 6th legal ball, all 55 clients must receive leaderboard update
                lb_msgs = await asyncio.wait_for(
                    asyncio.gather(*[_recv_of_type(ws, "leaderboard") for ws in connections]),
                    timeout=1.0,
                )
                for lb_payload in lb_msgs:
                    assert lb_payload["type"] == "leaderboard"
                    assert lb_payload["over"] == 1
                    assert lb_payload["leaderboard"][0]["name"] == "Fan"
                    assert lb_payload["leaderboard"][0]["total_points"] == 10
            finally:
                await asyncio.gather(*[ws.close() for ws in connections], return_exceptions=True)
