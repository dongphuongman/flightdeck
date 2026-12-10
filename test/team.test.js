'use strict';
process.env.FLIGHTDECK_ALL_SESSIONS = '1';   // every session, as before Flightdeck showed only its team rooms' (server.js teamFilter)
// The agents' room (team.js): two stand-in agents start the MCP server, as Claude Code would, and talk through it.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');

const root = fs.mkdtempSync(path.join(__dirname, '..', 'reports', 'team-test-'));
const DIR = path.join(root, 'team'), CC = path.join(root, 'cc-sessions'), PROJ = path.join(root, 'proj');
fs.mkdirSync(CC, { recursive: true }); fs.mkdirSync(PROJ, { recursive: true });
process.env.FLIGHTDECK_TEAM_DIR = DIR;
const team = require('../team.js');

function agent(sid) {   // a stand-in agent: a shell that stays the MCP server's parent, so that each has a process of its own, as each real agent does
  const bin = path.join(__dirname, '..', 'bin', 'flightdeck.js');
  const p = spawn('/bin/sh', ['-c', `FLIGHTDECK_TEAM_PID=$$ "${process.execPath}" "${bin}" team mcp; true`], { cwd: PROJ, env: { ...process.env, FLIGHTDECK_TEAM_DIR: DIR, FLIGHTDECK_CC_SESSIONS: CC, FLIGHTDECK_TEAM_TOOL: 'claude', FLIGHTDECK_TEAM_ROOM: 'room-1' }, stdio: ['pipe', 'pipe', 'inherit'] });
  fs.writeFileSync(path.join(CC, p.pid + '.json'), JSON.stringify({ pid: p.pid, sessionId: sid, cwd: PROJ }));
  let buf = '', n = 0; const wait = new Map();
  p.stdout.setEncoding('utf8'); p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const j = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); const w = wait.get(j.id); if (w) { wait.delete(j.id); w(j); } } });
  const rpc = (method, params) => new Promise((res) => { const id = ++n; wait.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const tool = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); return { text: r.result.content[0].text, err: !!r.result.isError }; };
  return { p, rpc, tool, stop: () => p.stdin.end() };
}

