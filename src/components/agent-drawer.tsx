"use client";

import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";

import { type AgentState, agentState, useAgentThread, useNow } from "@/client/agents";
import { useBackClose } from "@/client/back";
import { dispatch, useSharedState } from "@/client/shared-state";
import { COMPACT_QUERY, useMediaQuery } from "@/client/use-media-query";
import { duration, tokens } from "@/lib/format";
import { AGENT_RAIL_MAX, AGENT_RAIL_MIN } from "@/lib/shared-state";
import type { AgentSummary, ThreadItem } from "@/lib/types";

import styles from "./agent-drawer.module.css";
import { IconArrowRight, IconOpenInFull, IconSubAgent, IconXmark } from "./icons";
import { Markdown } from "./markdown";
import { renderItem } from "./thread-view";

const PIN_SLACK = 48;
const DEFAULT_RAIL = 50;
const WIDE_RAIL = 80;

type Mode = "tree" | "timeline";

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

function ordered(agents: AgentSummary[]): Array<{ agent: AgentSummary; level: number }> {
  const ids = new Set(agents.map((agent) => agent.id));
  const children = new Map<string | null, AgentSummary[]>();
  for (const agent of agents) {
    const parent = agent.parentId && ids.has(agent.parentId) ? agent.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), agent]);
  }
  const out: Array<{ agent: AgentSummary; level: number }> = [];
  const walk = (parent: string | null, level: number) => {
    const list = [...(children.get(parent) ?? [])].sort(
      (a, b) => (a.startedAt ?? a.updatedAt) - (b.startedAt ?? b.updatedAt),
    );
    for (const agent of list) {
      out.push({ agent, level });
      walk(agent.id, level + 1);
    }
  };
  walk(null, 0);
  return out;
}

function endOf(agent: AgentSummary, state: AgentState, now: number) {
  return state === "running" ? now : (agent.lastAt ?? agent.updatedAt);
}

function Dot({ state }: { state: AgentState }) {
  return (
    <span
      aria-hidden
      className={`${styles.dot} ${state === "running" ? styles.running : ""} ${state === "stopped" ? styles.stopped : ""}`}
    />
  );
}

