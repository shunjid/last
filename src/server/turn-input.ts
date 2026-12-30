import "server-only";

import type { SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

const FOLLOW_UP_MS = 10_000;

export class TurnInput {
  private queue: SDKUserMessage[];
  private wake: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  closed = false;
  idle = false;
  tasks: { ambient?: boolean; task_id: string }[] = [];

  constructor(first: SDKUserMessage) {
    this.queue = [first];
  }

  async *messages() {
    for (;;) {
      const next = this.queue.shift();
      if (next) yield next;
      else if (this.closed) return;
      else await new Promise<void>((resolve) => (this.wake = resolve));
    }
  }

  push(message: SDKUserMessage): boolean {
    if (this.closed) return false;
    this.idle = false;
    this.disarm();
    this.queue.push(message);
    this.wake?.();
    return true;
  }

  close() {
    this.closed = true;
    this.disarm();
    this.wake?.();
  }

  observe(message: SDKMessage, awaitingSend: boolean) {
    if (message.type === "result") {
      this.idle = true;
      if (!awaitingSend && !this.working()) this.close();
      return;
    }
    if (message.type !== "system") return;
    if (message.subtype === "init") {
      this.idle = false;
      this.disarm();
    }
    if (message.subtype === "background_tasks_changed") {
      this.tasks = message.tasks;
      this.disarm();
      if (this.idle && !awaitingSend && !this.working()) {
        this.timer = setTimeout(() => this.close(), FOLLOW_UP_MS);
      }
    }
  }

  private working() {
    return this.tasks.some((task) => !task.ambient);
  }

  private disarm() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
