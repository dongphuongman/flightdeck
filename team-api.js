// team-api.js: the agents' room (team.js) driven from the call's Team panel. On unless FLIGHTDECK_TEAM=off (--team=off, flightdeck.team false):
// server.js then answers /api/team/* (rooms, send, start, stop), each write with the token it gave the page in /api/prefs.js.
// The person writes as in `flightdeck team send`; a worker is `flightdeck team start`, run detached, its output in <team dir>/workers/<pid>.log.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process'), team = require('./team.js');

const on = () => !/^(0|off|no|false)$/i.test(process.env.FLIGHTDECK_TEAM || '');   // on by default
let folders = () => [];   // the folders of the sessions server.js knows (set with use()): a worker starts only in one of them, or in a room
const use = (fn) => { folders = fn; };
const MAX_NAME = 40, MAX_TASK = 4000, TOOL = { claude: 'claude', codex: 'codex', agy: 'antigravity', antigravity: 'antigravity' };
const real = (f) => { try { return fs.realpathSync(f); } catch { return ''; } };
let roomMemo = new Map();
const roomFor = (f) => { if (!roomMemo.has(f)) { if (roomMemo.size > 500) roomMemo = new Map(); roomMemo.set(f, team.roomOf(f)); } return roomMemo.get(f); };

const inHome = (f) => {   // a folder inside the person's home, no part of it hidden (~/.ssh, ~/.claude…), not the home itself
  const home = real(os.homedir()), rel = home && path.isAbsolute(f) ? path.relative(home, path.resolve(f)) : '';
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.split(path.sep).some((x) => !x || x.startsWith('.'));
};
function newProject(f, create) {   // { ok } or { error: 'cwd' | 'nocwd' }: the folder a new project starts in, made when asked and its parent exists
  if (typeof f !== 'string' || !path.isAbsolute(f) || f.length > 1000) return { error: 'cwd' };
  const p = path.resolve(f); let st = null; try { st = fs.statSync(p); } catch {}
  if (st) return st.isDirectory() && inHome(real(p)) ? { ok: 1 } : { error: 'cwd' };
  const parent = real(path.dirname(p)); if (!parent || !inHome(path.join(parent, path.basename(p)))) return { error: 'cwd' };
  if (!create) return { error: 'nocwd' };
  try { fs.mkdirSync(p); return { ok: 1 }; } catch { return { error: 'cwd' }; }
}
function known() {   // every folder a worker may start in: the rooms with an agent now, the sessions' folders and their rooms
  const out = new Set(team.roster().map((a) => a.room).filter(Boolean));
  let list = []; try { list = folders() || []; } catch {}
  for (const f of list.slice(0, 300)) { const r = typeof f === 'string' && path.isAbsolute(f) ? real(f) : ''; if (!r) continue; out.add(r); out.add(roomFor(r)); }
  return out;
}

function rooms() {   // [{ room, agents: [...], messages: [last 30] }]: the rooms with an agent now, then those with messages, newest first
  const by = new Map(), get = (r) => { if (!by.has(r)) by.set(r, { room: r, agents: [], messages: [], at: 0 }); return by.get(r); };
  for (const a of team.roster()) { if (!a.room) continue; const r = get(a.room); r.agents.push({ name: String(a.name || ''), tool: a.tool, worker: a.worker ? 1 : 0, pid: a.pid, sid: a.sid || '', since: a.since, at: a.at }); r.at = Math.max(r.at, a.at || 0); }
  const msgs = team.messages();
  for (const m of msgs.slice(-2000)) { if (!m.room) continue; if (!by.has(m.room) && by.size >= 40) continue; const r = get(m.room); r.messages.push({ id: m.id, at: m.at, from: { name: m.from.name, tool: m.from.tool }, to: (m.to || []).map((t) => t.name), all: m.all ? 1 : 0, re: m.re || '', text: String(m.text).slice(0, 4000) }); r.at = Math.max(r.at, m.at || 0); }
  for (const r of by.values()) r.messages = r.messages.slice(-30);
  return [...by.values()].sort((a, b) => (b.agents.length > 0) - (a.agents.length > 0) || b.at - a.at).slice(0, 40).map(({ at, ...r }) => r);
}

