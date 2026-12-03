"use client";

import { createContext, useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { AgentFrame, AgentSummary, AgentThread } from "@/lib/types";

import { getAgentThread } from "./api";

const RECONNECT_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;
const STALL_MS = 10 * 60 * 1_000;

export type AgentState = "running" | "done" | "stopped";

export type AgentsContext = {
  active: boolean;
  agents: AgentSummary[];
  byToolUseId: Map<string, AgentSummary>;
  open: (agentId: string) => void;
};

export const Agents = createContext<AgentsContext | null>(null);

const EMPTY: AgentSummary[] = [];
const lists = new Map<string, AgentSummary[]>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function seedAgents(sessionId: string, agents: AgentSummary[] | undefined) {
  if (!agents || lists.has(sessionId)) return;
  lists.set(sessionId, agents);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function agentState(agent: AgentSummary, active: boolean, now: number): AgentState {
  if (agent.stopped) return "stopped";
  if (agent.finished) return "done";
  if (!active && now - agent.updatedAt > STALL_MS) return "stopped";
  return "running";
}

export function useNow(enabled: boolean, everyMs = 1_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [enabled, everyMs]);
  return now;
}

export function useAgentFeed(sessionId: string | null): AgentSummary[] {
  useEffect(() => {
    if (!sessionId) return;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let backoff = RECONNECT_MS;
    let stopped = false;

    function open() {
      if (stopped || !sessionId) return;
      const current = new EventSource(`/api/agents?session=${encodeURIComponent(sessionId)}`);
      source = current;
      current.onopen = () => {
        backoff = RECONNECT_MS;
      };
      current.onerror = () => {
        current.close();
        if (source === current) source = null;
        if (stopped || timer) return;
        timer = setTimeout(() => {
          timer = null;
          open();
        }, backoff);
        backoff = Math.min(backoff * 2, RECONNECT_MAX_MS);
      };
      current.onmessage = (event: MessageEvent<string>) => {
        let frame: AgentFrame;
        try {
          frame = JSON.parse(event.data) as AgentFrame;
        } catch {
          return;
        }
        if (frame.t !== "agents" || !sessionId) return;
        lists.set(sessionId, frame.agents);
        emit();
      };
    }

    open();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      source?.close();
    };
  }, [sessionId]);

  return useSyncExternalStore(
    subscribe,
    () => (sessionId ? (lists.get(sessionId) ?? EMPTY) : EMPTY),
    () => EMPTY,
  );
}

export type AgentThreadState = {
  error: string | null;
  missing: boolean;
  reload: () => void;
  thread: AgentThread | null;
};

export function useAgentThread(
  sessionId: string | null,
  agentId: string | null,
  version: number,
): AgentThreadState {
  const [loaded, setLoaded] = useState<{ key: string; thread: AgentThread } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string; missing: boolean } | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  const key = `${sessionId}:${agentId}`;

  useEffect(() => {
    if (!sessionId || !agentId) return;
    const controller = new AbortController();
    getAgentThread(sessionId, agentId, controller.signal)
      .then((thread) => {
        if (controller.signal.aborted) return;
        setLoaded({ key: `${sessionId}:${agentId}`, thread });
        setFailure(null);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : "Could not load this agent.";
        setFailure({
          key: `${sessionId}:${agentId}`,
          message,
          missing: message === "agent not found",
        });
      });
    return () => controller.abort();
  }, [agentId, attempt, sessionId, version]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const thread = loaded?.key === key ? loaded.thread : null;
  const failed = failure?.key === key ? failure : null;
  return {
    error: failed?.message ?? null,
    missing: failed?.missing ?? false,
    reload,
    thread,
  };
}
