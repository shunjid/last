import "server-only";

import { open, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import { toolDisplayName, toolSummary } from "@/lib/tools";
import type { AgentSummary, AgentThread } from "@/lib/types";

import { feedLine, findTranscriptFile, ThreadBuilder } from "./transcript";

const META = /^agent-([A-Za-z0-9_-]{1,64})\.meta\.json$/;
const AGENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const READ_BYTES = 4 * 1024 * 1024;
const MAX_THREAD_BYTES = 16 * 1024 * 1024;
const MAX_ACTION = 160;

type Tally = {
  carry: string;
  ino: number;
  lastAt: number | null;
  lastAction: string | null;
  messages: Map<string, number>;
  model: string | null;
  offset: number;
  startedAt: number | null;
  tokens: number;
  tools: Set<string>;
};

type Meta = {
  agentType?: unknown;
  description?: unknown;
  finished?: unknown;
  model?: unknown;
  parentAgentId?: unknown;
  spawnDepth?: unknown;
  stoppedByUser?: unknown;
  toolUseId?: unknown;
};

type Store = {
  dirs: Map<string, string>;
  inflight: Map<string, Promise<AgentSummary[]>>;
  tallies: Map<string, Tally>;
};

declare global {
  var __lastSubagents__: Store | undefined;
}

const store: Store =
  globalThis.__lastSubagents__ ??
  (globalThis.__lastSubagents__ = { dirs: new Map(), inflight: new Map(), tallies: new Map() });

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function clip(value: string) {
  const line = value.split("\n").find((part) => part.trim()) ?? "";
  return line.length > MAX_ACTION ? `${line.slice(0, MAX_ACTION - 1)}…` : line;
}

async function agentsDir(sessionId: string): Promise<string | null> {
  const known = store.dirs.get(sessionId);
  if (known) return known;
  const file = await findTranscriptFile(sessionId);
  if (!file) return null;
  const dir = path.join(path.dirname(file), sessionId, "subagents");
  store.dirs.set(sessionId, dir);
  return dir;
}

function freshTally(ino: number): Tally {
  return {
    carry: "",
    ino,
    lastAt: null,
    lastAction: null,
    messages: new Map(),
    model: null,
    offset: 0,
    startedAt: null,
    tokens: 0,
    tools: new Set(),
  };
}

function absorb(tally: Tally, line: string) {
  if (!line.trim()) return;
  let entry: {
    timestamp?: string;
    type?: string;
    message?: {
      content?: unknown;
      id?: string;
      model?: string;
      usage?: { output_tokens?: number };
    };
  };
  try {
    entry = JSON.parse(line);
  } catch {
    return;
  }
  const at = entry.timestamp ? Date.parse(entry.timestamp) : Number.NaN;
  if (!Number.isNaN(at)) {
    if (tally.startedAt === null) tally.startedAt = at;
    tally.lastAt = at;
  }
  if (entry.type !== "assistant" || !entry.message) return;
  const message = entry.message;
  if (message.model && !message.model.startsWith("<")) tally.model = message.model;

  const output = message.usage?.output_tokens;
  if (message.id && typeof output === "number") {
    const before = tally.messages.get(message.id) ?? 0;
    if (output > before) {
      tally.tokens += output - before;
      tally.messages.set(message.id, output);
    }
  }

  if (!Array.isArray(message.content)) return;
  for (const block of message.content as Array<Record<string, unknown>>) {
    if (block?.type === "tool_use") {
      const name = String(block.name ?? "tool");
      if (typeof block.id === "string") tally.tools.add(block.id);
      tally.lastAction = clip(`${toolDisplayName(name)} ${toolSummary(name, block.input)}`.trim());
    } else if (block?.type === "text" && typeof block.text === "string" && block.text.trim()) {
      tally.lastAction = clip(block.text);
    }
  }
}

async function tallyFile(file: string): Promise<{ tally: Tally; mtimeMs: number } | null> {
  let info;
  try {
    info = await stat(file);
  } catch {
    return null;
  }
  let tally = store.tallies.get(file);
  if (!tally || tally.ino !== info.ino || info.size < tally.offset) {
    tally = freshTally(info.ino);
    store.tallies.set(file, tally);
  }
  if (info.size > tally.offset) {
    const handle = await open(file, "r");
    try {
      while (tally.offset < info.size) {
        const length = Math.min(READ_BYTES, info.size - tally.offset);
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, tally.offset);
        if (bytesRead <= 0) break;
        tally.offset += bytesRead;
        const chunk = tally.carry + buffer.subarray(0, bytesRead).toString("utf8");
        const lines = chunk.split("\n");
        tally.carry = lines.pop() ?? "";
        for (const line of lines) absorb(tally, line);
      }
    } finally {
      await handle.close();
    }
  }
  return { mtimeMs: info.mtimeMs, tally };
}