function Overview({
  active,
  agents,
  mode,
  now,
  onSelect,
}: {
  active: boolean;
  agents: AgentSummary[];
  mode: Mode;
  now: number;
  onSelect: (agentId: string) => void;
}) {
  const rows = ordered(agents);
  if (rows.length === 0) return <p className={styles.empty}>No sub-agents in this session.</p>;

  if (mode === "tree") {
    return (
      <div className={styles.tree} role="list">
        {rows.map(({ agent, level }) => {
          const state = agentState(agent, active, now);
          const kind = [agent.agentType, agent.model?.replace(/^claude-/, "")]
            .filter(Boolean)
            .join(" · ");
          return (
            <button
              className={styles.node}
              key={agent.id}
              onClick={() => onSelect(agent.id)}
              role="listitem"
              style={{ marginLeft: level * 16 }}
              type="button"
            >
              <Dot state={state} />
              <span className={styles.nodeName}>{agent.description}</span>
              <span className={styles.nodeTime}>
                {state === "running" && agent.startedAt !== null
                  ? duration(now - agent.startedAt)
                  : stateLabel(state)}
              </span>
              <span className={styles.nodeMeta}>
                {[
                  kind,
                  `${agent.toolCount} tool${agent.toolCount === 1 ? "" : "s"}`,
                  agent.tokens > 0 ? `${tokens(agent.tokens)} tok` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {state === "running" && agent.lastAction && (
                <span className={styles.nodeAction}>↳ {agent.lastAction}</span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  const starts = rows.map(({ agent }) => agent.startedAt ?? agent.updatedAt);
  const t0 = Math.min(...starts);
  const live = rows.some(({ agent }) => agentState(agent, active, now) === "running");
  const t1 = Math.max(
    ...rows.map(({ agent }) => endOf(agent, agentState(agent, active, now), now)),
    live ? now : t0,
  );
  const span = Math.max(1, t1 - t0);
  return (
    <div className={styles.timeline}>
      <div className={styles.axis}>
        <span />
        <span className={styles.axisTrack}>
          <span>{live ? `−${duration(span)}` : "start"}</span>
          <span>{live ? "now" : `+${duration(span)}`}</span>
        </span>
      </div>
      {rows.map(({ agent, level }) => {
        const state = agentState(agent, active, now);
        const start = agent.startedAt ?? agent.updatedAt;
        const left = ((start - t0) / span) * 100;
        const width = Math.max(1.5, ((endOf(agent, state, now) - start) / span) * 100);
        return (
          <button
            className={styles.lane}
            key={agent.id}
            onClick={() => onSelect(agent.id)}
            title={`${agent.description} · ${stateLabel(state)}`}
            type="button"
          >
            <span className={styles.laneName} style={{ paddingLeft: level * 10 }}>
              {level > 0 ? "↳ " : ""}
              {agent.description}
            </span>
            <span className={styles.laneTrack}>
              <span
                className={`${styles.bar} ${state === "running" ? styles.barLive : ""} ${state === "stopped" ? styles.barStopped : ""}`}
                style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }}
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Transcript({
  agentId,
  sessionId,
  state,
  updatedAt,
}: {
  agentId: string;
  sessionId: string;
  state: AgentState | null;
  updatedAt: number;
}) {
  const { error, missing, reload, thread } = useAgentThread(sessionId, agentId, updatedAt);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const { prompt, rest } = thread ? promptOf(thread.items) : { prompt: null, rest: [] };

  useEffect(() => {
    pinnedRef.current = true;
  }, [agentId]);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body && pinnedRef.current) body.scrollTop = body.scrollHeight;
  }, [thread]);

  return (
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
  );
}

export function AgentDrawer({
  active,
  agentId,
  agents,
  onBack,
  onClose,
  onSelect,
  sessionId,
}: {
  active: boolean;
  agentId: string | null;
  agents: AgentSummary[];
  onBack: () => void;
  onClose: () => void;
  onSelect: (agentId: string) => void;
  sessionId: string;
}) {
  const summary = agentId ? (agents.find((agent) => agent.id === agentId) ?? null) : null;
  const now = useNow(
    agents.some((agent) => !agent.finished),
    agentId ? 5_000 : 1_000,
  );
  const compact = useMediaQuery(COMPACT_QUERY);
  const saved = useSharedState().prefs.agentRail;
  const [dragPct, setDragPct] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("tree");
  const rootRef = useRef<HTMLElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const pct = dragPct ?? saved;

  useBackClose(true, agentId ? onBack : onClose);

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
    chipsRef.current
      ?.querySelector<HTMLElement>("[aria-selected='true']")
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [agentId]);

  function saveWidth(next: number) {
    const clamped = Math.round(Math.min(AGENT_RAIL_MAX, Math.max(AGENT_RAIL_MIN, next)));
    setDragPct(null);
    if (clamped !== saved) void dispatch({ op: "prefs", prefs: { agentRail: clamped } });
  }

  function startResize(event: PointerEvent<HTMLDivElement>) {
    const pane = rootRef.current?.parentElement;
    if (!pane) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    let latest = pct;
    const move = (moveEvent: globalThis.PointerEvent) => {
      const rect = pane.getBoundingClientRect();
      latest = Math.min(
        AGENT_RAIL_MAX,
        Math.max(AGENT_RAIL_MIN, ((rect.right - moveEvent.clientX) / rect.width) * 100),
      );
      setDragPct(latest);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      saveWidth(latest);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }

  const state = summary ? agentState(summary, active, now) : null;
  const running = agents.filter((agent) => agentState(agent, active, now) === "running").length;
  const totalTokens = agents.reduce((sum, agent) => sum + agent.tokens, 0);
  const stats = summary
    ? [
        [summary.agentType, summary.model?.replace(/^claude-/, "")].filter(Boolean).join(" · "),
        `${summary.toolCount} tool${summary.toolCount === 1 ? "" : "s"}`,
        summary.tokens > 0 ? `${tokens(summary.tokens)} tok` : "",
        state === "running" && summary.startedAt !== null
          ? `running ${duration(now - summary.startedAt)}`
          : state
            ? stateLabel(state)
            : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <aside
      aria-label="Sub-agents"
      className={styles.root}
      ref={rootRef}
      style={compact ? undefined : { width: `${pct}%` }}
    >
      {!compact && (
        <div
          aria-label="Resize the agents panel"
          aria-orientation="vertical"
          aria-valuemax={AGENT_RAIL_MAX}
          aria-valuemin={AGENT_RAIL_MIN}
          aria-valuenow={Math.round(pct)}
          className={`${styles.resizer} ${dragPct !== null ? styles.dragging : ""}`}
          onDoubleClick={() => saveWidth(DEFAULT_RAIL)}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") saveWidth(pct + 5);
            if (event.key === "ArrowRight") saveWidth(pct - 5);
          }}
          onPointerDown={startResize}
          role="separator"
          tabIndex={0}
          title="Drag to resize. Double-click for half the screen"
        />
      )}

      <header className={styles.head}>
        {agentId ? (
          <button className={styles.back} onClick={onBack} type="button">
            <IconArrowRight className={styles.backIcon} />
            All agents
          </button>
        ) : (
          <>
            <span className={`${styles.glyph} ${running > 0 ? styles.live : ""}`}>
              <IconSubAgent fontSize="small" />
            </span>
            <div className={styles.titles}>
              <span className={styles.title}>Sub-agents</span>
              <span className={styles.stats}>
                {agents.length} agent{agents.length === 1 ? "" : "s"} · {running} running
                {totalTokens > 0 ? ` · ${tokens(totalTokens)} tok` : ""}
              </span>
            </div>
          </>
        )}
        {agentId && <span className={styles.spacer} />}
        {!agentId && (
          <div aria-label="View" className={styles.seg} role="tablist">
            <button
              aria-selected={mode === "tree"}
              className={mode === "tree" ? styles.segOn : undefined}
              onClick={() => setMode("tree")}
              role="tab"
              type="button"
            >
              Tree
            </button>
            <button
              aria-selected={mode === "timeline"}
              className={mode === "timeline" ? styles.segOn : undefined}
              onClick={() => setMode("timeline")}
              role="tab"
              type="button"
            >
              Timeline
            </button>
          </div>
        )}
        {!compact && (
          <Tooltip title={pct > 70 ? "Back to half the screen" : "Widen"}>
            <IconButton
              aria-label={pct > 70 ? "Narrow the agents panel" : "Widen the agents panel"}
              className={styles.close}
              onClick={() => saveWidth(pct > 70 ? DEFAULT_RAIL : WIDE_RAIL)}
            >
              <IconOpenInFull fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title="Close (Esc)">
          <IconButton
            aria-label="Close the agents panel"
            className={styles.close}
            onClick={onClose}
          >
            <IconXmark fontSize="small" />
          </IconButton>
        </Tooltip>
      </header>

      {!agentId ? (
        <div className={styles.body}>
          <Overview active={active} agents={agents} mode={mode} now={now} onSelect={onSelect} />
        </div>
      ) : (
        <>
          {agents.length > 1 && (
            <div aria-label="Agents" className={styles.tabs} ref={chipsRef} role="tablist">
              {ordered(agents).map(({ agent, level }) => (
                <button
                  aria-selected={agent.id === agentId}
                  className={`${styles.tab} ${agent.id === agentId ? styles.on : ""}`}
                  key={agent.id}
                  onClick={() => onSelect(agent.id)}
                  role="tab"
                  title={[agent.agentType, agent.model].filter(Boolean).join(" · ")}
                  type="button"
                >
                  <Dot state={agentState(agent, active, now)} />
                  <span className={styles.tabLabel}>
                    {level > 0 ? "↳ " : ""}
                    {agent.description}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className={styles.agentHead}>
            <span className={`${styles.glyph} ${state === "running" ? styles.live : ""}`}>
              <IconSubAgent fontSize="small" />
            </span>
            <div className={styles.titles}>
              <span className={styles.title}>{summary?.description ?? "Sub-agent"}</span>
              <span className={styles.stats}>{stats}</span>
            </div>
          </div>
          <Transcript
            agentId={agentId}
            sessionId={sessionId}
            state={state}
            updatedAt={summary?.updatedAt ?? 0}
          />
        </>
      )}

      <p className={styles.foot}>Read-only · sub-agent transcripts</p>
    </aside>
  );
}
