# Krikbuzz Live — Architecture & Engineering Design

## 1. System Overview

**Krikbuzz Live** is a full-stack, real-time cricket match centre split into a Next.js (App Router) frontend deployed on **Vercel** and a FastAPI + WebSocket + SQLAlchemy backend deployed on **Render**, backed by SQLite (locally / demo) or PostgreSQL (via `DATABASE_URL`) and **Gemini AI** for moderation, async commentary, and grounded Q&A.

### System Architecture Diagram

```mermaid
flowchart LR
    User["User Browser / Mobile\n(Next.js App Router on Vercel)"]
    REST["FastAPI REST API\nAuth, Matches, Predictions,\nChat, Ask, Simulate"]
    WS["WebSocket Hub (/ws)\nMatchHub + per-client Queue"]
    Sim["Background Ball Simulator\n(Async Loop + Match Lock)"]
    DB[("SQLite / PostgreSQL\nvia SQLAlchemy 2.0")]
    AI["Gemini AI API\n(gemini-2.5-flash)\n+ Deterministic Fallback"]

    User -- "HTTPS REST (JWT Bearer)" --> REST
    User <-- "WSS /ws?matchId=demo&since=seq" --> WS
    REST --> DB
    REST -- "Moderation / Ask JSON Facts" --> AI
    REST -- "Persist & Broadcast" --> WS
    Sim -- "Every ~2.5s (Serialized)" --> DB
    Sim -- "Immediate 'ball' + 'leaderboard'" --> WS
    Sim -. "Non-blocking Background Task\n'commentary_update'" .-> AI
    AI -. "Update Ball & Broadcast" .-> WS
```

```text
+----------------------------------+          HTTPS REST (JWT)          +----------------------------------------+
|  Next.js App Router (Vercel)     | -----------------------------------> |  FastAPI Backend (Render)              |
|  - ScoreboardHeader (OV tracker) |                                      |  - Auth (bcrypt + PyJWT)               |
|  - LiveFeedTab / PredictTab      | <====== WSS /ws?matchId&since =====> |  - MatchHub (asyncio.Queue fan-out)    |
|  - FanChatTab / AskMatchTab      |                                      |  - MatchSimulator (per-match lock)     |
+----------------------------------+                                      +-----------+----------------+-----------+
                                                                                      |                |
                                                                           SQLAlchemy |                | Async HTTP
                                                                                      v                v
                                                                          +----------------+    +----------------+
                                                                          | SQLite /       |    | Gemini AI API  |
                                                                          | PostgreSQL     |    | (+ Local Mock) |
                                                                          +----------------+    +----------------+
```

---

## 2. WebSocket Replay & Non-Blocking Commentary Flow

```mermaid
sequenceDiagram
    participant C as Client (useMatchSocket)
    participant H as MatchHub (/ws)
    participant DB as Database (Ball/Match)
    participant S as MatchSimulator
    participant AI as Gemini AI (Background)

    C->>H: Connect /ws?matchId=demo&since=42
    H->>H: Register ClientSubscription queue BEFORE DB query
    H->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 42 ORDER BY seq ASC
    DB-->>H: Missed balls (e.g., seq 43, 44)
    H-->>C: Replay seq 43, 44 (updates last_sent_seq = 44)

    Note over S,AI: Meanwhile a new ball (seq 45) is bowled
    S->>DB: Commit Ball(seq=45) + update Match
    S->>H: Broadcast {"type": "ball", "seq": 45, ...}
    S--)AI: Spawn background task (non-blocking)
    H-->>C: Drain queue, dedup (skip seq <= 44), emit seq 45
    AI-->>S: 1-line commentary from ball JSON
    S->>DB: UPDATE balls SET commentary=... WHERE id=...
    S->>H: Broadcast {"type": "commentary_update", "seq": 45, ...}
    H-->>C: Patch ball #45 commentary in-place
```

---

## 3. Data Model & Database Schema

