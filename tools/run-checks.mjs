// Runs every project check: syntax, crypto interop, i18n parity, CSS balance and the unit tests.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, unlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const pass = m => console.log('  \x1b[32m✓\x1b[0m ' + m);
const fail = m => { failures++; console.log('  \x1b[31m✗ ' + m + '\x1b[0m'); };

console.log('\n1. Syntax');
const cjs = ['server.js', 'start.js', 'desktop/main.js', 'desktop/keystore.js', 'desktop/filename.js', 'desktop/debug-guard.js', 'desktop/backend-check.js', 'desktop/preload.js',
             'desktop/preload-splash.js', ...readdirSync(join(root, 'lib'))
               .filter(f => f.endsWith('.js')).map(f => 'lib/' + f)];
for (const f of cjs) {
  try { execFileSync('node', ['--check', join(root, f)], { stdio: 'pipe' }); pass(f); }
  catch (e) { fail(f + ' — ' + (e.stderr?.toString().split('\n')[0] || e.message)); }
}
const esmDir = mkdtempSync(join(tmpdir(), 'syn-'));
for (const f of readdirSync(join(root, 'public')).filter(f => f.endsWith('.js'))) {
  const tmp = join(esmDir, f + '.mjs');
  writeFileSync(tmp, readFileSync(join(root, 'public', f)));
  try { execFileSync('node', ['--check', tmp], { stdio: 'pipe' }); pass('public/' + f); }
  catch (e) { fail('public/' + f + ' — ' + (e.stderr?.toString().split('\n')[0] || e.message)); }
}

