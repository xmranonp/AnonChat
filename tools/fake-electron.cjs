// A stand-in for the 'electron' module, so the real desktop/main.js can be loaded and driven by plain Node (tools/desktop-tray-test.mjs):
// it records what main.js does (IPC handlers, windows and what was done to them, the tray, login items, notifications) and lets a test
// call into it. Only what main.js touches is provided. Not part of the app.
'use strict';
const { EventEmitter } = require('events');
const rec = { ipcOn: {}, ipcHandle: {}, windows: [], trays: [], loginItems: [], notices: [], exits: [], menus: [] };
globalThis.__fake = rec;

class WebContents extends EventEmitter {
  constructor(win) { super(); this.win = win; this.sent = []; }
  setWindowOpenHandler(fn) { this.windowOpenHandler = fn; }
  send(ch, payload) { this.sent.push([ch, payload]); }
  isLoading() { return false; }
  setWebRTCIPHandlingPolicy() {}
  openDevTools() {}
}
const app = new EventEmitter();
Object.assign(app, {
  isPackaged: process.env.FAKE_PACKAGED === '1',
  commandLine: { appendSwitch() {}, hasSwitch: () => false },
  setPath() {}, getPath: (n) => (n === 'home' ? process.env.HOME : process.env.HOME), getAppPath: () => '/fake/app',
  requestSingleInstanceLock: () => true, quit() { rec.exits.push('quit'); app.emit('before-quit', { preventDefault() {} }); },
  exit(c) { rec.exits.push('exit ' + c); }, isReady: () => true, whenReady: () => Promise.resolve(), relaunch() {}, setAppUserModelId() {},
  setBadgeCount() {}, dock: null,
  setLoginItemSettings(o) { rec.loginItems.push(o); },
  getLoginItemSettings: () => ({ openAtLogin: false, wasOpenedAtLogin: process.env.FAKE_OPENED_AT_LOGIN === '1' }),
});
class BrowserWindow extends EventEmitter {
  constructor(opts) {
    super(); this.opts = opts; this.webContents = new WebContents(this); this.did = []; this.visible = false; this.minimized = false;
    rec.windows.push(this);
    process.nextTick(() => { app.emit('web-contents-created', {}, this.webContents); this.emit('ready-to-show'); });
  }
  loadURL(u) { this.url = u; } loadFile(f, o) { this.file = f; this.fileOpts = o || null; }
  removeMenu() {}
  show() { this.did.push('show'); this.visible = true; this.minimized = false; }
  showInactive() { this.did.push('showInactive'); this.visible = true; }
  hide() { this.did.push('hide'); this.visible = false; }
  minimize() { this.did.push('minimize'); this.minimized = true; }
  restore() { this.did.push('restore'); this.minimized = false; }
  focus() { this.did.push('focus'); } center() {} setSize() {} setPosition() {} getSize() { return [460, 320]; }
  isVisible() { return this.visible; } isDestroyed() { return false; } isMinimized() { return this.minimized; } isFocused() { return true; }
  // what a user's close does: the 'close' event, which a listener may cancel
  tryClose() { let prevented = false; this.emit('close', { preventDefault: () => { prevented = true; } }); if (!prevented) this.did.push('closed'); return !prevented; }
  close() { this.tryClose(); }
  flashFrame() {} setOverlayIcon() {}
  static getAllWindows() { return rec.windows; }
  static fromWebContents(wc) { return wc.win; }
}
const ipcMain = { on: (ch, fn) => { rec.ipcOn[ch] = fn; }, handle: (ch, fn) => { rec.ipcHandle[ch] = fn; } };
const session = { defaultSession: {
  webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} },
  setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
  setSpellCheckerDictionaryDownloadURL() {}, setSpellCheckerEnabled() {}, clearStorageData: async () => {}, clearCache: async () => {},
} };
const dialog = { showMessageBox: async () => ({ response: 0 }), showErrorBox() {} };
const shell = { openExternal: async () => {} };
// A keyring that really wraps (reversible, marked v11 like Chromium's keyring blobs on Linux).
const safeStorage = {
  isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (s) => Buffer.concat([Buffer.from('v11'), Buffer.from(s).map((x) => x ^ 0x5a)]),
  decryptString: (b) => Buffer.from(b).subarray(3).map((x) => x ^ 0x5a).toString(),
};
class Notification extends EventEmitter {
  constructor(o) { super(); this.o = o; }
  static isSupported() { return true; }
  show() { rec.notices.push(this.o); } close() {}
}
class Tray extends EventEmitter {
  constructor(img) { super(); this.img = img; this.destroyed = false; rec.trays.push(this); }
  setToolTip(t) { this.tip = t; } setContextMenu(m) { this.menu = m; } setImage(i) { this.img = i; } destroy() { this.destroyed = true; }
}
module.exports = {
  app, BrowserWindow, ipcMain, session, dialog, shell, safeStorage, Notification, Tray,
  Menu: { setApplicationMenu() {}, buildFromTemplate: (t) => { rec.menus.push(t); return { template: t }; } },
  nativeImage: { createFromBitmap: () => ({}), createFromPath: (p) => ({ path: p }) },
  screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 800 } }), getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
  powerMonitor: new EventEmitter(),
};
