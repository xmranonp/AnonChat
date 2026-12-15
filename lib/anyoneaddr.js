'use strict';
// Checks a .anyone address the way the anon network program does (hs_address_is_valid in anon 0.4.11.0), so a wrong address is
// turned down at once with the reason, instead of after a long wait for an address that can never be reached.
//
// An address is base32(PUBKEY || CHECKSUM || VERSION): a 32-byte ed25519 key, 2 bytes of SHA3-256(".anyone checksum" || PUBKEY ||
// VERSION), and the version, 3. Checked, in anon's order:
//   'shape'    — not 56 base32 characters followed by .anyone
//   'checksum' — the checksum doesn't match: a mistyped or cut address
//   'version'  — a version other than 3: the same key spelled another way (anon 0.4.11.0 refuses these)
//   'key'      — the key is not a valid ed25519 point, or has a small-order part: also the same key spelled another way
// One difference, on the safe side: anon's point decoding takes y modulo p, so it also takes three spellings of the identity point that
// this refuses ('key'). No real key is spelled like that.
const crypto = require('crypto');

const SHAPE = /^[a-z2-7]{56}\.anyone$/;
const B32 = 'abcdefghijklmnopqrstuvwxyz234567';

function base32Decode(s) {
  const out = Buffer.alloc(Math.floor(s.length * 5 / 8));
  let bits = 0, acc = 0, i = 0;
  for (const ch of s) {
    acc = ((acc << 5) | B32.indexOf(ch)) & 0xfff; bits += 5;
    if (bits >= 8) { bits -= 8; out[i++] = (acc >> bits) & 0xff; }
  }
  return out;
}

// ---- ed25519 point check: decode, then l·P must be the identity (ed25519_validate_pubkey) ----
const P = 2n ** 255n - 19n;
const L = 2n ** 252n + 27742317777372353535851937790883648493n;
const D = (-121665n * inv(121666n)) % P;
const SQRT_M1 = pow(2n, (P - 1n) / 4n);
function mod(a) { const r = a % P; return r < 0n ? r + P : r; }
function pow(b, e) { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = r * b % P; b = b * b % P; e >>= 1n; } return r; }
function inv(a) { return pow(a, P - 2n); }

function decodePoint(bytes) {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  const sign = bytes[31] >> 7;
  if (y >= P) return null;
  const u = mod(y * y - 1n), v = mod(D * y * y + 1n);
  let x = mod(u * pow(v, 3n) * pow(u * pow(v, 7n), (P - 5n) / 8n));
  const vx2 = mod(v * x * x);
  if (vx2 !== u) { if (vx2 === mod(-u)) x = mod(x * SQRT_M1); else return null; }
  if (x === 0n && sign === 1) return null;
  if (Number(x & 1n) !== sign) x = mod(-x);
  return [x, y, 1n, mod(x * y)];                                  // extended coordinates
}
function add([X1, Y1, Z1, T1], [X2, Y2, Z2, T2]) {
  const A = mod((Y1 - X1) * (Y2 - X2)), B = mod((Y1 + X1) * (Y2 + X2)), C = mod(2n * D * T1 * T2), Dd = mod(2n * Z1 * Z2);
  const E = B - A, F = Dd - C, G = Dd + C, H = B + A;
  return [mod(E * F), mod(G * H), mod(F * G), mod(E * H)];
}
function isIdentity([X, Y, Z]) { return mod(X) === 0n && mod(Y - Z) === 0n; }
function validPoint(bytes) {
  const pt = decodePoint(bytes);
  if (!pt || isIdentity(pt)) return false;
  let r = [0n, 1n, 1n, 0n], q = pt, k = L;
  while (k > 0n) { if (k & 1n) r = add(r, q); q = add(q, q); k >>= 1n; }
  return isIdentity(r);
}

// Returns null when the address is good, or the reason it isn't.
function problem(address) {
  const a = String(address || '');
  if (!SHAPE.test(a)) return 'shape';
  const raw = base32Decode(a.slice(0, 56));
  const pub = raw.subarray(0, 32), sum = raw.subarray(32, 34), version = raw[34];
  const want = crypto.createHash('sha3-256').update(Buffer.concat([Buffer.from('.anyone checksum'), pub, Buffer.from([version])])).digest();
  if (want[0] !== sum[0] || want[1] !== sum[1]) return 'checksum';
  if (version !== 3) return 'version';
  if (!validPoint(pub)) return 'key';
  return null;
}

// The address for an ed25519 public key (32 bytes); for tests.
function fromKey(pub, version = 3) {
  const sum = crypto.createHash('sha3-256').update(Buffer.concat([Buffer.from('.anyone checksum'), pub, Buffer.from([version])])).digest();
  const raw = Buffer.concat([pub, sum.subarray(0, 2), Buffer.from([version])]);
  let bits = 0, acc = 0, s = '';
  for (const b of raw) { acc = ((acc << 8) | b) & 0xfff; bits += 8; while (bits >= 5) { bits -= 5; s += B32[(acc >> bits) & 31]; } }
  return s + '.anyone';
}

module.exports = { problem, fromKey };

// What the app checks where a person types an address (Add contact, a mailbox peer). Outside the installed app (NODE_ENV=production,
// set by start.js), the tests' made-up addresses, one letter 56 times, pass: they stand for real nodes there.
function refusal(address) {
  const a = String(address || '');
  if (process.env.NODE_ENV !== 'production' && /^([a-z2-7])\1{55}\.anyone$/.test(a)) return null;
  return problem(a);
}

module.exports.refusal = refusal;
