import type { CommandChoice } from "@/lib/types";

export const LAST_COMMANDS: CommandChoice[] = [
  {
    aliases: [],
    argumentHint: "<question>",
    description:
      "Ask a side question while a turn you started in LAST is running. Nothing is saved.",
    name: "btw",
    source: "last",
  },
];

export type CommandMatch = { command: CommandChoice; positions: number[] };

type Hit = { positions: number[]; score: number; tier: number };

const TOKEN = /^\/(\S*)$/;
const SEPARATORS = new Set(["-", "_", ":", "/", ".", " "]);
const MATCH = 16;
const BOUNDARY = 8;
const FIRST = 2;
const CONSECUTIVE = 4;
const GAP_START = -3;
const GAP_EXTEND = -1;
const ALIAS = -1;
const NONE = Number.NEGATIVE_INFINITY;

export function commandQuery(value: string): string | null {
  const match = TOKEN.exec(value);
  return match ? match[1].toLowerCase() : null;
}

function fuzzy(text: string, query: string): Omit<Hit, "tier"> | null {
  const n = text.length;
  const m = query.length;
  let found = 0;
  for (let i = 0; i < n && found < m; i++) if (text[i] === query[found]) found++;
  if (found < m) return null;

  const bonus = Array.from({ length: n }, (_, i) =>
    i === 0 || SEPARATORS.has(text[i - 1]) ? BOUNDARY : 0,
  );
  const scores: number[][] = [];
  const runs: number[][] = [];
  const links: number[][] = [];
  for (let j = 0; j < m; j++) {
    const score = new Array<number>(n).fill(NONE);
    const run = new Array<number>(n).fill(0);
    const link = new Array<number>(n).fill(-1);
    const before = scores[j - 1];
    const beforeRun = runs[j - 1];
    let gap = NONE;
    let gapFrom = -1;
    for (let i = j; i < n; i++) {
      if (j > 0 && i >= 2 && before[i - 2] + GAP_START >= gap + GAP_EXTEND) {
        gap = before[i - 2] + GAP_START;
        gapFrom = i - 2;
      } else if (j > 0) {
        gap += GAP_EXTEND;
      }
      if (text[i] !== query[j]) continue;
      if (j === 0) {
        score[i] = MATCH + bonus[i] * FIRST;
        run[i] = bonus[i];
        continue;
      }
      const joined = before[i - 1] + MATCH + Math.max(beforeRun[i - 1], CONSECUTIVE, bonus[i]);
      const jumped = gap + MATCH + bonus[i];
      if (joined === NONE && jumped === NONE) continue;
      if (joined >= jumped) {
        score[i] = joined;
        run[i] = Math.max(beforeRun[i - 1], bonus[i]);
        link[i] = i - 1;
      } else {
        score[i] = jumped;
        run[i] = bonus[i];
        link[i] = gapFrom;
      }
    }
    scores.push(score);
    runs.push(run);
    links.push(link);
  }

  let end = -1;
  for (let i = m - 1; i < n; i++) if (end < 0 || scores[m - 1][i] > scores[m - 1][end]) end = i;
  if (end < 0 || scores[m - 1][end] === NONE) return null;
  const positions = new Array<number>(m);
  for (let j = m - 1, i = end; j >= 0; j--) {
    positions[j] = i;
    i = links[j][i];
  }
  return { positions, score: scores[m - 1][end] };
}

function hit(command: CommandChoice, query: string): Hit | null {
  const byName = fuzzy(command.name.toLowerCase(), query);
  let best: Hit | null = byName ? { ...byName, tier: 0 } : null;
  for (const alias of command.aliases) {
    const byAlias = fuzzy(alias.toLowerCase(), query);
    if (byAlias && (!best || byAlias.score + ALIAS > best.score)) {
      best = { positions: [], score: byAlias.score + ALIAS, tier: 0 };
    }
  }
  if (best) return best;
  if (command.description.toLowerCase().includes(query))
    return { positions: [], score: 0, tier: 1 };
  return null;
}

function namespaced(command: CommandChoice) {
  return Number(command.name.includes(":"));
}

export function matchCommands(commands: CommandChoice[], query: string): CommandMatch[] {
  if (!query) {
    return [...commands]
      .sort((a, b) => namespaced(a) - namespaced(b) || a.name.localeCompare(b.name))
      .map((command) => ({ command, positions: [] }));
  }
  return commands
    .flatMap((command) => {
      const found = hit(command, query);
      return found ? [{ command, ...found }] : [];
    })
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        b.score - a.score ||
        a.command.name.length - b.command.name.length ||
        namespaced(a.command) - namespaced(b.command) ||
        a.command.name.localeCompare(b.command.name),
    )
    .map(({ command, positions }) => ({ command, positions }));
}

export function isExactCommand(command: CommandChoice | undefined, query: string): boolean {
  if (!command) return false;
  const typed = query.toLowerCase();
  return (
    command.name.toLowerCase() === typed ||
    command.aliases.some((alias) => alias.toLowerCase() === typed)
  );
}
