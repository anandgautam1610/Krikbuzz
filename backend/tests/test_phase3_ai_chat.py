import asyncio
import json
import time
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
import websockets
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app import database, simulator as simulator_module
from app.main import create_app
from app.rate_limit import chat_rate_limiter
from tests.test_ws_replay import _running_server


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """Isolated TestClient with Gemini fallback mode (empty GEMINI_API_KEY)."""
    db_path = tmp_path / "phase3_test.db"
    db_url = f"sqlite:///{db_path.as_posix()}"

    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("JWT_SECRET", "phase3-test-jwt-secret-key-for-unit-tests-123")
    monkeypatch.setenv("ADMIN_EMAIL", "admin@krikbuzz.test")
    monkeypatch.setenv("ADMIN_PASSWORD", "AdminSecret123!")
    monkeypatch.setenv("SIMULATOR_ENABLED", "false")
    monkeypatch.setenv("GEMINI_API_KEY", "")

    chat_rate_limiter.reset()

    test_engine = database.create_db_engine(db_url)
    test_session_local = sessionmaker(
        bind=test_engine, autocommit=False, autoflush=False, expire_on_commit=False
    )
    monkeypatch.setattr(database, "engine", test_engine)
    monkeypatch.setattr(database, "SessionLocal", test_session_local)

    app = create_app()
    with TestClient(app) as test_client:
        yield test_client

    test_engine.dispose()


