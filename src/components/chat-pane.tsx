"use client";

import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Agents, seedAgents, useAgentFeed } from "@/client/agents";
import { AUTO_EFFORT, useEffortPref, useModelPref } from "@/client/prefs";
import { RunsHere } from "@/client/runs-here";
import { SessionIdentity } from "@/client/session-identity";
import { askSide, useSideQuestions } from "@/client/side-questions";
import { useChat, type ChatTarget } from "@/client/use-chat";
import {
  COARSE_QUERY,
  COMPACT_QUERY,
  PHONE_QUERY,
  SHEET_QUERY,
  useMediaQuery,
} from "@/client/use-media-query";
import { useTitleSignal } from "@/client/use-title-signal";
import { resolveModelChoice } from "@/lib/models";
import {
  DEFAULT_MODEL,
  type EffortLevel,
  type ModelChoice,
  type PermissionMode,
} from "@/lib/types";
import type { SessionSummary } from "@/lib/types";

import { AgentDrawer } from "./agent-drawer";
import { AgentsStrip } from "./agents-strip";
import { ChatHeader, type ChatNav } from "./chat-header";
import styles from "./chat-pane.module.css";
import { Composer, PENDING_SCOPE_PREFIX } from "./composer";
import { EmptyState } from "./empty-state";
import { IconPen, IconXmark } from "./icons";
import { QuestionModal } from "./question-modal";
import { SideQuestions } from "./side-questions";
import { ThreadView } from "./thread-view";

type Pick = { against: string | null; value: string };

export type { ChatNav };

