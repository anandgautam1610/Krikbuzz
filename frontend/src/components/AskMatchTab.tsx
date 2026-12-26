"use client";

import { useState } from "react";
import { AlertCircle, Bot, Send, Sparkles } from "lucide-react";

import { ApiError, askMatch } from "@/lib/api";

interface AskMatchTabProps {
  matchId: string;
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
}

const QUICK_PROMPTS = [
  "Who is the top scorer?",
  "Current run rate?",
  "Who is the highest wicket-taker?",
  "What happened on the last ball?",
  "What is the weather forecast?",
];

export function AskMatchTab({ matchId }: AskMatchTabProps) {
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<QaItem[]>([]);
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || isAsking) return;

    setError(null);
    setIsAsking(true);
    try {
      const answer = await askMatch(matchId, trimmed);
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          question: trimmed,
          answer,
        },
        ...prev,
      ]);
      setQuestion("");
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail);
      } else {
        setError("Failed to query match assistant.");
      }
    } finally {
      setIsAsking(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    await submitQuestion(question);
  };

  return (
    <section
      aria-labelledby="ask-heading"
      className="rounded-xl border border-[#E2E5E9] bg-white p-4 shadow-xs transition-colors sm:p-5 dark:border-[#263240] dark:bg-[#131A22]"
    >
      <div className="flex items-start gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6F4F1] text-[#009270] dark:bg-[#009270]/20 dark:text-[#34D399]">
          <Bot className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h2 id="ask-heading" className="text-base font-bold text-[#1A1F24] dark:text-[#F1F5F9]">
            Ask the Match
          </h2>
          <p className="text-xs text-[#5F6B76] dark:text-[#94A3B8]">
            Grounded Q&amp;A strictly from live match database facts — never hallucinates unrecorded stats.
          </p>
        </div>
      </div>

      {/* Quick Prompt Chips */}
      <div className="mt-3.5 flex flex-wrap gap-1.5" aria-label="Suggested quick prompts">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={isAsking}
            onClick={() => submitQuestion(prompt)}
            className="rounded-full border border-[#E2E5E9] bg-[#F8FAFC] px-3 py-1 text-xs font-semibold text-[#1A1F24] transition-colors hover:border-[#009270] hover:bg-[#E6F4F1] hover:text-[#007A5E] focus-visible:outline-2 focus-visible:outline-[#009270] disabled:opacity-50 dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:hover:border-[#009270] dark:hover:bg-[#009270]/20 dark:hover:text-[#34D399]"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Input Form */}
      <form onSubmit={handleSubmit} className="mt-3.5 flex gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the live match
        </label>
        <input
          id="ask-input"
          type="text"
          maxLength={500}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, top scorer, economy, or recent balls..."
          className="min-w-0 flex-1 rounded-xl border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#1A1F24] placeholder:text-[#5F6B76]/70 focus:border-[#009270] focus:ring-2 focus:ring-[#009270]/25 focus:outline-none dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60"
        />
        <button
          type="submit"
          disabled={isAsking || !question.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#009270] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#007A5E] focus-visible:outline-2 focus-visible:outline-[#009270] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isAsking ? "Asking..." : "Ask"}</span>
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626] dark:text-red-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Answers List */}
      <div className="mt-4 space-y-3" aria-live="polite">
        {isAsking && (
          <div className="animate-pulse rounded-xl border border-[#E2E5E9] bg-[#F8FAFC] p-3.5 dark:border-[#263240] dark:bg-[#0F172A]">
            <div className="h-3 w-1/3 rounded bg-[#E5E7EB] dark:bg-[#263240]" />
            <div className="mt-2 h-3.5 w-4/5 rounded bg-[#E5E7EB] dark:bg-[#263240]" />
          </div>
        )}

        {history.length === 0 && !isAsking ? (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center dark:border-[#263240] dark:bg-[#0F172A]">
            <p className="text-xs font-medium text-[#5F6B76] dark:text-[#94A3B8]">
              Tap a suggested prompt above or ask your own question.
            </p>
          </div>
        ) : (
          history.map((item) => (
            <article
              key={item.id}
              className="rounded-xl border border-[#E2E5E9] bg-[#F8FAFC] p-3.5 dark:border-[#263240] dark:bg-[#0F172A]"
            >
              <p className="text-xs font-bold text-[#007A5E] dark:text-[#34D399]">
                Q: {item.question}
              </p>
              <p className="mt-1.5 flex items-start gap-1.5 text-sm leading-relaxed text-[#1A1F24] dark:text-[#F1F5F9]">
                <Sparkles
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#009270] dark:text-[#34D399]"
                  aria-hidden="true"
                />
                <span>{item.answer}</span>
              </p>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
