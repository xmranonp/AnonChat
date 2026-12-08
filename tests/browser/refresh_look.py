"""The 1.1.1 visual Refresh (dark theme) and what it must not override: readable text on your own message bubbles (darker gradient,
lighter time and ticks), big-emoji messages without a bubble, the search highlight, image bubbles' thin frame, the narrow-window
message box padding. Part 2 (wip 8): the start screens (welcome card, raised PIN keys), line icons instead of text symbols, the green ring
around an online contact in the header, the light theme with the same shapes (white cards, pale cyan bubbles)."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness as H
import _args
from playwright.sync_api import sync_playwright
OUT = _args.out(__file__)
net = H.Net(['ana', 'bob'])
def lum(rgb):
    c = [v / 255 for v in rgb]
    c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
def ratio(a, b):
    la, lb = sorted([lum(a), lum(b)], reverse=True); return (la + 0.05) / (lb + 0.05)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=_args.CHROME)
        cb = b.new_context(viewport={'width': 1180, 'height': 820}); bob = H.prep(cb, net, 'bob'); H.login(bob)
        ca = b.new_context(viewport={'width': 1180, 'height': 820}); ana = H.prep(ca, net, 'ana')
        ana.wait_for_selector('.welcome-cta'); ana.wait_for_timeout(300)
        w = ana.evaluate("(() => { const cs = (s) => getComputedStyle(document.querySelector(s)); return { card: cs('.welcome-card').backgroundImage, cta: cs('.welcome-cta').backgroundImage, li: cs('.welcome-list li').borderTopLeftRadius }; })()")
        H.check('the welcome screen: its card, the reminders as rounded rows, a filled cyan button', 'gradient' in w['card'] and 'gradient' in w['cta'] and w['li'] == '12px', w)
        ana.click('.welcome-cta'); ana.wait_for_timeout(500)
        k = ana.evaluate("(() => { const cs = (s) => getComputedStyle(document.querySelector(s)); return { key: cs('.pin-key').backgroundImage, radius: cs('.pin-key').borderTopLeftRadius, ok: cs('.pin-key.pin-ok').backgroundImage }; })()")
        H.check('the PIN screen: raised keys, the ✓ key filled cyan', 'gradient' in k['key'] and k['radius'] == '16px' and 'gradient' in k['ok'], k)
        H.pin(ana, 1); H.pin(ana, 1, '111111'); ana.wait_for_timeout(300)
        err = ana.evaluate("(() => { const d = document.querySelector('.pin-dots span'); return [document.querySelector('.pin-error').textContent, getComputedStyle(d).boxShadow]; })()")
        H.check('a PIN that doesn\'t match the first: said so (it used to be cleared at once)', 'match' in err[0].lower(), err)
        ana.set_viewport_size({'width': 1180, 'height': 460}); ana.wait_for_timeout(300)
        top = ana.evaluate("(() => { const s = document.getElementById('pin-screen'); return [Math.round(document.querySelector('.pin-inner').getBoundingClientRect().top), s.scrollHeight > s.clientHeight, getComputedStyle(s).overflowY]; })()")
        H.check('a short window: the PIN card starts on screen and the screen scrolls', top[0] >= 0 and top[2] == 'auto', top)
        ana.set_viewport_size({'width': 1180, 'height': 820})
        H.pin(ana, 2); ana.wait_for_selector('#pin-screen.gone', state='attached', timeout=15000)
        H.add_contact(ana, 'Bob', net.nodes['bob']['addr']); H.add_contact(bob, 'Ana', net.nodes['ana']['addr'])
        H.open_contact(ana, 'Bob'); H.open_contact(bob, 'Ana')
        H.send(ana, 'A plain message to check the colours'); H.send(ana, '🎉')
        H.sees(bob, 'A plain message', 30000); ana.wait_for_timeout(800)
        st = ana.evaluate("""(() => { const out = [...document.querySelectorAll('#conv-body .bubble.out')]; const plain = out.find(b => !b.classList.contains('jumbo')), j = out.find(b => b.classList.contains('jumbo'));
            const cs = (e) => getComputedStyle(e); const stamp = plain.querySelector('.stamp');
            return { bg: cs(plain).backgroundImage, text: cs(plain).color, stamp: stamp ? cs(stamp).color : null, jumboBg: j ? cs(j).backgroundImage + '|' + cs(j).backgroundColor : null }; })()""")
        nums = lambda s: [int(float(x)) for x in s.replace('rgba(', '').replace('rgb(', '').replace(')', '').split(',')[:3]]
        start = (23, 111, 140)          # the gradient's lightest point, #176F8C
        H.check('your bubble: the darker gradient, text at least 4.5:1 where it is lightest', '23, 111, 140' in st['bg'] and ratio(nums(st['text']), start) >= 4.5, [st['bg'], round(ratio(nums(st['text']), start), 2)])
        H.check('…time and ticks readable on it (at least 3:1)', st['stamp'] and ratio(nums(st['stamp']), start) >= 3.0, st['stamp'])
        H.check('a big-emoji message has no bubble', st['jumboBg'] and st['jumboBg'].startswith('none|') and ('rgba(0, 0, 0, 0)' in st['jumboBg']), st['jumboBg'])
        ana.evaluate("document.querySelector('#conv-body .bubble.out').classList.add('search-match')")
        H.check('the search highlight still shows', '0px 0px 0px 2px' in ana.evaluate("getComputedStyle(document.querySelector('#conv-body .bubble.search-match')).boxShadow"))
        ana.evaluate("document.querySelector('#conv-body .bubble.out').classList.remove('search-match')")
        ana.set_viewport_size({'width': 420, 'height': 820}); ana.wait_for_timeout(400)
        H.check('a narrow window keeps the message box\'s small side padding', ana.evaluate("getComputedStyle(document.getElementById('composer')).paddingLeft") == '10px', ana.evaluate("getComputedStyle(document.getElementById('composer')).paddingLeft"))
        ana.set_viewport_size({'width': 1180, 'height': 820}); ana.wait_for_timeout(400)
        dark_rail = ana.evaluate("getComputedStyle(document.getElementById('rail')).backgroundImage")
        ana.evaluate("document.documentElement.classList.add('light')"); ana.wait_for_timeout(300)
        light = ana.evaluate("""(() => { const cs = (s) => getComputedStyle(document.querySelector(s)); return { rail: cs('#rail').backgroundImage, bubble: cs('#conv-body .bubble.out').backgroundImage, radius: cs('#conv-body .bubble.out').borderTopLeftRadius }; })()""")
        H.check('the light theme: the same shapes, pale cyan bubbles, no dark colours', 'gradient' in dark_rail and light['rail'] == 'none' and 'gradient' in light['bubble'] and '221, 243, 252' in light['bubble'] and light['radius'] == '18px', light)
        ana.evaluate("document.documentElement.classList.remove('light')")
        ring = ana.evaluate("getComputedStyle(document.querySelector('#conv-head .conv-av-btn')).outlineStyle + ' ' + getComputedStyle(document.querySelector('#conv-head .conv-av-btn')).outlineOffset")
        row = ana.evaluate("""(() => { const r = [...document.querySelectorAll('#contacts .contact')].find(x => x.textContent.includes('Bob')); const av = r.querySelector('.avatar-wrap > :first-child'), dot = r.querySelector('.presence-dot');
            return { online: r.classList.contains('online'), outline: getComputedStyle(av).outlineStyle, dot: dot ? getComputedStyle(dot).display : 'none', title: r.querySelector('.avatar-wrap').title }; })()""")
        H.check('the contact list: the same ring instead of the dot, the status still in the picture\'s tooltip', row['online'] and row['outline'] == 'solid' and row['dot'] == 'none' and row['title'].lower() == 'online', row)
        H.check('Bob is online: a green ring around his picture in the header', ring == 'solid 2px' and ana.evaluate("document.querySelector('#conv-head .conv-av-btn').classList.contains('online')"), ring)
        glyphs = ana.evaluate("[...document.querySelectorAll('button')].filter(b => b.offsetParent && /[✕✎ⓘ⚑⧉↺▾▴]/.test(b.textContent)).map(b => b.id || b.className)")
        H.check('no text symbols left on buttons; line icons instead', not glyphs and ana.evaluate("!!document.querySelector('#me .icon-btn svg')"), glyphs)
        ana.screenshot(path=OUT + '/chat.png')
        b.close()
finally:
    net.close()
bad = [e for e in H.errs if 'net::ERR' not in e and 'Failed to load' not in e and 'WebSocket' not in e]
H.check('no page errors', not bad, bad[:5])
H.summary()
