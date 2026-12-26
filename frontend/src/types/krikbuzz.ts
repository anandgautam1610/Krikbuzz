export type UserRole = "fan" | "admin";

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  created_at: string;
}

export interface AuthSession {
  token: string;
  user: User;
}

export interface Match {
  id: string;
  team_a: string;
  team_b: string;
  status: string;
  current_innings: number;
  current_over: number;
  runs: number;
  wickets: number;
  legal_balls: number;
  overs: string;
  run_rate: number;
  created_at: string;
}

export interface ScoreboardSnapshot {
  matchId: string;
  status: string;
  team_a: string;
  team_b: string;
  current_innings: number;
  current_over: number;
  runs: number;
  wickets: number;
  legal_balls: number;
  overs: string;
  run_rate: number;
}

export interface Ball {
  id: string;
  match_id: string;
  seq: number;
  innings: number;
  over: number;
  ball_in_over: number;
  runs_off_bat: number;
  extras: number;
  is_legal: boolean;
  is_wicket: boolean;
  batsman: string;
  bowler: string;
  commentary: string;
  raw_event: Record<string, unknown> | null;
  created_at: string;
}

export type PredictionBucket = "0-5" | "6-10" | "11+";

export interface Prediction {
  id: string;
  match_id: string;
  user_id: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points_awarded: number | null;
  created_at: string;
}

export interface LeaderboardEntry {
  user_id: string;
  name: string;
  total_points: number;
  predictions_count: number;
  correct_predictions: number;
}

export interface ChatMessage {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: string;
}

export type ConnectionStatus = "connected" | "reconnecting" | "offline";

export type WsEvent =
  | {
      type: "ball";
      seq: number;
      matchId: string;
      ball: Ball;
      scoreboard: ScoreboardSnapshot;
    }
  | {
      type: "commentary_update";
      matchId: string;
      ballId: string;
      seq: number;
      commentary: string;
    }
  | {
      type: "leaderboard";
      matchId: string;
      innings: number;
      over: number;
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: "chat";
      matchId: string;
      message: ChatMessage;
    };
