export const MAX_THREAD_ITEMS = 600;

export type PermissionMode = "default" | "acceptEdits" | "plan" | "auto" | "bypassPermissions";

export const DEFAULT_MODE: PermissionMode = "auto";

export type EffortLevel = "low" | "medium" | "high" | "xhigh" | "max";

export const EFFORT_LEVELS: EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];

export const DEFAULT_MODEL = "default";

export const IMAGE_MEDIA_TYPES = ["image/gif", "image/jpeg", "image/png", "image/webp"] as const;

export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

export type PromptImage = { data: string; mediaType: ImageMediaType };

export const MAX_IMAGES = 8;

export const MAX_IMAGE_CHARS = 5_000_000;

export const MAX_IMAGES_CHARS = 9_000_000;

export const MAX_SIDE_HISTORY = 20;

export type ModelChoice = {
  value: string;
  resolvedModel?: string;
  displayName: string;
  description: string;
  effortLevels: EffortLevel[];
};

export type CommandChoice = {
  name: string;
  description: string;
  argumentHint: string;
  aliases: string[];
  source: "claude" | "custom" | "last";
};

export type SessionSummary = {
  sessionId: string;
  title: string;
  cwd: string | null;
  project: string;
  gitBranch: string | null;
  lastModified: number;
  createdAt: number | null;
  fileSize: number | null;
  running: boolean;
  waiting: boolean;
};

export type ProjectSummary = {
  cwd: string;
  label: string;
  sessionCount: number;
  lastModified: number;
};

export type FolderChoice = {
  cwd: string;
  label: string;
  sessionCount: number;
  lastModified: number | null;
};

export type ToolResult = {
  isError: boolean;
  text: string;
  images: number;
  answers?: Record<string, string>;
};

export type Block =
  | { kind: "text"; text: string }
  | { kind: "thinking"; text: string; redacted?: boolean }
  | {
      kind: "tool";
      id: string;
      name: string;
      input: unknown;
      streaming?: boolean;
      subText?: string;
      result: ToolResult | null;
    }
  | { kind: "image"; mediaType?: string }
  | { kind: "document"; title?: string };

export type TurnMeta = { kind: "slash"; name: string; args?: string } | { kind: "compact-summary" };

export type Turn = {
  id: string;
  role: "user" | "assistant";
  blocks: Block[];
  model?: string;
  timestamp: string | null;
  meta?: TurnMeta;
  pending?: boolean;
};

export type Divider = {
  id: string;
  label: string;
  detail?: string;
  tone: "neutral" | "warning";
};

export type TaskUsage = {
  agents?: number;
  durationMs?: number;
  tokens?: number;
  toolUses?: number;
};

export type TaskNotice = {
  id: string;
  kind: "agent" | "command" | "workflow" | "task";
  status: "completed" | "failed" | "stopped";
  title: string;
  summary: string;
  result: string | null;
  usage: TaskUsage | null;
  timestamp: string | null;
};

export type ThreadItem =
  | { type: "turn"; turn: Turn }
  | { type: "divider"; divider: Divider }
  | { type: "task"; task: TaskNotice };

export type SessionPulse = {
  effort: EffortLevel | null;
  lastRecordAt: number;
  outputTokens: number;
  startedAt: number;
  thinking: boolean;
};

export type SessionDetail = {
  sessionId: string;
  title: string;
  cwd: string | null;
  project: string;
  gitBranch: string | null;
  lastModified: number;
  items: ThreadItem[];
  truncated: boolean;
  totalTurns: number;
  revision: number;
  effort: EffortLevel | null;
  model: string | null;
  pulse: SessionPulse | null;
  lastStats: ResultStats | null;
  agents: AgentSummary[];
};

export type AgentSummary = {
  id: string;
  toolUseId: string | null;
  description: string;
  agentType: string | null;
  model: string | null;
  depth: number;
  parentId: string | null;
  finished: boolean;
  stopped: boolean;
  toolCount: number;
  tokens: number;
  lastAction: string | null;
  lastAt: number | null;
  startedAt: number | null;
  updatedAt: number;
};

export type AgentThread = {
  items: ThreadItem[];
  summary: AgentSummary;
  totalTurns: number;
  truncated: boolean;
};

export type AgentFrame = { t: "agents"; agents: AgentSummary[] } | { t: "ping" };

export type ThreadOp =
  | { op: "add"; item: ThreadItem }
  | { op: "blocks"; id: string; at: number; blocks: Block[] }
  | { op: "model"; id: string; model: string }
  | { op: "result"; id: string; block: number; result: ToolResult };

export type LiveFrame =
  | { t: "ready"; revision: number }
  | {
      t: "ops";
      revision: number;
      ops: ThreadOp[];
      totalTurns: number;
      truncated: boolean;
      effort: EffortLevel | null;
      model: string | null;
      lastStats: ResultStats | null;
    }
  | { t: "resync"; reason: string }
  | { t: "pulse"; sessionId: string; pulse: SessionPulse | null }
  | { t: "sessions"; sessions: SessionSummary[]; projects: ProjectSummary[] }
  | { t: "run"; run: ServerRun | null }
  | { t: "state"; state: SharedState }
  | { t: "side"; sessionId: string; items: SideQuestion[] }
  | { t: "draft"; scope: string; text: string }
  | { t: "ping" };

