# Contributing

Thanks for taking a look.

## Getting started

```bash
npm ci
npm run dev
```

The app runs at http://127.0.0.1:4123.

You need at least one Claude Code session on disk before the app shows anything. Run `claude` in any
project once, then reload.

## Before you open a pull request

Run all four checks. CI runs the same four on Node 20 and Node 22.

```bash
npm run typecheck
npm run lint
npm run format:check
npm run build
```

## House style

- No code comments and no docstrings. Anywhere. The whole codebase has none. Keep it that way.
- Prettier decides formatting. Run `npm run format` and do not argue with it.
- Styles are CSS Modules. Use the `--last-*` custom properties for colors and spacing. Do not
  hardcode values that already have a token.

## One hard rule

The `dev` and `start` scripts bind `127.0.0.1`. Never change that to `0.0.0.0`.

No pull request may add a way to expose the port. No host flag, no environment variable, no config
option, no proxy helper. LAST has no authentication, and it can run Bash as you. Binding anything
other than the loopback address turns it into a remote shell.

The one proxy in the repository is the Caddy site that `scripts/setup.sh` writes for
`http://last.localhost`. It is bound to `127.0.0.1` and `::1`, so it is reachable only from your own
machine. Keep it that way.

## Scripts

`scripts/setup.sh` and `scripts/last-init.sh` are the macOS setup described in the README. The npm
scripts are:

| Script                 | What it does                                          |
| ---------------------- | ----------------------------------------------------- |
| `npm run dev`          | Dev server on 127.0.0.1:4123                          |
| `npm run build`        | Production build                                      |
| `npm start`            | Serve the build on 127.0.0.1:4123                     |
| `npm run lint`         | ESLint                                                |
| `npm run typecheck`    | `next typegen` then `tsc --noEmit`                    |
| `npm run typegen`      | Generate Next's route types                           |
| `npm run format`       | Prettier write                                        |
| `npm run format:check` | Prettier check                                        |
| `npm run check-bind`   | What is listening on 4123. macOS and Linux; uses lsof |

`typecheck` runs `typegen` first because the app uses Next's generated route types, which live in the
gitignored `.next` directory. A fresh clone has to generate them before `tsc` can pass.

`dev`, `build` and `start` set `NEXT_TELEMETRY_DISABLED=1`. Without it, Next.js sends anonymous usage
data to its own telemetry service. LAST promises no telemetry, so keep it on any new script that
runs `next dev`, `next build` or `next start`.

`npm install` runs one postinstall script: `unrs-resolver`, a dev-only transitive dependency of
`eslint-config-next`.

## Layout

| Path             | What lives there                                                |
| ---------------- | --------------------------------------------------------------- |
| `src/lib`        | Shared types, zod schemas, formatters, HTTP helpers             |
| `src/server`     | Transcript parsing, the session registry, the file watcher, SSE |
| `src/client`     | Browser-side stores and hooks                                   |
| `src/app/api`    | Route handlers                                                  |
| `src/components` | UI, one CSS module per component                                |
| `src/theme.ts`   | The MUI theme, both colour schemes                              |

## Design

