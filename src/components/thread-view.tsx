"use client";

import Button from "@mui/material/Button";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  clearFindHighlights,
  type FindHit,
  findHits,
  FindTarget,
  paintFind,
  revealFind,
} from "@/client/find";
import { OpenCards } from "@/client/open-cards";
import { Reading } from "@/client/reading";
import { collectReplies, taskCards } from "@/client/replies";
import type { ChatView } from "@/client/use-chat";
import { cost, duration, tokens } from "@/lib/format";
import type { PermissionAsk, ResultStats, ThreadItem } from "@/lib/types";

import { ActivityLine } from "./activity-line";
import { AnswerDeck, type DeckReply } from "./answer-deck";
import { FindBar } from "./find-bar";
import { IconArrowDown, IconCircleExclamation, IconLayerGroup, IconRefresh } from "./icons";
import { PermissionCard } from "./permission-card";
import { ReplyEntry, TaskRow } from "./reply-row";
import { TASK_KINDS, TaskCard } from "./task-card";
import styles from "./thread-view.module.css";
import { TurnBubble } from "./turn-bubble";

const BOTTOM_SLACK = 96;
const REPIN_SLACK = 24;
const AUTO_GRACE_MS = 1_200;
const DRAG_SLACK = 12;
const TAP_IGNORE = "a, button, input, label, pre, select, summary, textarea, [role='button']";

function StatsRow({ stats }: { stats: ResultStats }) {
  const parts: string[] = [];
  if (stats.durationMs > 0) parts.push(duration(stats.durationMs));
  if (stats.numTurns > 0) parts.push(`${stats.numTurns} step${stats.numTurns === 1 ? "" : "s"}`);
  if (stats.inputTokens !== null) parts.push(`${tokens(stats.inputTokens)} in`);
  if (stats.outputTokens !== null) parts.push(`${tokens(stats.outputTokens)} out`);
  if (stats.cacheReadTokens) parts.push(`${tokens(stats.cacheReadTokens)} cached`);
  if (stats.costUsd > 0) parts.push(cost(stats.costUsd));
  if (stats.provider) parts.push(stats.provider);
  if (parts.length === 0) return null;

  return (
    <div className={styles.stats}>
      {parts.map((part) => (
        <span key={part}>{part}</span>
      ))}
    </div>
  );
}

export function renderItem(item: ThreadItem) {
  if (item.type === "turn") return <TurnBubble key={item.turn.id} turn={item.turn} />;
  if (item.type === "task") return <TaskCard key={item.task.id} task={item.task} />;
  return (
    <div className={styles.divider} key={item.divider.id}>
      <span className={`${styles.chip} ${item.divider.tone === "warning" ? styles.warning : ""}`}>
        <IconLayerGroup />
        {item.divider.label}
        {item.divider.detail && <span className={styles.detail}>{item.divider.detail}</span>}
      </span>
    </div>
  );
}

function Skeleton() {
  return (
    <div className={styles.skeleton}>
      {[92, 74, 58, 84, 40].map((width, index) => (
        <div className={styles.bar} key={index} style={{ width: `${width}%` }} />
      ))}
    </div>
  );
}