console.log('\n2. Crypto interop (Double Ratchet + X3DH)');
try {
  const out = execFileSync('node', [join(root, 'tools/crypto-interop-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`interop ${m[1]}/${m[1]}`) : fail('interop: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('interop threw — ' + (e.stdout?.toString().match(/\d+ passed, \d+ failed/) || e.message)); }

console.log('\n3. i18n parity');
try {
  const s = readFileSync(join(root, 'public/i18n.js'), 'utf8').replace(/\r\n/g, '\n');       // a Windows checkout may have CRLF line ends
  const a = s.indexOf('const STRINGS = ') + 'const STRINGS = '.length;
  const b = s.indexOf('\n};\n', a) + 2;
  const T = new Function('return ' + s.slice(a, b))();
  const langs = Object.keys(T);
  const en = Object.keys(T.en);
  const ph = (v) => [...new Set(String(v).match(/\{\w+\}/g) || [])].sort().join(',');
  const problems = [];
  for (const l of langs) {
    const keys = Object.keys(T[l]);
    const missing = en.filter((k) => !(k in T[l])), extra = keys.filter((k) => !(k in T.en));
    if (missing.length) problems.push(`${l}: missing ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}`);
    if (extra.length) problems.push(`${l}: extra ${extra.slice(0, 3).join(', ')}`);
    for (const k of en) if (k in T[l] && ph(T[l][k]) !== ph(T.en[k])) problems.push(`${l}: placeholders differ in ${k}`);
  }
  problems.length
    ? fail('i18n: ' + problems.slice(0, 4).join(' | '))
    : pass(`all ${langs.length} languages (${langs.join(', ')}) have the same ${en.length} keys and placeholders`);
} catch (e) { fail('i18n check threw — ' + e.message); }

// The start screen (desktop/splash/index.html) has its own small table: same languages, keys and placeholders.
try {
  const s = readFileSync(join(root, 'desktop/splash/index.html'), 'utf8');
  const a = s.indexOf('const T = {') + 'const T = '.length, b = s.indexOf('\n  };', a) + 4;
  const T = new Function('return ' + s.slice(a, b))();
  const keys = Object.keys(T.en), ph = (v) => (String(v).match(/\{\w+\}/g) || []).sort().join(',');
  const bad = [];
  for (const [l, tab] of Object.entries(T)) for (const k of keys) {
    if (!(k in tab)) bad.push(`${l}: missing ${k}`); else if (ph(tab[k]) !== ph(T.en[k])) bad.push(`${l}: placeholders differ in ${k}`);
  }
  bad.length ? fail('start screen i18n: ' + bad.slice(0, 4).join(' | ')) : pass(`start screen: ${Object.keys(T).length} languages with the same ${keys.length} keys`);
} catch (e) { fail('start screen i18n check threw — ' + e.message); }

console.log('\n4. CSS brace balance');
try {
  const css = readFileSync(join(root, 'public/styles.css'), 'utf8');
  const o = (css.match(/{/g) || []).length, c = (css.match(/}/g) || []).length;
  o === c ? pass(`balanced (${o}/${c})`) : fail(`UNBALANCED (${o}/${c})`);
} catch (e) { fail('css check threw — ' + e.message); }

console.log('\n5. Update checker');
try {
  const out = execFileSync('node', [join(root, 'tools/updater-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`updater ${m[1]}/${m[1]}`) : fail('updater: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('updater threw — ' + (e.stdout?.toString().match(/FAIL .*/g)?.[0] || e.message)); }

console.log('\n6. Network lock');
try {
  const out = execFileSync('node', [join(root, 'tools/netlock-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`netlock ${m[1]}/${m[1]}`) : fail('netlock: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('netlock threw — ' + (e.stdout?.toString().match(/FAIL .*/g)?.[0] || e.message)); }

console.log('\n7. Process shutdown');
try {
  const out = execFileSync('node', [join(root, 'tools/proctree-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(out.includes('skipped') ? 'proctree (skipped on this OS)' : `proctree ${m[1]}/${m[1]}`) : fail('proctree: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('proctree threw — ' + (e.stdout?.toString().match(/FAIL .*/g)?.[0] || e.message)); }

console.log('\n8. Exit country & ports');
try {
  const out = execFileSync('node', [join(root, 'tools/network-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`network ${m[1]}/${m[1]}`) : fail('network: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('network threw — ' + (e.stdout?.toString().match(/FAIL .*/g)?.[0] || e.message)); }

console.log('\n9. Country flags');
try {
  const codes = Object.keys(JSON.parse(readFileSync(join(root, 'lib/country-centroids.json'), 'utf8'))).filter((k) => /^[A-Z]{2}$/.test(k));
  const missing = codes.filter((k) => { try { readFileSync(join(root, 'public/flags', k + '.png')); return false; } catch { return true; } });
  missing.length ? fail('flags missing for: ' + missing.join(' ')) : pass(`flag image for all ${codes.length} countries`);
} catch (e) { fail('flag check threw - ' + e.message); }

console.log('\n10. Emoji set');
try {
  const tmp = join(tmpdir(), `anonchat-emoji-${process.pid}.mjs`);
  writeFileSync(tmp, readFileSync(join(root, 'public/emoji-data.js')));
  const { EMOJI_CATEGORIES, EMOJI_TONES, REACTION_PRESETS, EMOJI_IDS, emojiToCodepoint, emojiSrc } = await import(pathToFileURL(tmp).href);
  unlinkSync(tmp);
  const all = [...EMOJI_CATEGORIES.flatMap((c) => c.emojis), ...Object.values(EMOJI_TONES).flat()];
  const problems = [];
  if (new Set(all).size !== all.length) problems.push('an emoji is listed twice');
  const empty = EMOJI_CATEGORIES.filter((c) => !c.emojis.length).map((c) => c.id); if (empty.length) problems.push('empty category ' + empty.join(' '));
  const noImage = all.filter((e) => !existsSync(join(root, 'public', emojiSrc(e).split('?')[0]))); if (noImage.length) problems.push(`no image for ${noImage.length}: ` + noImage.slice(0, 4).join(' '));
  const used = new Set(all.filter((e) => emojiSrc(e).startsWith('emoji/')).map((e) => emojiToCodepoint(e).toUpperCase()));
  const stray = readdirSync(join(root, 'public/emoji')).map((f) => f.replace(/\.png$/i, '').toUpperCase()).filter((id) => !used.has(id)); if (stray.length) problems.push('image not in the set: ' + stray.slice(0, 4).join(' '));
  const usedFlags = new Set(all.filter((e) => emojiSrc(e).startsWith('flags/')).map((e) => emojiSrc(e).split('?')[0].slice(6)));
  const strayFlags = readdirSync(join(root, 'public/flags')).filter((f) => !usedFlags.has(f)); if (strayFlags.length) problems.push('flag image not in the picker: ' + strayFlags.slice(0, 4).join(' '));
  const flat = new Set(EMOJI_CATEGORIES.flatMap((c) => c.emojis));
  const outside = REACTION_PRESETS.filter((e) => !flat.has(e)); if (outside.length) problems.push('reaction not in the set: ' + outside.join(' '));
  const badIcon = EMOJI_CATEGORIES.filter((c) => !c.emojis.includes(c.icon)).map((c) => c.id); if (badIcon.length) problems.push('tab icon not in its category: ' + badIcon.join(' '));
  const badTone = Object.entries(EMOJI_TONES).filter(([b, v]) => !flat.has(b) || v.length !== 5).map(([b]) => b); if (badTone.length) problems.push('skin-tone list is wrong for ' + badTone.slice(0, 4).join(' '));
  const i18n = readFileSync(join(root, 'public/i18n.js'), 'utf8');
  const noLabel = EMOJI_CATEGORIES.filter((c) => !i18n.includes(`'${c.labelKey}'`)).map((c) => c.id); if (noLabel.length) problems.push('no translation for the category ' + noLabel.join(' '));
  if (EMOJI_IDS.size < all.length) problems.push('EMOJI_IDS is missing entries');
  problems.length ? fail('emoji set: ' + problems.join('; ')) : pass(`${flat.size} emoji in ${EMOJI_CATEGORIES.length} categories + ${Object.keys(EMOJI_TONES).length} with skin tones; every one has an image, none left over`);
} catch (e) { fail('emoji check threw - ' + e.message); }

console.log('\n11. Contact circuit');
try {
  const out = execFileSync('node', [join(root, 'tools/circuit-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`circuit ${m[1]}/${m[1]}`) : fail('circuit: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('circuit threw — ' + (e.stdout?.toString().match(/FAIL .*/g)?.[0] || e.message)); }

console.log('\n12. Voice-call crypto');
try {
  const out = execFileSync('node', [join(root, 'tools/call-crypto-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`call crypto ${m[1]}/${m[1]}`) : fail('call crypto: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('call crypto threw — ' + (e.stdout?.toString().match(/FAIL .*/g)?.[0] || e.message.split('\n')[0])); }

console.log('\n13. Voice-call transport (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/call-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`call transport ${m[1]}/${m[1]}`) : fail('call transport: ' + (m ? m[0] : 'no summary'));
} catch (e) {
  const msg = (e.stderr?.toString() || '') + (e.stdout?.toString() || '');
  if (/Cannot find module '(ws|socks-proxy-agent)'/.test(msg)) console.log('  \x1b[33m- skipped: dependencies are not installed (run npm install)\x1b[0m');
  else fail('call transport threw — ' + (msg.match(/FAIL .*/g)?.[0] || e.message.split('\n')[0]));
}

console.log('\n14. Voice calls never leave the Anyone network');
try {
  const out = execFileSync('node', [join(root, 'tools/call-leak-check.mjs')], { stdio: 'pipe' }).toString().trim();
  pass(out);
} catch (e) { fail('clearnet leak check — ' + ((e.stdout?.toString().match(/FAIL .*/g) || [e.message]).join(' | '))); }

console.log('\n15. Contacts cannot be impersonated; message requests (identity-key pin)');
try {
  const out = execFileSync('node', [join(root, 'tools/identity-pin-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`identity pin ${m[1]}/${m[1]}`) : fail('identity pin: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('identity pin — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n16. Group members who aren\u2019t contacts: inbox allowance and key fetching (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/group-allowance-test.mjs')], { stdio: 'pipe', timeout: 240000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`group allowance ${m[1]}/${m[1]}`) : fail('group allowance: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('group allowance — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.stderr?.toString().match(/^\w*Error\b.*$/m)?.[0] || e.message.split('\n')[0]]).join(' | '))); }

console.log('\n17. Saved data: encrypted at rest, never read as empty, planted or swapped files refused, one file per waiting message');
try {
  const out = execFileSync('node', [join(root, 'tools/store-test.mjs')], { stdio: 'pipe', timeout: 240000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`store ${m[1]}/${m[1]}`) : fail('store: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('store — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n18. Inbox limits: proof of work only in a flood, forged addresses ignored, full inbox = retry later (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/inbox-limits-test.mjs')], { stdio: 'pipe', timeout: 240000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`inbox limits ${m[1]}/${m[1]}`) : fail('inbox limits: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('inbox limits — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.stderr?.toString().match(/^\w*Error\b.*$/m)?.[0] || e.message.split('\n')[0]]).join(' | '))); }

console.log('\n19. Data key: OS vault or passphrase, switching without re-keying, damaged keystore never replaced');
try {
  const out = execFileSync('node', [join(root, 'tools/keystore-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`keystore ${m[1]}/${m[1]}`) : fail('keystore: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('keystore — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n20. Message stamps: only real contacts get a contact’s allowance; one-time keys handed out sparingly (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/stamp-test.mjs')], { stdio: 'pipe', timeout: 240000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`stamps and one-time keys ${m[1]}/${m[1]}`) : fail('stamps: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('stamps — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n21. Lockfiles match package.json (root and desktop)');
try {
  const out = execFileSync('node', [join(root, 'tools/lockfile-test.mjs')], { stdio: 'pipe' }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`lockfiles ${m[1]}/${m[1]}`) : fail('lockfiles: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('lockfiles — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n22. Offline queue: every message saved before its first try, kept in order per contact; what each answer does');
try {
  const out = execFileSync('node', [join(root, 'tools/outbox-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`offline queue ${m[1]}/${m[1]}`) : fail('offline queue: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('offline queue — ' + ((e.stdout?.toString().match(/FAIL .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n23. Identity backups: the file format and restoring on a fresh install (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/backup-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`backups ${m[1]}/${m[1]}`) : fail('backups: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('backups — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n24. Error answers never show a stack trace or a file path (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/error-page-test.mjs')], { stdio: 'pipe', timeout: 60000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`error answers ${m[1]}/${m[1]}`) : fail('error answers: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('error answers — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n25. Profile and key data from other nodes is checked before it is stored');
try {
  const out = execFileSync('node', [join(root, 'tools/peerdata-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`peer data ${m[1]}/${m[1]}`) : fail('peer data: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('peer data — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n26. Inbox allowance: stamped contacts and members are never throttled by everyday bursts; strangers still are');
try {
  const out = execFileSync('node', [join(root, 'tools/ratelimit-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`allowance ${m[1]}/${m[1]}`) : fail('allowance: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('allowance — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n27. Message text, letter avatars and message fields: links open what was written, markup stays text, bad fields dropped');
try {
  const out = execFileSync('node', [join(root, 'tools/render-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`rendering ${m[1]}/${m[1]}`) : fail('rendering: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('rendering — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n28. Network status: the network\u2019s own answer counts, a late one doesn\u2019t show "Connecting", anon finds its country files (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/netstatus-test.mjs')], { stdio: 'pipe', timeout: 60000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`network status ${m[1]}/${m[1]}`) : fail('network status: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('network status — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.stderr?.toString().match(/^\w*Error\b.*$/m)?.[0] || e.message.split('\n')[0]]).join(' | '))); }

console.log('\n29. Audit fixes: port held by another program, contacts never added twice, small public requests, proof-of-work cap, unpacker limits, safe file names, separate routes (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/hardening-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`audit fixes ${m[1]}/${m[1]}`) : fail('audit fixes: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('audit fixes — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.stderr?.toString().match(/^\w*Error\b.*$/m)?.[0] || e.message.split('\n')[0]]).join(' | '))); }

console.log('\n30. Why messages wait, in the Status log; introduction points counted from the open circuits (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/deliverylog-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`delivery log ${m[1]}/${m[1]}`) : fail('delivery log: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('delivery log — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.stderr?.toString().match(/^\w*Error\b.*$/m)?.[0] || e.message.split('\n')[0]]).join(' | '))); }

console.log('\n31. Country lookup (libloc reader): longest prefix, IPv4 and IPv6, bad input, damaged or looping databases');
try {
  const out = execFileSync('node', [join(root, 'tools/libloc-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`libloc ${m[1]}/${m[1]}`) : fail('libloc: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('libloc — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n32. Answers from other nodes are never unpacked (no decompressor within a peer\u2019s reach), no redirects, size limit (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/peer-client-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`peer client ${m[1]}/${m[1]}`) : fail('peer client: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('peer client — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.stderr?.toString().match(/^\w*Error\b.*$/m)?.[0] || e.message.split('\n')[0]]).join(' | '))); }

console.log('\n33. "Test connection": where the way to a contact breaks, read from the results (not found, unreachable, refused, clocks apart…)');
try {
  const out = execFileSync('node', [join(root, 'tools/contacttest-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`connection test ${m[1]}/${m[1]}`) : fail('connection test: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('connection test — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n34. Waiting for the network: nothing is sent before 100% and a current relay list; the waits end; ready again after a drop');
try {
  const out = execFileSync('node', [join(root, 'tools/netready-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`network ready ${m[1]}/${m[1]}`) : fail('network ready: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('network ready — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n35. Looking for our own address through the network: when, what it does about a no (clear-out, send again), and that it never makes things worse (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/selftest-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`self-test ${m[1]}/${m[1]}`) : fail('self-test: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('self-test — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n36. The supervisor stops everything when the Anyone network program stops or port 9050 is held by another program (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/supervisor-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`supervisor ${m[1]}/${m[1]}`) : fail('supervisor: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('supervisor — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n37. Browser mode has no cookie: the token travels as a header, other local programs and sites get nothing (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/ui-auth-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`browser-mode access ${m[1]}/${m[1]}`) : fail('browser-mode access: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('browser-mode access — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n38. Photos, videos and audio lose location, camera, time stamps and file names before sending; what cannot be cleaned is not sent');
try {
  const out = execFileSync('node', [join(root, 'tools/media-clean-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`media cleaning ${m[1]}/${m[1]}`) : fail('media cleaning: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('media cleaning — ' + ((e.stdout?.toString().match(/FAIL .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n39. The installed app refuses debugging switches in every spelling and ignores ANONCHAT_DEBUG');
try {
  const out = execFileSync('node', [join(root, 'tools/debug-guard-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`debug guard ${m[1]}/${m[1]}`) : fail('debug guard: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('debug guard — ' + ((e.stdout?.toString().match(/FAIL .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n40. The inbox answers the same whoever a message claims to be from: contact, group member, blocked, or stranger (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/inbox-oracle-test.mjs')], { stdio: 'pipe', timeout: 300000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`inbox answers ${m[1]}/${m[1]}`) : fail('inbox answers: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('inbox answers — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n41. The desktop app sends its token only to a backend that proved itself on the same connection (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/backend-check-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`start-screen check ${m[1]}/${m[1]}`) : fail('start-screen check: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('start-screen check — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n42. Did the computer just wake from sleep? A long gap between two ticks means yes; a short stall or a clock set back does not');
try {
  const out = execFileSync('node', [join(root, 'tools/wakewatch-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`wake detector ${m[1]}/${m[1]}`) : fail('wake detector: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('wake detector — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n43. A contact who stays unreachable and silent: the network’s memory is cleared on a cheap ladder, once for all contacts, never after a hand-built circuit');
try {
  const out = execFileSync('node', [join(root, 'tools/stalewatch-test.mjs')], { stdio: 'pipe', timeout: 30000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`failure clear-out ${m[1]}/${m[1]}`) : fail('failure clear-out: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('failure clear-out — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n44. Waking from sleep with the real backend (frozen for a few seconds): the network wait, one clear-out, no ready before a circuit works (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/wake-test.mjs')], { stdio: 'pipe', timeout: 180000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`wake from sleep ${m[1]}/${m[1]}`) : fail('wake from sleep: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('wake from sleep — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n45. A contact who stays silent while messages to them fail, with the real backend: the first clear-out (sent with the descriptor fetch, first), the ladder, nothing after a hand-built circuit, nothing for a contact who answers busy, the series ends when a message gets through, the installed app ignores the test settings (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/stale-test.mjs')], { stdio: 'pipe', timeout: 240000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`failing contact ${m[1]}/${m[1]}`) : fail('failing contact: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('failing contact — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n46. After a wake, nothing is looked up until the network is ready again: no presence re-check, no contact marked offline for it (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/wake-quiet-test.mjs')], { stdio: 'pipe', timeout: 180000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`quiet after a wake ${m[1]}/${m[1]}`) : fail('quiet after a wake: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('quiet after a wake — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n47. After a wake, with the real backend: a try that failed during the sleep counts for nothing, call signalling answers "not ready" at once, and removing a contact empties their queue (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/after-wake-test.mjs')], { stdio: 'pipe', timeout: 180000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`after a wake ${m[1]}/${m[1]}`) : fail('after a wake: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('after a wake — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n48. One version everywhere: the app version in both package files, both lockfiles and the page; the Node version in .nvmrc and both build scripts; the CI reads .nvmrc');
try {
  const rd = (f) => readFileSync(join(root, f), 'utf8'), probs = [];
  const app = JSON.parse(rd('package.json')).version, desk = JSON.parse(rd('desktop/package.json')).version, lock = JSON.parse(rd('package-lock.json'));
  if (desk !== app) probs.push(`desktop/package.json says ${desk}, package.json ${app}`);
  if (lock.version !== app || lock.packages?.['']?.version !== app) probs.push(`package-lock.json says ${lock.version}/${lock.packages?.['']?.version}`);
  const page = (rd('public/index.html').match(/brand-version">v([\d.]+)</) || [])[1]; if (page !== app) probs.push(`the page says v${page}`);
  const nvm = rd('.nvmrc').trim(), build = (rd('desktop/prepare-resources.sh').match(/NODE_VERSION="\$\{NODE_VERSION:-([\d.]+)\}"/) || [])[1];
  if (nvm !== build) probs.push(`.nvmrc says ${nvm}, prepare-resources.sh ${build}`);
  const win = (rd('desktop/prepare-resources.ps1').match(/\$NodeVersion = if \(\$env:NODE_VERSION\) \{ \$env:NODE_VERSION \} else \{ "([\d.]+)" \}/) || [])[1];
  if (nvm !== win) probs.push(`.nvmrc says ${nvm}, prepare-resources.ps1 (Windows) ${win}`);
  try { const dl = JSON.parse(rd('desktop/package-lock.json')); const dv = dl.packages?.['']?.version ?? dl.version; if (dv !== app) probs.push(`desktop/package-lock.json says ${dv} (run npm install in desktop/)`); } catch { probs.push('desktop/package-lock.json missing or unreadable'); }
  const ci = rd('.github/workflows/ci.yml'); if (/node-version:\s/.test(ci) || !/node-version-file: '\.nvmrc'/.test(ci)) probs.push('the CI does not take its Node version from .nvmrc');
  const el = JSON.parse(rd('desktop/package.json')).devDependencies?.electron || JSON.parse(rd('desktop/package.json')).dependencies?.electron;
  if (!new RegExp(`\\| Electron \\| ${String(el).replace(/[.^~]/g, (c) => c === '.' ? '\\.' : '')} \\|`).test(rd('THIRD-PARTY-LICENSES.md'))) probs.push(`THIRD-PARTY-LICENSES.md does not list Electron ${el}`);
  probs.length ? fail('versions: ' + probs.join('; ')) : pass(`versions: app ${app}, Node ${nvm}, Electron ${el}`);
} catch (e) { fail('versions — ' + e.message); }

console.log('\n49. Our own address stays unfindable and the network program gives up on connections to it: start.js restarts it once and keeps its own limit; one that stops on its own still stops everything (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/restart-test.mjs')], { stdio: 'pipe', timeout: 240000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`restart ${m[1]}/${m[1]}`) : fail('restart: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('restart — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n50. Copies of a message are recognised for 10 days, across a restart; non-canonical base64 is refused (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/dupes-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`copies ${m[1]}/${m[1]}`) : fail('copies: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('copies — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n51. Parked messages: kept apart, outside every allowance, at most 2,000 per sender, 7 days, across a restart; the endpoints (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/parked-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`parked ${m[1]}/${m[1]}`) : fail('parked: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('parked — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n52. The online check runs four contacts at a time (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/presence-test.mjs')], { stdio: 'pipe', timeout: 90000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`online check ${m[1]}/${m[1]}`) : fail('online check: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('online check — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n53. Mailbox drops: the seal against RFC 9180, swarm-vectors.json, a second implementation both ways, and the failure cases (the release gate)');
try {
  const out = execFileSync('node', [join(root, 'tools/swarm-seal-test.mjs')], { stdio: 'pipe', timeout: 60000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`swarm seal ${m[1]}/${m[1]}`) : fail('swarm seal: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('swarm seal — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n54. Talking to a mailbox peer: isolated routes, deadlines, cut answers, every answer checked, new routes and fresh address details after failures (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/swarm-client-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`swarm client ${m[1]}/${m[1]}`) : fail('swarm client: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('swarm client — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n55. Sending to contacts\' mailbox peers: held for the mailbox, every answer, the second copy, sending directly when collection isn\'t working, the outcomes, a restart, the rules under random events (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/swarm-send-test.mjs')], { stdio: 'pipe', timeout: 180000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`swarm send ${m[1]}/${m[1]}`) : fail('swarm send: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('swarm send — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n56. Mailbox sending with the real backend and, with MAILBOX_PEER_DIR, the real peer: held, dropped, collected, ✓; a call invite\'s copy; direct-only stays direct (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/swarm-e2e-test.mjs')], { stdio: 'pipe', timeout: 180000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`swarm end to end ${m[1]}/${m[1]}` + (m[1] === '0' ? ' (MAILBOX_PEER_DIR not set)' : '')) : fail('swarm end to end: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('swarm end to end — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n57. Our own mailbox, with MAILBOX_PEER_DIR against the real peer: joining with an invite, a token per contact, the details frame, live collection and sessions, every ack, a key rotated, a contact removed, leaving (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/swarm-collect-test.mjs')], { stdio: 'pipe', timeout: 300000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`swarm collect ${m[1]}/${m[1]}` + (m[1] === '0' ? ' (MAILBOX_PEER_DIR not set)' : '')) : fail('swarm collect: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('swarm collect — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n58. Both halves, with MAILBOX_PEER_DIR: two real backends and the real peer; Bob joins, Ana writes, Bob collects, ✓; copies, a bad stamp, a missing stamp key, a call\'s copy, leaving (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/swarm-owner-e2e-test.mjs')], { stdio: 'pipe', timeout: 300000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`swarm both halves ${m[1]}/${m[1]}` + (m[1] === '0' ? ' (MAILBOX_PEER_DIR not set)' : '')) : fail('swarm both halves: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('swarm both halves — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n59. Switching, removing and turning off, with MAILBOX_PEER_DIR against two real peers: the old peer drains 8 days (collected, not in contacts\' details), a last collection before any peer is left, a failed switch changes nothing, Turn off, a restore while a peer drains (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/swarm-switch-test.mjs')], { stdio: 'pipe', timeout: 300000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`swarm switch ${m[1]}/${m[1]}` + (m[1] === '0' ? ' (MAILBOX_PEER_DIR not set)' : '')) : fail('swarm switch: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('swarm switch — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n60. Open at startup, start minimised and the tray, with the real desktop/main.js (Electron stood in for): the login item and the Linux autostart file, closing to the tray, quitting from it, the unread dot, starts by the login (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/desktop-tray-test.mjs')], { stdio: 'pipe', timeout: 600000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(out.includes('skipped on this OS') ? 'startup and tray (skipped on this OS)' : `startup and tray ${m[1]}/${m[1]}`) : fail('startup and tray: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('startup and tray — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n61. Routing rules: what a site may be, overlaps and limits, the MapAddress lines sent to anon (nothing but clean names and a fingerprint), a relay that leaves, a country with no exit failing closed, Change exit');
try {
  const out = execFileSync('node', [join(root, 'tools/routing-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`routing rules ${m[1]}/${m[1]}`) : fail('routing rules: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('routing rules — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n62. A typed .anyone address checked as anon 0.4.11.0 checks it: anon\'s own test addresses, a typo, another version, a small-order key; Add contact and a mailbox peer refuse them at once with the reason, nothing sent to the network; the tests\' made-up addresses only outside the installed app (needs `npm install`)');
try {
  const out = execFileSync('node', [join(root, 'tools/address-check-test.mjs')], { stdio: 'pipe', timeout: 120000 }).toString();
  const m = out.match(/(\d+) passed, (\d+) failed/);
  (m && m[2] === '0') ? pass(`address check ${m[1]}/${m[1]}`) : fail('address check: ' + (m ? m[0] : 'no summary'));
} catch (e) { fail('address check — ' + ((e.stdout?.toString().match(/✗ .*/g) || [e.message.split('\n')[0]]).join(' | '))); }

console.log('\n' + (failures === 0 ? '\x1b[32m✅ ALL CHECKS PASSED\x1b[0m' : `\x1b[31m❌ ${failures} CHECK(S) FAILED\x1b[0m`) + '\n');
process.exit(failures === 0 ? 0 : 1);
