<h1><img src="src/app/icon.svg" width="30" height="30" alt=""> LAST</h1>

Your Claude Code sessions, in a browser tab.

<picture>
  <source media="(max-width: 700px)" srcset="docs/tour-tall.webp">
  <img src="docs/tour-wide.webp" width="100%" alt="A short tour of LAST: the session list, a reply from the browser, a permission prompt, Mission control and the phone layout">
</picture>

LAST lists every Claude Code session on your machine and lets you keep chatting in any of them. It
reads the transcripts your terminal already writes and continues the session through the Claude Agent
SDK, so a reply you send here is waiting for you the next time you run `claude --resume`.

## Run it

```bash
npm ci
npm run dev
```

Open http://127.0.0.1:4123. You need Node.js 20.9 or newer, macOS or Linux (Windows is untested),
and [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and signed in. LAST reuses
your CLI credentials, so there is no API key to set up. If the list is empty, run `claude` in a
project once, then reload.

> [!WARNING]
> There is no login and no token. Anything that can reach `127.0.0.1:4123` has your whole Claude
> Code history and can run Bash on your machine as you. Do not run LAST on a shared machine, and do
> not port-forward or tunnel port 4123. Check whether your editor forwards ports for you.

> [!IMPORTANT]
> The default permission mode, Auto-approve safe actions, lets Anthropic's classifier approve calls
> it's confident about without asking you. Switch to Ask before changes to see everything first.

## Recommended setup (macOS)

To keep LAST running at `http://last.localhost`, with [pm2](https://pm2.keymetrics.io) as the process
manager and [Caddy](https://caddyserver.com) in front of it, run this once. You need
[Homebrew](https://brew.sh) and Node.js.

```bash
./scripts/setup.sh
```

It installs Caddy and pm2 if they are missing, adds a loopback-only `last.localhost` site to your
Caddyfile, creates `~/bin/last-init`, and adds a login agent that runs it. It asks for `sudo` if
Caddy is not running yet, because Caddy listens on port 80.

After pulling changes, run `~/bin/last-init`. It reinstalls and rebuilds only what is out of date,
then restarts LAST. It does the same at every login.

- LAST gets the `env` block of `~/.claude/settings.json`, so provider settings such as Vertex or
  Bedrock work. pm2 saves that environment under `~/.pm2`, which the script makes readable by you
  only.
- Run `setup.sh` again if you move the repository or switch Node.js versions.
- Logs: `/tmp/last-init.log` for the login run, `pm2 logs last` for the app.
- To undo it: `pm2 delete last && pm2 save`, delete `~/bin/last-init` and
  `~/Library/LaunchAgents/com.last.init.plist`, and remove the `# BEGIN last` block from the
  Caddyfile.

## What you get

- **Every session in one place**, grouped into workstreams, with git branch and last activity.
- **The whole conversation:** Markdown, code, tool calls and thinking, as the terminal showed them.
- **Reply from the browser.** The turn goes into the same transcript file your terminal uses.
- **Live.** Keep working in the terminal, and the open page follows along.
- **Permission prompts** in the browser: allow once, allow for the session, or deny.
- **Mission control** shows which chats need your answer and what each sub-agent is doing.
- **Your Claude Code setup.** MCP servers, plugins, allow list and hooks work as in the terminal.
- **Slash commands as you type.** `/` lists every command you can run, with what it does.
- **Queue or send now.** A message typed during a turn waits, or cuts in with Send now.
- **Side questions with `/btw`**, answered in a drawer without stopping the turn.
- **Works on a phone.** The sidebar becomes a drawer, and long replies become cards you swipe.
- **Keyboard first.** `⌘K` sessions, `⌘F` search, `⌘B` sidebar, `⌘J` send now, `Esc` stops a turn.
- **Nothing leaves your machine.** No telemetry, no analytics, no account, no server-side database.

<details>
<summary>Feature details</summary>

- **Finding sessions.** `⌘K`, or Browse by project in the sidebar, finds any session by title or
  project.
- **Streaming replies** with token count, cost and duration for every turn.
- **Clarifying questions.** When Claude asks a multiple-choice question, it opens as a dialog with
  each option's explanation next to it.
- **Permission modes**, in the composer: Ask before changes, Auto-accept edits, Plan only,
  Auto-approve safe actions (the default, as in Claude Code: Anthropic's own classifier approves or
  denies routine calls, and anything it isn't sure about still asks you), and Bypass permissions
  (the CLI's `--dangerously-skip-permissions`: nothing asks).
- **Send now** cuts in like `ctrl+x ctrl+s` in the terminal: Claude stops what it's doing and
  answers the message straight away, keeping everything it had already done. `⌘J` or `⌘⇧↵` sends
  what you typed that way without queueing it first.
- **`/btw`** works while a turn you started in LAST is running. The drawer answers from the
  conversation so far, without tools, and nothing is saved to the session. It keeps your side
  questions until you reload. Turns running in your terminal can't take side questions.
- **Cards.** Under a long answer, Show as cards splits it at its headings and bold labels and opens
  the pieces full screen, one card at a time. Swipe left and right to move between them.
- **Search.** `⌘F` finds text in prompts, replies, thinking and tool calls of the open session,
  opens the card that holds each match, and steps through them newest first.
- **Model and effort pickers**, and a light / dark / system theme.

</details>

<details>
<summary>Permissions, settings and troubleshooting</summary>

- **Permissions.** In Ask before changes, Auto-accept edits and Plan only, every tool call asks you
  first unless your Claude Code allow list already permits it. In Auto-approve safe actions, a call
  the classifier is confident should be denied just shows up as a warning after the fact. Only the
  calls it isn't sure about still reach you.
- **Settings.** Your user settings always load. A folder's own settings and its `CLAUDE.md` load
  only if you have accepted Claude Code's trust prompt for that folder or a folder above it. LAST
  never shows that prompt itself, so run `claude` in a folder once to trust it. Set
  `LAST_SETTING_SOURCES` to pick the sources yourself; an empty value loads no settings at all.
- **"ultracode"** in a message is a built-in Claude Code trigger, not a LAST feature. It opts that
  turn into the Workflow tool, which can spawn several subagents at once. It needs Workflows enabled
  on your Anthropic plan and a model that supports the deepest effort level; LAST can't check either
  of those for you. LAST shows a line when a workflow starts and when it finishes, but not its live
  progress in between.
- **Production-style run:** `npm run build`, then `npm start`. Press Ctrl-C to stop it.
  `npm run check-bind` tells you what is still listening on 4123.
- **Running turns outlive LAST.** Ctrl-C, a crash or a change to `next.config.ts` stops the server,
  but each running turn finishes in the background. When LAST is back, that chat shows as running
  until the turn ends, and Stop ends it. Claude can't ask you for a permission in that turn anymore,
  so a tool that needs one is denied. Press Stop first if you want a turn to end with LAST.
- **"Claude Code … does not support this model".** LAST talks to Claude through the copy of Claude
  Code bundled with `@anthropic-ai/claude-agent-sdk`, not the `claude` on your PATH. The SDK is
  pinned to 0.3.358, which bundles Claude Code 2.1.358. Newer Claude models need Claude Code
  2.1.280 or newer, so `claude update` won't fix this error. The SDK version in `package.json` has
  to go up.

</details>

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Notes

This is an unofficial, community-built project. It is not affiliated with, endorsed by or supported
by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic. LAST is provided as is, with no
warranty. You are responsible for what the agent does on your machine.

LAST depends on `@anthropic-ai/claude-agent-sdk`, which is proprietary to Anthropic PBC and is **not**
covered by LAST's licence. It is fetched from npm under Anthropic's own terms, and it spends your
Claude credits.

UI ideas were inspired by [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui). No code
was copied from it.

## License

[Apache-2.0](LICENSE).
