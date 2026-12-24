"use client";

import { Fragment, memo, type ReactNode, useEffect, useRef } from "react";

import type { CommandMatch } from "@/client/commands";
import type { CommandStatus } from "@/client/use-commands";
import type { CommandChoice } from "@/lib/types";

import styles from "./command-menu.module.css";

export const COMMAND_MENU_ID = "composer-commands";

const NOTES: Record<CommandStatus, { empty: string; more: string | null }> = {
  failed: {
    empty: "Couldn't load the command list. Trying again…",
    more: "Couldn't load the full command list. Trying again…",
  },
  loading: { empty: "Loading commands…", more: "Loading more commands…" },
  ready: { empty: "No matching command", more: null },
};

export function commandOptionId(index: number) {
  return `${COMMAND_MENU_ID}-${index}`;
}

function marked(name: string, positions: number[]): ReactNode {
  if (positions.length === 0) return name;
  const hits = new Set(positions);
  const parts: ReactNode[] = [];
  let start = 0;
  for (let index = 1; index <= name.length; index++) {
    if (index < name.length && hits.has(index) === hits.has(start)) continue;
    const text = name.slice(start, index);
    parts.push(
      hits.has(start) ? (
        <mark className={styles.hit} key={start}>
          {text}
        </mark>
      ) : (
        <Fragment key={start}>{text}</Fragment>
      ),
    );
    start = index;
  }
  return parts;
}

const CommandRow = memo(function CommandRow({
  active,
  command,
  index,
  onHover,
  onPick,
  positions,
}: {
  active: boolean;
  command: CommandChoice;
  index: number;
  onHover: (index: number) => void;
  onPick: (command: CommandChoice) => void;
  positions: number[];
}) {
  return (
    <div
      aria-selected={active}
      className={`${styles.row} ${active ? styles.active : ""}`}
      id={commandOptionId(index)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onPick(command)}
      onMouseMove={() => {
        if (!active) onHover(index);
      }}
      role="option"
      title={command.description || undefined}
    >
      <span className={styles.head}>
        <span className={styles.name}>/{marked(command.name, positions)}</span>
        {command.argumentHint && <span className={styles.args}>{command.argumentHint}</span>}
        {command.source === "last" && <span className={styles.tag}>LAST</span>}
        {command.aliases.length > 0 && (
          <span className={styles.aliases}>
            {command.aliases.map((alias) => `/${alias}`).join(" ")}
          </span>
        )}
      </span>
      {command.description && <span className={styles.description}>{command.description}</span>}
    </div>
  );
});

export const CommandMenu = memo(function CommandMenu({
  active,
  commands,
  onHover,
  onPick,
  status,
}: {
  active: number;
  commands: CommandMatch[];
  onHover: (index: number) => void;
  onPick: (command: CommandChoice) => void;
  status: CommandStatus;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const note = commands.length === 0 ? NOTES[status].empty : NOTES[status].more;

  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`#${commandOptionId(active)}`);
    row?.scrollIntoView({ block: "nearest" });
  }, [active, commands]);

  return (
    <div className={styles.menu}>
      <div
        aria-label="Commands"
        className={styles.list}
        id={COMMAND_MENU_ID}
        ref={listRef}
        role="listbox"
      >
        {commands.map((match, index) => (
          <CommandRow
            active={index === active}
            command={match.command}
            index={index}
            key={match.command.name}
            onHover={onHover}
            onPick={onPick}
            positions={match.positions}
          />
        ))}
        {note && (
          <div className={styles.empty} role="status">
            {note}
          </div>
        )}
      </div>
      <div className={styles.foot}>
        <kbd className={styles.key}>↑↓</kbd> move · <kbd className={styles.key}>Tab</kbd> pick ·{" "}
        <kbd className={styles.key}>Esc</kbd> close
      </div>
    </div>
  );
});
