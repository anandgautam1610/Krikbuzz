"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Lock, RefreshCw, Trophy } from "lucide-react";

import { ApiError, submitPrediction } from "@/lib/api";
import type {
  Ball,
  LeaderboardEntry,
  Match,
  Prediction,
  PredictionBucket,
  User,
} from "@/types/krikbuzz";

interface PredictTabProps {
  match: Match | null;
  balls: Ball[];
  user: User | null;
  token: string | null;
  myPredictions: Prediction[];
  onPredictionCreated: (prediction: Prediction) => void;
  onOpenAuth: () => void;
  leaderboard: LeaderboardEntry[];
  isLeaderboardLoading: boolean;
  leaderboardError: string | null;
  onRefreshLeaderboard: () => void;
}

const BUCKETS: { value: PredictionBucket; label: string; hint: string }[] = [
  { value: "0-5", label: "0–5 Runs", hint: "Tight / wicket over" },
  { value: "6-10", label: "6–10 Runs", hint: "Balanced scoring" },
  { value: "11+", label: "11+ Runs", hint: "Big boundary over" },
];

export function PredictTab({
  match,
  balls,
  user,
  token,
  myPredictions,
  onPredictionCreated,
  onOpenAuth,
  leaderboard,
  isLeaderboardLoading,
  leaderboardError,
  onRefreshLeaderboard,
}: PredictTabProps) {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>("6-10");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const currentInnings = match?.current_innings ?? 1;
  const completedOvers = match?.current_over ?? 0;
  const activeOverNumber = completedOvers + 1;
  const activeOverHasStarted = balls.some(
    (b) => b.innings === currentInnings && b.over === activeOverNumber
  );

  // Target the next unstarted over: if the active over already has a ball, lock it and target activeOverNumber + 1.
  const targetOver = activeOverHasStarted ? activeOverNumber + 1 : activeOverNumber;
  const isMatchCompleted = match?.status === "completed";

  const existingPrediction = myPredictions.find(
    (p) => p.innings === currentInnings && p.over === targetOver
  );
  const activeOverPrediction = myPredictions.find(
    (p) => p.innings === currentInnings && p.over === activeOverNumber
  );

  const handlePredict = async () => {
    if (!token || !match) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    setIsSubmitting(true);

    try {
      const created = await submitPrediction(
        match.id,
        { innings: currentInnings, over: targetOver, bucket: selectedBucket },
        token
      );
      onPredictionCreated(created);
      setSubmitSuccess(
        `Locked in "${created.bucket}" for Innings ${created.innings}, Over ${created.over}!`
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setSubmitError(err.detail);
      } else {
        setSubmitError("Could not submit prediction. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <section
        aria-labelledby="predict-heading"
        className="rounded-xl border border-[#E2E5E9] bg-white p-4 shadow-xs transition-colors sm:p-5 dark:border-[#263240] dark:bg-[#131A22]"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="predict-heading" className="text-base font-bold text-[#1A1F24] dark:text-[#F1F5F9]">
              Over Runs Predictor
            </h2>
            <p className="mt-0.5 text-xs text-[#5F6B76] dark:text-[#94A3B8]">
              10 pts exact bucket • 3 pts adjacent bucket • 0 pts otherwise
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4F1] px-2.5 py-1 font-mono text-xs font-bold text-[#007A5E] dark:bg-[#009270]/20 dark:text-[#34D399]">
            Inn {currentInnings} • Target Ov {targetOver}
          </span>
        </div>

        {/* Locked Indicator for In-Progress Over */}
        {activeOverHasStarted && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/40 dark:text-amber-200">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Lock className="h-3.5 w-3.5 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
              Over {activeOverNumber} is in progress (predictions locked).
            </span>
            {activeOverPrediction && (
              <span className="rounded bg-amber-200/70 px-2 py-0.5 font-mono font-bold text-amber-950 dark:bg-amber-500/25 dark:text-amber-100">
                Your pick: {activeOverPrediction.bucket}
              </span>
            )}
          </div>
        )}

        {isMatchCompleted ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#E2E5E9] bg-[#F3F4F6] p-3 text-xs font-medium text-[#5F6B76] dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#94A3B8]">
            <Lock className="h-4 w-4 text-[#5F6B76] dark:text-[#94A3B8]" aria-hidden="true" />
            Match completed — predictions are closed until the next innings loop begins.
          </div>
        ) : !user ? (
          <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-[#E2E5E9] bg-[#F8FAFC] p-4 sm:flex-row sm:items-center dark:border-[#263240] dark:bg-[#0F172A]">
            <p className="text-xs font-medium text-[#5F6B76] dark:text-[#94A3B8]">
              Sign in as a fan to lock in your prediction for Over {targetOver}.
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-[#009270] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#007A5E]"
            >
              Sign In to Predict
            </button>
          </div>
        ) : existingPrediction ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#009270]/30 bg-[#E6F4F1] p-3.5 dark:border-[#009270]/40 dark:bg-[#009270]/15">
            <div className="flex items-center gap-2 text-sm font-bold text-[#007A5E] dark:text-[#34D399]">
              <CheckCircle2 className="h-4 w-4 text-[#009270] dark:text-[#34D399]" aria-hidden="true" />
              <span>
                Locked for Over {existingPrediction.over}:{" "}
                <span className="font-mono text-[#1A1F24] dark:text-[#F1F5F9]">
                  {existingPrediction.bucket} runs
                </span>
              </span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#007A5E] ring-1 ring-[#009270]/25 dark:bg-[#0F172A] dark:text-[#34D399] dark:ring-[#009270]/40">
              <Lock className="h-3 w-3 text-[#009270] dark:text-[#34D399]" aria-hidden="true" />
              Submitted
            </span>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div
              role="radiogroup"
              aria-label={`Select run bucket for Innings ${currentInnings}, Over ${targetOver}`}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
            >
              {BUCKETS.map((b) => {
                const isSelected = selectedBucket === b.value;
                return (
                  <button
                    key={b.value}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setSelectedBucket(b.value)}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#009270] ${
                      isSelected
                        ? "border-[#009270] bg-[#E6F4F1] text-[#007A5E] ring-1 ring-[#009270] dark:bg-[#009270]/20 dark:text-[#34D399]"
                        : "border-[#E2E5E9] bg-[#F8FAFC] text-[#1A1F24] hover:border-[#CBD5E1] hover:bg-[#F3F4F6] dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:hover:border-[#334155] dark:hover:bg-[#1E293B]"
                    }`}
                  >
                    <span className="font-mono text-base font-extrabold">{b.label}</span>
                    <span className="mt-0.5 text-[11px] text-[#5F6B76] dark:text-[#94A3B8]">
                      {b.hint}
                    </span>
                  </button>
                );
              })}
            </div>

            {submitError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
              >
                {submitError}
              </div>
            )}

            {submitSuccess && (
              <div
                role="status"
                className="rounded-xl border border-[#009270]/30 bg-[#E6F4F1] px-3 py-2 text-xs font-semibold text-[#007A5E] dark:border-[#009270]/40 dark:bg-[#009270]/15 dark:text-[#34D399]"
              >
                {submitSuccess}
              </div>
            )}

            <button
              type="button"
              onClick={handlePredict}
              disabled={isSubmitting}
              className="w-full rounded-xl bg-[#009270] py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#007A5E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#009270] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? "Locking Prediction..."
                : `Lock "${selectedBucket}" for Over ${targetOver}`}
            </button>
          </div>
        )}
      </section>

      {/* Live Leaderboard Card */}
      <section
        aria-labelledby="leaderboard-heading"
        className="rounded-xl border border-[#E2E5E9] bg-white p-4 shadow-xs transition-colors sm:p-5 dark:border-[#263240] dark:bg-[#131A22]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
            <h2 id="leaderboard-heading" className="text-base font-bold text-[#1A1F24] dark:text-[#F1F5F9]">
              Live Match Leaderboard
            </h2>
          </div>
          <button
            type="button"
            onClick={onRefreshLeaderboard}
            aria-label="Refresh leaderboard"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E2E5E9] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#1A1F24] transition-colors hover:bg-[#ECEEF0] dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <RefreshCw className="h-3 w-3 text-[#5F6B76] dark:text-[#94A3B8]" aria-hidden="true" />
            Refresh
          </button>
        </div>

        {isLeaderboardLoading ? (
          <div className="mt-4 space-y-2" aria-busy="true">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-10 animate-pulse rounded-xl bg-[#F3F4F6] dark:bg-[#0F172A]"
              />
            ))}
          </div>
        ) : leaderboardError ? (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626] dark:text-red-400" aria-hidden="true" />
            <span>{leaderboardError}</span>
          </div>
        ) : leaderboard.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center dark:border-[#263240] dark:bg-[#0F172A]">
            <p className="text-xs font-semibold text-[#1A1F24] dark:text-[#F1F5F9]">
              No predictions recorded yet.
            </p>
            <p className="mt-1 text-[11px] text-[#5F6B76] dark:text-[#94A3B8]">
              Submit an over prediction above — scores update automatically when each over finishes.
            </p>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E5E9] text-[11px] font-bold uppercase tracking-wider text-[#5F6B76] dark:border-[#263240] dark:text-[#94A3B8]">
                  <th className="py-2 pr-2">Rank</th>
                  <th className="py-2 pr-2">Fan</th>
                  <th className="py-2 px-2 text-right">Picks</th>
                  <th className="py-2 px-2 text-right">Hits</th>
                  <th className="py-2 pl-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E9] dark:divide-[#263240]">
                {leaderboard.map((entry, idx) => {
                  const isMe = user?.id === entry.user_id;
                  return (
                    <tr
                      key={entry.user_id}
                      className={
                        isMe
                          ? "bg-[#E6F4F1] dark:bg-[#009270]/15"
                          : "hover:bg-[#F8FAFC] dark:hover:bg-[#0F172A]"
                      }
                    >
                      <td className="py-2.5 pr-2 font-mono text-xs font-bold text-[#5F6B76] tabular-nums dark:text-[#94A3B8]">
                        #{idx + 1}
                      </td>
                      <td className="py-2.5 pr-2 font-semibold text-[#1A1F24] dark:text-[#F1F5F9]">
                        {entry.name}
                        {isMe && (
                          <span className="ml-1.5 rounded bg-[#009270] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            You
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs text-[#5F6B76] tabular-nums dark:text-[#94A3B8]">
                        {entry.predictions_count}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs text-[#1A1F24] tabular-nums dark:text-[#F1F5F9]">
                        {entry.correct_predictions}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono text-sm font-extrabold text-[#007A5E] tabular-nums dark:text-[#34D399]">
                        {entry.total_points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