async function summarize(dir: string, id: string): Promise<AgentSummary | null> {
  let meta: Meta;
  try {
    meta = JSON.parse(await readFile(path.join(dir, `agent-${id}.meta.json`), "utf8")) as Meta;
  } catch {
    return null;
  }
  const read = await tallyFile(path.join(dir, `agent-${id}.jsonl`));
  const tally = read?.tally;
  return {
    agentType: text(meta.agentType),
    depth: typeof meta.spawnDepth === "number" ? meta.spawnDepth : 1,
    description: text(meta.description) ?? "Sub-agent",
    finished: meta.finished === true || meta.stoppedByUser === true,
    id,
    lastAction: tally?.lastAction ?? null,
    lastAt: tally?.lastAt ?? null,
    model: tally?.model ?? text(meta.model),
    parentId: text(meta.parentAgentId),
    startedAt: tally?.startedAt ?? null,
    stopped: meta.stoppedByUser === true,
    tokens: tally?.tokens ?? 0,
    toolCount: tally?.tools.size ?? 0,
    toolUseId: text(meta.toolUseId),
    updatedAt: read?.mtimeMs ?? 0,
  };
}

async function collect(sessionId: string): Promise<AgentSummary[]> {
  const dir = await agentsDir(sessionId);
  if (!dir) return [];
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const ids = names.flatMap((name) => {
    const match = META.exec(name);
    return match ? [match[1]] : [];
  });
  const summaries = await Promise.all(ids.map((id) => summarize(dir, id)));
  return summaries
    .filter((item): item is AgentSummary => item !== null)
    .sort((a, b) => (a.startedAt ?? a.updatedAt) - (b.startedAt ?? b.updatedAt));
}

export function listAgents(sessionId: string): Promise<AgentSummary[]> {
  const inflight = store.inflight.get(sessionId);
  if (inflight) return inflight;
  const promise = collect(sessionId).finally(() => store.inflight.delete(sessionId));
  store.inflight.set(sessionId, promise);
  return promise;
}

export function isAgentId(value: string) {
  return AGENT_ID.test(value);
}

export async function agentThread(sessionId: string, agentId: string): Promise<AgentThread | null> {
  if (!isAgentId(agentId)) return null;
  const dir = await agentsDir(sessionId);
  if (!dir) return null;
  const summary = await summarize(dir, agentId);
  if (!summary) return null;

  const file = path.join(dir, `agent-${agentId}.jsonl`);
  const builder = new ThreadBuilder();
  let raw = "";
  try {
    const info = await stat(file);
    const start = Math.max(0, info.size - MAX_THREAD_BYTES);
    const handle = await open(file, "r");
    try {
      const buffer = Buffer.alloc(info.size - start);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
      raw = buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
    if (start > 0) {
      builder.markTruncated();
      raw = raw.slice(raw.indexOf("\n") + 1);
    }
  } catch {
    raw = "";
  }
  for (const line of raw.split("\n")) feedLine(builder, line);
  const view = builder.window();
  return { items: view.items, summary, totalTurns: view.totalTurns, truncated: view.truncated };
}
