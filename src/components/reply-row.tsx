"use client";

import CircularProgress from "@mui/material/CircularProgress";
import { memo, useEffect, useMemo, useRef, useState } from "react";

import { type Reply, replyPreview, taskCards } from "@/client/replies";
import type { TaskNotice, Turn } from "@/lib/types";

import { IconCards, IconChevronRight, IconLayerGroup, IconNotes } from "./icons";
import { Markdown } from "./markdown";
import styles from "./reply-row.module.css";
import { TimeStamp } from "./time-stamp";
import { TASK_KINDS, TASK_STATUS, usageParts } from "./task-card";
import { TurnBubble } from "./turn-bubble";

function toolCount(tools: number): string {
  return `${tools} tool call${tools === 1 ? "" : "s"}`;
}

function ReplyRow({ onOpen, reply }: { onOpen: (id: string) => void; reply: Reply }) {
  const count = reply.cards?.length ?? 1;
  const stacked = count > 1;

  return (
    <div className={stacked ? styles.stack : undefined}>
      <button
        className={`${styles.row} ${stacked ? styles.stacked : ""}`}
        onClick={() => onOpen(reply.id)}
        type="button"
      >
        <span className={styles.glyph}>{stacked ? <IconCards /> : <IconNotes />}</span>
        <span className={styles.text}>
          <span className={styles.title}>{replyPreview(reply.text)}</span>
          <span className={styles.meta}>
            <span className={styles.count}>
              {count} card{count === 1 ? "" : "s"}
            </span>
            {reply.tools > 0 && ` · ${toolCount(reply.tools)}`}
          </span>
        </span>
        <IconChevronRight className={styles.chevron} />
      </button>
    </div>
  );
}

function ShortReply({
  available,
  onOpen,
  reply,
}: {
  available: number;
  onOpen: (id: string) => void;
  reply: Reply;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || available <= 0) return;
    const observer = new ResizeObserver(() => {
      if (node.offsetHeight <= available) return;
      observer.disconnect();
      setTall(true);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [available]);

  if (tall) return <ReplyRow onOpen={onOpen} reply={reply} />;
  return (
    <div className={styles.short} ref={ref}>
      <Markdown text={reply.text} />
    </div>
  );
}

function ProgressRow({
  onToggle,
  open,
  reply,
}: {
  onToggle: (key: string) => void;
  open: boolean;
  reply: Reply;
}) {
  const hint = open ? "tap to hide" : "tap to see progress";
  const so = reply.live ? " so far" : "";

  return (
    <button
      aria-expanded={open}
      className={`${styles.row} ${reply.live ? styles.working : ""}`}
      onClick={() => onToggle(reply.key)}
      type="button"
    >
      <span className={styles.glyph}>
        {reply.live ? <CircularProgress size={16} /> : <IconLayerGroup />}
      </span>
      <span className={styles.text}>
        <span className={`${styles.title} ${reply.live ? styles.shimmer : ""}`}>
          {reply.live ? "Claude is working…" : "Progress"}
        </span>
        <span className={styles.meta}>
          {reply.tools > 0 ? `${toolCount(reply.tools)}${so} · ` : ""}
          {hint}
        </span>
      </span>
      <IconChevronRight className={`${styles.chevron} ${open ? styles.open : ""}`} />
    </button>
  );
}

function sameReply(a: Reply, b: Reply): boolean {
  return (
    a.id === b.id &&
    a.key === b.key &&
    a.turns.length === b.turns.length &&
    a.turns.every((turn, index) => turn === b.turns[index]) &&
    a.text === b.text &&
    a.tools === b.tools &&
    a.live === b.live &&
    a.cards === b.cards &&
    a.timestamp === b.timestamp
  );
}

export const ReplyEntry = memo(
  function ReplyEntry({
    available,
    expanded,
    onOpen,
    onToggle,
    reply,
    streaming,
  }: {
    available: number;
    expanded: boolean;
    onOpen: (id: string) => void;
    onToggle: (key: string) => void;
    reply: Reply;
    streaming: Turn | null;
  }) {
    if (expanded) {
      return (
        <div className={styles.progress}>
          <ProgressRow onToggle={onToggle} open reply={reply} />
          {reply.turns.map((turn, index) => (
            <TurnBubble key={index} live={turn === streaming} turn={turn} />
          ))}
        </div>
      );
    }

    if (reply.live) return <ProgressRow onToggle={onToggle} open={false} reply={reply} />;

    return (
      <div className={styles.entry}>
        <TimeStamp className={styles.stamp} iso={reply.timestamp} />
        {!reply.text ? (
          <div className={styles.empty}>
            <IconLayerGroup />
            {reply.tools > 0 ? `${toolCount(reply.tools)}, no reply text` : "No reply text"}
          </div>
        ) : reply.cards ? (
          <ReplyRow onOpen={onOpen} reply={reply} />
        ) : (
          <ShortReply available={available} key={available} onOpen={onOpen} reply={reply} />
        )}
      </div>
    );
  },
  (a, b) =>
    a.available === b.available &&
    a.expanded === b.expanded &&
    a.onOpen === b.onOpen &&
    a.onToggle === b.onToggle &&
    a.streaming === b.streaming &&
    sameReply(a.reply, b.reply),
);

export const TaskRow = memo(function TaskRow({
  onOpen,
  task,
}: {
  onOpen: (id: string) => void;
  task: TaskNotice;
}) {
  const count = useMemo(() => taskCards(task).length, [task]);
  const stacked = count > 1;
  const usage = usageParts(task);

  return (
    <div className={stacked ? styles.stack : undefined}>
      <button
        className={[styles.row, styles.task, styles[task.status], stacked ? styles.stacked : ""]
          .filter(Boolean)
          .join(" ")}
        onClick={() => onOpen(task.id)}
        type="button"
      >
        <span className={styles.glyph}>{TASK_KINDS[task.kind].glyph}</span>
        <span className={styles.text}>
          <span className={styles.title}>{task.title || TASK_KINDS[task.kind].name}</span>
          <span className={styles.meta}>
            <span className={styles.status}>{TASK_STATUS[task.status]}</span>
            {usage.map((part) => ` · ${part}`).join("")}
          </span>
        </span>
        <IconChevronRight className={styles.chevron} />
      </button>
    </div>
  );
});
