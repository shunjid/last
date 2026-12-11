import { randomUUID } from "node:crypto";

import { jsonError, jsonOk, readJson } from "@/lib/http";
import { SessionIdSchema, SideQuestionBodySchema } from "@/lib/schemas";
import { MAX_SIDE_HISTORY } from "@/lib/types";
import { registries } from "@/server/registries";
import { askSideQuestion } from "@/server/side-question";
import { readSide, updateSide } from "@/server/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_RUNNING =
  "LAST isn't running a turn in this session, so there's nothing to ask on the side.";
const TURN_ENDED = "The turn ended before Claude answered. Ask it in the main thread instead.";

export async function GET(request: Request) {
  const parsed = SessionIdSchema.safeParse(new URL(request.url).searchParams.get("session"));
  if (!parsed.success) return jsonError(400, "invalid session id");
  return jsonOk({ items: await readSide(parsed.data) });
}

export async function POST(request: Request) {
  const body = await readJson(request, SideQuestionBodySchema);
  if (!body.ok) return body.response;

  const { question, sessionId } = body.data;
  const id = randomUUID();
  const settle = (status: "answered" | "failed", text: string) =>
    updateSide(sessionId, (items) =>
      items.map((item) => (item.id === id ? { ...item, status, text } : item)),
    );

  const before = await updateSide(sessionId, (items) => [
    ...items,
    { id, question, status: "asking", text: "" },
  ]);
  const history = before
    .filter((item) => item.status === "answered")
    .slice(-MAX_SIDE_HISTORY)
    .map((item) => ({ question: item.question, response: item.text }));

  const runner = registries.queries.get(sessionId);
  if (!runner) {
    await settle("failed", NOT_RUNNING);
    return jsonError(409, NOT_RUNNING);
  }

  try {
    const response = await askSideQuestion(runner, question, history, request.signal);
    if (response === null) {
      await settle("failed", "Claude didn't answer that side question.");
      return jsonError(502, "Claude didn't answer that side question.");
    }
    await settle("answered", response);
    return jsonOk({ response });
  } catch (error) {
    const message = String((error as Error)?.message ?? error);
    const ended = /cancel/i.test(message) || registries.queries.get(sessionId) !== runner;
    await settle("failed", ended ? TURN_ENDED : message);
    return jsonError(ended ? 409 : 502, ended ? TURN_ENDED : message);
  }
}