function send(b) {   // { ok, id, to } or { error }
  const room = typeof b.room === 'string' ? b.room : '';
  if (!room || !team.roster().some((a) => a.room === room)) return { error: 'room' };
  const to = Array.isArray(b.to) ? b.to.filter((x) => typeof x === 'string') : String(b.to || '');
  try { const m = team.sendAsPerson(room, to, typeof b.text === 'string' ? b.text : '', process.pid, typeof b.re === 'string' ? b.re : ''); return { ok: true, id: m.id, to: m.to.map((t) => t.name) }; }
  catch (e) { return { error: e.code === 'text' ? 'text' : 'none', message: e.message }; }
}

function start(b) {   // { ok, pid, log } or { error }; resolves after a second, to tell a worker that stopped at once (tool not installed, no room yet) with its words
  const tool = TOOL[String(b.tool || '')]; if (!tool) return Promise.resolve({ error: 'tool' });
  const mode = b.mode === undefined || b.mode === '' ? 'edit' : b.mode; if (mode !== 'edit' && mode !== 'read' && mode !== 'full') return Promise.resolve({ error: 'mode' });   /* full: no sandbox and no permission asked, picked by the person in the page (token) */
  const name = typeof b.name === 'string' ? team.clean(b.name, MAX_NAME + 1) : '', task = typeof b.task === 'string' ? team.clean(b.task, MAX_TASK + 1) : '';
  if (name.length > MAX_NAME || /^-/.test(name)) return Promise.resolve({ error: 'name' });
  if (task.length > MAX_TASK) return Promise.resolve({ error: 'task' });
  const want = typeof b.cwd === 'string' && b.cwd ? b.cwd : typeof b.room === 'string' ? b.room : '';
  if (b.project && want) { const p = newProject(want, !!b.create); if (p.error) return Promise.resolve(p); }   /* ＋ New project: a folder of the person's own, never one the server would not have offered otherwise */
  const cwd = want && path.isAbsolute(want) ? real(want) : ''; let dir = false; try { dir = !!cwd && fs.statSync(cwd).isDirectory(); } catch {}
  if (!dir || !(known().has(cwd) || (b.project && inHome(cwd)))) return Promise.resolve({ error: 'cwd' });
  const args = [path.join(__dirname, 'bin', 'flightdeck.js'), 'team', 'start', tool === 'antigravity' ? 'agy' : tool, '--cwd', cwd, '--mode', mode, ...(name ? ['--name', name] : []), ...(task ? ['--task', task] : []), ...(b.network && tool === 'codex' ? ['--network'] : []), ...(b.browser === false || b.browser === 'off' ? ['--browser', 'off'] : b.browser === 'visible' ? ['--browser', 'visible'] : [])];   /* the browser: headless unless the person asked to see it */
  if (!fs.existsSync(args[0])) return Promise.resolve({ error: 'spawn', message: 'no command line in this build' });   // the macOS app ships no bin/
  const wdir = team.file('workers'); fs.mkdirSync(wdir, { recursive: true });
  const tmp = path.join(wdir, 'start-' + Date.now() + '-' + process.pid + '.log'), fd = fs.openSync(tmp, 'a');
  const env = { ...process.env, ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) }; delete env.CLAUDECODE; delete env.CLAUDE_CODE_ENTRYPOINT; delete env.FLIGHTDECK_CHILD;   // the editor's or the app's runtime runs it as node
  let child; try { child = spawn(process.execPath, args, { cwd, env, detached: true, stdio: ['ignore', fd, fd], windowsHide: true }); } catch (e) { fs.closeSync(fd); return Promise.resolve({ error: 'spawn', message: String(e.message || e) }); }
  fs.closeSync(fd);
  let log = tmp; if (child.pid) { const f = path.join(wdir, child.pid + '.log'); try { fs.renameSync(tmp, f); log = f; } catch {} }
  return new Promise((res) => {
    let ended = null; child.on('exit', (code) => { ended = code == null ? 1 : code; }); child.on('error', () => { ended = 1; });
    setTimeout(() => {
      if (ended !== null) { let words = ''; try { words = fs.readFileSync(log, 'utf8').trim().split('\n').slice(-3).join('\n'); } catch {} return res({ error: 'exited', message: words.slice(-600) }); }
      child.unref(); res({ ok: true, pid: child.pid, log });
    }, 1200);
  });
}

