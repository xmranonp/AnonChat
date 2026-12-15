// Typed .anyone addresses are checked the way anon 0.4.11.0 checks them (lib/anyoneaddr.js): anon's own test addresses, the backend's
// answers for Add contact and for a mailbox peer (at once, with the reason, nothing fetched), and the tests' made-up addresses passing
// only outside the installed app. Run: node tools/address-check-test.mjs   (the backend part needs `npm install`)
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { generateKeyPairSync } from 'node:crypto';
import net from 'node:net';

const APP = process.argv[2] || join(fileURLToPath(new URL('.', import.meta.url)), '..');
const require = createRequire(import.meta.url);
const A = require(join(APP, 'lib/anyoneaddr.js'));
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? '  ✓ ' : '  ✗ ') + name + (cond ? '' : '  [' + detail + ']')); };
const realKey = () => generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(12);

console.log('1. The check, against anon’s own test addresses (src/test/test_hs_common.c)');
{
  const pk = Buffer.from('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a', 'hex');
  ok('anon’s test key gives anon’s test address', A.fromKey(pk) === '25njqamcweflpvkl73j4szahhihoc4xt3ktcgjnpaingr5yhkenctcid.anyone', A.fromKey(pk));
  ok('…which passes', A.problem('25njqamcweflpvkl73j4szahhihoc4xt3ktcgjnpaingr5yhkenctcid.anyone') === null);
  ok('anon’s two addresses with a wrong checksum: “checksum”', A.problem('l5satjgud6gucryazcyvyvhuxhr74u6ygigiuyixe3a6ysis67ororad.anyone') === 'checksum'
    && A.problem('btojiu7nu5y5iwut64eufevogqdw4wmqzugnoluw232r4t3ecsfv37ad.anyone') === 'checksum');
  ok('too short, too long, no .anyone, not base32: “shape”', ['blah.anyone', 'p3xnclpu4mu22dwaurjtsybyqk4xfjmcfz6z62yl24uwmhjatiwnlnadb.anyone',
    '25njqamcweflpvkl73j4szahhihoc4xt3ktcgjnpaingr5yhkenctcid', '????????????????????????????????????????????????????????.anyone', ''].every((a) => A.problem(a) === 'shape'));
  ok('the same key as version 4, with its checksum right: “version”', A.problem(A.fromKey(pk, 4)) === 'version');
  const small = Buffer.from('26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05', 'hex');          // a point of order 8
  const ident = Buffer.alloc(32); ident[0] = 1;
  const notOnCurve = Buffer.alloc(32); notOnCurve[0] = 2;
  ok('a small-order key, the identity, a key off the curve: “key”', [small, ident, notOnCurve].every((k) => A.problem(A.fromKey(k)) === 'key'),
    [small, ident, notOnCurve].map((k) => A.problem(A.fromKey(k))).join());
  // anon's own keys with a small-order part (orders 8l, 4l, 2l), one off the curve, and its good key (src/test/test_crypto.c)
  const torsion = ['300ef2e64e588e1df55b48e4da0416ffb64cc85d5b00af6463d5cc6c2b1c185e', 'f43e3a046db8749164c6e69b193f1e942c7452e7d888736f40b98093d814d5e7',
    'c9fff3af0471c28e33e98c2043e44f779d0427b1e37c521a6bddc011ed1869af', 'e19c65de75c68cf3b7643ea732ba9eb1a3d20d6d57ba223c2ece1df66feb5af0'];
  ok('anon’s keys with a small-order part, and one off the curve: “key”', torsion.every((h) => A.problem(A.fromKey(Buffer.from(h, 'hex'))) === 'key'),
    torsion.map((h) => A.problem(A.fromKey(Buffer.from(h, 'hex')))).join());
  ok('…and anon’s good key passes', A.problem(A.fromKey(Buffer.from('4ba2e44760dff4c559ef3c38768c1c14a8a54740c782c8d70803e9d6e3ad8794', 'hex'))) === null);
  let bad = 0; for (let i = 0; i < 300; i++) if (A.problem(A.fromKey(realKey()))) bad++;
  ok('300 real keys: all pass', bad === 0, bad);
  const good = A.fromKey(realKey());
  let caught = 0; for (let i = 0; i < 56; i++) { const c = good[i] === 'a' ? 'b' : 'a'; if (A.problem(good.slice(0, i) + c + good.slice(i + 1))) caught++; }
  ok('one character changed, anywhere: caught every time', caught === 56, caught);
  const t0 = performance.now(); for (let i = 0; i < 50; i++) A.problem(good);
  ok('fast (under 20 ms an address)', (performance.now() - t0) / 50 < 20, ((performance.now() - t0) / 50).toFixed(1) + ' ms');
}

