"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  MessageSquare,
  Trophy,
} from "lucide-react";

import { AskMatchTab } from "@/components/AskMatchTab";
import { AuthModal } from "@/components/AuthModal";
import { FanChatTab } from "@/components/FanChatTab";
import { LiveFeedTab } from "@/components/LiveFeedTab";
import { PredictTab } from "@/components/PredictTab";
import { ScoreboardHeader } from "@/components/ScoreboardHeader";
import { useMatchSocket } from "@/hooks/useMatchSocket";
import { useTheme } from "@/hooks/useTheme";
import {
  ApiError,
  fetchBalls,
  fetchChatMessages,
  fetchLeaderboard,
  fetchMatches,
  fetchMyPredictions,
  simulateNextBall,
} from "@/lib/api";
import type {
  AuthSession,
  Ball,
  ChatMessage,
  LeaderboardEntry,
  Match,
  Prediction,
  ScoreboardSnapshot,
} from "@/types/krikbuzz";

const MATCH_ID = "demo";
const AUTH_STORAGE_KEY = "krikbuzz_auth_session";

type TabId = "feed" | "predict" | "chat" | "ask";

const TABS: { id: TabId; label: string; icon: typeof Activity }[] = [
  { id: "feed", label: "Live Feed", icon: Activity },
  { id: "predict", label: "Predict", icon: Trophy },
  { id: "chat", label: "Fan Chat", icon: MessageSquare },
  { id: "ask", label: "Ask Match", icon: Bot },
];

