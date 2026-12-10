'use strict';
// Flightdeck was called Tolai. What an older version left keeps working:
// - env(): each TOLAI_* variable counts as its FLIGHTDECK_* one, unless that one is set. Run first by each way in (server.js, bin/flightdeck.js, extension.js, desktop/main.js); child processes inherit the result.
// - moved(p): p, a path under a "flightdeck" or ".flightdeck" folder (settings, team room, voices, characters). The first time, Tolai's folder of the same place is moved there and left as a link to it,
//   so that what still runs from before (a worker, an agent's MCP server) writes to the same files.
const fs = require('fs'), path = require('path');
function env(e = process.env) {
  for (const k of Object.keys(e)) if (k.startsWith('TOLAI_')) { const n = 'FLIGHTDECK_' + k.slice(6); if (e[n] === undefined) e[n] = e[k]; }
  return e;
}
const done = new Set();
function moved(p) {
  const parts = String(p || '').split(path.sep), i = parts.findIndex((x) => x === 'flightdeck' || x === '.flightdeck'); if (i < 1) return p;
  const top = parts.slice(0, i + 1).join(path.sep) || path.sep; if (done.has(top)) return p; done.add(top);
  const old = path.join(path.dirname(top), parts[i].replace('flightdeck', 'tolai'));
  try {
    if (fs.existsSync(top) || !fs.lstatSync(old).isDirectory()) return p;   // already moved, or nothing to move (lstat: a link is the one left behind)
    fs.renameSync(old, top);
    try { fs.symlinkSync(top, old, process.platform === 'win32' ? 'junction' : 'dir'); } catch {}
  } catch {}
  return p;
}
module.exports = { env, moved };
