"use client";

import Button from "@mui/material/Button";
import { type ReactNode, useMemo, useRef, useState } from "react";

import { agentState, useAgentFeed, useNow } from "@/client/agents";
import { currentShared, dispatch } from "@/client/shared-state";
import { GENERAL_ID, statusOf, useIsRunning, useWorkstreamGroups } from "@/client/workstreams";
import { PULL_THRESHOLD, usePullRefresh } from "@/client/use-pull-refresh";
import { duration, relativeStamp } from "@/lib/format";
import type { SessionSummary, Workstream } from "@/lib/types";

import { IconChevronRight, IconPlus, IconRefresh, IconViewKanban } from "./icons";
import styles from "./mission-control.module.css";
import { ViewHeader } from "./view-header";

const MAX_AGENT_FEEDS = 3;
const MAX_LANES = 4;
const RECENT_MS = 48 * 60 * 60 * 1000;
const SECTIONS = ["waiting", "running", "recent"] as const;

type Section = (typeof SECTIONS)[number];
type Group = { sessions: SessionSummary[]; workstream: Workstream };

function reload() {
  window.location.reload();
}

function AgentLanes({ sessionId }: { sessionId: string }) {
  const agents = useAgentFeed(sessionId);
  const now = useNow(agents.some((agent) => !agent.finished));
  const running = agents.filter(
    (agent) => agent.depth <= 1 && agentState(agent, true, now) === "running",
  );
  if (running.length === 0) return null;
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
  meta,
  onSelect,
  selected,
  session,
  status,
}: {
  feed: boolean;
  meta: string;
  onSelect: (session: SessionSummary) => void;
  selected: boolean;
  session: SessionSummary;
  status: Section;
}) {
  return (
    <button
      aria-current={selected || undefined}
      className={`${styles.row} ${selected ? styles.rowOn : ""}`}
      onClick={() => onSelect(session)}
      type="button"
    >
      <span
        aria-hidden
        className={`${styles.dot} ${status === "waiting" ? styles.dotWait : status === "running" ? styles.dotRun : styles.dotIdle}`}
      />
      <span className={`${styles.rowTitle} ${status === "recent" ? styles.rowTitleIdle : ""}`}>
        {session.title}
      </span>
      <span className={styles.sub}>{meta}</span>
      {feed && <AgentLanes sessionId={session.sessionId} />}
    </button>
  );
}

