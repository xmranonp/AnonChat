"""Circuits tab, new layout (1.1.1 wip 6), and the Settings footer. The bar on top: how many circuits, what they are for, the description
and Request new circuit. Each circuit: a plain name (Contact, Proxy traffic, Your address), the raw purpose small beside it, the path read
left to right (entry guard → relay → exit / rendezvous → where it goes), relay details (flags and speed) folded away until asked for (and kept open across
refreshes), going down instead of across in a narrow panel. Settings: About and Report an issue together on the left, Close right."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness as H
import _args
from playwright.sync_api import sync_playwright
OUT = _args.out(__file__)
net = H.Net(['ana'])
def relays(spec):
    return [{'fingerprint': ch * 40, 'nickname': nick, 'ip': '10.0.0.%d' % (i + 1), 'bandwidth': 5000000 - i * 1000000, 'flags': flags, 'country': ['DE', 'NL', 'CH'][i]}
            for i, (ch, nick, flags) in enumerate(spec)]
G = ('A', 'ArzgebirgrVPS26', ['Fast', 'Guard', 'Running', 'Stable', 'Valid'])
def circ(i, purpose, targets, mid, last, hs=None):
    return {'id': str(i), 'state': 'BUILT', 'purpose': purpose, 'hsState': hs, 'inUse': True, 'buildFlags': [],
            'streams': [{'state': 'SUCCEEDED', 'target': t} for t in targets], 'relays': relays([G, mid, last])}
ADDR = 'heb4knmujl' + 'a' * 44 + 'id.anyone'
PEER = 'q7wz2abzxk' + 'b' * 44 + 'pf.anyone'
CONTACT = 'c' * 56 + '.anyone'
CIRCS = [circ(108, 'HS_CLIENT_REND', [ADDR + ':80'], ('B', '113D03', ['Exit', 'Fast', 'HSDir']), ('C', 'magnus552', ['Fast', 'Running']), 'HSCR_JOINED'),
         circ(31, 'GENERAL', ['example.org.' + 'E' * 40 + '.exit:443', 'cdn.example.org:443'], ('D', 'Freiheit', ['Fast']), ('E', 'kvasir', ['Exit', 'Fast'])),
         circ(40, 'HS_SERVICE_REND', [], ('F', 'tulip3', ['Fast']), ('G', 'Ashwood', ['Fast']), 'HSSR_JOINED'),
         circ(77, 'HS_CLIENT_REND', [PEER + ':80'], ('H', 'CIX30', ['Fast']), ('I', 'CIX69', ['Fast']), 'HSCR_JOINED')]
MBX = {PEER: [CONTACT]}
STATE = {'cc': False}          # the country database arrives later (as on a first run)
def circuits(route):
    cs = json.loads(json.dumps(CIRCS))
    if not STATE['cc']:
        for c in cs:
            for r in c['relays']: r.pop('country', None)
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'circuits': cs, 'mailboxPeers': MBX}))
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=_args.CHROME)
        c = b.new_context(viewport={'width': 1180, 'height': 1000})
        c.route('**/api/circuits', circuits)
        pg = H.prep(c, net, 'ana'); H.login(pg); pg.wait_for_timeout(800)
        pg.click('#logs-btn'); pg.click('.log-tab[data-tab="circuits"]'); pg.wait_for_timeout(1500)
        H.check('the bar: how many, and what for', pg.text_content('#circ-count') == '4 active circuits' and pg.text_content('#circ-split') == '1 to contacts · 1 to mailbox peers · 1 for the proxy · 1 for your address',
                [pg.text_content('#circ-count'), pg.text_content('#circ-split')])
        H.check('…with the description and Request new circuit in it', pg.is_visible('#circ-toolbar .cb-note') and pg.is_visible('#circ-toolbar #new-circuit-btn'))
        cards = pg.evaluate("""[...document.querySelectorAll('#circuits-body .circuit-card')].map(c => ({
            kind: c.querySelector('.circuit-kind').textContent, raw: c.querySelector('.circuit-raw').textContent,
            roles: [...c.querySelectorAll('.cpath-role')].map(x => x.textContent), names: [...c.querySelectorAll('.cpath-name')].map(x => x.textContent),
            dest: [...c.querySelectorAll('.cpath-dest > span')].map(x => x.textContent.trim()), flags: c.querySelectorAll('.hop-flag').length, arrows: c.querySelectorAll('.cpath-link').length,
            state: !!c.querySelector('.circuit-state') }))""")
        k = {x['raw']: x for x in cards}
        H.check('plain names, the raw purpose small beside them: Contact, Mailbox peer, Proxy traffic, Your address', [k['#108 · hs client rend']['kind'], k['#77 · hs client rend']['kind'], k['#31 · general']['kind'], k['#40 · hs service rend']['kind']] == ['Contact', 'Mailbox peer', 'Proxy traffic', 'Your address'], cards)
        H.check('a mailbox peer: whose mailbox, and the peer\'s short address under it', k['#77 · hs client rend']['dest'][0].startswith('cccccccccc'), k['#77 · hs client rend'])
        H.check('…"mailbox · q7wz…"', len(k['#77 · hs client rend']['dest']) == 2 and k['#77 · hs client rend']['dest'][1].startswith('mailbox · q7wz2abzxk'), k['#77 · hs client rend']['dest'])
        H.check('an arrow between relays and before where it goes, nothing else drawn', k['#108 · hs client rend']['arrows'] == 3 and k['#40 · hs service rend']['arrows'] == 2, cards)
        H.check('the path in order: entry guard → relay → rendezvous / exit', k['#108 · hs client rend']['roles'] == ['Entry guard', 'Relay', 'Rendezvous'] and k['#31 · general']['roles'][2] == 'Exit'
                and k['#31 · general']['names'] == ['ArzgebirgrVPS26', 'Freiheit', 'kvasir'], cards)
        H.check('…then where it goes (a contact\'s address shortened, the site without a routing rule\'s .exit suffix, and "+1 more")', k['#108 · hs client rend']['dest'] and k['#108 · hs client rend']['dest'][0].startswith('heb4kn')
                and k['#31 · general']['dest'] == ['example.org:443', '+1 more'] and not k['#40 · hs service rend']['dest'], cards)
        look = pg.evaluate("""(() => { const c = document.querySelector('#circuits-body .circuit-card.live'), h = c.querySelector('.cpath-hop'), l = c.querySelector('.circuit-live');
            const cs = (e) => getComputedStyle(e); return { card: cs(c).backgroundImage, shadow: cs(c).boxShadow, hop: cs(h).backgroundImage, live: cs(l).backgroundColor, liveText: l.textContent }; })()""")
        H.check('colours as in the Refresh: a gradient card without a glow, soft grey relay cards, "Live" as plain text', 'linear-gradient' in look['card'] and '0px 0px 0px 1px' not in look['shadow']
                and 'linear-gradient' in look['hop'] and look['live'] in ('rgba(0, 0, 0, 0)', 'transparent') and look['liveText'].startswith('Live · '), look)
        H.check('"Built" not repeated on every card; relay flags and speeds folded away', not any(x['state'] for x in cards) and not any(x['flags'] for x in cards) and pg.evaluate("document.querySelectorAll('#circuits-body .cpath-bw').length") == 0)
        ipc = pg.evaluate("getComputedStyle(document.querySelector('#circuits-body .cpath-ip')).fontSize")
        H.check('the relay\'s IP address stands out (larger than before)', ipc == '12px', ipc)
        hop_tops = pg.evaluate("[...document.querySelectorAll('#circuits-body .circuit-card')[0].querySelectorAll('.cpath-hop')].map(h => Math.round(h.getBoundingClientRect().top))")
        H.check('the hops side by side', len(set(hop_tops)) == 1, hop_tops)
        pg.locator('#circuits-body .circuit-card .cpath-more').first.click(); pg.wait_for_timeout(300)
        first = pg.evaluate("document.querySelector('#circuits-body .circuit-card').querySelectorAll('.hop-flag').length")
        H.check('Relay details opens the flags and speeds for that circuit only, all in the same plain grey', first == 10 and pg.evaluate("document.querySelectorAll('#circuits-body .cpath-bw').length") == 3 and pg.evaluate("getComputedStyle(document.querySelector('#circuits-body .cpath-bw')).color") == pg.evaluate("getComputedStyle(document.querySelector('#circuits-body .hop-flag')).color") and pg.evaluate("document.querySelectorAll('#circuits-body .hop-flag').length") == 10 and pg.evaluate("getComputedStyle(document.querySelector('#circuits-body .hop-flag.f-Guard')).color") == pg.evaluate("getComputedStyle(document.querySelector('#circuits-body .hop-flag.f-Fast')).color") and 'Hide relay details' in pg.text_content('#circuits-body .circuit-card .cpath-more'), first)
        pg.wait_for_timeout(3500)
        H.check('no country yet (no database): no country line', pg.evaluate("document.querySelectorAll('#circuits-body .cpath-cc').length") == 0)
        STATE['cc'] = True; pg.wait_for_timeout(4000)
        cc = pg.evaluate("[...document.querySelector('#circuits-body .circuit-card').querySelectorAll('.cpath-cc')].map(x => x.textContent + '|' + !!x.querySelector('img'))")
        H.check('the database arrives while the details are open: each relay\'s country appears, with its flag', cc == ['Germany|true', 'Netherlands|true', 'Switzerland|true'] and pg.evaluate("document.querySelectorAll('#circuits-body .cpath-cc').length") == 3, cc)
        H.check('…and they stay open across the refresh', pg.evaluate("document.querySelector('#circuits-body .circuit-card').querySelectorAll('.hop-flag').length") == 10)
        pg.screenshot(path=OUT + '/circuits.png')
        pg.set_viewport_size({'width': 560, 'height': 1000}); pg.wait_for_timeout(600)
        lefts = pg.evaluate("[...document.querySelectorAll('#circuits-body .circuit-card')[1].querySelectorAll('.cpath-hop')].map(h => Math.round(h.getBoundingClientRect().left))")
        H.check('a narrow panel: the path goes down', len(set(lefts)) == 1 and pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), lefts)
        pg.screenshot(path=OUT + '/circuits-narrow.png')
        pg.set_viewport_size({'width': 1180, 'height': 1000}); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        pg.click('#settings-btn'); pg.wait_for_timeout(400)
        foot = pg.evaluate("""(() => { const f = document.querySelector('.settings-dialog .set-foot'); const kids = [...f.children].filter(x => x.tagName === 'BUTTON');
            return kids.map(x => [x.textContent.replace(/^[ⓘ⚑]/, ''), Math.round(x.getBoundingClientRect().left)]); })()""")
        H.check('Settings footer: About, Report an issue together on the left; Close on the right', [x[0] for x in foot] == ['About', 'Report an issue', 'Close'] and foot[2][1] - foot[1][1] > 150, foot)
        pg.evaluate("document.querySelector('.settings-dialog .set-foot').scrollIntoView()"); pg.wait_for_timeout(200)
        pg.screenshot(path=OUT + '/settings.png')
        pg.click('#report-link'); pg.wait_for_timeout(400)
        H.check('…Report an issue still opens its dialog', pg.evaluate("!!document.querySelector('.report-dialog, #report-overlay:not([hidden])')"))
        b.close()
finally:
    net.close()
bad = [e for e in H.errs if 'net::ERR' not in e and 'Failed to load' not in e and 'WebSocket' not in e]
H.check('no page errors', not bad, bad[:5])
H.summary()
