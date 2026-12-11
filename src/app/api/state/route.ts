import { jsonError, jsonOk, readJson } from "@/lib/http";
import { StateOpSchema } from "@/lib/schemas";
import { applyStateOp, readSharedState } from "@/server/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return jsonOk(await readSharedState());
  } catch (error) {
    console.error("[last:state]", error);
    return jsonError(500, "could not read LAST state");
  }
}

export async function POST(request: Request) {
  const body = await readJson(request, StateOpSchema, 64_000);
  if (!body.ok) return body.response;
  try {
    return jsonOk(await applyStateOp(body.data));
  } catch (error) {
    console.error("[last:state]", error);
    return jsonError(500, "could not save LAST state");
  }
}