export function ChatPane({
  attention,
  home,
  mode,
  models,
  nav,
  onDraftWorkstream,
  onModeChange,
  onOpenPalette,
  onReadingChange,
  onSessionCreated,
  onToggleSidebar,
  sidebarHidden,
  summary,
  target,
}: {
  attention: boolean;
  home: string;
  mode: PermissionMode;
  models: ModelChoice[];
  nav?: ChatNav;
  onDraftWorkstream: (workstreamId: string | null) => void;
  onModeChange: (mode: PermissionMode) => void;
  onOpenPalette: () => void;
  onReadingChange?: (reading: boolean) => void;
  onSessionCreated: (sessionId: string) => void;
  onToggleSidebar: () => void;
  sidebarHidden: boolean;
  summary: SessionSummary | null;
  target: ChatTarget;
}) {
  const {
    busy,
    canSendNow,
    decide,
    decideQuestion,
    detail,
    enqueue,
    loadError,
    loading,
    queue,
    retry,
    retune,
    send,
    sendNow,
    sendPromptNow,
    sendingNow,
    serverBusy,
    sessionId: liveSessionId,
    stop,
    terminalBusy,
    unqueue,
    view,
  } = useChat(target, onSessionCreated);

  const [modelPref, setModelPref] = useModelPref();
  const [effortPref, setEffortPref] = useEffortPref();
  const [modelPick, setModelPick] = useState<Pick | null>(null);
  const [effortPick, setEffortPick] = useState<Pick | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const findInputRef = useRef<HTMLInputElement>(null);
  const sheet = useMediaQuery(SHEET_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);
  const [cardsOn, setCardsOn] = useState(true);
  const [readingOn, setReadingOn] = useState(false);
  const [deckTyping, setDeckTyping] = useState(false);
  const cardsView = phone && cardsOn;
  const [barsHidden, setBarsHidden] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const catalogReady = models.some((item) => item.value !== DEFAULT_MODEL);
  const sessionModel = catalogReady ? (detail?.model ?? null) : null;
  const sessionEffort = detail?.effort ?? null;

  const modelOverride = modelPick?.against === sessionModel ? (modelPick?.value ?? null) : null;
  const effortOverride = effortPick?.against === sessionEffort ? (effortPick?.value ?? null) : null;

  const choice = resolveModelChoice(
    models,
    modelPref,
    sessionModel,
    sessionEffort !== null,
    modelOverride,
  );
  const model = choice?.value ?? DEFAULT_MODEL;
  const effortLevels = choice?.effortLevels ?? [];
  const wanted = effortOverride ?? sessionEffort ?? effortPref;
  const effort = effortLevels.includes(wanted as EffortLevel) ? (wanted as EffortLevel) : null;

  const pickModel = (next: string) => {
    setModelPick({ against: sessionModel, value: next });
    setModelPref(next);
    void retune({ model: next });
  };

  const pickEffort = (next: string) => {
    setEffortPick({ against: sessionEffort, value: next });
    setEffortPref(next);
    void retune({
      effort: effortLevels.includes(next as EffortLevel) ? (next as EffortLevel) : null,
    });
  };

  const pickMode = (next: PermissionMode) => {
    const previous = mode;
    onModeChange(next);
    void retune({ mode: next }).then((error) => {
      if (error) onModeChange(previous);
    });
  };

  const runMode = view.mode;
  useEffect(() => {
    if (runMode) onModeChange(runMode);
  }, [onModeChange, runMode]);

  const options = useMemo(() => ({ effort, mode, model }), [effort, mode, model]);

  const modelList = useMemo(
    () =>
      choice && !models.some((item) => item.value === choice.value) ? [...models, choice] : models,
    [choice, models],
  );

  useTitleSignal(busy, view.asks.length > 0);

  const stoppable = busy || serverBusy;

  useEffect(() => {
    if (!stoppable || readingOn) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("[role='dialog'], [role='search']")) return;
      event.preventDefault();
      void stop();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readingOn, stoppable, stop]);

  const title = detail?.title ?? summary?.title ?? "New chat";
  const cwd = detail?.cwd ?? summary?.cwd ?? target.cwd;
  const branch = detail?.gitBranch ?? summary?.gitBranch ?? null;
  const identity = useMemo(() => ({ branch, cwd, title }), [branch, cwd, title]);
  const fresh = !target.sessionId && view.items.length === 0 && !view.live && !busy;

  const openFind = useCallback(() => {
    setFindOpen(true);
    setBarsHidden(false);
    findInputRef.current?.focus();
    findInputRef.current?.select();
  }, []);

  useEffect(() => {
    if (fresh) return;

    function onKeyDown(event: KeyboardEvent) {
      if (!event.metaKey && !event.ctrlKey) return;
      if (event.altKey || event.shiftKey || event.key.toLowerCase() !== "f") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("[role='dialog'], [role='search']")) return;
      event.preventDefault();
      openFind();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fresh, openFind]);
  const drawer = nav?.kind === "drawer";
  const reading = readingOn && !fresh && !drawer;
  const typingInDeck = deckTyping && !fresh;

  useEffect(() => {
    if (typingInDeck) composerRef.current?.focus({ preventScroll: true });
  }, [typingInDeck]);

  useEffect(() => {
    onReadingChange?.(reading);
    return () => onReadingChange?.(false);
  }, [onReadingChange, reading]);

  useEffect(() => {
    if (fresh) return;

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[role='dialog'], [role='search']")) return;
      if (event.key === "Escape" && readingOn) {
        event.preventDefault();
        setReadingOn(false);
        return;
      }
      if (event.key !== "." || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
        return;
      event.preventDefault();
      setFindOpen(false);
      setBarsHidden(false);
      setReadingOn((value) => !value);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fresh, readingOn]);

  const scope = target.sessionId ?? `${PENDING_SCOPE_PREFIX}${target.cwd}`;
  const questionAsk = view.questionAsks[0];

  const askCount = view.asks.length + view.questionAsks.length;
  const [seenAsks, setSeenAsks] = useState(askCount);
  if (askCount !== seenAsks) {
    setSeenAsks(askCount);
    if (askCount > seenAsks) setBarsHidden(false);
  }

  useLayoutEffect(() => {
    const main = mainRef.current;
    const top = topRef.current;
    const bottom = bottomRef.current;
    if (!main || !top || !bottom) return;
    const observer = new ResizeObserver(() => {
      main.style.setProperty("--chat-top", `${top.offsetHeight}px`);
      main.style.setProperty("--chat-bottom", `${bottom.offsetHeight}px`);
    });
    observer.observe(top);
    observer.observe(bottom);
    return () => observer.disconnect();
  }, []);

  const hideBars = useCallback(() => {
    if (findOpen || bottomRef.current?.contains(document.activeElement)) return;
    setBarsHidden(true);
  }, [findOpen]);

  const showBars = useCallback(() => setBarsHidden(false), []);

  const compose = () => {
    setBarsHidden(false);
    composerRef.current?.focus({ preventScroll: true });
  };

  const away = sheet && barsHidden && !fresh;

  const sideSessionId = target.sessionId ?? liveSessionId;
  const sideItems = useSideQuestions(sideSessionId);
  const [sideOpen, setSideOpen] = useState(false);

  const [agentPanel, setAgentPanel] = useState<{ agentId: string | null } | null>(null);
  const agents = useAgentFeed(sideSessionId);
  const detailAgents = detail?.agents;
  useEffect(() => {
    if (sideSessionId) seedAgents(sideSessionId, detailAgents);
  }, [detailAgents, sideSessionId]);
  const agentsActive = busy || serverBusy || terminalBusy || view.activity !== null;

  const expand = nav?.kind === "drawer" ? nav.onExpand : undefined;

  const openSide = useCallback(() => {
    setAgentPanel(null);
    setSideOpen(true);
    expand?.();
  }, [expand]);

  const openAgent = useCallback(
    (agentId: string) => {
      setSideOpen(false);
      setAgentPanel({ agentId });
      expand?.();
    },
    [expand],
  );

  const openAgents = useCallback(() => {
    setSideOpen(false);
    setAgentPanel({ agentId: null });
    expand?.();
  }, [expand]);

  const closeAgent = useCallback(() => setAgentPanel(null), []);

  const agentsContext = useMemo(
    () => ({
      active: agentsActive,
      agents,
      byToolUseId: new Map(
        agents.flatMap((agent) => (agent.toolUseId ? [[agent.toolUseId, agent] as const] : [])),
      ),
      open: openAgent,
    }),
    [agents, agentsActive, openAgent],
  );

  const askOnSide =
    sideSessionId && (view.phase === "running" || serverBusy)
      ? (question: string) => {
          askSide(sideSessionId, question);
          openSide();
        }
      : undefined;

  const closeSide = useCallback(() => {
    setSideOpen(false);
    if (!window.matchMedia(COARSE_QUERY).matches) {
      composerRef.current?.focus({ preventScroll: true });
    }
  }, []);

  const promoteSide = (question: string) => {
    if (stoppable || terminalBusy) enqueue(question, options);
    else void send(question, options);
    if (window.matchMedia(COMPACT_QUERY).matches) setSideOpen(false);
  };

  const composer = (
    <Composer
      busy={stoppable || terminalBusy}
      cwd={cwd}
      disabled={loading}
      effort={effort ?? AUTO_EFFORT}
      effortLevels={effortLevels}
      inputRef={composerRef}
      mode={mode}
      model={model}
      models={modelList}
      onEffortChange={pickEffort}
      onModeChange={pickMode}
      onModelChange={pickModel}
      onQueue={(prompt, images) => enqueue(prompt, options, images)}
      onSend={(prompt, images) => void send(prompt, options, images)}
      onSendNow={canSendNow ? (id) => void sendNow(id) : undefined}
      onSendPromptNow={
        canSendNow ? (prompt, images) => void sendPromptNow(prompt, options, images) : undefined
      }
      onSideQuestion={askOnSide}
      onUnqueue={unqueue}
      owner={terminalBusy ? "terminal" : "local"}
      placeholder={
        target.sessionId ? "Reply to this session…" : "Ask Claude to work in this folder…"
      }
      queue={queue}
      scope={scope}
      sendingNow={sendingNow}
    />
  );

  return (
    <Agents.Provider value={agentsContext}>
      <div className={styles.pane}>
        <main
          className={`${styles.main} ${sidebarHidden ? styles.edge : ""} ${fresh ? "" : styles.overlay} ${away ? styles.away : ""} ${reading ? styles.reading : ""}`}
          ref={mainRef}
        >
          <div className={styles.top} onFocus={showBars} ref={topRef}>
            <ChatHeader
              attention={attention}
              branch={branch}
              busy={busy}
              contextStats={view.contextStats}
              cwd={cwd}
              draftWorkstreamId={target.workstreamId}
              home={home}
              cardsView={cardsView}
              onDraftWorkstream={onDraftWorkstream}
              onOpenFind={fresh ? undefined : openFind}
              nav={nav}
              onToggleReading={fresh || drawer ? undefined : () => setReadingOn(true)}
              onToggleCards={
                phone && !fresh
                  ? () => {
                      setFindOpen(false);
                      setCardsOn(!cardsView);
                    }
                  : undefined
              }
              onOpenAgents={agents.length > 0 && !agentPanel ? openAgents : undefined}
              onOpenPalette={onOpenPalette}
              onOpenSideQuestions={!sideOpen && sideItems.length > 0 ? openSide : undefined}
              onToggleSidebar={onToggleSidebar}
              sessionId={target.sessionId ?? detail?.sessionId ?? null}
              sidebarHidden={sidebarHidden}
              title={title}
            />
          </div>

          {questionAsk && (
            <QuestionModal
              ask={questionAsk}
              onSubmit={(outcome) => void decideQuestion(questionAsk, outcome)}
            />
          )}

          {fresh ? (
            <EmptyState cwd={cwd} home={home} onPick={(prompt) => void send(prompt, options)} />
          ) : (
            <SessionIdentity.Provider value={identity}>
              <RunsHere.Provider value={stoppable}>
                <ThreadView
                  cards={cardsView && !findOpen && !reading}
                  composer={composer}
                  deckTyping={typingInDeck}
                  onDeckTyping={setDeckTyping}
                  reading={reading}
                  findInputRef={findInputRef}
                  findOpen={findOpen}
                  loading={loading}
                  onCloseFind={() => setFindOpen(false)}
                  onDecide={(ask, decision, scope) => void decide(ask, decision, scope)}
                  onHideBars={sheet ? hideBars : undefined}
                  onRetry={view.canRetry ? retry : undefined}
                  onShowBars={showBars}
                  onStop={() => void stop()}
                  view={{ ...view, error: view.error ?? loadError }}
                />
              </RunsHere.Provider>
            </SessionIdentity.Provider>
          )}

          <div className={styles.bottom} onFocus={showBars} ref={bottomRef}>
            {!fresh && (
              <AgentsStrip
                active={agentsActive}
                agents={agents}
                onOpen={openAgent}
                onOverview={openAgents}
              />
            )}
            {!typingInDeck && composer}
          </div>

          {reading && (
            <Tooltip title="Exit reading mode (Esc)">
              <IconButton
                aria-label="Exit reading mode"
                className={styles.exitReading}
                onClick={() => setReadingOn(false)}
              >
                <IconXmark />
              </IconButton>
            </Tooltip>
          )}

          {away && (
            <IconButton aria-label="Write a reply" className={styles.compose} onClick={compose}>
              <IconPen />
            </IconButton>
          )}
        </main>

        {sideOpen && (
          <SideQuestions
            items={sideItems}
            onAsk={askOnSide}
            onClose={closeSide}
            onPromote={promoteSide}
          />
        )}

        {agentPanel && sideSessionId && (
          <AgentDrawer
            active={agentsActive}
            agentId={agentPanel.agentId}
            agents={agents}
            onBack={openAgents}
            onClose={closeAgent}
            onSelect={openAgent}
            sessionId={sideSessionId}
          />
        )}
      </div>
    </Agents.Provider>
  );
}