All tables are defined in `backend/app/models.py` using SQLAlchemy 2.0 declarative models and work seamlessly across SQLite and PostgreSQL.

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : submits
    USERS ||--o{ CHAT_MESSAGES : sends
    MATCHES ||--o{ BALLS : records
    MATCHES ||--o{ PREDICTIONS : receives
    MATCHES ||--o{ CHAT_MESSAGES : hosts

    USERS {
        string id PK "UUID"
        string email UK "Unique, indexed"
        string password_hash "bcrypt hash"
        string name
        string role "'fan' | 'admin'"
        datetime created_at
    }

    MATCHES {
        string id PK "e.g. 'demo'"
        string team_a
        string team_b
        string status "'live' | 'completed'"
        int current_innings
        int current_over "Completed legal overs"
        int runs
        int wickets
        int legal_balls
        datetime created_at
    }

    BALLS {
        string id PK "UUID"
        string match_id FK
        int seq "Unique per match, strictly increasing"
        int innings
        int over
        int ball_in_over
        int runs_off_bat
        int extras
        bool is_legal
        bool is_wicket
        string batsman
        string bowler
        text commentary
        json raw_event "Snapshot incl. scoreboard"
        datetime created_at
    }

    PREDICTIONS {
        string id PK "UUID"
        string match_id FK
        string user_id FK
        int innings
        int over
        string bucket "'0-5' | '6-10' | '11+'"
        int points_awarded "NULL until over ends; 10/3/0"
        datetime created_at
    }

    CHAT_MESSAGES {
        string id PK "UUID"
        string match_id FK
        string user_id FK
        string user_name
        text text
        datetime created_at
    }
```

### Leaderboard & Scoring Model
- **No separate leaderboard table:** Leaderboards are computed dynamically via SQL aggregation over `predictions` joined with `users` (`SUM(COALESCE(points_awarded, 0))`, total picks, and hits, ordered descending by `total_points`). This eliminates stale cache drift when overs complete.
- **Scoring Rules:** When the 6th legal ball of an over completes, all predictions for `(match_id, innings, over)` are scored atomically: `10` points for an exact bucket match, `3` points for an adjacent bucket (`0-5` ↔ `6-10` ↔ `11+`), and `0` otherwise.

---

## 4. API & WebSocket Surface

| Surface | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| Health | `GET /api/health` | Public | Service liveness (`{"status": "ok"}`) |
| Auth | `POST /api/auth/signup` | Public | Register user (`role="fan"`), return JWT + user |
| Auth | `POST /api/auth/login` | Public | Authenticate user, return JWT + user |
| Matches | `GET /api/matches` | Public | List seeded/active matches (`id="demo"`) |
| Balls | `GET /api/matches/{id}/balls?since=<seq>` | Public | Incremental catch-up (`seq > since`, ascending) |
| Predictions | `POST /api/matches/{id}/predictions` | Bearer Auth | Lock over prediction (`409` if started/duplicate) |
| My Picks | `GET /api/matches/{id}/predictions/me` | Bearer Auth | Fetch current user's submitted predictions |
| Leaderboard | `GET /api/matches/{id}/leaderboard` | Public | Sorted match leaderboard by points |
| Simulator | `POST /api/matches/{id}/simulate` | `admin` only | Trigger next ball immediately (`403` for `fan`) |
| Fan Chat | `GET /api/matches/{id}/chat` | Public | Recent chat history |
| Fan Chat | `POST /api/matches/{id}/chat` | Bearer Auth | Rate-limited (`429`) & AI-moderated (`422`) chat |
| Ask Match | `POST /api/matches/{id}/ask` | Public | Grounded Q&A strictly from DB match facts |
| Realtime | `WS /ws?matchId={id}&since={seq}` | Public | Replay missed balls + live `ball`, `commentary_update`, `leaderboard`, `chat` |

---

## 5. Key Engineering Trade-Offs

1. **Sequenced WebSocket Reconnect Replay vs. HTTP Polling**
   - *Choice:* Every ball receives a strictly increasing integer `seq` per match. On WebSocket connection with `since=<lastSeq>`, the server registers the client's `asyncio.Queue` **before** querying `Ball.seq > since` from the database, replays missed balls first, and then drains live queued events while skipping any `seq <= last_sent_seq`.
   - *Why:* Eliminates the race condition between DB replay and live broadcasts (zero missed or duplicated balls) while achieving sub-second fan-out to 50+ concurrent clients via non-blocking `put_nowait` queues.

2. **Non-Blocking Background AI Commentary vs. Inline Generation**
   - *Choice:* `MatchSimulator` broadcasts `"type": "ball"` immediately after committing the delivery, then dispatches Gemini commentary generation into a tracked background `asyncio.Task` that updates `Ball.commentary` and emits `"type": "commentary_update"`.
   - *Why:* External LLM latency (300–1500ms) never delays the live scoreboard or ball-by-ball feed.

3. **Strict Grounded Context for "Ask the Match" vs. Open-Ended LLM Chat**
   - *Choice:* `_build_match_facts` aggregates exact DB state (`match` scoreboard, `current_batting` striker/non-striker with runs/balls, `current_bowler`, `top_batsmen`, `bowlers`, and `recent_balls`) and passes only that JSON snapshot to Gemini (or a deterministic fallback matcher when `GEMINI_API_KEY` is unset) with an explicit refusal instruction.
   - *Why:* Prevents hallucinated player statistics, weather forecasts, or unrecorded awards (e.g., "Player of the Match") while keeping local/CI tests runnable without paid API keys.

4. **SQLite Default + `DATABASE_URL` Swap vs. Managed-Only Database**
   - *Choice:* SQLAlchemy 2.0 is configured to run on SQLite locally (`PRAGMA foreign_keys=ON`) and swap to PostgreSQL via `DATABASE_URL`. Per-match `asyncio.Lock` serializes ball writes and `seq` allocation.
   - *Why:* Zero-friction local setup and instant startup on Render, with a clean upgrade path to managed Postgres when scaling horizontally beyond a single worker process.

5. **Free-Tier Hosting & Continuous Demo Loop**
   - *Trade-off:* Render's free tier spins down after inactivity (~30–50s cold start on the first request). The frontend handles this via explicit connection badges (`Live` / `Reconnecting` / `Offline`), exponential-backoff WebSocket retries, and monotonically increasing `seq` across `demo` match resets so reconnecting clients stay synchronized.
