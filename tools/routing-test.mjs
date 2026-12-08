// Routing rules (lib/routing.js): what a site may be, overlaps and limits, the MapAddress lines sent to anon, a relay that leaves the
// network, a country with no exit (fail closed), Change exit, and nothing but names and a fingerprint ever reaching the control port.
// Usage: node tools/routing-test.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../lib/routing.js');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); } };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const FP = (n) => n.toString(16).toUpperCase().padStart(2, '0').repeat(20);
const NO = '0'.repeat(40);

console.log('sites');
eq('typed forms → the name', ['https://www.Example.com/path?q=1', '*.example.com', 'example.com:443', 'user@shop.example.co.uk', 'Example.COM.'].map((s) => R.normSite(s).site),
  ['www.example.com', 'example.com', 'example.com', 'shop.example.co.uk', 'example.com']);
eq('international names become their xn-- form', R.normSite('bücher.example').site, 'xn--bcher-kva.example');
eq('IP addresses refused', ['1.2.3.4', '[::1]', '2001:db8::1'].map((s) => R.normSite(s).error), ['ip-site', 'ip-site', 'invalid-site']);
eq('.anyone, .onion, .exit, .local refused', ['x'.repeat(56) + '.anyone', 'abc.onion', 'a.b.exit', 'printer.local'].map((s) => R.normSite(s).error), ['special-site', 'special-site', 'special-site', 'special-site']);
eq('one label, odd characters, quotes, spaces, line breaks refused', ['localhost', 'ex_ample.com', 'a"b.com', 'a b.com', 'a\nb.com', 'a\\b.com', '-x.com'].map((s) => R.normSite(s).error),
  ['invalid-site', 'invalid-site', 'invalid-site', 'invalid-site', 'invalid-site', 'invalid-site', 'invalid-site']);
ok('example.com and cdn.example.com overlap; example.com and myexample.com don\'t', R.overlaps('example.com', 'cdn.example.com') && !R.overlaps('example.com', 'myexample.com'));

console.log('rules');
eq('a good rule', R.check({ name: ' Streaming ', sites: 'example-tv.com\ncdn.example-tv.net\nwww.example-tv.com', exit: 'de' }, []).rule,
  { name: 'Streaming', sites: ['example-tv.com', 'cdn.example-tv.net'], exit: 'DE', on: true });
eq('no name / no sites / unknown exit', [R.check({ sites: 'a.com', exit: 'DE' }, []).error, R.check({ name: 'x', sites: ' ', exit: 'DE' }, []).error, R.check({ name: 'x', sites: 'a.com', exit: 'Germany' }, []).error],
  ['invalid-name', 'no-sites', 'unknown-exit']);
eq('a region is a valid exit', R.check({ name: 'x', sites: 'a.com', exit: 'r-eu' }, []).rule.exit, 'R-EU');
eq('the bad site is named', R.check({ name: 'x', sites: 'a.com\n10.0.0.1', exit: 'DE' }, []), { error: 'ip-site', site: '10.0.0.1' });
eq('more than 20 sites refused', R.check({ name: 'x', sites: Array.from({ length: 21 }, (_, i) => `s${i}.com`), exit: 'DE' }, []).error, 'too-many-sites');
eq('a site already in another rule (or covered by it) refused, naming the rule', R.check({ name: 'B', sites: 'cdn.example.com', exit: 'CH' }, [{ name: 'A', sites: ['example.com'] }]),
  { error: 'overlap', site: 'cdn.example.com', rule: 'A' });

console.log('MapAddress');
eq('one line per site, the site and its subdomains, to the relay', R.mapCommand([{ on: true, sites: ['example.com', 'b.org'], relay: { fp: FP(1) } }]),
  `SETCONF MapAddress="*.example.com *.example.com.${FP(1)}.exit" MapAddress="*.b.org *.b.org.${FP(1)}.exit"`);
eq('a rule switched off: not mapped; none left: reset', R.mapCommand([{ on: false, sites: ['a.com'], relay: { fp: FP(1) } }]), 'RESETCONF MapAddress');
eq('an enabled rule without a relay: mapped to a relay that doesn\'t exist (fails, never another country)', R.mapCommand([{ on: true, sites: ['a.com'], relay: null }]),
  `SETCONF MapAddress="*.a.com *.a.com.${NO}.exit"`);
