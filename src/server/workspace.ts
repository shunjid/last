import os from "node:os";

import { knownFolders } from "./folders";
import { fetchSessions, groupProjects } from "./sessions";

export async function loadWorkspace() {
  let sessions: Awaited<ReturnType<typeof fetchSessions>> = [];
  let loadError: string | null = null;

  try {
    sessions = await fetchSessions();
  } catch (error) {
    console.error("[last:workspace]", error);
    loadError = "Could not read ~/.claude/projects. Is Claude Code installed for this user?";
  }

  return {
    folders: await knownFolders(sessions),
    home: os.homedir(),
    loadError,
    projects: groupProjects(sessions),
    sessions,
  };
}
