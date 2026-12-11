"use client";

import { useCallback } from "react";

import { currentShared, dispatch, useSharedState } from "./shared-state";

export const AUTO_EFFORT = "auto";

export function useModelPref() {
  const { model } = useSharedState().prefs;
  const set = useCallback((next: string) => {
    if (currentShared().prefs.model !== next)
      void dispatch({ op: "prefs", prefs: { model: next } });
  }, []);
  return [model, set] as const;
}

export function useEffortPref() {
  const { effort } = useSharedState().prefs;
  const set = useCallback((next: string) => {
    if (currentShared().prefs.effort !== next) {
      void dispatch({ op: "prefs", prefs: { effort: next } });
    }
  }, []);
  return [effort, set] as const;
}
