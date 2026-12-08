'use strict';
// Open at startup, start minimised and the tray (1.1.1): the preferences and the Linux autostart file, kept apart from main.js so
// they can be tested without Electron.
//
// The preferences live in <data folder>/desktop.json, plain JSON: main.js needs them before anything is unlocked (whether to show
// the window, whether to make the tray icon), and they hold nothing secret.

const fs = require('fs');
const path = require('path');

const FILE = 'desktop.json';
// Keeping running in the tray is on by default where a tray icon is always visible (Windows, macOS). Not on Linux: plain GNOME
// hides tray icons unless the AppIndicator extension is installed, and closing the window would then seem to make AnonChat vanish.
const defaults = (platform) => ({ openAtLogin: false, startMinimised: false, keepInTray: platform !== 'linux', trayUnread: false });
const KEYS = ['openAtLogin', 'startMinimised', 'keepInTray', 'trayUnread'];

function sanitize(o, platform) {
  const d = defaults(platform), src = o && typeof o === 'object' ? o : {};
  const out = {};
  for (const k of KEYS) out[k] = typeof src[k] === 'boolean' ? src[k] : d[k];
  return out;
}
function load(dir, platform) {
  try { return sanitize(JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')), platform); }
  catch { return sanitize(null, platform); }
}
function save(dir, prefs, platform) {
  const clean = sanitize(prefs, platform);
  const f = path.join(dir, FILE), tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, f);
  return clean;
}
// Only these keys, only true or false: anything else in a request from the window is dropped.
function patch(prefs, change, platform) {
  const next = { ...prefs };
  if (change && typeof change === 'object') for (const k of KEYS) if (typeof change[k] === 'boolean') next[k] = change[k];
  return sanitize(next, platform);
}

// ---- Linux: the XDG autostart file (~/.config/autostart/anonchat.desktop), read by GNOME, KDE, XFCE, Cinnamon, MATE and others.
const AUTOSTART_NAME = 'anonchat.desktop';
function autostartFile(env, home) {
  const base = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
  return path.join(base, 'autostart', AUTOSTART_NAME);
}
// One argument of an Exec line, as the Desktop Entry spec asks. The value is first read as a string (\\ is one backslash), then as an
// Exec line, where inside double quotes " ` $ \ are escaped with a backslash: so each of those becomes two backslashes and the
// character. A line break would end the entry, and % (a field code) makes GLib refuse the line even escaped: both are refused, so
// the start is never silently broken or turned into something else.
function execArg(a) {
  const s = String(a);
  if (/[\r\n\0%]/.test(s)) throw new Error('bad path');
  if (/^[A-Za-z0-9_\-./:+=,@]+$/.test(s)) return s;
  return '"' + s.replace(/\\/g, '\\\\\\\\').replace(/(["`$])/g, '\\\\$1') + '"';
}
// What to start: this program (and, from source, the app folder). Never a path from the environment: an APPIMAGE variable is passed
// on to everything an AppImage starts, so it could name another program (AnonChat ships no AppImage).
function launchCommand({ execPath, appPath, packaged }) {
  return packaged ? [execPath, '--at-login'] : [execPath, appPath, '--at-login'];
}
function desktopEntry(cmd) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=AnonChat',
    'Comment=Start AnonChat when you log in',
    'Exec=' + cmd.map(execArg).join(' '),
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    'NoDisplay=true',
    '',
  ].join('\n');
}
// Written to a new file with a random name (never through a link someone left there), then moved into place.
function setLinuxAutostart(on, { env, home, cmd }) {
  const f = autostartFile(env, home);
  if (!on) { try { fs.unlinkSync(f); } catch (e) { if (e.code !== 'ENOENT') throw e; } return f; }
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  const tmp = path.join(path.dirname(f), `.anonchat-${require('crypto').randomBytes(6).toString('hex')}.tmp`);
  const fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), 0o644);
  try { fs.writeSync(fd, desktopEntry(cmd)); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, f);
  return f;
}
// At a start with Open at startup on: the file as it is now. null when it is gone (removed in the desktop's own startup settings).
function readLinuxAutostart({ env, home }) {
  try { return fs.readFileSync(autostartFile(env, home), 'utf8'); } catch { return null; }
}

module.exports = { FILE, KEYS, defaults, sanitize, load, save, patch, autostartFile, execArg, launchCommand, desktopEntry, setLinuxAutostart, readLinuxAutostart };
