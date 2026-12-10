'use strict';
process.env.FLIGHTDECK_ALL_SESSIONS = '1';   // every session, as before Flightdeck showed only its team rooms' (server.js teamFilter)
// The API of the call's Project page (team-api.js through server.js): off unless FLIGHTDECK_TEAM=on, every write with the page's token; stand-in agents only.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process');

const root = fs.mkdtempSync(path.join(__dirname, '..', 'reports', 'team-api-test-'));
const DIR = path.join(root, 'team'), PROJ = fs.realpathSync(fs.mkdirSync(path.join(root, 'proj'), { recursive: true }) || path.join(root, 'proj')), BIN = path.join(root, 'bin');
fs.mkdirSync(BIN, { recursive: true });
// a stand-in claude: `mcp get` says the room's server is there, `-p` answers at once as claude -p --output-format json would
fs.writeFileSync(path.join(BIN, 'claude'), '#!/bin/sh\nif [ "$1" = "mcp" ]; then exit 0; fi\necho \'{"session_id":"standin-0001","result":"ok","total_cost_usd":0}\'\n', { mode: 0o755 });
Object.assign(process.env, { FLIGHTDECK_TEAM_DIR: DIR, FLIGHTDECK_PREFS: path.join(root, 'prefs.json'), FLIGHTDECK_PROJECTS: path.join(root, 'projects'), FLIGHTDECK_CC_SESSIONS: path.join(root, 'cc-sessions'), FLIGHTDECK_KOKORO_DIR: path.join(root, 'kokoro'), FLIGHTDECK_CHARACTERS: path.join(root, 'characters'), FLIGHTDECK_PACKS: path.join(root, 'packs'), FLIGHTDECK_COWORK: 'off', FLIGHTDECK_CODEX: '0', FLIGHTDECK_VIBE: path.join(root, 'vibe'), FLIGHTDECK_ANTIGRAVITY: 'off', PATH: BIN + path.delimiter + process.env.PATH });
const server = require('../server.js'), team = require('../team.js');

const req = (port, method, p, body) => new Promise((res, rej) => {
  const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const q = http.request({ host: '127.0.0.1', port, method, path: p, headers: data ? { 'content-type': 'application/json', 'content-length': data.length } : {} }, (r) => { let s = ''; r.on('data', (d) => (s += d)); r.on('end', () => { let j = null; try { j = JSON.parse(s); } catch {} res({ status: r.statusCode, body: s, json: j }); }); });
  q.on('error', rej); if (data) q.write(data); q.end();
});
const sleeper = () => { const p = spawn('sleep', ['120'], { stdio: 'ignore' }); test.after(() => { try { p.kill(); } catch {} }); return p; };
const member = (p, name, worker) => team.writeJson(path.join(DIR, 'agents', p.pid + '.json'), { name, tool: 'claude', sid: '', pid: p.pid, room: PROJ, cwd: PROJ, since: Date.now(), at: Date.now(), ...(worker ? { worker: 1 } : {}) });

let srv, port;
test.before(async () => { srv = server.start(0); await new Promise((r) => srv.once('listening', r)); port = srv.address().port; });
test.after(() => { srv.close(); server.shutdown(); fs.rmSync(root, { recursive: true, force: true }); });

test('off with FLIGHTDECK_TEAM=off: /api/team/* is not found and the page gets no token', async () => {
  process.env.FLIGHTDECK_TEAM = 'off';
  assert.equal((await req(port, 'GET', '/api/team/rooms')).status, 404);
  assert.equal((await req(port, 'POST', '/api/team/send', { room: PROJ, to: 'all', text: 'hi' })).status, 404);
  assert.doesNotMatch((await req(port, 'GET', '/api/prefs.js')).body, /TEAM_TOKEN/);
});

test('the old chat page /chat.html sends to the call\'s Project page, with its room and thread in the hash', async () => {
  const head = (p) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: p }, (r) => { r.resume(); res({ status: r.statusCode, location: r.headers.location }); }).on('error', rej));
  const room = '/Users/a b/proj', t = 's:-Users-a-b-proj:abc';
  const r = await head('/chat.html?' + new URLSearchParams({ room, t, other: 'x' }));
  assert.equal(r.status, 302);
  assert.equal(r.location, '/#room=%2FUsers%2Fa+b%2Fproj&t=s%3A-Users-a-b-proj%3Aabc');
  const h = new URLSearchParams(r.location.split('#')[1]); assert.equal(h.get('room'), room); assert.equal(h.get('t'), t);
  assert.deepEqual(await head('/chat.html'), { status: 302, location: '/' });   /* the browser keeps the old link's own #room=…&t=… */
  assert.deepEqual(await head('/chat.html?embed=1'), { status: 302, location: '/' });
});