function stop(b) {   // SIGINT to a worker of the roster, never to any other process
  const pid = Number(b.pid); if (!Number.isInteger(pid) || pid <= 1) return { error: 'pid' };
  const a = team.roster().find((x) => x.pid === pid); if (!a || !a.worker) return { error: 'pid' };
  try { process.kill(pid, 'SIGINT'); return { ok: true }; } catch { return { error: 'gone' }; }
}

const startFolders = () => [...known()].sort().slice(0, 100);   // where the panel offers to start a worker

// ---- the call's Project page (public/index.html; /chat.html redirects there): one room at a time, its threads (the agents in it, and the recent sessions of its folder), messages, tasks, changes; and the handover of a thread to another tool.
// server.js gives the lookups that need its readers (useSessions): where a tool's session is listed (proj, id) and how it stands, the sessions of a room, and a session's events.
let S = { sessionOf: () => null, inRoom: () => [], events: () => [] };
const useSessions = (o) => { S = { ...S, ...o }; };
const PROJ_TOOL = { _codex: 'codex', _antigravity: 'antigravity' };
function room(r) {   // { room, agents, sessions, messages, tasks } or { error }
  const R = typeof r === 'string' && path.isAbsolute(r) ? r : ''; if (!R || !known().has(R)) return { error: 'room' };
  const agents = team.roster().filter((a) => a.room === R).map((a) => { const s = a.sid ? S.sessionOf(a.tool, a.sid) || {} : {}; return { name: String(a.name || ''), tool: a.tool, worker: a.worker ? 1 : 0, pid: a.pid, sid: a.sid || '', since: a.since, proj: s.proj || '', id: s.id || '', state: s.state || '', title: s.title || '' }; });
  const mine = new Set(agents.map((a) => a.id).filter(Boolean));
  const sessions = (S.inRoom() || []).filter((x) => x.cwd && path.isAbsolute(x.cwd) && roomFor(real(x.cwd) || x.cwd) === R).filter((x) => !mine.has(x.id)).slice(0, 30).map((x) => ({ proj: x.proj, id: x.id, title: String(x.title || '').slice(0, 120), tool: PROJ_TOOL[x.proj] || 'claude', state: x.state || '', mtime: x.mtime }));
  const messages = team.messages().filter((m) => m.room === R).slice(-300).map((m) => ({ id: m.id, at: m.at, from: { name: m.from.name, tool: m.from.tool, sid: m.from.sid || '' }, to: (m.to || []).map((t) => ({ name: t.name, tool: t.tool, sid: t.sid || '' })), all: m.all ? 1 : 0, re: m.re || '', text: String(m.text).slice(0, 8000) }));
  return { room: R, agents, sessions, messages, tasks: team.tasks(R).slice(-100) };
}
function roomList() {   // the rooms of the sidebar: those with an agent or a message, then the folders of known sessions
  const seen = new Set(), out = [];
  for (const r of rooms()) { seen.add(r.room); out.push({ room: r.room, agents: r.agents.length, live: r.agents.filter((a) => a.worker).length, last: r.messages.length ? r.messages[r.messages.length - 1].at : 0 }); }
  for (const f of startFolders()) if (!seen.has(f) && roomFor(f) === f) { seen.add(f); out.push({ room: f, agents: 0, live: 0, last: 0 }); }
  return out.slice(0, 60);
}

