"use client";

import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import { useEffect, useMemo, useRef, useState } from "react";

import { useBackClose } from "@/client/back";
import { usePins } from "@/client/pins";
import { PHONE_QUERY, useMediaQuery } from "@/client/use-media-query";
import {
  assignSession,
  deleteWorkstream,
  setSessionDone,
  statusOf,
  updateWorkstream,
  useIsRunning,
  useWorkstreamGroups,
  type SessionStatus,
} from "@/client/workstreams";
import { relativeStamp, truncateMiddle } from "@/lib/format";
import type { SessionSummary } from "@/lib/types";

import {
  IconCodeBranch,
  IconMore,
  IconMoreHoriz,
  IconPlus,
  IconTriangleExclamation,
} from "./icons";
import { ViewHeader } from "./view-header";
import styles from "./workstream-board.module.css";
import { WorkstreamDialog } from "./workstream-dialog";
import { WorkstreamMenu } from "./workstream-menu";

const NOTES_SAVE_MS = 700;

const COLUMNS: Array<{ label: string; status: SessionStatus; empty: string }> = [
  { empty: "Nothing is waiting on you.", label: "Needs you", status: "waiting" },
  { empty: "Nothing is running.", label: "Running", status: "running" },
  { empty: "No paused chats.", label: "Paused", status: "idle" },
  { empty: "Mark a chat done from its ⋯ menu.", label: "Done", status: "done" },
];

function Notes({ id, notes }: { id: string; notes: string }) {
  const [value, setValue] = useState(notes);
  const [focused, setFocused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);

  useEffect(() => {
    if (!focused && !timer.current) setValue(notes);
  }, [focused, notes]);

  useEffect(
    () => () => {
      if (!timer.current) return;
      clearTimeout(timer.current);
      updateWorkstream(id, { notes: latest.current });
    },
    [id],
  );

  function change(next: string) {
    setValue(next);
    latest.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      updateWorkstream(id, { notes: next });
    }, NOTES_SAVE_MS);
  }

  return (
    <textarea
      aria-label="Shared notes"
      className={styles.notes}
      maxLength={20_000}
      onBlur={() => setFocused(false)}
      onChange={(event) => change(event.target.value)}
      onFocus={() => setFocused(true)}
      placeholder="What this work is for, decisions made, what comes next…"
      value={value}
    />
  );
}

