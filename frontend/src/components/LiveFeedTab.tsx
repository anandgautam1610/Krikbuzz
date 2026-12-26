"use client";

import { AlertCircle, RefreshCw, Sparkles } from "lucide-react";

import type { Ball } from "@/types/krikbuzz";

interface LiveFeedTabProps {
  balls: Ball[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

function getOutcomeBadge(ball: Ball): {
  label: string;
  sublabel: string;
  classes: string;
  cardAccent: string;
} {
  if (ball.is_wicket) {
    return {
      label: "W",
      sublabel: "WICKET",
      classes: "bg-[#DC2626] text-white",
      cardAccent: "border-l-[#DC2626]",
    };
  }
  if (!ball.is_legal) {
    return {
      label: `${ball.runs_off_bat + ball.extras}WD`,
      sublabel: "EXTRA",
      classes: "bg-[#D97706] text-white",
      cardAccent: "border-l-[#D97706]",
    };
  }
  if (ball.runs_off_bat === 6) {
    return {
      label: "6",
      sublabel: "SIX",
      classes: "bg-[#7C3AED] text-white",
      cardAccent: "border-l-[#7C3AED]",
    };
  }
  if (ball.runs_off_bat === 4) {
    return {
      label: "4",
      sublabel: "FOUR",
      classes: "bg-[#0284C7] text-white",
      cardAccent: "border-l-[#0284C7]",
    };
  }
  const total = ball.runs_off_bat + ball.extras;
  if (total === 0) {
    return {
      label: "0",
      sublabel: "DOT",
      classes: "bg-[#E5E7EB] text-[#1A1F24] dark:bg-[#263240] dark:text-[#F1F5F9]",
      cardAccent: "border-l-[#CBD5E1] dark:border-l-[#334155]",
    };
  }
  return {
    label: String(total),
    sublabel: total === 1 ? "RUN" : "RUNS",
    classes: "bg-[#E5E7EB] text-[#1A1F24] dark:bg-[#263240] dark:text-[#F1F5F9]",
    cardAccent: "border-l-[#009270]",
  };
}

export function LiveFeedTab({
  balls,
  isLoading,
  error,
  onRetry,
}: LiveFeedTabProps) {
  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading live ball feed">
        {[1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="h-24 animate-pulse rounded-xl border border-[#E2E5E9] bg-white p-4 shadow-xs dark:border-[#263240] dark:bg-[#131A22]"
          >
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-[#E5E7EB] dark:bg-[#263240]" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-1/3 rounded bg-[#E5E7EB] dark:bg-[#263240]" />
                <div className="h-3 w-4/5 rounded bg-[#E5E7EB] dark:bg-[#263240]" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-white p-6 text-center shadow-xs dark:border-red-500/40 dark:bg-[#131A22]"
      >
        <AlertCircle className="h-7 w-7 text-[#DC2626] dark:text-red-400" aria-hidden="true" />
        <p className="mt-2 text-sm font-semibold text-[#1A1F24] dark:text-[#F1F5F9]">
          {error}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#009270] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#007A5E]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center shadow-xs dark:border-[#263240] dark:bg-[#131A22]">
        <p className="text-sm font-semibold text-[#1A1F24] dark:text-[#F1F5F9]">
          Waiting for the first delivery...
        </p>
        <p className="mt-1 text-xs text-[#5F6B76] dark:text-[#94A3B8]">
          Balls appear here automatically in real time as soon as the bowler runs in.
        </p>
      </div>
    );
  }

  const latest = balls[0];

  return (
    <div className="space-y-2.5">
      {/* Screen-reader live announcement for newest delivery */}
      <div className="sr-only" aria-live="polite">
        {`Ball ${latest.over}.${latest.ball_in_over}, sequence ${latest.seq}: ${latest.commentary}`}
      </div>

      {balls.map((ball) => {
        const badge = getOutcomeBadge(ball);
        return (
          <article
            key={ball.seq}
            className={`rounded-xl border border-[#E2E5E9] border-l-4 ${badge.cardAccent} bg-white p-3.5 shadow-xs transition-colors hover:border-[#CBD5E1] sm:p-4 dark:border-[#263240] dark:bg-[#131A22] dark:hover:border-[#334155]`}
          >
            <div className="flex items-start gap-3">
              {/* Circular Ball Event Pill */}
              <div className="flex shrink-0 flex-col items-center gap-1">
                <span
                  className={`inline-flex h-10 min-w-10 items-center justify-center rounded-full px-2 font-mono text-sm font-extrabold shadow-2xs ${badge.classes}`}
                >
                  {badge.label}
                </span>
                <span className="text-[9px] font-bold tracking-wider text-[#5F6B76] dark:text-[#94A3B8]">
                  {badge.sublabel}
                </span>
              </div>

              {/* Delivery Details + AI Commentary */}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-[#E6F4F1] px-2 py-0.5 font-mono text-xs font-bold text-[#007A5E] tabular-nums dark:bg-[#009270]/20 dark:text-[#34D399]">
                      Ov {ball.over}.{ball.ball_in_over}
                    </span>
                    <span className="text-xs font-bold text-[#1A1F24] dark:text-[#F1F5F9]">
                      {ball.bowler}{" "}
                      <span className="font-normal text-[#5F6B76] dark:text-[#94A3B8]">
                        to
                      </span>{" "}
                      {ball.batsman}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-medium text-[#5F6B76] tabular-nums dark:text-[#94A3B8]">
                    Inn {ball.innings} • seq #{ball.seq}
                  </span>
                </div>

                <p className="mt-2 flex items-start gap-1.5 text-sm leading-relaxed text-[#1A1F24] dark:text-[#F1F5F9]">
                  <Sparkles
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#009270] dark:text-[#34D399]"
                    aria-hidden="true"
                  />
                  <span>{ball.commentary}</span>
                </p>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
