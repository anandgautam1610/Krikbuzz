# Krikbuzz Live

A real-time, mobile-first cricket match centre featuring sequenced WebSocket ball streaming with reconnect replay, over-by-over predictions, moderated fan chat, and grounded Gemini AI commentary & Q&A.

[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-009270?style=for-the-badge&logo=vercel&logoColor=white)](https://krikbuzz-zeta-dun.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-App_Router-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![WebSockets](https://img.shields.io/badge/WebSockets-Replay_&_Fanout-1D4ED8?style=for-the-badge&logo=socketdotio&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API)
[![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-2.0-D71F00?style=for-the-badge&logo=sqlalchemy&logoColor=white)](https://www.sqlalchemy.org/)
[![Gemini AI](https://img.shields.io/badge/Gemini_AI-Grounded_Q&A-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)](https://ai.google.dev/)

---

## Live Demo

- **Live Frontend (Vercel):** [https://krikbuzz-zeta-dun.vercel.app](https://krikbuzz-zeta-dun.vercel.app)
- **Backend Health Check (Render):** [https://krikbuzz-backend-w86p.onrender.com/api/health](https://krikbuzz-backend-w86p.onrender.com/api/health)
- **GitHub Repository:** [https://github.com/anandgautam1610/Krikbuzz](https://github.com/anandgautam1610/Krikbuzz)
- **Architecture & Trade-Offs:** [ARCHITECTURE.md](./ARCHITECTURE.md)

> **Note:** The backend runs on Render's free tier and may take **~30–50 seconds** to wake up on the first request after inactivity. Once awake, the background simulator streams live deliveries automatically over WebSocket.

---

## Feature Status Checklist

- [x] **Live Scoreboard & Ball-by-Ball Feed:** Sticky Cricbuzz-inspired green/charcoal header (`runs/wickets`, legal-ball `overs`, `CRR`, `OV <N>` 6-slot tracker), Light/Dark mode toggle (`localStorage` persisted), and color-coded circular pills (`W`, `6`, `4`, `WD`/`NB`, dot/runs).
- [x] **Sequenced WebSocket Replay:** `/ws?matchId=<id>&since=<seq>` with monotonic `seq`, register-before-query replay, exponential-backoff reconnect, duplicate suppression, and a **Drop Net** button to test reconnect catch-up live.
- [x] **Over-by-Over Predictions & Leaderboard:** Authenticated `0-5` / `6-10` / `11+` over predictions locked once an over starts (`409` on late/duplicate picks), with automatic `10` / `3` / `0` scoring and real-time WebSocket leaderboard broadcasts.
- [x] **Rate-Limited & Moderated Fan Chat:** Live chat enforcing 5 messages per 10 seconds per user (`HTTP 429`) and pre-persistence AI moderation blocking abuse/harassment (`HTTP 422`).
- [x] **Non-Blocking AI Commentary:** Background `asyncio.Task` generates 1-line ball commentary from ball JSON and broadcasts `"type": "commentary_update"` without blocking live delivery feeds.
- [x] **Grounded "Ask the Match" Q&A:** Retrieves exact DB facts (scoreboard, current batters on crease, current bowler, top scorers, economy, recent balls) and answers solely from that JSON context, politely refusing unrecorded questions (e.g., weather forecast or Player of the Match).
- [x] **Automated Test & Load Verification:** Pytest contract tests, 12-client disconnect/replay & 55-client fan-out tests (`< 1s`), and AI chat/moderation unit tests.

---

## Demo Logins & Roles

- **Fan Account (Live Demo & Local):** Open **Sign In → Sign Up** in the UI (or call `POST /api/auth/signup`) to create a fan account immediately. All sign-ups receive the `fan` role for predictions and fan chat.
- **Admin Account (Local Development):** On startup, the backend seeds one `admin` user from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in [`backend/.env.example`](./backend/.env.example) (local placeholders: `admin@krikbuzz.local` / `admin1234`), which unlocks the **Simulate Next Ball** control in the header and `POST /api/matches/{id}/simulate`. *(Production admin credentials are set via Render environment variables and are never committed.)*

---

## Architecture & Folder Structure

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full system diagram, ER schema, API/WebSocket contract table, and engineering trade-offs.

```text
KRICKBUZZ/
├── .gitignore
├── ARCHITECTURE.md                # System diagrams, DB schema & engineering trade-offs
├── README.md
├── backend/
│   ├── .env.example               # Backend environment template (placeholders only)
│   ├── conftest.py                # Pytest anyio asyncio backend configuration
│   ├── pytest.ini
│   ├── requirements.txt
│   ├── scripts/
│   │   └── load_replay_test.py    # 10+ client disconnect/reconnect replay test
│   ├── app/
│   │   ├── main.py                # FastAPI app, CORS, lifespan & auto-simulator loop
│   │   ├── config.py              # Environment-backed settings
│   │   ├── database.py            # SQLAlchemy engine (SQLite/Postgres) & sessions
│   │   ├── models.py              # User, Match, Ball, Prediction, ChatMessage models
│   │   ├── schemas.py             # Pydantic request/response contracts
│   │   ├── security.py            # bcrypt password hashing & JWT Bearer auth
│   │   ├── seed.py                # Startup seed for admin user & 'demo' match
│   │   ├── ws.py                  # Async MatchHub pub-sub for 50+ concurrent clients
│   │   ├── simulator.py           # Serialized ball simulator, scoring & async AI commentary
│   │   ├── rate_limit.py          # Sliding-window rate limiter (5 msgs / 10s)
│   │   ├── ai.py                  # Gemini API + deterministic fallback moderation & Q&A
│   │   └── routers/
│   │       ├── health.py          # GET /api/health
│   │       ├── auth.py            # POST /api/auth/signup, POST /api/auth/login
│   │       ├── matches.py         # Matches, balls, predictions, leaderboard, simulate
│   │       ├── chat.py            # Fan chat & Ask the Match endpoints
│   │       └── ws.py              # WebSocket /ws?matchId=<id>&since=<seq>
│   └── tests/
│       ├── test_contract.py       # API contract, auth roles & prediction locking tests
│       ├── test_ws_replay.py      # Live WS replay & 55-client fan-out tests
│       └── test_phase3_ai_chat.py # Chat 429/422, async commentary & Ask tests
└── frontend/
    ├── .env.example               # Frontend NEXT_PUBLIC_* environment template
    ├── package.json
    ├── next.config.ts
    ├── tsconfig.json
    ├── postcss.config.mjs
    ├── eslint.config.mjs
    └── src/
        ├── app/
        │   ├── globals.css        # Tailwind v4 + class-based dark mode tokens
        │   ├── layout.tsx         # Root layout with no-flicker theme init
        │   └── page.tsx           # Tabbed mobile-first Match Centre page
        ├── components/
        │   ├── ScoreboardHeader.tsx # Sticky navbar, scoreboard, OV tracker, theme toggle
        │   ├── AuthModal.tsx      # Sign Up / Log In modal with JWT persistence
        │   ├── LiveFeedTab.tsx    # Ball-by-ball feed with event badges & AI commentary
        │   ├── PredictTab.tsx     # Over prediction buckets + live leaderboard
        │   ├── FanChatTab.tsx     # Moderated, rate-limited fan chat stream
        │   └── AskMatchTab.tsx    # Grounded Ask the Match Q&A with quick prompts
        ├── hooks/
        │   ├── useMatchSocket.ts  # Exponential-backoff WS hook with seq replay & dedup
        │   └── useTheme.ts        # Light/Dark mode persistence hook
        ├── lib/
        │   └── api.ts             # Typed REST client
        └── types/
            └── krikbuzz.ts        # Shared TypeScript contracts
```

---

## Local Setup

### 1. Backend (FastAPI — Port `8000`)

Copy [`backend/.env.example`](./backend/.env.example) to `backend/.env` (leave `GEMINI_API_KEY` empty to use the built-in local fallback mode):

```bash
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux:        source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Next.js — Port `3000`)

Copy [`frontend/.env.example`](./frontend/.env.example) to `frontend/.env.local` and ensure `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` point to your backend:

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Verification

```bash
# Backend contract, WebSocket replay, and AI/chat tests
cd backend
pytest -v
python scripts/load_replay_test.py --clients 15

# Frontend typecheck, lint, and production build
cd ../frontend
npm run typecheck
npm run lint
npm run build
```

---

## AI Usage Log

- **Google Antigravity IDE (Gemini):** Used iteratively across Phases 1–4 to scaffold the FastAPI + SQLAlchemy backend, design the sequenced WebSocket `MatchHub` and 55-client replay tests, build the mobile-first Next.js + Tailwind CSS UI (including the Cricbuzz-inspired theme, Light/Dark mode toggle, and `OV` tracker), diagnose React modal focus/pytest `anyio` issues, and draft `ARCHITECTURE.md` and `README.md`.
- **Gemini API (`gemini-2.5-flash`):** Integrated at runtime (with deterministic local fallbacks when `GEMINI_API_KEY` is unset) for fan chat moderation, non-blocking 1-line ball commentary, and grounded "Ask the Match" Q&A.
