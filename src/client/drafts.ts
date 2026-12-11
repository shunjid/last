"use client";

import { saveDraft } from "./api";
import type { ImageDraft } from "./images";
import { seededDrafts } from "./shared-state";

const SAVE_DELAY_MS = 600;

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function readDraft(scope: string): string {
  if (typeof window === "undefined") return "";
  return seededDrafts()[scope]?.text ?? "";
}

export function writeDraft(scope: string, text: string) {
  if (typeof window === "undefined") return;
  const drafts = seededDrafts();
  if ((drafts[scope]?.text ?? "") === text) return;
  if (text) drafts[scope] = { at: Date.now(), text };
  else delete drafts[scope];

  const pending = timers.get(scope);
  if (pending) clearTimeout(pending);
  timers.set(
    scope,
    setTimeout(() => {
      timers.delete(scope);
      void saveDraft(scope, text).catch((error: unknown) => console.error("[last:drafts]", error));
    }, SAVE_DELAY_MS),
  );
}

const draftImages = new Map<string, ImageDraft[]>();

export function readDraftImages(scope: string): ImageDraft[] {
  return draftImages.get(scope) ?? [];
}

export function writeDraftImages(scope: string, images: ImageDraft[]) {
  if (images.length > 0) draftImages.set(scope, images);
  else draftImages.delete(scope);
}