function task(b) {   // new: { room, owner, text }; change: { room, id, status, note }
  const R = typeof b.room === 'string' ? b.room : ''; if (!R || !known().has(R)) return { error: 'room' };
  try {
    if (b.id) return { ok: true, task: team.setTask(String(b.id), String(b.status || ''), typeof b.note === 'string' ? b.note : '', 'You', R) };
    return { ok: true, task: team.addTask(R, String(b.owner || ''), typeof b.text === 'string' ? b.text : '', process.pid) };
  } catch (e) { return { error: e.code === 'text' || e.code === 'status' ? e.code : 'none', message: e.message }; }
}

// What a thread came to, for the agent it is handed to: the person's asks and the agent's last words, newest last, within the size of a task.
function brief(proj, id) {
  let ev = []; try { ev = S.events(proj, id) || []; } catch {}
  const asks = ev.filter((e) => e.kind === 'user' && e.text).slice(-4).map((e) => '- ' + String(e.text).replace(/\s+/g, ' ').slice(0, 400));
  const says = ev.filter((e) => e.agent === 'main' && e.kind === 'say' && e.text).slice(-3).map((e) => String(e.text).slice(0, 900));
  const files = [...new Set(ev.filter((e) => e.agent === 'main' && e.kind === 'tools').flatMap((e) => e.tools || []).filter((t) => t.step === 'edit' || t.step === 'write').map((t) => String(t.arg || '')).filter(Boolean))].slice(-15);
  return [asks.length ? 'What the person asked:\n' + asks.join('\n') : '', says.length ? 'What the previous agent last said:\n' + says.join('\n---\n') : '', files.length ? 'Files it changed: ' + files.join(', ') : ''].filter(Boolean).join('\n\n');
}
function handoff(b) {   // { room, proj, id, tool, mode, name, note }: a worker of another tool, started in the room with what the thread came to
  const R = typeof b.room === 'string' ? b.room : ''; if (!R || !known().has(R)) return Promise.resolve({ error: 'room' });
  const SAFE = /^[\w.\-]{1,200}$/; if (!SAFE.test(String(b.proj || '')) || !SAFE.test(String(b.id || ''))) return Promise.resolve({ error: 'session' });
  const note = typeof b.note === 'string' ? team.clean(b.note, 1000) : '', ctx = brief(String(b.proj), String(b.id));
  const text = ('You take over a task another coding agent worked on in this folder.' + (note ? '\n\nThe person asks you: ' + note : '\n\nGo on where it stopped: check its work, finish what is left, and report.') + (ctx ? '\n\n' + ctx : '')).slice(0, MAX_TASK);
  return start({ tool: b.tool, mode: b.mode, name: b.name, room: R, task: text, browser: b.browser });
}

function diff(r) {   // the room's uncommitted changes, read only: { files: [{ path, status }], patch, cut } or { error }
  const R = typeof r === 'string' && path.isAbsolute(r) ? r : ''; if (!R || !known().has(R)) return Promise.resolve({ error: 'room' });
  const { execFile } = require('child_process'), MAX = 400 * 1024;
  const git = (args) => new Promise((res) => execFile('git', ['-C', R, '-c', 'core.quotepath=off', ...args], { timeout: 8000, maxBuffer: MAX * 2, windowsHide: true }, (e, out) => res(e && !out ? null : String(out || ''))));
  return git(['status', '--porcelain=v1', '-uall']).then((st) => {
    if (st == null) return { error: 'git' };
    const files = st.split('\n').filter(Boolean).slice(0, 500).map((l) => ({ status: l.slice(0, 2).trim() || '?', path: l.slice(3) }));
    return git(['diff', 'HEAD', '--no-color', '--no-ext-diff']).then((p) => { p = p || ''; return { ok: true, files, patch: p.slice(0, MAX), cut: p.length > MAX ? 1 : 0 }; });
  });
}

