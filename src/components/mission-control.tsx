"use client";

import Button from "@mui/material/Button";
import { useMemo, useRef } from "react";

import { agentState, useAgentFeed, useNow } from "@/client/agents";
import { useIsRunning, useWorkstreamGroups } from "@/client/workstreams";
import { PULL_THRESHOLD, usePullRefresh } from "@/client/use-pull-refresh";
import { duration, relativeStamp } from "@/lib/format";
import type { SessionSummary, Workstream } from "@/lib/types";

import { IconPlus, IconRefresh, IconTriangleExclamation } from "./icons";
import styles from "./mission-control.module.css";
import { ViewHeader } from "./view-header";

const MAX_AGENT_FEEDS = 3;
const MAX_LANES = 4;

function reload() {
  window.location.reload();
}

function AgentLanes({ sessionId }: { sessionId: string }) {
  const agents = useAgentFeed(sessionId);
  const now = useNow(agents.some((agent) => !agent.finished));
  const running = agents.filter(
    (agent) => agent.depth <= 1 && agentState(agent, true, now) === "running",
  );
  if (running.length === 0) {
    return <span className={styles.sub}>No sub-agents running</span>;
  }
  return (
    <span className={styles.lanes}>
      {running.slice(0, MAX_LANES).map((agent) => (
        <span className={styles.lane} key={agent.id}>
          <span aria-hidden className={styles.pulse} />
          <span className={styles.laneName}>{agent.description}</span>
          <span className={styles.laneAction}>
            {agent.lastAction ?? "Starting…"}
            {agent.startedAt !== null ? ` · ${duration(now - agent.startedAt)}` : ""}
          </span>
        </span>
      ))}
      {running.length > MAX_LANES && (
        <span className={styles.sub}>+{running.length - MAX_LANES} more</span>
      )}
    </span>
  );
}

function Row({
  feed,
  onSelect,
  session,
  workstream,
}: {
  feed: boolean;
  onSelect: (session: SessionSummary) => void;
  session: SessionSummary;
  workstream: Workstream | undefined;
}) {
  return (
    <button className={styles.row} onClick={() => onSelect(session)} type="button">
      <span
        aria-hidden
        className={`${styles.dot} ${session.waiting ? styles.dotWait : styles.dotRun}`}
      />
      <span className={styles.rowMain}>
        <span className={styles.rowTitle}>{session.title}</span>
        <span className={styles.sub}>
          {workstream ? workstream.name : "No workstream"} · {session.project} ·{" "}
          {relativeStamp(session.lastModified)}
        </span>
      </span>
      <span className={styles.rowAgents}>
        {session.waiting ? (
          <span className={styles.ask}>
            <IconTriangleExclamation />
            Waiting for your answer. Open the chat to reply.
          </span>
        ) : feed ? (
          <AgentLanes sessionId={session.sessionId} />
        ) : (
          <span className={styles.sub}>Open the chat to see its sub-agents</span>
        )}
      </span>
    </button>
  );
}

