'use strict';
// `flightdeck team install`: the team server and the two Playwright servers a background agent browses with, added to stand-in
// claude, codex and agy in a home folder of their own; a server of the person's own by the same name is left as it is.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');

const root = fs.mkdtempSync(path.join(__dirname, '..', 'reports', 'team-install-'));
const HOME = path.join(root, 'home'), BIN = path.join(root, 'bin'), TEAM = path.join(root, 'flightdeck', 'team'), STORE = path.join(root, 'store');
for (const d of [HOME, BIN, TEAM, STORE, path.join(HOME, '.gemini', 'config')]) fs.mkdirSync(d, { recursive: true });
const SHOTS = path.join(root, 'flightdeck', 'playwright');

// a stand-in claude or codex: `mcp add|get|remove`, its servers in STORE/<tool>.json
const fake = `#!${process.execPath}
const fs = require('fs'), path = require('path'), tool = path.basename(process.argv[1]), f = path.join(${JSON.stringify(STORE)}, tool + '.json');
const db = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}, [sub, verb, ...a] = process.argv.slice(2);
if (sub !== 'mcp') process.exit(0);
if (verb === 'get') { const s = db[a[0]]; if (!s) process.exit(1); console.log(a[0] + '\\n  command: ' + s.command + '\\n  args: ' + s.args.join(' ')); process.exit(0); }
if (verb === 'remove') { const n = a.filter((x, i) => !x.startsWith('-') && a[i - 1] !== '-s')[0]; if (!db[n]) process.exit(1); delete db[n]; }
if (verb === 'add') { const k = a.indexOf('--'), head = a.slice(0, k), env = {}; let name = '';
  for (let i = 0; i < head.length; i++) { if (['-s', '-e', '--env'].includes(head[i])) { if (head[i] !== '-s') { const [x, ...v] = head[i + 1].split('='); env[x] = v.join('='); } i++; } else name = head[i]; }
  db[name] = { command: a[k + 1], args: a.slice(k + 2), env }; }
fs.writeFileSync(f, JSON.stringify(db));
`;
for (const t of ['claude', 'codex', 'agy']) { fs.writeFileSync(path.join(BIN, t), fake); fs.chmodSync(path.join(BIN, t), 0o755); }
const own = { command: '/opt/mine/npx', args: ['@playwright/mcp@latest'] };
fs.writeFileSync(path.join(STORE, 'codex.json'), JSON.stringify({ playwright: own }));
const AGY = path.join(HOME, '.gemini', 'config', 'mcp_config.json');
fs.writeFileSync(AGY, JSON.stringify({ mcpServers: { playwright_visible: own } }));

const flightdeck = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'flightdeck.js'), 'team', ...a], { encoding: 'utf8', env: { ...process.env, HOME, CLAUDE_CONFIG_DIR: path.join(HOME, '.claude'), FLIGHTDECK_TEAM_DIR: TEAM, PATH: BIN + path.delimiter + '/usr/bin:/bin' } });
const store = (t) => JSON.parse(fs.readFileSync(path.join(STORE, t + '.json'), 'utf8'));

test('install adds the browser where there is none, and keeps the person\'s own', () => {
  const r = flightdeck('install'); assert.strictEqual(r.status, 0, r.stderr);
  const c = store('claude'), x = store('codex'), g = JSON.parse(fs.readFileSync(AGY, 'utf8')).mcpServers;
  for (const s of [c, x, g]) assert.ok(s.flightdeck, 'the team server');
  assert.ok(c.playwright.args.includes('--headless') && c.playwright.args.includes(SHOTS), 'headless, screenshots beside the team folder');
  assert.ok(!c.playwright_visible.args.includes('--headless')); assert.strictEqual(c.playwright_visible.env.PLAYWRIGHT_MCP_HEADLESS, 'false');
  assert.ok(path.isAbsolute(c.playwright.command) && /npx/.test(c.playwright.command), 'an absolute npx');
  assert.deepStrictEqual(x.playwright, own, 'codex: the person\'s own playwright kept'); assert.ok(x.playwright_visible.args.includes(SHOTS));
  assert.deepStrictEqual(g.playwright_visible, own, 'agy: the person\'s own kept'); assert.ok(g.playwright.args.includes('--headless'));
  assert.match(r.stdout, /kept \(your own\)/);
  assert.match(flightdeck('install').stdout, /already there/, 'a second install changes nothing');
});

test('uninstall takes away only what Flightdeck added', () => {
  const r = flightdeck('uninstall'); assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(store('claude'), {});
  assert.deepStrictEqual(store('codex'), { playwright: own });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(AGY, 'utf8')).mcpServers, { playwright_visible: own });
});

test('--no-browser adds the team server only', () => {
  const r = flightdeck('install', 'claude', '--no-browser'); assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(Object.keys(store('claude')), ['flightdeck']);
  flightdeck('uninstall', 'claude');
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));
