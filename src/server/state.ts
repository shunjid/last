import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { StoredStateSchema } from "@/lib/schemas";
import { EMPTY_STATE, reduceState } from "@/lib/shared-state";
import type { DraftEntry, SharedState, SideQuestion, StateOp } from "@/lib/types";

const DRAFT_LIMIT = 40;
const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;
const SIDE_SESSIONS = 30;
const SIDE_ITEMS = 40;
const RESTARTED = "LAST restarted before Claude answered. Ask it again.";

type Stored = SharedState & {
  drafts: Record<string, DraftEntry>;
  side: Record<string, SideQuestion[]>;
};

type Store = {
  data: Stored | null;
  loading: Promise<Stored> | null;
  queue: Promise<unknown>;
  listeners: Set<(state: SharedState) => void>;
  sideListeners: Set<(sessionId: string, items: SideQuestion[]) => void>;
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
    sideListeners: new Set(),
    queue: Promise.resolve(),
  });

export function stateDir() {
  return process.env.LAST_STATE_DIR || path.join(os.homedir(), ".last");
}

function stateFile() {
  return path.join(stateDir(), "state.json");
}

function fresh(): Stored {
  return { ...EMPTY_STATE, drafts: {}, side: {} };
}

function settleStale(side: Record<string, SideQuestion[]>) {
  return Object.fromEntries(
    Object.entries(side).map(([sessionId, items]) => [
      sessionId,
      items.map((item) =>
        item.status === "asking" ? { ...item, status: "failed" as const, text: RESTARTED } : item,
      ),
    ]),
  );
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
    const parsed = StoredStateSchema.parse(JSON.parse(raw));
    return { ...parsed, side: settleStale(parsed.side) };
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
    const next: Stored = {
      ...reduced,
      drafts: current.drafts,
      revision: current.revision + 1,
      side: current.side,
    };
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

export async function readSide(sessionId: string): Promise<SideQuestion[]> {
  return (await data()).side[sessionId] ?? [];
}

export function updateSide(
  sessionId: string,
  mutate: (items: SideQuestion[]) => SideQuestion[],
): Promise<SideQuestion[]> {
  return serial(async () => {
    const current = await data();
    const items = mutate(current.side[sessionId] ?? []).slice(-SIDE_ITEMS);
    const side = { ...current.side };
    delete side[sessionId];
    side[sessionId] = items;
    const keys = Object.keys(side);
    for (const key of keys.slice(0, Math.max(0, keys.length - SIDE_SESSIONS))) delete side[key];
    const next = { ...current, side };
    await persist(next);
    store.data = next;
    for (const listener of store.sideListeners) {
      try {
        listener(sessionId, items);
      } catch {
        continue;
      }
    }
    return items;
  });
}

export function subscribeSide(listener: (sessionId: string, items: SideQuestion[]) => void) {
  store.sideListeners.add(listener);
  return () => {
    store.sideListeners.delete(listener);
  };
}