eq('a bad fingerprint or a site that isn\'t clean never reaches anon', R.mapCommand([{ on: true, sites: ['a.com', 'x" ExitNodes="y', 'b.com\r\nSIGNAL HALT'], relay: { fp: 'abc" X' } }]),
  `SETCONF MapAddress="*.a.com *.a.com.${NO}.exit"`);

console.log('the service');
const mk = (offer) => {
  let saved = []; const sent = [];
  const store = { getRouting: () => saved, setRouting: (v) => { saved = JSON.parse(JSON.stringify(v)); } };
  const exits = { exitsFor: async (c) => { if (offer.notReady) throw Object.assign(new Error('x'), { code: 'not_ready' }); return offer[c] || []; },
    countryOf: async (fp) => Object.keys(offer).find((k) => /^[A-Z]{2}$/.test(k) && (offer[k] || []).includes(fp)) || null };
  const ctrl = async (cmd) => { sent.push(cmd); if (offer.down) throw new Error('ECONNREFUSED'); if (offer.refuse) return '250 OK\r\n552 Unrecognized option\r\n'; if (offer.noDots && cmd.includes('. *.')) return '250 OK\r\n552 Invalid MapAddress\r\n'; return '250 OK\r\n250 OK\r\n250 closing connection\r\n'; };
  const maps = [];
  const svc = R.create({ store, exits, ctrl, routerName: async (fp) => 'relay' + fp.slice(0, 2), now: () => 1000, onMap: (p) => maps.push(p) });
  return { svc, sent, saved: () => saved, offer, store, maps };
};
{
  const t = mk({ DE: [FP(1), FP(2)], CH: [FP(3)], 'R-EU': [FP(1), FP(2), FP(3)] });
  const a = await t.svc.add({ name: 'Streaming', sites: 'example-tv.com', exit: 'DE' });
  ok('added: a German relay pinned, its name and country shown, MapAddress set', [FP(1), FP(2)].includes(t.svc._rules()[0].relay.fp) && a.rule.relay.cc === 'DE' && /^relay/.test(a.rule.relay.nick) &&
    t.sent.at(-1).startsWith('SETCONF MapAddress="*.example-tv.com *.example-tv.com.'), [a, t.sent]);
  ok('…the fingerprint is not shown to the window', !JSON.stringify(t.svc.list()).includes(t.svc._rules()[0].relay.fp));
  ok('…kept (sealed store)', t.saved().length === 1 && t.saved()[0].sites[0] === 'example-tv.com');
  const before = t.sent.length; await t.svc.apply();
  ok('nothing changed: nothing sent again', t.sent.length === before);
  const id = a.rule.id, first = t.svc._rules()[0].relay.fp;
  const c = await t.svc.changeExit(id);
  ok('Change exit: another German relay', c.rule && t.svc._rules()[0].relay.fp !== first && [FP(1), FP(2)].includes(t.svc._rules()[0].relay.fp));
  t.offer.DE = [FP(2) === t.svc._rules()[0].relay.fp ? FP(1) : FP(2)];
  await t.svc.apply();
  ok('the pinned relay left the network: replaced by one the country still offers', t.svc._rules()[0].relay.fp === t.offer.DE[0] && t.sent.at(-1).includes(t.offer.DE[0]));
  t.offer.DE = [];
  await t.svc.apply();
  ok('the country offers no exit now: its sites fail (mapped to no relay), and the rule says so', t.sent.at(-1).includes(NO + '.exit') && t.svc.list().rules[0].error === 'no-exits');
  t.offer.DE = [FP(1)];
  await t.svc.apply();
  ok('…and recovers when it does again', t.sent.at(-1).includes(FP(1) + '.exit') && !t.svc.list().rules[0].error);
  await t.svc.update(id, { on: false });
  ok('switched off: not mapped (reset), relay forgotten', t.sent.at(-1) === 'RESETCONF MapAddress' && t.svc.list().rules[0].relay === null);
  eq('Change exit on a rule that is off', await t.svc.changeExit(id), { error: 'off' });
  await t.svc.update(id, { on: true, exit: 'CH' });
  ok('on again with another country: a Swiss relay', t.svc._rules()[0].relay.fp === FP(3));
  const b = await t.svc.add({ name: 'Other', sites: 'www.example-tv.com', exit: 'R-EU' });
  eq('a second rule can\'t take a site of the first', b, { error: 'overlap', site: 'www.example-tv.com', rule: 'Streaming' });
  await t.svc.add({ name: 'Shops', sites: 'shop.example', exit: 'R-EU' });
  ok('two rules: both mapped (each also with a final dot)', (t.sent.at(-1).match(/MapAddress=/g) || []).length === 4 && t.sent.at(-1).includes('MapAddress="*.shop.example. *.shop.example.'));
  await t.svc.update(id, { sites: 'example-tv.com\nshop.example' }).then((r) => ok('editing a rule can\'t take another rule\'s site either', r.error === 'overlap'));
  await t.svc.remove(id); await t.svc.remove(t.svc._rules()[0].id);
  ok('removed: reset', t.sent.at(-1) === 'RESETCONF MapAddress' && t.svc.list().rules.length === 0);
  eq('unknown rule', await t.svc.remove('nope'), { error: 'not-found' });
}
{
  const t = mk({ DE: [FP(1)] });
  for (let i = 0; i < 50; i++) await t.svc.add({ name: 'r' + i, sites: `s${i}.example`, exit: 'DE' });
  eq('more than 50 rules refused', await t.svc.add({ name: 'x', sites: 'x.example', exit: 'DE' }), { error: 'too-many-rules' });
}
{
  const t = mk({ notReady: true });
  const a = await t.svc.add({ name: 'x', sites: 'a.example', exit: 'DE' });
  ok('added while the network is starting: kept, its sites fail until a relay is picked', a.rule && a.rule.relay === null && t.sent.at(-1).includes(NO));
  delete t.offer.notReady; t.offer.DE = [FP(5)];
  await t.svc.apply();
  ok('…then picked', t.sent.at(-1).includes(FP(5)));
  // a restart: the saved relay is used at once, before the network is ready again
  const saved = t.saved();
  const t2 = mk({ notReady: true }); t2.store.setRouting(saved);
  const svc2 = R.create({ store: t2.store, exits: { exitsFor: async () => { throw new Error('not ready'); }, countryOf: async () => null }, ctrl: async (c) => { t2.sent.push(c); return '250 OK\n250 OK\n'; } });
  await svc2.apply(true);
  ok('after a restart the saved relay is mapped again', t2.sent.at(-1).includes(FP(5)));
}
{
  const t = mk({ DE: [FP(1)], refuse: true });
  await t.svc.add({ name: 'x', sites: 'a.example', exit: 'DE' });
  let threw = false; try { await t.svc.apply(true); } catch { threw = true; }
  ok('anon refusing the setting is an error (retried by the backend), not silence', threw);
}