export function MissionControl({
  attention,
  onNewChat,
  onOpenWorkstream,
  onSelect,
  onToggleSidebar,
  sessions,
  sidebarHidden,
}: {
  attention: boolean;
  onNewChat: () => void;
  onOpenWorkstream: (workstreamId: string) => void;
  onSelect: (session: SessionSummary) => void;
  onToggleSidebar: () => void;
  sessions: SessionSummary[];
  sidebarHidden: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { pull, refreshing } = usePullRefresh(scrollRef, reload);
  const isRunning = useIsRunning();
  const { groups, state } = useWorkstreamGroups(sessions);
  const workstreamOf = useMemo(
    () => new Map(state.workstreams.map((workstream) => [workstream.id, workstream])),
    [state.workstreams],
  );

  const waiting = sessions.filter((session) => session.waiting);
  const running = sessions
    .filter((session) => !session.waiting && isRunning(session))
    .sort((a, b) => b.lastModified - a.lastModified);
  const fed = new Set(running.slice(0, MAX_AGENT_FEEDS).map((session) => session.sessionId));
  const activeGroups = groups.filter((group) => group.running + group.waiting > 0);
  const looseRunning = running.filter(
    (session) => !workstreamOf.has(state.assignments[session.sessionId] ?? ""),
  );
  const workstreamFor = (session: SessionSummary) =>
    workstreamOf.get(state.assignments[session.sessionId] ?? "");

  return (
    <section className={styles.root}>
      <ViewHeader
        actions={
          <Button onClick={onNewChat} startIcon={<IconPlus />} variant="contained">
            New chat
          </Button>
        }
        attention={attention}
        onToggleSidebar={onToggleSidebar}
        sidebarHidden={sidebarHidden}
        subtitle="Everything running, across workstreams"
        title="Mission control"
      />
      <div className={styles.scroll} ref={scrollRef}>
        {(pull > 0 || refreshing) && (
          <div
            aria-label={refreshing ? "Refreshing" : undefined}
            className={`${styles.pull} ${refreshing ? styles.pullBusy : ""} ${pull >= PULL_THRESHOLD ? styles.pullReady : ""}`}
            role={refreshing ? "status" : undefined}
            style={{ height: pull }}
          >
            <span
              className={styles.pullIcon}
              style={{ opacity: Math.min(pull / PULL_THRESHOLD, 1), rotate: `${pull * 3}deg` }}
            >
              <IconRefresh />
            </span>
          </div>
        )}
        <div className={styles.kpis}>
          <div className={`${styles.kpi} ${styles.kpiWarn}`}>
            <span className={styles.kpiValue}>{waiting.length}</span>
            <span className={styles.kpiLabel}>need your answer</span>
          </div>
          <div className={`${styles.kpi} ${styles.kpiRun}`}>
            <span className={styles.kpiValue}>{running.length}</span>
            <span className={styles.kpiLabel}>chats running</span>
          </div>
          <div className={styles.kpi}>
            <span className={styles.kpiValue}>{activeGroups.length}</span>
            <span className={styles.kpiLabel}>workstreams active</span>
          </div>
        </div>

        {waiting.length + running.length === 0 && (
          <p className={styles.empty}>
            Nothing is running and nothing is waiting on you. Start a chat, or open a workstream
            from the sidebar.
          </p>
        )}

        {waiting.length > 0 && (
          <section className={styles.group}>
            <h2 className={styles.groupHead}>Needs you</h2>
            {waiting.map((session) => (
              <Row
                feed={false}
                key={session.sessionId}
                onSelect={onSelect}
                session={session}
                workstream={workstreamFor(session)}
              />
            ))}
          </section>
        )}

        {groups.map((group) => {
          const list = running.filter(
            (session) => state.assignments[session.sessionId] === group.workstream.id,
          );
          if (list.length === 0) return null;
          return (
            <section className={styles.group} key={group.workstream.id}>
              <h2 className={styles.groupHead}>
                <button
                  className={styles.groupLink}
                  onClick={() => onOpenWorkstream(group.workstream.id)}
                  type="button"
                >
                  <span
                    aria-hidden
                    className={styles.swatch}
                    style={{ background: group.workstream.color }}
                  />
                  {group.workstream.name}
                  <span className={styles.groupMeta}>open the board</span>
                </button>
              </h2>
              {list.map((session) => (
                <Row
                  feed={fed.has(session.sessionId)}
                  key={session.sessionId}
                  onSelect={onSelect}
                  session={session}
                  workstream={group.workstream}
                />
              ))}
            </section>
          );
        })}

        {looseRunning.length > 0 && (
          <section className={styles.group}>
            <h2 className={styles.groupHead}>Other chats</h2>
            {looseRunning.map((session) => (
              <Row
                feed={fed.has(session.sessionId)}
                key={session.sessionId}
                onSelect={onSelect}
                session={session}
                workstream={undefined}
              />
            ))}
          </section>
        )}
      </div>
    </section>
  );
}
