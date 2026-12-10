// Flightdeck — VS Code extension host. Runs the local server in a process of its own and shows it in a webview.
const vscode = require('vscode');
require('./legacy.js').env();   // TOLAI_* still counts (Flightdeck was called Tolai)
const http = require('http'), fs = require('fs'), path = require('path');

let panel = null, side = null, status = null, started = null;
const logErr = (where, e) => { try { require('./server.js').logError(where, e); } catch {} };   // the local error log (see logError in server.js): nothing is sent

const cfg = () => { const c = vscode.workspace.getConfiguration('flightdeck'), old = vscode.workspace.getConfiguration('tolai'); return { get: (k, d) => { const i = typeof c.inspect === 'function' ? c.inspect(k) : null, set = !i || [i.globalValue, i.workspaceValue, i.workspaceFolderValue].some((v) => v !== undefined); return set ? c.get(k, d) : old.get(k, c.get(k, d)); } }; };   // a setting still under its Tolai name counts until set under Flightdeck's
const tt = (s, ...a) => (vscode.l10n && vscode.l10n.t ? vscode.l10n.t(s, ...a) : s.replace(/\{(\d+)\}/g, (_, i) => a[i]));   // runtime strings: bundles in ./l10n, the English text is the key
// Claude Code's project-dir naming. On Windows VS Code writes the drive letter small (c:\work\app), and the folder Claude Code is started in has it capital, as the system gives it: its project is C--work-app
const keyOf = (p) => { const k = String(p || '').replace(/[^a-zA-Z0-9]/g, '-'); return process.platform === 'win32' ? k.replace(/^[a-z](?=--)/, (c) => c.toUpperCase()) : k; };
const fold = (k) => (process.platform === 'win32' ? String(k || '').toLowerCase() : String(k || ''));   // names compared as the system does: on Windows, whatever their case
const wsKey = () => { const f = vscode.workspace.workspaceFolders; return f && f.length ? keyOf(f[0].uri.fsPath) : ''; };
const projKey = () => (cfg().get('onlyThisWorkspace') ? wsKey() : '');
// The sessions of this workspace: its folder, or a folder inside it (a worktree under .claude/worktrees, a package of a monorepo), as inFolder in server.js does for the call.
// A project's name alone cannot tell app/old (inside app) from app-old (beside it): the folder the session was started in says. Not found: counted by its name, as the call does.
const cwds = new Map();   // session → the folder it was started in, kept once it is sure (a folder whose name is the project's): per session, since app/old and app-old share one project name
function cwdOf(r) {
  try {
    if (r.source === 'codex' || r.source === 'vibe' || r.source === 'antigravity') return String(require(r.source === 'codex' ? './codex.js' : r.source === 'vibe' ? './vibe.js' : './antigravity.js').cwd(r.id) || '');   // a Codex, Vibe or Antigravity session says which folder it was started in
    const ck = r.proj + '/' + r.id; if (cwds.has(ck) || !/^[\w.\-]+$/.test(String(r.proj)) || !/^[\w.\-]+$/.test(String(r.id))) return cwds.get(ck) || '';
    const fd = fs.openSync(require('./server.js').transcriptFile(r.proj, r.id), 'r'); let head = ''; try { const buf = Buffer.alloc(64 * 1024), n = fs.readSync(fd, buf, 0, buf.length, 0); head = buf.subarray(0, n).toString('utf8'); } finally { fs.closeSync(fd); }   // where server.js reads it: one of the Claude Code folders it reads
    const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(head), cwd = m ? JSON.parse('"' + m[1] + '"') : '';
    if (cwd && fold(keyOf(cwd)) === fold(r.proj)) { if (cwds.size > 500) cwds.clear(); cwds.set(ck, cwd); return cwd; } return '';
  } catch { return ''; }
}
function inWorkspace(r, key) {
  const k = fold(key), names = [fold(r.proj), fold(r.dir)]; if (!k) return false;
  if (names.includes(k)) return true; if (!names.some((d) => d.startsWith(k + '-'))) return false;
  const cwd = cwdOf(r), P = process.platform === 'win32' ? path.win32 : path; if (!cwd) return true;
  for (let d = cwd; d;) { if (fold(keyOf(d)) === k) return true; const up = P.dirname(d); if (up === d) return false; d = up; } return false;   // the workspace folder is the session's folder or one above it
}
const ping = (port) => new Promise((res) => {
  const r = http.get({ host: '127.0.0.1', port, path: '/api/current', timeout: 1500 }, (m) => { m.resume(); res(m.statusCode === 200); });
  r.on('error', () => res(false)); r.on('timeout', () => { r.destroy(); res(false); });
});
const getJson = (port, p) => new Promise((res, rej) => {   // what the server knows (the board, the sessions), asked over HTTP: it runs in another process
  const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 10000 }, (m) => { let b = ''; m.setEncoding('utf8'); m.on('data', (d) => (b += d)); m.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); });
  r.on('error', rej); r.on('timeout', () => { r.destroy(); rej(new Error('timeout')); });
});

