"use client";

import Button from "@mui/material/Button";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { useMemo, useRef, useState } from "react";

import { agentState, useAgentFeed, useNow } from "@/client/agents";
import { useBackClose } from "@/client/back";
import { currentShared, dispatch } from "@/client/shared-state";
import { GENERAL_ID, statusOf, useIsRunning, useWorkstreamGroups } from "@/client/workstreams";
import { PULL_THRESHOLD, usePullRefresh } from "@/client/use-pull-refresh";
import { duration, relativeStamp } from "@/lib/format";
import type { SessionSummary, Workstream } from "@/lib/types";

import { IconFolder, IconMoreHoriz, IconPlus, IconRefresh, IconViewKanban } from "./icons";
import styles from "./mission-control.module.css";
import { StatsCard } from "./stats-card";
import { ViewHeader } from "./view-header";

const MAX_AGENT_FEEDS = 3;
const MAX_LANES = 4;
const RECENT_MS = 48 * 60 * 60 * 1000;

type Section = "waiting" | "running" | "recent";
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
  workstream,
}: {
  feed: boolean;
  meta: string;
  onSelect: (session: SessionSummary) => void;
  selected: boolean;
  session: SessionSummary;
  status: Section;
  workstream?: Workstream;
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
      <span className={styles.rowMain}>
        <span className={`${styles.rowTitle} ${status === "recent" ? styles.rowTitleIdle : ""}`}>
          {session.title}
        </span>
        {(session.cwd || workstream) && (
          <span className={styles.repo}>
            {session.cwd && (
              <>
                <IconFolder />
                <span className={styles.repoName}>{session.project}</span>
              </>
            )}
            {workstream && (
              <span className={styles.pill}>
                <span
                  aria-hidden
                  className={styles.swatch}
                  style={{ background: workstream.color }}
                />
                <span className={styles.repoName}>{workstream.name}</span>
              </span>
            )}
          </span>
        )}
      </span>
      <span className={styles.sub}>{meta}</span>
      {feed && <AgentLanes sessionId={session.sessionId} />}
    </button>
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
  const [menu, setMenu] = useState<{ anchor: HTMLElement; workstream: Workstream } | null>(null);
  const closeMenu = () => setMenu(null);
  useBackClose(menu !== null, closeMenu);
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
  const recent = groups
    .flatMap((group) => group.sessions)
    .filter(
      (session) =>
        now - session.lastModified <= RECENT_MS &&
        statusOf(session, state, isRunning) !== "waiting" &&
        statusOf(session, state, isRunning) !== "running",
    )
    .sort((a, b) => b.lastModified - a.lastModified);
  const workstreamOf = new Map<string, Workstream>();
  for (const group of groups) {
    for (const session of group.sessions) workstreamOf.set(session.sessionId, group.workstream);
  }
  const totals: Record<Section, number> = {
    recent: recent.length,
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
    recent:
      only && only !== "recent"
        ? []
        : recent.filter((session) => matches(session, workstreamOf.get(session.sessionId))),
    running: only && only !== "running" ? [] : narrow(runningGroups),
    waiting:
      only && only !== "waiting"
        ? []
        : waiting.filter((session) => matches(session, workstreamOf.get(session.sessionId))),
  };

  const isOpen = (key: string) => filtering || saved.has(key);
  const groupKeys = (section: Section, list: Group[]) =>
    list.map((group) => `${section}:${group.workstream.id}`);
  const valid = new Set<string>(groups.map((group) => `running:${group.workstream.id}`));
  const save = (keys: string[]) =>
    void dispatch({ op: "prefs", prefs: { missionOpen: keys.filter((key) => valid.has(key)) } });
  const toggle = (key: string) => {
    if (filtering) return;
    const current = currentShared().prefs.missionOpen;
    save(current.includes(key) ? current.filter((k) => k !== key) : [...current, key]);
  };
  const expandAll = () => save(groupKeys("running", runningGroups));

  const row = (session: SessionSummary, status: Section, meta: string, workstream?: Workstream) => (
    <Row
      feed={status === "running" && fed.has(session.sessionId)}
      key={session.sessionId}
      meta={meta}
      onSelect={onSelect}
      selected={session.sessionId === selectedId}
      session={session}
      status={status}
      workstream={workstream}
    />
  );
  const workstreamGroups = (section: Section, list: Group[]) =>
    list.map((group) => {
      const { workstream } = group;
      const key = `${section}:${workstream.id}`;
      const open = isOpen(key);
      return (
        <div className={styles.segment} key={key}>
          <div className={styles.groupHead}>
            <button
              aria-expanded={open}
              className={styles.toggle}
              onClick={() => toggle(key)}
              type="button"
            >
              <span
                aria-hidden
                className={styles.swatch}
                style={{ background: workstream.color }}
              />
              <span className={styles.groupName}>{workstream.name}</span>
              <span className={styles.count}>{group.sessions.length}</span>
            </button>
            <button
              aria-label={`Actions for ${workstream.name}`}
              className={styles.more}
              onClick={(event) => setMenu({ anchor: event.currentTarget, workstream })}
              type="button"
            >
              <IconMoreHoriz />
            </button>
          </div>
          {open &&
            group.sessions.map((session) =>
              row(session, section, relativeStamp(session.lastModified)),
            )}
        </div>
      );
    });
  const count = (list: Group[]) => list.reduce((sum, group) => sum + group.sessions.length, 0);
  const anything = totals.waiting + totals.running + totals.recent > 0;
  const nothingMatches =
    filtering && shown.waiting.length + shown.running.length + shown.recent.length === 0;
  const label = (dot: string, text: string, total: number, note?: string) => (
    <h2 className={styles.label}>
      <span aria-hidden className={`${styles.dot} ${dot}`} />
      {text}
      <span className={styles.count}>
        {total}
        {note ? ` · ${note}` : ""}
      </span>
    </h2>
  );
  const chips: Array<{ label: string; section: Section; tone: string }> = [
    { label: "Need you", section: "waiting", tone: styles.chipWarn },
    { label: "Running", section: "running", tone: styles.chipRun },
    { label: "Recent", section: "recent", tone: "" },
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
                  <span className={styles.chips} role="group" aria-label="Show only">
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
                  <section>
                    {label(styles.dotWait, "Needs you", shown.waiting.length)}
                    <div className={styles.segment}>
                      {shown.waiting.map((session) =>
                        row(
                          session,
                          "waiting",
                          `${workstreamOf.get(session.sessionId)?.name ?? ""} · ${relativeStamp(session.lastModified)}`,
                        ),
                      )}
                    </div>
                  </section>
                )}

                {shown.running.length > 0 && (
                  <section>
                    {label(styles.dotRun, "Running", count(shown.running))}
                    {workstreamGroups("running", shown.running)}
                  </section>
                )}

                {shown.recent.length > 0 && (
                  <section>
                    {label(styles.dotIdle, "Recent · idle", shown.recent.length, "last 2 days")}
                    <div className={styles.segment}>
                      {shown.recent.map((session) =>
                        row(
                          session,
                          "recent",
                          relativeStamp(session.lastModified),
                          workstreamOf.get(session.sessionId),
                        ),
                      )}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
          <StatsCard active={!hidden} />
        </div>
      </div>
      <Menu anchorEl={menu?.anchor} onClose={closeMenu} open={menu !== null}>
        <MenuItem
          className={styles.menuItem}
          onClick={() => {
            closeMenu();
            if (menu) onOpenWorkstream(menu.workstream.id);
          }}
        >
          <IconViewKanban />
          Open board
        </MenuItem>
        <MenuItem
          className={styles.menuItem}
          onClick={() => {
            closeMenu();
            if (menu) onNewChat(menu.workstream.id === GENERAL_ID ? null : menu.workstream.id);
          }}
        >
          <IconPlus />
          New chat here
        </MenuItem>
      </Menu>
    </section>
  );
}
