"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";

import { replaceUrl, useBackClose } from "@/client/back";
import { migrateLocalStorage } from "@/client/migrate-local";
import { nextDraftId, type ChatTarget } from "@/client/use-chat";
import { COMPACT_QUERY, useMediaQuery } from "@/client/use-media-query";
import { useModels } from "@/client/use-models";
import { useNotify } from "@/client/use-notify";
import { useSessionList, type SessionListPush } from "@/client/use-session-list";
import { dispatch, useSharedState } from "@/client/shared-state";
import { PEEK_PANE_MAX, PEEK_PANE_MIN } from "@/lib/shared-state";
import { generalWorkstream, isGeneral } from "@/client/workstreams";
import {
  DEFAULT_MODE,
  type FolderChoice,
  type PermissionMode,
  type ProjectSummary,
  type SessionSummary,
} from "@/lib/types";

import { ChatPane, type ChatNav } from "./chat-pane";
import { CommandPalette } from "./command-palette";
import { FolderPicker } from "./folder-picker";
import { MissionControl } from "./mission-control";
import { Sidebar, type SidebarView } from "./sidebar";
import { WorkstreamBoard } from "./workstream-board";
import styles from "./workspace.module.css";

type BoardView = Exclude<SidebarView, { kind: "chat" }>;

type Pane = { cwd: string; draftId: string; sessionId: string | null; workstreamId: string | null };

function newPane(cwd: string, sessionId: string | null, workstreamId: string | null = null): Pane {
  return { cwd, draftId: nextDraftId(), sessionId, workstreamId };
}

function initialPane(
  sessions: SessionSummary[],
  projects: ProjectSummary[],
  home: string,
  startCwd: string | null,
  startNew: boolean,
  startSession: string | null,
  startWorkstream: string | null,
): Pane {
  if (startNew) return newPane(startCwd ?? projects[0]?.cwd ?? home, null, startWorkstream);
  // A notification click can open the app straight onto a session.
  const asked = startSession
    ? sessions.find((session) => session.sessionId === startSession)
    : undefined;
  if (asked) return newPane(asked.cwd ?? projects[0]?.cwd ?? home, asked.sessionId);
  const newest = sessions[0];
  if (newest) return newPane(newest.cwd ?? projects[0]?.cwd ?? home, newest.sessionId);
  return newPane(projects[0]?.cwd ?? home, null);
}

