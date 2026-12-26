# Krikbuzz Live (Full-Stack Match Centre)

Real-time cricket match centre built with **FastAPI + SQLAlchemy + WebSockets + Gemini AI** (backend) and **Next.js App Router + Tailwind CSS** (frontend).

## Folder Structure

```text
KRICKBUZZ/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example
│   ├── pytest.ini
│   ├── requirements.txt
│   ├── scripts/
│   │   └── load_replay_test.py    # 10+ client disconnect/reconnect replay test
│   ├── app/
│   │   ├── main.py                # FastAPI app, lifespan, auto-simulator loop
│   │   ├── config.py              # Environment-backed settings
│   │   ├── database.py            # SQLAlchemy engine & session management
│   │   ├── models.py              # User, Match, Ball, Prediction, ChatMessage models
│   │   ├── schemas.py             # Pydantic contracts
│   │   ├── security.py            # bcrypt password hashing & JWT Bearer auth
│   │   ├── seed.py                # Startup seed for default admin & 'demo' match
│   │   ├── ws.py                  # Async MatchHub pub-sub for 50+ concurrent clients
│   │   ├── simulator.py           # Serialized ball simulator, scoring & async AI commentary
│   │   ├── rate_limit.py          # Sliding-window rate limiter (5 msgs / 10s per user)
│   │   ├── ai.py                  # Gemini API + fallback moderation, commentary & grounded Q&A
│   │   └── routers/
│   │       ├── health.py          # GET /api/health
│   │       ├── auth.py            # POST /api/auth/signup, POST /api/auth/login
│   │       ├── matches.py         # Matches, balls, predictions, leaderboard, simulate
│   │       ├── chat.py            # Fan chat (rate-limited + moderated) & Ask the Match
│   │       └── ws.py              # WebSocket /ws?matchId=<id>&since=<seq>
│   └── tests/
│       ├── test_contract.py       # API contract & prediction locking tests
│       ├── test_ws_replay.py      # Live WS replay & 55-client fan-out tests
│       └── test_phase3_ai_chat.py # Chat rate limit, AI moderation, commentary & Ask tests
└── frontend/
    ├── .env.example
    ├── package.json
    ├── next.config.ts
    ├── tsconfig.json
    ├── postcss.config.mjs
    ├── eslint.config.mjs
    └── src/
        ├── app/
        │   ├── globals.css
        │   ├── layout.tsx
        │   └── page.tsx               # Tabbed mobile-first Match Centre page
        ├── components/
        │   ├── ScoreboardHeader.tsx   # Sticky scoreboard, WS badge, Drop Net, Admin Simulate
        │   ├── AuthModal.tsx          # Sign Up / Log In modal with JWT persistence
        │   ├── LiveFeedTab.tsx        # Ball-by-ball feed with W/4/6 badges & AI commentary
        │   ├── PredictTab.tsx         # Over prediction buckets + live leaderboard
        │   ├── FanChatTab.tsx         # Moderated, rate-limited fan chat stream
        │   └── AskMatchTab.tsx        # Grounded Ask the Match Q&A with quick prompts
        ├── hooks/
        │   └── useMatchSocket.ts      # Exponential backoff WS hook with seq replay & dedup
        ├── lib/
        │   └── api.ts                 # Typed REST client
        └── types/
            └── krikbuzz.ts            # Shared TypeScript contracts
```

## Running Locally

### 1. Backend (Port 8000)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Port 3000)

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open `http://localhost:3000` in your browser.

## Verification

```powershell
# Backend contract, WebSocket replay, and AI/chat unit tests
cd backend
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe scripts\load_replay_test.py --clients 15

# Frontend typecheck, lint & production build
cd ..\frontend
npm run typecheck
npm run lint
npm run build
```
