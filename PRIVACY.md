# Privacy

Flightdeck runs on your computer. It reads the session files that Claude Code, Codex, Mistral Vibe, Antigravity and the Claude desktop app already write, and shows them to you. It has no account, no analytics and no server of its own.

What leaves your computer, and only when you use it:

| When | What is sent, and to whom |
|---|---|
| You turn on the call in another language, or the jokes | The text to translate, to Claude: through your own `claude` command, or the Anthropic API when `ANTHROPIC_API_KEY` is set |
| You install the natural voices | The voice models are downloaded from Hugging Face (fixed versions, each file checked) |
| You start a background agent of the team | That agent is your own Claude Code, Codex or Antigravity, with your own account: it sends what those tools send |
| A background agent of the team opens its browser | `npx` downloads Playwright's MCP server (`@playwright/mcp`, a fixed version) from npm the first time, and Playwright its Chrome; the pages it visits are the agent's. `flightdeck team install --no-browser` leaves the browser out |
| `flightdeck ask` (a second opinion) | The question, to the reviewer tool you chose |

Flightdeck never counts its users, never checks for updates on its own, and loads nothing from the internet otherwise. Artifacts on the shared screen load their libraries from the internet only if you turn that on in Settings.
