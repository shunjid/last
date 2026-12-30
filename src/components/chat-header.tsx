"use client";

import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListSubheader from "@mui/material/ListSubheader";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import { useColorScheme } from "@mui/material/styles";
import { useEffect, useRef, useState } from "react";

import { useBackClose } from "@/client/back";
import { usePins } from "@/client/pins";
import { useSharedState } from "@/client/shared-state";
import { assignSession } from "@/client/workstreams";
import { COMPACT_QUERY, PHONE_QUERY, useMediaQuery } from "@/client/use-media-query";
import { basename, homeRelative, tokens, truncateMiddle } from "@/lib/format";
import type { ResultStats } from "@/lib/types";

import { ChatHeaderSheet } from "./chat-header-sheet";
import styles from "./chat-header.module.css";
import {
  IconArrowBack,
  IconCloseFullscreen,
  IconOpenInFull,
  IconXmark,
  IconCards,
  IconCheck,
  IconCodeBranch,
  IconCopy,
  IconFolder,
  IconLayerGroup,
  IconMessages,
  IconMore,
  IconPen,
  IconPin,
  IconPinOutlined,
  IconReading,
  IconRefresh,
  IconQuestionAnswer,
  IconSearch,
  IconSidebar,
  IconSubAgent,
} from "./icons";
import { RenameSessionDialog } from "./rename-session-dialog";
import { THEME_OPTIONS, ThemeToggle } from "./theme-toggle";
import { WorkstreamMenu } from "./workstream-menu";

const WARN_AT = 80;
const DANGER_AT = 95;

function ContextMeter({ stats }: { stats: ResultStats | null }) {
  if (!stats?.contextWindow) return null;
  const used = (stats.inputTokens ?? 0) + (stats.outputTokens ?? 0) + (stats.cacheReadTokens ?? 0);
  const pct = Math.min(100, Math.round((used / stats.contextWindow) * 100));
  const level = pct >= DANGER_AT ? styles.contextDanger : pct >= WARN_AT ? styles.contextWarn : "";

  return (
    <Tooltip title={`${tokens(used)} of ${tokens(stats.contextWindow)} tokens in context`}>
      <span className={`${styles.chip} ${styles.contextMeter}`} tabIndex={0}>
        <span className={styles.contextTrack}>
          <span
            className={`${styles.contextFill} ${level}`}
            style={{ width: `${Math.max(pct, 3)}%` }}
          />
        </span>
        {pct}%
      </span>
    </Tooltip>
  );
}

export type ChatNav =
  | { kind: "drawer"; onClose: () => void; onExpand: () => void }
  | {
      color: string | null;
      kind: "full";
      label: string;
      onBack: () => void;
      onCollapse?: () => void;
    };

