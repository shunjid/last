import "server-only";

import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";

import type { PeriodStats, UsageStats } from "@/lib/types";

import { classifyUserText, projectsRoot } from "./transcript";

const CONCURRENCY = 8;
const PERIOD_DAYS = { month: 30, today: 1, week: 7 } as const;
const PROMPT_SOURCES = new Set(["typed", "sdk", "queued"]);
const HEADLESS_ENTRYPOINT = "sdk-cli";
const TIMESTAMP = /"timestamp":"([^"]+)"/;

type Usage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
};

type Entry = {
  uuid?: string;
  type?: string;
  timestamp?: string;
  sessionId?: string;
  entrypoint?: string;
  promptSource?: string | null;
  isMeta?: boolean;
  isSidechain?: boolean;
  isCompactSummary?: boolean;
  queueTranscriptOnly?: boolean;
  toolUseResult?: unknown;
  startTime?: number;
  totalCostUSD?: number;
  modelUsage?: Record<string, Record<string, number>>;
  message?: { id?: string; content?: unknown; usage?: Usage };
};

type Counter = { startTime: number; cost: number; usage: number[] };

type FileStats = {
  turns: Array<{ id: string; at: number; session: string }>;
  tokens: Map<string, { at: number; count: number }>;
  costs: Array<{ at: number; usd: number }>;
};

type Cache = {
  files: Map<string, { mtimeMs: number; size: number; stats: FileStats }>;
  inflight: Promise<UsageStats> | null;
};

declare global {
  var __lastStatsCache__: Cache | undefined;
}

const cache: Cache =
  globalThis.__lastStatsCache__ ??
  (globalThis.__lastStatsCache__ = { files: new Map(), inflight: null });

function promptText(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const blocks = content as Array<{ type?: string; text?: string }>;
  const text = blocks.find((block) => block.type === "text")?.text;
  if (text !== undefined) return text;
  return blocks.some((block) => block.type === "image") ? "image" : null;
}

function isPrompt(entry: Entry) {
  if (entry.type !== "user" || entry.isMeta || entry.isSidechain) return false;
  if (entry.isCompactSummary || entry.queueTranscriptOnly) return false;
  if (entry.toolUseResult !== undefined || entry.entrypoint === HEADLESS_ENTRYPOINT) return false;
  if (!PROMPT_SOURCES.has(entry.promptSource ?? "")) return false;
  const text = promptText(entry.message?.content);
  return text !== null && classifyUserText(text).kind === "content";
}

function addCost(counters: Counter[], entry: Entry): number {
  const next: Counter = {
    cost: entry.totalCostUSD ?? 0,
    startTime: entry.startTime ?? 0,
    usage: Object.entries(entry.modelUsage ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, model]) => (model.outputTokens ?? 0) + (model.cacheReadInputTokens ?? 0)),
  };
  const total = next.usage.reduce((sum, value) => sum + value, 0);
  const covers = (counter: Counter) =>
    counter.cost <= next.cost && counter.usage.reduce((sum, value) => sum + value, 0) <= total;
  const previous =
    counters.find((counter) => counter.startTime === next.startTime) ??
    counters.filter(covers).sort((a, b) => b.cost - a.cost)[0];
  if (!previous) {
    counters.push(next);
    return next.cost;
  }
  const delta = Math.max(0, next.cost - previous.cost);
  previous.startTime = next.startTime;
  if (next.cost >= previous.cost) {
    previous.cost = next.cost;
    previous.usage = next.usage;
  }
  return delta;
}

async function parseFile(file: string): Promise<FileStats> {
  const stats: FileStats = { costs: [], tokens: new Map(), turns: [] };
  const counters: Counter[] = [];
  let lastAt = 0;
  const lines = createInterface({ crlfDelay: Infinity, input: createReadStream(file) });
  for await (const line of lines) {
    const seen = TIMESTAMP.exec(line);
    const wanted =
      line.includes('"type":"user"') ||
      line.includes('"usage":') ||
      line.includes('"type":"cost-state"');
    if (!wanted) {
      if (seen) lastAt = Date.parse(seen[1]) || lastAt;
      continue;
    }
    let entry: Entry;
    try {
      entry = JSON.parse(line) as Entry;
    } catch {
      continue;
    }
    if (entry.type === "cost-state") {
      const usd = addCost(counters, entry);
      if (usd > 0) stats.costs.push({ at: lastAt, usd });
      continue;
    }
    const at = entry.timestamp ? Date.parse(entry.timestamp) : Number.NaN;
    if (Number.isNaN(at)) continue;
    lastAt = at;
    if (isPrompt(entry)) {
      stats.turns.push({
        at,
        id: entry.uuid ?? `${file}:${at}`,
        session: entry.sessionId ?? file,
      });
    }
    const usage = entry.type === "assistant" ? entry.message?.usage : undefined;
    if (usage) {
      const id = entry.message?.id ?? entry.uuid ?? `${file}:${at}`;
      const count =
        (usage.input_tokens ?? 0) +
        (usage.output_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0);
      stats.tokens.set(id, { at, count: Math.max(count, stats.tokens.get(id)?.count ?? 0) });
    }
  }
  return stats;
}

async function transcriptFiles(): Promise<string[]> {
  const root = projectsRoot();
  try {
    const names = await readdir(root, { recursive: true });
    return names.filter((name) => name.endsWith(".jsonl")).map((name) => path.join(root, name));
  } catch {
    return [];
  }
}

async function readFileStats(file: string, since: number): Promise<FileStats | null> {
  try {
    const info = await stat(file);
    if (info.mtimeMs < since) return null;
    const cached = cache.files.get(file);
    if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached.stats;
    const stats = await parseFile(file);
    cache.files.set(file, { mtimeMs: info.mtimeMs, size: info.size, stats });
    return stats;
  } catch {
    return null;
  }
}

function startOfDay(daysAgo: number) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return date.getTime();
}

function summarize(files: FileStats[], since: number): PeriodStats {
  const turns = new Set<string>();
  const sessions = new Set<string>();
  const tokens = new Map<string, number>();
  let costUsd = 0;
  for (const file of files) {
    for (const turn of file.turns) {
      if (turn.at < since) continue;
      turns.add(turn.id);
      sessions.add(turn.session);
    }
    for (const [id, message] of file.tokens) {
      if (message.at >= since) tokens.set(id, Math.max(message.count, tokens.get(id) ?? 0));
    }
    for (const cost of file.costs) if (cost.at >= since) costUsd += cost.usd;
  }
  let total = 0;
  for (const count of tokens.values()) total += count;
  return { costUsd, sessions: sessions.size, tokens: total, turns: turns.size };
}

async function scan(): Promise<UsageStats> {
  const since = startOfDay(PERIOD_DAYS.month - 1);
  const queue = await transcriptFiles();
  const results: FileStats[] = [];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let file = queue.pop(); file; file = queue.pop()) {
        const stats = await readFileStats(file, since);
        if (stats) results.push(stats);
      }
    }),
  );
  return {
    month: summarize(results, since),
    today: summarize(results, startOfDay(PERIOD_DAYS.today - 1)),
    week: summarize(results, startOfDay(PERIOD_DAYS.week - 1)),
  };
}

export function usageStats(): Promise<UsageStats> {
  cache.inflight ??= scan().finally(() => {
    cache.inflight = null;
  });
  return cache.inflight;
}
