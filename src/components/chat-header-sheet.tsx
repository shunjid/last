"use client";

import SwipeableDrawer from "@mui/material/SwipeableDrawer";
import { useColorScheme } from "@mui/material/styles";
import type { ReactNode } from "react";

import { useBackClose } from "@/client/back";
import { homeRelative, tokens } from "@/lib/format";
import type { ResultStats } from "@/lib/types";

import styles from "./chat-header-sheet.module.css";
import {
  IconCards,
  IconCheck,
  IconCodeBranch,
  IconCopy,
  IconFolder,
  IconLayerGroup,
  IconMessages,
  IconPen,
  IconPin,
  IconPinOutlined,
  IconQuestionAnswer,
  IconReading,
  IconRefresh,
  IconSearch,
  IconSubAgent,
} from "./icons";
import { THEME_OPTIONS } from "./theme-toggle";

const THEME_SHORT: Record<string, string> = { dark: "Dark", light: "Light", system: "System" };

function Action({
  active = false,
  icon,
  label,
  onClick,
}: {
  active?: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-pressed={active || undefined}
      className={`${styles.action} ${active ? styles.active : ""}`}
      onClick={onClick}
      type="button"
    >
      <span className={styles.actionIcon}>{icon}</span>
      <span className={styles.actionLabel}>{label}</span>
    </button>
  );
}

export function ChatHeaderSheet({
  branch,
  cardsView,
  contextStats,
  copied,
  cwd,
  home,
  onChangeWorkstream,
  onClose,
  onCopyId,
  onOpenAgents,
  onOpenFind,
  onOpenPalette,
  onOpenSideQuestions,
  onRename,
  onTogglePin,
  onToggleCards,
  onToggleReading,
  open,
  pinned,
  sessionId,
  title,
  workstream,
}: {
  branch: string | null;
  cardsView: boolean;
  contextStats: ResultStats | null;
  copied: boolean;
  cwd: string | null;
  home: string;
  onChangeWorkstream: (anchor: HTMLElement) => void;
  onClose: () => void;
  onCopyId: () => void;
  onOpenAgents?: () => void;
  onOpenFind?: () => void;
  onOpenPalette: () => void;
  onOpenSideQuestions?: () => void;
  onRename: () => void;
  onTogglePin: () => void;
  onToggleCards?: () => void;
  onToggleReading?: () => void;
  open: boolean;
  pinned: boolean;
  sessionId: string | null;
  title: string;
  workstream: { color: string; name: string } | null;
}) {
  const { mode, setMode } = useColorScheme();
  const currentMode = mode ?? "system";
  useBackClose(open, onClose);

  const run = (action: () => void) => () => {
    onClose();
    action();
  };

  const used = contextStats?.contextWindow
    ? (contextStats.inputTokens ?? 0) +
      (contextStats.outputTokens ?? 0) +
      (contextStats.cacheReadTokens ?? 0)
    : 0;
  const pct = contextStats?.contextWindow
    ? Math.min(100, Math.round((used / contextStats.contextWindow) * 100))
    : null;

  return (
    <SwipeableDrawer
      anchor="bottom"
      disableSwipeToOpen
      onClose={onClose}
      onOpen={() => undefined}
      open={open}
      slotProps={{
        root: { className: styles.sheet },
        paper: { "aria-label": "Session", className: styles.paper, role: "dialog" },
      }}
    >
      <span aria-hidden className={styles.grab} />
      <p className={styles.title}>{title}</p>

      <div className={styles.rows}>
        <div className={styles.row}>
          {workstream ? (
            <span aria-hidden className={styles.swatch} style={{ background: workstream.color }} />
          ) : (
            <IconLayerGroup />
          )}
          <span className={`${styles.value} ${styles.sans}`}>
            {workstream ? workstream.name : "General"}
          </span>
          <button
            className={styles.rowAction}
            onClick={(event) => onChangeWorkstream(event.currentTarget)}
            type="button"
          >
            {workstream ? "Change" : "Add"}
          </button>
        </div>
        <div className={styles.row}>
          <IconFolder />
          <span className={styles.value}>{homeRelative(cwd, home)}</span>
        </div>
        {branch && (
          <div className={styles.row}>
            <IconCodeBranch />
            <span className={styles.value}>{branch}</span>
          </div>
        )}
        {pct !== null && contextStats?.contextWindow && (
          <div className={styles.row}>
            <span aria-hidden className={styles.track}>
              <span
                className={`${styles.fill} ${pct >= 95 ? styles.danger : pct >= 80 ? styles.warn : ""}`}
                style={{ width: `${Math.max(pct, 3)}%` }}
              />
            </span>
            <span className={`${styles.value} ${styles.sans}`}>
              {pct}% context · {tokens(used)} of {tokens(contextStats.contextWindow)}
            </span>
          </div>
        )}
        {sessionId && (
          <div className={styles.row}>
            {copied ? <IconCheck /> : <IconCopy />}
            <span className={styles.value}>{sessionId.slice(0, 8)}</span>
            <button
              aria-label={copied ? "Session id copied" : "Copy the session id"}
              className={`${styles.rowAction} ${copied ? styles.copied : ""}`}
              onClick={onCopyId}
              type="button"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
      </div>

      <div className={styles.divider} />

      <div className={styles.grid}>
        {onOpenFind && <Action icon={<IconSearch />} label="Search" onClick={run(onOpenFind)} />}
        <Action icon={<IconMessages />} label="Jump to" onClick={run(onOpenPalette)} />
        {onOpenAgents && (
          <Action icon={<IconSubAgent />} label="Sub-agents" onClick={run(onOpenAgents)} />
        )}
        {onOpenSideQuestions && (
          <Action
            icon={<IconQuestionAnswer />}
            label="Side Qs"
            onClick={run(onOpenSideQuestions)}
          />
        )}
        {onToggleReading && (
          <Action icon={<IconReading />} label="Reading" onClick={run(onToggleReading)} />
        )}
        {onToggleCards && (
          <Action
            active={cardsView}
            icon={<IconCards />}
            label="Cards"
            onClick={run(onToggleCards)}
          />
        )}
        {sessionId && (
          <Action
            active={pinned}
            icon={pinned ? <IconPin /> : <IconPinOutlined />}
            label={pinned ? "Unpin" : "Pin"}
            onClick={run(onTogglePin)}
          />
        )}
        {sessionId && <Action icon={<IconPen />} label="Rename" onClick={run(onRename)} />}
        <Action icon={<IconRefresh />} label="Refresh" onClick={() => window.location.reload()} />
      </div>

      <p className={styles.head} id="chat-sheet-theme">
        Theme
      </p>
      <div aria-labelledby="chat-sheet-theme" className={styles.segment} role="radiogroup">
        {THEME_OPTIONS.map((option) => (
          <button
            aria-checked={currentMode === option.value}
            className={`${styles.segmentItem} ${currentMode === option.value ? styles.on : ""}`}
            key={option.value}
            onClick={() => setMode(option.value)}
            role="radio"
            type="button"
          >
            {option.icon}
            {THEME_SHORT[option.value] ?? option.label}
          </button>
        ))}
      </div>
    </SwipeableDrawer>
  );
}
