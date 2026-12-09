<p align="center"><img src="media/icon.png" width="128" height="128" alt="Tolai"></p>

# Tolai

**Your coding agents, one crew.** Tolai shows the Claude Code, Codex, Mistral Vibe, Antigravity and Cowork sessions of your computer as a live call, and lets the agents work together: they message one another in a room, take tasks, hand work over, and can keep working in the background while you watch.

*Tolai* comes from Vietnamese *tổ lái*, the crew at the controls.

## What it does

- **The call.** Each session is a call: the lead agent and its sub-agents as drawn characters, their voices, what they say and do, the shared screen with the command, the file or the page they work on.
- **The crew.** Claude Code, Codex and Antigravity join a room per project (an MCP server, `tolai team mcp`). They `team_send`, `team_ask`, take `/task` cards, and hand a thread over to another tool.
- **Background agents.** Start an agent from the app (＋ New agent): it runs headless in its tool's own permissions (read only, edit files, or full access when you pick it) and wakes each time it is messaged.
- **One app.** A sidebar of projects and sessions, a Needs you list, Chat, Changes and Tasks tabs per session, a Settings page, the ⌘K palette and a Details panel.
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
node bin/tolai.js team install      # undo: node bin/tolai.js team uninstall
node bin/tolai.js team start codex --mode edit   # a Codex agent in the background
```

Other commands: `node bin/tolai.js status`, `statusline`, `report`, `credits`, `ask`. A VS Code extension, a macOS app and a Claude Code plugin are built from this repository (`npm run package`, `scripts/build-desktop.js`, `plugin/`).

## Languages

English, Français, 繁體中文, 简体中文, Español, Deutsch, Dansk, Português (Brasil), 日本語, 한국어, Tiếng Việt.

## Credits

Tolai is based on [Agent Standup](https://github.com/Atoll92/agent-standup) by Arthur, MIT licensed. It is a separate product, not made or endorsed by that project. Claude and Claude Code are trademarks of Anthropic, Codex of OpenAI, Mistral Vibe of Mistral AI, Antigravity of Google; Tolai is not affiliated with them.

MIT licence: see [LICENSE](LICENSE).