export type PermissionAsk = {
  requestId: string;
  tool: string;
  summary: string;
  detail: string | null;
  language: string;
  mutating: boolean;
  allowAlways: boolean;
  truncatedChars: number;
};

export type QuestionOption = {
  label: string;
  description: string;
  preview: string | null;
};

export type Question = {
  header: string;
  question: string;
  multiSelect: boolean;
  options: QuestionOption[];
};

export type QuestionAsk = {
  requestId: string;
  questions: Question[];
};

export type ServerRun = {
  streamId: string;
  startedAt: number;
  asks: PermissionAsk[];
  questionAsks: QuestionAsk[];
  mode: PermissionMode;
};

export type PeriodStats = {
  turns: number;
  costUsd: number;
  tokens: number;
  sessions: number;
};

export type UsageStats = { today: PeriodStats; week: PeriodStats; month: PeriodStats };

export type ResultStats = {
  isError: boolean;
  errors: string[];
  costUsd: number;
  durationMs: number;
  numTurns: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  contextWindow: number | null;
  provider: string | null;
};

export type StreamFrame =
  | { t: "open"; streamId: string }
  | {
      t: "init";
      sessionId: string;
      model: string;
      cwd: string;
      toolCount: number;
      permissionMode: string;
    }
  | {
      t: "block_start";
      index: number;
      blockKind: "text" | "thinking" | "tool";
      toolId?: string;
      toolName?: string;
      sub: boolean;
    }
  | {
      t: "delta";
      index: number;
      kind: "text" | "thinking" | "tool_input";
      text: string;
      sub: boolean;
    }
  | { t: "block_stop"; index: number; sub: boolean }
  | { t: "tool_input"; id: string; name: string; input: unknown; sub: boolean }
  | { t: "tool_result"; id: string; result: ToolResult; sub: boolean }
  | { t: "permission"; ask: PermissionAsk }
  | { t: "permission_resolved"; requestId: string; behavior: "allow" | "deny" }
  | { t: "question"; ask: QuestionAsk }
  | { t: "status"; status: string | null }
  | { t: "mode"; mode: PermissionMode }
  | { t: "usage"; outputTokens: number }
  | { t: "thinking_tokens"; estimated: number }
  | { t: "compact"; trigger: "manual" | "auto"; preTokens: number }
  | { t: "result"; stats: ResultStats }
  | { t: "notice"; level: "info" | "warning" | "danger"; message: string; detail?: string }
  | { t: "error"; message: string }
  | { t: "prompt"; text: string; images?: ImageMediaType[] }
  | { t: "unsent" }
  | { t: "done" };

export type ChatRequestBody = {
  prompt: string;
  images?: PromptImage[];
  sessionId?: string;
  cwd?: string;
  permissionMode: PermissionMode;
  model?: string;
  effort?: EffortLevel;
  workstreamId?: string;
};

export type PermissionDecisionBody = {
  streamId: string;
  requestId: string;
  decision: "allow" | "deny";
  scope: "once" | "session";
};

export type SendNowBody = {
  streamId: string;
  sessionId?: string;
  prompt: string;
  images?: PromptImage[];
};

export type SideQuestionTurn = { question: string; response: string };

export type SideQuestionBody = {
  sessionId: string;
  question: string;
};

export type RunOptionsBody = {
  streamId: string;
  sessionId?: string;
  permissionMode?: PermissionMode;
  model?: string;
  effort?: EffortLevel | null;
};

export type QuestionDecisionBody =
  | { streamId: string; requestId: string; decision: "answer"; answers: Record<string, string> }
  | { streamId: string; requestId: string; decision: "cancel" };

export type ThemeMode = "light" | "dark" | "system";

export type Workstream = {
  id: string;
  name: string;
  color: string;
  notes: string;
  createdAt: number;
  archived: boolean;
};

export type Prefs = {
  model: string;
  effort: string;
  theme: ThemeMode;
  notify: boolean;
  agentRail: number;
  missionOpen: string[];
  peekPane: number | null;
};

export type SharedState = {
  epoch: string;
  revision: number;
  workstreams: Workstream[];
  assignments: Record<string, string>;
  pins: string[];
  done: string[];
  prefs: Prefs;
};

export type StateOp =
  | { op: "pin"; sessionId: string; pinned: boolean }
  | { op: "done"; sessionId: string; done: boolean }
  | { op: "assign"; sessionId: string; workstreamId: string | null }
  | { op: "create-workstream"; id: string; name: string; color: string; sessionId?: string }
  | {
      op: "update-workstream";
      id: string;
      name?: string;
      color?: string;
      notes?: string;
      archived?: boolean;
    }
  | { op: "delete-workstream"; id: string }
  | { op: "prefs"; prefs: Partial<Prefs> };

export type DraftEntry = { at: number; text: string };

export type SideQuestion = {
  id: string;
  question: string;
  status: "asking" | "answered" | "failed";
  text: string;
};
