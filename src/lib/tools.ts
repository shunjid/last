import { basename, truncateMiddle } from "@/lib/format";
import type { Question, ToolResult } from "@/lib/types";

type ToolInput = Record<string, unknown>;

function asRecord(input: unknown): ToolInput {
  return input && typeof input === "object" && !Array.isArray(input) ? (input as ToolInput) : {};
}

function str(input: ToolInput, key: string): string | null {
  const value = input[key];
  return typeof value === "string" ? value : null;
}

export function toolSummary(name: string, rawInput: unknown): string {
  const input = asRecord(rawInput);

  switch (name) {
    case "Bash": {
      const command = str(input, "command");
      return command ? truncateMiddle(command.replace(/\s+/g, " ").trim(), 90) : "";
    }
    case "Read":
    case "Write":
    case "NotebookEdit": {
      const path = str(input, "file_path") ?? str(input, "notebook_path");
      return path ? truncateMiddle(path, 70) : "";
    }
    case "Edit": {
      const path = str(input, "file_path");
      const replaceAll = input.replace_all === true ? " (all)" : "";
      return path ? `${truncateMiddle(path, 60)}${replaceAll}` : "";
    }
    case "Glob":
      return str(input, "pattern") ?? "";
    case "Grep": {
      const pattern = str(input, "pattern") ?? "";
      const path = str(input, "path");
      return path ? `${pattern} in ${truncateMiddle(path, 40)}` : pattern;
    }
    case "WebFetch":
      return str(input, "url") ?? "";
    case "WebSearch":
      return str(input, "query") ?? "";
    case "Task":
    case "Agent": {
      const description = str(input, "description");
      const subagent = str(input, "subagent_type");
      return [description, subagent && `(${subagent})`].filter(Boolean).join(" ");
    }
    case "TodoWrite": {
      const todos = todosOf(input);
      return todos ? todoHeadline(todos) : "";
    }
    case "Skill":
      return str(input, "skill") ?? "";
    case "SendMessage":
      return str(input, "to") ?? "";
    case "AskUserQuestion": {
      const questions = questionsOf(input);
      if (questions.length === 0) return "";
      const more = questions.length > 1 ? ` (+${questions.length - 1} more)` : "";
      return `${truncateMiddle(questions[0].question, 80)}${more}`;
    }
    default: {
      const firstString = Object.values(input).find(
        (value): value is string => typeof value === "string" && value.length > 0,
      );
      return firstString ? truncateMiddle(firstString.replace(/\s+/g, " ").trim(), 80) : "";
    }
  }
}

const MCP_NAME = /^mcp__(.+?)__(.+)$/;

function shortServer(server: string): string {
  const parts = server.replace(/^plugin_/, "").split("_");
  const useful = parts.filter((part) => part && part !== "mcp");
  return useful.length > 0 ? useful[useful.length - 1] : server;
}

export function isAgentTool(name: string): boolean {
  return name === "Agent" || name === "Task";
}

export function toolDisplayName(name: string): string {
  const match = MCP_NAME.exec(name);
  if (!match) return name;
  return `${match[2]} (${shortServer(match[1])})`;
}

const OPENS_BY_DEFAULT = new Set([
  "AskUserQuestion",
  "ExitPlanMode",
  "exit_plan_mode",
  "TodoWrite",
]);
const QUIET_ON_SUCCESS = new Set(["Edit", "NotebookEdit", "TodoWrite", "Write"]);

export function opensByDefault(name: string): boolean {
  return OPENS_BY_DEFAULT.has(name);
}

export function hidesResultOnSuccess(name: string, result: ToolResult | null): boolean {
  return QUIET_ON_SUCCESS.has(name) || result?.answers !== undefined;
}

const WRAPPER_TAG = /<\/?(?:tool_use_error|error|system-reminder)>/g;

export function errorHeadline(text: string): string {
  const clean = text.replace(WRAPPER_TAG, "");
  for (const line of clean.split("\n")) {
    const trimmed = line.trim();
    if (/[a-z]/i.test(trimmed)) return truncateMiddle(trimmed, 90);
  }
  return truncateMiddle(clean.trim().replace(/\s+/g, " "), 90);
}

export type Todo = { content: string; status: string };

export function todosOf(rawInput: unknown): Todo[] | null {
  const rows = asRecord(rawInput).todos;
  if (!Array.isArray(rows)) return null;
  const todos: Todo[] = [];
  for (const row of rows) {
    const item = asRecord(row);
    const content = str(item, "content");
    const status = str(item, "status");
    if (content && status) todos.push({ content, status });
  }
  return todos.length > 0 ? todos : null;
}

