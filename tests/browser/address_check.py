"""A typed .anyone address checked as the network program checks it (1.1.2): in Add contact, a mistyped address, a short one and an
altered one (another version) are refused at once with the reason, the address field outlined until it is changed; the same reasons
in the mailbox peer form; in Spanish too. The tests' made-up addresses (one letter 56 times) pass outside the installed app."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness as H
import _args
from playwright.sync_api import sync_playwright
OUT = _args.out(__file__)
net = H.Net(['ana'])
GOOD = '25njqamcweflpvkl73j4szahhihoc4xt3ktcgjnpaingr5yhkenctcid.anyone'          # anon's own test address (test_hs_common.c)
TYPO = GOOD[:20] + 'q' + GOOD[21:]
SHORT = GOOD[:40] + '.anyone'
V4 = '25njqamcweflpvkl73j4szahhihoc4xt3ktcgjnpaingr5yhkenf7gqe.anyone'           # the same key as version 4, its checksum right
def add(pg, addr):
    pg.click('#add-contact-btn'); pg.fill('#in-petname', 'Sam'); pg.fill('#in-address', addr); pg.click('#add-confirm'); pg.wait_for_timeout(700)
    return pg.text_content('#add-status'), pg.evaluate("document.getElementById('in-address').classList.contains('invalid')")
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=_args.CHROME)
        c = b.new_context(viewport={'width': 1180, 'height': 820})
        pg = H.prep(c, net, 'ana'); H.login(pg); pg.wait_for_timeout(800)
        msg, red = add(pg, TYPO)
        H.check('a typo: said at once, the field outlined', 'has a typo' in msg and red, msg)
        H.check('…said to screen readers: the message is a status, the field marked invalid and pointing at it', pg.get_attribute('#add-status', 'role') == 'status'
                and pg.get_attribute('#in-address', 'aria-invalid') == 'true' and pg.get_attribute('#in-address', 'aria-describedby') == 'add-status')
        pg.locator('#add-dialog').screenshot(path=OUT + '/address-typo.png')
        pg.type('#in-address', 'x'); pg.wait_for_timeout(100)
        H.check('…changing the address takes the outline and the message off', not pg.evaluate("document.getElementById('in-address').classList.contains('invalid')")
                and pg.get_attribute('#in-address', 'aria-invalid') is None and pg.text_content('#add-status') == '')
        pg.fill('#in-address', SHORT); pg.click('#add-confirm'); pg.wait_for_timeout(700)
        H.check('too short: “56 letters and digits”', '56 letters and digits' in pg.text_content('#add-status'), pg.text_content('#add-status'))
        pg.fill('#in-address', V4); pg.click('#add-confirm'); pg.wait_for_timeout(700)
        H.check('another version: “an altered form of a real address”', 'altered form of a real address' in pg.text_content('#add-status'), pg.text_content('#add-status'))
        H.check('nothing was added', H.api(pg, '/api/contacts')['body'] == [])
        pg.click('#add-cancel'); pg.wait_for_timeout(200)
        pg.click('#add-contact-btn'); pg.wait_for_timeout(200)
        H.check('opened again: no message, no outline', pg.text_content('#add-status') == '' and not pg.evaluate("document.getElementById('in-address').classList.contains('invalid')"))
        pg.click('#add-cancel')
        # the mailbox peer form
        pg.click('#settings-btn'); pg.wait_for_selector('#swarm-join-addr', timeout=10000)
        pg.fill('#swarm-join-addr', TYPO); pg.fill('#swarm-join-invite', '0' * 32); pg.click('#swarm-join-btn'); pg.wait_for_timeout(700)
        H.check('a mailbox peer with a typo: the same reason, the field outlined', 'has a typo' in pg.text_content('#swarm-join-msg')
                and pg.evaluate("document.getElementById('swarm-join-addr').classList.contains('invalid')"), pg.text_content('#swarm-join-msg'))
        pg.fill('#swarm-join-addr', V4); pg.click('#swarm-join-btn'); pg.wait_for_timeout(700)
        H.check('…another version: “an altered form”', 'altered form' in pg.text_content('#swarm-join-msg'), pg.text_content('#swarm-join-msg'))
        # Spanish
        pg.evaluate("localStorage.setItem('anyonechat.lang', 'es')"); pg.reload(); H.unlock(pg); pg.wait_for_timeout(800)
        msg, red = add(pg, TYPO)
        H.check('in Spanish', 'tiene un error' in msg and red, msg)
        pg.click('#add-cancel')
        # outside the installed app, the tests' made-up addresses are not refused for their address
        r = H.api(pg, '/api/contacts', 'POST', {'petname': 'X', 'address': 'z' * 56 + '.anyone'})
        H.check('a made-up test address is not refused for its address here', (r['body'] or {}).get('error') != 'bad_address', r)
        b.close()
finally:
    net.close()
bad = [e for e in H.errs if 'net::ERR' not in e and 'Failed to load' not in e and 'WebSocket' not in e]
H.check('no page errors', not bad, bad[:5])
H.summary()
