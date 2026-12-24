import { jsonError, jsonOk } from "@/lib/http";
import { usageStats } from "@/server/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return jsonOk(await usageStats());
  } catch (error) {
    console.error("[last:stats]", error);
    return jsonError(500, "could not read usage from local transcripts");
  }
}
