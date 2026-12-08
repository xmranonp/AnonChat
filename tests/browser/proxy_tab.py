"""Proxy tab and Startup settings (1.1.1). Network panel: Status, Circuits, Proxy, Map; Circuits holds only Request new circuit and
the live circuits; Proxy holds the exit country, Dynamic port, the SOCKS address, "Separate circuit per site" (off by default, saved
by the real backend, said to apply at the next start) and Routing rules (tests/browser/routing_rules.py). Settings: the Startup and tray
section appears only in the desktop app (window.electron stubbed here), with its four switches, the indented ones usable only when
the one above is on, the GNOME note on Linux, and the changes sent to the desktop app; texts follow the language."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness as H
import _args
from playwright.sync_api import sync_playwright
OUT = _args.out(__file__)
net = H.Net(['ana', 'bob'])
STUB = """window.__desk = { prefs: { openAtLogin: false, startMinimised: false, keepInTray: false, trayUnread: false }, calls: [] };
window.electron = Object.assign(window.electron || {}, {
  desktopPrefs: async () => ({ prefs: { ...window.__desk.prefs }, platform: 'linux' }),
  setDesktopPrefs: async (c) => { window.__desk.calls.push(c); Object.assign(window.__desk.prefs, c); return { prefs: { ...window.__desk.prefs }, platform: 'linux' }; },
});"""
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=_args.CHROME)
        c = b.new_context(viewport={'width': 1180, 'height': 820})
        pg = H.prep(c, net, 'ana'); H.login(pg); pg.wait_for_timeout(1000)
        pg.click('#logs-btn'); pg.wait_for_timeout(300)
        tabs = pg.eval_on_selector_all('.log-tab', 'els => els.map(e => e.textContent.trim())')
        H.check('four tabs: Status, Circuits, Proxy, Map', tabs == ['Status', 'Circuits', 'Proxy', 'Map'], tabs)
        pg.click('.log-tab[data-tab="circuits"]'); pg.wait_for_timeout(500)
        vis = lambda sel: pg.evaluate(f"(() => {{ const e = document.querySelector('{sel}'); return !!e && e.offsetParent !== null; }})()")
        H.check('Circuits: Request new circuit, no exit country or port', vis('#new-circuit-btn') and not vis('#exit-btn') and not vis('#dyn-port-sw') and not vis('#isolate-sw'))
        pg.click('.log-tab[data-tab="proxy"]'); pg.wait_for_timeout(800)
        H.check('Proxy: exit country, Dynamic port, the SOCKS address, the per-site switch, routing rules; no circuit button',
                vis('#exit-btn') and vis('#dyn-port-sw') and vis('#net-socks') and vis('#isolate-sw') and vis('#rule-add') and not vis('#new-circuit-btn') and not vis('#circuits-body'))
        cards = pg.evaluate("""[...document.querySelectorAll('#net-toolbar .px-card')].map(c => ({ h: c.querySelector('.px-h').textContent,
            top: Math.round(c.getBoundingClientRect().top), ids: ['#net-socks', '#dyn-port-sw', '#exit-btn', '#isolate-sw'].filter(s => c.querySelector(s)) }))""")
        H.check('two cards side by side: SOCKS5 proxy (address, Dynamic port) and Exit country (the menu, Separate circuit per site)',
                [(x['h'], x['ids']) for x in cards] == [('SOCKS5 proxy', ['#net-socks', '#dyn-port-sw']), ('Exit country', ['#exit-btn', '#isolate-sw'])] and cards[0]['top'] == cards[1]['top'], cards)
        H.check('the address on its own, no "below" left in the exit note', pg.text_content('#net-socks').startswith('127.0.0.1:') and 'below' not in pg.text_content('#px-exit-h ~ .px-notes'))
        pg.evaluate("window.__copied = null; navigator.clipboard.writeText = async (s) => { window.__copied = s; }")
        pg.click('#socks-copy'); pg.wait_for_timeout(200)
        H.check('Copy puts the address on the clipboard and says so', pg.evaluate('window.__copied') == pg.text_content('#net-socks') and pg.text_content('#socks-copy') == 'Copied')
        pg.wait_for_timeout(1700)
        H.check('…then reads Copy again', pg.text_content('#socks-copy') == 'Copy')
        H.check('Separate circuit per site: off by default', pg.get_attribute('#isolate-sw', 'aria-checked') == 'false')
        H.check('…with what it does (every app on the proxy), and no "restart" note while unchanged', 'Every app using the proxy' in pg.text_content('#isolate-sub') and pg.is_hidden('#isolate-pending'))
        pg.click('#isolate-sw'); pg.wait_for_timeout(800)
        H.check('switched on: on, and said to apply at the next start', pg.get_attribute('#isolate-sw', 'aria-checked') == 'true' and 'next time' in (pg.text_content('#toast') or ''), pg.text_content('#toast'))
        H.check('…and the note stays under the switch until then', pg.is_visible('#isolate-pending') and 'next time' in pg.text_content('#isolate-pending'))
        saved = pg.evaluate("fetch('/api/network').then(r => r.json())")
        H.check('…saved by the backend (the running network program unchanged until then)', saved.get('isolateSites') is True and saved.get('isolateSitesNow') is False, saved)
        H.check('Routing rules: Add rule usable, and none yet', not pg.is_disabled('#rule-add') and 'No routing rules yet' in pg.text_content('#rules-empty'), pg.text_content('#rules-empty'))
        pg.screenshot(path=OUT + '/proxy-tab.png')
        pg.reload(); H.unlock(pg); pg.wait_for_timeout(800)
        pg.click('#logs-btn'); pg.click('.log-tab[data-tab="proxy"]'); pg.wait_for_timeout(800)
        H.check('kept after a reload, still with the note', pg.get_attribute('#isolate-sw', 'aria-checked') == 'true' and pg.is_visible('#isolate-pending'))
        pg.click('#isolate-sw'); pg.wait_for_timeout(600)
        H.check('switched back: the note goes (nothing to restart for)', pg.is_hidden('#isolate-pending'))
        pg.click('#log-close'); pg.wait_for_timeout(300)
        # Settings: no Startup section in the browser
        pg.click('#settings-btn'); pg.wait_for_timeout(500)
        H.check('in the browser, no Startup and tray section (the desktop app keeps those)', not pg.query_selector('#startup-settings'))
        pg.evaluate("document.getElementById('settings-overlay').hidden = true")
        # desktop app: stubbed
        c2 = b.new_context(viewport={'width': 1180, 'height': 900}); c2.add_init_script(STUB)
        p2 = H.prep(c2, net, 'bob'); H.login(p2); p2.wait_for_timeout(800)
        p2.click('#settings-btn'); p2.wait_for_timeout(700)
        rows = p2.eval_on_selector_all('#startup-settings .set-opt-row .set-row-label', 'els => els.map(e => e.textContent)')
        H.check('desktop app: Startup and tray with its four switches', rows == ['Open at startup', 'Start minimised', 'Keep running in the tray', 'Show unread in the tray'], rows)
        H.check('…all off by default here (Linux), the indented ones not usable', [p2.text_content(f'#startup-{k}') for k in ('openAtLogin', 'keepInTray')] == ['OFF', 'OFF']
                and p2.is_disabled('#startup-startMinimised') and p2.is_disabled('#startup-trayUnread'))
        H.check('…on Linux, the GNOME note', 'AppIndicator' in p2.text_content('#startup-settings'))
        p2.click('#startup-openAtLogin'); p2.wait_for_timeout(300)
        H.check('Open at startup on: sent to the desktop app; Start minimised now usable', p2.evaluate('window.__desk.calls') == [{'openAtLogin': True}]
                and p2.text_content('#startup-openAtLogin') == 'ON' and not p2.is_disabled('#startup-startMinimised'))
        p2.click('#startup-keepInTray'); p2.wait_for_timeout(300); p2.click('#startup-trayUnread'); p2.wait_for_timeout(300)
        H.check('Keep running in the tray, then Show unread: each sent on its own', p2.evaluate('window.__desk.calls')[1:] == [{'keepInTray': True}, {'trayUnread': True}])
        p2.eval_on_selector('#startup-settings', 'e => e.scrollIntoView()'); p2.wait_for_timeout(200)
        p2.locator('.settings-dialog').screenshot(path=OUT + '/startup-settings.png')
        p2.evaluate("localStorage.setItem('anyonechat.lang', 'es')"); p2.reload(); H.unlock(p2); p2.wait_for_timeout(800)
        p2.click('#settings-btn'); p2.wait_for_timeout(700)
        H.check('in Spanish', 'Abrir al iniciar sesión' in p2.text_content('#startup-settings'))
        b.close()
finally:
    net.close()
bad = [e for e in H.errs if 'net::ERR' not in e and 'Failed to load' not in e and 'WebSocket' not in e]
H.check('no page errors', not bad, bad[:5])
H.summary()
