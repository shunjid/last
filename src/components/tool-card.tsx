"use client";

import CircularProgress from "@mui/material/CircularProgress";
import { memo, useContext, type ReactNode } from "react";

import { agentState, Agents, useNow } from "@/client/agents";
import { useRevealOpen } from "@/client/find";
import { RunsHere } from "@/client/runs-here";
import { duration, tokens } from "@/lib/format";
import {
  errorHeadline,
  hidesResultOnSuccess,
  isAgentTool,
  opensByDefault,
  questionsOf,
  todosOf,
  toolDisplayName,
  toolSections,
  toolSummary,
} from "@/lib/tools";
import type { AgentSummary, Block } from "@/lib/types";

import { CodeBlock } from "./code-block";
import {
  IconChevronRight,
  IconCode,
  IconFileLines,
  IconFolderOpen,
  IconGlobe,
  IconHelp,
  IconListCheck,
  IconNotes,
  IconPen,
  IconPuzzlePiece,
  IconSearch,
  IconSubAgent,
  IconTerminal,
  IconToolbox,
} from "./icons";
import { QuestionList } from "./question-list";
import { TodoList } from "./todo-list";
import styles from "./tool-card.module.css";

type ToolBlock = Extract<Block, { kind: "tool" }>;

const ICONS: Record<string, ReactNode> = {
  Agent: <IconSubAgent />,
  AskUserQuestion: <IconHelp />,
  Bash: <IconTerminal />,
  BashOutput: <IconTerminal />,
  Edit: <IconPen />,
  Glob: <IconFolderOpen />,
  Grep: <IconSearch />,
  NotebookEdit: <IconPen />,
  Read: <IconFileLines />,
  Skill: <IconPuzzlePiece />,
  Task: <IconSubAgent />,
  TodoWrite: <IconListCheck />,
  WebFetch: <IconGlobe />,
  WebSearch: <IconGlobe />,
  Write: <IconCode />,
};

function glyphFor(name: string) {
  if (ICONS[name]) return ICONS[name];
  if (name.startsWith("mcp__")) return <IconPuzzlePiece />;
  return <IconToolbox />;
}

function agentKind(agent: AgentSummary) {
  const model = agent.model?.replace(/^claude-/, "") ?? null;
  return [agent.agentType, model].filter(Boolean).join(" · ");
}

function agentMeta(agent: AgentSummary, now: number, running: boolean, wide: boolean) {
  const parts = [`${agent.toolCount} tool${agent.toolCount === 1 ? "" : "s"}`];
  if (wide && agent.tokens > 0) parts.push(`${tokens(agent.tokens)} tok`);
  if (agent.startedAt !== null) {
    parts.push(duration((running ? now : (agent.lastAt ?? agent.updatedAt)) - agent.startedAt));
  }
  return parts.join(" · ");
}

export const ToolCard = memo(function ToolCard({ block }: { block: ToolBlock }) {
  const running = !block.streaming && block.result === null;
  const failed = block.result?.isError === true;
  const [open, setOpen] = useRevealOpen(opensByDefault(block.name), block.id);
  const runsHere = useContext(RunsHere);
  const agents = useContext(Agents);
  const agent = isAgentTool(block.name) ? (agents?.byToolUseId.get(block.id) ?? null) : null;
  const now = useNow(Boolean(agent && !agent.finished));
  const state = agent ? agentState(agent, agents?.active ?? false, now) : null;
  const busy = state ? state === "running" : running;

  const todos = block.name === "TodoWrite" ? todosOf(block.input) : null;
  const questions = block.name === "AskUserQuestion" ? questionsOf(block.input) : [];
  const asking = questions.length > 0;
  const summary = toolSummary(block.name, block.input);
  const headline = failed && block.result?.text ? errorHeadline(block.result.text) : null;
  const sections = open && !todos && !asking ? toolSections(block.name, block.input) : [];
  const quiet = !failed && hidesResultOnSuccess(block.name, block.result);

  return (
    <div
      className={[
        styles.root,
        busy ? styles.running : "",
        failed ? styles.failed : "",
        open ? styles.open : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {agent && state ? (
        <div className={styles.headRow}>
          <button
            aria-expanded={open}
            className={styles.head}
            onClick={() => setOpen((value) => !value)}
            type="button"
          >
            <span className={styles.glyph}>{glyphFor(block.name)}</span>
            <span className={styles.agent}>
              <span className={styles.agentTitle}>
                <span className={styles.agentName}>{agent.description}</span>
                <span className={styles.agentKind}>{agentKind(agent)}</span>
              </span>
              <span className={styles.agentLine}>
                {state === "running"
                  ? (agent.lastAction ?? "Starting…")
                  : state === "stopped"
                    ? "Stopped"
                    : "Finished"}
              </span>
              <span className={styles.agentMetaBelow}>{agentMeta(agent, now, busy, false)}</span>
            </span>
            <span className={styles.agentMeta}>{agentMeta(agent, now, busy, true)}</span>
            <span className={styles.status}>
              {busy ? (
                <CircularProgress />
              ) : (
                <span className={`${styles.dot} ${failed ? styles.dotError : ""}`} />
              )}
            </span>
          </button>
          <button
            aria-label="View agent transcript"
            className={styles.view}
            onClick={() => agents?.open(agent.id)}
            type="button"
          >
            <span className={styles.viewText}>View transcript</span>
            <IconNotes className={styles.viewIcon} fontSize="small" />
          </button>
        </div>
      ) : (
        <button
          aria-expanded={open}
          className={styles.head}
          onClick={() => setOpen((value) => !value)}
          type="button"
        >
          <span className={styles.glyph}>{glyphFor(block.name)}</span>
          <span className={styles.name}>{toolDisplayName(block.name)}</span>
          <span className={headline ? styles.errorLine : styles.summary}>
            {headline ?? summary}
          </span>
          <span className={styles.status}>
            {block.streaming || running ? (
              <CircularProgress />
            ) : (
              <span className={`${styles.dot} ${failed ? styles.dotError : ""}`} />
            )}
          </span>
          <span className={styles.chevron}>
            <IconChevronRight />
          </span>
        </button>
      )}

      {open && (
        <div className={styles.body} data-find={block.id}>
          {todos && <TodoList todos={todos} />}

          {asking && <QuestionList answers={block.result?.answers ?? null} questions={questions} />}

          {sections.map((section) => (
            <CodeBlock
              code={section.code}
              key={section.label}
              label={section.label}
              language={section.language}
              numbered={section.numbered}
            />
          ))}

          {block.subText && !agent && (
            <div className={styles.section}>
              <span className={styles.sectionLabel} data-find-skip>
                subagent
              </span>
              <div className={styles.sub}>{block.subText}</div>
            </div>
          )}

          {block.result ? (
            quiet ? null : block.result.text ? (
              <CodeBlock
                code={block.result.text}
                label={block.result.isError ? "error" : "result"}
                language="text"
                tone={block.result.isError ? "error" : "default"}
              />
            ) : (
              <p className={styles.empty} data-find-skip>
                {block.result.images > 0
                  ? `Returned ${block.result.images} image${block.result.images > 1 ? "s" : ""}.`
                  : "No output."}
              </p>
            )
          ) : (
            <p className={styles.empty} data-find-skip>
              {!asking
                ? "Still running…"
                : runsHere
                  ? "Waiting for an answer…"
                  : "This chat is running in another app. Answer it there."}
            </p>
          )}
        </div>
      )}
    </div>
  );
});
