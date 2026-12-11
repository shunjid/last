"use client";

import { saveDraft } from "./api";
import { currentShared, dispatch, seededDrafts } from "./shared-state";

const LEGACY_KEYS = [
  "last:pins",
  "last:model",
  "last:effort",
  "last-notify",
  "last:drafts",
  "last-mode",
];

function take(key: string): string | null {
  try {
    const value = window.localStorage.getItem(key);
    window.localStorage.removeItem(key);
    return value;
  } catch {
    return null;
  }
}

function parse(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function migrateLocalStorage() {
  let present = false;
  try {
    present = LEGACY_KEYS.some((key) => window.localStorage.getItem(key) !== null);
  } catch {
    return;
  }
  if (!present) return;

  const state = currentShared();
  const pins = parse(take("last:pins"));
  if (Array.isArray(pins)) {
    for (const id of [...pins].reverse()) {
      if (typeof id === "string" && !state.pins.includes(id)) {
        void dispatch({ op: "pin", pinned: true, sessionId: id });
      }
    }
  }

  const prefs: { effort?: string; model?: string; notify?: boolean; theme?: "light" | "dark" } = {};
  const model = take("last:model");
  const effort = take("last:effort");
  const notify = take("last-notify");
  const mode = take("last-mode");
  if (model && state.prefs.model === "default") prefs.model = model;
  if (effort && state.prefs.effort === "auto") prefs.effort = effort;
  if (notify === "on" && !state.prefs.notify) prefs.notify = true;
  if ((mode === "light" || mode === "dark") && state.prefs.theme === "system") prefs.theme = mode;
  if (Object.keys(prefs).length > 0) void dispatch({ op: "prefs", prefs });

  const drafts = parse(take("last:drafts"));
  if (drafts && typeof drafts === "object" && !Array.isArray(drafts)) {
    const known = seededDrafts();
    for (const [scope, value] of Object.entries(drafts as Record<string, unknown>)) {
      const text = (value as { text?: unknown } | null)?.text;
      if (typeof text !== "string" || !text || known[scope]) continue;
      known[scope] = { at: Date.now(), text };
      void saveDraft(scope, text).catch(() => undefined);
    }
  }
  take("last-color-scheme-light");
  take("last-color-scheme-dark");
}