export default function MatchCentrePage() {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<TabId>("feed");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  const [match, setMatch] = useState<Match | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [initialSeq, setInitialSeq] = useState(0);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  const [myPredictions, setMyPredictions] = useState<Prediction[]>([]);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);

  const [isSimulatingBall, setIsSimulatingBall] = useState(false);
  const [simulateError, setSimulateError] = useState<string | null>(null);

  const tabButtonRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    feed: null,
    predict: null,
    chat: null,
    ask: null,
  });

  // Restore saved JWT session from localStorage
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as AuthSession;
      if (parsed?.token && parsed?.user) {
        setSession(parsed);
      }
    } catch {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    }
  }, []);

  const loadMatchAndBalls = useCallback(async () => {
    setFeedLoading(true);
    setFeedError(null);
    try {
      const [matches, fetchedBalls] = await Promise.all([
        fetchMatches(),
        fetchBalls(MATCH_ID, 0),
      ]);
      const demo = matches.find((m) => m.id === MATCH_ID) ?? matches[0] ?? null;
      setMatch(demo);
      const newestFirst = [...fetchedBalls].sort((a, b) => b.seq - a.seq);
      setBalls(newestFirst);
      setInitialSeq(newestFirst[0]?.seq ?? 0);
    } catch (err) {
      setFeedError(
        err instanceof ApiError ? err.detail : "Failed to load match state."
      );
    } finally {
      setFeedLoading(false);
    }
  }, []);

  const loadLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const entries = await fetchLeaderboard(MATCH_ID);
      setLeaderboard(entries);
    } catch (err) {
      setLeaderboardError(
        err instanceof ApiError ? err.detail : "Failed to load leaderboard."
      );
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  const loadChat = useCallback(async () => {
    setChatLoading(true);
    setChatError(null);
    try {
      const msgs = await fetchChatMessages(MATCH_ID);
      setChatMessages(msgs);
    } catch (err) {
      setChatError(
        err instanceof ApiError ? err.detail : "Failed to load fan chat."
      );
    } finally {
      setChatLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatchAndBalls();
    void loadLeaderboard();
    void loadChat();
  }, [loadMatchAndBalls, loadLeaderboard, loadChat]);

  useEffect(() => {
    if (!session?.token) {
      setMyPredictions([]);
      return;
    }
    let cancelled = false;
    fetchMyPredictions(MATCH_ID, session.token)
      .then((preds) => {
        if (!cancelled) setMyPredictions(preds);
      })
      .catch(() => {
        // Non-fatal if expired or unavailable
      });
    return () => {
      cancelled = true;
    };
  }, [session?.token]);

  const handleBall = useCallback(
    (ball: Ball, scoreboard: ScoreboardSnapshot) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) {
          return prev;
        }
        return [ball, ...prev].sort((a, b) => b.seq - a.seq);
      });

      setMatch((prev) => ({
        id: scoreboard.matchId,
        team_a: scoreboard.team_a,
        team_b: scoreboard.team_b,
        status: scoreboard.status,
        current_innings: scoreboard.current_innings,
        current_over: scoreboard.current_over,
        runs: scoreboard.runs,
        wickets: scoreboard.wickets,
        legal_balls: scoreboard.legal_balls,
        overs: scoreboard.overs,
        run_rate: scoreboard.run_rate,
        created_at: prev?.created_at ?? ball.created_at,
      }));
    },
    []
  );

  const handleCommentaryUpdate = useCallback(
    (ballId: string, seq: number, commentary: string) => {
      setBalls((prev) =>
        prev.map((b) =>
          b.id === ballId || b.seq === seq ? { ...b, commentary } : b
        )
      );
    },
    []
  );

  const handleLeaderboard = useCallback((entries: LeaderboardEntry[]) => {
    setLeaderboard(entries);
  }, []);

  const handleChat = useCallback((message: ChatMessage) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) {
        return prev;
      }
      return [...prev, message];
    });
  }, []);

  const {
    status: connectionStatus,
    lastSeq,
    reconnectAttempt,
    replayBanner,
    isDropSimulated,
    simulateNetworkDrop,
  } = useMatchSocket({
    matchId: MATCH_ID,
    enabled: !feedLoading && !feedError,
    initialSeq,
    onBall: handleBall,
    onCommentaryUpdate: handleCommentaryUpdate,
    onLeaderboard: handleLeaderboard,
    onChat: handleChat,
  });

  const handleOpenAuth = useCallback(() => {
    setIsAuthOpen(true);
  }, []);

  const handleCloseAuth = useCallback(() => {
    setIsAuthOpen(false);
  }, []);

  const handleAuthenticated = useCallback((nextSession: AuthSession) => {
    setSession(nextSession);
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextSession));
  }, []);

  const handleLogout = () => {
    setSession(null);
    setMyPredictions([]);
    setSimulateError(null);
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  };

  const handleSimulateNextBall = async () => {
    if (!session?.token) return;
    setSimulateError(null);
    setIsSimulatingBall(true);
    try {
      await simulateNextBall(MATCH_ID, session.token);
    } catch (err) {
      setSimulateError(
        err instanceof ApiError ? err.detail : "Failed to simulate next ball."
      );
    } finally {
      setIsSimulatingBall(false);
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TABS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = TABS[nextIndex].id;
      setActiveTab(targetTab);
      tabButtonRefs.current[targetTab]?.focus();
    }
  };

  return (
    <div className="min-h-screen bg-[#ECEEF0] pb-12 text-[#1A1F24] transition-colors duration-200 dark:bg-[#0B0F14] dark:text-[#F1F5F9]">
      <ScoreboardHeader
        match={match}
        recentBalls={balls}
        connectionStatus={connectionStatus}
        lastSeq={lastSeq}
        reconnectAttempt={reconnectAttempt}
        replayBanner={replayBanner}
        isDropSimulated={isDropSimulated}
        onSimulateDrop={() => simulateNetworkDrop(3500)}
        user={session?.user ?? null}
        onOpenAuth={handleOpenAuth}
        onLogout={handleLogout}
        onSimulateNextBall={handleSimulateNextBall}
        isSimulatingBall={isSimulatingBall}
        simulateError={simulateError}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <main className="mx-auto max-w-4xl px-3 pt-4 sm:px-5">
        {/* Mobile-First Accessible Tab Bar (Cricbuzz Green active underline) */}
        <div
          role="tablist"
          aria-label="Match Centre Sections"
          className="grid grid-cols-4 overflow-hidden rounded-xl border border-[#E2E5E9] bg-white shadow-xs transition-colors dark:border-[#263240] dark:bg-[#131A22]"
        >
          {TABS.map((tab, index) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabButtonRefs.current[tab.id] = el;
                }}
                id={`tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={isSelected}
                aria-controls={`panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`flex flex-col items-center justify-center gap-1 border-b-[3px] px-2 py-2.5 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#009270] sm:flex-row sm:gap-1.5 sm:text-xs ${
                  isSelected
                    ? "border-[#009270] bg-[#E6F4F1]/50 text-[#007A5E] dark:bg-[#009270]/15 dark:text-[#34D399]"
                    : "border-transparent text-[#5F6B76] hover:bg-[#F3F4F6] hover:text-[#1A1F24] dark:text-[#94A3B8] dark:hover:bg-[#1C2632] dark:hover:text-[#F1F5F9]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Tab Panel */}
        <div className="mt-4">
          <div
            id="panel-feed"
            role="tabpanel"
            aria-labelledby="tab-feed"
            hidden={activeTab !== "feed"}
          >
            {activeTab === "feed" && (
              <LiveFeedTab
                balls={balls}
                isLoading={feedLoading}
                error={feedError}
                onRetry={loadMatchAndBalls}
              />
            )}
          </div>

          <div
            id="panel-predict"
            role="tabpanel"
            aria-labelledby="tab-predict"
            hidden={activeTab !== "predict"}
          >
            {activeTab === "predict" && (
              <PredictTab
                match={match}
                balls={balls}
                user={session?.user ?? null}
                token={session?.token ?? null}
                myPredictions={myPredictions}
                onPredictionCreated={(pred) =>
                  setMyPredictions((prev) => [...prev, pred])
                }
                onOpenAuth={handleOpenAuth}
                leaderboard={leaderboard}
                isLeaderboardLoading={leaderboardLoading}
                leaderboardError={leaderboardError}
                onRefreshLeaderboard={loadLeaderboard}
              />
            )}
          </div>

          <div
            id="panel-chat"
            role="tabpanel"
            aria-labelledby="tab-chat"
            hidden={activeTab !== "chat"}
          >
            {activeTab === "chat" && (
              <FanChatTab
                matchId={MATCH_ID}
                messages={chatMessages}
                isLoading={chatLoading}
                loadError={chatError}
                onRetryLoad={loadChat}
                user={session?.user ?? null}
                token={session?.token ?? null}
                onOpenAuth={handleOpenAuth}
                onMessageSent={handleChat}
              />
            )}
          </div>

          <div
            id="panel-ask"
            role="tabpanel"
            aria-labelledby="tab-ask"
            hidden={activeTab !== "ask"}
          >
            {activeTab === "ask" && <AskMatchTab matchId={MATCH_ID} />}
          </div>
        </div>
      </main>

      <AuthModal
        isOpen={isAuthOpen}
        onClose={handleCloseAuth}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
