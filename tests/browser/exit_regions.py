"""Exit regions (Proxy tab): Global, then the regions (Europe, North America, Asia-Pacific, Africa, each with its own globe and
only when one of its countries is offered), then the countries, under headings; the search finds regions too; the keyboard and a
click choose one and the app sends its code; the button and the line under the title say what is in use; a region with no exit
left says so; without any region there are no headings; the names follow the language. The backend's answers are faked."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness as H
import _args
from playwright.sync_api import sync_playwright
OUT = _args.out(__file__)
net = H.Net(['ana'])
C = [{'code': 'DE', 'count': 196}, {'code': 'US', 'count': 142}, {'code': 'NL', 'count': 88}, {'code': 'GB', 'count': 28},
     {'code': 'SG', 'count': 11}, {'code': 'ZA', 'count': 6}]
R = [{'code': 'R-EU', 'count': 312, 'countries': 3}, {'code': 'R-NA', 'count': 142, 'countries': 1}, {'code': 'R-APAC', 'count': 11, 'countries': 1},
     {'code': 'R-AFRICA', 'count': 6, 'countries': 1}]
S = {'selected': None, 'error': None, 'regions': R}
posts = []
def countries(route):
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'ready': True, 'phase': 'ready', 'progress': 100, 'total': 520,
        'selected': S['selected'], 'applied': True, 'error': S['error'], 'countries': C, 'regions': S['regions']}))
def choose(route):
    body = json.loads(route.request.post_data or '{}'); posts.append(body.get('country')); S['selected'] = body.get('country')
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True}))
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=_args.CHROME)
        c = b.new_context(viewport={'width': 1180, 'height': 820})
        c.route('**/api/exit/countries', countries); c.route('**/api/exit', choose)
        pg = H.prep(c, net, 'ana'); H.login(pg); pg.wait_for_timeout(1000)
        pg.click('#logs-btn'); pg.click('.log-tab[data-tab="proxy"]'); pg.wait_for_timeout(800)
        pg.click('#exit-btn'); pg.wait_for_timeout(500)
        rows = pg.eval_on_selector_all('#exit-list > *', 'els => els.map(e => e.className.split(" ")[0] + ":" + e.textContent.trim())')
        H.check('Global, the regions in their order, then the countries, under headings',
                [r.split(':', 1)[1][:6] for r in rows[:8]] == ['Global', 'Region', 'EU – E', 'NA – N', 'APAC –', 'AFRICA', 'Countr', 'DE – G'] and rows[1].startswith('exit-head'), rows[:8])
        H.check('each region with its count', 'EU – Europe312' in rows[2] and 'AFRICA – Africa6' in rows[5], rows[2:6])
        icons = pg.eval_on_selector_all('#exit-list img.exit-globe', 'els => els.map(e => [e.getAttribute("src"), e.naturalWidth])')
        H.check('each region its own globe, loaded', [i[0] for i in icons] == ['regions/europe.png', 'regions/north-america.png', 'regions/asia-pacific.png', 'regions/africa.png']
                and all(i[1] > 0 for i in icons), icons)
        pg.screenshot(path=OUT + '/exit-regions.png')
        pg.fill('#exit-search', 'europ'); pg.wait_for_timeout(200)
        rows = pg.eval_on_selector_all('#exit-list > *', 'els => els.map(e => e.textContent.trim())')
        H.check('the search finds a region by name', rows == ['Regions', 'EU – Europe312'], rows)
        pg.fill('#exit-search', 'de'); pg.wait_for_timeout(200)
        rows = pg.eval_on_selector_all('#exit-list > *', 'els => els.map(e => e.textContent.trim())')
        H.check('…and with no region left, no headings', rows and not any(r in ('Regions', 'Countries') for r in rows), rows)
        pg.fill('#exit-search', ''); pg.wait_for_timeout(200)
        pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(100)
        hi = pg.text_content('#exit-list .exit-opt.hi')
        H.check('the keyboard skips the headings', hi.startswith('EU – Europe'), hi)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
        H.check('choosing it sends the region\'s code', posts[-1:] == ['R-EU'], posts)
        H.check('the button shows the region', pg.text_content('#exit-btn').startswith('EU – Europe (312)'), pg.text_content('#exit-btn'))
        H.check('…and the line under the title its relays and countries', pg.text_content('#exit-sub') == 'Exit relays: 312 in 3 countries', pg.text_content('#exit-sub'))
        H.check('…with its globe', pg.get_attribute('#exit-btn img', 'src') == 'regions/europe.png')
        pg.screenshot(path=OUT + '/exit-region-chosen.png')
        pg.click('#exit-btn'); pg.wait_for_timeout(300)
        pg.click('#exit-list .exit-opt:has-text("AFRICA")'); pg.wait_for_timeout(1500)
        H.check('a click chooses another', posts[-1:] == ['R-AFRICA'], posts)
        H.check('one country in the region: "1 country"', pg.text_content('#exit-sub') == 'Exit relays: 6 in 1 country', pg.text_content('#exit-sub'))
        H.check('the headings are not options', pg.eval_on_selector_all('#exit-list .exit-head', 'els => els.every(e => e.getAttribute("role") === "presentation")'))
        S['error'] = 'no_exits'; S['regions'] = R[:3]
        pg.click('#exit-btn'); pg.wait_for_timeout(600); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        sub = pg.text_content('#exit-sub')
        H.check('a saved region with no exit left: said, paused', 'No exit relay in Africa right now' in sub and 'warn' in pg.get_attribute('#exit-sub', 'class'), sub)
        S['error'] = None; S['regions'] = []; S['selected'] = None
        pg.click('#exit-btn'); pg.wait_for_timeout(600)
        rows = pg.eval_on_selector_all('#exit-list > *', 'els => els.map(e => e.textContent.trim())')
        H.check('no region offered: no headings, the list as before', rows[0].startswith('Global') and rows[1].startswith('DE') and 'Regions' not in rows, rows[:3])
        pg.keyboard.press('Escape')
        S['regions'] = R
        pg.evaluate("localStorage.setItem('anyonechat.lang', 'es')"); pg.reload(); H.unlock(pg); pg.wait_for_timeout(1000)
        pg.click('#logs-btn'); pg.click('.log-tab[data-tab="proxy"]'); pg.wait_for_timeout(600)
        pg.click('#exit-btn'); pg.wait_for_timeout(500)
        rows = pg.eval_on_selector_all('#exit-list > *', 'els => els.map(e => e.textContent.trim())')
        H.check('in Spanish', 'Regiones' in rows and any(r.startswith('NA – Norteamérica') for r in rows) and 'Países' in rows, rows[:7])
        b.close()
finally:
    net.close()
bad = [e for e in H.errs if 'net::ERR' not in e and 'Failed to load' not in e and 'WebSocket' not in e]
H.check('no page errors', not bad, bad[:5])
H.summary()
