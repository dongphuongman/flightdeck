// The Agent page in a real window: the lead of the call named as the agent is in its room, ✓ Done and ↺ Not done, ■ Stop that asks for a second click, the dot on ⚙ until Settings is first opened.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
process.env.FLIGHTDECK_TEAM = 'on';
const { tmp, missing, start, session, open, wait } = require('./live-helpers.js');
process.env.FLIGHTDECK_TEAM_DIR = path.join(tmp, 'team'); process.env.FLIGHTDECK_CODEX = '0'; process.env.FLIGHTDECK_VIBE = '0';
const ROOM = path.join(tmp, 'work', 'shop'); fs.mkdirSync(ROOM, { recursive: true });

test('the Agent page: Done, Stop with a second click, the dot on ⚙', { skip: missing || false }, async (t) => {
  await start(t);
  const s = session(), f = path.join(tmp, 'projects', s.proj, 's.jsonl'), at = Date.now() - 120000;
  fs.appendFileSync(f, JSON.stringify({ type: 'user', cwd: ROOM, sessionId: 's', timestamp: new Date(at).toISOString(), message: { role: 'user', content: 'Fix the cart total' } }) + '\n');
  s.say('Fixed, and the test passes.', { end: true, at: at + 1000 });
  const sl = spawn('sleep', ['300'], { stdio: 'ignore' }); t.after(() => { try { sl.kill(); } catch {} });
  const gone = new Promise((r) => sl.once('exit', r));
  fs.mkdirSync(path.join(process.env.FLIGHTDECK_TEAM_DIR, 'agents'), { recursive: true });
  fs.writeFileSync(path.join(process.env.FLIGHTDECK_TEAM_DIR, 'agents', sl.pid + '.json'), JSON.stringify({ name: 'Builder', tool: 'claude', sid: 's', pid: sl.pid, room: ROOM, cwd: ROOM, since: Date.now(), at: Date.now(), worker: 1 }));
  const { page, errors } = await open(s);
  await page.evaluate(() => { delete prefs.setSeen; savePrefs(); gearDot(); setView('activity'); });
  // the call names the lead by its name in the room, as the list does
  await page.waitForFunction(() => S.agents.main && S.agents.main.name === 'Builder', { timeout: 10000 });
  // the dot on ⚙ until Settings is opened, and not again
  assert.equal(await page.evaluate(() => document.querySelector('#bMenu').classList.contains('gdot')), true);
  await page.evaluate(() => openPrefs()); await page.evaluate(() => closePrefs());
  assert.equal(await page.evaluate(() => document.querySelector('#bMenu').classList.contains('gdot') || document.querySelector('#sideMenu').classList.contains('gdot')), false);
  assert.equal(await page.evaluate(() => prefs.setSeen), 1);
  // an agent of a new project, with no session yet: listed at once under its folder, and its row opens the project's page
  const NEW = fs.mkdtempSync(path.join(__dirname, '..', 'reports', 'live-newshop-')); t.after(() => fs.rmSync(NEW, { recursive: true, force: true }));   /* not in the temporary folder, whose agents the list leaves out */
  const s2 = spawn('sleep', ['300'], { stdio: 'ignore' }); t.after(() => { try { s2.kill(); } catch {} });
  fs.writeFileSync(path.join(process.env.FLIGHTDECK_TEAM_DIR, 'agents', s2.pid + '.json'), JSON.stringify({ name: 'Newbie', tool: 'codex', sid: '', pid: s2.pid, room: NEW, cwd: NEW, since: Date.now(), at: Date.now(), worker: 1 }));
  const s3 = spawn('sleep', ['300'], { stdio: 'ignore' }); t.after(() => { try { s3.kill(); } catch {} });   // one in a temporary folder: left out, as its sessions are
  fs.writeFileSync(path.join(process.env.FLIGHTDECK_TEAM_DIR, 'agents', s3.pid + '.json'), JSON.stringify({ name: 'Ghost', tool: 'claude', sid: '', pid: s3.pid, room: ROOM, cwd: ROOM, since: Date.now(), at: Date.now(), worker: 1 }));
  await page.waitForFunction(() => [...document.querySelectorAll('#side .srow.pend')].some((b) => /Newbie/.test(b.textContent) && /Waiting for a first message/.test(b.textContent)), { timeout: 15000 });
  assert.match(await page.$eval('#side', (e) => e.textContent), new RegExp(path.basename(NEW)));
  assert.doesNotMatch(await page.$eval('#side', (e) => e.textContent), /Ghost/);
  await page.evaluate(() => document.querySelector('#side .srow.pend').click()); await page.waitForFunction((r) => prefs.view === 'project' && [r, '/private' + r, r.replace(/^\/private/, '')].includes(PJ.room), { timeout: 8000 }, NEW);
  await page.evaluate(() => setView('activity'));
  // ✓ Done puts the agent away, ↺ Not done brings it back
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#bDone')).display !== 'none', { timeout: 10000 });
  await page.click('#bDone'); await page.waitForFunction(() => /Done/.test(document.querySelector('#hst').textContent) && /Not done/.test(document.querySelector('#bDone').textContent), { timeout: 8000 });
  await page.click('#bDone'); await page.waitForFunction(() => !/^Done/.test(document.querySelector('#hst').textContent) && /✓ Done/.test(document.querySelector('#bDone').textContent), { timeout: 8000 });
  // ■ Stop: the first click only asks; the second stops the worker
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#bStop')).display !== 'none', { timeout: 10000 });
  await page.click('#bStop'); await wait(800);
  assert.match(await page.$eval('#bStop', (b) => b.textContent), /Click again/);
  assert.equal(sl.exitCode, null); assert.equal(sl.signalCode, null);
  await page.click('#bStop');
  await Promise.race([gone, wait(5000)]);
  assert.ok(sl.signalCode || sl.exitCode !== null, 'the worker was stopped by the second click');
  assert.deepEqual(errors, []);
});
