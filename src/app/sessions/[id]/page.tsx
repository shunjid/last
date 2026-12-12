import { Workspace } from "@/components/workspace";
import { loadWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

export default async function Page({ params }: PageProps<"/sessions/[id]">) {
  const { id } = await params;
  return <Workspace {...await loadWorkspace()} sessionId={id} />;
}
