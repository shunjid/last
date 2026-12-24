import { jsonError, jsonOk } from "@/lib/http";
import { listCommands } from "@/server/commands";
import { resolveChatCwd } from "@/server/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const resolved = await resolveChatCwd({
    cwd: params.get("cwd") ?? undefined,
    sessionId: params.get("sessionId") ?? undefined,
  });
  if (!resolved.ok) return jsonError(400, resolved.reason);

  try {
    const commands = await listCommands(resolved.cwd);
    if (!commands) return jsonError(503, "could not read the command list");
    return jsonOk({ commands });
  } catch (error) {
    console.error("[last:commands]", error);
    return jsonError(500, "could not read the command list");
  }
}
