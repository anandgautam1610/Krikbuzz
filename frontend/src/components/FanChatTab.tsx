"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Clock, Send, ShieldAlert } from "lucide-react";

import { ApiError, sendChatMessage } from "@/lib/api";
import type { ChatMessage, User } from "@/types/krikbuzz";

interface FanChatTabProps {
  matchId: string;
  messages: ChatMessage[];
  isLoading: boolean;
  loadError: string | null;
  onRetryLoad: () => void;
  user: User | null;
  token: string | null;
  onOpenAuth: () => void;
  onMessageSent: (msg: ChatMessage) => void;
}

export function FanChatTab({
  matchId,
  messages,
  isLoading,
  loadError,
  onRetryLoad,
  user,
  token,
  onOpenAuth,
  onMessageSent,
}: FanChatTabProps) {
  const [text, setText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<{ status: number; message: string } | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !text.trim()) return;

    setSendError(null);
    setIsSending(true);
    try {
      const created = await sendChatMessage(matchId, text.trim(), token);
      onMessageSent(created);
      setText("");
    } catch (err) {
      if (err instanceof ApiError) {
        setSendError({ status: err.status, message: err.detail });
      } else {
        setSendError({ status: 0, message: "Failed to send message." });
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section
      aria-labelledby="fanchat-heading"
      className="flex flex-col rounded-xl border border-[#E2E5E9] bg-white p-4 shadow-xs transition-colors sm:p-5 dark:border-[#263240] dark:bg-[#131A22]"
    >
      <div className="flex items-center justify-between border-b border-[#E2E5E9] pb-3 dark:border-[#263240]">
        <div>
          <h2 id="fanchat-heading" className="text-base font-bold text-[#1A1F24] dark:text-[#F1F5F9]">
            Live Fan Chat
          </h2>
          <p className="text-xs text-[#5F6B76] dark:text-[#94A3B8]">
            AI-moderated • Max 5 messages per 10 seconds
          </p>
        </div>
        <span className="rounded-full border border-[#E2E5E9] bg-[#F3F4F6] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#5F6B76] dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#94A3B8]">
          {messages.length} msgs
        </span>
      </div>

      {/* Chat Stream */}
      <div
        className="mt-3 h-80 space-y-2.5 overflow-y-auto pr-1"
        aria-live="polite"
        aria-label="Chat messages"
      >
        {isLoading ? (
          <div className="space-y-2" aria-busy="true">
            {[1, 2, 3].map((item) => (
              <div
                key={item}
                className="h-12 animate-pulse rounded-xl bg-[#F3F4F6] dark:bg-[#0F172A]"
              />
            ))}
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-xs font-medium text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
          >
            <p>{loadError}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="mt-2 rounded-lg bg-[#009270] px-3 py-1 font-bold text-white transition-colors hover:bg-[#007A5E]"
            >
              Retry
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center dark:border-[#263240] dark:bg-[#0F172A]">
            <p className="text-xs font-medium text-[#5F6B76] dark:text-[#94A3B8]">
              No fan messages yet. Cheer on your team below!
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = user?.id === msg.user_id;
            const timeLabel = new Date(msg.created_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });
            return (
              <div
                key={msg.id}
                className={`rounded-xl border px-3 py-2 ${
                  isOwn
                    ? "border-[#009270]/30 bg-[#E6F4F1] dark:border-[#009270]/40 dark:bg-[#009270]/15"
                    : "border-[#E2E5E9] bg-[#F8FAFC] dark:border-[#263240] dark:bg-[#0F172A]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold ${
                      isOwn
                        ? "text-[#007A5E] dark:text-[#34D399]"
                        : "text-[#0284C7] dark:text-sky-400"
                    }`}
                  >
                    {msg.user_name}
                  </span>
                  <span className="font-mono text-[10px] text-[#5F6B76] dark:text-[#94A3B8]">
                    {timeLabel}
                  </span>
                </div>
                <p className="mt-0.5 text-sm text-[#1A1F24] break-words dark:text-[#F1F5F9]">
                  {msg.text}
                </p>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Inline 422 Moderation / 429 Rate Limit Errors */}
      {sendError && (
        <div
          role="alert"
          className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
            sendError.status === 429
              ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
          }`}
        >
          {sendError.status === 429 ? (
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
          ) : sendError.status === 422 ? (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626] dark:text-red-400" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626] dark:text-red-400" aria-hidden="true" />
          )}
          <div>
            <span className="font-bold">
              {sendError.status === 429
                ? "Rate Limited (HTTP 429): "
                : sendError.status === 422
                  ? "Blocked by AI Moderation (HTTP 422): "
                  : "Error: "}
            </span>
            <span>{sendError.message}</span>
          </div>
        </div>
      )}

      {/* Composer */}
      {user ? (
        <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Send a fan chat message
          </label>
          <input
            id="chat-input"
            type="text"
            maxLength={500}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Say something about the match..."
            className="min-w-0 flex-1 rounded-xl border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#1A1F24] placeholder:text-[#5F6B76]/70 focus:border-[#009270] focus:ring-2 focus:ring-[#009270]/25 focus:outline-none dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60"
          />
          <button
            type="submit"
            disabled={isSending || !text.trim()}
            aria-label="Send chat message"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#009270] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#007A5E] focus-visible:outline-2 focus-visible:outline-[#009270] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isSending ? "Sending" : "Send"}</span>
          </button>
        </form>
      ) : (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#E2E5E9] bg-[#F8FAFC] px-3 py-2.5 dark:border-[#263240] dark:bg-[#0F172A]">
          <span className="text-xs font-medium text-[#5F6B76] dark:text-[#94A3B8]">
            Sign in to join the live fan chat.
          </span>
          <button
            type="button"
            onClick={onOpenAuth}
            className="rounded-lg bg-[#009270] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#007A5E]"
          >
            Sign In
          </button>
        </div>
      )}
    </section>
  );
}
