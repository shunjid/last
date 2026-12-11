"use client";

import { agentState, useNow } from "@/client/agents";
import { useKeyboardInset } from "@/client/use-keyboard-inset";
import { COMPACT_QUERY, useMediaQuery } from "@/client/use-media-query";
import { duration } from "@/lib/format";
import type { AgentSummary } from "@/lib/types";

import styles from "./agents-strip.module.css";
import { IconChevronRight } from "./icons";

const MAX_ROWS = 5;

export function AgentsStrip({
  active,
  agents,
  onOpen,
  onOverview,
}: {
  active: boolean;
  agents: AgentSummary[];
  onOpen: (agentId: string) => void;
  onOverview: () => void;
}) {
  const compact = useMediaQuery(COMPACT_QUERY);
  const keyboard = useKeyboardInset() > 0;
  const top = agents.filter((agent) => agent.depth <= 1);
  const now = useNow(top.some((agent) => !agent.finished));
  const running = top.filter((agent) => agentState(agent, active, now) === "running");
  if (running.length === 0 || (compact && keyboard)) return null;

  const done = top.length - running.length;
  const headline = `${running.length} agent${running.length === 1 ? "" : "s"} running`;

  if (compact) {
    const latest = running.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
    return (
      <div className={styles.dock}>
        <button className={styles.compact} onClick={() => onOpen(latest.id)} type="button">
          <span aria-hidden className={styles.pulse} />
          <span className={styles.headline}>{headline}</span>
          <span className={styles.action}>{latest.lastAction ?? latest.description}</span>
          <IconChevronRight className={styles.chevron} fontSize="small" />
        </button>
      </div>
    );
  }

  const shown = running.slice(0, MAX_ROWS);
  return (
    <div className={styles.dock}>
      <div aria-label="Running agents" className={styles.bar} role="group">
        <button className={styles.top} onClick={onOverview} type="button">
          <span aria-hidden className={styles.pulse} />
          <span className={styles.headline}>{headline}</span>
          {done > 0 && <span className={styles.done}>· {done} done</span>}
          <span className={styles.overview}>See all</span>
        </button>
        {shown.map((agent) => (
          <button
            className={styles.row}
            key={agent.id}
            onClick={() => onOpen(agent.id)}
            type="button"
          >
            <span className={styles.name}>{agent.description}</span>
            <span className={styles.action}>{agent.lastAction ?? "Starting…"}</span>
            <span className={styles.meta}>
              {agent.toolCount} tool{agent.toolCount === 1 ? "" : "s"}
              {agent.startedAt !== null ? ` · ${duration(now - agent.startedAt)}` : ""}
            </span>
          </button>
        ))}
        {running.length > shown.length && (
          <span className={styles.more}>+{running.length - shown.length} more</span>
        )}
      </div>
    </div>
  );
}
