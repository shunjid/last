"use client";

import Button from "@mui/material/Button";
import { useMemo, useRef, useState } from "react";

import { agentState, useAgentFeed, useNow } from "@/client/agents";
import { statusOf, useIsRunning, useWorkstreamGroups } from "@/client/workstreams";
import { PULL_THRESHOLD, usePullRefresh } from "@/client/use-pull-refresh";
import { duration, relativeStamp } from "@/lib/format";
import type { SessionSummary, Workstream } from "@/lib/types";

import { IconPlus, IconRefresh, IconTriangleExclamation, IconViewKanban } from "./icons";
import styles from "./mission-control.module.css";
import { ViewHeader } from "./view-header";

const MAX_AGENT_FEEDS = 3;
const MAX_LANES = 4;
const RECENT_MS = 48 * 60 * 60 * 1000;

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
  recent,
  selected,
  session,
  workstream,
}: {
  feed: boolean;
  recent?: "done" | "idle";
  onSelect: (session: SessionSummary) => void;
  selected: boolean;
  session: SessionSummary;
  workstream: Workstream;
}) {
  return (
    <button
      aria-current={selected || undefined}
      className={`${styles.row} ${recent ? styles.rowIdle : ""} ${selected ? styles.rowOn : ""}`}
      onClick={() => onSelect(session)}
      type="button"
    >
      <span
        aria-hidden
        className={`${styles.dot} ${recent ? styles.dotIdle : session.waiting ? styles.dotWait : styles.dotRun}`}
      />
      <span className={styles.rowMain}>
        <span className={styles.rowTitle}>{session.title}</span>
        <span className={styles.sub}>
          {workstream.name} · {session.project} · {relativeStamp(session.lastModified)}
        </span>
      </span>
      <span className={styles.rowAgents}>
        {recent ? (
          <span className={`${styles.tag} ${recent === "done" ? styles.tagDone : ""}`}>
            {recent === "done" ? "Done" : "Paused"}
          </span>
        ) : session.waiting ? (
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

function GroupHead({
  count,
  onOpen,
  workstream,
}: {
  count?: number;
  onOpen: () => void;
  workstream: Workstream;
}) {
  return (
    <h2 className={styles.groupHead}>
      <span className={styles.groupName}>
        <span aria-hidden className={styles.swatch} style={{ background: workstream.color }} />
        {workstream.name}
        {count !== undefined && <span className={styles.groupMeta}>{count}</span>}
      </span>
      <button
        aria-label={`Open the ${workstream.name} board`}
        className={styles.boardLink}
        onClick={onOpen}
        type="button"
      >
        <IconViewKanban />
        Board
      </button>
    </h2>
  );
}

export function MissionControl({
  attention,
  onNewChat,
  onOpenWorkstream,
  onSelect,
  beside,
  hidden,
  onToggleSidebar,
  selectedId,
  sessions,
  sidebarHidden,
}: {
  beside: boolean;
  hidden: boolean;
  attention: boolean;
  onNewChat: () => void;
  onOpenWorkstream: (workstreamId: string) => void;
  onSelect: (session: SessionSummary) => void;
  onToggleSidebar: () => void;
  selectedId: string | null;
  sessions: SessionSummary[];
  sidebarHidden: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { pull, refreshing } = usePullRefresh(scrollRef, reload);
  const isRunning = useIsRunning();
  const { groups, state } = useWorkstreamGroups(sessions);
  const now = useNow(true, 60_000);
  const [recentOpen, setRecentOpen] = useState(true);
  const workstreamOf = useMemo(() => {
    const map = new Map<string, Workstream>();
    for (const group of groups) {
      for (const session of group.sessions) map.set(session.sessionId, group.workstream);
    }
    return map;
  }, [groups]);
  const recentGroups = useMemo(
    () =>
      groups
        .map((group) => ({
          sessions: group.sessions.filter(
            (session) =>
              now - session.lastModified <= RECENT_MS &&
              statusOf(session, state, isRunning) !== "waiting" &&
              statusOf(session, state, isRunning) !== "running",
          ),
          workstream: group.workstream,
        }))
        .filter((group) => group.sessions.length > 0)
        .sort((a, b) => b.sessions[0].lastModified - a.sessions[0].lastModified),
    [groups, isRunning, now, state],
  );
  const recentCount = recentGroups.reduce((sum, group) => sum + group.sessions.length, 0);

  const waiting = sessions.filter((session) => session.waiting);
  const running = sessions
    .filter((session) => !session.waiting && isRunning(session))
    .sort((a, b) => b.lastModified - a.lastModified);
  const fed = new Set(
    hidden ? [] : running.slice(0, MAX_AGENT_FEEDS).map((session) => session.sessionId),
  );
  const activeGroups = groups.filter((group) => group.running + group.waiting > 0);
  const activeCount = waiting.length + running.length;

  return (
    <section className={`${styles.root} ${beside ? styles.beside : ""}`}>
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

        {activeCount === 0 && recentCount === 0 && (
          <p className={styles.empty}>
            Nothing is running and nothing is waiting on you. Start a chat, or open a workstream
            from the sidebar.
          </p>
        )}

        {(activeCount > 0 || recentCount > 0) && (
          <section aria-label="Active chats" className={`${styles.zone} ${styles.zoneActive}`}>
            <div className={styles.zoneHead}>
              <span
                aria-hidden
                className={`${styles.zoneDot} ${activeCount > 0 ? styles.dotRun : styles.dotIdle}`}
              />
              <h2 className={styles.zoneTitle}>Active</h2>
              <span className={styles.zoneSub}>Running or waiting on you · {activeCount}</span>
            </div>
            {activeCount === 0 && <p className={styles.zoneEmpty}>Nothing is running right now.</p>}
            {waiting.length > 0 && (
              <section className={styles.group}>
                <h2 className={styles.groupHead}>Needs you</h2>
                {waiting.map((session) => (
                  <Row
                    feed={false}
                    key={session.sessionId}
                    onSelect={onSelect}
                    selected={session.sessionId === selectedId}
                    session={session}
                    workstream={workstreamOf.get(session.sessionId) as Workstream}
                  />
                ))}
              </section>
            )}

            {groups.map((group) => {
              const list = running.filter(
                (session) => workstreamOf.get(session.sessionId) === group.workstream,
              );
              if (list.length === 0) return null;
              return (
                <section className={styles.group} key={group.workstream.id}>
                  <GroupHead
                    onOpen={() => onOpenWorkstream(group.workstream.id)}
                    workstream={group.workstream}
                  />
                  {list.map((session) => (
                    <Row
                      feed={fed.has(session.sessionId)}
                      key={session.sessionId}
                      onSelect={onSelect}
                      selected={session.sessionId === selectedId}
                      session={session}
                      workstream={group.workstream}
                    />
                  ))}
                </section>
              );
            })}
          </section>
        )}

        {recentCount > 0 && (
          <section aria-label="Recent idle chats" className={`${styles.zone} ${styles.zoneRecent}`}>
            <div className={styles.zoneHead}>
              <span aria-hidden className={`${styles.zoneDot} ${styles.dotIdle}`} />
              <h2 className={styles.zoneTitle}>Recent · idle</h2>
              <span className={styles.zoneSub}>
                Nothing running, touched in the last 2 days · {recentCount}
              </span>
              <button
                aria-expanded={recentOpen}
                className={styles.zoneToggle}
                onClick={() => setRecentOpen((open) => !open)}
                type="button"
              >
                {recentOpen ? "Hide" : "Show"}
              </button>
            </div>
            {recentOpen &&
              recentGroups.map((group) => (
                <section className={styles.group} key={group.workstream.id}>
                  <GroupHead
                    count={group.sessions.length}
                    onOpen={() => onOpenWorkstream(group.workstream.id)}
                    workstream={group.workstream}
                  />
                  {group.sessions.map((session) => (
                    <Row
                      feed={false}
                      key={session.sessionId}
                      onSelect={onSelect}
                      selected={session.sessionId === selectedId}
                      recent={state.done.includes(session.sessionId) ? "done" : "idle"}
                      session={session}
                      workstream={group.workstream}
                    />
                  ))}
                </section>
              ))}
          </section>
        )}
      </div>
    </section>
  );
}