export function Workspace({
  folders,
  home,
  loadError,
  projects,
  sessionId,
  sessions,
}: {
  folders: FolderChoice[];
  home: string;
  loadError: string | null;
  projects: ProjectSummary[];
  sessionId?: string;
  sessions: SessionSummary[];
}) {
  const searchParams = useSearchParams();
  const askedNew = searchParams.get("new") === "1";
  const askedCwdRaw = searchParams.get("cwd");
  const askedCwd =
    askedCwdRaw && folders.some((folder) => folder.cwd === askedCwdRaw) ? askedCwdRaw : null;

  const askedSession = sessionId ?? searchParams.get("session");
  const shared = useSharedState();
  const askedWorkstreamRaw = searchParams.get("workstream");
  const askedWorkstream = shared.workstreams.some(
    (workstream) => workstream.id === askedWorkstreamRaw,
  )
    ? askedWorkstreamRaw
    : null;

  const [pane, setPane] = useState<Pane>(() =>
    initialPane(sessions, projects, home, askedCwd, askedNew, askedSession, askedWorkstream),
  );
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [pushed, setPushed] = useState<SessionListPush | null>(null);
  const [paneKey, setPaneKey] = useState(0);
  const [railHidden, setRailHidden] = useState(false);
  const [reading, setReading] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerWorkstream, setPickerWorkstream] = useState<string | null>(null);
  const [view, setView] = useState<SidebarView>(() =>
    askedNew || sessions.some((session) => session.sessionId === askedSession)
      ? { kind: "chat" }
      : { kind: "mission" },
  );
  const [returnTo, setReturnTo] = useState<BoardView | null>(null);
  const [peek, setPeek] = useState(false);
  const [mode, setMode] = useState<PermissionMode>(DEFAULT_MODE);
  const models = useModels();
  const compact = useMediaQuery(COMPACT_QUERY);

  const onSessionCreated = useCallback((sessionId: string) => setCreatedId(sessionId), []);

  useBackClose(compact && drawerOpen, () => setDrawerOpen(false));

  const board: BoardView | null = view.kind === "chat" ? returnTo : view;
  const peeking = view.kind === "chat" && returnTo !== null && peek && !compact;
  const [dragPeek, setDragPeek] = useState<number | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<HTMLDivElement>(null);
  const peekPct = dragPeek ?? shared.prefs.peekPane;

  function clampPeek(value: number) {
    return Math.min(PEEK_PANE_MAX, Math.max(PEEK_PANE_MIN, value));
  }

  function savePeek(next: number | null) {
    const value = next === null ? null : Math.round(clampPeek(next));
    setDragPeek(null);
    if (value !== shared.prefs.peekPane) void dispatch({ op: "prefs", prefs: { peekPane: value } });
  }

  function currentPeek() {
    const content = contentRef.current?.getBoundingClientRect();
    const session = sessionRef.current?.getBoundingClientRect();
    if (peekPct !== null || !content || !session) return peekPct ?? 50;
    return (session.width / content.width) * 100;
  }

  function startPeekResize(event: PointerEvent<HTMLDivElement>) {
    const content = contentRef.current;
    if (!content) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    let latest = currentPeek();
    const move = (moveEvent: globalThis.PointerEvent) => {
      const rect = content.getBoundingClientRect();
      latest = clampPeek(((rect.right - moveEvent.clientX) / rect.width) * 100);
      setDragPeek(latest);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      savePeek(latest);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }

  const backToBoard = useCallback(() => {
    if (returnTo) setView(returnTo);
    setReturnTo(null);
    setPeek(false);
  }, [returnTo]);

  useBackClose(view.kind === "chat" && returnTo !== null, backToBoard);

  useSessionList(setPushed);

  useEffect(() => {
    void migrateLocalStorage();
  }, []);

  const liveSessions = pushed?.sessions ?? sessions;
  const liveProjects = pushed?.projects ?? projects;
  const activeSessionId = pane.sessionId ?? createdId;

  useEffect(() => {
    if (view.kind !== "chat" || peeking) {
      replaceUrl("/");
    } else if (activeSessionId) {
      replaceUrl(`/sessions/${encodeURIComponent(activeSessionId)}`);
    } else {
      const query = new URLSearchParams({ cwd: pane.cwd, new: "1" });
      if (pane.workstreamId) query.set("workstream", pane.workstreamId);
      replaceUrl(`/?${query.toString()}`);
    }
  }, [activeSessionId, pane.cwd, pane.workstreamId, peeking, view.kind]);

  const target = useMemo<ChatTarget>(
    () => ({
      cwd: pane.cwd,
      draftId: pane.draftId,
      sessionId: pane.sessionId,
      workstreamId: pane.workstreamId,
    }),
    [pane],
  );

  const summary = useMemo(
    () => liveSessions.find((session) => session.sessionId === activeSessionId) ?? null,
    [activeSessionId, liveSessions],
  );

  const attention = useMemo(
    () => liveSessions.some((session) => session.waiting && session.sessionId !== activeSessionId),
    [activeSessionId, liveSessions],
  );

  const showSession = useCallback((session: SessionSummary) => {
    setCreatedId(null);
    setPane(newPane(session.cwd ?? session.project, session.sessionId));
    setPaneKey((value) => value + 1);
    setView({ kind: "chat" });
    setDrawerOpen(false);
  }, []);

  const openSession = useCallback(
    (session: SessionSummary) => {
      setReturnTo(null);
      setPeek(false);
      showSession(session);
    },
    [showSession],
  );

  const openFromBoard = useCallback(
    (session: SessionSummary) => {
      if (board) setReturnTo(board);
      setPeek(true);
      showSession(session);
    },
    [board, showSession],
  );

  const openView = useCallback((next: SidebarView) => {
    setReturnTo(null);
    setPeek(false);
    setView(next);
    setDrawerOpen(false);
  }, []);

  const nav = useMemo<ChatNav | undefined>(() => {
    if (view.kind !== "chat" || !returnTo) return undefined;
    if (peeking) {
      return { kind: "drawer", onClose: backToBoard, onExpand: () => setPeek(false) };
    }
    const workstream =
      returnTo.kind !== "workstream"
        ? undefined
        : isGeneral(returnTo.id)
          ? generalWorkstream()
          : shared.workstreams.find((item) => item.id === returnTo.id);
    return {
      color: workstream?.color ?? null,
      kind: "full",
      label: returnTo.kind === "mission" ? "Mission control" : (workstream?.name ?? "Board"),
      onBack: backToBoard,
      onCollapse: compact ? undefined : () => setPeek(true),
    };
  }, [backToBoard, compact, peeking, returnTo, shared.workstreams, view.kind]);

  const openSessionId = useCallback(
    (sessionId: string) => {
      const found = liveSessions.find((session) => session.sessionId === sessionId);
      if (found) openSession(found);
    },
    [liveSessions, openSession],
  );

  const notify = useNotify(liveSessions, activeSessionId, openSessionId);

  const newChatIn = useCallback((cwd: string, workstreamId: string | null = null) => {
    setReturnTo(null);
    setPeek(false);
    setCreatedId(null);
    setPane(newPane(cwd, null, workstreamId));
    setPaneKey((value) => value + 1);
    setView({ kind: "chat" });
    setDrawerOpen(false);
  }, []);

  const setRailOpen = useCallback(
    (open: boolean) => {
      if (compact) setDrawerOpen(open);
      else setRailHidden(!open);
    },
    [compact],
  );

  const pickFolder = useCallback(
    (cwd: string, workstreamId: string | null) => {
      setPickerOpen(false);
      newChatIn(cwd, workstreamId);
    },
    [newChatIn],
  );

  const newChat = useCallback((workstreamId: string | null = null) => {
    setDrawerOpen(false);
    setPickerWorkstream(workstreamId);
    setPickerOpen(true);
  }, []);

  const setDraftWorkstream = useCallback((workstreamId: string | null) => {
    setPane((current) => (current.sessionId ? current : { ...current, workstreamId }));
  }, []);

  const workstreamCwds = useMemo(() => {
    const byWorkstream: Record<string, string[]> = {};
    for (const session of liveSessions) {
      const id = shared.assignments[session.sessionId];
      if (!id || !session.cwd) continue;
      const list = (byWorkstream[id] ??= []);
      if (!list.includes(session.cwd)) list.push(session.cwd);
    }
    return byWorkstream;
  }, [liveSessions, shared.assignments]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (!compact || !drawerOpen || paletteOpen || pickerOpen) return;
        event.preventDefault();
        event.stopPropagation();
        setDrawerOpen(false);
        return;
      }

      if (!event.metaKey && !event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        setPaletteOpen((value) => !value);
      } else if (key === "b") {
        event.preventDefault();
        if (compact) setDrawerOpen((value) => !value);
        else setRailHidden((value) => !value);
      } else if (key === "m") {
        event.preventDefault();
        openView({ kind: "mission" });
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [compact, drawerOpen, openView, paletteOpen, pickerOpen]);

  return (
    <div
      className={`${styles.shell} ${railHidden || reading ? styles.collapsed : ""} ${drawerOpen ? styles.drawerOpen : ""}`}
    >
      {drawerOpen && (
        <button
          aria-label="Close the sidebar"
          className={styles.scrim}
          onClick={() => setDrawerOpen(false)}
          type="button"
        />
      )}

      <div className={styles.rail}>
        <Sidebar
          activeSessionId={view.kind === "chat" && !peeking ? activeSessionId : null}
          activeView={peeking && returnTo ? returnTo : view}
          loadError={loadError}
          notify={notify}
          onBrowseProjects={() => {
            setDrawerOpen(false);
            setPaletteOpen(true);
          }}
          onCreateWorkstream={() => setDrawerOpen(false)}
          onJump={() => {
            setDrawerOpen(false);
            setPaletteOpen(true);
          }}
          onNewChat={newChat}
          onOpenMission={() => openView({ kind: "mission" })}
          onOpenWorkstream={(id) => openView({ id, kind: "workstream" })}
          onSelect={openSession}
          onToggle={() => setRailOpen(false)}
          sessions={liveSessions}
        />
      </div>

      <div
        className={`${styles.content} ${view.kind === "chat" && board ? (peeking ? styles.peek : styles.full) : ""}`}
        ref={contentRef}
      >
        {board && (
          <div className={styles.board} inert={view.kind === "chat" && !peeking}>
            {board.kind === "mission" ? (
              <MissionControl
                attention={attention}
                beside={peeking}
                hidden={view.kind === "chat" && !peeking}
                onNewChat={newChat}
                onOpenWorkstream={(id) => openView({ id, kind: "workstream" })}
                onSelect={openFromBoard}
                onToggleSidebar={() => setRailOpen(true)}
                selectedId={peeking ? activeSessionId : null}
                sessions={liveSessions}
                sidebarHidden={railHidden}
              />
            ) : (
              <WorkstreamBoard
                attention={attention}
                beside={peeking}
                key={board.id}
                onClosed={() => openView({ kind: "chat" })}
                onNewChat={(id) => newChat(id)}
                onSelect={openFromBoard}
                onToggleSidebar={() => setRailOpen(true)}
                selectedId={peeking ? activeSessionId : null}
                sessions={liveSessions}
                sidebarHidden={railHidden}
                workstreamId={board.id}
              />
            )}
          </div>
        )}

        {view.kind === "chat" && (
          <div
            className={`${styles.session} ${dragPeek !== null ? styles.resizing : ""}`}
            ref={sessionRef}
            style={
              peeking && peekPct !== null ? { flexBasis: `max(${peekPct}%, 440px)` } : undefined
            }
          >
            {peeking && (
              <div
                aria-label="Resize the session pane"
                aria-orientation="vertical"
                aria-valuemax={PEEK_PANE_MAX}
                aria-valuemin={PEEK_PANE_MIN}
                aria-valuenow={peekPct === null ? undefined : Math.round(peekPct)}
                className={styles.resizer}
                onDoubleClick={() => savePeek(null)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft") savePeek(currentPeek() + 5);
                  if (event.key === "ArrowRight") savePeek(currentPeek() - 5);
                }}
                onPointerDown={startPeekResize}
                role="separator"
                tabIndex={0}
                title="Drag to resize. Double-click to reset"
              />
            )}
            <ChatPane
              attention={attention}
              home={home}
              key={paneKey}
              mode={mode}
              models={models}
              nav={nav}
              onDraftWorkstream={setDraftWorkstream}
              onModeChange={setMode}
              onOpenPalette={() => setPaletteOpen(true)}
              onReadingChange={setReading}
              onSessionCreated={onSessionCreated}
              onToggleSidebar={() => setRailOpen(true)}
              sidebarHidden={railHidden || reading}
              summary={summary}
              target={target}
            />
          </div>
        )}
      </div>

      {paletteOpen && (
        <CommandPalette
          onClose={() => setPaletteOpen(false)}
          onNewChat={() => newChat(null)}
          onNewChatIn={(project) => newChatIn(project.cwd)}
          onSelect={openSession}
          projects={liveProjects}
          sessions={liveSessions}
        />
      )}

      <FolderPicker
        folders={folders}
        home={home}
        onClose={() => setPickerOpen(false)}
        onPick={pickFolder}
        open={pickerOpen}
        workstreamCwds={workstreamCwds}
        workstreamId={pickerWorkstream}
      />
    </div>
  );
}
