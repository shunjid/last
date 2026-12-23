import "server-only";

import type { SettingSource } from "@anthropic-ai/claude-agent-sdk";

import { isTrustedCwd } from "@/server/folders";

const VALID: SettingSource[] = ["user", "project", "local"];

function parse(raw: string | undefined): SettingSource[] | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  const sources = trimmed
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry): entry is SettingSource => VALID.includes(entry as SettingSource));
  if (trimmed !== "" && sources.length === 0) {
    console.warn(
      `LAST_SETTING_SOURCES="${raw}" matched no valid setting source; ` +
        `loading none. Valid options: ${VALID.join(", ")}.`,
    );
  }
  return sources;
}

const override = parse(process.env.LAST_SETTING_SOURCES);

export const settingSources: SettingSource[] = override ?? [];

export async function settingSourcesFor(cwd: string): Promise<SettingSource[]> {
  if (override) return [...override];
  return (await isTrustedCwd(cwd)) ? [...VALID] : ["user"];
}
