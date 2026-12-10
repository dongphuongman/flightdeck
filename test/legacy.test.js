'use strict';
// Flightdeck was called Tolai (legacy.js): the old variables still count, and an older install's folder moves to the new name once, a link left behind.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { env, moved } = require('../legacy.js');

test('a TOLAI_ variable counts as its FLIGHTDECK_ one, unless that one is set', () => {
  const e = env({ TOLAI_PORT: '1', TOLAI_TEAM_DIR: '/a', FLIGHTDECK_TEAM_DIR: '/b', OTHER: 'x' });
  assert.strictEqual(e.FLIGHTDECK_PORT, '1'); assert.strictEqual(e.FLIGHTDECK_TEAM_DIR, '/b'); assert.strictEqual(e.OTHER, 'x');
});

test('an older install\'s folder moves to the new name once, and the old path still leads there', () => {
  const root = fs.mkdtempSync(path.join(__dirname, '..', 'reports', 'legacy-test-')), cfg = path.join(root, '.config');
  try {
    fs.mkdirSync(path.join(cfg, 'tolai', 'team'), { recursive: true }); fs.writeFileSync(path.join(cfg, 'tolai', 'prefs.json'), '{"a":1}');
    const p = path.join(cfg, 'flightdeck', 'team');
    assert.strictEqual(moved(p), p);
    assert.strictEqual(fs.readFileSync(path.join(cfg, 'flightdeck', 'prefs.json'), 'utf8'), '{"a":1}');
    assert.ok(fs.lstatSync(path.join(cfg, 'tolai')).isSymbolicLink(), 'a link is left behind');
    fs.writeFileSync(path.join(cfg, 'tolai', 'team', 'm.jsonl'), 'x');   // what still runs from before writes to the same place
    assert.ok(fs.existsSync(path.join(cfg, 'flightdeck', 'team', 'm.jsonl')));
    const fresh = path.join(root, '.cache', 'flightdeck', 'kokoro'); assert.strictEqual(moved(fresh), fresh); assert.ok(!fs.existsSync(path.join(root, '.cache')), 'nothing to move: nothing made');
    fs.mkdirSync(path.join(root, 'x', 'tolai'), { recursive: true }); fs.mkdirSync(path.join(root, 'x', 'flightdeck'));
    moved(path.join(root, 'x', 'flightdeck', 'a')); assert.ok(fs.lstatSync(path.join(root, 'x', 'tolai')).isDirectory() && !fs.lstatSync(path.join(root, 'x', 'tolai')).isSymbolicLink(), 'both there: neither is touched');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