def _signup_fan(client: TestClient, email: str = "fan@example.com", name: str = "Fan") -> str:
    resp = client.post(
        "/api/auth/signup",
        json={"email": email, "password": "FanPass123", "name": name},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["token"]


def _login_admin(client: TestClient) -> str:
    resp = client.post(
        "/api/auth/login",
        json={"email": "admin@krikbuzz.test", "password": "AdminSecret123!"},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["token"]


def test_chat_moderation_blocks_abusive_message_with_422(client: TestClient) -> None:
    # Auth required
    unauth = client.post("/api/matches/demo/chat", json={"text": "Go India!"})
    assert unauth.status_code == 401

    token = _signup_fan(client, "modfan@example.com", "Mod Fan")
    headers = {"Authorization": f"Bearer {token}"}

    # Abusive message must be blocked with 422 and never persisted
    bad = client.post(
        "/api/matches/demo/chat",
        headers=headers,
        json={"text": "You are a total idiot and loser!"},
    )
    assert bad.status_code == 422
    assert "moderation" in bad.json()["detail"].lower()

    history = client.get("/api/matches/demo/chat")
    assert history.status_code == 200
    assert history.json() == []


def test_chat_rate_limit_5_per_10s_returns_429(client: TestClient) -> None:
    token = _signup_fan(client, "ratefan@example.com", "Rate Fan")
    headers = {"Authorization": f"Bearer {token}"}

    for idx in range(5):
        resp = client.post(
            "/api/matches/demo/chat",
            headers=headers,
            json={"text": f"What a shot #{idx + 1}!"},
        )
        assert resp.status_code == 201, resp.text

    sixth = client.post(
        "/api/matches/demo/chat",
        headers=headers,
        json={"text": "Sixth message in 10s!"},
    )
    assert sixth.status_code == 429
    assert "rate limit" in sixth.json()["detail"].lower()


def test_ask_the_match_grounded_and_refuses_unanswerable(client: TestClient) -> None:
    admin_token = _login_admin(client)
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # Before any balls, asking for top scorer cannot be answered from match data
    empty_ask = client.post(
        "/api/matches/demo/ask",
        json={"question": "Who is the top scorer right now?"},
    )
    assert empty_ask.status_code == 200
    assert "cannot answer" in empty_ask.json()["answer"].lower()

    # Bowl 3 deterministic balls:
    # 1) Kohli hits 6, 2) Sharma hits 1, 3) Sharma is out off Starc (Kohli remains on crease as not-out batter)
    r1 = client.post(
        "/api/matches/demo/simulate",
        headers=admin_headers,
        json={
            "runs_off_bat": 6,
            "extras": 0,
            "is_legal": True,
            "is_wicket": False,
            "batsman": "V. Kohli",
            "bowler": "M. Starc",
        },
    )
    assert r1.status_code == 200

    r2 = client.post(
        "/api/matches/demo/simulate",
        headers=admin_headers,
        json={
            "runs_off_bat": 1,
            "extras": 0,
            "is_legal": True,
            "is_wicket": False,
            "batsman": "S. Gill",
            "bowler": "M. Starc",
        },
    )
    assert r2.status_code == 200

    r3 = client.post(
        "/api/matches/demo/simulate",
        headers=admin_headers,
        json={
            "runs_off_bat": 0,
            "extras": 0,
            "is_legal": True,
            "is_wicket": True,
            "batsman": "R. Sharma",
            "bowler": "M. Starc",
        },
    )
    assert r3.status_code == 200

    # Current batters & bowler questions reflect exact DB crease/bowler facts
    batting_resp = client.post(
        "/api/matches/demo/ask",
        json={"question": "who is batting now ?"},
    )
    assert batting_resp.status_code == 200
    batting_ans = batting_resp.json()["answer"]
    assert "S. Gill" in batting_ans
    assert "V. Kohli" in batting_ans
    assert "R. Sharma" not in batting_ans

    bowling_resp = client.post(
        "/api/matches/demo/ask",
        json={"question": "Who is bowling now?"},
    )
    assert bowling_resp.status_code == 200
    assert "M. Starc" in bowling_resp.json()["answer"]

    # Answerable questions reflect exact DB facts
    scorer_resp = client.post(
        "/api/matches/demo/ask",
        json={"question": "Who is the top scorer?"},
    )
    assert scorer_resp.status_code == 200
    assert "V. Kohli" in scorer_resp.json()["answer"]
    assert "6 runs" in scorer_resp.json()["answer"]

    wicket_resp = client.post(
        "/api/matches/demo/ask",
        json={"question": "Who is the highest wicket-taker?"},
    )
    assert wicket_resp.status_code == 200
    assert "M. Starc" in wicket_resp.json()["answer"]
    assert "1 wickets" in wicket_resp.json()["answer"]

    # Unanswerable external/future questions must be politely refused
    for bad_question in (
        "What is the weather forecast at the stadium tomorrow?",
        "Who won Player of the Match?",
        "What is V. Kohli's career ODI batting average?",
    ):
        refusal_resp = client.post(
            "/api/matches/demo/ask",
            json={"question": bad_question},
        )
        assert refusal_resp.status_code == 200
        answer = refusal_resp.json()["answer"].lower()
        assert "cannot answer" in answer or "does not contain" in answer


@pytest.mark.anyio
async def test_chat_ws_broadcast_and_nonblocking_ai_commentary(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify chat WS broadcast and non-blocking async commentary_update event."""
    monkeypatch.setenv("GEMINI_API_KEY", "")
    chat_rate_limiter.reset()

    async def slow_commentary(ball_data: dict) -> str:
        await asyncio.sleep(0.25)
        return (
            f"{ball_data['over']}.{ball_data['ball_in_over']} AI: "
            f"{ball_data['batsman']} hits {ball_data['bowler']} for {ball_data['runs_off_bat']}!"
        )

    monkeypatch.setattr(simulator_module, "generate_ball_commentary", slow_commentary)

    async with _running_server(
        tmp_path,
        monkeypatch,
        simulator_enabled=False,
    ) as port:
        base_url = f"http://127.0.0.1:{port}"
        ws_url = f"ws://127.0.0.1:{port}/ws?matchId=demo&since=0"

        async with httpx.AsyncClient(base_url=base_url) as http_client:
            admin_login = await http_client.post(
                "/api/auth/login",
                json={"email": "admin@krikbuzz.test", "password": "AdminSecret123!"},
            )
            admin_headers = {"Authorization": f"Bearer {admin_login.json()['token']}"}

            fan_signup = await http_client.post(
                "/api/auth/signup",
                json={"email": "wsfan@krikbuzz.test", "password": "FanPass123", "name": "WS Fan"},
            )
            fan_headers = {"Authorization": f"Bearer {fan_signup.json()['token']}"}

            async with websockets.connect(ws_url) as ws:
                # 1. Chat message broadcasts over WS with type='chat'
                chat_resp = await http_client.post(
                    "/api/matches/demo/chat",
                    headers=fan_headers,
                    json={"text": "Let's go India!"},
                )
                assert chat_resp.status_code == 201
                chat_event = json.loads(await asyncio.wait_for(ws.recv(), timeout=1.0))
                assert chat_event["type"] == "chat"
                assert chat_event["message"]["text"] == "Let's go India!"
                assert chat_event["message"]["user_name"] == "WS Fan"

                # 2. Simulate ball must NOT block on slow_commentary (0.25s)
                t0 = time.monotonic()
                sim_resp = await http_client.post(
                    "/api/matches/demo/simulate",
                    headers=admin_headers,
                    json={
                        "runs_off_bat": 4,
                        "extras": 0,
                        "is_legal": True,
                        "is_wicket": False,
                        "batsman": "S. Gill",
                        "bowler": "P. Cummins",
                    },
                )
                assert sim_resp.status_code == 200
                sim_elapsed = time.monotonic() - t0
                assert sim_elapsed < 0.18, f"Simulate blocked on commentary ({sim_elapsed:.3f}s)"

                # Live ball event arrives immediately, followed asynchronously by commentary_update
                ball_event = json.loads(await asyncio.wait_for(ws.recv(), timeout=0.18))
                assert ball_event["type"] == "ball"
                assert ball_event["seq"] == 1

                comm_event = json.loads(await asyncio.wait_for(ws.recv(), timeout=1.5))
                assert comm_event["type"] == "commentary_update"
                assert comm_event["seq"] == 1
                assert "S. Gill" in comm_event["commentary"]
                assert "P. Cummins" in comm_event["commentary"]

                # DB ball record is updated with the generated commentary
                balls_resp = await http_client.get("/api/matches/demo/balls?since=0")
                assert balls_resp.status_code == 200
                assert balls_resp.json()["balls"][0]["commentary"] == comm_event["commentary"]
