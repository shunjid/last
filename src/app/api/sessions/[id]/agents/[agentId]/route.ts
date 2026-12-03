import { jsonError, jsonOk } from "@/lib/http";
import { SessionIdSchema } from "@/lib/schemas";
import { agentThread, isAgentId } from "@/server/subagents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ agentId: string; id: string }> },
) {
  const { agentId, id } = await context.params;
  const parsed = SessionIdSchema.safeParse(id);
  if (!parsed.success) return jsonError(400, "invalid session id");
  if (!isAgentId(agentId)) return jsonError(400, "invalid agent id");

  try {
    const thread = await agentThread(parsed.data, agentId);
    if (!thread) return jsonError(404, "agent not found");
    return jsonOk(thread);
  } catch (error) {
    console.error("[last:agent-thread]", error);
    return jsonError(500, "could not read that agent transcript");
  }
}