export function todoHeadline(todos: Todo[]): string {
  const done = todos.filter((todo) => todo.status === "completed").length;
  const running = todos.find((todo) => todo.status === "in_progress");
  const label = running ? truncateMiddle(running.content, 60) : "Task list";
  return `${label} — ${done}/${todos.length}`;
}

export function questionsOf(rawInput: unknown): Question[] {
  const rows = asRecord(rawInput).questions;
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const question = asRecord(row);
    const options = Array.isArray(question.options) ? question.options : [];
    return {
      header: str(question, "header") ?? "",
      multiSelect: question.multiSelect === true,
      options: options.map((entry) => {
        const option = asRecord(entry);
        return {
          description: str(option, "description") ?? "",
          label: str(option, "label") ?? "",
          preview: str(option, "preview"),
        };
      }),
      question: str(question, "question") ?? "",
    };
  });
}

export function answersOf(rawResult: unknown): Record<string, string> | null {
  const entries = Object.entries(asRecord(asRecord(rawResult).answers)).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

export type QuestionPick = { chosen: Set<string>; custom: string | null };

export function pickOf(question: Question, answer: string | undefined): QuestionPick {
  if (answer === undefined) return { chosen: new Set(), custom: null };
  const labels = new Set(question.options.map((option) => option.label));
  const parts = question.multiSelect ? answer.split(", ") : [answer];
  const custom = parts.filter((part) => !labels.has(part)).join(", ");
  return {
    chosen: new Set(parts.filter((part) => labels.has(part))),
    custom: custom.trim() ? custom : null,
  };
}

const PATH_LANGUAGE_TOOLS = new Set(["NotebookRead", "Read", "Write"]);

export function toolLanguage(name: string, rawInput: unknown): string {
  const input = asRecord(rawInput);
  if (name === "Bash") return "bash";
  if (name === "Edit" || name === "NotebookEdit") return "diff";
  const path = PATH_LANGUAGE_TOOLS.has(name)
    ? (str(input, "file_path") ?? str(input, "notebook_path"))
    : null;
  if (!path) return "json";
  const extension = basename(path).split(".").pop()?.toLowerCase() ?? "";
  const byExtension: Record<string, string> = {
    bash: "bash",
    css: "css",
    go: "go",
    html: "html",
    java: "java",
    js: "javascript",
    json: "json",
    jsx: "jsx",
    md: "markdown",
    mjs: "javascript",
    py: "python",
    rb: "ruby",
    rs: "rust",
    sh: "bash",
    sql: "sql",
    ts: "typescript",
    tsx: "tsx",
    yaml: "yaml",
    yml: "yaml",
  };
  return byExtension[extension] ?? "text";
}

const READ_ONLY_TOOLS = new Set([
  "Glob",
  "Grep",
  "NotebookRead",
  "Read",
  "TodoWrite",
  "WebFetch",
  "WebSearch",
]);

export function isMutatingTool(name: string): boolean {
  return !READ_ONLY_TOOLS.has(name);
}

export function primaryToolText(name: string, rawInput: unknown): string | null {
  const input = asRecord(rawInput);
  if (name === "Bash") return str(input, "command");
  if (name === "Write") return str(input, "content");
  return null;
}

export function editDiff(rawInput: unknown): { oldText: string; newText: string } | null {
  const input = asRecord(rawInput);
  const oldText = str(input, "old_string") ?? str(input, "old_source");
  const newText = str(input, "new_string") ?? str(input, "new_source");
  if (oldText === null || newText === null) return null;
  return { newText, oldText };
}

export type ToolSection = { code: string; label: string; language: string; numbered?: boolean };

export function toolSections(name: string, rawInput: unknown): ToolSection[] {
  const diff = editDiff(rawInput);
  if (diff) {
    const before = diff.oldText.split("\n").map((line) => `- ${line}`);
    const after = diff.newText.split("\n").map((line) => `+ ${line}`);
    return [{ code: [...before, ...after].join("\n"), label: "change", language: "diff" }];
  }

  const primary = primaryToolText(name, rawInput);
  if (primary) {
    return [
      {
        code: primary,
        label: name === "Bash" ? "command" : "content",
        language: toolLanguage(name, rawInput),
        numbered: name !== "Bash",
      },
    ];
  }

  if (rawInput !== undefined && rawInput !== null) {
    const json = JSON.stringify(rawInput, null, 2);
    if (json && json !== "{}") return [{ code: json, label: "input", language: "json" }];
  }
  return [];
}
