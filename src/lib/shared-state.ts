import { DEFAULT_MODEL, type SharedState, type StateOp } from "./types";

export const MODE_KEY = "last-server-mode";
export const SCHEME_KEY = "last-server-color-scheme";

export const AGENT_RAIL_MIN = 25;
export const AGENT_RAIL_MAX = 80;
export const PEEK_PANE_MIN = 30;
export const PEEK_PANE_MAX = 85;

export const MAX_PINS = 200;
export const MAX_WORKSTREAMS = 200;
export const MAX_ASSIGNMENTS = 5_000;

export const WORKSTREAM_COLORS = [
  "#34d399",
  "#82abf8",
  "#e0a34a",
  "#c4a1ff",
  "#f28b7d",
  "#7dd3fc",
  "#f0abfc",
  "#a3e635",
];

export const EMPTY_STATE: SharedState = {
  assignments: {},
  done: [],
  epoch: "",
  pins: [],
  prefs: {
    agentRail: 50,
    effort: "auto",
    missionOpen: [],
    model: DEFAULT_MODEL,
    notify: false,
    peekPane: null,
    theme: "system",
  },
  revision: 0,
  workstreams: [],
};

function toggle(list: string[], id: string, on: boolean, limit: number) {
  const rest = list.filter((value) => value !== id);
  return on ? [id, ...rest].slice(0, limit) : rest;
}

function capAssignments(assignments: Record<string, string>) {
  const keys = Object.keys(assignments);
  if (keys.length <= MAX_ASSIGNMENTS) return assignments;
  return Object.fromEntries(keys.slice(-MAX_ASSIGNMENTS).map((key) => [key, assignments[key]]));
}

export function nextColor(state: SharedState) {
  return WORKSTREAM_COLORS[state.workstreams.length % WORKSTREAM_COLORS.length];
}

export function reduceState(state: SharedState, op: StateOp, now: number): SharedState {
  switch (op.op) {
    case "pin":
      return { ...state, pins: toggle(state.pins, op.sessionId, op.pinned, MAX_PINS) };
    case "done":
      return { ...state, done: toggle(state.done, op.sessionId, op.done, MAX_ASSIGNMENTS) };
    case "assign": {
      const assignments = { ...state.assignments };
      delete assignments[op.sessionId];
      const known = state.workstreams.some((workstream) => workstream.id === op.workstreamId);
      if (op.workstreamId && known) assignments[op.sessionId] = op.workstreamId;
      return { ...state, assignments: capAssignments(assignments) };
    }
    case "create-workstream": {
      if (state.workstreams.some((workstream) => workstream.id === op.id)) return state;
      if (state.workstreams.length >= MAX_WORKSTREAMS) return state;
      const workstreams = [
        { archived: false, color: op.color, createdAt: now, id: op.id, name: op.name, notes: "" },
        ...state.workstreams,
      ];
      const assignments = op.sessionId
        ? capAssignments({ ...state.assignments, [op.sessionId]: op.id })
        : state.assignments;
      return { ...state, assignments, workstreams };
    }
    case "update-workstream":
      return {
        ...state,
        workstreams: state.workstreams.map((workstream) =>
          workstream.id === op.id
            ? {
                ...workstream,
                ...(op.name !== undefined ? { name: op.name } : {}),
                ...(op.color !== undefined ? { color: op.color } : {}),
                ...(op.notes !== undefined ? { notes: op.notes } : {}),
                ...(op.archived !== undefined ? { archived: op.archived } : {}),
              }
            : workstream,
        ),
      };
    case "delete-workstream":
      return {
        ...state,
        assignments: Object.fromEntries(
          Object.entries(state.assignments).filter(([, id]) => id !== op.id),
        ),
        workstreams: state.workstreams.filter((workstream) => workstream.id !== op.id),
      };
    case "prefs":
      return { ...state, prefs: { ...state.prefs, ...op.prefs } };
  }
}