// ---- the call's sidebar and session tabs (public/index.html): every agent of the rooms with the session the call lists it under, and the room of a session
const TMPS = (() => { const os = require('os'), out = new Set(['/tmp', '/private/tmp']); for (const d of [os.tmpdir(), process.env.CLAUDE_CODE_TMPDIR]) { if (!d) continue; out.add(d.replace(/\/+$/, '')); try { out.add(fs.realpathSync(d)); } catch {} } return [...out]; })();
const inTmp = (r) => TMPS.some((d) => r === d || String(r).startsWith(d + '/'));   // a room in a temporary folder: left out of the list, as its sessions are (the page's pending agents)
function agents() {   // [{ name, tool, worker, pid, room, proj, id }]
  return team.roster().filter((a) => a.room).slice(0, 200).map((a) => { const s = a.sid ? S.sessionOf(a.tool, a.sid) || {} : {}; return { name: String(a.name || ''), tool: a.tool, worker: a.worker ? 1 : 0, pid: a.pid, room: a.room, proj: s.proj || '', id: s.id || '', ...(inTmp(a.room) ? { tmp: 1 } : {}) }; });
}
function where(proj, id) {   // { room } for a session the call lists, or { error }
  const SAFE = /^[\w.\-]{1,200}$/; if (!SAFE.test(String(proj || '')) || !SAFE.test(String(id || ''))) return { error: 'session' };
  const a = agents().find((x) => x.proj === proj && x.id === id); if (a) return { room: a.room };
  const s = (S.inRoom() || []).find((x) => x.proj === proj && x.id === id && x.cwd && path.isAbsolute(x.cwd)); if (!s) return { error: 'room' };
  const r = roomFor(real(s.cwd) || s.cwd); return r ? { room: r } : { error: 'room' };
}

function upload(b) {   // a file the person gives the room (📎, a drop, a pasted picture): written in the room's .flightdeck/uploads (ignored by git), its path put in the message so that an agent reads it
  const R = typeof b.room === 'string' ? b.room : ''; if (!R || !path.isAbsolute(R) || !known().has(R)) return { error: 'room' };
  const data = typeof b.data === 'string' ? Buffer.from(b.data, 'base64') : null; if (!data || !data.length) return { error: 'empty' }; if (data.length > MAX_UPLOAD) return { error: 'big' };
  const base = path.basename(String(b.name || '')).normalize('NFC').replace(/[^\p{L}\p{N}._\- ]+/gu, '_').replace(/^[.\s]+/, '').slice(-80) || 'file';
  const top = path.join(R, '.flightdeck'), dir = path.join(top, 'uploads');
  for (const d of [top, dir]) { let st = null; try { st = fs.lstatSync(d); } catch {} if (st && !st.isDirectory()) return { error: 'cwd' }; if (!st) fs.mkdirSync(d); }   /* a link there is refused: the file goes in the room's own folder */
  const gi = path.join(top, '.gitignore'); if (!fs.existsSync(gi)) fs.writeFileSync(gi, '*\n');
  const t = new Date(), p2 = (n) => String(n).padStart(2, '0'), stamp = t.getFullYear() + p2(t.getMonth() + 1) + p2(t.getDate()) + '-' + p2(t.getHours()) + p2(t.getMinutes()) + p2(t.getSeconds());
  let file = path.join(dir, stamp + '-' + base); for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, stamp + '-' + i + '-' + base);
  fs.writeFileSync(file, data, { flag: 'wx' }); return { ok: true, path: file, size: data.length };
}
const MAX_UPLOAD = 20 * 1024 * 1024;

module.exports = { upload, on, agents, where, use, useSessions, rooms, roomList, room, send, start, stop, task, handoff, diff, brief, known, startFolders };
