import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  CommandsFileSchema,
  DraftsFileSchema,
  SideFileSchema,
  StoredStateSchema,
  TurnsFileSchema,
} from "@/lib/schemas";
import { EMPTY_STATE, reduceState } from "@/lib/shared-state";
import type {
  CommandChoice,
  DraftEntry,
  PermissionMode,
  SharedState,
  SideQuestion,
  StateOp,
} from "@/lib/types";

const DRAFT_LIMIT = 40;
const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;
const SIDE_SESSIONS = 30;
const SIDE_ITEMS = 40;
const COMMAND_FOLDERS = 20;
const RESTARTED = "LAST restarted before Claude answered. Ask it again.";

type Drafts = Record<string, DraftEntry>;
type Side = Record<string, SideQuestion[]>;
type StoredCommands = { at: number; commands: CommandChoice[] };
type Commands = Record<string, StoredCommands>;
export type StoredTurn = {
  command: string;
  mode: PermissionMode;
  owner: number;
  pid: number;
  startedAt: number;
  streamId: string;
};
type Turns = Record<string, StoredTurn>;

type Doc<T> = {
  name: string;
  data: T | null;
  mtimeMs: number | null;
  loading: Promise<T> | null;
};

type Store = {
  state: Doc<SharedState>;
  drafts: Doc<Drafts>;
  side: Doc<Side>;
  commands: Doc<Commands>;
  turns: Doc<Turns>;
  queue: Promise<unknown>;
  listeners: Set<(state: SharedState) => void>;
  draftListeners: Set<(scope: string, text: string) => void>;
  sideListeners: Set<(sessionId: string, items: SideQuestion[]) => void>;
};

declare global {
  var __lastStateStore__: Store | undefined;
}

function doc<T>(name: string): Doc<T> {
  return { data: null, loading: null, mtimeMs: null, name };
}

const store: Store =
  globalThis.__lastStateStore__ ??
  (globalThis.__lastStateStore__ = {
    commands: doc("commands.json"),
    draftListeners: new Set(),
    drafts: doc("drafts.json"),
    listeners: new Set(),
    queue: Promise.resolve(),
    side: doc("side.json"),
    sideListeners: new Set(),
    state: doc("state.json"),
    turns: doc("turns.json"),
  });

store.turns ??= doc("turns.json");

export function stateDir() {
  return process.env.LAST_STATE_DIR || path.join(os.homedir(), ".last");
}

function fileOf<T>(target: Doc<T>) {
  return path.join(stateDir(), target.name);
}

function freshState(): SharedState {
  return { ...EMPTY_STATE, epoch: randomUUID() };
}

function parseState(raw: unknown): SharedState {
  const parsed = StoredStateSchema.parse(raw);
  return { ...parsed, epoch: parsed.epoch || randomUUID() };
}

function parseSide(raw: unknown): Side {
  return Object.fromEntries(
    Object.entries(SideFileSchema.parse(raw)).map(([sessionId, items]) => [
      sessionId,
      items.map((item) =>
        item.status === "asking" ? { ...item, status: "failed" as const, text: RESTARTED } : item,
      ),
    ]),
  );
}

