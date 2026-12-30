import "server-only";

import { mkdir, open, realpath, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import { StringDecoder } from "node:string_decoder";

import {
  getSessionInfo,
  listSessions,
  renameSession,
  type SDKSessionInfo,
} from "@anthropic-ai/claude-agent-sdk";

import { basename } from "@/lib/format";
import type { ProjectSummary, SessionSummary } from "@/lib/types";
import { activityAt, markActivity, markRunning } from "./activity";
import { invalidateTrustMap, isTrustedCwd, knownCwds } from "./folders";
import { findTranscriptFile } from "./transcript";

const ALLOWLIST_TTL_MS = 30_000;

const PLUGIN_ROOT_PATTERN = /^\.claude(-|$)/;

const CWD_SCAN_CHUNK = 256 * 1024;
const CWD_SCAN_LIMIT = 16 * 1024 * 1024;
const CWD_FIELD = /"cwd":("(?:[^"\\]|\\.)*")/;
const ENTRYPOINT_FIELD = /"entrypoint":("(?:[^"\\]|\\.)*")/;
const HEADLESS_ENTRYPOINT = "sdk-cli";

let allowlistCache: { at: number; dirs: Set<string> } | null = null;
const headlessCache = new Map<string, boolean>();

async function fieldInTranscript(file: string, field: RegExp): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(file, "r");
    const buffer = Buffer.alloc(CWD_SCAN_CHUNK);
    const decoder = new StringDecoder("utf8");
    let carry = "";
    for (let offset = 0; offset < CWD_SCAN_LIMIT; offset += CWD_SCAN_CHUNK) {
      const { bytesRead } = await handle.read(buffer, 0, CWD_SCAN_CHUNK, offset);
      if (bytesRead === 0) return null;
      const text = carry + decoder.write(buffer.subarray(0, bytesRead));
      const match = field.exec(text);
      if (match) {
        const value: unknown = JSON.parse(match[1]);
        return typeof value === "string" && value ? value : null;
      }
      carry = text.slice(-4096);
    }
    return null;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

async function sessionCwd(info: SDKSessionInfo): Promise<string | null> {
  if (info.cwd) return info.cwd;
  const file = await findTranscriptFile(info.sessionId);
  return file ? fieldInTranscript(file, CWD_FIELD) : null;
}

async function isHeadless(sessionId: string): Promise<boolean> {
  const cached = headlessCache.get(sessionId);
  if (cached !== undefined) return cached;
  const file = await findTranscriptFile(sessionId);
  const entrypoint = file ? await fieldInTranscript(file, ENTRYPOINT_FIELD) : null;
  if (entrypoint === null) return false;
  const headless = entrypoint === HEADLESS_ENTRYPOINT;
  headlessCache.set(sessionId, headless);
  return headless;
}

function toSummary(info: SDKSessionInfo, cwd: string | null): SessionSummary {
  return {
    createdAt: info.createdAt ?? null,
    cwd,
    fileSize: info.fileSize ?? null,
    gitBranch: info.gitBranch ?? null,
    lastModified: info.lastModified,
    project: cwd ? basename(cwd) : "unknown",
    running: false,
    sessionId: info.sessionId,
    title: info.customTitle || info.summary || info.firstPrompt || "Untitled session",
    waiting: false,
  };
}

function isPluginCwd(cwd: string | null): boolean {
  if (!cwd) return false;
  const prefix = `${homedir()}${sep}`;
  if (!cwd.startsWith(prefix)) return false;
  const top = cwd.slice(prefix.length).split(sep)[0];
  return PLUGIN_ROOT_PATTERN.test(top);
}

export async function fetchSessions(limit = 300): Promise<SessionSummary[]> {
  const summaries: SessionSummary[] = [];
  for (let offset = 0; summaries.length < limit; offset += limit) {
    const page = await listSessions({ limit, offset });
    const visible = await Promise.all(
      page.map(async (info) => {
        if (await isHeadless(info.sessionId)) return null;
        const summary = toSummary(info, await sessionCwd(info));
        return isPluginCwd(summary.cwd) ? null : summary;
      }),
    );
    for (const summary of visible) if (summary) summaries.push(summary);
    if (page.length < limit) break;
  }
  summaries.splice(limit);
  await markActivity(summaries);
  summaries.sort((a, b) => b.lastModified - a.lastModified);
  await markRunning(summaries);
  return summaries;
}

