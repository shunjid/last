import "server-only";

import { query, type SlashCommand } from "@anthropic-ai/claude-agent-sdk";

import type { CommandChoice } from "@/lib/types";
import { settingSourcesFor } from "@/server/settings";
import { readStoredCommands, storeCommands } from "@/server/state";

const TTL_MS = 10 * 60 * 1000;
const FAILURE_TTL_MS = 10 * 1000;
const PROBE_TIMEOUT_MS = 30_000;
const MAX_FOLDERS = 20;

type Entry = {
  at: number;
  commands: CommandChoice[] | null;
  failedAt: number | null;
  inFlight: Promise<CommandChoice[] | null> | null;
};

declare global {
  var __lastCommandCatalog__: Map<string, Entry> | undefined;
}

const catalog: Map<string, Entry> =
  globalThis.__lastCommandCatalog__ ?? (globalThis.__lastCommandCatalog__ = new Map());

export function toChoices(commands: SlashCommand[]): CommandChoice[] {
  const seen = new Set<string>();
  const choices: CommandChoice[] = [];
  for (const command of commands) {
    const name = command.name.trim();
    if (!name || name.startsWith("__") || /\s/.test(name.replace(/ \(MCP\)$/, ""))) continue;
    if (seen.has(name) || /^\(removed\)/i.test(command.description ?? "")) continue;
    seen.add(name);
    choices.push({
      aliases: (command.aliases ?? []).filter((alias) => alias && alias !== name),
      argumentHint: command.argumentHint ?? "",
      description: command.description ?? "",
      name,
      source: command.builtin ? "claude" : "custom",
    });
  }
  return choices.sort((a, b) => a.name.localeCompare(b.name));
}

async function* idlePrompt(): AsyncGenerator<never> {
  await new Promise(() => undefined);
}

async function probe(cwd: string): Promise<CommandChoice[]> {
  const runner = query({
    options: {
      cwd,
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "last" },
      settingSources: await settingSourcesFor(cwd),
      stderr: () => undefined,
    },
    prompt: idlePrompt(),
  });

  const timer = setTimeout(() => runner.close(), PROBE_TIMEOUT_MS);
  try {
    const init = await runner.initializationResult();
    return toChoices(init.commands);
  } finally {
    clearTimeout(timer);
    runner.close();
  }
}

function remember(cwd: string, entry: Entry) {
  catalog.delete(cwd);
  catalog.set(cwd, entry);
  while (catalog.size > MAX_FOLDERS) {
    const oldest = catalog.keys().next().value;
    if (oldest === undefined) break;
    catalog.delete(oldest);
  }
}

function refresh(cwd: string, entry: Entry): Promise<CommandChoice[] | null> {
  entry.inFlight = probe(cwd)
    .then((commands) => {
      const at = Date.now();
      remember(cwd, { at, commands, failedAt: null, inFlight: null });
      storeCommands(cwd, { at, commands }).catch((error: unknown) => {
        console.error("[last:commands]", error);
      });
      return commands;
    })
    .catch((error: unknown) => {
      console.error("[last:commands]", error);
      remember(cwd, { ...entry, failedAt: Date.now(), inFlight: null });
      return entry.commands;
    });
  remember(cwd, entry);
  return entry.inFlight;
}

async function entryFor(cwd: string): Promise<Entry> {
  const known = catalog.get(cwd);
  if (known) return known;
  const stored = await readStoredCommands(cwd).catch(() => null);
  const raced = catalog.get(cwd);
  if (raced) return raced;
  const entry: Entry = {
    at: stored?.at ?? 0,
    commands: stored?.commands ?? null,
    failedAt: null,
    inFlight: null,
  };
  remember(cwd, entry);
  return entry;
}

export async function listCommands(cwd: string): Promise<CommandChoice[] | null> {
  const entry = await entryFor(cwd);
  const cooling = entry.failedAt !== null && Date.now() - entry.failedAt < FAILURE_TTL_MS;
  if (entry.commands) {
    if (!entry.inFlight && !cooling && Date.now() - entry.at >= TTL_MS) void refresh(cwd, entry);
    return entry.commands;
  }
  if (entry.inFlight) return entry.inFlight;
  return cooling ? null : refresh(cwd, entry);
}
