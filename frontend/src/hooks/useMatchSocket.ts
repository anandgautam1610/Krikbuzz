"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { WS_BASE_URL } from "@/lib/api";
import type {
  Ball,
  ChatMessage,
  ConnectionStatus,
  LeaderboardEntry,
  ScoreboardSnapshot,
  WsEvent,
} from "@/types/krikbuzz";

interface UseMatchSocketOptions {
  matchId: string;
  enabled: boolean;
  initialSeq: number;
  onBall: (ball: Ball, scoreboard: ScoreboardSnapshot, isReplay: boolean) => void;
  onCommentaryUpdate: (ballId: string, seq: number, commentary: string) => void;
  onLeaderboard: (entries: LeaderboardEntry[]) => void;
  onChat: (message: ChatMessage) => void;
}

interface UseMatchSocketReturn {
  status: ConnectionStatus;
  lastSeq: number;
  reconnectAttempt: number;
  replayBanner: string | null;
  isDropSimulated: boolean;
  simulateNetworkDrop: (durationMs?: number) => void;
}

export function useMatchSocket({
  matchId,
  enabled,
  initialSeq,
  onBall,
  onCommentaryUpdate,
  onLeaderboard,
  onChat,
}: UseMatchSocketOptions): UseMatchSocketReturn {
  const [status, setStatus] = useState<ConnectionStatus>("offline");
  const [lastSeq, setLastSeq] = useState<number>(initialSeq);
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);
  const [replayBanner, setReplayBanner] = useState<string | null>(null);
  const [isDropSimulated, setIsDropSimulated] = useState<boolean>(false);

  const lastSeqRef = useRef<number>(initialSeq);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dropTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef<boolean>(false);
  const dropActiveRef = useRef<boolean>(false);
  const attemptRef = useRef<number>(0);
  const replayFromSeqRef = useRef<number | null>(null);
  const replayedCountRef = useRef<number>(0);

  const onBallRef = useRef(onBall);
  const onCommentaryRef = useRef(onCommentaryUpdate);
  const onLeaderboardRef = useRef(onLeaderboard);
  const onChatRef = useRef(onChat);

  onBallRef.current = onBall;
  onCommentaryRef.current = onCommentaryUpdate;
  onLeaderboardRef.current = onLeaderboard;
  onChatRef.current = onChat;

  useEffect(() => {
    if (initialSeq > lastSeqRef.current) {
      lastSeqRef.current = initialSeq;
      setLastSeq(initialSeq);
    }
  }, [initialSeq]);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (dropTimerRef.current) {
      clearTimeout(dropTimerRef.current);
      dropTimerRef.current = null;
    }
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const connect = useCallback(() => {
    if (unmountedRef.current || !enabled || dropActiveRef.current) {
      return;
    }

    if (wsRef.current && wsRef.current.readyState <= WebSocket.OPEN) {
      wsRef.current.close();
    }

    const since = lastSeqRef.current;
    const wsUrl = `${WS_BASE_URL}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
    setStatus(attemptRef.current > 0 || replayFromSeqRef.current !== null ? "reconnecting" : "reconnecting");

    const socket = new WebSocket(wsUrl);
    wsRef.current = socket;

    socket.onopen = () => {
      if (unmountedRef.current || wsRef.current !== socket) {
        socket.close();
        return;
      }
      attemptRef.current = 0;
      setReconnectAttempt(0);
      setStatus("connected");
    };

    socket.onmessage = (event: MessageEvent<string>) => {
      if (unmountedRef.current) return;
      let payload: WsEvent;
      try {
        payload = JSON.parse(event.data) as WsEvent;
      } catch {
        return;
      }

      if (payload.type === "ball") {
        const seq = Number(payload.seq);
        if (seenSeqsRef.current.has(seq) || seq <= lastSeqRef.current) {
          return;
        }
        seenSeqsRef.current.add(seq);
        lastSeqRef.current = seq;
        setLastSeq(seq);

        const isReplay = replayFromSeqRef.current !== null;
        if (isReplay) {
          replayedCountRef.current += 1;
          const count = replayedCountRef.current;
          const fromSeq = replayFromSeqRef.current;
          setReplayBanner(
            `Reconnected from seq #${fromSeq}: caught up ${count} missed ball${count === 1 ? "" : "s"}`
          );
          if (bannerTimerRef.current) {
            clearTimeout(bannerTimerRef.current);
          }
          bannerTimerRef.current = setTimeout(() => {
            replayFromSeqRef.current = null;
            replayedCountRef.current = 0;
            setReplayBanner(null);
          }, 4500);
        }

        onBallRef.current(payload.ball, payload.scoreboard, isReplay);
      } else if (payload.type === "commentary_update") {
        onCommentaryRef.current(payload.ballId, payload.seq, payload.commentary);
      } else if (payload.type === "leaderboard") {
        onLeaderboardRef.current(payload.leaderboard);
      } else if (payload.type === "chat") {
        onChatRef.current(payload.message);
      }
    };

    socket.onerror = () => {
      // onclose handles backoff & reconnect
    };

    socket.onclose = () => {
      if (unmountedRef.current || wsRef.current !== socket) {
        return;
      }
      wsRef.current = null;

      if (dropActiveRef.current) {
        setStatus("offline");
        return;
      }

      const nextAttempt = attemptRef.current + 1;
      attemptRef.current = nextAttempt;
      setReconnectAttempt(nextAttempt);
      setStatus("reconnecting");

      const delayMs = Math.min(500 * Math.pow(2, nextAttempt - 1), 10000);
      reconnectTimerRef.current = setTimeout(() => {
        connect();
      }, delayMs);
    };
  }, [enabled, matchId]);

  useEffect(() => {
    unmountedRef.current = false;
    if (enabled) {
      connect();
    } else {
      setStatus("offline");
    }

    return () => {
      unmountedRef.current = true;
      clearTimers();
      if (wsRef.current) {
        const current = wsRef.current;
        wsRef.current = null;
        current.close();
      }
    };
  }, [clearTimers, connect, enabled]);

  const simulateNetworkDrop = useCallback(
    (durationMs = 3500) => {
      if (dropActiveRef.current || !enabled) return;

      dropActiveRef.current = true;
      setIsDropSimulated(true);
      replayFromSeqRef.current = lastSeqRef.current;
      replayedCountRef.current = 0;
      setReplayBanner(
        `Network dropped at seq #${lastSeqRef.current} — holding offline for ${(durationMs / 1000).toFixed(1)}s...`
      );

      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      if (wsRef.current) {
        const current = wsRef.current;
        wsRef.current = null;
        current.close(1000, "Simulated network drop");
      }
      setStatus("offline");

      dropTimerRef.current = setTimeout(() => {
        if (unmountedRef.current) return;
        dropActiveRef.current = false;
        setIsDropSimulated(false);
        attemptRef.current = 1;
        setReconnectAttempt(1);
        setStatus("reconnecting");
        connect();
      }, durationMs);
    },
    [connect, enabled]
  );

  return {
    status,
    lastSeq,
    reconnectAttempt,
    replayBanner,
    isDropSimulated,
    simulateNetworkDrop,
  };
}
