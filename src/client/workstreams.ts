"use client";

import { useCallback, useMemo } from "react";

import { nextColor } from "@/lib/shared-state";
import type { SessionSummary, SharedState, Workstream } from "@/lib/types";

import { useLocalRuns } from "./activity";
import { currentShared, dispatch, useSharedState } from "./shared-state";

export const GENERAL_ID = "general";

const GENERAL: Workstream = {
  archived: false,
  color: "#8a9a93",
  createdAt: 0,
  id: GENERAL_ID,
  name: "General",
  notes: "",
};

export function generalWorkstream(): Workstream {
  return GENERAL;
}

export function isGeneral(id: string | null | undefined): boolean {
  return id === GENERAL_ID;
}

export function realWorkstreamId(id: string | null | undefined): string | null {
  return id && id !== GENERAL_ID ? id : null;
}

export type SessionStatus = "waiting" | "running" | "idle" | "done";

export type WorkstreamGroup = {
  workstream: Workstream;
  sessions: SessionSummary[];
  waiting: number;
  running: number;
};

function uuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createWorkstream(name: string, color?: string, sessionId?: string): string {
  const id = uuid();
  void dispatch({
    color: color ?? nextColor(currentShared()),
    id,
    name,
    op: "create-workstream",
    ...(sessionId ? { sessionId } : {}),
  });
  return id;
}

export function assignSession(sessionId: string, workstreamId: string | null) {
  void dispatch({ op: "assign", sessionId, workstreamId: realWorkstreamId(workstreamId) });
}

export function setSessionDone(sessionId: string, done: boolean) {
  void dispatch({ done, op: "done", sessionId });
}

export function updateWorkstream(
  id: string,
  patch: { archived?: boolean; color?: string; name?: string; notes?: string },
) {
  void dispatch({ id, op: "update-workstream", ...patch });
}

export function deleteWorkstream(id: string) {
  void dispatch({ id, op: "delete-workstream" });
}

export function useIsRunning() {
  const localRuns = useLocalRuns();
  return useCallback(
    (session: SessionSummary) => session.running || localRuns.has(session.sessionId),
    [localRuns],
  );
}

export function statusOf(
  session: SessionSummary,
  state: SharedState,
  running: (session: SessionSummary) => boolean,
): SessionStatus {
  if (session.waiting) return "waiting";
  if (running(session)) return "running";
  return state.done.includes(session.sessionId) ? "done" : "idle";
}

export function useWorkstreamGroups(sessions: SessionSummary[]) {
  const state = useSharedState();
  const running = useIsRunning();

  return useMemo(() => {
    const known = new Map(state.workstreams.map((workstream) => [workstream.id, workstream]));
    const byWorkstream = new Map<string, SessionSummary[]>();
    const general: SessionSummary[] = [];
    for (const session of sessions) {
      const id = state.assignments[session.sessionId];
      if (id && known.has(id)) {
        const list = byWorkstream.get(id) ?? [];
        list.push(session);
        byWorkstream.set(id, list);
      } else {
        general.push(session);
      }
    }
    const recent = (a: SessionSummary, b: SessionSummary) => b.lastModified - a.lastModified;
    const build = (workstream: Workstream, list: SessionSummary[]): WorkstreamGroup => {
      const sorted = [...list].sort(recent);
      return {
        running: sorted.filter((session) => !session.waiting && running(session)).length,
        sessions: sorted,
        waiting: sorted.filter((session) => session.waiting).length,
        workstream,
      };
    };
    const groups: WorkstreamGroup[] = [
      ...state.workstreams.map((workstream) =>
        build(workstream, byWorkstream.get(workstream.id) ?? []),
      ),
      build(GENERAL, general),
    ];
    return { groups, state };
  }, [running, sessions, state]);
}
