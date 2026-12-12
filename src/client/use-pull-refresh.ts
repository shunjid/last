"use client";

import { useEffect, useState, type RefObject } from "react";

export const PULL_THRESHOLD = 72;
const PULL_MAX = 110;
const RESISTANCE = 0.5;

export function usePullRefresh(ref: RefObject<HTMLElement | null>, onRefresh: () => void) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || refreshing) return;
    let startY: number | null = null;
    let distance = 0;

    function onStart(event: TouchEvent) {
      startY =
        element!.scrollTop <= 0 && event.touches.length === 1 ? event.touches[0].clientY : null;
      distance = 0;
    }

    function onMove(event: TouchEvent) {
      if (startY === null) return;
      const delta = event.touches[0].clientY - startY;
      if (delta <= 0 || element!.scrollTop > 0) {
        distance = 0;
        setPull(0);
        return;
      }
      if (event.cancelable) event.preventDefault();
      distance = Math.min(delta * RESISTANCE, PULL_MAX);
      setPull(distance);
    }

    function onEnd() {
      if (startY === null) return;
      startY = null;
      if (distance >= PULL_THRESHOLD) {
        setRefreshing(true);
        setPull(PULL_THRESHOLD);
        onRefresh();
      } else {
        setPull(0);
      }
      distance = 0;
    }

    element.addEventListener("touchstart", onStart, { passive: true });
    element.addEventListener("touchmove", onMove, { passive: false });
    element.addEventListener("touchend", onEnd);
    element.addEventListener("touchcancel", onEnd);
    return () => {
      element.removeEventListener("touchstart", onStart);
      element.removeEventListener("touchmove", onMove);
      element.removeEventListener("touchend", onEnd);
      element.removeEventListener("touchcancel", onEnd);
    };
  }, [onRefresh, ref, refreshing]);

  return { pull, refreshing };
}
