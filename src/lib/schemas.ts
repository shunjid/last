import { z } from "zod";

import { AGENT_RAIL_MAX, AGENT_RAIL_MIN, PEEK_PANE_MAX, PEEK_PANE_MIN } from "./shared-state";
import {
  DEFAULT_MODE,
  IMAGE_MEDIA_TYPES,
  MAX_IMAGE_CHARS,
  MAX_IMAGES,
  MAX_IMAGES_CHARS,
} from "./types";

export const MAX_PROMPT_CHARS = 100_000;

export const MAX_CHAT_BODY_CHARS = 10_000_000;

export const SessionIdSchema = z.uuid();

export const SessionRenameSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
});

export const PermissionModeSchema = z.enum([
  "default",
  "acceptEdits",
  "plan",
  "auto",
  "bypassPermissions",
]);

export const EffortSchema = z.enum(["low", "medium", "high", "xhigh", "max"]);

const ModelSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[\w.:@[\]-]+$/);

const PromptImagesSchema = z
  .array(
    z.strictObject({
      data: z.base64().min(1).max(MAX_IMAGE_CHARS),
      mediaType: z.enum(IMAGE_MEDIA_TYPES),
    }),
  )
  .max(MAX_IMAGES)
  .refine(
    (images) => images.reduce((sum, image) => sum + image.data.length, 0) <= MAX_IMAGES_CHARS,
    {
      message: "images are too large to send together",
    },
  )
  .default([]);

const PromptSchema = z.string().trim().max(MAX_PROMPT_CHARS);

const hasContent = (value: { images: unknown[]; prompt: string }) =>
  value.prompt.length > 0 || value.images.length > 0;

export const ChatBodySchema = z
  .strictObject({
    cwd: z.string().min(1).max(4096).optional(),
    effort: EffortSchema.optional(),
    images: PromptImagesSchema,
    model: ModelSchema.optional(),
    permissionMode: PermissionModeSchema.default(DEFAULT_MODE),
    prompt: PromptSchema,
    sessionId: SessionIdSchema.optional(),
    workstreamId: z.uuid().optional(),
  })
  .refine((value) => Boolean(value.sessionId ?? value.cwd), {
    message: "sessionId or cwd is required",
  })
  .refine(hasContent, { message: "prompt or images are required" });

export const PermissionDecisionSchema = z.strictObject({
  decision: z.enum(["allow", "deny"]),
  requestId: z.uuid(),
  scope: z.enum(["once", "session"]).default("once"),
  streamId: z.uuid(),
});

export const QuestionDecisionSchema = z.discriminatedUnion("decision", [
  z.strictObject({
    answers: z.record(z.string().min(1), z.string().min(1).max(4000)),
    decision: z.literal("answer"),
    requestId: z.uuid(),
    streamId: z.uuid(),
  }),
  z.strictObject({
    decision: z.literal("cancel"),
    requestId: z.uuid(),
    streamId: z.uuid(),
  }),
]);

export const InterruptBodySchema = z.strictObject({
  sessionId: SessionIdSchema.optional(),
  streamId: z.uuid(),
});

export const SendNowBodySchema = z
  .strictObject({
    images: PromptImagesSchema,
    prompt: PromptSchema,
    sessionId: SessionIdSchema.optional(),
    streamId: z.uuid(),
  })
  .refine(hasContent, { message: "prompt or images are required" });

export const SideQuestionBodySchema = z.strictObject({
  question: PromptSchema.min(1),
  sessionId: SessionIdSchema,
});

export const RunOptionsBodySchema = z
  .strictObject({
    effort: EffortSchema.nullable().optional(),
    model: ModelSchema.optional(),
    permissionMode: PermissionModeSchema.optional(),
    sessionId: SessionIdSchema.optional(),
    streamId: z.uuid(),
  })
  .refine(
    (value) =>
      value.permissionMode !== undefined || value.model !== undefined || value.effort !== undefined,
    { message: "permissionMode, model or effort is required" },
  );

export const ListSessionsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(500).default(300),
});

export const WorkstreamColorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);

const WorkstreamNameSchema = z.string().trim().min(1).max(120);

const NotesSchema = z.string().max(20_000);

const ThemeModeSchema = z.enum(["light", "dark", "system"]);

