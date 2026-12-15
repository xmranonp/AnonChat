// Open at startup, start minimised and the tray (1.1.1), with the REAL desktop/main.js: each case runs in its own Node process with
// tools/fake-electron.cjs standing in for Electron and a real backend (tools/fake-anon.mjs as the network program), staged the way
// prepare-resources.sh lays the app out. Linux paths (the XDG autostart file); Windows and macOS login items are checked through the
// calls main.js makes. Also the pure helpers in desktop/startup.js.
// Usage: node tools/desktop-tray-test.mjs
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SELF = fileURLToPath(import.meta.url);
let pass = 0, fail = 0;
// The staging uses a shell script for anon, a symlinked node and POSIX paths: Linux only. The app's Windows and macOS login items are
// covered on Linux through the calls main.js makes; the Windows and macOS builds are tried by hand.
if (process.platform !== 'linux' && process.argv[2] !== 'child') { console.log('skipped on this OS (Linux only)\n0 passed, 0 failed'); process.exit(0); }
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); } };

// ---------------------------------------------------------------- one case, in a child process
if (process.argv[2] === 'child') {
  const scenario = process.argv[3];
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'anonchat-tray-'));
  const res = path.join(T, 'res'), appDir = path.join(res, 'app'), rt = path.join(res, 'runtime');
  fs.mkdirSync(rt, { recursive: true }); fs.mkdirSync(appDir, { recursive: true });
  for (const x of ['server.js', 'start.js', 'package.json', 'lib', 'public', 'tools']) fs.cpSync(path.join(ROOT, x), path.join(appDir, x), { recursive: true });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(appDir, 'node_modules'));
  fs.symlinkSync(process.execPath, path.join(rt, 'node'));
  fs.writeFileSync(path.join(rt, 'anon'), `#!/bin/sh\nexec "${process.execPath}" "${appDir}/tools/fake-anon.mjs" "$@"\n`, { mode: 0o755 });
  process.env.HOME = path.join(T, 'home'); process.env.XDG_DATA_HOME = path.join(T, 'xdg'); delete process.env.XDG_CONFIG_HOME;
  fs.mkdirSync(process.env.HOME, { recursive: true });
  process.resourcesPath = res;
  process.env.FAKE_PACKAGED = '1';
  delete process.env.WAYLAND_DISPLAY; delete process.env.XDG_SESSION_TYPE; delete process.env.APPIMAGE;
  const dataRoot = path.join(process.env.XDG_DATA_HOME, 'anonchat');
  const pre = { 'login-hidden-tray': { openAtLogin: true, startMinimised: true, keepInTray: true },
                'login-hidden-notray': { openAtLogin: true, startMinimised: true, keepInTray: false },
                'login-shown': { openAtLogin: true, startMinimised: false, keepInTray: true },
                'normal-start': { openAtLogin: true, startMinimised: true, keepInTray: true },
                'login-hidden-fail': { openAtLogin: true, startMinimised: true, keepInTray: false },
                'autostart-removed': { openAtLogin: true },
                'autostart-moved': { openAtLogin: true },
                'token-early': { keepInTray: true } }[scenario];
  if (pre) { fs.mkdirSync(dataRoot, { recursive: true }); fs.writeFileSync(path.join(dataRoot, 'desktop.json'), JSON.stringify(pre)); }
  if (scenario.startsWith('login-')) process.argv.push('--at-login');
  const autostartPath = path.join(process.env.HOME, '.config', 'autostart', 'anonchat.desktop');
  if (scenario.startsWith('login-')) { fs.mkdirSync(path.dirname(autostartPath), { recursive: true }); fs.writeFileSync(autostartPath, 'x'); }
  if (scenario === 'autostart-moved') { fs.mkdirSync(path.dirname(autostartPath), { recursive: true }); fs.writeFileSync(autostartPath, '[Desktop Entry]\nExec=/old/place/anonchat --at-login\n'); }
  // the network program fails at once: the start screen must show it, even when starting minimised
  if (scenario === 'login-hidden-fail') fs.writeFileSync(path.join(rt, 'anon'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  // something else holds the UI port at first: the tray must not send it the launch token (F-7)
  const early = [];
  if (scenario === 'token-early') {
    const srv = require('http').createServer((q, s) => { early.push(q.headers['x-anonchat-token'] || null); s.end('{"ready":true}'); });
    await new Promise((r) => srv.listen(47821, '127.0.0.1', r));
    // it stays there: the backend never starts (its own check refuses the port), and over 22 s the tray asks at least twice if it would
    setTimeout(() => { srv.close(); console.log('RESULT ' + JSON.stringify({ early, trays: globalThis.__fake.trays.length })); process.exit(0); }, 22000);
  }
  const Module = require('module');
  const FAKE = path.join(ROOT, 'tools', 'fake-electron.cjs');
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) { return req === 'electron' ? FAKE : orig.call(this, req, ...rest); };
  require(path.join(ROOT, 'desktop', 'main.js'));
  const fake = globalThis.__fake;
  const out = {};
  const autostart = path.join(process.env.HOME, '.config', 'autostart', 'anonchat.desktop');
  const t0 = Date.now();
  if (scenario === 'login-hidden-fail') {
    const tm = setInterval(() => {
      const splash = fake.windows[0];
      const err = splash && splash.webContents.sent.find((x) => x[0] === 'backend-error' || x[0] === 'backend-timeout');
      if (!err && Date.now() - t0 < 60000) return;
      clearInterval(tm);
      console.log('RESULT ' + JSON.stringify({ splashDid: splash ? splash.did : [], err: err && err[0] }));
      process.exit(0);
    }, 300);
  }
  const timer = scenario === 'login-hidden-fail' || scenario === 'token-early' ? null : setInterval(async () => {
    const main = fake.windows.find((w) => w.url && w.url.startsWith('http://127.0.0.1:'));
    if (!main && Date.now() - t0 < 60000) return;
    clearInterval(timer);
    if (!main) { console.log(JSON.stringify({ error: 'main window never opened' })); process.exit(1); }
    await new Promise((r) => setTimeout(r, 100));
    const splash = fake.windows[0];
    const evt = { sender: main.webContents };
    const get = () => fake.ipcHandle.desktop_prefs(evt);
    const set = (c) => fake.ipcHandle.desktop_prefs_set(evt, c);
    const tray = () => fake.trays.filter((t) => !t.destroyed);
    out.splashDid = splash.did; out.mainDid = [...main.did]; out.trays = tray().length; out.autostart = fs.existsSync(autostart);
    out.autostartText = out.autostart ? fs.readFileSync(autostart, 'utf8') : '';
    out.early = early;
    try { out.prefsNow = JSON.parse(fs.readFileSync(path.join(dataRoot, 'desktop.json'), 'utf8')); } catch { out.prefsNow = null; }
    if (scenario === 'linux') {
      out.initial = await get();
      out.closeNoTray = main.tryClose();
      out.fromSplash = await fake.ipcHandle.desktop_prefs_set({ sender: splash.webContents }, { openAtLogin: true });
      out.setOpen = await set({ openAtLogin: true });
      out.autostartAfterOn = fs.existsSync(autostart) ? fs.readFileSync(autostart, 'utf8') : null;
      out.autostartMode = fs.existsSync(autostart) ? (fs.statSync(autostart).mode & 0o777).toString(8) : null;
      out.setTray = await set({ keepInTray: true, trayUnread: 'yes', bogus: true, __proto__: { x: 1 } });
      out.traysAfter = tray().length;
      const tr = tray()[0];
      out.trayTip = tr && tr.tip; out.trayImg = tr && tr.img.path;
      out.menu = tr && tr.menu.template.map((i) => i.label || i.type);
      main.did.length = 0;
      out.close1 = main.tryClose(); out.close1Did = [...main.did]; out.notices1 = fake.notices.length;
      main.tryClose(); out.notices2 = fake.notices.length;
      fake.ipcOn.set_unread_count(evt, 3); out.imgUnreadOff = tr.img.path;
      await set({ trayUnread: true });
      fake.ipcOn.set_unread_count(evt, 3); out.imgUnread = tr.img.path;
      fake.ipcOn.set_unread_count(evt, 0); out.imgRead = tr.img.path;
      main.did.length = 0; fake.app = require('electron').app;
      require('electron').app.emit('second-instance', {}, ['anonchat', '--at-login']); out.secondAtLogin = [...main.did];
      require('electron').app.emit('second-instance', {}, ['anonchat']); out.secondPlain = [...main.did];
      fake.ipcOn.ui_language(evt, { lang: 'es', strings: { 'tray.open': 'Abrir AnonChat', 'tray.quit': 'Salir de AnonChat', 'tray.connected': 'Conectado', 'tray.connecting': 'Conectando…' } });
      out.menuEs = tr.menu.template.map((i) => i.label || i.type);
      // the app's theme, for the splash (1.1.1): only from the main window, only light or dark; the splash is opened with it
      const themeFile = path.join(dataRoot, 'ui-theme'), readTheme = () => { try { return fs.readFileSync(themeFile, 'utf8'); } catch { return null; } };
      out.splashQuery = splash.fileOpts || null;
      fake.ipcOn.ui_theme({ sender: splash.webContents }, 'light'); out.themeFromSplash = readTheme();
      fake.ipcOn.ui_theme(evt, 'purple'); out.themeBad = readTheme();
      fake.ipcOn.ui_theme(evt, 'light'); out.themeLight = readTheme();
      out.prefsFile = JSON.parse(fs.readFileSync(path.join(dataRoot, 'desktop.json'), 'utf8'));
      out.setOff = await set({ openAtLogin: false, keepInTray: false });
      out.autostartAfterOff = fs.existsSync(autostart); out.traysAfterOff = tray().length;
      main.did.length = 0; out.closeAfterOff = main.tryClose();
      // and quitting while in the tray really quits
      await set({ keepInTray: true });
      require('electron').app.emit('before-quit', { preventDefault() {} });
      out.closeWhileQuitting = main.tryClose();
    }
    console.log('RESULT ' + JSON.stringify(out));
    process.exit(0);
  }, 300);
} else {
  // ---------------------------------------------------------------- the pure helpers
  console.log('desktop/startup.js');
  const S = require(path.join(ROOT, 'desktop', 'startup.js'));
  ok('defaults: tray on for Windows and macOS, off for Linux; the rest off',
    JSON.stringify([S.defaults('win32'), S.defaults('darwin'), S.defaults('linux')]) === JSON.stringify([
      { openAtLogin: false, startMinimised: false, keepInTray: true, trayUnread: false },
      { openAtLogin: false, startMinimised: false, keepInTray: true, trayUnread: false },
      { openAtLogin: false, startMinimised: false, keepInTray: false, trayUnread: false }]));
  ok('only known keys, only true or false', JSON.stringify(S.patch(S.defaults('linux'), { openAtLogin: true, keepInTray: 'yes', evil: true }, 'linux')) ===
    JSON.stringify({ openAtLogin: true, startMinimised: false, keepInTray: false, trayUnread: false }));
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'anonchat-startup-'));
  ok('a missing or broken file: the defaults', JSON.stringify(S.load(d, 'win32')) === JSON.stringify(S.defaults('win32')));
  fs.writeFileSync(path.join(d, 'desktop.json'), '{not json'); ok('…a broken one too', S.load(d, 'linux').keepInTray === false);
  S.save(d, { openAtLogin: true, keepInTray: true }, 'linux');
  ok('saved and read back', S.load(d, 'linux').openAtLogin === true && S.load(d, 'linux').keepInTray === true);
  ok('autostart file under XDG_CONFIG_HOME when set (absolute), else ~/.config',
    S.autostartFile({ XDG_CONFIG_HOME: '/x/cfg' }, '/home/a') === '/x/cfg/autostart/anonchat.desktop' &&
    S.autostartFile({ XDG_CONFIG_HOME: 'relative' }, '/home/a') === '/home/a/.config/autostart/anonchat.desktop' &&
    S.autostartFile({}, '/home/a') === '/home/a/.config/autostart/anonchat.desktop');
  ok('Exec quoting: plain paths as they are, spaces quoted',
    S.execArg('/opt/AnonChat/anonchat') === '/opt/AnonChat/anonchat' && S.execArg('/home/a b/anonchat') === '"/home/a b/anonchat"');
  let threw = 0; for (const bad of ['/x\nExec=evil', '/x\r', '/x/100%u', '/x\0']) { try { S.execArg(bad); } catch { threw++; } }
  ok('…a line break, a NUL or a % is refused (a new line in the file; GLib refuses a %)', threw === 4);
  // the real check: what a desktop starts from the line (GLib's gio, as GNOME does), for awkward paths
  const gio = spawnSync('gio', ['help'], { encoding: 'utf8' }).status === 0;
  if (!gio) ok('gio not installed: Exec lines not checked with GLib (skipped)', true);
  else {
    const names = ['plain', 'with space', 'dq"x', 'dollar$HOME', 'back`t`', 'bs\\x', "quote'x", 'semi;amp&', 'hash#star*'];
    let good = 0; const bad = [];
    for (const n of names) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anonchat-exec-')), sub = path.join(dir, n); fs.mkdirSync(sub);
      const exe = path.join(sub, 'anonchat'), outF = path.join(dir, 'out.txt');
      fs.writeFileSync(exe, `#!/bin/sh\nprintf "%s\\n" "RAN:$0" "$@" > '${outF}'\n`, { mode: 0o755 });
      fs.writeFileSync(path.join(dir, 'a.desktop'), S.desktopEntry([exe, '--at-login']));
      spawnSync('gio', ['launch', path.join(dir, 'a.desktop')], { encoding: 'utf8', timeout: 5000 });
      for (let i = 0; i < 30 && !fs.existsSync(outF); i++) spawnSync('sleep', ['0.1']);
      let got = null; try { got = fs.readFileSync(outF, 'utf8').trim().split('\n'); } catch {}
      if (JSON.stringify(got) === JSON.stringify(['RAN:' + exe, '--at-login'])) good++; else bad.push(n);
      fs.rmSync(dir, { recursive: true, force: true });
    }
    ok(`GLib starts exactly this program with --at-login, for ${names.length} awkward paths (quotes, $, backticks, backslashes, spaces)`, good === names.length, bad);
  }
  ok('this program (never a path from the environment); the app folder when not packaged',
    JSON.stringify(S.launchCommand({ env: { APPIMAGE: '/home/a/Other.AppImage' }, execPath: '/opt/AnonChat/anonchat', packaged: true })) === JSON.stringify(['/opt/AnonChat/anonchat', '--at-login']) &&
    JSON.stringify(S.launchCommand({ execPath: '/e', appPath: '/src/desktop', packaged: false })) === JSON.stringify(['/e', '/src/desktop', '--at-login']));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'anonchat-home-'));
  const f = S.setLinuxAutostart(true, { env: {}, home, cmd: ['/opt/AnonChat/anonchat', '--at-login'] });
  const txt = fs.readFileSync(f, 'utf8');
  ok('autostart file written: one Exec line, the login flag, hidden from menus', /^\[Desktop Entry\]\n/.test(txt) && txt.includes('\nExec=/opt/AnonChat/anonchat --at-login\n') &&
    txt.includes('\nNoDisplay=true\n') && (txt.match(/^Exec=/gm) || []).length === 1);
  S.setLinuxAutostart(false, { env: {}, home, cmd: [] });
  ok('…and removed', !fs.existsSync(f));
  S.setLinuxAutostart(false, { env: {}, home, cmd: [] });
  ok('…removing it twice is fine', !fs.existsSync(f));

  // ---------------------------------------------------------------- the real main.js
  const run = (s) => {
    const r = spawnSync(process.execPath, [SELF, 'child', s], { encoding: 'utf8', timeout: 120000 });
    const line = (r.stdout || '').split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) { console.log((r.stdout || '').slice(-1500), (r.stderr || '').slice(-1500)); return null; }
    return JSON.parse(line.slice(7));
  };
  console.log('desktop/main.js (Linux)');
  const L = run('linux');
  if (!L) ok('the linux case ran', false);
  else {
    ok('Linux defaults: no tray icon, closing the window closes it (as before)', L.trays === 0 && L.initial.prefs.keepInTray === false && L.closeNoTray === true);
    ok('only the main window may change these settings', L.fromSplash === null);
    ok('Open at startup on: the autostart file, starting this program with --at-login', L.setOpen.prefs.openAtLogin === true && /\nExec=\S+ --at-login\n/.test(L.autostartAfterOn || ''), L.autostartAfterOn);
    ok('…readable, not writable by others', L.autostartMode === '644', L.autostartMode);
    ok('Keep running in the tray on: one tray icon, tooltip AnonChat; junk in the request ignored', L.traysAfter === 1 && L.trayTip === 'AnonChat' &&
      L.setTray.prefs.keepInTray === true && L.setTray.prefs.trayUnread === false && !('bogus' in L.setTray.prefs), L.setTray);
    ok('…the full-colour icon at the Linux size', /tray-24\.png$/.test(L.trayImg || ''), L.trayImg);
    ok('…the menu: Open, the state, Quit (no names, no messages)', L.menu.length === 5 && L.menu[0] === 'Open AnonChat' && L.menu[4] === 'Quit AnonChat' &&
      /Connect|Offline/.test(L.menu[2]), L.menu);
    ok('closing the window now hides it instead', L.close1 === false && L.close1Did.includes('hide') && !L.close1Did.includes('closed'));
    ok('…and says so once, not every time', L.notices1 === 1 && L.notices2 === 1);
    ok('unread: no dot unless "Show unread in the tray" is on', /tray-24\.png$/.test(L.imgUnreadOff));
    ok('…then a dot while there are unread messages, gone when read', /tray-unread-24\.png$/.test(L.imgUnread) && /tray-24\.png$/.test(L.imgRead));
    ok('a start by the login while running changes nothing; any other start brings the window back',
      L.secondAtLogin.length === 0 && L.secondPlain.includes('show'), [L.secondAtLogin, L.secondPlain]);
    ok('the tray menu follows the language', L.menuEs[0] === 'Abrir AnonChat' && L.menuEs[4] === 'Salir de AnonChat', L.menuEs);
    ok('the splash is opened with the app\'s theme (dark before one was chosen)', L.splashQuery && L.splashQuery.query && L.splashQuery.query.theme === 'dark', L.splashQuery);
    ok('the theme is kept for the splash: only from the main window, only light or dark', L.themeFromSplash === null && L.themeBad === null && L.themeLight === 'light', [L.themeFromSplash, L.themeBad, L.themeLight]);
    ok('kept in desktop.json', L.prefsFile.openAtLogin === true && L.prefsFile.keepInTray === true && L.prefsFile.trayUnread === true);
    ok('both off: autostart file removed, tray icon gone, closing closes again', L.autostartAfterOff === false && L.traysAfterOff === 0 && L.closeAfterOff === true);
    ok('quitting while in the tray really closes the window', L.closeWhileQuitting === true);
  }
  console.log('desktop/main.js: started by the login');
  const H1 = run('login-hidden-tray');
  ok('start minimised with the tray: no start screen, no window, the tray icon; the login item renewed',
    H1 && !H1.splashDid.includes('show') && !H1.mainDid.includes('show') && !H1.mainDid.includes('showInactive') && H1.trays === 1 && H1.autostart, H1 && [H1.splashDid, H1.mainDid, H1.trays, H1.autostart]);
  const H2 = run('login-hidden-notray');
  ok('start minimised without the tray: minimised in the taskbar', H2 && H2.mainDid.includes('showInactive') && H2.mainDid.includes('minimize') && !H2.mainDid.includes('show'), H2 && H2.mainDid);
  const H3 = run('login-shown');
  ok('started by the login without "Start minimised": shown', H3 && H3.mainDid.includes('show'), H3 && H3.mainDid);
  const H5 = run('login-hidden-fail');
  ok('started minimised and the network program fails: the start screen comes up with the error', H5 && H5.err && H5.splashDid.includes('show'), H5);
  console.log('desktop/main.js: the autostart file and the launch token');
  const A1 = run('autostart-removed');
  ok('autostart file removed in the desktop\'s own settings: not recreated, and the setting turns off', A1 && !A1.autostart && A1.prefsNow.openAtLogin === false, A1 && [A1.autostart, A1.prefsNow]);
  const A2 = run('autostart-moved');
  ok('an autostart file pointing at an old place: rewritten for this copy of the app', A2 && A2.autostart && !A2.autostartText.includes('/old/place') && /\nExec=\S+ --at-login\n/.test(A2.autostartText), A2 && A2.autostartText);
  const T1 = run('token-early');
  ok('another program on the UI port before the backend: the tray (there) never sends it the launch token', T1 && T1.trays === 1 && T1.early.every((x) => !x), T1);
  const H4 = run('normal-start');
  ok('"Start minimised" only applies to starts by the login: opened by hand, it is shown', H4 && H4.mainDid.includes('show') && H4.splashDid.includes('show'), H4 && [H4.splashDid, H4.mainDid]);
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
