"""Circuits tab (1.1.1 wip 6): the short circuits anon builds to look a contact's address up in the directory (HS_CLIENT_HSDIR) are not
listed, nor counted; every other circuit in use still is (general, a contact's rendezvous, our own service's directory uploads)."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness as H
import _args
from playwright.sync_api import sync_playwright
OUT = _args.out(__file__)
net = H.Net(['ana'])
def relays(n):
    return [{'fingerprint': ch * 40, 'nickname': 'relay' + ch, 'ip': '10.0.0.%d' % (i + 1), 'bandwidth': 1000, 'flags': ['Fast', 'Running']} for i, ch in enumerate(n)]
def circ(i, purpose, target, hs=None):
    return {'id': str(i), 'state': 'BUILT', 'purpose': purpose, 'hsState': hs, 'inUse': True, 'buildFlags': [],
            'streams': [{'state': 'SUCCEEDED', 'target': target}], 'relays': relays('ABC')}
CIRCS = [circ(11, 'GENERAL', 'example.com:443'), circ(12, 'HS_CLIENT_HSDIR', 'hsdir:80'),
         circ(13, 'HS_CLIENT_REND', 'x' * 56 + '.anyone:80', 'HSCR_JOINED'), circ(14, 'HS_SERVICE_HSDIR', 'hsdir:80'), circ(15, 'HS_CLIENT_HSDIR', 'hsdir:80')]
def circuits(route):
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'circuits': CIRCS}))
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=_args.CHROME)
        c = b.new_context(viewport={'width': 1180, 'height': 900})
        c.route('**/api/circuits', circuits)
        pg = H.prep(c, net, 'ana'); H.login(pg); pg.wait_for_timeout(800)
        pg.click('#logs-btn'); pg.click('.log-tab[data-tab="circuits"]'); pg.wait_for_timeout(1500)
        ids = pg.eval_on_selector_all('#circuits-body .circuit-card .circuit-id', 'e => e.map(x => x.textContent)')
        H.check('directory look-ups (HS_CLIENT_HSDIR) not listed; general, rendezvous and our own service\'s directory circuits still are', sorted(ids) == ['#11', '#13', '#14'], ids)
        H.check('…nor counted', pg.text_content('#circ-count') == '3 active circuits', pg.text_content('#circ-count'))
        pg.screenshot(path=OUT + '/circuits.png')
        b.close()
finally:
    net.close()
bad = [e for e in H.errs if 'net::ERR' not in e and 'Failed to load' not in e and 'WebSocket' not in e]
H.check('no page errors', not bad, bad[:5])
H.summary()