export function groupProjects(sessions: SessionSummary[]): ProjectSummary[] {
  const byCwd = new Map<string, ProjectSummary>();
  for (const session of sessions) {
    if (!session.cwd) continue;
    const existing = byCwd.get(session.cwd);
    if (existing) {
      existing.sessionCount += 1;
      existing.lastModified = Math.max(existing.lastModified, session.lastModified);
      continue;
    }
    byCwd.set(session.cwd, {
      cwd: session.cwd,
      label: session.project,
      lastModified: session.lastModified,
      sessionCount: 1,
    });
  }
  return [...byCwd.values()].sort((a, b) => b.lastModified - a.lastModified);
}

async function canonical(target: string): Promise<string | null> {
  try {
    const real = await realpath(target);
    const info = await stat(real);
    return info.isDirectory() ? real : null;
  } catch {
    return null;
  }
}

async function allowedCwds(): Promise<Set<string>> {
  if (allowlistCache && Date.now() - allowlistCache.at < ALLOWLIST_TTL_MS)
    return allowlistCache.dirs;
  const sessions = await listSessions({ limit: 500 });
  const dirs = await knownCwds();
  for (const session of sessions) {
    const cwd = await sessionCwd(session);
    if (!cwd) continue;
    const real = await canonical(cwd);
    if (real) dirs.add(real);
  }
  allowlistCache = { at: Date.now(), dirs };
  return dirs;
}

export function invalidateCwdAllowlist() {
  allowlistCache = null;
  invalidateTrustMap();
}

type CwdResolution = { ok: true; cwd: string } | { ok: false; reason: string };

export async function resolveChatCwd(input: {
  sessionId?: string;
  cwd?: string;
}): Promise<CwdResolution> {
  if (input.sessionId) {
    const info = await getSessionInfo(input.sessionId);
    if (!info) return { ok: false, reason: "unknown sessionId" };
    const cwd = await sessionCwd(info);
    if (!cwd) return { ok: false, reason: "session has no recorded directory" };
    const real = await canonical(cwd);
    if (!real) return { ok: false, reason: "session directory no longer exists" };
    return { cwd: real, ok: true };
  }

  if (!input.cwd) return { ok: false, reason: "sessionId or cwd is required" };

  const real = await canonical(input.cwd);
  if (!real) return { ok: false, reason: "directory does not exist" };

  if (await isTrustedCwd(real)) return { cwd: real, ok: true };

  const allowed = await allowedCwds();
  if (!allowed.has(real)) return { ok: false, reason: "directory is not a known project" };

  return { cwd: real, ok: true };
}

export type SessionMeta = Omit<SessionSummary, "createdAt" | "fileSize" | "running" | "waiting"> & {
  sessionId: string;
};

export async function fetchSessionMeta(sessionId: string): Promise<SessionMeta | null> {
  const info = await getSessionInfo(sessionId);
  const file = await findTranscriptFile(sessionId);
  if (!info && !file) return null;

  const cwd = info?.cwd ?? (file ? await fieldInTranscript(file, CWD_FIELD) : null);

  return {
    cwd,
    gitBranch: info?.gitBranch ?? null,
    lastModified: (await activityAt(sessionId)) ?? info?.lastModified ?? Date.now(),
    project: cwd ? basename(cwd) : "unknown",
    sessionId,
    title: info?.customTitle || info?.summary || info?.firstPrompt || "Untitled session",
  };
}

export async function renameSessionTitle(sessionId: string, title: string): Promise<boolean> {
  const file = await findTranscriptFile(sessionId);
  if (!file) return false;
  await renameSession(sessionId, title);
  const sidecar = join(dirname(file), sessionId);
  await mkdir(sidecar, { recursive: true });
  await writeFile(join(sidecar, "custom-title.json"), JSON.stringify({ customTitle: title }));
  return true;
}
