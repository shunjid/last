import { jsonError, jsonOk, readJson } from "@/lib/http";
import { DraftBodySchema, MAX_PROMPT_CHARS } from "@/lib/schemas";
import { writeDraft } from "@/server/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJson(request, DraftBodySchema, MAX_PROMPT_CHARS * 2 + 1_000);
  if (!body.ok) return body.response;
  try {
    await writeDraft(body.data.scope, body.data.text);
    return jsonOk({ ok: true });
  } catch (error) {
    console.error("[last:drafts]", error);
    return jsonError(500, "could not save draft");
  }
}
