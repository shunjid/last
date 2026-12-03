"use client";

import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import { useEffect, useLayoutEffect, useRef } from "react";

import { type AgentState, agentState, useAgentThread, useNow } from "@/client/agents";
import { useBackClose } from "@/client/back";
import { tokens } from "@/lib/format";
import type { AgentSummary, ThreadItem } from "@/lib/types";

import styles from "./agent-drawer.module.css";
import { IconSubAgent, IconXmark } from "./icons";
import { Markdown } from "./markdown";
import { renderItem } from "./thread-view";

const PIN_SLACK = 48;

function promptOf(items: ThreadItem[]): { prompt: string | null; rest: ThreadItem[] } {
  const first = items[0];
  if (first?.type !== "turn" || first.turn.role !== "user") return { prompt: null, rest: items };
  const prompt = first.turn.blocks
    .flatMap((block) => (block.kind === "text" ? [block.text] : []))
    .join("\n\n");
  return { prompt: prompt || null, rest: items.slice(1) };
}

function stateLabel(state: AgentState) {
  if (state === "running") return "running";
  return state === "stopped" ? "stopped" : "finished";
}

export function AgentDrawer({
  active,
  agentId,
  agents,
  onClose,
  onSelect,
  sessionId,
}: {
  active: boolean;
  agentId: string;
  agents: AgentSummary[];
  onClose: () => void;
  onSelect: (agentId: string) => void;
  sessionId: string;
}) {
  const summary = agents.find((agent) => agent.id === agentId) ?? null;
  const now = useNow(
    agents.some((agent) => !agent.finished),
    5_000,
  );
  const { error, missing, reload, thread } = useAgentThread(
    sessionId,
    agentId,
    summary?.updatedAt ?? 0,
  );
  const bodyRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const tabs = [...agents].sort((a, b) => a.depth - b.depth);

  useBackClose(true, onClose);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("[role='dialog'], [role='search'], [role='presentation']")) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    pinnedRef.current = true;
  }, [agentId]);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body && pinnedRef.current) body.scrollTop = body.scrollHeight;
  }, [thread]);

  const state = summary ? agentState(summary, active, now) : null;
  const { prompt, rest } = thread ? promptOf(thread.items) : { prompt: null, rest: [] };
  const kind = summary
    ? [summary.agentType, summary.model?.replace(/^claude-/, "")].filter(Boolean).join(" · ")
    : "";
  const stats = summary
    ? [
        kind,
        state ? stateLabel(state) : "",
        `${summary.toolCount} tool${summary.toolCount === 1 ? "" : "s"}`,
        summary.tokens > 0 ? `${tokens(summary.tokens)} tok` : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <aside aria-label="Sub-agent transcript" className={styles.root}>
      <header className={styles.head}>
        <span className={`${styles.glyph} ${state === "running" ? styles.live : ""}`}>
          <IconSubAgent fontSize="small" />
        </span>
        <div className={styles.titles}>
          <span className={styles.title}>{summary?.description ?? "Sub-agent"}</span>
          <span className={styles.stats}>{stats}</span>
        </div>
        <Tooltip title="Close (Esc)">
          <IconButton
            aria-label="Close agent transcript"
            className={styles.close}
            onClick={onClose}
          >
            <IconXmark fontSize="small" />
          </IconButton>
        </Tooltip>
      </header>

      {tabs.length > 1 && (
        <div aria-label="Agents" className={styles.tabs} role="tablist">
          {tabs.map((agent) => {
            const tabState = agentState(agent, active, now);
            return (
              <button
                aria-selected={agent.id === agentId}
                className={`${styles.tab} ${agent.id === agentId ? styles.on : ""}`}
                key={agent.id}
                onClick={() => onSelect(agent.id)}
                role="tab"
                type="button"
              >
                <span
                  className={`${styles.dot} ${tabState === "running" ? styles.running : ""} ${tabState === "stopped" ? styles.stopped : ""}`}
                />
                <span className={styles.tabLabel}>{agent.description}</span>
              </button>
            );
          })}
        </div>
      )}

      <div
        className={styles.body}
        onScroll={(event) => {
          const node = event.currentTarget;
          pinnedRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < PIN_SLACK;
        }}
        ref={bodyRef}
      >
        {missing ? (
          <p className={styles.empty}>Transcript no longer on disk.</p>
        ) : error && !thread ? (
          <div className={styles.error} role="alert">
            <span>{error}</span>
            <Button onClick={reload} size="small">
              Retry
            </Button>
          </div>
        ) : !thread ? (
          <p className={styles.empty} role="status">
            <CircularProgress color="inherit" size={14} /> Loading transcript…
          </p>
        ) : (
          <>
            {thread.truncated && (
              <p className={styles.empty}>Showing the end of a long transcript.</p>
            )}
            {prompt && (
              <details className={styles.prompt}>
                <summary>Prompt from orchestrator</summary>
                <Markdown text={prompt} />
              </details>
            )}
            {rest.map(renderItem)}
            {rest.length === 0 && state === "running" && (
              <p className={styles.empty}>Waiting for the first step…</p>
            )}
          </>
        )}
      </div>

      <p className={styles.foot}>Read-only · sub-agent transcript</p>
    </aside>
  );
}
