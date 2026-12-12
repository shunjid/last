"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { replaceUrl, useBackClose } from "@/client/back";
import { migrateLocalStorage } from "@/client/migrate-local";
import { nextDraftId, type ChatTarget } from "@/client/use-chat";
import { COMPACT_QUERY, useMediaQuery } from "@/client/use-media-query";
import { useModels } from "@/client/use-models";
import { useNotify } from "@/client/use-notify";
import { useSessionList, type SessionListPush } from "@/client/use-session-list";
import { useSharedState } from "@/client/shared-state";
import {
  DEFAULT_MODE,
  type FolderChoice,
  type PermissionMode,
  type ProjectSummary,
  type SessionSummary,
} from "@/lib/types";

import { ChatPane } from "./chat-pane";
import { CommandPalette } from "./command-palette";
import { FolderPicker } from "./folder-picker";
import { MissionControl } from "./mission-control";
import { Sidebar, type SidebarView } from "./sidebar";
import { WorkstreamBoard } from "./workstream-board";
import styles from "./workspace.module.css";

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
  const [mode, setMode] = useState<PermissionMode>(DEFAULT_MODE);
  const models = useModels();
  const compact = useMediaQuery(COMPACT_QUERY);

  const onSessionCreated = useCallback((sessionId: string) => setCreatedId(sessionId), []);

  useBackClose(compact && drawerOpen, () => setDrawerOpen(false));

  useSessionList(setPushed);

  useEffect(() => {
    void migrateLocalStorage();
  }, []);

  const liveSessions = pushed?.sessions ?? sessions;
  const liveProjects = pushed?.projects ?? projects;
  const activeSessionId = pane.sessionId ?? createdId;

  useEffect(() => {
    if (view.kind !== "chat") {
      replaceUrl("/");
    } else if (activeSessionId) {
      replaceUrl(`/sessions/${encodeURIComponent(activeSessionId)}`);
    } else {
      const query = new URLSearchParams({ cwd: pane.cwd, new: "1" });
      if (pane.workstreamId) query.set("workstream", pane.workstreamId);
      replaceUrl(`/?${query.toString()}`);
    }
  }, [activeSessionId, pane.cwd, pane.workstreamId, view.kind]);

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

  const openSession = useCallback((session: SessionSummary) => {
    setCreatedId(null);
    setPane(newPane(session.cwd ?? session.project, session.sessionId));
    setPaneKey((value) => value + 1);
    setView({ kind: "chat" });
    setDrawerOpen(false);
  }, []);

  const openView = useCallback((next: SidebarView) => {
    setView(next);
    setDrawerOpen(false);
  }, []);

  const openSessionId = useCallback(
    (sessionId: string) => {
      const found = liveSessions.find((session) => session.sessionId === sessionId);
      if (found) openSession(found);
    },
    [liveSessions, openSession],
  );

  const notify = useNotify(liveSessions, activeSessionId, openSessionId);

  const newChatIn = useCallback((cwd: string, workstreamId: string | null = null) => {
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
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [compact, drawerOpen, paletteOpen, pickerOpen]);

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
          activeSessionId={view.kind === "chat" ? activeSessionId : null}
          activeView={view}
          loadError={loadError}
          notify={notify}
          onBrowseProjects={() => {
            setDrawerOpen(false);
            setPaletteOpen(true);
          }}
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

      {view.kind === "mission" && (
        <MissionControl
          attention={attention}
          onNewChat={() => newChat(null)}
          onOpenWorkstream={(id) => openView({ id, kind: "workstream" })}
          onSelect={openSession}
          onToggleSidebar={() => setRailOpen(true)}
          sessions={liveSessions}
          sidebarHidden={railHidden}
        />
      )}

      {view.kind === "workstream" && (
        <WorkstreamBoard
          attention={attention}
          key={view.id}
          onClosed={() => openView({ kind: "chat" })}
          onNewChat={(id) => newChat(id)}
          onSelect={openSession}
          onToggleSidebar={() => setRailOpen(true)}
          sessions={liveSessions}
          sidebarHidden={railHidden}
          workstreamId={view.id}
        />
      )}

      {view.kind === "chat" && (
        <ChatPane
          attention={attention}
          home={home}
          key={paneKey}
          mode={mode}
          models={models}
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
      )}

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
