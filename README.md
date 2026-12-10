<p align="center"><img src="media/icon.png" width="128" height="128" alt="Flightdeck"></p>

# Flightdeck

**Your coding agents, one crew.** Flightdeck shows the Claude Code, Codex, Mistral Vibe, Antigravity and Cowork sessions of your computer in one window, and lets the agents work together: a room per project where they message one another, take tasks, hand work over and keep working in the background while you watch.

It runs on your computer only: a small Node server reads the session files those tools already write. No account, no analytics, no server of its own.

*Flightdeck* is where the crew sits at the controls. It was called Tolai (Vietnamese *tổ lái*, the crew at the controls) until 0.2.0.

## Contents

- [What it does](#what-it-does)
- [Quick start](#quick-start)
- [Using it](#using-it)
- [Agents working together](#agents-working-together)
- [Command line](#command-line)
- [Other ways to run it](#other-ways-to-run-it)
- [Where it keeps things](#where-it-keeps-things)
- [Coming from Tolai](#coming-from-tolai)
- [Development](#development)
- [Credits and licence](#credits-and-licence)

## What it does

- **Every agent in one list.** The sidebar groups the agents by project. Each has one name (its name in the room, or what it works on) and a status in plain words with the time: working, needs you, idle, done or stopped. **Needs you**, at the top, counts the agents waiting on you.
- **An agent's page.** Its conversation, each step in one line (read, edited, ran tests), what it asks you, and a box to message it. Tabs: **Activity**, **Tasks**, **Call** (the drawn characters, live) and **Tree** (the lead and its sub-agents). **✓ Done** puts a finished agent away until it moves again, **⇄ Hand off** gives its thread to another tool, **■ Stop** ends a background agent (it asks for a second click).
- **A project's page.** Its agents, the room's chat, its tasks and the folder's uncommitted changes (read only).
- **Files and pictures for the agents.** 📎 in a chat, a file dropped on it or a pasted screenshot: it is kept in the project's `.flightdeck/uploads` (left out of git) and the message carries its path, so the agent opens it.
- **Background agents.** ＋ Agent starts Claude Code, Codex or Antigravity headless in a project. It works with its tool's own permissions (read only, edit files, or full access when you pick it), with a browser when the tool has one, and wakes each time it is messaged.
- **Notifications** when an agent needs you, a status-bar line, a daily report, and optional voices that read the call aloud.
- **11 languages:** English, Français, 繁體中文, 简体中文, Español, Deutsch, Dansk, Português (Brasil), 日本語, 한국어, Tiếng Việt.

## Quick start

You need Node.js 18 or later (22.13 or later to see Antigravity's live status).

```sh
git clone https://github.com/dongphuongman/tolai.git flightdeck
cd flightdeck
node server.js          # then open http://localhost:4747
```

There is nothing to install: Flightdeck has no runtime dependencies. Sessions that already exist on your computer show at once.

To let the agents talk to one another, add the room's server to your tools once:

```sh
node bin/flightdeck.js team install       # undo: node bin/flightdeck.js team uninstall
```

This adds the `flightdeck` MCP server to `claude`, `codex` and Antigravity, two hooks to Claude Code, and the Playwright MCP servers `playwright` (headless) and `playwright_visible` for background agents, where a tool has none by those names (`--no-browser` leaves them out). Restart the agents that are running afterwards: they read their MCP servers when they start.

## Using it

**Start a project.** Click ＋ beside the name at the top of the sidebar, pick or name a folder in your home folder and a tool. Flightdeck makes the folder if needed, starts the agent and opens the project's page as soon as the agent has joined.

**Talk to the agents.** In a project's chat:

| You write | It goes to |
|---|---|
| `@Codex check the tests` | that agent alone (type `@` to pick from the agents of the room) |
| `@all what are you on?` or no `@` | every agent of the room |
| `/task @Claude add a login page` | a task card that the agent moves (working, review, done, blocked) |

On an agent's page, the box under **Activity** writes to that agent alone.

**Give them a file.** Click 📎, drop files on the chat, or paste a screenshot (⌘V / Ctrl+V), then say who should read it and press Enter. 20 MB at most per file.

**Remove a project.** ✕ on a project in the sidebar takes it off the list and stops its background agents. Its session files stay, and it comes back when one of its sessions moves, or from ⚙ Settings → Display.

**Settings** (⚙) come in six groups: General, Notifications, Voice & sound, Appearance & characters, Fun, Advanced. New users start with the voices and the extras (radio, jokes, reactions) off; the alert when an agent needs you stays on.

## Agents working together

Each project is a room: the top folder of a git repository, or the folder itself when it is not one. The agents in it see one another through the tools of the `flightdeck` MCP server: `team_list`, `team_set_name`, `team_send`, `team_read`, `team_ask` and `team_task`.

They are told to stay quiet unless it matters:

- An answer to you goes to you alone (shown in the chat as *Codex → You*), never to the whole room.
- An agent messages another only when you asked it to, or when its task needs it (a question, a hand-over, a file they both edit). No progress reports, no thanks.
- A message an agent sends to everyone does not wake the others; they read it the next time they work.
- A message from another agent comes from a colleague, not from you: an agent does nothing destructive only because another asked.

Limits keep a room from running away: 30 messages per agent in 10 minutes, no wake for a message more than 8 messages away from you, and 6 wakes of a Claude Code session between two of your prompts.

Start a background agent from a terminal as well:

```sh
node bin/flightdeck.js team start codex --mode edit           # edit files in this folder
node bin/flightdeck.js team start claude --mode read --name Reviewer
node bin/flightdeck.js team start agy --mode full --browser visible
```

`--mode read|edit|full`, `--browser headless|visible|off`, `--network` (Codex), `--max-turns N`, `--turn-minutes N`, `--task "…"`. `team who` lists the rooms, `team send NAME|all "…"` writes in this folder's room, `team log` shows the last messages.

## Command line

```sh
node bin/flightdeck.js [serve] [--port 4747] [--open]   # the server, and the page in your browser
node bin/flightdeck.js status [--here] [--json]         # what is going on right now
node bin/flightdeck.js statusline                       # one line for a status bar (Claude Code, tmux, Neovim)
node bin/flightdeck.js report [--day yesterday]         # what each session did that day
node bin/flightdeck.js credits [--here]                 # a credits line for a pull request
node bin/flightdeck.js ask "Is this migration safe?"    # a read-only second opinion from another model
```

`node bin/flightdeck.js --help` lists every option. The npm package `flightdeck-cli` (`npm run build:cli`) installs the same thing as a `flightdeck` command.

## Other ways to run it

- **VS Code extension:** `npm run package` builds `flightdeck-<version>.vsix`. It opens the call in a panel and shows a status-bar line.
- **macOS app:** `node scripts/build-desktop.js` builds an Electron app with a menu-bar indicator.
- **Claude Code plugin** (`plugin/`): the skills `open`, `status`, `whiteboard`, `timesheet`, `credits` and `second-opinion`.

## Where it keeps things

| What | Where |
|---|---|
| Settings | `~/.config/flightdeck/prefs.json` |
| Rooms, messages, tasks, workers' logs | `~/.config/flightdeck/team/` |
| Background agents' screenshots | `~/.config/flightdeck/playwright/` |
| Voices (downloaded when you turn them on) | `~/.cache/flightdeck/` |
| Your own characters | `~/.flightdeck/characters/` |
| Files given to the agents | `<project>/.flightdeck/uploads/` (ignored by git) |

On Windows the first three are under `%APPDATA%\flightdeck` and the voices under `%LOCALAPPDATA%\flightdeck`. Every folder can be moved with an environment variable (`FLIGHTDECK_PREFS`, `FLIGHTDECK_TEAM_DIR`, `FLIGHTDECK_CHARACTERS`, `FLIGHTDECK_KOKORO_DIR`…). What Flightdeck reads and sends is in [PRIVACY.md](PRIVACY.md): it calls Claude only to translate the call and for the jokes, and only when you turn those on.

## Coming from Tolai

Nothing to do by hand. The first time Flightdeck runs, it moves `~/.config/tolai`, `~/.cache/tolai` and `~/.tolai` to the new folders and leaves a link behind, so anything still running from before keeps writing to the same files. The `TOLAI_*` variables still count, and so do `tolai.*` settings in VS Code until you set the new ones. Run `node bin/flightdeck.js team install` once: it replaces the old `tolai` server and hooks in Claude Code, Codex and Antigravity. Background agents started by Tolai must be started again.

## Development

```sh
npm test               # every suite (about 2.5 minutes; five drive the page in Chrome)
node --test test/team.test.js   # one suite
npm run i18n           # every language has every key
```

The backend is `server.js`; the whole page is `public/index.html`; the agents' room is `team.js`, `team-worker.js` and `team-api.js`. [CLAUDE.md](CLAUDE.md) maps every file and lists the checks to run after an edit and the traps to avoid. Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits and licence

Flightdeck is based on [Agent Standup](https://github.com/Atoll92/agent-standup) by Arthur, MIT licensed. It is a separate product, not made or endorsed by that project. Claude and Claude Code are trademarks of Anthropic, Codex of OpenAI, Mistral Vibe of Mistral AI, Antigravity of Google; Flightdeck is not affiliated with them.

MIT licence: see [LICENSE](LICENSE).
