import "server-only";

import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

import type { SpawnOptions } from "@anthropic-ai/claude-agent-sdk";

import type { ServerRun } from "@/lib/types";

import { announceRun, serverRun } from "./run-watch";
import { forgetTurn, readTurns, type StoredTurn } from "./state";

const execFileAsync = promisify(execFile);

const CHECK_MS = 2_000;
const START_SLACK_MS = 60_000;
const KILL_AFTER_MS = 5_000;

type Orphan = { pid: number; run: ServerRun };

type Watch = {
  busy: boolean;
  orphans: Map<string, Orphan>;
  ready: Promise<void> | null;
  timer: ReturnType<typeof setInterval> | null;
};

type Exit = { started: boolean };

declare global {
  var __lastOrphans__: Watch | undefined;
  var __lastExit__: Exit | undefined;
}

const watch: Watch =
  globalThis.__lastOrphans__ ??
  (globalThis.__lastOrphans__ = { busy: false, orphans: new Map(), ready: null, timer: null });

const exit: Exit = globalThis.__lastExit__ ?? (globalThis.__lastExit__ = watchExit());

function watchExit(): Exit {
  const state = { started: false };
  process.prependListener("exit", () => {
    state.started = true;
  });
  return state;
}

export function spawnTurnProcess({ args, command, cwd, env, signal }: SpawnOptions) {
  const child = spawn(command, args, {
    cwd,
    detached: true,
    env: env as NodeJS.ProcessEnv,
    signal,
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });
  const kill = child.kill.bind(child);
  child.kill = (signal) => !exit.started && kill(signal);
  return child;
}

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function elapsedSeconds(text: string): number | null {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(text);
  if (!match) return null;
  const [, days = "0", hours = "0", minutes, seconds] = match;
  return ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(seconds);
}

async function isTurnProcess(turn: StoredTurn): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync("ps", ["-o", "etime=,command=", "-p", String(turn.pid)]);
    const match = /^(\S+)\s+([\s\S]*)$/.exec(stdout.trim());
    if (!match) return false;
    const elapsed = elapsedSeconds(match[1]);
    if (elapsed === null) return false;
    const startedAt = Date.now() - elapsed * 1_000;
    return (
      match[2].startsWith(turn.command) && Math.abs(startedAt - turn.startedAt) < START_SLACK_MS
    );
  } catch {
    return false;
  }
}

async function scan() {
  const turns = await readTurns();
  const seen = new Set<string>();
  for (const [sessionId, turn] of Object.entries(turns)) {
    if (turn.owner === process.pid) continue;
    seen.add(sessionId);
    const known = watch.orphans.get(sessionId)?.pid === turn.pid;
    if (known ? alive(turn.pid) : alive(turn.pid) && (await isTurnProcess(turn))) {
      if (known) continue;
      watch.orphans.set(sessionId, {
        pid: turn.pid,
        run: {
          asks: [],
          mode: turn.mode,
          questionAsks: [],
          startedAt: turn.startedAt,
          streamId: turn.streamId,
        },
      });
      announceRun(sessionId);
      continue;
    }
    await forgetTurn(sessionId, turn.pid);
    if (watch.orphans.delete(sessionId)) announceRun(sessionId);
  }
  for (const sessionId of [...watch.orphans.keys()]) {
    if (seen.has(sessionId)) continue;
    watch.orphans.delete(sessionId);
    announceRun(sessionId);
  }
}

async function tick() {
  if (watch.busy) return;
  watch.busy = true;
  try {
    await scan();
  } catch (error) {
    console.error("[last:turns]", error);
  } finally {
    watch.busy = false;
  }
}

export function watchOrphans(): Promise<void> {
  if (!watch.ready) {
    watch.ready = tick();
    watch.timer = setInterval(() => void tick(), CHECK_MS);
    watch.timer.unref?.();
  }
  return watch.ready;
}

export function orphanRun(sessionId: string): ServerRun | null {
  return watch.orphans.get(sessionId)?.run ?? null;
}

export function currentRun(sessionId: string): ServerRun | null {
  return serverRun(sessionId) ?? orphanRun(sessionId);
}

function orphanFor(streamId: string, sessionId?: string): Orphan | null {
  for (const [id, orphan] of watch.orphans) {
    if (orphan.run.streamId !== streamId) continue;
    if (sessionId && sessionId !== id) return null;
    return orphan;
  }
  return null;
}

export function isOrphanStream(streamId: string, sessionId?: string): boolean {
  return orphanFor(streamId, sessionId) !== null;
}

function killOrphan(streamId: string, pid: number) {
  if (orphanFor(streamId)?.pid !== pid || !alive(pid)) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    console.error("[last:turns]", error);
  }
}

export function stopOrphan(streamId: string, sessionId?: string): boolean {
  const orphan = orphanFor(streamId, sessionId);
  if (!orphan || !alive(orphan.pid)) return false;
  try {
    process.kill(orphan.pid, "SIGINT");
    setTimeout(() => killOrphan(streamId, orphan.pid), KILL_AFTER_MS).unref?.();
    return true;
  } catch {
    return false;
  }
}
