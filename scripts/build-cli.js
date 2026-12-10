// Stages the npm package (the `flightdeck` command, no editor needed) in dist-cli/ from the same sources as the VS Code extension.
//   node scripts/build-cli.js            → dist-cli/ (then: cd dist-cli && npm pack      or      npm publish --access public)
// The npm name "flightdeck" belongs to another project: the package is flightdeck-cli (CLI_PACKAGE_NAME to change it); its command is flightdeck.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist-cli'), pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const NAME = process.env.CLI_PACKAGE_NAME || 'flightdeck-cli';
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const cp = (rel) => fs.cpSync(path.join(root, rel), path.join(out, rel), { recursive: true });
['server.js', 'boards.js', 'steps.js', 'codex.js', 'vibe.js', 'antigravity.js', 'ask.js', 'team.js', 'team-worker.js', 'team-api.js', 'limits.js', 'reply.js', 'kokoro.js', 'kokoro-worker.js', 'supertonic-worker.js', 'zh-g2p.js', 'demo.js', 'legacy.js', 'LICENSE', 'CHANGELOG.md', 'public', 'bin'].forEach(cp);   // no character pack ships with the command: the app draws its own cast
fs.mkdirSync(path.join(out, 'media'), { recursive: true }); fs.copyFileSync(path.join(root, 'media/icon.png'), path.join(out, 'media/icon.png'));
const cli = {
  name: NAME, version: pkg.version, description: 'Your Claude Code, Codex and Mistral Vibe agents as a live video call, from the terminal: a local page in your browser, plus one-line status for status bars. Free, open source, zero token cost.',
  bin: { 'flightdeck': 'bin/flightdeck.js' }, main: 'server.js', files: ['bin', 'server.js', 'boards.js', 'steps.js', 'codex.js', 'vibe.js', 'antigravity.js', 'ask.js', 'team.js', 'team-worker.js', 'team-api.js', 'limits.js', 'reply.js', 'kokoro.js', 'kokoro-worker.js', 'supertonic-worker.js', 'zh-g2p.js', 'demo.js', 'legacy.js', 'public', 'media', 'LICENSE', 'README.md', 'CHANGELOG.md'], license: 'MIT',
  engines: { node: '>=18' }, repository: { type: 'git', url: String(pkg.repository.url).replace(/^(git\+)?/, 'git+') }, homepage: pkg.homepage, bugs: pkg.bugs, keywords: ['claude-code', 'claude', 'codex', 'agents', 'sub-agents', 'monitoring', 'viewer', 'statusline', 'standup'],
  author: 'Đông Mẫn Phương', publishConfig: { access: 'public' },
};
fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify(cli, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'README.md'), `# Flightdeck (command line)

Your Claude Code, Codex and Mistral Vibe sessions as a live team call, without any editor. Free, MIT, and by default it never calls Claude: it reads the session files Claude Code, Codex, Mistral Vibe and Cowork already write, and calls Claude only to translate a call held in another language (French, Spanish or Brazilian Portuguese, or German, Danish, Japanese, Korean or Chinese once you say yes), or for the optional jokes.

\`\`\`bash
npx ${NAME}            # then open http://localhost:4747   (add --open to open it for you)
npx ${NAME} status     # ✋ 1 needs you · ⚙ 3 working
\`\`\`

Install once for status bars (faster than npx): \`npm i -g ${NAME}\`

- **Claude Code status line**: in \`~/.claude/settings.json\` add \`{ "statusLine": { "type": "command", "command": "flightdeck statusline" } }\`
- **tmux**: \`set -g status-right '#(flightdeck status --here)'\`
- **Anything else**: \`flightdeck status --json\`

Full documentation, the VS Code extension, the desktop app and the demo: ${pkg.homepage} · ${String(pkg.repository.url).replace(/\\.git$/, '')}

Unofficial: not affiliated with Anthropic, OpenAI or Mistral AI.
`);
console.log(`staged ${NAME}@${pkg.version} in dist-cli/`);