test('two agents meet in a room and talk', async (t) => {
  const a = agent('aaaaaaaa-0000-0000-0000-000000000001'), b = agent('bbbbbbbb-0000-0000-0000-000000000002');
  t.after(() => { a.stop(); b.stop(); });
  const init = await a.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.match(init.result.instructions, /not from the person/);
  await b.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  const tools = (await a.rpc('tools/list', {})).result.tools.map((x) => x.name);
  assert.deepStrictEqual(tools.sort(), ['team_ask', 'team_list', 'team_read', 'team_send', 'team_set_name', 'team_task']);

  assert.match((await b.tool('team_set_name', { name: 'Reviewer' })).text, /"Reviewer"/);
  const who = await a.tool('team_list');
  assert.match(who.text, /You are "Claude"/); assert.match(who.text, /Reviewer/);

  const unknown = await a.tool('team_send', { to: 'Nobody', text: 'hi' });
  assert.ok(unknown.err); assert.match(unknown.text, /In it now: Reviewer/);

  const sent = await a.tool('team_send', { to: 'Reviewer', text: 'Please check src/x.js' });
  assert.match(sent.text, /^Sent \(m/);
  const got = await b.tool('team_read');
  assert.match(got.text, /from Claude/); assert.match(got.text, /Please check src\/x\.js/);
  assert.strictEqual((await b.tool('team_read')).text, 'No new message.');

  const asking = a.tool('team_ask', { to: 'Reviewer', question: 'Is it done?', wait_seconds: 10 });
  const q = await b.tool('team_read', { wait_seconds: 5 }), qid = /\[message (m\w+)/.exec(q.text)[1];
  await b.tool('team_send', { to: 'Claude', text: 'Yes, all good.', reply_to: qid });
  assert.match((await asking).text, /Answer from Reviewer:\nYes, all good\./);

  const nudge = await b.tool('team_send', { to: 'all', text: 'Taking tests/' });
  assert.match(nudge.text, /everyone/);
  assert.match((await a.tool('team_list')).text, /1 unread message/);

  const t1 = team.teamOf('claude', 'aaaaaaaa-0000-0000-0000-000000000001');
  assert.deepStrictEqual(t1.mates.map((m) => [m.sid, m.name]), [['bbbbbbbb-0000-0000-0000-000000000002', 'Reviewer']]);
  assert.strictEqual(t1.msgs.length, 4);
  assert.deepStrictEqual(team.teamOf('claude', 'cccccccc-0000-0000-0000-000000000003').mates, []);

  await a.tool('team_read');   // the person-only answers: shown in the room's chat, handed to no agent
  const toYou = await a.tool('team_send', { to: 'you', text: 'Done: src/x.js is fixed' });
  assert.match(toYou.text, /to You\.$/);
  const last = () => JSON.parse(fs.readFileSync(path.join(DIR, 'messages.jsonl'), 'utf8').trim().split('\n').pop());
  assert.deepStrictEqual(last().to.map((x) => [x.tool, x.pid]), [['person', 0]]);
  assert.strictEqual((await b.tool('team_read')).text, 'No new message.', 'the other agent gets nothing');
  fs.appendFileSync(path.join(DIR, 'messages.jsonl'), JSON.stringify({ v: 1, id: 'mperson1', at: Date.now(), room: last().room, from: { name: 'You', tool: 'person', sid: '', pid: 1 }, to: [{ name: 'Claude', tool: 'claude', sid: '', pid: a.p.pid }], text: 'What changed?' }) + '\n');
  const ans = await a.tool('team_send', { to: 'all', text: 'Only src/x.js', reply_to: 'mperson1' });
  assert.match(ans.text, /to You\./, 'an answer to the person sent to everyone goes to the person alone');
  assert.strictEqual((await b.tool('team_read')).text, 'No new message.');
});

test('what wakes an agent: a message to it or from the person, not another agent\'s message to everyone', () => {
  const m = (o) => ({ from: { tool: 'codex' }, to: [], ...o });
  assert.ok(team.wakes(m({})));
  assert.ok(!team.wakes(m({ all: 1 })));
  assert.ok(team.wakes(m({ all: 1, from: { tool: 'person' } })));
  assert.ok(!team.wakes(m({ hop: 8 })));
});

test('a message too long, and an empty one, are refused', async (t) => {
  const a = agent('dddddddd-0000-0000-0000-000000000004'), b = agent('eeeeeeee-0000-0000-0000-000000000005');
  t.after(() => { a.stop(); b.stop(); });
  await a.tool('team_list'); await b.tool('team_list');
  const long = await a.tool('team_send', { to: 'all', text: 'x'.repeat(9000) });
  assert.ok(long.err); assert.match(long.text, /longer than 8000/);
  const empty = await a.tool('team_send', { to: 'all', text: '   ' });
  assert.ok(empty.err);
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('the call of a session shows the agents it talked with, and what they said', () => {
  const projects = path.join(root, 'projects'), key = '-proj', A = '11111111-0000-0000-0000-00000000000a', B = '22222222-0000-0000-0000-00000000000b', T = Date.parse('2026-01-01T00:00:00Z');
  fs.mkdirSync(path.join(projects, key), { recursive: true });
  const at = (s) => new Date(T + s * 1000).toISOString(), lines = (sid, words) => [{ type: 'user', timestamp: at(0), sessionId: sid, cwd: PROJ, message: { role: 'user', content: 'start' } }, { type: 'assistant', timestamp: at(1), sessionId: sid, cwd: PROJ, message: { id: 'msg_' + sid.slice(0, 4), role: 'assistant', content: [{ type: 'text', text: words }] } }].map((x) => JSON.stringify(x)).join('\n') + '\n';
  fs.writeFileSync(path.join(projects, key, A + '.jsonl'), lines(A, 'I am the lead'));
  fs.writeFileSync(path.join(projects, key, B + '.jsonl'), lines(B, 'I review'));
  const room = path.join(root, 'team-call'); fs.mkdirSync(room, { recursive: true });
  const msg = (id, s, from, to, text) => JSON.stringify({ v: 1, id, at: T + s * 1000, room: 'r', from, to: [to], text }) + '\n';
  const pa = { name: 'Claude', tool: 'claude', sid: A, pid: 1 }, pb = { name: 'Reviewer', tool: 'claude', sid: B, pid: 2 };
  fs.writeFileSync(path.join(room, 'messages.jsonl'), msg('m1', 2, pa, pb, 'Please review x.js') + msg('m2', 3, pb, pa, 'Looks good'));
  const was = { p: process.env.FLIGHTDECK_PROJECTS, t: process.env.FLIGHTDECK_TEAM_DIR };
  process.env.FLIGHTDECK_PROJECTS = projects; process.env.FLIGHTDECK_TEAM_DIR = room;
  for (const k of ['FLIGHTDECK_PREFS', 'FLIGHTDECK_KOKORO_DIR']) process.env[k] = path.join(root, k);
  try {
    const server = require('../server.js'), tl = server.timeline(key, A), mate = tl.agents.find((x) => x.team);
    assert.ok(mate, 'the reviewer is in the call'); assert.strictEqual(mate.own, 'Reviewer');
    const said = tl.events.filter((e) => e.team).map((e) => [e.kind, e.agent, e.to, e.text]);
    assert.deepStrictEqual(said, [['order', 'main', mate.id, 'Please review x.js'], ['order', mate.id, 'main', 'Looks good']]);
    assert.ok(!tl.events.some((e) => e.kind === 'report' && !e.team && e.agent === mate.id), 'its last words are no report: it has no lead');
  } finally { process.env.FLIGHTDECK_PROJECTS = was.p; process.env.FLIGHTDECK_TEAM_DIR = was.t; }
});

test('the Stop hook hands over the messages that came, six times at most between two prompts', () => {
  const { spawnSync } = require('child_process'), dir = path.join(root, 'team-hook'), bin = path.join(__dirname, '..', 'bin', 'flightdeck.js');
  fs.mkdirSync(path.join(dir, 'agents'), { recursive: true });
  const me = 4242424, peer = process.pid;   // the session's identity is pinned, as a worker pins it
  fs.writeFileSync(path.join(dir, 'agents', me + '.json'), JSON.stringify({ name: 'Lead', tool: 'claude', sid: 's1', pid: me, room: 'r', since: 1, at: 1 }));
  const env = { ...process.env, FLIGHTDECK_TEAM_DIR: dir, FLIGHTDECK_TEAM_PID: String(me) };
  const hook = (kind) => spawnSync(process.execPath, [bin, 'team', 'hook', kind], { env, input: JSON.stringify({ session_id: 's1', hook_event_name: kind }), encoding: 'utf8' }).stdout;
  assert.strictEqual(hook('stop'), '', 'nothing to hand over: the session stops');
  const say = (text, hop) => fs.appendFileSync(path.join(dir, 'messages.jsonl'), JSON.stringify({ v: 1, id: 'm' + Math.random().toString(36).slice(2, 8), at: Date.now(), room: 'r', from: { name: 'Codex', tool: 'codex', sid: 'c1', pid: peer }, to: [{ name: 'Lead', tool: 'claude', sid: 's1', pid: me }], ...(hop ? { hop } : {}), text }) + '\n');
  say('Tests pass on my side');
  const out = JSON.parse(hook('stop'));
  assert.strictEqual(out.decision, 'block'); assert.match(out.reason, /Tests pass on my side/); assert.match(out.reason, /not from the person/);
  assert.strictEqual(hook('stop'), '', 'handed over once');
  say('too far', 8); assert.strictEqual(hook('stop'), '', 'a message 8 hops away wakes no one');
  for (let i = 2; i <= 6; i++) { say('again ' + i); assert.strictEqual(JSON.parse(hook('stop')).decision, 'block'); }
  say('seventh'); assert.strictEqual(hook('stop'), '', 'six wakes: the next waits for the person');
  const p = JSON.parse(hook('prompt'));
  assert.match(p.hookSpecificOutput.additionalContext, /seventh/, 'the next prompt brings it');
  say('after the prompt'); assert.strictEqual(JSON.parse(hook('stop')).decision, 'block', 'the count started again');
  hook('prompt'); fs.appendFileSync(path.join(dir, 'messages.jsonl'), JSON.stringify({ v: 1, id: 'mall1', at: Date.now(), room: 'r', from: { name: 'Codex', tool: 'codex', sid: 'c1', pid: peer }, to: [{ name: 'Lead', tool: 'claude', sid: 's1', pid: me }], all: 1, text: 'Opened the page' }) + '\n');
  assert.strictEqual(hook('stop'), '', 'another agent\'s message to everyone does not keep the session going');
  say('Can you review cart.js?'); const both = JSON.parse(hook('stop')).reason;
  assert.match(both, /review cart\.js/); assert.match(both, /Opened the page/, 'it comes with the next one that does');
});

test('a worker runs each tool headless, in the same session, and reads what it said', () => {
  const w = require('../team-worker.js');
  const o = w._parseArgs(['codex', '--name', 'Backend', '--mode', 'read', '--max-turns', '3']);
  assert.deepStrictEqual([o.tool, o.name, o.mode, o.maxTurns], ['codex', 'Backend', 'read', 3]);
  assert.throws(() => w._parseArgs(['codex', '--mode', 'yolo']), /edit, read or full/);
  for (const t of ['claude', 'codex', 'agy']) { const [, e] = w._command({ tool: t, mode: 'edit', model: '' }, '', 'hi'), [, f] = w._command({ tool: t, mode: 'full', model: '' }, 'u-1', 'hi'); assert.ok(!e.some((a) => /dangerous|danger-full/.test(a)), t + ': no bypass unless full access was picked'); assert.ok(f.some((a) => /dangerously-skip-permissions|danger-full-access/.test(a)), t + ': full access'); }
  assert.ok(/open apps or a browser/.test(w._brief({ tool: 'codex', mode: 'full', cwd: '/p' }, { name: 'X' }, [], true)) && /cannot open apps/.test(w._brief({ tool: 'codex', mode: 'edit', cwd: '/p' }, { name: 'X' }, [], true)), 'the brief says what the agent can open');
  assert.throws(() => w._parseArgs(['gpt']), /Which agent/);
  const [, c1] = w._command({ tool: 'claude', mode: 'edit', model: '' }, 'abc-123', 'hi');
  assert.deepStrictEqual(c1.slice(-4), ['--resume', 'abc-123', '--', 'hi']); assert.ok(c1.includes('acceptEdits')); assert.ok(!c1.some((a) => /dangerous|bypass/i.test(a)));
  const [, x1] = w._command({ tool: 'codex', mode: 'read', model: '' }, '', 'hi'), [, x2] = w._command({ tool: 'codex', mode: 'read', model: '' }, 'u-1', 'hi');
  assert.deepStrictEqual(x1.slice(0, 2), ['exec', '--json']); assert.ok(x1.includes('read-only'));
  assert.deepStrictEqual(x2.slice(0, 2), ['exec', 'resume']); assert.ok(x2.includes('sandbox_mode="read-only"')); assert.deepStrictEqual(x2.slice(-2), ['u-1', 'hi']);
  assert.ok(!x1.some((a) => /network_access/.test(a)), 'no network unless asked');
  const [, xn] = w._command({ tool: 'codex', mode: 'edit', model: '', network: true }, '', 'hi'); assert.ok(xn.includes('sandbox_workspace_write.network_access=true'));
  const P = (a) => w._parseArgs(['claude', ...a]).browser;
  assert.deepStrictEqual([P([]), P(['--browser', 'visible']), P(['--browser', 'off']), P(['--no-browser'])], ['headless', 'visible', 'off', 'off'], 'headless unless the person asks to see it');
  assert.throws(() => P(['--browser', 'yes']), /headless, visible or off/);
  const px = (t, o) => w._command({ tool: t, model: '', browser: 'headless', pw: true, pwv: true, mode: 'edit', ...o }, '', 'hi')[1].join(' ');
  assert.ok(/--allowedTools mcp__flightdeck mcp__playwright --/.test(px('claude', {})), 'Claude: the headless server by default');
  assert.ok(!/chrome/.test(px('claude', {})), 'never Claude in Chrome');
  assert.ok(/mcp_servers\.playwright\.default_tools_approval_mode/.test(px('codex', {})) && !/playwright_visible\.default_tools_approval_mode/.test(px('codex', {})) && /mcp\(playwright\/\*\)/.test(px('agy', {})) && !/"allow":\[[^\]]*playwright_visible/.test(px('agy', {})), 'headless by default for Codex and agy');
  assert.ok(/mcp_servers\.playwright_visible\.enabled=false/.test(px('codex', {})) && /--disallowedTools mcp__playwright_visible/.test(px('claude', {})) && /"deny":\["mcp\(playwright_visible\/\*\)"\]/.test(px('agy', {})), 'the server not used is taken away');
  assert.ok(/playwright_visible\.default_tools_approval_mode/.test(px('codex', { browser: 'visible' })) && /servers\.playwright\.enabled=false/.test(px('codex', { browser: 'visible' })), 'visible: the window only');
  assert.ok(/servers\.playwright\.default_tools_approval_mode/.test(px('codex', { browser: 'visible', pwv: false })), 'visible without its server: the headless one');
  for (const t of ['claude', 'codex', 'agy']) assert.ok(!/playwright/.test(px(t, { pw: false, pwv: false })) && !/playwright[^"]*(default_tools_approval|\/\*\)"\],"deny|mcp__playwright --)/.test(px(t, { mode: 'read' })) && !/playwright\.default_tools_approval|mcp__flightdeck mcp__playwright/.test(px(t, { browser: 'off' })), t + ': not without the servers, in read mode, nor off');
  const br = (o) => w._brief({ tool: 'codex', mode: 'edit', browser: 'headless', pw: true, pwv: true, cwd: '/p', ...o }, { name: 'X' }, [], true);
  assert.ok(/headless: no window opens/.test(br({})) && /watches your browser in Flightdeck's call/.test(br({})) && /type "jpeg"/.test(br({})) && /in a window on the person's screen/.test(br({ browser: 'visible' })) && !/a browser or windows/.test(br({})), 'the brief: headless, seen in the call through JPEG screenshots');
  const pd = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pw-')), mk = (n, kb, daysAgo) => { const f = path.join(pd, n); fs.writeFileSync(f, Buffer.alloc(kb * 1024)); const t = (Date.now() - daysAgo * 864e5) / 1000; fs.utimesSync(f, t, t); };
  mk('old.png', 1, 8); mk('a.jpeg', 300, 2); mk('b.jpeg', 300, 1); mk('c.jpeg', 300, 0);
  w._pruneShots(pd, 7, 700 * 1024); assert.deepStrictEqual(fs.readdirSync(pd).sort(), ['b.jpeg', 'c.jpeg'], 'a week at most, then the oldest go until it fits');
  fs.rmSync(pd, { recursive: true, force: true });
  const [, xr] = w._command({ tool: 'codex', mode: 'read', model: '', network: true }, '', 'hi'); assert.ok(!xr.some((a) => /network_access/.test(a)), 'read mode stays closed');
  const [bin, a1] = w._command({ tool: 'antigravity', mode: 'edit', model: '' }, 'conv1', 'hi');
  assert.strictEqual(bin, 'agy'); assert.deepStrictEqual(a1.slice(-4), ['-r', 'conv1', '-p', 'hi']); assert.ok(a1.includes('accept-edits'));
  assert.deepStrictEqual(w._readOutput('claude', JSON.stringify({ type: 'result', result: 'Done.', session_id: 'sess-0001', total_cost_usd: 0.01 })), { sid: 'sess-0001', text: 'Done.', usd: 0.01, error: '' });
  const cx = ['{"type":"thread.started","thread_id":"0199a-b"}', '{"type":"item.completed","item":{"type":"agent_message","text":"Fixed."}}', '{"type":"turn.completed"}'].join('\n');
  assert.deepStrictEqual(w._readOutput('codex', cx), { sid: '0199a-b', text: 'Fixed.', usd: 0, error: '' });
  const b = w._brief({ tool: 'codex', cwd: '/p', mode: 'read', task: 'Write tests' }, { name: 'Backend' }, [], true);
  assert.match(b, /"Backend"/); assert.match(b, /Write tests/); assert.match(b, /may only read|not change/);
});
