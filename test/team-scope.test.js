// test/team-scope.test.js: Flightdeck shows only the sessions of its team rooms (server.js teamFilter, team.js members()); FLIGHTDECK_ALL_SESSIONS=1 shows every session
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'as-scope-'));
delete process.env.FLIGHTDECK_ALL_SESSIONS;
Object.assign(process.env, { FLIGHTDECK_PREFS: path.join(tmp, 'prefs.json'), FLIGHTDECK_KOKORO_DIR: path.join(tmp, 'kokoro'), FLIGHTDECK_PROJECTS: path.join(tmp, 'projects'), FLIGHTDECK_TEAM_DIR: path.join(tmp, 'team'), FLIGHTDECK_CC_SESSIONS: path.join(tmp, 'sessions'), FLIGHTDECK_COWORK: 'off', FLIGHTDECK_CODEX: '0', FLIGHTDECK_VIBE: '0', FLIGHTDECK_ANTIGRAVITY: '0', FLIGHTDECK_CHARACTERS: path.join(tmp, 'chars'), FLIGHTDECK_PACKS: path.join(tmp, 'packs') });
const PROJ = '-Users-me-work-app', dir = path.join(tmp, 'projects', PROJ); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(tmp, 'team'), { recursive: true });
const ids = { team: '11111111-1111-4111-8111-111111111111', other: '22222222-2222-4222-8222-222222222222', worker: '33333333-3333-4333-8333-333333333333', task: '44444444-4444-4444-8444-444444444444' };
const write = (id, text) => { const ts = new Date().toISOString(); fs.writeFileSync(path.join(dir, id + '.jsonl'), JSON.stringify({ type: 'user', sessionId: id, cwd: '/Users/me/work/app', timestamp: ts, uuid: id + 'u', message: { role: 'user', content: text } }) + '\n' + JSON.stringify({ type: 'assistant', sessionId: id, timestamp: ts, uuid: id + 'a', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } }) + '\n'); };
write(ids.team, 'fix the login page'); write(ids.other, 'something unrelated'); write(ids.task, 'a task owner');
write(ids.worker, 'You are "Ada", a Claude agent working in /Users/me/work/app, a member of the Flightdeck room where the coding agents of this project talk (the flightdeck tools: team_list, team_send, team_read, team_ask).');
fs.writeFileSync(path.join(tmp, 'team', 'messages.jsonl'), JSON.stringify({ v: 1, id: 'm1', at: Date.now(), room: '/Users/me/work/app', from: { name: 'You', tool: 'person', sid: '', pid: 1 }, to: [{ name: 'Claude', tool: 'claude', sid: ids.team, pid: 2 }], text: 'hi' }) + '\n');
fs.writeFileSync(path.join(tmp, 'team', 'tasks.jsonl'), JSON.stringify({ v: 1, op: 'new', id: 't1', at: Date.now(), room: '/Users/me/work/app', owner: { name: 'Bo', tool: 'claude', pid: 3, sid: ids.task }, text: 'do it', by: 'You' }) + '\n');
const server = require('../server.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const listed = () => server.sessionRows().map((r) => r.id).sort(), board = () => server.boardRows().map((r) => r.id).sort();

test('only the sessions of the team rooms are listed, every session with FLIGHTDECK_ALL_SESSIONS=1', async () => {
  const mine = [ids.team, ids.worker, ids.task].sort();
  assert.deepStrictEqual(listed(), mine, 'a session messaged in a room, one a worker started, a task owner; not the unrelated one');
  assert.deepStrictEqual(board(), mine);
  const cur = server.currentSession('', null, null); assert.ok(mine.includes(cur.id), 'the call follows a team session');
  process.env.FLIGHTDECK_ALL_SESSIONS = '1'; await wait(2100);
  assert.deepStrictEqual(listed(), [...mine, ids.other].sort());
  assert.deepStrictEqual(board(), [...mine, ids.other].sort());
  process.env.FLIGHTDECK_ALL_SESSIONS = '0'; fs.writeFileSync(process.env.FLIGHTDECK_PREFS, JSON.stringify({ allSessions: true })); await wait(2100);
  assert.deepStrictEqual(listed(), mine, 'FLIGHTDECK_ALL_SESSIONS=0 wins over the setting');
  delete process.env.FLIGHTDECK_ALL_SESSIONS; await wait(2100);
  assert.ok(listed().includes(ids.other), 'the setting "Show every session on this computer" lists every session');
});

test('an empty team folder lists nothing, and the call has no session to follow', async () => {
  fs.writeFileSync(process.env.FLIGHTDECK_PREFS, '{}'); for (const f of ['messages.jsonl', 'tasks.jsonl']) fs.writeFileSync(path.join(tmp, 'team', f), '');
  for (const id of [ids.team, ids.task]) fs.unlinkSync(path.join(dir, id + '.jsonl'));
  await wait(2100);
  assert.deepStrictEqual(listed(), [ids.worker]);
  fs.unlinkSync(path.join(dir, ids.worker + '.jsonl')); await wait(2100);
  assert.deepStrictEqual(listed(), []); assert.deepStrictEqual(board(), []);
  assert.strictEqual(server.currentSession('', null, null).id, undefined);
});
