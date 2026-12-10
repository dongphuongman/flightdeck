# Changelog

## 0.2.0

- Tolai is now **Flightdeck**: the app, the `flightdeck` command, the extension, the plugins and the agents' room server. An older install keeps working: its settings, room, voices and characters move to the new folders (`~/.config/flightdeck`, `~/.cache/flightdeck`, `~/.flightdeck`), the `TOLAI_*` variables still count, and `flightdeck team install` replaces the `tolai` server and hooks in Claude Code, Codex and Antigravity.
- Flightdeck now opens on an agent's page: what it was asked, each of its steps in one line, what it asks you and a box to message it, with Changes, Tasks, Call and Tree as tabs. Settings › General › Default screen brings the call back as the first screen.
- Each project has a page of its own: its agents, the room's chat with @Name mentions and /task cards, its tasks and the folder's uncommitted changes. It replaces Home, the Team panel and the separate team chat page; old chat links open the matching project or agent.
- One name per agent everywhere (its name in the room, or what it works on), and a status in plain words with the time: working, needs you, idle, done or stopped.
- Needs you, at the top of the sidebar, counts the agents waiting on you.
- ＋ Project starts an agent in a folder of yours (made if it does not exist yet); ✕ removes a project from the list, its background agents stop and its session files stay.
- ✓ Done on an agent's page puts a finished agent away until it moves again; ↺ Not done brings it back.
- ■ Stop asks for a second click before it stops a background agent.
- Settings come in six groups: General, Notifications, Voice & sound, Appearance & characters, Fun, Advanced. A dot on ⚙ shows where they are until you first open them.
- For new people the voices and the fun extras start off, while the alert when an agent needs you stays on. Existing settings stay as they were.
- `flightdeck team install` also gives the background agents a browser (Playwright, headless unless you tick Show the browser); `--no-browser` leaves it out.
- In VS Code, ＋ Agent, New project and Hand off start their agent again.
- A Mistral Vibe session's project page and Changes tab open too.
- A project's chat, and an agent's message box under Activity, take files and pictures for its agents to read: 📎, a drop, or a pasted screenshot. Each is kept in the project's `.flightdeck/uploads` (left out of git) and the message carries its path.
- Agents no longer chat among themselves about everything: an answer to you goes to you alone (`team_send` to "you"), they message another agent only when you ask or their task needs it, and an agent's message to everyone no longer wakes the others.
- Typing @ in a project's chat lists its agents to pick from (↑ ↓, Enter or Tab, or a click); Codex and Antigravity agents of a folder show under that project instead of a second one named after Claude Code's key for it.
- A new project, and an agent still waiting for its first message, show in the list at once; the new project's page opens by itself, and a folder that is not a git repository says so instead of failing.
- In the call, an agent of a team room goes by its name in the room, as in the list and its page.
- Details says how many agents are on the call and for how long you have watched, in words; the empty screen no longer asks you to type a command and hides the tabs of a session it does not have; Settings labels the Live / Replay / Demo switch and no longer shows Voices ready in the warning colour; a replay names its project by its folder, as the rest of the app does.
- The Codex network box shows only when Codex is picked, the empty screen has one main button, and the session tabs appear only in the call.
- Removing a project from the list stops every background agent of it, found by its session, its folder or its name. An agent's page no longer has a Changes tab: the folder's changes are on the project's page.
- The app, the extension and the page now come in English and Vietnamese only; whoever had picked another language gets English.

## 0.1.0

- First release of Tolai, a separate product based on Agent Standup (MIT).
- The agents of a project work as one crew: Claude Code, Codex and Antigravity message one another in a room, take tasks, hand work over, and can run in the background.
- One app: the sidebar of projects and sessions, the call, Chat, Changes and Tasks tabs, a Settings page, the ⌘K palette and the Details panel.
- A worker can be started with full access (no sandbox, no permission asked) when the person picks it.
- New name, icon and characters. No shop, no usage counting, no update check.