// Each window runs its own server on a free port (a fixed port can be set; if that port already serves Flightdeck it is reused).
// Reusing someone else's server by default caused trouble: it may run without the right environment (e.g. no way to call `claude`).
// The server runs in a process of its own (the editor's own runtime, as a plain Node): in the extension host, which every extension shares, reading a large session held them all,
// Claude Code's included, for a second or more. If that process cannot be started, or ends three times in a minute, the server runs in the extension host as it used to.
let lastPort = 0, crashes = [], inHost = false;
function hostServer(wanted, resolve) {
  const srv = require('./server.js').start(wanted);
  srv.once('listening', () => resolve({ port: (lastPort = srv.address().port), server: srv }));
  srv.once('error', async () => resolve((await ping(wanted)) ? { port: wanted } : { port: wanted, error: true }));
}
function ensureServer() {
  if (started) return started;
  const wanted = cfg().get('port') || lastPort || 0;   // lastPort: a server that ended comes back on the same port, so the open panels find it again
  const mine = (started = new Promise((resolve) => {
    if (inHost) return hostServer(wanted, resolve);
    let kid, done = false, ours = false;
    try { kid = require('child_process').fork(path.join(__dirname, 'server.js'), [], { env: { ...process.env, ...serverEnv(), PORT: String(wanted), ELECTRON_RUN_AS_NODE: '1', FLIGHTDECK_CHILD: '1' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }); }
    catch (e) { logErr('server process', e); inHost = true; return hostServer(wanted, resolve); }
    const late = setTimeout(() => { if (!done) { logErr('server process', new Error('no answer in 8 s')); done = true; inHost = true; try { kid.kill(); } catch {} hostServer(wanted, resolve); } }, 8000);   // an editor whose runtime cannot run as Node: the extension host it is
    kid.on('message', async (m) => {
      clearTimeout(late);
      if (done) return;
      if (m && m.port) { done = ours = true; resolve({ port: (lastPort = m.port), kid }); }
      else if (m && m.error) { done = true; if (!cfg().get('port') && wanted === lastPort && wanted) { lastPort = 0; if (started === mine) started = null; return resolve(ensureServer()); } resolve(m.error === 'EADDRINUSE' && (await ping(wanted)) ? { port: wanted } : { port: wanted, error: true }); }   // the port set in the settings is taken: by another window's server (used) or by something else (said). The port of a server that ended, taken meanwhile: any free one
    });
    kid.on('error', (e) => { logErr('server process', e); if (!done) { inHost = true; done = true; hostServer(wanted, resolve); } });
    kid.on('exit', () => {
      clearTimeout(late);
      if (!done) { done = true; inHost = true; return hostServer(wanted, resolve); }   // it ended before it listened: the extension host it is
      if (ours && started === mine && !stopping) { started = null; const now = Date.now(); crashes = crashes.filter((t) => now - t < 60000).concat(now); if (crashes.length >= 3) inHost = true; }   // the next poll starts it again
    });
  }));
  return started;
}
let stopping = false;
async function url() {
  const { port, error } = await ensureServer();
  if (error) throw new Error(`Port ${port} is busy and not serving Flightdeck. Set flightdeck.port to 0 (automatic) or another port.`);
  const q = `?live=1&proj=${encodeURIComponent(projKey())}`;
  return `http://localhost:${port}/${q}`;
}

async function openPanel(pin) {   // pin: { id, proj } of the session to follow (from the status bar)
  opened();
  if (panel) { try { panel.reveal(); if (pin && pin.id) panel.webview.postMessage({ flightdeck: 'pin', id: pin.id, proj: pin.proj }); return; } catch { panel = null; } }   // a disposed panel falls through and is recreated
  let u;
  try { u = await url(); } catch (e) { return vscode.window.showErrorMessage(e.message); }
  if (pin && pin.id) u += `&pin=${encodeURIComponent(pin.id)}&pproj=${encodeURIComponent(pin.proj || '')}`;   // the session the call opens on, and where it is kept (pproj). The window goes on following its own folder (proj): a Vibe or Codex session is kept under its tool, which is not a folder, and put in proj it left the window showing that tool's sessions only
  const ext = await vscode.env.asExternalUri(vscode.Uri.parse(u + '&embed=1'));
  panel = vscode.window.createWebviewPanel('flightdeck', 'Flightdeck', vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
  relay(panel.webview); panel.webview.html = frameHtml(ext.toString(true));
  panel.onDidDispose(() => (panel = null));
}
const frameHtml = (src) => `<!doctype html><html><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http://localhost:* http://127.0.0.1:* https:; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
    <style>html,body{margin:0;height:100%;background:#12131a}iframe{border:0;width:100%;height:100vh}</style></head>
    <body><iframe src="${src}" allow="autoplay; clipboard-write"></iframe>
    <script>const vs = acquireVsCodeApi(); const fr = document.querySelector('iframe'); addEventListener('message', (e) => { if (e.source === fr.contentWindow) { if (e.data && e.data.flightdeck) vs.postMessage(e.data); } else if (e.data && (e.data.flightdeck === 'pin' || e.data.flightdeck === 'answered' || e.data.flightdeck === 'lead')) fr.contentWindow.postMessage(e.data, '*'); });</script></body></html>`;
// Messages from the page: open it in the browser, or open the draft of a problem report (https only, known sites only).
// A link that carries a query (the draft of a report) is handed over as text: given as a Uri, VS Code decodes and re-encodes the query, and the draft arrives cut at its first "&" or "#".
const LINK_HOSTS = /^(www\.)?github\.com$/, ARTIFACT_PATH = /^\/(code\/)?artifact\/[\w-]+$/;   // LINK_HOSTS: the project's issues (a problem report)
const relay = (webview) => webview.onDidReceiveMessage((m) => {
  if (!m) return;
  if (m.flightdeck === 'openBrowser') openBrowser();
  if (m.flightdeck === 'openCharacters') openCharacters();
  if (m.flightdeck === 'answer' && typeof m.id === 'string') { const a = answerHere(m.id); if (a && a.how === 'app' && a.app) webview.postMessage({ flightdeck: 'answered', how: 'app', app: String(a.app) }); }   // the page says where it waits
  if (m.flightdeck === 'notify' && typeof m.text === 'string' && !(m.text.includes('✋') && cfg().get('notifyNeedsYou') !== false && !callInView() && Date.now() - needsTold < 60e3)) vscode.window.showInformationMessage('Flightdeck: ' + m.text.slice(0, 120));   // the page's own "may be waiting for you ✋", from a call out of view, a minute after the notification that names the session (see needsYou): the same news twice. Otherwise it is the only word of it (a stalled agent, a sub-agent's approval, a session of another folder)
  if (m.flightdeck === 'openExternal') { try { const u = new URL(m.url); if (u.protocol === 'https:' && (LINK_HOSTS.test(u.hostname) || (u.hostname === 'claude.ai' && ARTIFACT_PATH.test(u.pathname)))) vscode.env.openExternal(u.search || u.hash ? u.toString() : vscode.Uri.parse(u.toString())); } catch {} }
});

// Sidebar view: the same live call, in the activity bar.
const sidebar = {
  async resolveWebviewView(view) {
    view.webview.options = { enableScripts: true }; relay(view.webview); opened(); side = view; view.onDidDispose(() => { if (side === view) side = null; });
    try {
      const ext = await vscode.env.asExternalUri(vscode.Uri.parse((await url()) + '&embed=1'));
      view.webview.html = frameHtml(ext.toString(true));
    } catch (e) { view.webview.html = `<body style="font:13px sans-serif;color:#ccc;padding:12px">${e.message}</body>`; }
  },
};

// The call goes to the Claude Code tab you are on: the conversation on one side of a split screen, its call on the other (off in the page's ⚙).
// VS Code tells a tab's label, not its session. Claude Code names a tab after the title of its session, cut after 24 characters: the label is looked up among the recent sessions,
// this workspace's first, the most recent first (two conversations whose titles start with the same 24 characters cannot be told apart: the label is all there is). A tab that has no title yet ("Claude Code") or matches nothing changes nothing. The sidebar chat and a terminal are not tabs: nothing says which session they show.
let tabKey = '';
async function followTab() {
  try {
    if (!panel && !side) return; const g = vscode.window.tabGroups.activeTabGroup, t = g && g.activeTab, vt = t && t.input && t.input.viewType;
    if (typeof vt !== 'string' || !vt.includes('claudeVSCodePanel')) return;   // any other tab (a file, the call itself): the call stays where it is
    const key = g.viewColumn + '|' + t.label; if (key === tabKey) return; tabKey = key;   // only when you change tab: the call may have been moved by hand since
    const one = (x) => String(x).replace(/\s+/g, ' ').trim(), cut = /…$/.test(t.label), label = one(t.label.replace(/…$/, '')); if (!label || t.label === 'Claude Code') return;
    const ws = wsKey();
    const { port, error } = await ensureServer(); if (error) return; const named = (list) => list.filter((r) => typeof r.title === 'string' && (cut ? one(r.title).startsWith(label) : one(r.title) === label));
    let rows = named(await getJson(port, '/api/board')); if (!rows.length) rows = named(await getJson(port, '/api/sessions'));   // a conversation of another day is no longer among the sessions of the moment: it is looked up in the whole list
    const r = rows.find((x) => ws && inWorkspace(x, ws)) || rows[0]; if (!r) return;
    for (const w of [panel, side]) if (w) w.webview.postMessage({ flightdeck: 'pin', id: r.id, proj: r.proj, tab: true });
  } catch (e) { if (!/ECONNREFUSED|ECONNRESET|socket hang up|timeout|JSON/.test(String(e && e.message))) logErr('follow tab', e); }   // a server that is starting again is not an error
}

// "Needs you": a notification when a session the status bar counts starts to wait on you (a question, an approval, a plan), naming it and what it asks (flightdeck.notifyNeedsYou).
// Once when it starts to wait, then nothing until it waits again: never a reminder. Not while the call is in view (the page alerts itself),
// nor while you are on that session's Claude Code tab (its question is in front of you). Windows on the same folder share a mark in the extension's folder: the first to tell it tells it.
let needsTold = 0;   // when needsYou last showed a notification (the clock, not the scan's time)
const needsSeen = new Map();   // "proj/id" → { ep }: the sessions that wait on you, known to this window (told, or seen in the call or on their tab)
const callInView = () => !!((panel && panel.visible) || (side && side.visible));
const oneLine = (x) => String(x).replace(/\s+/g, ' ').trim(), clip = (s, n) => { s = oneLine(s); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
function onTabOf(r) {   // the same match as followTab: the tab's label, whole or cut after 24 characters, against the session's title
  try {
    const g = vscode.window.tabGroups && vscode.window.tabGroups.activeTabGroup, t = g && g.activeTab, vt = t && t.input && t.input.viewType;
    if (typeof vt !== 'string' || !vt.includes('claudeVSCodePanel') || typeof t.label !== 'string' || typeof r.title !== 'string' || t.label === 'Claude Code') return false;
    const cut = /…$/.test(t.label), label = oneLine(t.label.replace(/…$/, '')); return !!label && (cut ? oneLine(r.title).startsWith(label) : oneLine(r.title) === label);
  } catch { return false; }
}
function claimNeeds(k, ep, kind) {   // true: this window is the first to tell it (no folder of its own, as in the tests: always)
  try {
    const dir = extCtx && extCtx.globalStorageUri && extCtx.globalStorageUri.fsPath; if (!dir) return true; const d = path.join(dir, 'needs'), now = Date.now(); fs.mkdirSync(d, { recursive: true });
    if (now - claimNeeds.tidy > 3600e3) { claimNeeds.tidy = now; for (const f of fs.readdirSync(d)) try { if (now - fs.statSync(path.join(d, f)).mtimeMs > 864e5) fs.unlinkSync(path.join(d, f)); } catch {} }   // marks older than a day
    fs.closeSync(fs.openSync(path.join(d, require('crypto').createHash('sha1').update(k + '\n' + ep).digest('hex').slice(0, 24) + '-' + kind), 'wx')); return true;
  } catch (e) { return !(e && e.code === 'EEXIST'); }
}
claimNeeds.tidy = 0;
// This window, for "answer in Claude Code" (server.js, answerIn): the Claude Code sessions it runs are children of this extension host, and a link with its window number opens there.
function noteWindow() {
  try {
    const scheme = vscode.env.uriScheme; if (typeof scheme !== 'string' || !scheme || !vscode.env.asExternalUri) return;
    Promise.resolve(vscode.env.asExternalUri(vscode.Uri.parse(scheme + '://dongphuongman.flightdeck/window'))).then((u) => { const m = /\bwindowId=(\d+)/.exec(String((u && u.query) || (u && u.toString && u.toString()) || '')); require('./server.js').noteEditor({ scheme, windowId: m ? m[1] : '' }); }, () => {});
  } catch {}
}
const openHere = (sid, fallback) => Promise.resolve(vscode.commands.executeCommand('claude-vscode.primaryEditor.open', sid)).then(undefined, () => { if (fallback) fallback(); });   // Claude Code's own command, the one its link runs: the session's tab, brought up (an older Claude Code without it: the fallback)
const answerHere = (id, fallback) => { try { return require('./server.js').answerIn(id, { here: (sid) => openHere(sid, fallback) }); } catch { return null; } };   // a session of this window: its tab; another window or app: the link (server.js, answerIn)
function answerOr(r) { const a = answerHere(r.id, () => openPanel({ id: r.id, proj: r.proj })); if (!a || a.how !== 'editor') return openPanel({ id: r.id, proj: r.proj }); }   // a terminal, the Claude app or nothing to open: the call on that session, as before
const askOf = (r) => r.ask || (r.tool === 'ExitPlanMode' || (r.menu && r.menu.kind === 'plan') ? tt('a plan to approve') : /^(AskUserQuestion)?$/.test(r.tool || '') ? '' : r.tool);   // what a session that waits on you asks: its question, the call it waits to run, a plan
function needsText(r) {
  const what = askOf(r), name = clip(r.title || r.id, 60);
  return what ? tt('{0} is waiting for you: {1}', name, clip(what, 80)) : tt('{0} is waiting for you', name);
}
function tipLine(r, now) {   // a line of the status bar's tooltip: the session, and for one that waits on you what it asks and for how long; one stopped by the usage limit, or logged out, says so
  if (r.limit && (r.state === 'turn' || r.state === 'idle')) return '⏳ ' + clip(r.title || r.id, 60) + ' · ' + (r.limit.resets ? tt('usage limit · resets {0}', clip(r.limit.resets, 40)) : tt('usage limit'));
  if (r.auth && (r.state === 'turn' || r.state === 'idle')) return '⚠ ' + clip(r.title || r.id, 60) + ' · ' + tt('logged out');
  if (r.state === 'blocked') { const what = askOf(r), m = r.since ? Math.max(0, Math.floor((now - r.since) / 60e3)) : -1; return '✋ ' + clip(r.title || r.id, 60) + (what ? ' · ' + clip(what, 60) : '') + (m < 0 ? '' : ' · ' + (m < 1 ? tt('for less than a minute') : m < 60 ? tt('for {0} min', m) : tt('for {0} h {1} min', Math.floor(m / 60), m % 60))); }
  return `${r.state === 'turn' && r.gave ? '⚠' : { blocked: '✋', working: '⚙', waiting: '🔗', turn: '✓', idle: '💤' }[r.state]} ${r.title}`;
}
function barText(act) {   // the status bar's text, from the sessions it counts
  const cnt = (st) => act.filter((r) => r.state === st).length, blocked = cnt('blocked'), working = cnt('working') + cnt('waiting'), turns = act.filter((r) => r.state === 'turn');
  const free = turns.some((r) => !r.limit && !r.auth), lim = turns.find((r) => r.limit), out = turns.some((r) => r.auth);   // a session stopped on your usage limit, or on a login that is gone: not a turn you can take (as the CLI's status)
  const parts = []; if (blocked) parts.push('$(warning) ' + tt('{0} needs you', blocked)); if (working) parts.push('$(sync~spin) ' + tt('{0} working', working));
  if (!blocked && !working) { if (free) parts.push('$(check) ' + tt('your turn')); else { if (lim) { const at = String(lim.limit.resets || '').replace(/\s*\([^)]*\)\s*$/, ''); parts.push('⏳ ' + (at ? tt('usage limit · resets {0}', clip(at, 30)) : tt('usage limit'))); } if (out) parts.push('$(warning) ' + tt('logged out')); } }   /* the reset time without its zone (Europe/Paris) */
  return '$(device-camera-video) ' + (parts.join(' · ') || 'Flightdeck');
}
function needsYou(rows, now = Date.now()) {   // rows: those the status bar counts, read in a focused window
  const on = cfg().get('notifyNeedsYou') !== false, here = new Set();
  for (const r of on ? rows : []) {
    if (r.state !== 'blocked') continue;
    const k = r.proj + '/' + r.id, ep = String(r.since || r.mtime || 0); here.add(k);
    if (needsSeen.has(k)) continue; const s = { ep }; needsSeen.set(k, s);   // a session that waits on and on is one wait, even when what says since when changes
    if (callInView() || onTabOf(r)) continue;   // seen: the call or its tab shows it, and that is the one word of it
    if (!claimNeeds(k, s.ep, 'first')) continue;
    const text = needsText(r), go = tt('Go to session'), call = tt('Open call'); needsTold = Date.now();
    Promise.resolve(vscode.window.showInformationMessage('✋ ' + text, go, call)).then((a) => { if (a === go) return answerOr(r); if (a === call) return openPanel(); }, () => {});   // go: its Claude Code tab, where it can be answered, or else the call on it (what the status bar does for that session)
  }
  for (const k of [...needsSeen.keys()]) if (!here.has(k)) needsSeen.delete(k);   // answered (or the setting off): the next wait is told again
}

// The folder where the person drops their own pixel art (lead.png, you.png, others for the sub-agents, name-talk.png for an open mouth).
async function openCharacters() {
  try {
    const dir = require('./server.js').charactersDir(); const fresh = !fs.existsSync(dir); fs.mkdirSync(dir, { recursive: true });
    if (fresh) fs.writeFileSync(require('path').join(dir, 'README.txt'), 'Put your pixel art here (PNG, GIF, WebP, up to 300 KB each).\nlead.png = the lead · you.png = you · any other image = a sub-agent\nname-talk.png = optional open-mouth frame of name.png\nThen press Reload in the Flightdeck settings menu.\n');
    vscode.env.openExternal(vscode.Uri.file(dir));
  } catch (e) { vscode.window.showErrorMessage(e.message); }
}
async function openBrowser() {
  try { vscode.env.openExternal(vscode.Uri.parse(await url())); } catch (e) { vscode.window.showErrorMessage(e.message); }
}

// Nothing is counted and nothing is asked: no usage ping, no rating request.
let extCtx = null;
const opened = () => {};

let codex0, vibe0, agy0, reply0, team0;   // what the environment asked for, put back when the setting is on
const serverEnv = () => ({ FLIGHTDECK_CLAUDE: cfg().get('claudePath') || '', FLIGHTDECK_CHARACTERS: cfg().get('charactersPath') || '', FLIGHTDECK_CODEX: cfg().get('codex') === false ? 'off' : codex0, FLIGHTDECK_VIBE: cfg().get('vibe') === false ? 'off' : vibe0, FLIGHTDECK_ANTIGRAVITY: cfg().get('antigravity') === false ? 'off' : agy0, FLIGHTDECK_LEAD_NAME: String(cfg().get('leadName') || '').trim() || undefined, FLIGHTDECK_REPLY: cfg().get('reply') ? 'on' : reply0, FLIGHTDECK_TEAM: cfg().get('team') === false ? 'off' : team0 });   // undefined: not set
function activate(ctx) {
  extCtx = ctx;
  try { process.env.FLIGHTDECK_HOST = `${vscode.env.appName || 'editor'} ${vscode.version || ''}`.trim(); } catch {}   // named in a problem report: VS Code, Cursor, VSCodium…
  codex0 = process.env.FLIGHTDECK_CODEX; vibe0 = process.env.FLIGHTDECK_VIBE; agy0 = process.env.FLIGHTDECK_ANTIGRAVITY; reply0 = process.env.FLIGHTDECK_REPLY; team0 = process.env.FLIGHTDECK_TEAM;
  noteWindow();
  const applyPath = () => { const e = serverEnv(); for (const [k, v] of Object.entries(e)) { if (v == null) delete process.env[k]; else process.env[k] = v; } if (started) started.then((s) => { if (s.kid && s.kid.connected) s.kid.send({ env: Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v === undefined ? null : v])) }); }).catch(() => {}); };   /* null: unset there too (JSON leaves out undefined) */   // here (the characters folder, a server in the extension host) and in the server's process
  applyPath(); ctx.subscriptions.push(vscode.workspace.onDidChangeConfiguration((ev) => { if (ev.affectsConfiguration('flightdeck.claudePath') || ev.affectsConfiguration('flightdeck.charactersPath') || ev.affectsConfiguration('flightdeck.codex') || ev.affectsConfiguration('flightdeck.vibe') || ev.affectsConfiguration('flightdeck.antigravity') || ev.affectsConfiguration('flightdeck.leadName') || ev.affectsConfiguration('flightdeck.reply') || ev.affectsConfiguration('flightdeck.team')) applyPath(); if (ev.affectsConfiguration('flightdeck.leadName')) for (const w of [panel, side]) if (w) try { w.webview.postMessage({ flightdeck: 'lead', name: String(cfg().get('leadName') || '') }); } catch {} }));   // the lead's new name, to the calls open now (a page loaded later has it from the server)
  ctx.subscriptions.push(
    vscode.commands.registerCommand('flightdeck.open', openPanel),
    vscode.commands.registerCommand('flightdeck.openInBrowser', openBrowser),
    vscode.commands.registerCommand('flightdeck.openCharacters', openCharacters),
    vscode.commands.registerCommand('flightdeck.focus', () => vscode.commands.executeCommand('workbench.view.extension.flightdeck')),
    vscode.window.registerWebviewViewProvider('flightdeck.view', sidebar, { webviewOptions: { retainContextWhenHidden: true } }),
  );
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  status.text = '$(device-camera-video) Flightdeck'; status.tooltip = tt('Open the live Flightdeck call'); status.command = 'flightdeck.open';
  status.show(); ctx.subscriptions.push(status);
  // Glanceable state without opening anything: counts for this workspace, red when a session waits for your answer. Reads the session files directly (no server needed).
  let target = null;
  let polling = false;
  const poll = async () => {
    if (polling) return; polling = true;
    try {
      const bar = cfg().get('statusBar'), tell = cfg().get('notifyNeedsYou') !== false;
      if (!bar) { if (status.text !== '$(device-camera-video) Flightdeck') { status.text = '$(device-camera-video) Flightdeck'; status.backgroundColor = undefined; status.tooltip = tt('Open the live Flightdeck call'); } if (!tell) return needsYou([]); }   // counts off: the plain button stays (and the notifications, unless they are off too)
      if (!vscode.window.state.focused) return;
      const key = projKey(), rows = require('./server.js').boardRows().filter((r) => (key ? inWorkspace(r, key) : !r.tmp)), now = Date.now();   // read here, as before (the ends of the transcripts only): no server process for a window whose call is never opened
      needsYou(rows, now); if (!bar) return;
      const act = rows.filter((r) => r.state !== 'idle' || now - r.mtime < 15 * 60e3), blocked = act.filter((r) => r.state === 'blocked').length;
      status.text = barText(act);
      status.backgroundColor = blocked ? new vscode.ThemeColor('statusBarItem.errorBackground') : undefined;
      const best = act.find((r) => r.state === 'blocked') || act.find((r) => r.state === 'working') || act.find((r) => r.state === 'waiting') || act[0] || null; target = best ? { id: best.id, proj: best.proj } : null;
      status.tooltip = act.length ? [...act].sort((x, y) => (y.state === 'blocked') - (x.state === 'blocked')).slice(0, 6).map((r) => tipLine(r, now)).join('\n') + '\n\n' + tt('Click to open the call') : tt('Open the live Flightdeck call');
    } catch (e) { logErr('status bar', e); } finally { polling = false; }
  };
  ctx.subscriptions.push(vscode.commands.registerCommand('flightdeck.openStatus', () => openPanel(target)));
  status.command = 'flightdeck.openStatus';
  try { ctx.subscriptions.push(vscode.window.onDidChangeWindowState((s) => { if (s.focused) poll(); })); } catch {}   // refresh the moment the window regains focus
  try { ctx.subscriptions.push(vscode.window.tabGroups.onDidChangeTabs(followTab), vscode.window.tabGroups.onDidChangeTabGroups(followTab)); } catch {}
  const pollT = setInterval(poll, 4000); poll(); ctx.subscriptions.push({ dispose: () => clearInterval(pollT) });
  // If another VS Code window was serving the port and closes, take over so this window keeps working.
  const watch = setInterval(async () => { try { if (!started) { if (panel || side) ensureServer(); return; } const s = await started; if (!s.error && !(s.kid ? s.kid.exitCode === null : s.server ? s.server.listening : await ping(s.port))) { started = null; ensureServer(); } } catch { started = null; } }, 5000);
  ctx.subscriptions.push({ dispose: () => clearInterval(watch) });   // its own server is asked whether it still runs, not pinged: a ping missed while a large session is read would start a second server and leave the first one running
  if (cfg().get('autoOpen')) openPanel();
}
async function deactivate() { stopping = true; try { require('./server.js').forgetEditor(); } catch {} try { if (started) { const s = await started; if (s.kid) s.kid.kill(); if (s.server) { s.server.close(); require('./server.js').shutdown(); } } } catch {} }
module.exports = { activate, deactivate, _server: () => started, _needsYou: needsYou, _inWorkspace: inWorkspace, _projKey: projKey, _tipLine: tipLine, _barText: barText };