function Disclosure({
  actions,
  children,
  count,
  label,
  lead,
  nested,
  note,
  onToggle,
  open,
}: {
  actions?: ReactNode;
  children: ReactNode;
  count: number;
  label: string;
  lead: ReactNode;
  nested?: boolean;
  note?: string;
  onToggle: () => void;
  open: boolean;
}) {
  return (
    <section className={nested ? styles.group : styles.section}>
      <div className={`${styles.head} ${open ? styles.open : ""}`}>
        <button aria-expanded={open} className={styles.toggle} onClick={onToggle} type="button">
          <span aria-hidden className={styles.chevron}>
            <IconChevronRight />
          </span>
          {lead}
          <span className={styles.label}>{label}</span>
          <span className={styles.count}>
            {count}
            {note ? ` · ${note}` : ""}
          </span>
        </button>
        {actions && <span className={styles.actions}>{actions}</span>}
      </div>
      {open && <div className={styles.body}>{children}</div>}
    </section>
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
  onNewChat: (workstreamId: string | null) => void;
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
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<Section | null>(null);
  const saved = useMemo(() => new Set(state.prefs.missionOpen), [state.prefs.missionOpen]);

  const waiting = sessions.filter((session) => session.waiting);
  const running = sessions
    .filter((session) => !session.waiting && isRunning(session))
    .sort((a, b) => b.lastModified - a.lastModified);
  const fed = new Set(
    hidden ? [] : running.slice(0, MAX_AGENT_FEEDS).map((session) => session.sessionId),
  );
  const runningGroups: Group[] = groups
    .map((group) => ({
      sessions: running.filter((session) => group.sessions.includes(session)),
      workstream: group.workstream,
    }))
    .filter((group) => group.sessions.length > 0);
  const recentGroups: Group[] = groups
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
    .sort((a, b) => b.sessions[0].lastModified - a.sessions[0].lastModified);
  const workstreamOf = new Map<string, Workstream>();
  for (const group of groups) {
    for (const session of group.sessions) workstreamOf.set(session.sessionId, group.workstream);
  }
  const totals: Record<Section, number> = {
    recent: recentGroups.reduce((sum, group) => sum + group.sessions.length, 0),
    running: running.length,
    waiting: waiting.length,
  };

  const needle = query.trim().toLowerCase();
  const filtering = needle !== "" || only !== null;
  const matches = (session: SessionSummary, workstream: Workstream | undefined) =>
    !needle ||
    `${session.title} ${session.project} ${workstream?.name ?? ""}`.toLowerCase().includes(needle);
  const narrow = (list: Group[]) =>
    list
      .map((group) => ({
        ...group,
        sessions: group.sessions.filter((session) => matches(session, group.workstream)),
      }))
      .filter((group) => group.sessions.length > 0);
  const shown = {
    recent: only && only !== "recent" ? [] : narrow(recentGroups),
    running: only && only !== "running" ? [] : narrow(runningGroups),
    waiting:
      only && only !== "waiting"
        ? []
        : waiting.filter((session) => matches(session, workstreamOf.get(session.sessionId))),
  };

  const isOpen = (key: string) => filtering || saved.has(key);
  const groupKeys = (section: Section, list: Group[]) =>
    list.map((group) => `${section}:${group.workstream.id}`);
  const valid = new Set<string>([
    ...SECTIONS,
    ...groups.flatMap((group) => [
      `running:${group.workstream.id}`,
      `recent:${group.workstream.id}`,
    ]),
  ]);
  const save = (keys: string[]) =>
    void dispatch({ op: "prefs", prefs: { missionOpen: keys.filter((key) => valid.has(key)) } });
  const toggle = (key: string) => {
    if (filtering) return;
    const current = currentShared().prefs.missionOpen;
    save(current.includes(key) ? current.filter((k) => k !== key) : [...current, key]);
  };
  const expandAll = () =>
    save([
      ...SECTIONS,
      ...groupKeys("running", runningGroups),
      ...groupKeys("recent", recentGroups),
    ]);

  const row = (session: SessionSummary, status: Section, meta: string) => (
    <Row
      feed={status === "running" && fed.has(session.sessionId)}
      key={session.sessionId}
      meta={meta}
      onSelect={onSelect}
      selected={session.sessionId === selectedId}
      session={session}
      status={status}
    />
  );
  const workstreamGroups = (section: Section, list: Group[]) =>
    list.map((group) => {
      const { workstream } = group;
      const key = `${section}:${workstream.id}`;
      return (
        <Disclosure
          actions={
            <>
              <button
                aria-label={`Open the ${workstream.name} board`}
                className={styles.action}
                onClick={() => onOpenWorkstream(workstream.id)}
                type="button"
              >
                <IconViewKanban />
                Board
              </button>
              <button
                aria-label={`New chat in ${workstream.name}`}
                className={styles.action}
                onClick={() => onNewChat(workstream.id === GENERAL_ID ? null : workstream.id)}
                type="button"
              >
                <IconPlus />
                Chat
              </button>
            </>
          }
          count={group.sessions.length}
          key={key}
          label={workstream.name}
          lead={
            <span aria-hidden className={styles.swatch} style={{ background: workstream.color }} />
          }
          nested
          onToggle={() => toggle(key)}
          open={isOpen(key)}
        >
          {group.sessions.map((session) =>
            row(session, section, relativeStamp(session.lastModified)),
          )}
        </Disclosure>
      );
    });
  const count = (list: Group[]) => list.reduce((sum, group) => sum + group.sessions.length, 0);
  const anything = totals.waiting + totals.running + totals.recent > 0;
  const nothingMatches =
    filtering && shown.waiting.length + shown.running.length + shown.recent.length === 0;
  const lead = (dot: string) => <span aria-hidden className={`${styles.dot} ${dot}`} />;
  const chips: Array<{ label: string; section: Section; tone: string }> = [
    { label: "need you", section: "waiting", tone: styles.chipWarn },
    { label: "running", section: "running", tone: styles.chipRun },
    { label: "recent idle", section: "recent", tone: "" },
  ];

  return (
    <section className={`${styles.root} ${beside ? styles.beside : ""}`}>
      <ViewHeader
        actions={
          <Button onClick={() => onNewChat(null)} startIcon={<IconPlus />} variant="contained">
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
        <div className={styles.layout}>
          <div className={styles.list}>
            {!anything ? (
              <p className={styles.empty}>
                Nothing is running and nothing is waiting on you. Start a chat, or open a workstream
                from the sidebar.
              </p>
            ) : (
              <>
                <div className={styles.toolbar}>
                  <input
                    aria-label="Filter chats"
                    className={styles.filter}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setQuery("");
                    }}
                    placeholder="Filter chats, workstreams, projects"
                    type="search"
                    value={query}
                  />
                  <span className={styles.chips}>
                    {chips.map((chip) => (
                      <button
                        aria-pressed={only === chip.section}
                        className={`${styles.chip} ${chip.tone}`}
                        key={chip.section}
                        onClick={() => setOnly(only === chip.section ? null : chip.section)}
                        type="button"
                      >
                        <span className={styles.chipValue}>{totals[chip.section]}</span>
                        {chip.label}
                      </button>
                    ))}
                  </span>
                  {!filtering && (
                    <span className={styles.bulk}>
                      <button className={styles.textButton} onClick={expandAll} type="button">
                        Expand all
                      </button>
                      <button className={styles.textButton} onClick={() => save([])} type="button">
                        Collapse all
                      </button>
                    </span>
                  )}
                </div>

                {nothingMatches && <p className={styles.empty}>No chats match.</p>}

                {shown.waiting.length > 0 && (
                  <Disclosure
                    count={shown.waiting.length}
                    label="Needs you"
                    lead={lead(styles.dotWait)}
                    onToggle={() => toggle("waiting")}
                    open={isOpen("waiting")}
                  >
                    {shown.waiting.map((session) =>
                      row(
                        session,
                        "waiting",
                        `${workstreamOf.get(session.sessionId)?.name ?? ""} · ${relativeStamp(session.lastModified)}`,
                      ),
                    )}
                  </Disclosure>
                )}

                {shown.running.length > 0 && (
                  <Disclosure
                    count={count(shown.running)}
                    label="Running"
                    lead={lead(styles.dotRun)}
                    onToggle={() => toggle("running")}
                    open={isOpen("running")}
                  >
                    {workstreamGroups("running", shown.running)}
                  </Disclosure>
                )}

                {shown.recent.length > 0 && (
                  <Disclosure
                    count={count(shown.recent)}
                    label="Recent · idle"
                    lead={lead(styles.dotIdle)}
                    note="last 2 days"
                    onToggle={() => toggle("recent")}
                    open={isOpen("recent")}
                  >
                    {workstreamGroups("recent", shown.recent)}
                  </Disclosure>
                )}
              </>
            )}
          </div>
          {anything && !beside && <p className={styles.hint}>Pick a chat to open it here</p>}
        </div>
      </div>
    </section>
  );
}