export function ChatHeader({
  attention,
  branch,
  busy,
  cardsView = false,
  contextStats,
  cwd,
  draftWorkstreamId,
  home,
  nav,
  onDraftWorkstream,
  onOpenAgents,
  onOpenFind,
  onOpenPalette,
  onOpenSideQuestions,
  onToggleCards,
  onToggleReading,
  onToggleSidebar,
  sessionId,
  sidebarHidden,
  title,
}: {
  attention: boolean;
  branch: string | null;
  busy: boolean;
  cardsView?: boolean;
  contextStats: ResultStats | null;
  cwd: string | null;
  draftWorkstreamId: string | null;
  home: string;
  nav?: ChatNav;
  onDraftWorkstream: (workstreamId: string | null) => void;
  onOpenAgents?: () => void;
  onOpenFind?: () => void;
  onOpenPalette: () => void;
  onOpenSideQuestions?: () => void;
  onToggleCards?: () => void;
  onToggleReading?: () => void;
  onToggleSidebar: () => void;
  sessionId: string | null;
  sidebarHidden: boolean;
  title: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { pins, toggle: togglePin } = usePins();
  const shared = useSharedState();
  const [workstreamAnchor, setWorkstreamAnchor] = useState<HTMLElement | null>(null);
  const workstreamId = sessionId ? (shared.assignments[sessionId] ?? null) : draftWorkstreamId;
  const workstream = shared.workstreams.find((item) => item.id === workstreamId) ?? null;
  const pinned = sessionId !== null && pins.includes(sessionId);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const menuOpen = menuAnchor !== null;
  const phone = useMediaQuery(PHONE_QUERY);
  const compact = useMediaQuery(COMPACT_QUERY);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const sheetShown = phone && sheetOpen;
  const { mode, setMode } = useColorScheme();
  const currentMode = mode ?? "system";
  useBackClose(menuOpen, () => setMenuAnchor(null));

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function copyId() {
    if (!sessionId) return;
    try {
      await navigator.clipboard.writeText(sessionId);
    } catch {
      return;
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  }

  return (
    <header
      className={`${styles.root} ${sidebarHidden ? styles.edge : ""} ${nav?.kind === "drawer" ? styles.inDrawer : ""}`}
    >
      {nav?.kind === "full" && compact ? (
        <Tooltip title={`Back to ${nav.label}`}>
          <IconButton
            aria-label={
              attention
                ? `Back to ${nav.label}. A session needs your answer`
                : `Back to ${nav.label}`
            }
            className={styles.tap}
            onClick={nav.onBack}
          >
            <IconArrowBack />
            {attention && <span aria-hidden className={styles.attention} />}
          </IconButton>
        </Tooltip>
      ) : (
        nav?.kind !== "drawer" && (
          <Tooltip
            title={
              attention
                ? "Show the sidebar (⌘B). A session needs your answer"
                : "Show the sidebar (⌘B)"
            }
          >
            <IconButton
              aria-label={
                attention ? "Show the sidebar. A session needs your answer" : "Show the sidebar"
              }
              className={`${styles.tap} ${sidebarHidden ? "" : styles.drawerOnly}`}
              onClick={onToggleSidebar}
            >
              <IconSidebar />
              {attention && <span aria-hidden className={styles.attention} />}
            </IconButton>
          </Tooltip>
        )
      )}
      {nav?.kind === "full" && !compact && (
        <button className={styles.back} onClick={nav.onBack} type="button">
          <IconArrowBack />
          Back to
          {nav.color && (
            <span
              aria-hidden
              className={styles.workstreamSwatch}
              style={{ background: nav.color }}
            />
          )}
          <span className={styles.backLabel}>{nav.label}</span>
        </button>
      )}

      <div className={styles.identity}>
        {phone ? (
          <button
            aria-expanded={sheetShown}
            aria-haspopup="dialog"
            className={`${styles.title} ${styles.titleButton}`}
            onClick={() => setSheetOpen(true)}
            type="button"
          >
            {busy && <span aria-label="Live" className={styles.livePhone} role="img" />}
            {title}
          </button>
        ) : (
          <span className={styles.title}>{title}</span>
        )}
        {!phone && (
          <span className={styles.chips}>
            <span className={`${styles.chip} ${styles.pathChip}`} title={cwd ?? undefined}>
              <IconFolder />
              <span className={`${styles.chipLabel} ${styles.fullPath}`}>
                {truncateMiddle(homeRelative(cwd, home), 46)}
              </span>
              <span className={`${styles.chipLabel} ${styles.repoName}`}>
                {cwd ? basename(cwd) : "unknown"}
              </span>
            </span>
            <Tooltip title={workstream ? "Change the workstream" : "Add this chat to a workstream"}>
              <button
                aria-haspopup="menu"
                aria-label={
                  workstream ? `Workstream ${workstream.name}. Change it` : "Add to a workstream"
                }
                className={`${styles.chip} ${styles.workstreamChip}`}
                onClick={(event) => setWorkstreamAnchor(event.currentTarget)}
                type="button"
              >
                {workstream ? (
                  <span
                    aria-hidden
                    className={styles.workstreamSwatch}
                    style={{ background: workstream.color }}
                  />
                ) : (
                  <IconLayerGroup />
                )}
                <span className={styles.chipLabel}>
                  {workstream ? truncateMiddle(workstream.name, 28) : "Workstream"}
                </span>
              </button>
            </Tooltip>
            {branch && (
              <span className={`${styles.chip} ${styles.branchChip}`}>
                <IconCodeBranch />
                <span className={styles.chipLabel}>{truncateMiddle(branch, 28)}</span>
              </span>
            )}
            <ContextMeter stats={contextStats} />
            {sessionId && (
              <Tooltip title="Copy the session id, then run claude --resume in your terminal">
                <button
                  aria-label={copied ? "Session id copied" : "Copy the session id"}
                  className={`${styles.chip} ${styles.idChip} ${styles.fineOnly} ${copied ? styles.copied : ""}`}
                  onClick={() => void copyId()}
                  type="button"
                >
                  {copied ? <IconCheck /> : <IconCopy />}
                  {sessionId.slice(0, 8)}
                </button>
              </Tooltip>
            )}
            {sessionId && (
              <Tooltip title={pinned ? "Unpin this session" : "Pin this session to the sidebar"}>
                <button
                  aria-label={pinned ? "Unpin this session" : "Pin this session"}
                  aria-pressed={pinned}
                  className={`${styles.chip} ${styles.idChip} ${styles.pinChip} ${styles.fineOnly} ${pinned ? styles.pinned : ""}`}
                  onClick={() => togglePin(sessionId)}
                  type="button"
                >
                  {pinned ? <IconPin /> : <IconPinOutlined />}
                </button>
              </Tooltip>
            )}
            {busy && (
              <span className={styles.live}>
                <span className={styles.pulse} />
                live
              </span>
            )}
          </span>
        )}
        <span className={styles.status} role="status">
          {copied ? "Session id copied to the clipboard" : ""}
        </span>
      </div>

      <div className={styles.actions}>
        {!phone && onOpenAgents && (
          <Tooltip title="Sub-agents">
            <IconButton aria-label="Show sub-agents" className={styles.tap} onClick={onOpenAgents}>
              <IconSubAgent />
            </IconButton>
          </Tooltip>
        )}
        {!phone && onOpenSideQuestions && (
          <Tooltip title="Side questions">
            <IconButton
              aria-label="Show side questions"
              className={styles.tap}
              onClick={onOpenSideQuestions}
            >
              <IconQuestionAnswer />
            </IconButton>
          </Tooltip>
        )}
        {!phone && onOpenFind && (
          <button
            aria-label="Search this session"
            className={`${styles.palette} ${styles.find}`}
            onClick={onOpenFind}
            type="button"
          >
            <IconSearch />
            <span className={styles.paletteLabel}>Search this session</span>
            <kbd className={styles.key}>⌘F</kbd>
          </button>
        )}
        <button
          aria-label="Jump to a session"
          className={`${styles.palette} ${styles.wideOnly}`}
          onClick={onOpenPalette}
          type="button"
        >
          <IconMessages />
          <span className={styles.paletteLabel}>Jump to a session</span>
          <kbd className={styles.key}>⌘K</kbd>
        </button>
        <ThemeToggle className={styles.fineOnly} />
        <Tooltip title="More actions">
          <IconButton
            aria-controls={!phone && menuOpen ? "chat-header-menu" : undefined}
            aria-expanded={phone ? sheetShown : menuOpen}
            aria-haspopup={phone ? "dialog" : "menu"}
            aria-label="More actions"
            className={`${styles.tap} ${styles.more}`}
            onClick={(event) => {
              if (phone) setSheetOpen(true);
              else setMenuAnchor(event.currentTarget);
            }}
          >
            <IconMore />
          </IconButton>
        </Tooltip>
        {nav?.kind === "drawer" && (
          <>
            <Tooltip title="Open in full">
              <IconButton aria-label="Open in full" className={styles.tap} onClick={nav.onExpand}>
                <IconOpenInFull fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title="Close">
              <IconButton aria-label="Close" className={styles.tap} onClick={nav.onClose}>
                <IconXmark />
              </IconButton>
            </Tooltip>
          </>
        )}
        {nav?.kind === "full" && nav.onCollapse && (
          <Tooltip title="Show beside the board">
            <IconButton
              aria-label="Show beside the board"
              className={styles.tap}
              onClick={nav.onCollapse}
            >
              <IconCloseFullscreen fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </div>

      <WorkstreamMenu
        anchor={workstreamAnchor}
        current={workstreamId}
        newName={title}
        onClose={() => setWorkstreamAnchor(null)}
        onPick={(id) => {
          if (sessionId) assignSession(sessionId, id);
          else onDraftWorkstream(id);
        }}
      />

      <Menu
        anchorEl={menuAnchor}
        anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
        className={styles.menu}
        id="chat-header-menu"
        onClose={() => setMenuAnchor(null)}
        open={menuOpen}
        transformOrigin={{ horizontal: "right", vertical: "top" }}
        variant="menu"
      >
        {onToggleReading && (
          <MenuItem
            className={styles.menuItem}
            onClick={() => {
              setMenuAnchor(null);
              onToggleReading();
            }}
          >
            <IconReading />
            Reading mode
            <span className={styles.menuMeta}>⌘.</span>
          </MenuItem>
        )}
        {onToggleCards && (
          <MenuItem
            aria-checked={cardsView}
            className={styles.menuItem}
            onClick={() => {
              setMenuAnchor(null);
              onToggleCards();
            }}
            role="menuitemcheckbox"
          >
            <IconCards />
            Cards view
            {cardsView && <IconCheck className={styles.menuCheck} />}
          </MenuItem>
        )}
        {sessionId && (
          <MenuItem
            className={`${styles.menuItem} ${copied ? styles.menuCopied : ""}`}
            onClick={() => void copyId()}
          >
            {copied ? <IconCheck /> : <IconCopy />}
            {copied ? "Session id copied" : "Copy the session id"}
            <span className={styles.menuMeta}>{sessionId.slice(0, 8)}</span>
          </MenuItem>
        )}
        {sessionId && (
          <MenuItem
            className={styles.menuItem}
            onClick={() => {
              setMenuAnchor(null);
              togglePin(sessionId);
            }}
          >
            {pinned ? <IconPin /> : <IconPinOutlined />}
            {pinned ? "Unpin this session" : "Pin this session"}
          </MenuItem>
        )}
        {sessionId && (
          <MenuItem
            className={styles.menuItem}
            onClick={() => {
              setMenuAnchor(null);
              setRenaming(true);
            }}
          >
            <IconPen />
            Rename this session
          </MenuItem>
        )}
        <MenuItem
          className={styles.menuItem}
          onClick={() => {
            setMenuAnchor(null);
            window.location.reload();
          }}
        >
          <IconRefresh />
          Refresh
        </MenuItem>
        <Divider />
        <ListSubheader aria-hidden className={styles.menuHead}>
          Theme
        </ListSubheader>
        {THEME_OPTIONS.map((option) => (
          <MenuItem
            className={styles.menuItem}
            key={option.value}
            onClick={() => {
              setMode(option.value);
              setMenuAnchor(null);
            }}
            role="menuitemradio"
            selected={currentMode === option.value}
          >
            {option.icon}
            {option.label}
            {currentMode === option.value && <IconCheck className={styles.menuCheck} />}
          </MenuItem>
        ))}
      </Menu>

      <ChatHeaderSheet
        branch={branch}
        cardsView={cardsView}
        contextStats={contextStats}
        copied={copied}
        cwd={cwd}
        home={home}
        onChangeWorkstream={setWorkstreamAnchor}
        onClose={() => setSheetOpen(false)}
        onCopyId={() => void copyId()}
        onOpenAgents={onOpenAgents}
        onOpenFind={onOpenFind}
        onOpenPalette={onOpenPalette}
        onOpenSideQuestions={onOpenSideQuestions}
        onRename={() => setRenaming(true)}
        onToggleCards={onToggleCards}
        onTogglePin={() => {
          if (sessionId) togglePin(sessionId);
        }}
        onToggleReading={onToggleReading}
        open={sheetShown}
        pinned={pinned}
        sessionId={sessionId}
        title={title}
        workstream={workstream}
      />

      {renaming && sessionId && (
        <RenameSessionDialog
          initialTitle={title}
          onClose={() => setRenaming(false)}
          sessionId={sessionId}
        />
      )}
    </header>
  );
}
