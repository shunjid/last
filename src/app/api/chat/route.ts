import {
  query,
  type Options,
  type PermissionResult,
  type SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";

import { readJson } from "@/lib/http";
import { ChatBodySchema, MAX_CHAT_BODY_CHARS } from "@/lib/schemas";
import { DEFAULT_MODEL, type StreamFrame } from "@/lib/types";
import { effortAllowed } from "@/server/models";
import {
  closeStream,
  openStream,
  requestPermission,
  requestQuestion,
  setStreamMode,
} from "@/server/permissions";
import { chatPrompt } from "@/server/prompt";
import { registerQuery, unregisterQuery, withSessionLock } from "@/server/registries";
import { releaseRun, tryAcquireRun } from "@/server/run-guard";
import { announceRun } from "@/server/run-watch";
import { FrameMapper } from "@/server/sdk-frames";
import { answersSendNow } from "@/server/send-now";
import { invalidateCwdAllowlist, resolveChatCwd } from "@/server/sessions";
import { settingSourcesFor } from "@/server/settings";
import { applyStateOp, forgetTurn, rememberTurn, workstreamPrompt } from "@/server/state";
import { TurnInput } from "@/server/turn-input";
import { orphanRun, spawnTurnProcess, watchOrphans } from "@/server/turn-processes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 3600;

const encoder = new TextEncoder();
const HEARTBEAT_MS = 15_000;

type TurnProcess = { command: string; pid: number; startedAt: number };

export async function POST(request: Request) {
  const body = await readJson(request, ChatBodySchema, MAX_CHAT_BODY_CHARS);
  if (!body.ok) return body.response;

  const resolved = await resolveChatCwd({ cwd: body.data.cwd, sessionId: body.data.sessionId });
  if (!resolved.ok) {
    return Response.json({ error: resolved.reason }, { status: 400 });
  }

  const { effort, images, model, permissionMode, prompt, sessionId, workstreamId } = body.data;
  if (sessionId) {
    await watchOrphans();
    if (orphanRun(sessionId)) {
      return Response.json(
        { error: "this chat is still finishing a turn that started before LAST restarted" },
        { status: 409 },
      );
    }
  }
  const newInWorkstream = sessionId ? undefined : workstreamId;
  const systemPrompt = await workstreamPrompt(sessionId, newInWorkstream).catch(() => null);
  const cwd = resolved.cwd;
  const settingSources = await settingSourcesFor(cwd);
  const useModel = model && model !== DEFAULT_MODEL ? model : undefined;
  const useEffort =
    effort && (await effortAllowed(model ?? DEFAULT_MODEL, effort)) ? effort : undefined;
  if (!tryAcquireRun()) {
    return Response.json({ error: "too many turns are already running" }, { status: 429 });
  }
  const state = openStream(cwd, permissionMode);
  let detach = () => {};

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let liveSessionId: string | null = sessionId ?? null;
      const mapper = new FrameMapper();
      const spawned: { turn: TurnProcess | null } = { turn: null };

      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {}
      };
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      };
      const send = (frame: StreamFrame) => write(`data: ${JSON.stringify(frame)}\n\n`);
      const heartbeat = setInterval(() => write(": ping\n\n"), HEARTBEAT_MS);
      detach = close;

      if (request.signal.aborted) state.stopped = true;
      request.signal.addEventListener("abort", close, { once: true });

      write(": open\n\n");
      send({ streamId: state.streamId, t: "open" });

      const canUseTool = async (
        toolName: string,
        input: Record<string, unknown>,
        options: { signal: AbortSignal },
      ): Promise<PermissionResult> => {
        const asked: string[] = [];
        const result =
          toolName === "AskUserQuestion"
            ? await requestQuestion(state, input, options.signal, (ask) => {
                asked.push(ask.requestId);
                send({ ask, t: "question" });
              })
            : await requestPermission(state, toolName, input, options.signal, (ask) => {
                asked.push(ask.requestId);
                send({ ask, t: "permission" });
              });
        for (const requestId of asked) {
          send({ behavior: result.behavior, requestId, t: "permission_resolved" });
        }
        return result;
      };

      const options: Options = {
        allowDangerouslySkipPermissions: true,
        canUseTool,
        cwd,
        env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "last" },
        forwardSubagentText: true,
        includePartialMessages: true,
        permissionMode,
        settingSources,
        spawnClaudeCodeProcess: (spawnOptions) => {
          const child = spawnTurnProcess(spawnOptions);
          if (child.pid) {
            spawned.turn = { command: spawnOptions.command, pid: child.pid, startedAt: Date.now() };
          }
          return child;
        },
        stderr: () => undefined,
        ...(useModel ? { model: useModel } : {}),
        ...(useEffort ? { effort: useEffort } : {}),
        ...(sessionId ? { resume: sessionId } : {}),
        ...(systemPrompt
          ? { systemPrompt: { prompt: systemPrompt, snapshot: false, type: "custom" as const } }
          : {}),
      };

      const run = async () => {
        if (state.stopped) return;
        const turn = new TurnInput(chatPrompt(prompt, images));
        const runner = query({ options, prompt: turn.messages() });
        state.runner = runner;
        state.turn = turn;
        try {
          for await (const message of runner as AsyncIterable<SDKMessage>) {
            const pending = state.sendNow;
            if (pending && answersSendNow(message, pending.uuid)) {
              state.sendNow = null;
              if (state.stopped) void runner.interrupt().catch(() => undefined);
              else send({ images: pending.images, t: "prompt", text: pending.text });
            } else if (pending && message.type === "result" && message.is_error) {
              continue;
            }
            turn.observe(message, state.sendNow !== null);
            for (const frame of mapper.map(message)) {
              if (frame.t === "init") {
                liveSessionId = frame.sessionId;
                state.liveSessionId = frame.sessionId;
                registerQuery(frame.sessionId, runner);
                announceRun(frame.sessionId);
                if (spawned.turn) {
                  void rememberTurn(frame.sessionId, {
                    ...spawned.turn,
                    mode: state.mode,
                    owner: process.pid,
                    streamId: state.streamId,
                  }).catch((error: unknown) => console.error("[last:turns]", error));
                }
                if (newInWorkstream) {
                  void applyStateOp({
                    op: "assign",
                    sessionId: frame.sessionId,
                    workstreamId: newInWorkstream,
                  }).catch((error: unknown) => console.error("[last:state]", error));
                }
              }
              if (frame.t === "mode") setStreamMode(state, frame.mode);
              send(frame);
            }
          }
        } catch (error) {
          const text = String((error as Error)?.message ?? error);
          if (!state.stopped && !text.startsWith("Claude Code returned an error result:")) {
            send({ message: text, t: "error" });
          }
        } finally {
          turn.close();
        }
      };

      try {
        if (sessionId) await withSessionLock(sessionId, run);
        else await run();
      } finally {
        request.signal.removeEventListener("abort", close);
        invalidateCwdAllowlist();
        if (state.sendNow) send({ t: "unsent" });
        send({ t: "done" });
        closeStream(state.streamId, "The turn ended");
        if (liveSessionId) unregisterQuery(liveSessionId, state.runner ?? undefined);
        if (liveSessionId && spawned.turn) {
          void forgetTurn(liveSessionId, spawned.turn.pid).catch((error: unknown) =>
            console.error("[last:turns]", error),
          );
        }
        releaseRun();
        close();
      }
    },

    cancel() {
      detach();
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform, no-store",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
    status: 200,
  });
}