console.log('audit (wip-5)');
{
  // the rules can't be read (no data key yet, or a damaged file): never taken for "no rules"
  let key = false; let saved = [{ id: 'a1', name: 'A', sites: ['a.example'], exit: 'DE', on: true, relay: { fp: FP(1) } }]; const sent = [];
  const store = { getRouting: () => { if (!key) throw Object.assign(new Error('x'), { code: 'NO_KEY' }); return saved; }, setRouting: (v) => { saved = v; } };
  const svc = R.create({ store, exits: { exitsFor: async () => [FP(1)], countryOf: async () => 'DE' }, ctrl: async (c) => { sent.push(c); return '250 OK\n250 OK\n'; } });
  eq('unreadable: adding refused, nothing written', [(await svc.add({ name: 'B', sites: 'b.example', exit: 'DE' })).error, saved.length], ['unreadable', 1]);
  let threw = false; try { await svc.apply(true); } catch { threw = true; }
  ok('…nothing sent to anon (no reset), the window told', threw && sent.length === 0 && svc.list().error === 'unreadable');
  key = true;
  await svc.apply();
  ok('…once readable (the key set later, as at start-up): the saved rule mapped', sent.at(-1).includes('*.a.example *.a.example.' + FP(1)));
}
{
  // after anon restarts, reset() makes the next apply send again, even with nothing changed
  const t = mk({ DE: [FP(1)] });
  await t.svc.add({ name: 'x', sites: 'a.example', exit: 'DE' });
  const n = t.sent.length; await t.svc.apply(); const quiet = t.sent.length === n;
  t.svc.reset(); await t.svc.apply();
  ok('restart: reset() → sent again', quiet && t.sent.length === n + 1);
  t.offer.down = true;
  t.svc.reset();
  let threw = false; try { await t.svc.apply(true); } catch { threw = true; }
  delete t.offer.down; const m = t.sent.length; await t.svc.apply();
  ok('…after a restart, a failed forced apply doesn\'t stop the next (unforced) one', threw && t.sent.length === m + 1);
}
{
  // saving says whether anon has the rules
  const t = mk({ DE: [FP(1)], down: true });
  const a = await t.svc.add({ name: 'x', sites: 'a.example', exit: 'DE' });
  delete t.offer.down;
  const b = await t.svc.update(a.rule.id, { name: 'y' });
  eq('applied: false when anon can\'t be reached, true once it can', [a.applied, b.applied, t.svc.list().applied], [false, true, true]);
}
{
  // country changed while a relay is being picked for the old one
  let release; const gate = new Promise((r) => { release = r; });
  const t = mk({ DE: [FP(1)], US: [FP(9)] });
  const a = await t.svc.add({ name: 'x', sites: 'a.example', exit: 'DE' });
  t.svc._rules()[0].relay = null;
  const realFor = (c) => (c === 'DE' ? [FP(1)] : [FP(9)]);
  let first = true;
  t.svc._rules(); // eslint quiet
  const exits = { exitsFor: async (c) => { if (c === 'DE' && first) { first = false; await gate; } return realFor(c); }, countryOf: async (fp) => (fp === FP(1) ? 'DE' : 'US') };
  let saved = JSON.parse(JSON.stringify(t.saved())); const sent = [];
  const svc = R.create({ store: { getRouting: () => saved, setRouting: (v) => { saved = JSON.parse(JSON.stringify(v)); } }, exits, ctrl: async (c) => { sent.push(c); return '250 OK\n250 OK\n'; } });
  saved[0].relay = null;
  const p1 = svc.apply();
  const p2 = svc.update(a.rule.id, { exit: 'US' });
  await new Promise((r) => setTimeout(r, 20)); release();
  await p1; await p2;
  ok('a relay picked for the old country is never written onto the new one', svc._rules()[0].exit === 'US' && svc._rules()[0].relay.fp === FP(9) && sent.at(-1).includes(FP(9)), [svc._rules()[0], sent]);
}
{
  const t = mk({ DE: [FP(1)], refuse: false });
  // only the AUTHENTICATE answered: not success
  const svc = R.create({ store: { getRouting: () => [], setRouting() {} }, exits: { exitsFor: async () => [FP(1)], countryOf: async () => 'DE' }, ctrl: async () => '250 OK\r\n' });
  const r = await svc.add({ name: 'x', sites: 'a.example', exit: 'DE' });
  ok('a reply with only the AUTHENTICATE 250 OK is not success', r.applied === false);
  void t;
}
{
  const t = mk({ DE: [FP(1)], noDots: true });
  const r = await t.svc.add({ name: 'x', sites: 'a.example', exit: 'DE' });
  ok('anon refusing the final-dot names: the rules are set without them', r.applied === true && !t.sent.at(-1).includes('. *.') && t.sent.at(-1).includes('*.a.example *.a.example.'));
  ok('…and start.js is never given names anon refused', t.maps.every((p) => p.every(([f]) => !f.endsWith('.'))));
  const u = mk({ DE: [FP(1)] });
  await u.svc.add({ name: 'x', sites: 'a.example', exit: 'DE' });
  ok('anon taking them: start.js gets them too', u.maps.at(-1).some(([f]) => f === '*.a.example.') && u.maps.at(-1).every(([, to]) => /^\*\.a\.example\.[0-9A-F]{40}\.exit$/.test(to)));
}
eq('a long international name over 200 characters once converted refused', R.normSite('ü'.repeat(60) + '.' + 'b'.repeat(60) + '.' + 'c'.repeat(60) + '.com').error, 'invalid-site');
{
  const t0 = Date.now();
  eq('20,000 sites refused at once', R.check({ name: 'x', sites: Array.from({ length: 20000 }, (_, i) => `s${i}.com`), exit: 'DE' }, []).error, 'too-many-sites');
  ok('…quickly', Date.now() - t0 < 200);
}
eq('"on" must be true or false', R.check({ name: 'x', sites: 'a.com', exit: 'DE', on: 'false' }, []).error, 'invalid-on');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
