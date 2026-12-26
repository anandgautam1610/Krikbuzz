import type {
  AuthSession,
  Ball,
  ChatMessage,
  LeaderboardEntry,
  Match,
  Prediction,
  PredictionBucket,
} from "@/types/krikbuzz";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL?.replace(/\/$/, "") ||
  API_BASE_URL.replace(/^http/, "ws");

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "Unable to reach Krikbuzz backend. Check that FastAPI is running.");
  }

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const payload = (await response.json()) as { detail?: unknown };
      if (typeof payload.detail === "string") {
        detail = payload.detail;
      } else if (Array.isArray(payload.detail) && payload.detail.length > 0) {
        const first = payload.detail[0] as { msg?: string };
        if (first?.msg) {
          detail = first.msg;
        }
      }
    } catch {
      // Keep fallback status message
    }
    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export async function signup(
  email: string,
  password: string,
  name: string
): Promise<AuthSession> {
  return request<AuthSession>("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({ email, password, name }),
  });
}

export async function login(email: string, password: string): Promise<AuthSession> {
  return request<AuthSession>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function fetchMatches(): Promise<Match[]> {
  return request<Match[]>("/api/matches");
}

export async function fetchBalls(matchId: string, since = 0): Promise<Ball[]> {
  const data = await request<{ balls: Ball[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
  );
  return data.balls;
}

export async function fetchLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  return request<LeaderboardEntry[]>(
    `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
  );
}

export async function fetchMyPredictions(
  matchId: string,
  token: string
): Promise<Prediction[]> {
  return request<Prediction[]>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export async function submitPrediction(
  matchId: string,
  payload: { innings: number; over: number; bucket: PredictionBucket },
  token: string
): Promise<Prediction> {
  return request<Prediction>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

export async function fetchChatMessages(matchId: string): Promise<ChatMessage[]> {
  return request<ChatMessage[]>(
    `/api/matches/${encodeURIComponent(matchId)}/chat`
  );
}

export async function sendChatMessage(
  matchId: string,
  text: string,
  token: string
): Promise<ChatMessage> {
  return request<ChatMessage>(
    `/api/matches/${encodeURIComponent(matchId)}/chat`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text }),
    }
  );
}

export async function askMatch(matchId: string, question: string): Promise<string> {
  const res = await request<{ answer: string }>(
    `/api/matches/${encodeURIComponent(matchId)}/ask`,
    {
      method: "POST",
      body: JSON.stringify({ question }),
    }
  );
  return res.answer;
}

export async function simulateNextBall(
  matchId: string,
  token: string
): Promise<{ match: Match; ball: Ball }> {
  return request<{ match: Match; ball: Ball }>(
    `/api/matches/${encodeURIComponent(matchId)}/simulate`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}
