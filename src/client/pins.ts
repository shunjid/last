"use client";

import { useCallback } from "react";

import { currentShared, dispatch, useSharedState } from "./shared-state";

export function usePins() {
  const { pins } = useSharedState();
  const toggle = useCallback((sessionId: string) => {
    void dispatch({ op: "pin", pinned: !currentShared().pins.includes(sessionId), sessionId });
  }, []);
  return { pins, toggle };
}