export function ThreadView({
  cards,
  composer,
  deckTyping = false,
  onDeckTyping,
  reading = false,
  findInputRef,
  findOpen,
  loading,
  onCloseFind,
  onDecide,
  onHideBars,
  onRetry,
  onShowBars,
  onStop,
  view,
}: {
  cards: boolean;
  composer?: ReactNode;
  deckTyping?: boolean;
  onDeckTyping?: (typing: boolean) => void;
  reading?: boolean;
  findInputRef: RefObject<HTMLInputElement | null>;
  findOpen: boolean;
  loading: boolean;
  onCloseFind: () => void;
  onDecide: (ask: PermissionAsk, decision: "allow" | "deny", scope: "once" | "session") => void;
  onHideBars?: () => void;
  onRetry?: () => void;
  onShowBars?: () => void;
  onStop: () => void;
  view: ChatView;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const steeringRef = useRef(false);
  const touchingRef = useRef(false);
  const gestureTopRef = useRef(0);
  const autoUntilRef = useRef(0);
  const anchorRef = useRef<string | null>(null);
  const anchorFrameRef = useRef(0);
  const shownCardsRef = useRef(cards);
  const [pinned, setPinned] = useState(true);
  const [available, setAvailable] = useState(0);
  const [deckAt, setDeckAt] = useState<string | null>(null);

  const setPin = useCallback((next: boolean) => {
    pinnedRef.current = next;
    setPinned(next);
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const node = viewportRef.current;
    if (!node) return;
    autoUntilRef.current = behavior === "smooth" ? Date.now() + AUTO_GRACE_MS : 0;
    node.scrollTo({ behavior, top: node.scrollHeight });
  }, []);

  const noteAnchor = useCallback(() => {
    if (anchorFrameRef.current) return;
    anchorFrameRef.current = requestAnimationFrame(() => {
      anchorFrameRef.current = 0;
      const viewport = viewportRef.current;
      const inner = innerRef.current;
      if (!viewport || !inner) return;
      const top =
        viewport.getBoundingClientRect().top + parseFloat(getComputedStyle(inner).paddingTop);
      let anchor: string | null = null;
      for (const node of inner.querySelectorAll<HTMLElement>("[data-anchor]")) {
        if (anchor !== null && node.getBoundingClientRect().top > top + 8) break;
        anchor = node.dataset.anchor ?? null;
      }
      anchorRef.current = anchor;
    });
  }, []);

  const onScroll = useCallback(() => {
    const node = viewportRef.current;
    if (!node) return;
    noteAnchor();
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;

    if (distance < REPIN_SLACK) {
      if (touchingRef.current) return;
      steeringRef.current = false;
      setPin(true);
      onShowBars?.();
      return;
    }
    if (touchingRef.current && Math.abs(node.scrollTop - gestureTopRef.current) > DRAG_SLACK) {
      onHideBars?.();
    }
    if (steeringRef.current) {
      setPin(false);
      return;
    }
    if (distance > BOTTOM_SLACK && Date.now() > autoUntilRef.current) setPin(false);
  }, [noteAnchor, onHideBars, onShowBars, setPin]);

  const takeControl = useCallback(() => {
    steeringRef.current = true;
    autoUntilRef.current = 0;
    setPin(false);
  }, [setPin]);

  const onTouchStart = useCallback(() => {
    gestureTopRef.current = viewportRef.current?.scrollTop ?? 0;
    touchingRef.current = true;
    steeringRef.current = true;
    autoUntilRef.current = 0;
  }, []);

  const onTouchEnd = useCallback(() => {
    touchingRef.current = false;
    const node = viewportRef.current;
    if (!node) return;
    if (node.scrollHeight - node.scrollTop - node.clientHeight < REPIN_SLACK) {
      steeringRef.current = false;
      setPin(true);
      onShowBars?.();
    }
    if (pinnedRef.current) scrollToBottom("auto");
  }, [onShowBars, scrollToBottom, setPin]);

  const onClick = useCallback(
    (event: React.MouseEvent) => {
      if (!onShowBars || (event.target as Element).closest(TAP_IGNORE)) return;
      if (window.getSelection()?.isCollapsed === false) return;
      onShowBars();
    },
    [onShowBars],
  );

  const onWheel = useCallback(
    (event: React.WheelEvent) => {
      if (event.deltaY < 0) takeControl();
    },
    [takeControl],
  );

  const jump = useCallback(() => {
    steeringRef.current = false;
    setPin(true);
    onShowBars?.();
    scrollToBottom("smooth");
  }, [onShowBars, scrollToBottom, setPin]);

  useLayoutEffect(() => {
    if (pinnedRef.current && !touchingRef.current) scrollToBottom("auto");
  }, [scrollToBottom, view.asks, view.items, view.live, view.status]);

  useEffect(() => {
    const node = innerRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (pinnedRef.current && !touchingRef.current) scrollToBottom("auto");
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [scrollToBottom]);

  const [query, setQuery] = useState("");
  const needle = useDeferredValue(findOpen ? query : "");
  const hits = useMemo(
    () => findHits(view.items, view.live, needle),
    [needle, view.items, view.live],
  );
  const [target, setTarget] = useState<FindHit | null>(null);
  const [targetNeedle, setTargetNeedle] = useState(needle);

  if (needle !== targetNeedle) {
    setTargetNeedle(needle);
    setTarget(hits.at(-1) ?? null);
  }

  const position = target
    ? hits.findIndex((hit) => hit.key === target.key && hit.nth === target.nth)
    : -1;

  const step = (direction: 1 | -1) => {
    if (hits.length === 0) return;
    const next =
      position === -1 ? hits.length - 1 : (position + direction + hits.length) % hits.length;
    setTarget({ ...hits[next] });
  };

  useLayoutEffect(() => {
    const inner = innerRef.current;
    const viewport = viewportRef.current;
    if (!target || !inner || !viewport) return;
    takeControl();
    revealFind(viewport, inner, target, paintFind(inner, needle, target));
  }, [needle, takeControl, target]);

  useEffect(() => {
    const inner = innerRef.current;
    if (!inner || !needle.trim()) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      paintFind(inner, needle, target);
    };
    paint();
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(paint);
    });
    observer.observe(inner, { characterData: true, childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearFindHighlights();
    };
  }, [needle, target]);

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleProgress = useCallback((key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);

  const running = view.phase === "connecting" || view.phase === "running";
  const activity = view.asks.length === 0 ? view.activity : null;
  const working = running || view.activity !== null;

  const entries = useMemo(
    () => (cards || deckAt !== null ? collectReplies(view.items, view.live, working) : null),
    [cards, deckAt, view.items, view.live, working],
  );

  const deckReplies = useMemo(
    () =>
      (entries ?? []).flatMap((entry): Array<DeckReply & { turnIds: string[] }> => {
        if (entry.kind === "item") {
          if (entry.item.type !== "task") return [];
          const task = entry.item.task;
          return [
            {
              cards: taskCards(task),
              id: task.id,
              prompt: task.title,
              turnIds: [],
              who: TASK_KINDS[task.kind].name,
            },
          ];
        }
        if (entry.reply.live || !entry.reply.text) return [];
        return [
          {
            cards: entry.reply.cards ?? [entry.reply.text],
            id: entry.reply.id,
            prompt: entry.reply.prompt,
            turnIds: entry.reply.turnIds,
          },
        ];
      }),
    [entries],
  );

  const deckStart =
    deckAt === null
      ? -1
      : deckReplies.findIndex((reply) => reply.id === deckAt || reply.turnIds.includes(deckAt));

  const openCards = useCallback((turnId: string) => setDeckAt(turnId), []);

  useEffect(() => {
    if (deckStart < 0 && deckTyping) onDeckTyping?.(false);
  }, [deckStart, deckTyping, onDeckTyping]);

  useLayoutEffect(() => {
    if (shownCardsRef.current === cards) return;
    shownCardsRef.current = cards;
    const viewport = viewportRef.current;
    const inner = innerRef.current;
    if (!viewport || !inner || pinnedRef.current) {
      scrollToBottom("auto");
      return;
    }
    const id = anchorRef.current;
    const node = id ? inner.querySelector<HTMLElement>(`[data-anchor="${CSS.escape(id)}"]`) : null;
    if (!node) return;
    takeControl();
    const top =
      viewport.getBoundingClientRect().top + parseFloat(getComputedStyle(inner).paddingTop);
    viewport.scrollTop += node.getBoundingClientRect().top - top;
  }, [cards, scrollToBottom, takeControl]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const inner = innerRef.current;
    if (!cards || !viewport || !inner) return;
    let width = 0;
    let tallest = 0;
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(inner);
      const room =
        viewport.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (viewport.clientWidth !== width) {
        width = viewport.clientWidth;
        tallest = 0;
      }
      tallest = Math.max(tallest, Math.round(room));
      setAvailable(tallest);
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [cards]);

  return (
    <div className={styles.shell}>
      {findOpen && (
        <FindBar
          count={hits.length}
          inputRef={findInputRef}
          onClose={onCloseFind}
          onNewer={() => step(1)}
          onOlder={() => step(-1)}
          onQueryChange={setQuery}
          query={query}
          rank={position === -1 ? 0 : hits.length - position}
          searched={needle.trim() !== ""}
          truncated={view.truncated}
        />
      )}

      <div
        className={styles.viewport}
        onClick={onClick}
        onScroll={onScroll}
        onTouchCancel={onTouchEnd}
        onTouchEnd={onTouchEnd}
        onTouchStart={onTouchStart}
        onWheel={onWheel}
        ref={viewportRef}
      >
        <OpenCards.Provider value={openCards}>
          <FindTarget.Provider value={target}>
            <Reading.Provider value={reading}>
              <div className={`${styles.inner} ${reading ? styles.reading : ""}`} ref={innerRef}>
                {loading ? (
                  <Skeleton />
                ) : (
                  <>
                    {view.truncated && (
                      <p className={styles.truncated}>
                        Older messages are not shown. This session is long, so only the recent part
                        loaded.
                      </p>
                    )}

                    {cards && entries
                      ? entries.map((entry) =>
                          entry.kind === "item" ? (
                            entry.item.type === "task" ? (
                              <TaskRow
                                key={entry.item.task.id}
                                onOpen={setDeckAt}
                                task={entry.item.task}
                              />
                            ) : (
                              renderItem(entry.item)
                            )
                          ) : (
                            <ReplyEntry
                              available={available}
                              expanded={expanded.has(entry.reply.key)}
                              key={entry.reply.key}
                              onOpen={setDeckAt}
                              onToggle={toggleProgress}
                              reply={entry.reply}
                              streaming={
                                running && view.live && entry.reply.turns.includes(view.live)
                                  ? view.live
                                  : null
                              }
                            />
                          ),
                        )
                      : view.items
                          .filter((item) => !reading || item.type !== "task")
                          .map(renderItem)}

                    {!cards && view.live && <TurnBubble live={running} turn={view.live} />}

                    {activity && (
                      <ActivityLine
                        activity={activity}
                        connecting={view.phase === "connecting"}
                        key={activity.startedAt}
                        onStop={activity.source === "terminal" ? undefined : onStop}
                        status={view.status}
                      />
                    )}

                    {view.asks.map((ask, index) => (
                      <PermissionCard
                        ask={ask}
                        key={ask.requestId}
                        onDecide={onDecide}
                        primary={index === 0}
                      />
                    ))}

                    {view.error && (
                      <div className={styles.error}>
                        <IconCircleExclamation />
                        <span className={styles.errorText}>{view.error}</span>
                        {onRetry && !running && (
                          <Button
                            className={styles.retry}
                            color="inherit"
                            onClick={onRetry}
                            startIcon={<IconRefresh />}
                            variant="text"
                          >
                            Send again
                          </Button>
                        )}
                      </div>
                    )}

                    {view.stats && !running && <StatsRow stats={view.stats} />}
                  </>
                )}
              </div>
            </Reading.Provider>
          </FindTarget.Provider>
        </OpenCards.Provider>
      </div>

      {!pinned && (
        <div className={styles.jump}>
          <Button
            className={styles.jumpButton}
            color="inherit"
            onClick={jump}
            startIcon={<IconArrowDown />}
            variant="outlined"
          >
            Jump to latest
          </Button>
        </div>
      )}

      {deckStart >= 0 && (
        <AnswerDeck
          composer={composer}
          onClose={() => {
            setDeckAt(null);
            onDeckTyping?.(false);
          }}
          onTyping={onDeckTyping}
          replies={deckReplies}
          start={deckStart}
          typing={deckTyping}
        />
      )}
    </div>
  );
}
