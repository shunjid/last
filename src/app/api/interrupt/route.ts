import { jsonError, jsonOk, readJson } from "@/lib/http";
import { InterruptBodySchema } from "@/lib/schemas";
import { registries } from "@/server/registries";
import { stopTurn } from "@/server/stop-turn";
import { stopOrphan, watchOrphans } from "@/server/turn-processes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJson(request, InterruptBodySchema);
  if (!body.ok) return body.response;

  const { sessionId, streamId } = body.data;
  const state = registries.streams.get(streamId);
  if (!state) {
    await watchOrphans();
    if (stopOrphan(streamId, sessionId)) return jsonOk({ ok: true });
    return jsonError(404, "no turn is running for that session");
  }
  if (sessionId && state.liveSessionId && state.liveSessionId !== sessionId) {
    return jsonError(404, "no turn is running for that session");
  }

  stopTurn(state);
  return jsonOk({ ok: true });
}