test('on: rooms, send as the person, start and stop, each write with the token', async () => {
  process.env.FLIGHTDECK_TEAM = 'on';
  try {
    const token = /TEAM_TOKEN = "([0-9a-f]+)"/.exec((await req(port, 'GET', '/api/prefs.js')).body)[1];
    const a = sleeper(), w = sleeper(); member(a, 'Builder', false); member(w, 'Helper', true);
    const rooms = (await req(port, 'GET', '/api/team/rooms')).json, room = rooms.rooms.find((r) => r.room === PROJ);
    assert.deepEqual(room.agents.map((x) => [x.name, x.worker]).sort(), [['Builder', 0], ['Helper', 1]]);
    assert.ok(rooms.folders.includes(PROJ));

    // the token
    assert.equal((await req(port, 'POST', '/api/team/send', { room: PROJ, to: 'Builder', text: 'hi' })).status, 403);
    assert.equal((await req(port, 'POST', '/api/team/send', { room: PROJ, to: 'Builder', text: 'hi', token: 'nope' })).status, 403);
    // send writes the person's message
    const s = await req(port, 'POST', '/api/team/send', { room: PROJ, to: 'builder', text: 'Please run the tests', token });
    assert.equal(s.status, 200); assert.deepEqual(s.json.to, ['Builder']);
    const last = team.readMessages(0).list.pop(); assert.equal(last.from.tool, 'person'); assert.equal(last.text, 'Please run the tests'); assert.equal(last.to[0].pid, a.pid);
    assert.equal((await req(port, 'POST', '/api/team/send', { room: PROJ, to: 'all', text: 'everyone', token })).json.to.length, 2);
    assert.equal((await req(port, 'POST', '/api/team/send', { room: PROJ, to: 'Nobody', text: 'x', token })).status, 409);
    assert.equal((await req(port, 'POST', '/api/team/send', { room: PROJ, to: 'Builder', text: 'x'.repeat(team.MAX_TEXT + 1), token })).json.error, 'text');
    assert.equal((await req(port, 'POST', '/api/team/send', { room: path.join(root, 'elsewhere'), to: 'all', text: 'x', token })).json.error, 'room');
    assert.equal((await req(port, 'GET', '/api/team/rooms')).json.rooms.find((r) => r.room === PROJ).messages.length, 2);

    // start refuses bad input
    const bad = async (b, error) => { const r = await req(port, 'POST', '/api/team/start', { room: PROJ, tool: 'claude', ...b, token }); assert.equal(r.status, 400, JSON.stringify(b)); assert.equal(r.json.error, error); };
    await bad({ tool: 'bash' }, 'tool'); await bad({ mode: 'yolo' }, 'mode'); await bad({ name: 'x'.repeat(41) }, 'name'); await bad({ name: '--task' }, 'name');
    await bad({ task: 'x'.repeat(4001) }, 'task'); await bad({ room: '/' }, 'cwd'); await bad({ room: 'relative/dir' }, 'cwd'); await bad({ room: path.join(root, 'nope') }, 'cwd');
    fs.mkdirSync(path.join(root, 'other'), { recursive: true }); await bad({ room: path.join(root, 'other') }, 'cwd');   // a folder that exists, but no room and no session's
    // ＋ New project (project: true): a folder of the home, made when asked; never outside the home or in a hidden folder
    await bad({ room: undefined, cwd: '/tmp', project: true }, 'cwd'); await bad({ room: undefined, cwd: path.join(require('os').homedir(), '.ssh'), project: true }, 'cwd');
    await bad({ room: undefined, cwd: path.join(root, 'fresh'), project: true }, 'nocwd'); assert.ok(!fs.existsSync(path.join(root, 'fresh')));
    await bad({ room: undefined, cwd: path.join(root, 'no', 'deep'), project: true, create: true }, 'cwd');

    // stop refuses what is not a worker of the roster
    const stop = (pid) => req(port, 'POST', '/api/team/stop', { pid, token });
    assert.equal((await stop(a.pid)).json.error, 'pid'); assert.equal(a.exitCode, null);
    assert.equal((await stop(process.pid)).json.error, 'pid'); assert.equal((await stop('1')).json.error, 'pid');
    assert.equal((await stop(w.pid)).status, 200);
    await new Promise((r) => (w.exitCode !== null || w.signalCode ? r() : w.once('exit', r))); assert.equal(w.signalCode, 'SIGINT');

    // start: a worker of the stand-in claude joins the room, its output in workers/<pid>.log; stop sends it away
    const st = await req(port, 'POST', '/api/team/start', { cwd: path.join(root, 'fresh'), project: true, create: true, tool: 'claude', name: 'Stand-in', task: 'say hi', mode: 'read', token });   /* a new project: its folder made, the worker in it */
    assert.ok(fs.statSync(path.join(root, 'fresh')).isDirectory());
    assert.equal(st.status, 200, st.body); assert.equal(st.json.log, path.join(DIR, 'workers', st.json.pid + '.log'));
    let me; for (let i = 0; i < 50 && !me; i++) { me = team.roster().find((x) => x.pid === st.json.pid); if (!me) await new Promise((r) => setTimeout(r, 100)); }
    assert.ok(me && me.worker && me.name === 'Stand-in');
    assert.equal((await stop(st.json.pid)).status, 200);
    for (let i = 0; i < 50 && team.alive(st.json.pid); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(!team.alive(st.json.pid)); assert.match(fs.readFileSync(st.json.log, 'utf8'), /left the room/);
  } finally { delete process.env.FLIGHTDECK_TEAM; }
});

test('the Chat page: a room in detail, tasks the agent updates, several recipients with a reply, the folder\'s changes', async () => {
  process.env.FLIGHTDECK_TEAM = 'on';
  try {
    const token = /TEAM_TOKEN = "([0-9a-f]+)"/.exec((await req(port, 'GET', '/api/prefs.js')).body)[1];
    const a = sleeper(), b = sleeper(); member(a, 'Planner', false); member(b, 'Coder', true);
    assert.ok((await req(port, 'GET', '/api/team/list')).json.rooms.some((r) => r.room === PROJ));
    assert.equal((await req(port, 'GET', '/api/team/room?room=' + encodeURIComponent(path.join(root, 'nope')))).status, 400);

    // several recipients at once, answering a message
    const first = await req(port, 'POST', '/api/team/send', { room: PROJ, to: ['Planner'], text: 'Plan it', token });
    const both = await req(port, 'POST', '/api/team/send', { room: PROJ, to: ['planner', 'Coder', 'Ghost'], text: 'Both of you', re: first.json.id, token });
    assert.deepEqual(both.json.to.sort(), ['Coder', 'Planner']);
    const m = team.readMessages(0).list.pop(); assert.equal(m.re, first.json.id);

    // a task: a card, and a message to its owner; the owner moves it with team_task, the person too
    assert.equal((await req(port, 'POST', '/api/team/task', { room: PROJ, owner: 'Coder', text: 'Write the parser' })).status, 403);
    const t = await req(port, 'POST', '/api/team/task', { room: PROJ, owner: 'coder', text: 'Write the parser', token });
    assert.equal(t.status, 200); assert.equal(t.json.task.status, 'todo'); assert.equal(t.json.task.owner.name, 'Coder');
    const told = team.readMessages(0).list.pop(); assert.equal(told.id, t.json.task.msg); assert.match(told.text, /Write the parser/); assert.equal(told.to[0].pid, b.pid);
    assert.equal((await req(port, 'POST', '/api/team/task', { room: PROJ, owner: 'Ghost', text: 'x', token })).status, 409);
    team.setTask(t.json.task.id, 'review', 'parser.js written', 'Coder', PROJ);
    let room = (await req(port, 'GET', '/api/team/room?room=' + encodeURIComponent(PROJ))).json;
    assert.deepEqual(room.tasks.map((x) => [x.status, x.note]), [['review', 'parser.js written']]);
    assert.ok(room.agents.some((x) => x.name === 'Coder' && x.worker === 1)); assert.ok(room.messages.some((x) => x.re === first.json.id));
    assert.equal((await req(port, 'POST', '/api/team/task', { room: PROJ, id: t.json.task.id, status: 'nope', token })).json.error, 'status');
    assert.equal((await req(port, 'POST', '/api/team/task', { room: PROJ, id: t.json.task.id, status: 'done', token })).json.task.status, 'done');
    assert.throws(() => team.setTask(t.json.task.id, 'done', '', 'X', path.join(root, 'other-room')), /No task/);

    // the folder's changes (the test folder is made a repository of its own: reports/ is inside this one)
    const git = (...x) => require('child_process').execFileSync('git', ['-C', PROJ, ...x], { stdio: 'ignore' });
    git('init', '-q'); fs.writeFileSync(path.join(PROJ, 'a.txt'), 'one\n'); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');
    fs.writeFileSync(path.join(PROJ, 'a.txt'), 'two\n'); fs.writeFileSync(path.join(PROJ, 'new.txt'), 'x');
    const d = (await req(port, 'GET', '/api/team/diff?room=' + encodeURIComponent(PROJ))).json;
    assert.deepEqual(d.files.map((f) => [f.status, f.path]).sort(), [['??', 'new.txt'], ['M', 'a.txt']]); assert.match(d.patch, /^\+two$/m);

    // a file for the room: written in .flightdeck/uploads, which git ignores, under a plain name; refused without the token, out of a known room, or over 20 MB
    const up = await req(port, 'POST', '/api/team/upload', { room: PROJ, name: '../../evil sh?.txt', data: Buffer.from('hi').toString('base64'), token });
    assert.equal(up.status, 200, JSON.stringify(up.json)); assert.equal(path.dirname(up.json.path), path.join(PROJ, '.flightdeck', 'uploads')); assert.match(path.basename(up.json.path), /^\d{8}-\d{6}-evil sh_\.txt$/); assert.equal(fs.readFileSync(up.json.path, 'utf8'), 'hi');
    assert.equal(fs.readFileSync(path.join(PROJ, '.flightdeck', '.gitignore'), 'utf8'), '*\n');
    const st = (await req(port, 'GET', '/api/team/diff?room=' + encodeURIComponent(PROJ))).json; assert.ok(!st.files.some((f) => f.path.startsWith('.flightdeck')), 'git does not see the uploads');
    assert.equal((await req(port, 'POST', '/api/team/upload', { room: PROJ, name: 'x', data: 'eA==' })).status, 403);
    assert.equal((await req(port, 'POST', '/api/team/upload', { room: path.join(root, 'nope'), name: 'x', data: 'eA==', token })).json.error, 'room');
    assert.equal((await req(port, 'POST', '/api/team/upload', { room: PROJ, name: 'x', data: Buffer.alloc(20 * 1024 * 1024 + 1).toString('base64'), token })).status, 413);

    // hand off: refused without a session, or for a room that is not known
    assert.equal((await req(port, 'POST', '/api/team/handoff', { room: PROJ, proj: '../x', id: 'y', tool: 'codex', token })).json.error, 'session');
    assert.equal((await req(port, 'POST', '/api/team/handoff', { room: path.join(root, 'nope'), proj: 'p', id: 'y', tool: 'codex', token })).json.error, 'room');
    a.kill(); b.kill();
  } finally { delete process.env.FLIGHTDECK_TEAM; }
});

test('the call\'s session tabs: the room of a session it lists, and each agent with the session it is listed under', async () => {
  process.env.FLIGHTDECK_TEAM = 'on';
  try {
    const id = '7d3c2b1a-0000-4000-8000-00000000abcd', key = PROJ.replace(/[^a-zA-Z0-9]/g, '-'), dir = path.join(root, 'projects', key);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id + '.jsonl'), JSON.stringify({ type: 'user', cwd: PROJ, sessionId: id, uuid: 'u1', timestamp: new Date().toISOString(), message: { role: 'user', content: 'Hello' } }) + '\n');
    const p = sleeper(); team.writeJson(path.join(DIR, 'agents', p.pid + '.json'), { name: 'Reviewer', tool: 'claude', sid: id, pid: p.pid, room: PROJ, cwd: PROJ, since: Date.now(), at: Date.now(), worker: 1 });
    await new Promise((r) => setTimeout(r, 2100));   // the sessions list is kept 2 s
    const w = await req(port, 'GET', `/api/team/where?proj=${key}&id=${id}`);
    assert.equal(w.status, 200, JSON.stringify(w.json)); assert.equal(w.json.room, PROJ);
    assert.equal((await req(port, 'GET', `/api/team/where?proj=${key}&id=nope`)).status, 400);
    assert.equal((await req(port, 'GET', '/api/team/where?proj=..%2Fx&id=y')).json.error, 'session');
    const ag = (await req(port, 'GET', '/api/team/agents')).json.agents.find((a) => a.pid === p.pid);
    assert.deepEqual([ag.name, ag.worker, ag.room, ag.proj, ag.id], ['Reviewer', 1, PROJ, key, id]);
    // a Mistral Vibe session has its room too (its folder), so that its Project page and Changes tab can be read
    const vs = 'session_20261209_100000_dddd4444', vd = path.join(root, 'vibe', 'logs', 'session', vs); fs.mkdirSync(vd, { recursive: true });
    fs.writeFileSync(path.join(vd, 'messages.jsonl'), JSON.stringify({ role: 'user', content: 'Hi', message_id: 'u1' }) + '\n');
    fs.writeFileSync(path.join(vd, 'meta.json'), JSON.stringify({ session_id: 'v1', start_time: new Date().toISOString(), environment: { working_directory: PROJ }, origin_directory: PROJ, title: 'Vibe here' }));
    await new Promise((r) => setTimeout(r, 4200));   // Vibe's scan and the sessions list are each kept 2 s
    const vw = await req(port, 'GET', `/api/team/where?proj=_vibe&id=${vs}`); assert.equal(vw.status, 200, JSON.stringify(vw.json)); assert.equal(vw.json.room, PROJ);
    p.kill();
  } finally { process.env.FLIGHTDECK_TEAM = 'off'; }
  assert.equal((await req(port, 'GET', '/api/team/agents')).status, 404);
  delete process.env.FLIGHTDECK_TEAM;
});
