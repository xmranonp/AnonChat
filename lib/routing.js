'use strict';
// Routing rules (1.1.1, Proxy tab): chosen sites leave the network through their own exit country or region, everything else through
// the main exit setting. Each enabled rule is pinned to one exit relay of its country or region, picked from the same pool as the exit
// list (3 exits or more per country, never Russia or Serbia), with anon's own MapAddress:
//     MapAddress *.example.com *.example.com.<fingerprint>.exit
// which also covers example.com itself and all its subdomains. If that relay is gone or can't reach the site, anon fails the
// connection instead of using another route: a rule can fail, never leak. A relay that left the network is replaced by another of the
// same country at the next check (every few minutes) or at once on "Change exit".
//
// The rules (they name sites the person visits) are kept sealed in <data>/routing.json like the rest of the data. MapAddress is set
// through the control port; start.js also writes the mappings into anon's settings file just before anon starts (at start-up and
// after a restart), so anon never runs a moment without them, and removes them from the file once anon has read it.

const crypto = require('crypto');
const { domainToASCII } = require('url');
const { isRegion } = require('./regions');
const NO_RELAY = '0'.repeat(40);

const MAX_RULES = 50, MAX_SITES = 20, MAX_NAME = 60;

// A site as typed: "https://www.Example.com/path", "*.example.com", "example.com:443" → "www.example.com" / "example.com". Names only:
// no IP address, no .anyone/.onion/.exit/.local, at least two labels, letters for the last one (or an xn-- name). At most 200
// characters once in its xn-- form: the mapped name adds a fingerprint and ".exit" and must stay within anon's 255.
const MAX_SITE = 200;
function normSite(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s.length > 1000) return { error: 'invalid-site' };
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');           // a scheme
  s = s.split(/[/?#]/)[0];                                // a path
  s = s.replace(/^[^@]*@/, '');                           // user@
  s = s.replace(/:\d+$/, '');                             // a port
  s = s.replace(/^\*\./, '').replace(/\.$/, '');
  if (!s || /[\s"'\\]/.test(s)) return { error: 'invalid-site' };
  const ascii = domainToASCII(s);
  if (!ascii || ascii.length > MAX_SITE) return { error: 'invalid-site' };
  if (/^[0-9.]+$/.test(ascii) || ascii.includes(':') || /^\[/.test(s)) return { error: 'ip-site' };
  const labels = ascii.split('.');
  if (labels.length < 2) return { error: 'invalid-site' };
  if (!labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return { error: 'invalid-site' };
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$/.test(tld) && !/^xn--[a-z0-9-]{2,59}$/.test(tld)) return { error: 'invalid-site' };
  if (['anyone', 'onion', 'exit', 'local', 'localhost', 'internal', 'invalid', 'test', 'arpa', 'alt'].includes(tld)) return { error: 'special-site' };
  return { site: ascii };
}
// example.com and cdn.example.com overlap (one rule's site covers the other's)
const overlaps = (a, b) => a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
const exitCode = (x) => { const c = String(x || '').toUpperCase(); return /^[A-Z]{2}$/.test(c) || isRegion(c) ? c : null; };

// Checks one rule as the window sends it; returns { rule } or { error, site? , rule? }.
function check(input, others) {
  const name = String(input && input.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_NAME);
  if (!name) return { error: 'invalid-name' };
  if (typeof input.sites === 'string' && input.sites.length > 20000) return { error: 'too-many-sites' };
  const rawSites = Array.isArray(input.sites) ? input.sites : String(input.sites || '').split(/[\n,]+/);
  if (rawSites.length > 200) return { error: 'too-many-sites' };          // before any work: a huge list is refused at once
  const sites = [];
  for (const r of rawSites) {
    if (!String(r).trim()) continue;
    const n = normSite(r);
    if (!n || n.error) return { error: (n && n.error) || 'invalid-site', site: String(r).trim().slice(0, 100) };
    if (!sites.some((s) => overlaps(s, n.site))) sites.push(n.site);
    if (sites.length > MAX_SITES) return { error: 'too-many-sites' };
  }
  if (!sites.length) return { error: 'no-sites' };
  const exit = exitCode(input.exit);
  if (!exit) return { error: 'unknown-exit' };
  if (input.on !== undefined && typeof input.on !== 'boolean') return { error: 'invalid-on' };
  for (const o of others) for (const s of sites) for (const t of o.sites) if (overlaps(s, t)) return { error: 'overlap', site: s, rule: o.name };
  return { rule: { name, sites, exit, on: input.on !== false } };
}

// The mappings for all enabled rules: [from, to] pairs, the site and its subdomains to the rule's relay. An enabled rule without a
// relay (its country offers none right now, or none was picked yet) is mapped to a relay that doesn't exist, so its sites fail
// instead of leaving through another country. Every value is checked again here (names and a hex fingerprint only), so nothing else
// can reach anon. With `dots`, the same names written with a final dot ("example.com.") too: anon doesn't drop that dot before
// looking the name up, so without it a link to "https://example.com./" would get past the rule.
function mapPairs(rules, dots = true) {
  const pairs = [];
  for (const r of rules) {
    if (!r.on) continue;
    const fp = r.relay && /^[0-9A-F]{40}$/.test(r.relay.fp) ? r.relay.fp : NO_RELAY;
    for (const s of r.sites) {
      const n = normSite(s); if (!n || n.site !== s) continue;
      pairs.push([`*.${s}`, `*.${s}.${fp}.exit`]);
      if (dots) pairs.push([`*.${s}.`, `*.${s}.${fp}.exit`]);
    }
  }
  return pairs;
}
// SETCONF for those pairs, or the reset when there are none.
function mapCommand(rules, dots = false) {
  const pairs = mapPairs(rules, dots);
  return pairs.length ? 'SETCONF ' + pairs.map(([a, b]) => `MapAddress="${a} ${b}"`).join(' ') : 'RESETCONF MapAddress';
}
// A reply to AUTHENTICATE + one command: both answered 250 OK, nothing refused.
const confOk = (raw) => { const s = String(raw || ''); return (s.match(/^250 OK/gm) || []).length >= 2 && !/^[45]\d\d[ -]/m.test(s); };

// onMap(pairs): told every time the mappings change (start.js writes them into anon's settings file before anon starts again, so a
// restarted anon never runs without them).
function create({ store, exits, ctrl, routerName = async () => null, log = () => {}, now = () => Date.now(), onMap = () => {} }) {
  // Read on first use, not when the module loads: the data key is only set once the backend has read it. A file that can't be read
  // is never taken for "no rules": nothing is changed or sent until it can be (the window shows the error).
  let rules = null, loadError = null;
  function load() {
    if (rules) return true;
    try { const v = store.getRouting(); rules = Array.isArray(v) ? v.filter((r) => r && typeof r.id === 'string' && Array.isArray(r.sites)) : []; loadError = null; return true; }
    catch (e) { loadError = (e && (e.code || e.message)) || 'unreadable'; log('[routing] could not read the rules: ' + loadError); return false; }
  }
  let lastApplied = null, dots = true, dotsSeen = false, lastPairs = null;          // dotsSeen: anon has accepted the trailing-dot names
  const save = () => store.setRouting(rules);
  const pub = (r) => ({ id: r.id, name: r.name, sites: r.sites, exit: r.exit, on: r.on, relay: r.relay ? { nick: r.relay.nick || null, cc: r.relay.cc || null, since: r.relay.since } : null, error: r.error || null });
  const tellMap = () => { const p = mapPairs(rules, dots && dotsSeen);          // into the settings file only once anon took them here: a refusal there would stop anon starting
     const k = JSON.stringify(p); if (k !== lastPairs) { lastPairs = k; try { onMap(p); } catch {} } };

  // Everything that reads or changes the rules runs one at a time, so a relay picked for a rule's old country can never be written
  // onto it after the country changed, and an older command can't reach anon after a newer one.
  let chain = Promise.resolve();
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  // One exit relay of the rule's country or region, not `avoid` when there is another. null when it offers none right now,
  // undefined when the network isn't ready.
  async function pick(r, avoid) {
    let fps = [];
    try { fps = await exits.exitsFor(r.exit); } catch { return undefined; }
    if (!fps.length) return null;
    const pool = fps.length > 1 && avoid ? fps.filter((f) => f !== avoid) : fps;
    const fp = pool[crypto.randomInt(pool.length)];
    return { fp, cc: await exits.countryOf(fp).catch(() => null), nick: await routerName(fp).catch(() => null), since: now() };
  }
  async function send(force) {
    tellMap();
    let cmd = mapCommand(rules, dots);
    if (!force && cmd === lastApplied) return;
    let raw = await ctrl(cmd);
    if (dots && /^552 /m.test(String(raw || '')) && cmd.startsWith('SETCONF')) {
      // anon refused names ending in a dot: send the rules without them rather than none at all
      dots = false; log('[routing] anon refused the trailing-dot names; rules set without them');
      tellMap(); cmd = mapCommand(rules, false); raw = await ctrl(cmd);
    }
    if (!confOk(raw)) { log('[routing] anon refused the routing rules'); throw Object.assign(new Error('anon refused the routing rules'), { code: 'ctrl_failed' }); }
    lastApplied = cmd;
    if (dots && !dotsSeen && cmd.includes('. *.')) { dotsSeen = true; tellMap(); }
  }
  // Every enabled rule has a relay its country still offers; then MapAddress is set (only when it changed, unless forced).
  async function applyNow(force = false) {
    if (!load()) throw Object.assign(new Error('rules unreadable'), { code: 'unreadable' });
    let changed = false;
    for (const r of rules) {
      if (!r.on) { if (r.relay || r.error) { r.relay = null; r.error = null; changed = true; } continue; }
      let fps;
      try { fps = await exits.exitsFor(r.exit); } catch { continue; }          // not ready: the saved relay stays (or no relay: fails)
      if (r.relay && fps.includes(r.relay.fp)) { if (r.error) { r.error = null; changed = true; } continue; }
      const exit = r.exit;
      const p = await pick(r, r.relay && r.relay.fp);
      if (p === undefined || r.exit !== exit || !r.on || !rules.includes(r)) continue;
      r.relay = p; r.error = p ? null : 'no-exits'; changed = true;
    }
    if (changed) save();
    await send(force);
  }
  // A change: saved, then sent to anon. `applied` says whether anon has it now (if not, the backend keeps trying and the window says so).
  const commit = async () => { save(); try { await applyNow(); return true; } catch { return false; } };
  const unreadable = () => ({ error: 'unreadable' });
  const find = (id) => rules.find((r) => r.id === id);
  return {
    list: () => (load() ? { rules: rules.map(pub), max: { rules: MAX_RULES, sites: MAX_SITES }, applied: lastApplied !== null && lastApplied === mapCommand(rules, dots) } : { error: 'unreadable', rules: [] }),
    add: (input) => serial(async () => {
      if (!load()) return unreadable();
      if (rules.length >= MAX_RULES) return { error: 'too-many-rules' };
      const c = check(input || {}, rules);
      if (c.error) return c;
      const r = { id: crypto.randomBytes(6).toString('hex'), ...c.rule, relay: null };
      rules.push(r);
      const applied = await commit();
      return { rule: pub(r), applied };
    }),
    update: (id, input) => serial(async () => {
      if (!load()) return unreadable();
      const r = find(id); if (!r) return { error: 'not-found' };
      const c = check({ name: r.name, sites: r.sites, exit: r.exit, on: r.on, ...(input || {}) }, rules.filter((o) => o !== r));
      if (c.error) return c;
      const exitChanged = c.rule.exit !== r.exit;
      Object.assign(r, c.rule);
      if (exitChanged) { r.relay = null; r.error = null; }
      const applied = await commit();
      return { rule: pub(r), applied };
    }),
    remove: (id) => serial(async () => {
      if (!load()) return unreadable();
      const i = rules.findIndex((r) => r.id === id); if (i < 0) return { error: 'not-found' };
      rules.splice(i, 1);
      const applied = await commit();
      return { ok: true, applied };
    }),
    changeExit: (id) => serial(async () => {
      if (!load()) return unreadable();
      const r = find(id); if (!r) return { error: 'not-found' };
      if (!r.on) return { error: 'off' };
      const p = await pick(r, r.relay && r.relay.fp);
      if (p === undefined) return { error: 'not-ready' };
      if (!p) return { error: 'no-exits' };
      r.relay = p; r.error = null;
      const applied = await commit();
      return { rule: pub(r), applied };
    }),
    apply: (force = false) => serial(() => applyNow(force)),
    // The network program started again: what it had is gone, so the next apply sends everything.
    reset: () => { lastApplied = null; },
    // The mappings as they stand (saved relays; no relay → fails), without the network: for start.js before anon starts.
    pairs: () => (load() ? mapPairs(rules, dots && dotsSeen) : null),
    _rules: () => rules,
  };
}

module.exports = { create, check, normSite, mapCommand, mapPairs, confOk, overlaps, NO_RELAY, MAX_RULES, MAX_SITES };
