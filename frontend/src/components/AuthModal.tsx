"use client";

import { memo, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import { ApiError, login, signup } from "@/lib/api";
import type { AuthSession } from "@/types/krikbuzz";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (session: AuthSession) => void;
}

export const AuthModal = memo(function AuthModal({
  isOpen,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Focus email input strictly once when modal transitions from closed -> open.
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setError(null);
      const timer = setTimeout(() => emailInputRef.current?.focus(), 20);
      wasOpenRef.current = true;
      return () => clearTimeout(timer);
    }
    if (!isOpen) {
      wasOpenRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const session =
        mode === "signup"
          ? await signup(email.trim(), password, name.trim())
          : await login(email.trim(), password);
      onAuthenticated(session);
      setPassword("");
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail);
      } else {
        setError("Authentication failed. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C242B]/70 p-4 backdrop-blur-xs dark:bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E2E5E9] bg-white p-5 shadow-xl transition-colors duration-200 dark:border-[#263240] dark:bg-[#131A22]">
        <div className="flex items-center justify-between border-b border-[#E2E5E9] pb-3 dark:border-[#263240]">
          <h2 id="auth-modal-title" className="text-lg font-bold text-[#1A1F24] dark:text-[#F1F5F9]">
            {mode === "login" ? "Sign in to Krikbuzz Live" : "Create Fan Account"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="rounded-lg p-1.5 text-[#5F6B76] transition-colors hover:bg-[#ECEEF0] hover:text-[#1A1F24] focus-visible:outline-2 focus-visible:outline-[#009270] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-[#E2E5E9] bg-[#F3F4F6] p-1 dark:border-[#263240] dark:bg-[#0F172A]">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-bold transition-colors ${
              mode === "login"
                ? "bg-[#009270] text-white shadow-xs"
                : "text-[#5F6B76] hover:text-[#1A1F24] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-bold transition-colors ${
              mode === "signup"
                ? "bg-[#009270] text-white shadow-xs"
                : "text-[#5F6B76] hover:text-[#1A1F24] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
            }`}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {mode === "signup" && (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1 block text-xs font-semibold text-[#1A1F24] dark:text-[#F1F5F9]"
              >
                Display Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rohit Fan"
                className="w-full rounded-xl border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#1A1F24] placeholder:text-[#5F6B76]/70 focus:border-[#009270] focus:ring-2 focus:ring-[#009270]/25 focus:outline-none dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1 block text-xs font-semibold text-[#1A1F24] dark:text-[#F1F5F9]"
            >
              Email Address
            </label>
            <input
              ref={emailInputRef}
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full rounded-xl border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#1A1F24] placeholder:text-[#5F6B76]/70 focus:border-[#009270] focus:ring-2 focus:ring-[#009270]/25 focus:outline-none dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1 block text-xs font-semibold text-[#1A1F24] dark:text-[#F1F5F9]"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 4 characters"
              className="w-full rounded-xl border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#1A1F24] placeholder:text-[#5F6B76]/70 focus:border-[#009270] focus:ring-2 focus:ring-[#009270]/25 focus:outline-none dark:border-[#263240] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]/60"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-[#009270] py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#007A5E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#009270] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting
              ? "Please wait..."
              : mode === "login"
                ? "Log In"
                : "Create Fan Account"}
          </button>
        </form>

        <p className="mt-3 text-[11px] text-[#5F6B76] dark:text-[#94A3B8]">
          New sign-ups receive the{" "}
          <span className="font-semibold text-[#007A5E] dark:text-[#34D399]">fan</span>{" "}
          role. Log in with the configured admin credentials to unlock ball simulation controls.
        </p>
      </div>
    </div>
  );
});