async function mtimeOf<T>(target: Doc<T>): Promise<number | null> {
  try {
    return (await stat(fileOf(target))).mtimeMs;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function load<T>(target: Doc<T>, parse: (raw: unknown) => T, empty: () => T) {
  const file = fileOf(target);
  const mtimeMs = await mtimeOf(target);
  if (mtimeMs === null) return { data: empty(), mtimeMs };
  const raw = await readFile(file, "utf8");
  try {
    return { data: parse(JSON.parse(raw)), mtimeMs };
  } catch (error) {
    const aside = `${file}.bad-${Date.now()}`;
    await rename(file, aside).catch(() => undefined);
    console.error("[last:state] unreadable file moved aside", aside, error);
    return { data: empty(), mtimeMs: null };
  }
}

async function current<T>(
  target: Doc<T>,
  parse: (raw: unknown) => T,
  empty: () => T,
  onReload?: (data: T) => void,
): Promise<T> {
  if (target.data && !target.loading && (await mtimeOf(target)) === target.mtimeMs) {
    return target.data;
  }
  target.loading ??= load(target, parse, empty).then(
    (loaded) => {
      const reloaded = target.data !== null;
      target.data = loaded.data;
      target.mtimeMs = loaded.mtimeMs;
      target.loading = null;
      if (reloaded) onReload?.(loaded.data);
      return loaded.data;
    },
    (error: unknown) => {
      target.loading = null;
      throw error;
    },
  );
  return target.loading;
}

function notifyState(state: SharedState) {
  for (const listener of store.listeners) {
    try {
      listener(state);
    } catch {
      continue;
    }
  }
}

const readState = () => current(store.state, parseState, freshState, notifyState);
const readDraftDoc = () => current<Drafts>(store.drafts, DraftsFileSchema.parse, () => ({}));
const readSideDoc = () => current<Side>(store.side, parseSide, () => ({}));
const readCommandDoc = () =>
  current<Commands>(store.commands, CommandsFileSchema.parse, () => ({}));
const readTurnDoc = () => current<Turns>(store.turns, TurnsFileSchema.parse, () => ({}));

async function persist<T>(target: Doc<T>, next: T) {
  const dir = stateDir();
  await mkdir(dir, { mode: 0o700, recursive: true });
  const file = fileOf(target);
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const handle = await open(tmp, "w", 0o600);
  try {
    await handle.writeFile(JSON.stringify(next));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, file);
  const dirHandle = await open(dir, "r").catch(() => null);
  if (dirHandle) {
    await dirHandle.sync().catch(() => undefined);
    await dirHandle.close();
  }
  target.data = next;
  target.mtimeMs = await mtimeOf(target);
}

function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = store.queue.then(task, task);
  store.queue = run.catch(() => undefined);
  return run;
}

export function readSharedState(): Promise<SharedState> {
  return readState();
}

export async function readDrafts(): Promise<Drafts> {
  const cutoff = Date.now() - DRAFT_MAX_AGE_MS;
  return Object.fromEntries(
    Object.entries(await readDraftDoc()).filter(([, draft]) => draft.at > cutoff),
  );
}

export function applyStateOp(op: StateOp): Promise<SharedState> {
  return serial(async () => {
    const base = await readState();
    const reduced = reduceState(base, op, Date.now());
    if (reduced === base) return base;
    const next = { ...reduced, revision: base.revision + 1 };
    await persist(store.state, next);
    notifyState(next);
    return next;
  });
}

export async function readStoredCommands(cwd: string): Promise<StoredCommands | null> {
  return (await readCommandDoc())[cwd] ?? null;
}

export function storeCommands(cwd: string, entry: StoredCommands): Promise<void> {
  return serial(async () => {
    const stored = { ...(await readCommandDoc()) };
    delete stored[cwd];
    stored[cwd] = entry;
    const keys = Object.keys(stored);
    for (const key of keys.slice(0, Math.max(0, keys.length - COMMAND_FOLDERS))) delete stored[key];
    await persist(store.commands, stored);
  });
}

export function readTurns(): Promise<Turns> {
  return readTurnDoc();
}

export function rememberTurn(sessionId: string, turn: StoredTurn): Promise<void> {
  return serial(async () => {
    await persist(store.turns, { ...(await readTurnDoc()), [sessionId]: turn });
  });
}

export function forgetTurn(sessionId: string, pid: number): Promise<void> {
  return serial(async () => {
    const turns = await readTurnDoc();
    if (turns[sessionId]?.pid !== pid) return;
    const rest = { ...turns };
    delete rest[sessionId];
    await persist(store.turns, rest);
  });
}

export function writeDraft(scope: string, text: string): Promise<void> {
  return serial(async () => {
    const drafts = { ...(await readDraftDoc()) };
    if ((drafts[scope]?.text ?? "") === text) return;
    delete drafts[scope];
    if (text) drafts[scope] = { at: Date.now(), text };
    const keys = Object.keys(drafts);
    for (const key of keys.slice(0, Math.max(0, keys.length - DRAFT_LIMIT))) delete drafts[key];
    await persist(store.drafts, drafts);
    for (const listener of store.draftListeners) {
      try {
        listener(scope, text);
      } catch {
        continue;
      }
    }
  });
}

export function subscribeState(listener: (state: SharedState) => void) {
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
  };
}

export function subscribeDrafts(listener: (scope: string, text: string) => void) {
  store.draftListeners.add(listener);
  return () => {
    store.draftListeners.delete(listener);
  };
}

export async function workstreamPrompt(sessionId: string | undefined, workstreamId?: string) {
  const state = await readState();
  const id = workstreamId ?? (sessionId ? state.assignments[sessionId] : undefined);
  const workstream = id ? state.workstreams.find((item) => item.id === id) : undefined;
  if (!workstream || !workstream.notes.trim()) return null;
  return `This session belongs to the workstream "${workstream.name}". Shared notes for the workstream, kept by the user across its sessions:\n\n${workstream.notes.trim()}`;
}

export async function readSide(sessionId: string): Promise<SideQuestion[]> {
  return (await readSideDoc())[sessionId] ?? [];
}

export function updateSide(
  sessionId: string,
  mutate: (items: SideQuestion[]) => SideQuestion[],
): Promise<SideQuestion[]> {
  return serial(async () => {
    const side = { ...(await readSideDoc()) };
    const items = mutate(side[sessionId] ?? []).slice(-SIDE_ITEMS);
    delete side[sessionId];
    side[sessionId] = items;
    const keys = Object.keys(side);
    for (const key of keys.slice(0, Math.max(0, keys.length - SIDE_SESSIONS))) delete side[key];
    await persist(store.side, side);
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