const ME = 'a'.repeat(56) + '.anyone', TOKEN = 'c'.repeat(64);
function node(pub, uiPort, extra = {}) {
  const d = mkdtempSync(join(tmpdir(), 'addr-')); mkdirSync(d + '/anon/anon_service', { recursive: true }); mkdirSync(d + '/data');
  writeFileSync(d + '/anon/anon_service/hostname', ME + '\n');
  return spawn('node', [join(APP, 'server.js')], { cwd: APP, stdio: 'ignore', env: { ...process.env, PUBLIC_PORT: String(pub), UI_PORT: String(uiPort),
    DATA_DIR: d + '/data', ANON_DIR: d + '/anon', ANONCHAT_UI_TOKEN: TOKEN, ANON_CTRL_PORT: '1', PEERS: '{}', NODE_ENV: '', ...extra } });
}
const ui = (port) => (p, m = 'GET', body) => fetch(`http://127.0.0.1:${port}` + p, { method: m, headers: { 'X-AnonChat-Token': TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const up = async (call) => { for (let i = 0; i < 200; i++) { try { await call('/api/version'); return; } catch { await new Promise((r) => setTimeout(r, 150)); } } };

// A SOCKS port that counts the connections it is asked for: a refused address must never reach the network.
let connects = 0;
const socks = net.createServer((c) => { connects++; c.destroy(); }).listen(0, '127.0.0.1');
await new Promise((r) => socks.once('listening', r));
const SOCKS = { SOCKS: 'socks5h://127.0.0.1:' + socks.address().port };

const good = A.fromKey(realKey());
const typo = good.slice(0, 20) + (good[20] === 'q' ? 'p' : 'q') + good.slice(21);
const v4 = A.fromKey(realKey(), 4);
const cases = [['a typo', typo, 'checksum'], ['too short', good.slice(0, 40) + '.anyone', 'shape'], ['version 4', v4, 'version'], ['a small-order key', A.fromKey(Buffer.from('26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05', 'hex')), 'key']];

console.log('2. The installed app (NODE_ENV=production): Add contact and a mailbox peer');
{
  const srv = node(6432, 6431, { NODE_ENV: 'production', ...SOCKS }), call = ui(6431);
  try {
    await up(call);
    for (const [name, addr, why] of cases) {
      const t0 = Date.now(); const r = await call('/api/contacts', 'POST', { petname: 'Sam', address: addr });
      ok(`Add contact, ${name}: refused at once with “${why}”`, r.status === 400 && r.body?.error === 'bad_address' && r.body?.why === why && Date.now() - t0 < 3000, JSON.stringify(r));
    }
    const caps = await call('/api/contacts', 'POST', { petname: 'Sam', address: '  ' + typo.toUpperCase() + '  ' });
    ok('…written in capitals with spaces around, it is still checked (and refused)', caps.body?.why === 'checksum', JSON.stringify(caps));
    const made = await call('/api/contacts', 'POST', { petname: 'Sam', address: 'f'.repeat(56) + '.anyone' });
    ok('the tests’ made-up address (one letter 56 times) is refused here', made.body?.why === 'checksum', JSON.stringify(made));
    for (const [name, addr, why] of cases) {
      const r = await call('/api/swarm/join', 'POST', { address: addr, invite: '0'.repeat(32) });
      const s = await call('/api/swarm/switch', 'POST', { from: 'p'.repeat(56) + '.anyone', address: addr, invite: '0'.repeat(32) });
      ok(`mailbox peer (join and switch), ${name}: refused with “${why}”`, r.status === 400 && r.body?.error === 'bad-address' && r.body?.why === why && s.body?.why === why, JSON.stringify([r, s]));
    }
    ok('none of these reached the network', connects === 0, connects);
    const real = await call('/api/contacts', 'POST', { petname: 'Sam', address: good });
    ok('a good address goes on to the network (and fails here: there is none)', real.status === 502 && connects > 0, JSON.stringify(real) + ' ' + connects);
  } finally { srv.kill(); }
}

console.log('3. Outside the installed app (the tests)');
{
  const srv = node(6442, 6441, SOCKS), call = ui(6441);
  try {
    await up(call);
    const made = await call('/api/contacts', 'POST', { petname: 'Sam', address: 'f'.repeat(56) + '.anyone' });
    ok('a made-up address (one letter 56 times) is not refused for its address', made.body?.error !== 'bad_address', JSON.stringify(made));
    const t = await call('/api/contacts', 'POST', { petname: 'Sam', address: typo });
    ok('a typo is still refused', t.body?.why === 'checksum', JSON.stringify(t));
    const mixed = await call('/api/contacts', 'POST', { petname: 'Sam', address: 'f'.repeat(55) + 'g.anyone' });
    ok('…and so is anything else that isn’t one letter 56 times', mixed.body?.why === 'checksum', JSON.stringify(mixed));
  } finally { srv.kill(); socks.close(); }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
