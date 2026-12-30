"use client";

import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import { useMemo, useState, type DragEvent } from "react";

import { usePins } from "@/client/pins";
import type { Notify } from "@/client/use-notify";
import {
  assignSession,
  createWorkstream,
  GENERAL_ID,
  setSessionDone,
  useIsRunning,
  useWorkstreamGroups,
} from "@/client/workstreams";
import { relativeStamp, truncateMiddle } from "@/lib/format";
import { nextColor } from "@/lib/shared-state";
import type { SessionSummary } from "@/lib/types";

import {
  IconBell,
  IconBellOff,
  IconChevronRight,
  IconFolder,
  IconLayerGroup,
  IconMoreHoriz,
  IconPlus,
  IconSearch,
  IconSidebar,
  IconSparkles,
  IconTriangleExclamation,
  IconViewKanban,
} from "./icons";
import styles from "./sidebar.module.css";
import { WorkstreamDialog } from "./workstream-dialog";
import { WorkstreamMenu } from "./workstream-menu";

const NEW_CHAT_SX = {
  bgcolor: "secondary.container",
  color: "secondary.onContainer",
  minHeight: 40,
  px: 2.5,
  "@media (pointer: coarse)": {
    minHeight: 44,
  },
  "&:hover": {
    bgcolor: "secondary.container",
    backgroundImage:
      "linear-gradient(var(--last-state-on-container), var(--last-state-on-container))",
  },
};

const DRAG_TYPE = "application/x-last-session";
const WORKSTREAM_PREVIEW = 5;
const RECENT_LIMIT = 8;

export type SidebarView =
  { kind: "chat" } | { kind: "mission" } | { kind: "workstream"; id: string };

