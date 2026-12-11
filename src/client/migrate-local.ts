"use client";

import { saveDraft } from "./api";
import { currentShared, dispatch, seededDrafts } from "./shared-state";

const KEYS = {
  colorDark: "last-color-scheme-dark",
  colorLight: "last-color-scheme-light",
  drafts: "last:drafts",
  effort: "last:effort",
  mode: "last-mode",
  model: "last:model",
  notify: "last-notify",
  pins: "last:pins",
};

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function forget(keys: string[]) {
  for (const key of keys) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      return;
    }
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

async function migratePins(): Promise<boolean> {
  const pins = parse(read(KEYS.pins));
  if (!Array.isArray(pins)) return true;
  const known = currentShared().pins;
  const missing = pins.filter((id): id is string => typeof id === "string" && !known.includes(id));
  const results = await Promise.all(
    [...missing].reverse().map((id) => dispatch({ op: "pin", pinned: true, sessionId: id })),
  );
  return results.every(Boolean);
}

async function migratePrefs(): Promise<boolean> {
  const state = currentShared();
  const prefs: { effort?: string; model?: string; notify?: boolean; theme?: "light" | "dark" } = {};
  const model = read(KEYS.model);
  const effort = read(KEYS.effort);
  const mode = read(KEYS.mode);
  if (model && state.prefs.model === "default") prefs.model = model;
  if (effort && state.prefs.effort === "auto") prefs.effort = effort;
  if (read(KEYS.notify) === "on" && !state.prefs.notify) prefs.notify = true;
  if ((mode === "light" || mode === "dark") && state.prefs.theme === "system") prefs.theme = mode;
  if (Object.keys(prefs).length === 0) return true;
  return dispatch({ op: "prefs", prefs });
}

async function migrateDrafts(): Promise<boolean> {
  const drafts = parse(read(KEYS.drafts));
  if (!drafts || typeof drafts !== "object" || Array.isArray(drafts)) return true;
  const known = seededDrafts();
  const saves: Array<Promise<unknown>> = [];
  for (const [scope, value] of Object.entries(drafts as Record<string, unknown>)) {
    const text = (value as { text?: unknown } | null)?.text;
    if (typeof text !== "string" || !text || known[scope]) continue;
    known[scope] = { at: Date.now(), text };
    saves.push(saveDraft(scope, text));
  }
  const results = await Promise.allSettled(saves);
  return results.every((result) => result.status === "fulfilled");
}

export async function migrateLocalStorage() {
  if (!Object.values(KEYS).some((key) => read(key) !== null)) return;
  const [pins, prefs, drafts] = await Promise.all([migratePins(), migratePrefs(), migrateDrafts()]);
  const done = [KEYS.colorDark, KEYS.colorLight];
  if (pins) done.push(KEYS.pins);
  if (prefs) done.push(KEYS.model, KEYS.effort, KEYS.notify, KEYS.mode);
  if (drafts) done.push(KEYS.drafts);
  forget(done);
}
