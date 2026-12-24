import "server-only";

import { spawn } from "node:child_process";

import type { SpawnOptions } from "@anthropic-ai/claude-agent-sdk";

export function spawnTurnProcess({ args, command, cwd, env, signal }: SpawnOptions) {
  return spawn(command, args, {
    cwd,
    env: env as NodeJS.ProcessEnv,
    signal,
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });
}