The UI is built on [MUI](https://mui.com) 9 with Emotion, and follows
[Material 3](https://m3.material.io/components) for shape, elevation, state layers and the tonal
surface roles. Colours come from the theme in `src/theme.ts`, which emits CSS variables under
`--mui-*`. `src/app/globals.css` aliases those to short `--last-*` names, and every CSS module uses
only those aliases. So a colour change lands in one file and both light and dark follow.

The split between the two files is not clean in one place, so it is worth knowing. Shadow colours are
themed (`palette.shadow.key` and `palette.shadow.ambient`), but the elevation geometry is composed in
`globals.css` as `--last-elev-1` through `--last-elev-3`, and `theme.ts` reads those back for the menu
and dialog defaults. The base corner radius is themed (`shape.borderRadius`). Everything else is a
literal value in `globals.css`: the rest of the radius scale, the state layer opacities, the durations,
the easings and the layout sizes (`--last-radius-*`, `--last-state-*`, `--last-duration-*`,
`--last-ease-*`).

The brand colour is emerald. MUI ships no emerald palette, so the scale in `src/theme.ts` is
[Tailwind's](https://tailwindcss.com/docs/colors), converted from its OKLCH values to sRGB. Light and
dark pick different steps off that one scale: the brand fill is emerald-700 on white and emerald-500
on black, because a single step cannot clear the contrast bar on both.

Theme switching goes through MUI's `useColorScheme`. The mode is stored on the server with the other
preferences (see LAST state below) through a custom `storageManager`, and the root layout hands it to
`InitColorSchemeScript` as the default mode, so there is no flash on reload.

Responsive layout has two breakpoints: 900px turns the sidebar into a drawer, 640px is the phone
layout. Both live in the CSS modules, and `src/client/use-media-query.ts` mirrors them for the few
places that need the value in JavaScript.

`globals.css` also holds the two `::highlight()` rules for search inside a chat. Turbopack's CSS
parser does not know `::highlight()` yet and reports a warning on every compile, but the rules reach
the browser unchanged. `next.config.ts` hides that one warning with `turbopack.ignoreIssue`, matched
on the file and the message, so any other problem in `globals.css` still shows. If a Next upgrade
changes that message, the warning comes back and the pattern needs an update.

## Fonts

Body text is [Google Sans](https://fonts.google.com/specimen/Google+Sans); monospace is Google Sans
Code. Google Sans Code is under the SIL Open Font License. Google Sans is served by the Google Fonts
API but is not in the open-licence catalogue. There is no `ofl/googlesans` entry in the
`google/fonts` repository. It is downloaded at build time into the gitignored `.next` directory, and
nothing is redistributed by this repository. If you need a fully open font stack, swap the body face.

A first build needs an internet connection, because `next/font/google` fetches the fonts at compile
time. It caches them afterwards.

The fallback stacks are set once, on each font's `fallback` option in `src/app/layout.tsx`, so
`--font-sans` and `--font-mono` carry the whole stack and `globals.css` and `theme.ts` only alias
them. Next has no fallback metrics for either face, so both fonts also set
`adjustFontFallback: false`. Without it, Next looks for those metrics on every compile, prints a
warning each time, and still builds no fallback face.

## Network surface

The server binds `127.0.0.1` only. `src/proxy.ts` runs on page and API requests (`/_next/static` and
the favicon are exempt from the matcher) and rejects any request whose `Host` is not the loopback
host on the current port. The port comes from `process.env.PORT` and falls back to `4123`; IPv6
loopback (`[::1]`) is allowed too.

API routes get stricter treatment: `OPTIONS` is refused, the `Sec-Fetch-Site`, `Sec-Fetch-Mode` and
`Sec-Fetch-Dest` headers must be present and correct so the checks fail closed, and unsafe methods
also need a matching `Origin` and a JSON content type. Page responses carry a nonce-based Content
Security Policy, and the image optimizer is turned off.

That `Host` allowlist stops remote hosts and stops web pages in your browser. It does not stop
another local process, and it does not stop another logged-in user. There is no authentication, by
design.

## LAST state

Everything LAST keeps outside Claude Code's own files lives on the server, in
`~/.last/state.json` (`LAST_STATE_DIR` moves the directory): workstreams, which session belongs to
which workstream, pins, sessions marked done, preferences (model, effort, theme, notifications, agent
rail width, which Mission control sections are expanded), composer drafts and the `/btw` side-question history of recent sessions. The browser keeps none of it in `localStorage` or `sessionStorage`,
so every device that reaches the server sees the same sidebar. Changes go through `POST /api/state`
and are pushed to every open tab on the session-list stream as a `state` frame. The file is written
atomically with mode `0600`; an unreadable file is moved aside and LAST starts fresh.

Notification permission is the one exception. The on/off preference is shared, but each browser
still has to grant permission itself.

## Settings files

`src/server/settings.ts` picks the settings sources for each chat from the chat's folder.

- `user` always loads: `~/.claude/settings.json`, your user MCP servers and your plugins.
- `project` and `local` load only when Claude Code's trust prompt has been accepted for the folder
  or a folder above it. LAST reads that from `~/.claude.json` with the same check the folder picker
  uses. `project` is also what loads `CLAUDE.md`.

Once a settings file is loaded, the SDK applies its allow rules before the browser prompt ever
appears, so anything on your allow list runs unprompted, and hooks in those files execute too. In
Auto mode, the default, Anthropic's classifier also decides the calls it's confident about on its
own and only escalates the rest to the same prompt. A folder you have not trusted cannot add allow
rules, hooks, MCP servers or instructions of its own.

`LAST_SETTING_SOURCES` overrides that choice for every chat. It is a comma separated list of `user`,
`project` and `local`. An empty value loads no settings files at all, which also leaves out your MCP
servers, plugins and `CLAUDE.md`. The model list probe in `src/server/models.ts` loads no settings
files either way, so refreshing the list never runs your hooks.

## Ultracode and the Workflow tool

Typing "ultracode" in a prompt is a Claude Code trigger, not something LAST builds. It's on by
default in the SDK; LAST doesn't set `workflowKeywordTriggerEnabled` or `Options.settings.ultracode`
anywhere. Whether it does anything still depends on Workflows being enabled for the account's plan
and the session running a model that supports the deepest effort level, and there's no field in the
SDK that tells a host either of those things in advance.

`src/server/sdk-frames.ts` turns a workflow's `task_started` and `task_notification` system messages
into the two divider lines you see in the transcript. It does not handle `task_progress` or
`task_updated`, so there's no live status while a workflow runs, only a start and an end. It also
only tracks tasks with `task_type === "local_workflow"`; other background task types (shell,
subagent, MCP) still go through `mapSystem`'s default `return [];` and stay invisible.

`src/client/thread.ts`'s `isTaskTool` only matches `"Task"` and `"Agent"`, and its `taskPos`/`subText`
fields hold exactly one nested stream at a time. A workflow's internal `agent()` calls, if the SDK
tags them with the same `parent_tool_use_id` nesting Task subagents use, would either get dropped or
mixed together under whatever tool card `taskPos` happens to point at. Nobody has confirmed whether
the SDK nests them that way at all.

Route.ts never sets `Options.perTaskStopAffordance`. That's deliberate: the SDK fails closed without
it, so pressing Stop or Escape kills any background workflow along with the current turn, which is
the safe default given LAST has no per-task stop control. If that ever changes, a real stop control
has to ship in the same change, per the SDK's docs on that field.

## Side questions

`/btw` calls the SDK's `Query.askSideQuestion`, the same control request the CLI's own `/btw` uses.
It isn't declared in `sdk.d.ts`, so `src/server/side-question.ts` reaches it through a cast and
fails with a clear error if an SDK bump removes it. Check that it still exists when you raise the
SDK version.

It only works on a live query, so side questions are refused when no turn is running and when the
turn is running in a terminal, and the composer says which. A resumed copy of the session could
answer those too, but it would re-read the whole conversation for every question. When a turn's
result arrives the SDK closes the CLI's stdin, which cancels any side question still in flight. The
drawer shows that as "The turn ended before Claude answered", with a button to ask it in the main
thread.

## Where your data lives

LAST reads `~/.claude/projects/**/*.jsonl`, or `$CLAUDE_CONFIG_DIR/projects` when that variable is
set. New turns are appended by Claude Code to the same transcript file your terminal uses. Sessions
whose working directory sits under `~/.claude` or a `~/.claude-*` folder (the claude-mem plugin, for
example) are hidden from the list as plugin scratch sessions. Headless `claude -p` runs (transcripts
whose entrypoint is `sdk-cli`) are hidden too, so scheduled agents don't crowd out the sessions you
work in. The list still fills up to 300 sessions you can see, and a hidden session still opens from
its direct URL.

Outside of that it writes nothing but your browser's `localStorage`:

| Key                 | What it holds                     |
| ------------------- | --------------------------------- |
| `last:model`        | Selected model                    |
| `last:effort`       | Selected effort                   |
| `last:drafts`       | Unsent composer text per session  |
| `last:pins`         | Session ids pinned to the sidebar |
| `last-mode`         | Theme mode (MUI)                  |
| `last-color-scheme` | Resolved colour scheme (MUI)      |

No telemetry. No analytics. No server-side database. No account. No network calls except the Claude
API reached through your CLI credentials.

## Troubleshooting

- **The sidebar is empty.** There are no transcripts under that path. Run `claude` once in a project,
  then reload.
- **Port already in use.** Run `npm run check-bind` to see what is holding 4123.

## Found a security problem

Do not open a public issue. Use the **Security** tab on this repository and pick **Report a
vulnerability**, which opens a private advisory.

## AGENTS.md

Part of `AGENTS.md` is machine-generated. `next dev` rewrites the block between the
`BEGIN:nextjs-agent-rules` and `END:nextjs-agent-rules` markers every time it runs. Leave that block
alone. Add anything of your own below the END marker.
