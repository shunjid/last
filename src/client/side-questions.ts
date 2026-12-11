"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import type { SideQuestion } from "@/lib/types";

import { askSideQuestion, getSideQuestions } from "./api";

export type { SideQuestion };

const EMPTY: SideQuestion[] = [];
const threads = new Map<string, SideQuestion[]>();
const loaded = new Set<string>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function receiveSide(sessionId: string, items: SideQuestion[]) {
  loaded.add(sessionId);
  threads.set(sessionId, items);
  emit();
}

export function askSide(sessionId: string, question: string) {
  askSideQuestion({ question, sessionId }).catch((error: unknown) => {
    if (threads.get(sessionId)?.some((item) => item.question === question)) return;
    receiveSide(sessionId, [
      ...(threads.get(sessionId) ?? EMPTY),
      {
        id: `failed-${Date.now()}`,
        question,
        status: "failed",
        text: error instanceof Error ? error.message : "Claude couldn't answer that.",
      },
    ]);
  });
}

export function useSideQuestions(sessionId: string | null): SideQuestion[] {
  useEffect(() => {
    if (!sessionId || loaded.has(sessionId)) return;
    let cancelled = false;
    getSideQuestions(sessionId)
      .then(({ items }) => {
        if (!cancelled && !loaded.has(sessionId)) receiveSide(sessionId, items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => (sessionId ? (threads.get(sessionId) ?? EMPTY) : EMPTY),
    () => EMPTY,
  );
}
