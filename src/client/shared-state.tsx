"use client";

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";

import { EMPTY_STATE, reduceState } from "@/lib/shared-state";
import type { DraftEntry, SharedState, StateOp } from "@/lib/types";

import { postStateOp } from "./api";

type Queued = { id: number; op: StateOp };

const listeners = new Set<() => void>();
let confirmed: SharedState | null = null;
let view: SharedState | null = null;
let queue: Queued[] = [];
let seq = 0;
let drafts: Record<string, DraftEntry> | null = null;

const Initial = createContext<SharedState>(EMPTY_STATE);

function emit() {
  for (const listener of listeners) listener();
}

function recompute() {
  if (!confirmed) return;
  const now = Date.now();
  view = queue.reduce((state, queued) => reduceState(state, queued.op, now), confirmed);
  emit();
}

export function subscribeShared(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function currentShared(): SharedState {
  return view ?? EMPTY_STATE;
}

export function receiveState(next: SharedState) {
  if (!confirmed || next.epoch !== confirmed.epoch || next.revision >= confirmed.revision) {
    confirmed = next;
  }
  recompute();
}

export async function dispatch(op: StateOp): Promise<boolean> {
  seq += 1;
  const id = seq;
  queue = [...queue, { id, op }];
  recompute();
  try {
    const next = await postStateOp(op);
    queue = queue.filter((queued) => queued.id !== id);
    receiveState(next);
    return true;
  } catch (error) {
    console.error("[last:state]", error);
    queue = queue.filter((queued) => queued.id !== id);
    recompute();
    return false;
  }
}

function seed(initialState: SharedState, initialDrafts: Record<string, DraftEntry>) {
  if (typeof window === "undefined") return null;
  if (!confirmed) {
    confirmed = initialState;
    view = initialState;
  }
  drafts ??= { ...initialDrafts };
  return null;
}

export function receiveDraft(scope: string, text: string) {
  if (!drafts) return;
  if (text) drafts[scope] = { at: Date.now(), text };
  else delete drafts[scope];
}

export function seededDrafts(): Record<string, DraftEntry> {
  return drafts ?? {};
}

export function SharedStateProvider({
  children,
  initialDrafts,
  initialState,
}: {
  children: ReactNode;
  initialDrafts: Record<string, DraftEntry>;
  initialState: SharedState;
}) {
  useState(() => seed(initialState, initialDrafts));
  return <Initial.Provider value={initialState}>{children}</Initial.Provider>;
}

export function useSharedState(): SharedState {
  const initial = useContext(Initial);
  return useSyncExternalStore(
    subscribeShared,
    () => view ?? initial,
    () => initial,
  );
}
