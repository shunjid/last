import { jsonError } from "@/lib/http";
import { SessionIdSchema } from "@/lib/schemas";
import type { AgentFrame } from "@/lib/types";
import { listAgents } from "@/server/subagents";
import { subscribeToTranscripts } from "@/server/watcher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEBOUNCE_MS = 250;
const POLL_MS = 2_000;
const HEARTBEAT_MS = 25_000;
const MAX_STREAMS = 32;

declare global {
  var __lastAgentStreams__: { count: number } | undefined;
}

const streams = globalThis.__lastAgentStreams__ ?? (globalThis.__lastAgentStreams__ = { count: 0 });

export async function GET(request: Request) {
  const parsed = SessionIdSchema.safeParse(new URL(request.url).searchParams.get("session"));
  if (!parsed.success) return jsonError(400, "invalid session id");
  if (streams.count >= MAX_STREAMS) return jsonError(503, "server at capacity");
  const sessionId = parsed.data;

  const encoder = new TextEncoder();
  let closed = false;
  let last = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let unwatch: (() => void) | null = null;
  streams.count += 1;

  function release() {
    if (closed) return;
    closed = true;
    streams.count -= 1;
    if (timer) clearTimeout(timer);
    if (poll) clearInterval(poll);
    if (heartbeat) clearInterval(heartbeat);
    unwatch?.();
    timer = null;
    poll = null;
    heartbeat = null;
    unwatch = null;
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      function send(frame: AgentFrame) {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
        } catch {
          release();
        }
      }

      async function refresh() {
        if (closed) return;
        try {
          const agents = await listAgents(sessionId);
          const text = JSON.stringify(agents);
          if (text === last) return;
          last = text;
          send({ agents, t: "agents" });
        } catch (error) {
          console.error("[last:agents]", error);
        }
      }

      function schedule() {
        if (timer || closed) return;
        timer = setTimeout(() => {
          timer = null;
          void refresh();
        }, DEBOUNCE_MS);
        timer.unref?.();
      }

      request.signal.addEventListener(
        "abort",
        () => {
          release();
          try {
            controller.close();
          } catch {
            return;
          }
        },
        { once: true },
      );
      if (request.signal.aborted) return release();

      controller.enqueue(encoder.encode(": open\n\n"));
      unwatch = subscribeToTranscripts((changed) => {
        if (changed === sessionId) schedule();
      });
      poll = setInterval(() => void refresh(), POLL_MS);
      poll.unref?.();
      heartbeat = setInterval(() => send({ t: "ping" }), HEARTBEAT_MS);
      heartbeat.unref?.();
      void refresh();
    },
    cancel() {
      release();
    },
  });

  return new Response(stream, {
    headers: {
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      "content-type": "text/event-stream; charset=utf-8",
      "x-accel-buffering": "no",
    },
  });
}
