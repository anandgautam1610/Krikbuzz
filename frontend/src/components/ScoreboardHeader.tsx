"use client";

import {
  LogIn,
  LogOut,
  Moon,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sun,
  User as UserIcon,
  Wifi,
  WifiOff,
} from "lucide-react";

import type { ThemeMode } from "@/hooks/useTheme";
import type { Ball, ConnectionStatus, Match, User } from "@/types/krikbuzz";

interface ScoreboardHeaderProps {
  match: Match | null;
  recentBalls: Ball[];
  connectionStatus: ConnectionStatus;
  lastSeq: number;
  reconnectAttempt: number;
  replayBanner: string | null;
  isDropSimulated: boolean;
  onSimulateDrop: () => void;
  user: User | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  onSimulateNextBall: () => void;
  isSimulatingBall: boolean;
  simulateError: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

function getBallChipLabel(ball: Ball): { label: string; className: string } {
  if (ball.is_wicket) {
    return {
      label: "W",
      className: "bg-[#DC2626] text-white border-[#DC2626]",
    };
  }
  if (!ball.is_legal) {
    const isNoBall =
      typeof ball.commentary === "string" &&
      /\bno[\s-]?ball\b/i.test(ball.commentary);
    const extraType = isNoBall ? "NB" : "WD";
    const total = ball.runs_off_bat + ball.extras;
    return {
      label: total > 0 ? `${total}${extraType}` : extraType,
      className: "bg-[#D97706] text-white border-[#D97706]",
    };
  }
  if (ball.runs_off_bat === 6) {
    return {
      label: "6",
      className: "bg-[#7C3AED] text-white border-[#7C3AED]",
    };
  }
  if (ball.runs_off_bat === 4) {
    return {
      label: "4",
      className: "bg-[#0284C7] text-white border-[#0284C7]",
    };
  }
  const total = ball.runs_off_bat + ball.extras;
  return {
    label: total === 0 ? "•" : String(total),
    className:
      "bg-[#E5E7EB] text-[#1A1F24] border-[#D1D5DB] dark:bg-[#263240] dark:text-[#F1F5F9] dark:border-[#334155]",
  };
}

export function ScoreboardHeader({
  match,
  recentBalls,
  connectionStatus,
  lastSeq,
  reconnectAttempt,
  replayBanner,
  isDropSimulated,
  onSimulateDrop,
  user,
  onOpenAuth,
  onLogout,
  onSimulateNextBall,
  isSimulatingBall,
  simulateError,
  theme,
  onToggleTheme,
}: ScoreboardHeaderProps) {
  const statusStyles: Record<
    ConnectionStatus,
    { label: string; pill: string; dot: string }
  > = {
    connected: {
      label: "Live",
      pill: "border-emerald-400/30 bg-emerald-500/15 text-emerald-300",
      dot: "bg-[#22C55E]",
    },
    reconnecting: {
      label:
        reconnectAttempt > 1
          ? `Reconnecting (#${reconnectAttempt})`
          : "Reconnecting",
      pill: "border-amber-400/35 bg-amber-500/15 text-amber-300",
      dot: "bg-[#F59E0B] animate-pulse",
    },
    offline: {
      label: "Offline",
      pill: "border-red-400/35 bg-red-500/15 text-red-300",
      dot: "bg-[#EF4444]",
    },
  };

  const conn = statusStyles[connectionStatus];
  const currentInnings = match?.current_innings ?? 1;
  const activeOver = (match?.current_over ?? 0) + 1;

  // recentBalls is ordered newest-first (seq DESC); take only the contiguous
  // head matching the active over so a previous match loop never leaks in.
  const currentOverDesc: Ball[] = [];
  for (const ball of recentBalls) {
    if (ball.innings === currentInnings && ball.over === activeOver) {
      currentOverDesc.push(ball);
    } else {
      break;
    }
  }
  const currentOverBalls = currentOverDesc.reverse();
  const displayedBalls = currentOverBalls.slice(-7);
  const remainingEmptySlots = Math.max(0, 6 - displayedBalls.length);

  return (
    <header className="sticky top-0 z-40 shadow-sm">
      {/* Top Navbar: Cricbuzz Green (Light) | Deep Forest/Slate with #009270 accent (Dark) */}
      <div className="bg-[#009270] text-white transition-colors duration-200 dark:border-b-2 dark:border-[#009270] dark:bg-[#0F172A]">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25 dark:bg-[#009270]/20 dark:ring-[#009270]/50">
              <Radio className="h-4 w-4 text-white dark:text-[#34D399]" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-extrabold tracking-tight text-white sm:text-base">
                  Krikbuzz Live
                </span>
                {match && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#007A5E] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white ring-1 ring-white/20 dark:bg-[#009270]/25 dark:text-[#34D399] dark:ring-[#009270]/50">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80] animate-pulse" />
                    {match.status}
                  </span>
                )}
              </div>
              <p className="text-[11px] font-medium text-emerald-50/90 dark:text-[#94A3B8]">
                Match Centre • seq #{lastSeq}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Simulate Network Drop Button */}
            <button
              type="button"
              onClick={onSimulateDrop}
              disabled={isDropSimulated}
              aria-label="Simulate temporary network drop to test reconnect replay"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-[#007A5E] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#00664E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#263240] dark:bg-[#131A22] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
            >
              <WifiOff className="h-3.5 w-3.5 text-amber-200 dark:text-amber-400" aria-hidden="true" />
              <span>{isDropSimulated ? "Dropping..." : "Drop Net"}</span>
            </button>

            {/* Light / Dark Mode Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle dark mode"
              aria-pressed={theme === "dark"}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/25 bg-[#007A5E] text-white transition-colors hover:bg-[#00664E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white dark:border-[#263240] dark:bg-[#131A22] dark:hover:bg-[#1E293B]"
            >
              <Moon className="h-4 w-4 dark:hidden" aria-hidden="true" />
              <Sun className="hidden h-4 w-4 text-amber-300 dark:block" aria-hidden="true" />
            </button>

            {/* Auth Status / Modal Trigger */}
            {user ? (
              <div className="flex items-center gap-1.5 rounded-lg bg-[#007A5E] px-2.5 py-1 ring-1 ring-white/20 dark:bg-[#131A22] dark:ring-[#263240]">
                {user.role === "admin" ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-200 dark:text-amber-400" aria-hidden="true" />
                ) : (
                  <UserIcon className="h-3.5 w-3.5 text-emerald-100 dark:text-[#34D399]" aria-hidden="true" />
                )}
                <span className="max-w-[90px] truncate text-xs font-semibold text-white">
                  {user.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    user.role === "admin"
                      ? "bg-amber-400 text-[#1A1F24]"
                      : "bg-white/20 text-white dark:bg-[#009270]/30 dark:text-[#34D399]"
                  }`}
                >
                  {user.role}
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  aria-label="Sign out"
                  title="Sign out"
                  className="ml-0.5 rounded p-1 text-emerald-100 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-[#007A5E] shadow-xs transition-colors hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white dark:bg-[#009270] dark:text-white dark:hover:bg-[#007A5E]"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Sub-header Scoreboard Strip */}
      <div className="border-b border-slate-800 bg-[#1C242B] text-white transition-colors duration-200 dark:border-[#263240] dark:bg-[#131A22]">
        <div className="mx-auto max-w-4xl px-3 py-2.5 sm:px-5">
          {match ? (
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-start">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300 dark:text-[#94A3B8]">
                    <span className="text-white dark:text-[#F1F5F9]">{match.team_a}</span>
                    <span className="text-slate-400">vs</span>
                    <span>{match.team_b}</span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">
                      Inn {match.current_innings}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
                    <span
                      className="font-mono text-2xl font-extrabold tracking-tight text-white tabular-nums sm:text-3xl"
                      aria-label={`Score ${match.runs} for ${match.wickets}`}
                    >
                      {match.runs}/{match.wickets}
                    </span>
                    <span className="font-mono text-sm font-semibold text-[#34D399] tabular-nums">
                      ({match.overs} ov)
                    </span>
                    <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs font-medium text-slate-200 tabular-nums">
                      CRR {match.run_rate.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Live Connection Status Dot & Pill */}
                <div
                  role="status"
                  aria-live="polite"
                  aria-label={`WebSocket connection status: ${conn.label}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${conn.pill}`}
                >
                  <span className={`h-2 w-2 rounded-full ${conn.dot}`} />
                  {connectionStatus === "offline" ? (
                    <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : connectionStatus === "reconnecting" ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{conn.label}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                {/* Current Over Balls Strip (Fixed 6 Legal Slots + Extras) */}
                <div
                  className="flex flex-wrap items-center gap-1"
                  aria-label={`Over ${activeOver} deliveries`}
                >
                  <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-300 dark:text-[#94A3B8]">
                    OV {activeOver}
                  </span>
                  {displayedBalls.map((ball) => {
                    const chip = getBallChipLabel(ball);
                    return (
                      <span
                        key={ball.seq}
                        title={`Ov ${ball.over}.${ball.ball_in_over}: ${ball.batsman}`}
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full border px-1.5 font-mono text-[11px] font-bold ${chip.className}`}
                      >
                        {chip.label}
                      </span>
                    );
                  })}
                  {Array.from({ length: remainingEmptySlots }).map((_, slotIdx) => (
                    <span
                      key={`empty-slot-${slotIdx}`}
                      aria-hidden="true"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-slate-500/70 bg-white/5 dark:border-slate-600 dark:bg-white/[0.03]"
                    />
                  ))}
                </div>

                {/* Admin-only Manual Simulate Button */}
                {user?.role === "admin" && (
                  <button
                    type="button"
                    onClick={onSimulateNextBall}
                    disabled={isSimulatingBall}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#009270] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#007A5E] focus-visible:outline-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>{isSimulatingBall ? "Bowling..." : "Simulate Next Ball"}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-12 w-full animate-pulse items-center justify-between">
              <div className="h-5 w-44 rounded bg-slate-700" />
              <div className="h-5 w-28 rounded bg-slate-700" />
            </div>
          )}

          {/* Replay / Simulate Feedback Banners */}
          {replayBanner && (
            <div
              role="status"
              aria-live="polite"
              className="mt-2 rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200"
            >
              {replayBanner}
            </div>
          )}
          {simulateError && (
            <div
              role="alert"
              className="mt-2 rounded-lg border border-red-400/40 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-200"
            >
              {simulateError}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