export function WorkstreamBoard({
  attention,
  onClosed,
  onNewChat,
  onSelect,
  onToggleSidebar,
  sessions,
  sidebarHidden,
  workstreamId,
}: {
  attention: boolean;
  onClosed: () => void;
  onNewChat: (workstreamId: string) => void;
  onSelect: (session: SessionSummary) => void;
  onToggleSidebar: () => void;
  sessions: SessionSummary[];
  sidebarHidden: boolean;
  workstreamId: string;
}) {
  const { groups, state } = useWorkstreamGroups(sessions);
  const isRunning = useIsRunning();
  const { pins, toggle: togglePin } = usePins();
  const phone = useMediaQuery(PHONE_QUERY);
  const [tab, setTab] = useState<"chats" | "notes">("chats");
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [cardAnchor, setCardAnchor] = useState<HTMLElement | null>(null);
  const [cardSession, setCardSession] = useState<SessionSummary | null>(null);
  useBackClose(moreAnchor !== null, () => setMoreAnchor(null));
  useBackClose(confirmDelete, () => setConfirmDelete(false));

  const group = groups.find((item) => item.workstream.id === workstreamId);

  const columns = useMemo(() => {
    const byStatus = new Map<SessionStatus, SessionSummary[]>();
    for (const session of group?.sessions ?? []) {
      const status = statusOf(session, state, isRunning);
      byStatus.set(status, [...(byStatus.get(status) ?? []), session]);
    }
    return byStatus;
  }, [group, isRunning, state]);

  if (!group) {
    return (
      <section className={styles.root}>
        <ViewHeader
          attention={attention}
          onToggleSidebar={onToggleSidebar}
          sidebarHidden={sidebarHidden}
          title="Workstream not found"
        />
        <p className={styles.missing}>
          This workstream was deleted, maybe from another device.{" "}
          <button className={styles.link} onClick={onClosed} type="button">
            Go back
          </button>
        </p>
      </section>
    );
  }

  const { workstream } = group;
  const activity = group.sessions.slice(0, 10);

  return (
    <section className={styles.root}>
      <ViewHeader
        actions={
          <>
            <Button
              className={styles.wide}
              onClick={() => onNewChat(workstream.id)}
              startIcon={<IconPlus />}
              variant="contained"
            >
              New chat here
            </Button>
            <Tooltip title="New chat here">
              <IconButton
                aria-label="New chat in this workstream"
                className={styles.narrow}
                onClick={() => onNewChat(workstream.id)}
              >
                <IconPlus />
              </IconButton>
            </Tooltip>
            <Tooltip title="Workstream actions">
              <IconButton
                aria-label="Workstream actions"
                onClick={(event) => setMoreAnchor(event.currentTarget)}
              >
                <IconMore />
              </IconButton>
            </Tooltip>
          </>
        }
        attention={attention}
        onToggleSidebar={onToggleSidebar}
        sidebarHidden={sidebarHidden}
        subtitle={[
          `${group.sessions.length} chat${group.sessions.length === 1 ? "" : "s"}`,
          group.waiting ? `${group.waiting} waiting` : "",
          group.running ? `${group.running} running` : "",
          workstream.archived ? "archived" : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        swatch={workstream.color}
        title={workstream.name}
      />

      {phone && (
        <div aria-label="Board sections" className={styles.tabs} role="tablist">
          <button
            aria-selected={tab === "chats"}
            className={`${styles.tab} ${tab === "chats" ? styles.tabOn : ""}`}
            onClick={() => setTab("chats")}
            role="tab"
            type="button"
          >
            Chats · {group.sessions.length}
          </button>
          <button
            aria-selected={tab === "notes"}
            className={`${styles.tab} ${tab === "notes" ? styles.tabOn : ""}`}
            onClick={() => setTab("notes")}
            role="tab"
            type="button"
          >
            Notes &amp; activity
          </button>
        </div>
      )}

      <div className={styles.body}>
        {(!phone || tab === "chats") && (
          <div className={styles.board}>
            {COLUMNS.map((column) => {
              const list = columns.get(column.status) ?? [];
              return (
                <div className={styles.column} key={column.status}>
                  <h2 className={styles.columnHead}>
                    <span aria-hidden className={`${styles.dot} ${styles[column.status]}`} />
                    {column.label}
                    <span className={styles.columnCount}>{list.length}</span>
                  </h2>
                  {list.length === 0 && <p className={styles.empty}>{column.empty}</p>}
                  {list.map((session) => (
                    <div className={styles.cardWrap} key={session.sessionId}>
                      <button
                        className={styles.card}
                        onClick={() => onSelect(session)}
                        type="button"
                      >
                        <span className={styles.cardTitle}>{session.title}</span>
                        {session.waiting && (
                          <span className={styles.cardAsk}>
                            <IconTriangleExclamation />
                            needs your answer
                          </span>
                        )}
                        <span className={styles.cardMeta}>
                          <span>
                            {column.status === "running"
                              ? "working now"
                              : relativeStamp(session.lastModified)}
                          </span>
                          {session.gitBranch && (
                            <span className={styles.cardBranch}>
                              <IconCodeBranch />
                              {truncateMiddle(session.gitBranch, 24)}
                            </span>
                          )}
                          <span>{session.project}</span>
                        </span>
                      </button>
                      <button
                        aria-label={`Actions for ${session.title}`}
                        className={styles.cardMore}
                        onClick={(event) => {
                          setCardSession(session);
                          setCardAnchor(event.currentTarget);
                        }}
                        type="button"
                      >
                        <IconMoreHoriz />
                      </button>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}

        {(!phone || tab === "notes") && (
          <aside className={styles.side}>
            <div>
              <h2 className={styles.sideHead}>Shared notes</h2>
              <Notes id={workstream.id} key={workstream.id} notes={workstream.notes} />
              <p className={styles.hint}>
                Saved on this machine and shown on every device. Chats in this workstream that you
                run from LAST get these notes as their system prompt on every turn.
              </p>
            </div>
            <div>
              <h2 className={styles.sideHead}>Recent activity</h2>
              {activity.length === 0 ? (
                <p className={styles.hint}>No chats yet.</p>
              ) : (
                <ul className={styles.feed}>
                  {activity.map((session) => {
                    const status = statusOf(session, state, isRunning);
                    return (
                      <li key={session.sessionId}>
                        <time className={styles.feedTime}>
                          {relativeStamp(session.lastModified)}
                        </time>
                        <button
                          className={styles.feedItem}
                          onClick={() => onSelect(session)}
                          type="button"
                        >
                          <span className={styles.feedTitle}>{session.title}</span>
                          <span className={styles.feedStatus}>
                            {status === "waiting"
                              ? "needs your answer"
                              : status === "running"
                                ? "running"
                                : status === "done"
                                  ? "done"
                                  : "paused"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        )}
      </div>

      <Menu anchorEl={moreAnchor} onClose={() => setMoreAnchor(null)} open={moreAnchor !== null}>
        <MenuItem
          onClick={() => {
            setMoreAnchor(null);
            setRenaming(true);
          }}
        >
          Rename or recolour
        </MenuItem>
        <MenuItem
          onClick={() => {
            setMoreAnchor(null);
            updateWorkstream(workstream.id, { archived: !workstream.archived });
          }}
        >
          {workstream.archived ? "Unarchive" : "Archive"}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setMoreAnchor(null);
            setConfirmDelete(true);
          }}
        >
          Delete workstream…
        </MenuItem>
      </Menu>

      <WorkstreamMenu
        anchor={cardAnchor}
        current={cardSession ? (state.assignments[cardSession.sessionId] ?? null) : null}
        newName={cardSession?.title ?? ""}
        onClose={() => setCardAnchor(null)}
        onPick={(id) => {
          if (cardSession) assignSession(cardSession.sessionId, id);
        }}
        session={
          cardSession
            ? {
                done: state.done.includes(cardSession.sessionId),
                onDone: (done) => setSessionDone(cardSession.sessionId, done),
                onPin: () => togglePin(cardSession.sessionId),
                pinned: pins.includes(cardSession.sessionId),
              }
            : undefined
        }
      />

      {renaming && (
        <WorkstreamDialog
          action="Save"
          initialColor={workstream.color}
          initialName={workstream.name}
          onClose={() => setRenaming(false)}
          onSubmit={(name, color) => {
            setRenaming(false);
            updateWorkstream(workstream.id, { color, name });
          }}
          title="Rename workstream"
        />
      )}

      <Dialog maxWidth="xs" onClose={() => setConfirmDelete(false)} open={confirmDelete}>
        <DialogTitle>Delete {workstream.name}?</DialogTitle>
        <DialogContent className={styles.confirm}>
          Its {group.sessions.length} chat{group.sessions.length === 1 ? "" : "s"} move to Other
          chats and its notes are deleted. The chats themselves stay on disk.
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setConfirmDelete(false)}>
            Cancel
          </Button>
          <Button
            color="error"
            onClick={() => {
              setConfirmDelete(false);
              deleteWorkstream(workstream.id);
              onClosed();
            }}
            variant="contained"
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </section>
  );
}
