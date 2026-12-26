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

> **Note:** The backend runs on Render's free tier and may take **~30–50 seconds** to cold-start on the first request after a period of inactivity. Once awake, the always-live simulator streams deliveries automatically over WebSocket.

---

## Key Features

- **Mobile-First Live Scoreboard & Ball-by-Ball Feed:** Sticky broadcast header with live score, legal-ball overs (`OV <N>` tracker), current run rate, color-coded delivery badges (`W`, `6`, `4`, `WD`/`NB`, dot/runs), Light/Dark mode toggle, and non-blocking 1-line AI ball commentary.
- **Sequenced WebSocket Streaming & Reconnect Replay:** Streams events over `/ws?matchId=<id>&since=<seq>` with monotonic `seq` numbers, exponential-backoff auto-reconnect, duplicate suppression, and a **Drop Net** button to demonstrate catching up missed deliveries seamlessly.
- **Over-by-Over Predictions & Live Leaderboard:** Authenticated fans predict upcoming over run buckets (`0-5`, `6-10`, `11+`) before the over begins (locked once started), earning `10` pts for exact matches and `3` pts for adjacent buckets, with real-time leaderboard updates after every over.
- **Rate-Limited, Moderated Fan Chat:** Real-time match chat enforcing a sliding-window limit of 5 messages per 10 seconds per user (`HTTP 429`) and pre-persistence AI moderation blocking abuse/harassment (`HTTP 422`).
- **Grounded "Ask the Match" Q&A (Gemini AI):** Queries live database facts first (scoreboard, current striker/non-striker and bowler, top scorers, bowling economy, recent balls) and strictly answers only from that retrieved JSON context—politely refusing unrecorded or out-of-scope questions like weather forecasts or Player of the Match.

---

## Architecture & Folder Structure

```text
KRICKBUZZ/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example               # Backend environment template (no secrets)
│   ├── conftest.py                # Pytest anyio asyncio backend configuration
│   ├── pytest.ini                 # Pytest discovery & pythonpath config
│   ├── requirements.txt           # Python dependencies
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

```bash
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux:        source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Review `backend/.env` and customize values as needed (leave `GEMINI_API_KEY` blank to run with the built-in local fallback mode):

```env
DATABASE_URL=sqlite:///./krikbuzz.db
JWT_SECRET=change-me-to-a-long-random-secret
ADMIN_EMAIL=admin@krikbuzz.local
ADMIN_PASSWORD=your-admin-password
GEMINI_API_KEY=
```

Start the API server:

```bash
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Next.js — Port `3000`)

```bash
cd frontend
npm install
cp .env.example .env.local
```

Ensure `frontend/.env.local` points to your local backend:

```env
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
NEXT_PUBLIC_WS_URL=ws://127.0.0.1:8000
```

Start the Next.js dev server:

```bash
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
