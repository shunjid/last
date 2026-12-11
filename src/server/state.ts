import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { StoredStateSchema } from "@/lib/schemas";
import { EMPTY_STATE, reduceState } from "@/lib/shared-state";
import type { DraftEntry, SharedState, StateOp } from "@/lib/types";

const DRAFT_LIMIT = 40;
const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;

type Stored = SharedState & { drafts: Record<string, DraftEntry> };

type Store = {
  data: Stored | null;
  loading: Promise<Stored> | null;
  queue: Promise<unknown>;
  listeners: Set<(state: SharedState) => void>;
};

declare global {
  var __lastStateStore__: Store | undefined;
}

const store: Store =
  globalThis.__lastStateStore__ ??
  (globalThis.__lastStateStore__ = {
    data: null,
    listeners: new Set(),
    loading: null,
    queue: Promise.resolve(),
  });

export function stateDir() {
  return process.env.LAST_STATE_DIR || path.join(os.homedir(), ".last");
}

function stateFile() {
  return path.join(stateDir(), "state.json");
}

function fresh(): Stored {
  return { ...EMPTY_STATE, drafts: {} };
}

async function load(): Promise<Stored> {
  let raw: string;
  try {
    raw = await readFile(stateFile(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fresh();
    throw error;
  }
  try {
    return StoredStateSchema.parse(JSON.parse(raw));
  } catch (error) {
    const aside = `${stateFile()}.bad-${Date.now()}`;
    await rename(stateFile(), aside).catch(() => undefined);
    console.error("[last:state] unreadable state file moved aside", aside, error);
    return fresh();
  }
}

async function data(): Promise<Stored> {
  if (store.data) return store.data;
  store.loading ??= load().then((loaded) => {
    store.data = loaded;
    store.loading = null;
    return loaded;
  });
  return store.loading;
}

async function persist(next: Stored) {
  const dir = stateDir();
  await mkdir(dir, { mode: 0o700, recursive: true });
  const tmp = path.join(dir, `state.json.${process.pid}.${Date.now()}.tmp`);
  await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  await rename(tmp, stateFile());
}

function shared(stored: Stored): SharedState {
  return {
    assignments: stored.assignments,
    done: stored.done,
    pins: stored.pins,
    prefs: stored.prefs,
    revision: stored.revision,
    workstreams: stored.workstreams,
  };
}

function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = store.queue.then(task, task);
  store.queue = run.catch(() => undefined);
  return run;
}

export async function readSharedState(): Promise<SharedState> {
  return shared(await data());
}

export async function readDrafts(): Promise<Record<string, DraftEntry>> {
  const cutoff = Date.now() - DRAFT_MAX_AGE_MS;
  return Object.fromEntries(
    Object.entries((await data()).drafts).filter(([, draft]) => draft.at > cutoff),
  );
}

export function applyStateOp(op: StateOp): Promise<SharedState> {
  return serial(async () => {
    const current = await data();
    const base = shared(current);
    const reduced = reduceState(base, op, Date.now());
    if (reduced === base) return base;
    const next: Stored = { ...reduced, drafts: current.drafts, revision: current.revision + 1 };
    await persist(next);
    store.data = next;
    const result = shared(next);
    for (const listener of store.listeners) {
      try {
        listener(result);
      } catch {
        continue;
      }
    }
    return result;
  });
}

export function writeDraft(scope: string, text: string): Promise<void> {
  return serial(async () => {
    const current = await data();
    if ((current.drafts[scope]?.text ?? "") === text) return;
    const drafts = { ...current.drafts };
    delete drafts[scope];
    if (text) drafts[scope] = { at: Date.now(), text };
    const keys = Object.keys(drafts);
    for (const key of keys.slice(0, Math.max(0, keys.length - DRAFT_LIMIT))) delete drafts[key];
    const next = { ...current, drafts };
    await persist(next);
    store.data = next;
  });
}

export function subscribeState(listener: (state: SharedState) => void) {
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
  };
}

export async function workstreamPrompt(sessionId: string | undefined, workstreamId?: string) {
  const current = await data();
  const id = workstreamId ?? (sessionId ? current.assignments[sessionId] : undefined);
  const workstream = id ? current.workstreams.find((item) => item.id === id) : undefined;
  if (!workstream || !workstream.notes.trim()) return null;
  return `This session belongs to the workstream "${workstream.name}". Shared notes for the workstream, kept by the user across its sessions:\n\n${workstream.notes.trim()}`;
}
