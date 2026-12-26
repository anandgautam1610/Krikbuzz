from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app import database
from app.main import create_app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """Provide a TestClient backed by an isolated SQLite database and seeded state."""
    db_path = tmp_path / "test_krikbuzz.db"
    db_url = f"sqlite:///{db_path.as_posix()}"

    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("JWT_SECRET", "test-jwt-secret-key-for-contract-tests-12345")
    monkeypatch.setenv("ADMIN_EMAIL", "admin@krikbuzz.test")
    monkeypatch.setenv("ADMIN_PASSWORD", "AdminSecret123!")
    monkeypatch.setenv("ADMIN_NAME", "Test Admin")
    monkeypatch.setenv("SIMULATOR_ENABLED", "false")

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


def _signup(client: TestClient, email: str, password: str, name: str) -> dict:
    resp = client.post(
        "/api/auth/signup",
        json={"email": email, "password": password, "name": name},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _login(client: TestClient, email: str, password: str) -> dict:
    resp = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_health_and_demo_match_seeded(client: TestClient) -> None:
    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    assert health_resp.json() == {"status": "ok"}

    matches_resp = client.get("/api/matches")
    assert matches_resp.status_code == 200
    matches = matches_resp.json()
    assert isinstance(matches, list)
    demo = next((m for m in matches if m["id"] == "demo"), None)
    assert demo is not None
    assert demo["current_innings"] == 1
    assert demo["current_over"] == 0
    assert demo["legal_balls"] == 0


def test_auth_signup_login_and_role_enforcement(client: TestClient) -> None:
    # Signup always assigns role='fan'
    fan_auth = _signup(client, "fan1@example.com", "FanPass123", "Fan One")
    assert fan_auth["user"]["role"] == "fan"
    assert fan_auth["user"]["email"] == "fan1@example.com"
    assert "password_hash" not in fan_auth["user"]
    assert fan_auth["token"]

    # Duplicate email signup rejected
    dup_resp = client.post(
        "/api/auth/signup",
        json={"email": "fan1@example.com", "password": "FanPass123", "name": "Fan Dup"},
    )
    assert dup_resp.status_code == 409

    # Invalid login rejected
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "fan1@example.com", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    # Seeded admin can log in and has role='admin'
    admin_auth = _login(client, "admin@krikbuzz.test", "AdminSecret123!")
    assert admin_auth["user"]["role"] == "admin"

    # Simulate requires auth and admin role
    no_auth_sim = client.post("/api/matches/demo/simulate")
    assert no_auth_sim.status_code == 401

    fan_sim = client.post(
        "/api/matches/demo/simulate",
        headers={"Authorization": f"Bearer {fan_auth['token']}"},
    )
    assert fan_sim.status_code == 403

    admin_sim = client.post(
        "/api/matches/demo/simulate",
        headers={"Authorization": f"Bearer {admin_auth['token']}"},
        json={"runs_off_bat": 4, "extras": 0, "is_legal": True, "is_wicket": False},
    )
    assert admin_sim.status_code == 200
    sim_data = admin_sim.json()
    assert sim_data["ball"]["seq"] == 1
    assert sim_data["ball"]["over"] == 1
    assert sim_data["ball"]["ball_in_over"] == 1
    assert sim_data["match"]["runs"] == 4
    assert sim_data["match"]["legal_balls"] == 1


def test_balls_incremental_polling_and_prediction_locking(client: TestClient) -> None:
    fan1 = _signup(client, "fan1@example.com", "FanPass123", "Alice")
    fan2 = _signup(client, "fan2@example.com", "FanPass123", "Bob")
    fan3 = _signup(client, "fan3@example.com", "FanPass123", "Carol")
    admin = _login(client, "admin@krikbuzz.test", "AdminSecret123!")

    fan1_headers = {"Authorization": f"Bearer {fan1['token']}"}
    fan2_headers = {"Authorization": f"Bearer {fan2['token']}"}
    fan3_headers = {"Authorization": f"Bearer {fan3['token']}"}
    admin_headers = {"Authorization": f"Bearer {admin['token']}"}

    # Auth required for predictions
    unauth_pred = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 2, "bucket": "6-10"},
    )
    assert unauth_pred.status_code == 401

    # Invalid bucket rejected
    invalid_bucket = client.post(
        "/api/matches/demo/predictions",
        headers=fan1_headers,
        json={"innings": 1, "over": 2, "bucket": "15+"},
    )
    assert invalid_bucket.status_code == 422

    # Simulate 1st ball of over 1 -> over 1 has now started
    sim1 = client.post(
        "/api/matches/demo/simulate",
        headers=admin_headers,
        json={"runs_off_bat": 1, "extras": 0, "is_legal": True, "is_wicket": False},
    )
    assert sim1.status_code == 200

    # Predicting over 1 must be rejected because over 1 has already started
    started_pred = client.post(
        "/api/matches/demo/predictions",
        headers=fan1_headers,
        json={"innings": 1, "over": 1, "bucket": "0-5"},
    )
    assert started_pred.status_code in (400, 409)

    # Predicting upcoming over 2 & over 3
    pred_fan1 = client.post(
        "/api/matches/demo/predictions",
        headers=fan1_headers,
        json={"innings": 1, "over": 2, "bucket": "6-10"},
    )
    assert pred_fan1.status_code == 201
    assert pred_fan1.json()["bucket"] == "6-10"

    # Duplicate prediction for the same over by the same user is rejected
    dup_pred = client.post(
        "/api/matches/demo/predictions",
        headers=fan1_headers,
        json={"innings": 1, "over": 2, "bucket": "0-5"},
    )
    assert dup_pred.status_code in (400, 409)

    # Over 2 actual will be 8 runs ('6-10'): Bob='11+' (adjacent -> 3 pts), Carol='0-5' (adjacent -> 3 pts)
    pred_fan2 = client.post(
        "/api/matches/demo/predictions",
        headers=fan2_headers,
        json={"innings": 1, "over": 2, "bucket": "11+"},
    )
    assert pred_fan2.status_code == 201

    # Over 3 actual will be 12 runs ('11+'): Alice='11+' (10 pts), Bob='6-10' (3 pts), Carol='0-5' (0 pts)
    assert client.post(
        "/api/matches/demo/predictions",
        headers=fan1_headers,
        json={"innings": 1, "over": 3, "bucket": "11+"},
    ).status_code == 201
    assert client.post(
        "/api/matches/demo/predictions",
        headers=fan2_headers,
        json={"innings": 1, "over": 3, "bucket": "6-10"},
    ).status_code == 201
    assert client.post(
        "/api/matches/demo/predictions",
        headers=fan3_headers,
        json={"innings": 1, "over": 3, "bucket": "0-5"},
    ).status_code == 201

    # Verify authenticated user's own predictions endpoint
    my_preds_resp = client.get("/api/matches/demo/predictions/me", headers=fan1_headers)
    assert my_preds_resp.status_code == 200
    assert [p["over"] for p in my_preds_resp.json()] == [2, 3]

    # Complete over 1 (5 remaining legal balls, total runs = 1)
    for _ in range(5):
        r = client.post(
            "/api/matches/demo/simulate",
            headers=admin_headers,
            json={"runs_off_bat": 0, "extras": 0, "is_legal": True, "is_wicket": False},
        )
        assert r.status_code == 200

    # Bowl 1 wide (illegal ball, 1 extra) + 1st legal ball of over 2 -> 7 legal balls = 1.1 overs
    wide_res = client.post(
        "/api/matches/demo/simulate",
        headers=admin_headers,
        json={"runs_off_bat": 0, "extras": 1, "is_legal": False, "is_wicket": False},
    )
    assert wide_res.status_code == 200
    assert wide_res.json()["match"]["overs"] == "1.0"
    assert wide_res.json()["match"]["legal_balls"] == 6

    over2_legal_runs = [1, 2, 1, 0, 3, 0]  # +1 wide = 8 total -> bucket '6-10'
    for idx, run in enumerate(over2_legal_runs):
        r = client.post(
            "/api/matches/demo/simulate",
            headers=admin_headers,
            json={"runs_off_bat": run, "extras": 0, "is_legal": True, "is_wicket": False},
        )
        assert r.status_code == 200
        if idx == 0:
            # 7 legal balls -> 1.1 overs, runs = 1 (over 1) + 1 (wide) + 1 = 3 -> run_rate = 3*6/7 = 2.57
            assert r.json()["match"]["legal_balls"] == 7
            assert r.json()["match"]["overs"] == "1.1"
            assert r.json()["match"]["run_rate"] == pytest.approx(2.57, abs=0.01)

    # Complete over 3 with 12 runs -> bucket '11+'
    for run in [4, 2, 0, 6, 0, 0]:
        r = client.post(
            "/api/matches/demo/simulate",
            headers=admin_headers,
            json={"runs_off_bat": run, "extras": 0, "is_legal": True, "is_wicket": False},
        )
        assert r.status_code == 200

    # Verify incremental balls endpoint (?since=seq) -> 6 + 1 wide + 6 + 6 = 19 balls
    all_balls_resp = client.get("/api/matches/demo/balls?since=0")
    assert all_balls_resp.status_code == 200
    all_balls = all_balls_resp.json()["balls"]
    assert len(all_balls) == 19
    assert [b["seq"] for b in all_balls] == list(range(1, 20))

    since_resp = client.get("/api/matches/demo/balls?since=16")
    assert since_resp.status_code == 200
    tail_balls = since_resp.json()["balls"]
    assert [b["seq"] for b in tail_balls] == [17, 18, 19]

    # Verify leaderboard sorted by total_points DESC:
    # Alice: 10 (over 2 exact) + 10 (over 3 exact) = 20
    # Bob:    3 (over 2 adj)   +  3 (over 3 adj)   = 6
    # Carol:  0 (no pred over 2) + 0 (over 3 non-adjacent '0-5' vs '11+') = 0
    lb_resp = client.get("/api/matches/demo/leaderboard")
    assert lb_resp.status_code == 200
    leaderboard = lb_resp.json()
    assert len(leaderboard) == 3
    assert leaderboard[0]["name"] == "Alice"
    assert leaderboard[0]["total_points"] == 20
    assert leaderboard[1]["name"] == "Bob"
    assert leaderboard[1]["total_points"] == 6
    assert leaderboard[2]["name"] == "Carol"
    assert leaderboard[2]["total_points"] == 0
