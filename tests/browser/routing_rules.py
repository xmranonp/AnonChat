"""Routing rules (1.1.1, Proxy tab) with the real backend (the exit list faked, the network not ready, so no relay is picked yet):
add a rule from the dialog with the country picker; it shows its name, exit and sites and "Choosing an exit…"; bad input is refused
in the dialog with the reason (an IP address, a site already in another rule, no name, no exit); edit; switch off and on; delete
after the confirmation; kept across a reload; the texts follow the language."""
import sys, os, json, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness as H
import _args
from playwright.sync_api import sync_playwright
OUT = _args.out(__file__)
net = H.Net(['ana'])
C = [{'code': 'DE', 'count': 196}, {'code': 'CH', 'count': 19}, {'code': 'US', 'count': 142}]
R = [{'code': 'R-EU', 'count': 215, 'countries': 2}, {'code': 'R-NA', 'count': 142, 'countries': 1}]
def countries(route):
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'ready': True, 'phase': 'ready', 'progress': 100, 'total': 357,
        'selected': None, 'applied': True, 'error': None, 'countries': C, 'regions': R}))
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=_args.CHROME)
        c = b.new_context(viewport={'width': 1180, 'height': 900})
        c.route('**/api/exit/countries', countries)
        pg = H.prep(c, net, 'ana'); H.login(pg); pg.wait_for_timeout(800)
        pg.click('#logs-btn'); pg.click('.log-tab[data-tab="proxy"]'); pg.wait_for_timeout(800)
        H.check('none yet', pg.is_visible('#rules-empty') and pg.eval_on_selector_all('#rules-list .rr', 'e => e.length') == 0)
        H.check('none yet: no warning shown', pg.is_hidden('#rules-note'))
        pg.click('#rule-add'); pg.wait_for_timeout(300)
        H.check('the dialog is named, its errors announced, focus inside', pg.get_attribute('.rr-dialog', 'aria-labelledby') == 'rule-dlg-title' and pg.get_attribute('#rule-err', 'role') == 'alert'
                and pg.evaluate("document.activeElement.id") == 'rule-name')
        H.check('the dialog: name, sites, exit country or region', pg.is_visible('#rule-name') and pg.is_visible('#rule-sites') and 'Choose a country or region' in pg.text_content('.rr-picker .exit-btn'))
        pg.fill('#rule-name', 'Streaming'); pg.fill('#rule-sites', 'https://www.example-tv.com/watch\ncdn.example-tv.net')
        pg.click('#rule-save'); pg.wait_for_timeout(500)
        H.check('no exit chosen: refused, said in the dialog', 'Choose an exit country or region' in pg.text_content('#rule-err'))
        pg.click('.rr-picker .exit-btn'); pg.wait_for_timeout(200)
        heads = pg.eval_on_selector_all('.rr-picker .exit-head', 'e => e.map(x => x.textContent)')
        H.check('the picker: regions and countries, no Global', heads == ['Regions', 'Countries'] and 'Global' not in pg.text_content('.rr-picker .exit-list'), heads)
        pg.fill('.rr-picker .exit-search', 'germ'); pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
        H.check('…search and keyboard choose Germany', pg.text_content('.rr-picker .exit-btn').startswith('DE – Germany (196)'), pg.text_content('.rr-picker .exit-btn'))
        pg.fill('#rule-sites', 'example-tv.com\n10.1.2.3'); pg.click('#rule-save'); pg.wait_for_timeout(500)
        H.check('an IP address: refused, naming it', '10.1.2.3' in pg.text_content('#rule-err') and 'IP address' in pg.text_content('#rule-err'), pg.text_content('#rule-err'))
        pg.fill('#rule-sites', 'https://www.example-tv.com/watch\ncdn.example-tv.net'); pg.click('#rule-save'); pg.wait_for_timeout(800)
        H.check('saved: the dialog closes', pg.is_hidden('#rule-overlay'))
        card = lambda: pg.text_content('#rules-list .rr')
        H.check('the rule: name, exit, the sites as names, waiting for an exit (network not ready)', 'Streaming' in card() and 'DE – Germany' in card() and 'www.example-tv.com' in card()
                and 'cdn.example-tv.net' in card() and 'Choosing an exit' in card(), card())
        H.check('anon can\'t be reached here: the rules are said to be not in force yet', pg.is_visible('#rules-note') and 'not in force yet' in pg.text_content('#rules-note'), pg.text_content('#rules-note'))
        H.check('the rule switch looks like the others: same size, with its knob', pg.evaluate("""(() => { const a = document.querySelector('#rules-list .rr .sw'), b = document.querySelector('#isolate-sw');
            const r = (e) => { const x = e.getBoundingClientRect(); return [Math.round(x.width), Math.round(x.height)]; };
            return !!a.querySelector('.sw-thumb') && JSON.stringify(r(a)) === JSON.stringify(r(b)); })()"""))
        chip = pg.evaluate("""(() => { const c = document.querySelector('#rules-list .rr-exit'), f = c.querySelector('img'); return [Math.round(c.getBoundingClientRect().height), f ? Math.round(f.getBoundingClientRect().height) : 0]; })()""")
        H.check('the exit chip sized to its text: a small flag, the chip no taller than one line', chip[0] <= 24 and 0 < chip[1] <= 12, chip)
        pg.screenshot(path=OUT + '/rules.png')
        pg.click('#rule-add'); pg.fill('#rule-name', 'Other'); pg.fill('#rule-sites', 'example-tv.com')
        pg.click('.rr-picker .exit-btn'); pg.click('.rr-picker .exit-opt:has-text("EU – Europe")'); pg.click('#rule-save'); pg.wait_for_timeout(600)
        H.check('a site the first rule already covers: refused, naming that rule', '“Streaming”' in pg.text_content('#rule-err'), pg.text_content('#rule-err'))
        pg.fill('#rule-name', ''); pg.fill('#rule-sites', 'shop.example'); pg.click('#rule-save'); pg.wait_for_timeout(500)
        H.check('no name: refused', 'name' in pg.text_content('#rule-err'))
        pg.fill('#rule-name', 'Shops'); pg.click('#rule-save'); pg.wait_for_timeout(800)
        H.check('two rules', pg.eval_on_selector_all('#rules-list .rr', 'e => e.length') == 2 and pg.is_hidden('#rules-empty'))
        pg.click('#rules-list .rr:nth-child(2) .rr-ic[title="Edit"]'); pg.wait_for_timeout(300)
        H.check('edit: the dialog filled in', pg.input_value('#rule-name') == 'Shops' and pg.input_value('#rule-sites') == 'shop.example' and 'EU – Europe' in pg.text_content('.rr-picker .exit-btn'))
        pg.fill('#rule-name', 'Shops (EU)'); pg.click('#rule-save'); pg.wait_for_timeout(800)
        H.check('…renamed', 'Shops (EU)' in pg.text_content('#rules-list .rr:nth-child(2)'))
        pg.click('#rules-list .rr:nth-child(2) .sw'); pg.wait_for_timeout(800)
        H.check('switched off: dimmed, says Off', 'off' in pg.get_attribute('#rules-list .rr:nth-child(2)', 'class') and 'Off' in pg.text_content('#rules-list .rr:nth-child(2) .rr-via'))
        pg.click('#rules-list .rr:nth-child(2) .rr-ic[title="Edit"]'); pg.wait_for_timeout(300); pg.fill('#rule-name', 'Shops $& EU'); pg.click('#rule-save'); pg.wait_for_timeout(800)
        H.check('closing the dialog gives focus back', pg.evaluate("document.activeElement && document.activeElement.className") in ('rr-ic', 'sw'), pg.evaluate("document.activeElement && document.activeElement.outerHTML.slice(0,80)"))
        pg.click('#rules-list .rr:nth-child(2) .rr-ic[title="Delete"]'); pg.wait_for_timeout(300)
        H.check('delete asks first, naming the rule (as typed, "$&" too)', 'Shops $& EU' in pg.text_content('#confirm-overlay .confirm-msg'), pg.text_content('#confirm-overlay .confirm-msg'))
        pg.click('#confirm-overlay .confirm-ok'); pg.wait_for_timeout(800)
        H.check('…deleted', pg.eval_on_selector_all('#rules-list .rr', 'e => e.length') == 1)
        api = pg.evaluate("fetch('/api/routing').then(r => r.json())")
        H.check('the backend keeps the rule as names; no relay fingerprint shown to the window', api['rules'][0]['sites'] == ['www.example-tv.com', 'cdn.example-tv.net'] and 'fp' not in json.dumps(api), api)
        pg.reload(); H.unlock(pg); pg.wait_for_timeout(800); pg.click('#logs-btn'); pg.click('.log-tab[data-tab="proxy"]'); pg.wait_for_timeout(800)
        H.check('kept across a reload', 'Streaming' in card())
        # an exit chosen days ago: the card says on which day, not only the time (1.1.2)
        since = int(datetime.datetime(2025, 12, 14, 19, 59).timestamp() * 1000)
        def with_relay(route):
            resp = route.fetch(); j = resp.json()
            for r in j.get('rules', []): r['relay'] = {'nick': 'AnonRelay8', 'cc': 'HK', 'since': since}
            route.fulfill(response=resp, json=j)
        pg.route('**/api/routing', with_relay)
        pg.reload(); H.unlock(pg); pg.wait_for_timeout(800); pg.click('#logs-btn'); pg.click('.log-tab[data-tab="proxy"]'); pg.wait_for_timeout(800)
        via = pg.text_content('#rules-list .rr .rr-via')
        H.check('the exit in force: its relay and since when, with the date (not the time alone)', 'Exit now: AnonRelay8 (HK) · since Dec 14, 2025, ' in via and ('19:59' in via or '07:59 PM' in via or '7:59 PM' in via), via)
        pg.screenshot(path=OUT + '/rules-exit-date.png')
        pg.evaluate("localStorage.setItem('anyonechat.lang', 'es')"); pg.reload(); H.unlock(pg); pg.wait_for_timeout(800)
        pg.click('#logs-btn'); pg.click('.log-tab[data-tab="proxy"]'); pg.wait_for_timeout(800)
        H.check('in Spanish', 'Salida actual: AnonRelay8 (HK) · desde el 14 ' in card() and '2025' in card() and 'Reglas de enrutamiento' in pg.text_content('.net-rules'), card())
        b.close()
finally:
    net.close()
bad = [e for e in H.errs if 'net::ERR' not in e and 'Failed to load' not in e and 'WebSocket' not in e]
H.check('no page errors', not bad, bad[:5])
H.summary()
