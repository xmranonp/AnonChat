'use strict';

// Network preferences (exit country or region, dynamic port, a separate circuit per site) in <DATA_DIR>/network.json. Plain JSON: start.js reads it early and it holds nothing secret.

const fs = require('fs');
const path = require('path');
const { isRegion } = require('./regions');

const DEFAULTS = Object.freeze({ exitCountry: null, dynamicPort: true, isolateSites: false });
const file = (dataDir) => path.join(dataDir, 'network.json');

function sanitize(p) {
  const o = (p && typeof p === 'object') ? p : {};
  const cc = typeof o.exitCountry === 'string' ? o.exitCountry.toUpperCase() : null;
  return {
    // a region-shaped code is kept even when unknown here (renamed, or saved by a newer version): it then fails closed, never Global
    exitCountry: cc && (/^[A-Z]{2}$/.test(cc) || isRegion(cc) || /^R-[A-Z]{2,10}$/.test(cc)) ? cc : DEFAULTS.exitCountry,
    dynamicPort: typeof o.dynamicPort === 'boolean' ? o.dynamicPort : DEFAULTS.dynamicPort,
    // SOCKS5 traffic of other apps: one circuit per destination (SocksPort IsolateDestAddr), read by start.js at the next start
    isolateSites: o.isolateSites === true,
  };
}

function load(dataDir) {
  try { return sanitize(JSON.parse(fs.readFileSync(file(dataDir), 'utf8'))); }
  catch { return { ...DEFAULTS }; }
}

function save(dataDir, prefs) {
  const clean = sanitize(prefs);
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const tmp = file(dataDir) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file(dataDir));
  return clean;
}

module.exports = { sanitize, load, save };
