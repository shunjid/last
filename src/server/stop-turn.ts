import "server-only";

import { registries, type StreamState } from "./registries";

const KILL_AFTER_MS = 5_000;

export function stopTurn(state: StreamState) {
  state.stopped = true;
  const { runner, turn } = state;
  if (!runner) return;

  setTimeout(() => {
    if (registries.streams.get(state.streamId) === state) runner.close();
  }, KILL_AFTER_MS).unref?.();

  void Promise.allSettled([
    runner.interrupt(),
    ...(turn?.tasks ?? []).map((task) => runner.stopTask(task.task_id)),
  ]).then(() => {
    if (turn?.idle && !state.sendNow) turn.close();
  });
}
