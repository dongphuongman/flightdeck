process.env.FLIGHTDECK_ALL_SESSIONS = '1';   // every session, as before Flightdeck showed only its team rooms' (server.js teamFilter)
// test/board.test.js: the sessions as the board sees them. What the server says of each session (its pull request, the question it stopped on), and in a real browser the project page that lists them, what waits for you first.
// The browser part needs puppeteer-core (npm i) and a Chrome (CHROME_PATH, or the usual places), like the test/live-*.test.js files: skipped with a note when they are missing, except in CI where that is a failure.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'as-board-')), PROJECTS = path.join(tmp, 'projects');
process.env.FLIGHTDECK_PREFS = path.join(tmp, 'prefs.json'); process.env.FLIGHTDECK_KOKORO_DIR = path.join(tmp, 'kokoro'); process.env.FLIGHTDECK_PROJECTS = PROJECTS; process.env.FLIGHTDECK_CC_SESSIONS = path.join(tmp, 'sessions'); process.env.FLIGHTDECK_ANSWER = 'dry';
fs.writeFileSync(process.env.FLIGHTDECK_PREFS, JSON.stringify({ lang: 'en', voice: false, view: 'board', _t: Date.now() }));
let puppeteer = null; for (const m of ['puppeteer-core', path.join(process.env.PUPPETEER_DIR || '/tmp/as/pp', 'node_modules/puppeteer-core')]) { try { puppeteer = require(m); break; } catch {} }
const CHROME = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && fs.existsSync(p));
const missing = !puppeteer ? 'puppeteer-core is not installed (npm i)' : !CHROME ? 'no Chrome found (set CHROME_PATH)' : '';
if (missing && process.env.CI) throw new Error('board tests cannot run: ' + missing);

const now = Date.now(), iso = (ago) => new Date(now - ago).toISOString(), id = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const user = (text, ago) => ({ type: 'user', cwd: '/work/shop', timestamp: iso(ago), message: { role: 'user', content: text } }), say = (text, ago) => ({ type: 'assistant', timestamp: iso(ago), message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }] } });
const call = (name, input, ago) => ({ type: 'assistant', timestamp: iso(ago), message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_' + name, name, input }] } }), title = (t) => ({ type: 'ai-title', aiTitle: t }), pr = (url) => ({ type: 'pr-link', prNumber: 30, prUrl: url, prRepository: 'acme/shop' });
const file = (n) => path.join(PROJECTS, '-work-shop', id(n) + '.jsonl'), put = (n, recs, ago) => { fs.mkdirSync(path.dirname(file(n)), { recursive: true }); fs.writeFileSync(file(n), recs.map((r) => JSON.stringify(r)).join('\n') + '\n'); const t = new Date(now - ago); fs.utimesSync(file(n), t, t); };
const ASK = 1, PR = 2, WORK = 3, NOTES = 4, OLD = 5, LINK = 6;
put(ASK, [title('Checkout'), user('Add the checkout', 200e3), call('AskUserQuestion', { questions: [{ question: 'Stripe or Paddle?' }, { question: 'Which currency?' }] }, 120e3)], 120e3);
fs.mkdirSync(process.env.FLIGHTDECK_CC_SESSIONS, { recursive: true }); fs.writeFileSync(path.join(process.env.FLIGHTDECK_CC_SESSIONS, '4242.json'), JSON.stringify({ pid: process.pid, sessionId: id(ASK), status: 'waiting', waitingFor: 'input needed', statusUpdatedAt: now - 115e3 }));   // Claude Code says its question is open
put(PR, [title('Flaky test'), user('Fix the flaky test', 400e3), pr('https://github.com/acme/shop/pull/29'), say('Fixed.', 180e3), pr('https://github.com/acme/shop/pull/30')], 180e3);
put(WORK, [title('Migration'), user('Migrate orders', 90e3), call('Bash', { command: 'npm run migrate' }, 20e3)], 20e3);
put(NOTES, [title('Release notes'), user('Release notes', 900e3), say('Here are the notes.', 600e3)], 600e3);
put(OLD, [title('Pricing page'), user('Pricing page', 4000e3), say('Done.', 3000e3)], 3000e3);
put(LINK, [title('A link that is not a pull request'), user('x', 5000e3), pr('https://evil.example/acme/shop/pull/1'), pr('javascript:alert(1)'), pr('https://github.com/acme/shop/pull/1/files?x=<b>'), say('y', 4500e3)], 4500e3);

test('a card of the board carries the pull request of its session and the question it stopped on; nothing but a pull request on github.com is given as a link', () => {
  const core = require('../server.js'), row = (n) => core.boardRows().find((r) => r.id === id(n));
  assert.deepEqual(row(PR).pr, { n: 30, url: 'https://github.com/acme/shop/pull/30' });   // the latest one
  assert.equal(row(LINK).pr, undefined); assert.equal(row(NOTES).pr, undefined);
  assert.equal(row(ASK).state, 'blocked'); assert.equal(row(ASK).ask, 'Stripe or Paddle?');
  assert.equal(row(WORK).state, 'working'); assert.equal(row(WORK).ask, undefined); assert.equal(row(PR).ask, undefined);   // a command is not a question: it is not shown on the card
});
test('the project page lists every agent of the folder, what waits for you first; a saved Home view opens it, and the board cannot put away a session that is working or asking', { skip: missing || false, timeout: 120000 }, async () => {
  const core = require('../server.js'), srv = core.start(0); await new Promise((r) => srv.once('listening', r)); const port = srv.address().port;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--mute-audio', '--no-sandbox'] });
  try {
    const page = await browser.newPage(), errs = []; page.on('pageerror', (e) => errs.push(String(e))); await page.setViewport({ width: 1180, height: 820 });
    const post = (body) => page.evaluate(async (body) => (await (await fetch('/api/done', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()).ok, body);
    await page.goto(`http://localhost:${port}/?live=1`); await page.waitForSelector('#sideList [data-pj]', { timeout: 20000 });   // the settings still say view: 'board', the Home that is gone: the page opens all the same
    await page.click('#sideList [data-pj]'); await page.waitForFunction(() => document.querySelectorAll('#pjCards .pjcard').length >= 1, { timeout: 15000 }); await new Promise((r) => setTimeout(r, 1500));
    const cards = await page.evaluate(() => [...document.querySelectorAll('#pjCards .pjcard')].map((c) => c.querySelector('.n').textContent + ' | ' + c.classList[1]));
    assert.deepEqual(cards, ['Checkout | need', 'Flaky test | need', 'Release notes | need', 'Migration | working', 'Pricing page | idle', 'A link that is not a pull request | idle']);   // what waits for you first (the question, then your turn), then at work, then idle
    await page.click('#pjCards .pjcard'); await page.waitForFunction(() => !document.body.classList.contains('v-project'), { timeout: 10000 });   // a card opens that agent's page
    assert.equal(await post({ proj: '-work-shop', id: id(ASK) }), false); assert.equal(await post({ proj: '-work-shop', id: id(WORK) }), false); assert.equal(await post({ proj: '-work-shop', id: 'nope' }), false);
    assert.deepEqual(errs, []);
  } finally { await browser.close(); srv.close(); core.shutdown(); }
});
