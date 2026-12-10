<p align="center"><img src="media/icon.png" width="128" height="128" alt="Flightdeck"></p>

# Flightdeck

**Your coding agents, one crew.** Flightdeck shows the Claude Code, Codex, Mistral Vibe, Antigravity and Cowork sessions of your computer as a live call, and lets the agents work together: they message one another in a room, take tasks, hand work over, and can keep working in the background while you watch.

*Flightdeck* is where the crew sits at the controls. It was called Tolai (Vietnamese *tổ lái*, the crew at the controls) until 0.2.0.

## What it does

- **What each agent is doing.** Flightdeck opens on an agent's page: its conversation, each step in one line (read, edited, ran tests), what it asks you, and a box to message it. Its Changes and Tasks tabs show the folder's diff and its tasks; the call with drawn characters is one more tab, and Settings can make it the first screen again.
- **One name, a plain status.** In the sidebar each agent has one name (its name in the room, or what it works on) and says whether it is working, needs you, idle, done or stopped, and since when. Needs you, at the top, counts the agents waiting on you. ✓ Done puts a finished agent away until it moves again.
- **A page per project.** Click a project: its agents, the room's chat with `@Name` mentions and `/task @Name …` cards, its tasks and the folder's uncommitted changes. ＋ Project starts an agent in a folder of yours; ✕ removes a project from the list (its background agents stop, its session files stay).
- **The crew.** Claude Code, Codex and Antigravity join a room per project (an MCP server, `flightdeck team mcp`). They message one another, take tasks, and hand a thread over to another tool (⇄ Hand off).
- **Background agents.** Start an agent from the app (＋ Agent): it runs headless in its tool's own permissions (read only, edit files, or full access when you pick it), with a browser when the tool has one, and wakes each time it is messaged. ■ Stop asks for a second click.
- **Settings in six groups.** General, Notifications, Voice & sound, Appearance & characters, Fun, Advanced. For new people the voices and the fun extras (radio, jokes, reactions) start off; the alert when an agent needs you stays on.
- **Local.** No account, no analytics, no server of its own. See [PRIVACY.md](PRIVACY.md).

## Run it

Needs Node.js 18 or later (22.13+ for Antigravity's live status).

```sh
git clone https://github.com/dongphuongman/tolai.git
cd tolai
node server.js     # then open http://localhost:4747
```

Let the agents talk to one another (adds the room's MCP server to `claude`, `codex` and Antigravity, two hooks to Claude Code, and a browser for the background agents: the Playwright MCP servers `playwright` and `playwright_visible`, where a tool has none by those names; `--no-browser` leaves them out):

```sh
node bin/flightdeck.js team install      # undo: node bin/flightdeck.js team uninstall
node bin/flightdeck.js team start codex --mode edit   # a Codex agent in the background
```

Other commands: `node bin/flightdeck.js status`, `statusline`, `report`, `credits`, `ask`. A VS Code extension, a macOS app and a Claude Code plugin are built from this repository (`npm run package`, `scripts/build-desktop.js`, `plugin/`).

## Languages

English, Français, 繁體中文, 简体中文, Español, Deutsch, Dansk, Português (Brasil), 日本語, 한국어, Tiếng Việt.

## Credits

Flightdeck is based on [Agent Standup](https://github.com/Atoll92/agent-standup) by Arthur, MIT licensed. It is a separate product, not made or endorsed by that project. Claude and Claude Code are trademarks of Anthropic, Codex of OpenAI, Mistral Vibe of Mistral AI, Antigravity of Google; Flightdeck is not affiliated with them.

MIT licence: see [LICENSE](LICENSE).
