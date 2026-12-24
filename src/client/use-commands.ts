"use client";

import { useEffect, useState } from "react";

import type { CommandChoice } from "@/lib/types";

import { getCommands } from "./api";
import { LAST_COMMANDS } from "./commands";

const RETRY_MS = 5_000;

const loaded = new Map<string, CommandChoice[]>();

export type CommandStatus = "failed" | "loading" | "ready";

type Outcome = { cwd: string; failedAt: number | null };

export function useCommands(
  cwd: string,
  wanted: boolean,
  open: boolean,
): { commands: CommandChoice[]; status: CommandStatus } {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const cached = loaded.get(cwd);
  const failedAt = outcome?.cwd === cwd ? outcome.failedAt : null;
  const active = !cached && wanted && (failedAt === null || open);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const wait = failedAt === null ? 0 : Math.max(0, failedAt + RETRY_MS - Date.now());
    const timer = setTimeout(() => {
      getCommands(cwd, controller.signal)
        .then((payload) => {
          loaded.set(cwd, [...LAST_COMMANDS, ...payload.commands]);
          if (!controller.signal.aborted) setOutcome({ cwd, failedAt: null });
        })
        .catch(() => {
          if (!controller.signal.aborted) setOutcome({ cwd, failedAt: Date.now() });
        });
    }, wait);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, cwd, failedAt]);

  if (cached) return { commands: cached, status: "ready" };
  return { commands: LAST_COMMANDS, status: failedAt === null ? "loading" : "failed" };
}