const MissionOpenSchema = z.array(z.string().min(1).max(100)).max(500);

export const PrefsPatchSchema = z.strictObject({
  agentRail: z.number().min(AGENT_RAIL_MIN).max(AGENT_RAIL_MAX).optional(),
  effort: z.string().min(1).max(40).optional(),
  missionOpen: MissionOpenSchema.optional(),
  model: z.string().min(1).max(200).optional(),
  notify: z.boolean().optional(),
  peekPane: z.number().min(PEEK_PANE_MIN).max(PEEK_PANE_MAX).nullable().optional(),
  theme: ThemeModeSchema.optional(),
});

export const StateOpSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("pin"), pinned: z.boolean(), sessionId: SessionIdSchema }),
  z.strictObject({ done: z.boolean(), op: z.literal("done"), sessionId: SessionIdSchema }),
  z.strictObject({
    op: z.literal("assign"),
    sessionId: SessionIdSchema,
    workstreamId: z.uuid().nullable(),
  }),
  z.strictObject({
    color: WorkstreamColorSchema,
    id: z.uuid(),
    name: WorkstreamNameSchema,
    op: z.literal("create-workstream"),
    sessionId: SessionIdSchema.optional(),
  }),
  z.strictObject({
    archived: z.boolean().optional(),
    color: WorkstreamColorSchema.optional(),
    id: z.uuid(),
    name: WorkstreamNameSchema.optional(),
    notes: NotesSchema.optional(),
    op: z.literal("update-workstream"),
  }),
  z.strictObject({ id: z.uuid(), op: z.literal("delete-workstream") }),
  z.strictObject({ op: z.literal("prefs"), prefs: PrefsPatchSchema }),
]);

const SideItemSchema = z.object({
  id: z.string(),
  question: z.string(),
  status: z.enum(["asking", "answered", "failed"]),
  text: z.string(),
});

export const SideFileSchema = z.record(z.string(), z.array(SideItemSchema));

export const DraftsFileSchema = z.record(
  z.string(),
  z.object({ at: z.number(), text: z.string() }),
);

export const CommandsFileSchema = z.record(
  z.string(),
  z.object({
    at: z.number(),
    commands: z.array(
      z.object({
        aliases: z.array(z.string()),
        argumentHint: z.string(),
        description: z.string(),
        name: z.string(),
        source: z.enum(["claude", "custom", "last"]),
      }),
    ),
  }),
);

export const TurnsFileSchema = z.record(
  z.string(),
  z.object({
    command: z.string(),
    mode: PermissionModeSchema,
    owner: z.number().int(),
    pid: z.number().int().positive(),
    startedAt: z.number(),
    streamId: z.string(),
  }),
);

export const StoredStateSchema = z.object({
  assignments: z.record(z.string(), z.string()).catch({}),
  done: z.array(z.string()).catch([]),
  epoch: z.string().catch(""),
  pins: z.array(z.string()).catch([]),
  prefs: z
    .object({
      agentRail: z.number().min(AGENT_RAIL_MIN).max(AGENT_RAIL_MAX).catch(50),
      effort: z.string().catch("auto"),
      missionOpen: MissionOpenSchema.catch([]),
      model: z.string().catch("default"),
      notify: z.boolean().catch(false),
      peekPane: z.number().min(PEEK_PANE_MIN).max(PEEK_PANE_MAX).nullable().catch(null),
      theme: ThemeModeSchema.catch("system"),
    })
    .catch({
      agentRail: 50,
      effort: "auto",
      missionOpen: [],
      model: "default",
      notify: false,
      peekPane: null,
      theme: "system",
    }),
  revision: z.number().int().nonnegative().catch(0),
  workstreams: z
    .array(
      z.object({
        archived: z.boolean().catch(false),
        color: WorkstreamColorSchema.catch("#34d399"),
        createdAt: z.number().catch(0),
        id: z.string(),
        name: z.string(),
        notes: z.string().catch(""),
      }),
    )
    .catch([]),
});

export const DraftScopeSchema = z.string().min(1).max(200);

export const DraftBodySchema = z.strictObject({
  scope: DraftScopeSchema,
  text: z.string().max(MAX_PROMPT_CHARS),
});