export function Sidebar({
  activeSessionId,
  activeView,
  loadError,
  notify,
  onBrowseProjects,
  onCreateWorkstream,
  onJump,
  onNewChat,
  onOpenMission,
  onOpenWorkstream,
  onSelect,
  onToggle,
  sessions,
}: {
  activeSessionId: string | null;
  activeView: SidebarView;
  loadError: string | null;
  notify: Notify;
  onBrowseProjects: () => void;
  onCreateWorkstream: () => void;
  onJump: () => void;
  onNewChat: (workstreamId: string | null) => void;
  onOpenMission: () => void;
  onOpenWorkstream: (workstreamId: string) => void;
  onSelect: (session: SessionSummary) => void;
  onToggle: () => void;
  sessions: SessionSummary[];
}) {
  const { pins, toggle: togglePin } = usePins();
  const isRunning = useIsRunning();
  const { groups, state } = useWorkstreamGroups(sessions);
  const [expanded, setExpanded] = useState<Set<string>>(
    () =>
      new Set(
        groups
          .filter(
            (group) =>
              group.waiting + group.running > 0 ||
              group.sessions.some((session) => session.sessionId === activeSessionId),
          )
          .map((group) => group.workstream.id)
          .concat(GENERAL_ID),
      ),
  );
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuSession, setMenuSession] = useState<SessionSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);

  const waitingCount = useMemo(
    () => sessions.filter((session) => session.waiting).length,
    [sessions],
  );
  const runningCount = useMemo(
    () => sessions.filter((session) => isRunning(session) && !session.waiting).length,
    [isRunning, sessions],
  );

  const pinned = useMemo(() => {
    const byId = new Map(sessions.map((session) => [session.sessionId, session]));
    return pins.flatMap((id) => byId.get(id) ?? []);
  }, [pins, sessions]);

  const recent = useMemo(
    () => [...sessions].sort((a, b) => b.lastModified - a.lastModified).slice(0, RECENT_LIMIT),
    [sessions],
  );

  const workstreamOf = useMemo(
    () => new Map(state.workstreams.map((workstream) => [workstream.id, workstream])),
    [state.workstreams],
  );

  const visibleGroups = groups.filter((group) => !group.workstream.archived);
  const archivedGroups = groups.filter((group) => group.workstream.archived);

  function toggleGroup(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function dropProps(target: string | null) {
    const key = target ?? GENERAL_ID;
    return {
      onDragLeave: () => setDropTarget((current) => (current === key ? null : current)),
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropTarget(key);
      },
      onDrop: (event: DragEvent) => {
        const id = event.dataTransfer.getData(DRAG_TYPE);
        setDropTarget(null);
        if (!id) return;
        event.preventDefault();
        assignSession(id, target);
        if (target) setExpanded((current) => new Set(current).add(target));
      },
    };
  }

  const renderItem = (session: SessionSummary, showWorkstream = false) => {
    const running = isRunning(session);
    const workstream = showWorkstream
      ? workstreamOf.get(state.assignments[session.sessionId] ?? "")
      : undefined;
    return (
      <div className={styles.row} key={session.sessionId}>
        <button
          className={`${styles.item} ${session.sessionId === activeSessionId ? styles.active : ""}`}
          draggable
          onClick={() => onSelect(session)}
          onDragStart={(event) => {
            event.dataTransfer.setData(DRAG_TYPE, session.sessionId);
            event.dataTransfer.effectAllowed = "move";
          }}
          type="button"
        >
          <span className={styles.itemTitle}>
            {session.waiting ? (
              <>
                <span aria-hidden className={styles.ask}>
                  <IconTriangleExclamation />
                </span>
                <span className={styles.quiet}>Needs your answer. </span>
              </>
            ) : (
              running && (
                <>
                  <span aria-hidden className={styles.dot} />
                  <span className={styles.quiet}>Running. </span>
                </>
              )
            )}
            {session.title}
          </span>
          <span className={styles.itemMeta}>
            {session.waiting ? (
              <span className={styles.askNow}>needs your answer</span>
            ) : (
              <span className={running ? styles.runNow : undefined}>
                {running ? "working now" : relativeStamp(session.lastModified)}
              </span>
            )}
            {session.cwd && (
              <span className={styles.branch}>
                <IconFolder />
                {truncateMiddle(session.project, 22)}
              </span>
            )}
            {workstream && (
              <span className={styles.branch}>
                <span
                  aria-hidden
                  className={styles.metaSwatch}
                  style={{ background: workstream.color }}
                />
                {truncateMiddle(workstream.name, 26)}
              </span>
            )}
          </span>
        </button>
        <button
          aria-label={`Actions for ${session.title}`}
          className={styles.more}
          onClick={(event) => {
            setMenuSession(session);
            setMenuAnchor(event.currentTarget);
          }}
          type="button"
        >
          <IconMoreHoriz />
        </button>
      </div>
    );
  };

  return (
    <aside className={styles.root}>
      <div className={styles.top}>
        <div className={styles.brand}>
          <Tooltip title="Open mission control (⌘M)">
            <button className={styles.home} onClick={onOpenMission} type="button">
              <span className={styles.mark}>
                <IconSparkles />
              </span>
              <span className={styles.wordmark}>LAST</span>
            </button>
          </Tooltip>
          <span className={styles.spacer} />
          <Tooltip title="Hide the sidebar (⌘B)">
            <IconButton aria-label="Hide the sidebar" className={styles.tap} onClick={onToggle}>
              <IconSidebar />
            </IconButton>
          </Tooltip>
        </div>

        <Button
          onClick={() => onNewChat(null)}
          startIcon={<IconPlus />}
          sx={NEW_CHAT_SX}
          variant="contained"
        >
          New chat
        </Button>

        <button className={styles.jump} onClick={onJump} type="button">
          <IconSearch />
          <span className={styles.jumpLabel}>Jump to a session</span>
          <kbd className={styles.key}>⌘K</kbd>
        </button>

        <button
          aria-current={activeView.kind === "mission" ? "page" : undefined}
          className={`${styles.mission} ${activeView.kind === "mission" ? styles.missionOn : ""}`}
          onClick={onOpenMission}
          type="button"
        >
          <IconLayerGroup />
          <span className={styles.missionLabel}>Mission control</span>
          {waitingCount > 0 && (
            <span className={`${styles.badge} ${styles.badgeWarn}`}>
              {waitingCount}
              <span className={styles.quiet}> waiting</span>
            </span>
          )}
          {runningCount > 0 && (
            <span className={`${styles.badge} ${styles.badgeRun}`}>
              {runningCount}
              <span className={styles.quiet}> running</span>
            </span>
          )}
        </button>
      </div>

      {loadError && <p className={styles.alert}>{loadError}</p>}

      <div className={styles.list}>
        {pinned.length > 0 && (
          <div className={styles.section}>
            <div className={styles.projectsHead}>
              <span className={styles.projectsLabel}>Pinned</span>
            </div>
            {pinned.map((session) => renderItem(session, true))}
          </div>
        )}

        <div className={styles.section}>
          <div className={styles.projectsHead}>
            <span className={styles.projectsLabel}>Workstreams</span>
            {visibleGroups.some((group) => expanded.has(group.workstream.id)) && (
              <button
                className={styles.collapseAll}
                onClick={() => setExpanded(new Set())}
                type="button"
              >
                Collapse all
              </button>
            )}
            <button
              className={styles.collapseAll}
              onClick={() => {
                onCreateWorkstream();
                setCreating(true);
              }}
              type="button"
            >
              + New
            </button>
          </div>
          {visibleGroups.length === 1 && (
            <p className={styles.hint}>
              Group the chats that belong to one piece of work. Drag a chat here or use its ⋯ menu.
            </p>
          )}
          {visibleGroups.map((group) => {
            const { workstream } = group;
            const general = workstream.id === GENERAL_ID;
            const open = expanded.has(workstream.id);
            const onBoard = activeView.kind === "workstream" && activeView.id === workstream.id;
            const openSessions = group.sessions.filter(
              (session) =>
                !state.done.includes(session.sessionId) &&
                !(general && pins.includes(session.sessionId)),
            );
            const preview = openSessions.slice(0, WORKSTREAM_PREVIEW);
            return (
              <div
                className={`${styles.ws} ${dropTarget === workstream.id ? styles.dropTarget : ""}`}
                key={workstream.id}
                {...dropProps(general ? null : workstream.id)}
              >
                <div className={`${styles.wsHead} ${onBoard ? styles.wsHeadOn : ""}`}>
                  <button
                    aria-expanded={open}
                    className={`${styles.wsToggle} ${open ? styles.open : ""}`}
                    onClick={() => toggleGroup(workstream.id)}
                    type="button"
                  >
                    <span aria-hidden className={styles.groupChevron}>
                      <IconChevronRight />
                    </span>
                    <span
                      aria-hidden
                      className={styles.wsSwatch}
                      style={{ background: workstream.color }}
                    />
                    <span className={styles.wsName} title={workstream.name}>
                      {workstream.name}
                    </span>
                    {general && <span className={styles.wsDefault}>default</span>}
                    <span className={styles.wsRoll}>
                      {group.waiting > 0 && (
                        <span className={`${styles.badge} ${styles.badgeWarn}`}>
                          {group.waiting}
                          <span className={styles.quiet}> waiting</span>
                        </span>
                      )}
                      {group.running > 0 && (
                        <span className={`${styles.badge} ${styles.badgeRun}`}>
                          {group.running}
                          <span className={styles.quiet}> running</span>
                        </span>
                      )}
                      {group.waiting + group.running === 0 && (
                        <span className={styles.wsCount}>{group.sessions.length}</span>
                      )}
                    </span>
                  </button>
                  <Tooltip title="New chat in this workstream">
                    <button
                      aria-label={`New chat in ${workstream.name}`}
                      className={`${styles.groupBrowse} ${styles.wsQuickNew}`}
                      onClick={() => onNewChat(general ? null : workstream.id)}
                      type="button"
                    >
                      <IconPlus />
                    </button>
                  </Tooltip>
                </div>
                {general && sessions.length === 0 && (
                  <p className={styles.empty}>
                    No Claude Code sessions found yet. Run claude in a terminal, then reload.
                  </p>
                )}
                {open && (
                  <div className={styles.wsBody}>
                    {preview.map((session) => renderItem(session))}
                    {openSessions.length > preview.length && (
                      <button
                        className={styles.wsAll}
                        onClick={() => onOpenWorkstream(workstream.id)}
                        type="button"
                      >
                        {openSessions.length - preview.length} more on the board
                      </button>
                    )}
                    <div className={styles.wsActions}>
                      <button
                        className={`${styles.wsAction} ${styles.wsActionMain}`}
                        onClick={() => onNewChat(general ? null : workstream.id)}
                        type="button"
                      >
                        <IconPlus />
                        New chat
                      </button>
                      <button
                        className={styles.wsAction}
                        onClick={() => onOpenWorkstream(workstream.id)}
                        type="button"
                      >
                        <IconViewKanban />
                        Board
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {archivedGroups.length > 0 && (
            <button
              aria-expanded={archivedOpen}
              className={styles.wsAll}
              onClick={() => setArchivedOpen((value) => !value)}
              type="button"
            >
              {archivedOpen ? "Hide archived" : `Archived (${archivedGroups.length})`}
            </button>
          )}
          {archivedOpen &&
            archivedGroups.map((group) => (
              <button
                className={`${styles.wsAll} ${styles.archived}`}
                key={group.workstream.id}
                onClick={() => onOpenWorkstream(group.workstream.id)}
                type="button"
              >
                <span
                  aria-hidden
                  className={styles.metaSwatch}
                  style={{ background: group.workstream.color }}
                />
                {group.workstream.name} · {group.sessions.length}
              </button>
            ))}
        </div>

        {recent.length > 0 && (
          <div className={styles.section}>
            <div className={styles.projectsHead}>
              <span className={styles.projectsLabel}>Recent sessions</span>
            </div>
            {recent.map((session) => renderItem(session, true))}
          </div>
        )}
      </div>

      <div className={styles.foot}>
        {notify.supported && (
          <Tooltip
            title={
              notify.blocked
                ? "Your browser is blocking notifications for this site"
                : notify.enabled
                  ? "Notifications on — turn them off"
                  : "Notify me when a session needs an answer"
            }
          >
            <span>
              <IconButton
                aria-label="Notifications when a session needs an answer"
                aria-pressed={notify.enabled}
                className={`${styles.bell} ${notify.enabled ? styles.bellOn : ""}`}
                disabled={notify.blocked}
                onClick={notify.toggle}
              >
                {notify.enabled ? <IconBell /> : <IconBellOff />}
              </IconButton>
            </span>
          </Tooltip>
        )}
        <span>
          {sessions.length} session{sessions.length === 1 ? "" : "s"}
        </span>
        <button className={styles.footLink} onClick={onBrowseProjects} type="button">
          Browse by project
        </button>
      </div>

      <WorkstreamMenu
        anchor={menuAnchor}
        current={menuSession ? (state.assignments[menuSession.sessionId] ?? null) : null}
        newName={menuSession?.title ?? ""}
        onClose={() => setMenuAnchor(null)}
        onCreate={onCreateWorkstream}
        onPick={(workstreamId) => {
          if (!menuSession) return;
          assignSession(menuSession.sessionId, workstreamId);
          if (workstreamId) setExpanded((current) => new Set(current).add(workstreamId));
        }}
        session={
          menuSession
            ? {
                done: state.done.includes(menuSession.sessionId),
                onDone: (done) => setSessionDone(menuSession.sessionId, done),
                onPin: () => togglePin(menuSession.sessionId),
                pinned: pins.includes(menuSession.sessionId),
              }
            : undefined
        }
      />

      {creating && (
        <WorkstreamDialog
          action="Create"
          initialColor={nextColor(state)}
          onClose={() => setCreating(false)}
          onSubmit={(name, color) => {
            setCreating(false);
            const id = createWorkstream(name, color);
            setExpanded((current) => new Set(current).add(id));
          }}
          title="New workstream"
        />
      )}
    </aside>
  );
}
