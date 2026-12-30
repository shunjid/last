import type {
  AgentThread,
  ChatRequestBody,
  CommandChoice,
  ModelChoice,
  PermissionDecisionBody,
  ProjectSummary,
  QuestionDecisionBody,
  RunOptionsBody,
  SendNowBody,
  SessionDetail,
  SessionSummary,
  SharedState,
  SideQuestion,
  SideQuestionBody,
  StateOp,
  StreamFrame,
  UsageStats,
} from "@/lib/types";

const JSON_HEADERS = { "content-type": "application/json" } as const;

async function unwrap<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) throw new Error(payload?.error ?? `Request failed (${response.status})`);
  return payload as T;
}

export async function getSessions() {
  const response = await fetch("/api/sessions", { headers: JSON_HEADERS });
  return unwrap<{ sessions: SessionSummary[]; projects: ProjectSummary[] }>(response);
}

export async function getStats() {
  const response = await fetch("/api/stats", { headers: JSON_HEADERS });
  return unwrap<UsageStats>(response);
}

export async function getSessionDetail(sessionId: string, signal?: AbortSignal) {
  const response = await fetch(`/api/sessions/${sessionId}`, { headers: JSON_HEADERS, signal });
  return unwrap<SessionDetail>(response);
}

export async function renameSessionTitle(sessionId: string, title: string) {
  const response = await fetch(`/api/sessions/${sessionId}`, {
    body: JSON.stringify({ title }),
    headers: JSON_HEADERS,
    method: "PATCH",
  });
  return unwrap<{ ok: true; title: string }>(response);
}

export async function getAgentThread(sessionId: string, agentId: string, signal?: AbortSignal) {
  const response = await fetch(`/api/sessions/${sessionId}/agents/${encodeURIComponent(agentId)}`, {
    headers: JSON_HEADERS,
    signal,
  });
  return unwrap<AgentThread>(response);
}

export async function getModels(signal?: AbortSignal) {
  const response = await fetch("/api/models", { headers: JSON_HEADERS, signal });
  return unwrap<{ models: ModelChoice[] }>(response);
}

export async function getCommands(cwd: string, signal?: AbortSignal) {
  const response = await fetch(`/api/commands?cwd=${encodeURIComponent(cwd)}`, {
    headers: JSON_HEADERS,
    signal,
  });
  return unwrap<{ commands: CommandChoice[] }>(response);
}

export async function sendPermission(body: PermissionDecisionBody) {
  const response = await fetch("/api/permission", {
    body: JSON.stringify(body),
    headers: JSON_HEADERS,
    method: "POST",
  });
  return unwrap<{ ok: true }>(response);
}

export async function sendQuestionAnswer(body: QuestionDecisionBody) {
  const response = await fetch("/api/question", {
    body: JSON.stringify(body),
    headers: JSON_HEADERS,
    method: "POST",
  });
  return unwrap<{ ok: true }>(response);
}

export async function interruptSession(sessionId: string | null, streamId: string) {
  const response = await fetch("/api/interrupt", {
    body: JSON.stringify(sessionId ? { sessionId, streamId } : { streamId }),
    headers: JSON_HEADERS,
    method: "POST",
  });
  return unwrap<{ ok: true }>(response);
}

export async function sendNowToSession(body: SendNowBody) {
  const response = await fetch("/api/send-now", {
    body: JSON.stringify(body),
    headers: JSON_HEADERS,
    method: "POST",
  });
  return unwrap<{ ok: true }>(response);
}

export async function askSideQuestion(body: SideQuestionBody) {
  const response = await fetch("/api/side-question", {
    body: JSON.stringify(body),
    headers: JSON_HEADERS,
    method: "POST",
  });
  return unwrap<{ response: string }>(response);
}

export async function getSideQuestions(sessionId: string) {
  const response = await fetch(`/api/side-question?session=${encodeURIComponent(sessionId)}`, {
    headers: JSON_HEADERS,
  });
  return unwrap<{ items: SideQuestion[] }>(response);
}

export async function updateRunOptions(body: RunOptionsBody) {
  const response = await fetch("/api/options", {
    body: JSON.stringify(body),
    headers: JSON_HEADERS,
    method: "POST",
  });
  return unwrap<{ ok: true }>(response);
}

export async function postStateOp(op: StateOp) {
  const response = await fetch("/api/state", {
    body: JSON.stringify(op),
    headers: JSON_HEADERS,
    method: "POST",
  });
  return unwrap<SharedState>(response);
}

export async function saveDraft(scope: string, text: string) {
  const response = await fetch("/api/drafts", {
    body: JSON.stringify({ scope, text }),
    headers: JSON_HEADERS,
    keepalive: text.length < 60_000,
    method: "POST",
  });
  return unwrap<{ ok: true }>(response);
}

export async function* streamChat(
  body: ChatRequestBody,
  signal: AbortSignal,
): AsyncGenerator<StreamFrame> {
  const response = await fetch("/api/chat", {
    body: JSON.stringify(body),
    headers: JSON_HEADERS,
    method: "POST",
    signal,
  });

  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? `Chat failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  signal.addEventListener("abort", () => void reader.cancel().catch(() => undefined), {
    once: true,
  });

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data:")) continue;
          try {
            yield JSON.parse(line.slice(5).trim()) as StreamFrame;
          } catch {
            continue;
          }
        }
        boundary = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
