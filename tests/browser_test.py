"""Browser tests of the tracker, with Python, Playwright, and Chromium.

Run all tests:   python tests/browser_test.py
Run some tests:  python tests/browser_test.py today import

Each test opens the page in its own browser context, on a local server and with a fixed date. The data is invented.
"""
import copy
import json
import os
import pathlib
import re
import sys
import tempfile
import threading
import time
import traceback
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from concurrent.futures import ThreadPoolExecutor
from playwright.sync_api import sync_playwright
SITE = pathlib.Path(__file__).resolve().parent.parent
KEY = 'nextgen27-camp-v1'
NOW = '2026-12-22T10:00:00'                                    # Tuesday of Week 8

# ---------------------------------------------------------------- invented data
def week(done, energy=0, sleep='', note='', log=None):
    """done and sleep: one character for each day, x is yes."""
    x = {'items': {'weight': [True], 'video': [True]}, 'days': [c == 'x' for c in done], 'ex': {}, 'energy': energy, 'note': note}
    if sleep: x['sleep'] = [c == 'x' for c in sleep]
    if log: x['log'] = log
    return x

# The state of the old tracker (version 2)
V2 = {'v': 2,
    'weeks': {'w1': week('x..x..x', 5, 'x.x.xx.'), 'w2': week('x..xx.x', 5, 'xxx.xx.'), 'w3': week('x..x.xx', 6, 'x.xxxx.'),
        'w4': week('xxxx.x.', 6, 'xxx.xxx'), 'w5': week('xxxx.x.', 5, 'x..xxxx'), 'w6': week('x.x....', 7, 'xxx..xx', 'A sample note.'), 'w7': week('x......', 6, 'xxxx.xx')},
    'weights': [{'d': d, 'kg': k} for d, k in (('2026-11-01', 72), ('2026-11-15', 73), ('2026-11-22', 74), ('2026-11-29', 74.8), ('2026-12-06', 75), ('2026-12-13', 75.4), ('2026-12-17', 75.8), ('2026-12-20', 75.1))],
    'tests': {}, 'rowTests': {'4': 1200}, 'gaps': {'g1': {'status': 'Working', 'streak': 1}, 'g3': {'status': 'Working', 'streak': 3}},
    'videos': {'v1': {'status': 'Done', 'bought': False}}, 'gp': {'inner': 'Why: to see how far the work goes.'},
    'body': [{'d': '2026-11-28', 'kg': 75, 'fat': 15, 'smm': 35, 'mArmR': 3.5, 'mArmL': 3.4, 'visc': 5}],
    'inboxDone': [], 'unit': 'kg', 'cleared': True, 'hard': True, 'seg': 'weight', 't': 1, 'synced': False}

# The state of this tracker (version 3)
V3 = copy.deepcopy(V2)
V3.update({'v': 3, 'unit': 'lb', 'knee': 'protect', 'kneeD': '2026-12-03', 'seg': 'load', 'saved': '2026-12-20', 'sound': True, 'theme': '', 'names': {},
    'lifts': {'squat': [{'d': d, 'w': w, 'u': 'lb', 'r': r, 'rpe': 8} for d, w, r in (('2026-12-03', 135, 6), ('2026-12-10', 145, 6), ('2026-12-17', 155, 5))],
        'pullup': [{'d': '2026-12-14', 'w': 0, 'u': 'lb', 'r': 8, 'rpe': 8}], 'curl': [{'d': '2026-12-14', 'w': 25, 'u': 'lb', 'r': 10, 'rpe': 8}]},
    'pains': [{'d': '2026-12-02', 'part': 'right knee', 'lvl': 4, 'note': 'A sample entry.'}], 'marks': {'pull': {'8': 9}, 'jump': {}, 'pace': {}}})
V3['weeks']['w5']['log'] = {'0': {'rpe': 6, 'min': 60, 'en': 6}, '1': {'rpe': 7, 'min': 90, 'en': 5, 'note': 'Frame first, then shrimp.'}, '3': {'rpe': 7, 'min': 60, 'en': 6}, '5': {'rpe': 8, 'min': 60, 'en': 5}}
V3['weeks']['w6']['log'] = {'0': {'rpe': 6, 'min': 60, 'en': 7}, '2': {'rpe': 8, 'min': 90, 'en': 7, 'pain': 4, 'part': 'right knee', 'note': 'Keep the elbows in.'}}
V3['weeks']['w8'] = week('x......', 0, 'xx.....', '', {'0': {'rpe': 6, 'min': 55, 'en': 7, 'note': 'A sample note.'}})
V3['weeks']['w8']['items'] = {'weight': [True]}

# ---------------------------------------------------------------- tools

class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=str(SITE), **k)
    def log_message(self, *a): pass
    def do_GET(self):
        page = self.path.split('?')[0] in ('/', '/index.html')
        if self.server.delay and page: time.sleep(self.server.delay)
        try: self.send_error(503) if self.server.down and page else super().do_GET()
        except Exception: pass
H.extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.webmanifest': 'application/manifest+json', '.js': 'text/javascript'}
def serve():
    s = ThreadingHTTPServer(('127.0.0.1', 0), H)
    s.delay, s.down = 0, False
    s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, 'http://localhost:%d/' % s.server_port
SRV, URL = serve()

FAKE = """
window.__db = {docs:%s, subs:{}, sets:0, fail:%s};
window.claude = {use:function(n){
  if (%s) return Promise.resolve(null);
  if (n === 'user') return Promise.resolve({id:function(){ return Promise.resolve('u1'); }});
  return Promise.resolve({doc:function(p){ return {
    get:function(){ return Promise.resolve(snap(p)); },
    set:function(b){ if (__db.fail) return Promise.reject({code:'denied'}); __db.sets++; __db.docs[p] = JSON.parse(JSON.stringify(b)); return Promise.resolve(); },
    onSnapshot:function(ok){ (__db.subs[p] = __db.subs[p] || []).push(ok); setTimeout(function(){ ok(snap(p)); }, 0); return function(){}; } }; }});
}};
function snap(p){ var d = __db.docs[p]; return {exists:!!d, data:function(){ return d; }, metadata:{hasPendingWrites:false}}; }
window.__fire = function(p, d){ __db.docs[p] = d; (__db.subs[p] || []).forEach(function(f){ f(snap(p)); }); };
"""

class Pg:
    """One page in one new context."""
    def __init__(self, b, state=None, raw=None, w=390, h=844, now=NOW, tz='America/Toronto', dark=False, sw='block', init=None, clock='fixed', hash='', mobile=True, url=None, fonts=lambda r: r.abort()):
        self.ctx = b.new_context(viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile, **({'timezone_id': tz} if tz else {}), locale='en-CA', color_scheme='dark' if dark else 'light', service_workers=sw, permissions=['clipboard-read', 'clipboard-write'])
        self.ctx.route(re.compile(r'https://fonts\.'), fonts)
        data = raw if raw is not None else (json.dumps(state) if state is not None else None)
        if data is not None: self.ctx.add_init_script("if(!sessionStorage.k){sessionStorage.k=1;localStorage.setItem('%s', %s);}" % (KEY, json.dumps(data)))
        if init: self.ctx.add_init_script(init)
        self.errs = []
        self.fails = []
        self.n = 0
        self.p = self.page(clock, now)
        self.url = url or URL
        self.p.goto(self.url + hash, wait_until='domcontentloaded')
        self.p.wait_for_function("document.querySelector('.view:not([hidden])')")
    def page(self, clock=None, now=None):
        p = self.ctx.new_page()
        p.set_default_timeout(4000)
        p.set_default_navigation_timeout(20000)
        p.on('pageerror', lambda e: self.errs.append('page: ' + str(e)[:300]))
        p.on('console', lambda m: self.errs.append('console: ' + m.text[:200]) if m.type == 'error' and 'ERR_FAILED' not in m.text and 'Failed to load resource' not in m.text else None)
        if clock == 'fixed': p.clock.set_fixed_time(now)
        elif clock == 'install': p.clock.install(time=now)
        return p
    def ok(self, c, text, got=None):
        self.n += 1
        if not c: self.fails.append(text + ('' if got is None else '   got: ' + repr(got)[:300]))
    def eq(self, a, b, text): self.ok(a == b, text + '   expected: ' + repr(b)[:200], a)
    def st(self, key=''): return json.loads(self.p.evaluate("k=>localStorage.getItem(k)", KEY + key) or 'null')
    def js(self, s, *a): return self.p.evaluate(s, *a)
    def go(self, h):
        self.p.evaluate("h=>{location.hash='#'+h}", h)
        self.p.wait_for_function("h=>!document.getElementById('view-'+h).hidden", arg=h)
    def tap(self, sel, i=0): self.p.locator('.view:not([hidden]) ' + sel + ', #timerBox ' + sel).nth(i).click()
    def txt(self, sel='.view:not([hidden])'): return self.p.locator(sel).first.inner_text()
    def open(self, id):
        if not self.js("id=>document.querySelector('.view:not([hidden]) details[data-id=\"'+id+'\"]').open", id): self.p.locator('.view:not([hidden]) details[data-id="%s"]>summary' % id).click()
    def day(self, w, d):
        self.js("([w,d])=>{var b=document.createElement('button');b.setAttribute('data-act','goday');b.setAttribute('data-w',w);b.setAttribute('data-d',d);b.id='zz';document.body.appendChild(b);b.click();b.remove();}", [w, d])
        self.p.wait_for_function("!document.getElementById('view-today').hidden")
    def clip(self): return self.js("navigator.clipboard.readText()")
    def done(self):
        for e in self.errs: self.fails.append(e)
        self.ctx.close()
        return self.n, self.fails

def S(**k):
    x = copy.deepcopy(V3)
    x.update({'knee': 'clear', 'kneeW': 6})
    x.update(k)
    return x
def tmp(obj, name='b.json'):
    f = pathlib.Path(tempfile.mkdtemp()) / name
    f.write_text(obj if isinstance(obj, str) else json.dumps(obj), encoding='utf-8')
    return str(f)

# ---------------------------------------------------------------- data
def t_migrate(b):
    g = Pg(b, V2)
    s = g.st()
    g.eq(s['v'], 3, 'the state is version 3')
    g.eq(g.st('-v2'), V2, 'the copy of the old data is complete')
    for k in ('weights', 'rowTests', 'gaps', 'gp', 'unit', 'cleared', 'hard'): g.eq(s[k], V2[k], 'kept: ' + k)
    for w in V2['weeks']:
        for k in ('days', 'items', 'energy', 'note', 'sleep'): g.eq(s['weeks'][w].get(k), V2['weeks'][w].get(k), 'kept: %s %s' % (w, k))
    g.eq(s['knee'], 'protect', 'the knee status starts with protect')
    g.eq(len(s['body']), 1, 'the body scan is there')
    g.eq(g.txt('h1'), 'Study and easy row', 'Tuesday of Week 8 has no class')
    g.ok('No class until the physiotherapist allows it' in g.txt(), 'the alert of the knee')
    g.p.reload()
    g.p.wait_for_selector('h1')
    g.eq(g.st()['weights'], s['weights'], 'the same data after a new load')
    g.eq(g.st('-v2'), V2, 'the copy stays')
    return g.done()

def t_import(b):
    g = Pg(b)
    g.ok('First visit' in g.txt(), 'the first visit card')
    g.go('data')
    g.ok('This device has no data' in g.txt(), 'no data text')
    g.p.set_input_files('#ifile', tmp(V2))
    g.p.wait_for_function("document.getElementById('imsg').textContent.length>0")
    g.ok('The backup is on this device now' in g.txt('#imsg'), 'the message after the import', g.txt('#imsg'))
    g.eq(len(g.st()['weights']), 8, '8 weights')
    g.ok('Replace' not in g.txt(), 'no question on a new device')
    # a second file on a device with data: the page asks
    o = copy.deepcopy(V3)
    o['weeks'] = {'w8': V3['weeks']['w8'], 'w7': {'days': [False, True] + [False] * 5, 'items': {}, 'ex': {}, 'energy': 0, 'note': 'Second device'}}
    o['weights'] = [{'d': '2026-12-21', 'kg': 75.0}]
    o['t'] = 5
    before = g.st()
    g.p.set_input_files('#ifile', tmp(o))
    g.p.wait_for_selector('[data-act=impmerge]')
    g.eq(g.st(), before, 'nothing changes before the decision')
    g.tap('[data-act=impcancel]')
    g.eq(g.st(), before, 'cancel changes nothing')
    g.p.set_input_files('#ifile', tmp(o))
    g.p.wait_for_selector('[data-act=impmerge]')
    g.tap('[data-act=impmerge]')
    s = g.st()
    g.eq(len(s['weights']), 9, 'merge keeps the weights of the two')
    g.eq(s['weeks']['w7']['days'], [True, True] + [False] * 5, 'merge keeps the days of the two')
    g.ok('Second device' in s['weeks']['w7']['note'], 'merge keeps the notes')
    g.eq(sorted(s['lifts']), ['curl', 'pullup', 'squat'], 'merge keeps the lifts')
    g.ok('Look at Body status' not in g.txt('#imsg'), 'no note, because the body status is the same', g.txt('#imsg'))
    # the copy from before the import: a tap only shows it, and there is always a way back
    g.tap('[data-act=undo]')
    g.eq(g.st(), s, 'the first tap changes nothing')
    g.ok('The copy of December 22 has' in g.txt() and '8 weights' in g.txt() and '9 weights' in g.txt(), 'the page shows the two')
    g.tap('[data-act=impreplace]')
    u = g.st()
    g.eq(len(u['weights']), 8, 'the weights of the copy are back')
    g.eq(u['weeks']['w7']['days'], before['weeks']['w7']['days'], 'the days of the copy are back')
    g.tap('[data-act=undo]')
    g.tap('[data-act=impreplace]')
    g.eq(len(g.st()['weights']), 9, 'the way back to the later data')
    g.p.set_input_files('#ifile', tmp(o))
    g.p.wait_for_selector('[data-act=impreplace]')
    g.tap('[data-act=impreplace]')
    g.eq(len(g.st()['weights']), 1, 'replace keeps only the backup')
    # text that is not a backup
    s = g.st()
    g.open('d-paste')
    g.p.locator('textarea[data-draft=i-t]').fill('hello')
    g.tap('[data-act=paste]')
    g.ok('not a backup' in g.txt('#imsg'), 'a wrong text gives a message')
    g.eq(g.st(), s, 'a wrong text changes nothing')
    g.p.locator('textarea[data-draft=i-t]').fill('{"a":1}')
    g.tap('[data-act=paste]')
    g.ok('not a backup' in g.txt('#imsg'), 'a wrong object gives a message')
    g.p.locator('textarea[data-draft=i-t]').fill(json.dumps(V2))
    g.tap('[data-act=paste]')
    g.ok(g.p.locator('[data-act=impmerge]').count() == 1, 'pasted text gives the same question')
    g.tap('[data-act=impcancel]')
    # the backup file
    with g.p.expect_download() as dl: g.tap('[data-act=savefile]')
    f = dl.value
    g.ok(re.match(r'nextgen27-backup-2026-12-22\.json', f.suggested_filename) is not None, 'the file name', f.suggested_filename)
    x = json.loads(pathlib.Path(f.path()).read_text(encoding='utf-8'))
    g.eq(x['weights'], s['weights'], 'the file has the data')
    g.eq(g.st()['saved'], '2026-12-22', 'the date of the backup')
    g.tap('[data-act=copyall]')
    g.eq(json.loads(g.clip())['weights'], s['weights'], 'the copied text has the data')
    # clear: two taps
    g.tap('[data-act=clear]')
    g.ok('Tap again' in g.txt(), 'the first tap only asks')
    g.eq(len(g.st()['weights']), 1, 'the first tap deletes nothing')
    g.tap('[data-act=clear]')
    g.eq(len(g.st()['weights']), 1, 'the second half of a double tap does not count')
    g.p.clock.set_fixed_time('2026-12-22T10:00:02')
    g.tap('[data-act=clear]')
    g.eq(g.js("Object.keys(localStorage).filter(k=>k.indexOf('nextgen27')===0)"), [], 'all data is cleared')
    g.go('today')
    g.ok('First visit' in g.txt(), 'the first visit card is back')
    return g.done()

def t_profile(b):
    pr = {'kind': 'profile', 'names': {'tue': 'Coach A', 'wed': 'Coach B', 'away': 'Academy C', 'knee': 'right knee'}, 'pains': [{'d': '2026-11-01', 'part': 'left elbow', 'lvl': 6, 'note': 'x'}], 'marks': {'pace': {'1': 1.5}}, 'gp': {'inner': 'Why: a test.'}}
    g = Pg(b, S())
    g.go('data')
    g.p.set_input_files('#ifile', tmp(pr))
    g.p.wait_for_function("document.getElementById('imsg').textContent.length>0")
    s = g.st()
    g.eq(s['names']['tue'], 'Coach A', 'the name')
    g.eq(len(s['pains']), 2, 'the injury log has the two entries')
    g.eq(s['marks']['pace'], {'1': 1.5}, 'the match pace')
    g.ok('Why: a test.' in s['gp']['inner'] and 'how far' in s['gp']['inner'], 'the notes of the two')
    g.eq(len(s['weights']), 8, 'the profile removes nothing')
    g.p.set_input_files('#ifile', tmp(pr))
    g.p.wait_for_timeout(300)
    z = g.st()
    g.eq(len(z['pains']), 2, 'no second copy of an injury')
    g.eq(z['gp'], s['gp'], 'no second copy of the notes')
    g.go('today')
    g.eq(g.txt('h1'), 'BJJ, Coach A (light)', 'the title has the name')
    g.go('status')
    g.ok('Right knee' in g.txt(), 'the name of the knee')
    g.go('data')
    g.open('d-names')
    g.p.locator('input[data-k=tue]').fill('')
    g.p.locator('input[data-k=wed]').fill('<b>Bad</b>')
    g.p.locator('input[data-k=wed]').blur()
    g.go('today')
    g.eq(g.txt('h1'), 'BJJ, Tuesday class (light)', 'an empty name gives the usual title')
    g.day(8, 2)
    g.eq(g.txt('h1'), 'BJJ, <b>Bad</b> (light)', 'a name is only text')
    return g.done()

# ---------------------------------------------------------------- today
def t_today(b):
    g = Pg(b, S())
    g.day(8, 3)
    g.eq(g.txt('h1'), 'Power day', 'Thursday')
    L = g.js("CampPlan.dayPlan(8,3,{elbow:true,hard:true,knee:'clear',names:{}}).blocks.map(b=>[b.key,b.lines.length])")
    k, n = L[0]
    g.open('b-' + k)
    for i in range(n): g.tap('[data-act=ex]', i)
    g.eq(len(g.st()['weeks']['w8']['ex']['d3']), n, 'each line has a tick')
    g.ok(g.js("document.querySelector('.strip i').className").endswith(' on'), 'the bar of the block is full')
    g.ok('Done' in g.txt('details[data-id=b-%s]>summary' % k), 'the block shows Done')
    g.ok(g.js("document.querySelector('details[data-id=b-%s]').open" % k), 'the block stays open')
    g.tap('[data-act=ex]', 0)
    g.eq(len(g.st()['weeks']['w8']['ex']['d3']), n - 1, 'a second tap removes the tick')
    g.tap('[data-act=done]')
    g.eq(g.st()['weeks']['w8']['days'][3], True, 'the day is done')
    g.eq(g.st()['weeks']['w8']['snap']['3'], {'e': 1, 'h': 1, 'k': 'clear', 'w': 6, 't': 0}, 'the body status of the day')
    g.tap('[data-act=log][data-f=rpe][data-v="8"]')
    g.tap('[data-act=log][data-f=en][data-v="6"]')
    m0 = g.js("+document.getElementById('lmin').value")
    g.tap('[data-act=mins][data-v="5"]')
    g.p.locator('#view-today [data-chg=pain]').select_option('3')
    g.p.locator('#view-today [data-chg=part]').fill('left wrist')
    g.p.locator('#view-today [data-chg=part]').blur()
    g.p.locator('#lnote').fill('Keep the hips close.')
    g.p.wait_for_timeout(650)
    g.eq(g.st()['weeks']['w8']['log']['3'], {'rpe': 8, 'en': 6, 'min': m0 + 5, 'pain': 3, 'part': 'left wrist', 'note': 'Keep the hips close.'}, 'the record')
    g.eq(g.js("CampPlan.dayLoad(JSON.parse(localStorage.getItem('%s')),8,3)" % KEY), 8 * (m0 + 5), 'the load is minutes × effort')
    g.tap('[data-act=copyday]')
    c = g.clip()
    g.ok('Date: 2026-12-24' in c and 'Key Takeaway: Keep the hips close.' in c and 'Injury Flag: Yes, left wrist, 3 of 10' in c, 'the text for Notion', c)
    g.tap('[data-act=done]')
    g.ok('3' not in (g.st()['weeks']['w8'].get('log') or {}), 'undo removes the record from the load')
    g.eq(g.st()['weeks']['w8']['days'][3], False, 'the day is not done')
    g.tap('[data-act=done]')
    g.eq(g.st()['weeks']['w8']['log']['3']['note'], 'Keep the hips close.', 'the record comes back')
    g.ok('off' not in g.st()['weeks']['w8'], 'no second copy of the record')
    g.tap('[data-act=log][data-f=rpe][data-v="8"]')
    g.ok('rpe' not in g.st()['weeks']['w8']['log']['3'], 'a second tap clears the value')
    # a fast close: the text is saved without the wait
    g.p.locator('#lnote').fill('Last word.')
    g.js("window.dispatchEvent(new Event('pagehide'))")
    g.eq(g.st()['weeks']['w8']['log']['3']['note'], 'Last word.', 'the text is saved when the page closes')
    # today: tired gives the light version
    g.tap('[data-act=today]')
    g.eq(g.txt('h1'), 'BJJ, Tuesday class (light)', 'back to today')
    g.ok('go' in g.js("document.querySelector('[data-act=done]').className"), 'the yellow button is only for today')
    g.day(8, 0)
    g.ok(g.p.locator('[data-act=ready]').count() == 0, 'no question on a different day')
    h = Pg(b, S(), now='2027-01-07T10:00:00')
    h.eq(h.txt('h1'), 'Power day', 'Week 10, Thursday')
    m = h.txt('.sum')
    h.tap('[data-act=ready][data-v="1"]')
    h.ok(h.txt('.sum') != m and 'light version' in h.txt(), 'tired: the light version', h.txt('.sum'))
    h.eq(h.st()['weeks']['w10']['ready'][3], 1, 'the answer is saved')
    h.tap('[data-act=ready][data-v="1"]')
    h.eq(h.txt('.sum'), m, 'a second tap: the full plan')
    # rest day: an extra session
    h.day(10, 6)
    h.open('log')
    h.tap('[data-act=log][data-f=rpe][data-v="4"]')
    h.eq(h.st()['weeks']['w10']['log']['6'], {'rpe': 4, 'min': 30}, 'an extra session on a rest day')
    h.eq(h.js("CampPlan.dayLoad(JSON.parse(localStorage.getItem('%s')),10,6)" % KEY), 120, 'its load')
    g.fails += h.done()[1]
    g.n += h.n
    return g.done()

LF = 'details[data-id=b-strength] [data-act=lift]'
def t_lift(b):
    g = Pg(b, S(), now='2027-01-07T18:00:00')
    g.open('b-strength')
    g.ok('155 lb' in g.txt(LF), 'the last weight', g.txt(LF))
    g.tap(LF)
    g.ok('Last: 155 lb, 5 reps, effort 8, on Dec 17.' in g.txt('.liftform'), 'the text of the last record', g.txt('.liftform'))
    I = g.p.locator('.liftform input')
    g.eq(I.nth(0).input_value(), '155', 'the suggested weight')
    I.nth(0).fill('-4')
    g.tap('[data-act=liftsave]')
    g.eq(len(g.st()['lifts']['squat']), 3, 'a wrong weight is not saved')
    I.nth(0).fill('160')
    I.nth(1).fill('6')
    g.p.locator('.liftform select').select_option('8')
    g.tap('[data-act=liftsave]')
    g.eq(g.st()['lifts']['squat'][-1], {'d': '2027-01-07', 'w': 160, 'u': 'lb', 'r': 6, 'rpe': 8}, 'the record')
    g.ok(any(k.startswith('strength:') for k in g.st()['weeks']['w10']['ex']['d3']), 'the line has a tick')
    g.ok('160 lb' in g.txt(LF), 'the button shows the record')
    g.tap(LF)
    g.eq(I.nth(1).input_value(), '6', 'the form shows the record')
    g.tap(LF)
    g.js("location.hash='#progress'")
    g.tap('[data-act=seg][data-v=tests]')
    g.open('l-squat')
    g.ok('160 lb × 6' in g.txt('details[data-id=l-squat]'), 'Progress shows the record')
    g.tap('details[data-id=l-squat] [data-act=liftdel]')
    g.eq(len(g.st()['lifts']['squat']), 3, 'delete the record')
    # the next session: more weight after a full set
    x = S()
    x['lifts']['squat'][-1]['r'] = 6
    h = Pg(b, x, now='2027-01-07T18:00:00')
    h.open('b-strength')
    h.ok('add weight' in h.txt(LF) and '165 lb' in h.txt(LF), 'the page suggests more weight', h.txt(LF))
    h.go('data')
    h.tap('[data-act=unit][data-v=kg]')
    h.go('today')
    h.open('b-strength')
    h.ok(' kg' in h.txt(LF), 'the unit changes', h.txt(LF))
    g.fails += h.done()[1]
    g.n += h.n
    return g.done()

def t_move(b):
    g = Pg(b, S())
    g.day(10, 3)
    g.open('b-prime')
    g.tap('[data-act=ex]', 0)
    g.p.locator('#mv').select_option('4')
    s = g.st()['weeks']['w10']
    g.eq(s['order'], [0, 1, 2, 4, 3, 5, 6], 'the 2 days change places')
    g.ok('Easy cardio' in g.txt('h1'), 'Thursday has the Friday session', g.txt('h1'))
    g.ok('Moved from Friday' in g.txt(), 'the text of the move')
    g.day(10, 4)
    g.eq(g.txt('h1'), 'Power day', 'Friday has the Power day')
    g.open('b-prime')
    g.eq(g.js("document.querySelector('[data-act=ex]').getAttribute('aria-pressed')"), 'true', 'the ticks move with the session')
    g.tap('[data-act=done]')
    g.eq(g.st()['weeks']['w10']['days'][4], True, 'done on Friday')
    g.p.locator('#mv').select_option('reset')
    g.ok('order' not in g.st()['weeks']['w10'], 'back to the plan')
    g.eq(g.txt('h1'), 'Easy cardio or rest', 'Friday has the plan again')
    return g.done()

# ---------------------------------------------------------------- week, status, more
def t_week(b):
    g = Pg(b, S(), hash='#week')
    g.eq(g.txt('.wkhead h2'), 'Week 8', 'the current week')
    g.ok('1 of 5 sessions done' in g.txt(), 'the count', g.txt('.tally'))
    g.tap('[data-act=wdone]', 1)
    g.eq(g.st()['weeks']['w8']['days'][1], True, 'the box marks the day')
    g.ok('2 of 5' in g.txt('.tally'), 'the new count')
    g.open('w-tasks')
    g.tap('[data-act=task]', 0)
    g.eq(sum(map(lambda v: sum(map(bool, v)), g.st()['weeks']['w8']['items'].values())), 2, 'a task has a tick')
    g.open('w-energy')
    g.tap('[data-act=night]', 3)
    g.eq(g.st()['weeks']['w8']['sleep'], [True, True, False, True, False, False, False], 'the night')
    g.ok(g.p.locator('[data-act=energy]').count() == 0, 'the mean replaces the scale')
    g.open('w-note')
    g.p.locator('#wnote').fill('A light week.')
    g.p.wait_for_timeout(650)
    g.eq(g.st()['weeks']['w8']['note'], 'A light week.', 'the note')
    g.tap('[data-act=copyweek]')
    c = g.clip()
    g.ok('Week Start: 2026-12-21' in c and 'A light week.' in c and 'Tier 1 gaps' in c, 'the text for the Weekly Review', c)
    g.tap('[data-act=wstep][data-v="1"]')
    g.eq(g.txt('.wkhead h2'), 'Week 9', 'the next week')
    g.open('w-energy')
    g.tap('[data-act=energy][data-v="6"]')
    g.eq(g.st()['weeks']['w9']['energy'], 6, 'the energy without a record')
    g.tap('[data-act=wnow]')
    g.eq(g.txt('.wkhead h2'), 'Week 8', 'back to the current week')
    g.tap('.dayrow .open', 3)
    g.p.wait_for_function("!document.getElementById('view-today').hidden")
    g.eq(g.txt('h1'), 'Power day', 'a day opens in Today')
    g.go('week')
    g.eq(g.txt('.wkhead h2'), 'Week 8', 'the week stays')
    g.go('today')
    g.ok('Tuesday, December 22' in g.txt('.dayhead'), 'Today opens the day of today', g.txt('.dayhead'))
    g.go('plan')
    g.p.locator('details[data-id="pl-weeks"]>summary, #allWeeks').first.evaluate("e=>{e.closest('details').open=true}")
    g.tap('[data-act=gow]', 19)
    g.p.wait_for_function("!document.getElementById('view-week').hidden")
    g.eq(g.txt('.wkhead h2'), 'Week 20', 'the plan opens Week 20')
    return g.done()

def t_status(b):
    g = Pg(b, S(knee='protect', kneeW=0, hard=True), hash='#status')
    g.ok(g.p.locator('[data-act=knee]').count() == 1, 'only one step')
    g.eq(g.js("document.querySelector('[data-act=knee]').disabled"), True, 'the step is locked')
    n = g.p.locator('[data-act=kchk]').count()
    g.ok(n >= 3, 'the conditions', n)
    for i in range(n - 1): g.tap('[data-act=kchk]', i)
    g.eq(g.js("document.querySelector('[data-act=knee]').disabled"), True, 'locked until each point is confirmed')
    g.tap('[data-act=kchk]', n - 1)
    g.tap('[data-act=knee]')
    s = g.st()
    g.eq((s['knee'], s['kneeD'], s['kneeW']), ('return', '2026-12-22', 0), 'the new status')
    g.eq(g.js("document.querySelector('[data-act=knee][data-v=clear]').disabled"), True, 'the next step is locked again')
    g.ok('the hard rounds start only when the knee status is Clear' in g.txt(), 'the text of the hard rounds')
    g.go('today')
    g.ok('BJJ, Tuesday class' in g.txt('h1'), 'return: the class is back')
    g.ok('Knee status: return' in g.txt(), 'the alert')
    g.go('status')
    for i in range(g.p.locator('[data-act=kchk]').count()): g.tap('[data-act=kchk]', i)
    g.tap('[data-act=knee][data-v=clear]')
    s = g.st()
    g.eq((s['knee'], s['kneeW']), ('clear', 8), 'clear, and the week of the clearance')
    g.tap('[data-act=knee][data-v=protect]')
    g.eq(g.st()['knee'], 'protect', 'back to protect needs no conditions')
    g.tap('[data-act=elbow]')
    g.eq(g.st()['cleared'], False, 'the elbow switch')
    g.day(8, 0)
    g.eq(g.js("[].map.call(document.querySelectorAll('#view-today .blk>summary b'),e=>e.textContent)"), g.js("CampPlan.dayPlan(8,0,{elbow:false,hard:true,knee:'protect',names:{}}).blocks.map(b=>b.name)"), 'the session changes with the elbow status')
    g.go('status')
    g.tap('[data-act=hard]')
    g.eq(g.st()['hard'], False, 'the switch of the hard rounds')
    g.open('s-add')
    g.tap('[data-act=psave]')
    g.ok('Enter the body part' in g.txt('#pmsg'), 'the body part is necessary')
    g.p.locator('[data-draft=p-p]').fill('left hand')
    g.p.locator('[data-draft=p-l]').fill('2')
    g.p.locator('[data-draft=p-n]').fill('A jam.')
    g.tap('[data-act=psave]')
    g.eq(g.st()['pains'][-1], {'d': '2026-12-22', 'part': 'left hand', 'lvl': 2, 'note': 'A jam.'}, 'the entry')
    g.ok('Left hand, 2 of 10' in g.txt(), 'the list shows it')
    g.tap('[data-act=pdel]', 0)
    g.eq(len(g.st()['pains']), 1, 'delete the entry')
    return g.done()

def t_pages(b):
    g = Pg(b, S(), hash='#videos')
    g.tap('[data-act=vid][data-v=Watching]', 1)
    g.eq(g.st()['videos']['v2']['status'], 'Watching', 'the status of a video')
    g.tap('[data-act=bought]', 0)
    g.ok(any(v.get('bought') for v in g.st()['videos'].values()), 'bought')
    g.go('gameplan')
    g.open('g-inner')
    g.p.locator('#gp-inner').fill('Why: a new line.\nGoal: calm.')
    g.p.wait_for_timeout(650)
    g.eq(g.st()['gp']['inner'], 'Why: a new line.\nGoal: calm.', 'the notes of the game plan')
    g.go('more')
    g.ok('You have notes in 1 of 10 parts' in g.txt(), 'More shows the notes')
    g.eq(g.p.locator('#view-more a').count(), 9, '9 pages')
    for h in ('weight', 'tests', 'gaps'):
        g.js("h=>{location.hash='#'+h}", h)
        g.p.wait_for_timeout(80)
        g.eq(g.js("document.querySelector('.segs [aria-pressed=true]').getAttribute('data-v')"), h, 'the old link #' + h)
    g.js("location.hash='#backup'")
    g.p.wait_for_timeout(80)
    g.ok(not g.js("document.getElementById('view-data').hidden"), 'the old link #backup')
    for h in ('constructor', 'toString', 'nothing', '%E0%A4%A'):
        g.js("h=>{location.hash='#'+h}", h)
        g.p.wait_for_timeout(80)
        g.ok(not g.js("document.getElementById('view-today').hidden"), 'an unknown link opens Today: ' + h)
    g.go('more')
    g.tap('a[href="#fuel"]')
    g.p.wait_for_function("!document.getElementById('view-fuel').hidden")
    g.tap('a.back')
    g.p.wait_for_function("!document.getElementById('view-more').hidden")
    g.p.go_back()
    g.p.wait_for_function("!document.getElementById('view-fuel').hidden")
    g.ok(True, 'the back button of the browser')
    g.go('data')
    g.tap('[data-act=theme][data-v=dark]')
    g.eq(g.js("getComputedStyle(document.body).backgroundColor"), 'rgb(0, 0, 0)', 'the dark theme')
    g.p.reload()
    g.p.wait_for_selector('#view-data h2')
    g.eq(g.js("document.documentElement.getAttribute('data-theme')"), 'dark', 'the theme stays')
    g.tap('[data-act=theme][data-v=light]')
    g.eq(g.js("getComputedStyle(document.body).backgroundColor"), 'rgb(255, 255, 255)', 'the light theme')
    return g.done()

# ---------------------------------------------------------------- progress
def t_progress(b):
    g = Pg(b, S(seg='weight'), hash='#progress')
    V = g.p.locator('[data-draft=w-v]')
    g.tap('[data-act=wsave]')
    g.ok('Enter your weight' in g.txt('#wmsg'), 'an empty weight')
    V.fill('20')
    g.tap('[data-act=wsave]')
    g.ok('Check the number' in g.txt('#wmsg'), 'a weight that is too small')
    V.fill('166.4')
    g.tap('[data-act=wsave]')
    w = g.st()['weights'][-1]
    g.eq((w['d'], round(w['kg'], 1)), ('2026-12-22', 75.5), 'the weight in kg')
    g.ok('166.4' in g.txt('.figs'), 'the new weight shows')
    g.eq(V.input_value(), '', 'the field is empty again')
    g.p.locator('[data-draft=w-d]').fill('2026-12-22')
    V.fill('167')
    g.tap('[data-act=wsave]')
    g.eq(len(g.st()['weights']), 9, 'one weight for each date')
    g.open('p-we')
    g.tap('[data-act=wdel]', 0)
    g.eq(len(g.st()['weights']), 8, 'delete a weight')
    g.p.locator('#toast [data-act=undel]').click()
    g.eq(len(g.st()['weights']), 9, 'Undo puts the weight back')
    g.ok('It is back' in g.txt('#toast'), 'the message', g.txt('#toast'))
    g.tap('[data-act=wdel]', 0)
    g.eq(len(g.st()['weights']), 8, 'delete it again')
    r0 = g.txt('#out-weight')
    g.p.locator('svg[data-scrub=weight]').focus()
    g.p.keyboard.press('ArrowLeft')
    r1 = g.txt('#out-weight')
    g.ok(r0 != r1, 'the arrow key selects a different point', r1)
    bx = g.p.locator('svg[data-scrub=weight]').bounding_box()
    g.p.touchscreen.tap(bx['x'] + 40, bx['y'] + 60)
    g.ok('November' in g.txt('#out-weight'), 'a tap selects the first points', g.txt('#out-weight'))
    g.tap('[data-act=seg][data-v=load]')
    g.ok('Week 8' in g.txt('#out-load'), 'the load chart starts with this week', g.txt('#out-load'))
    g.p.locator('svg[data-scrub=load]').focus()
    g.p.keyboard.press('ArrowRight')
    g.ok('Week 9' in g.txt('#out-load') and 'plan' in g.txt('#out-load'), 'the next week shows the plan', g.txt('#out-load'))
    g.tap('[data-act=seg][data-v=body]')
    g.tap('[data-act=bsave]')
    g.ok('Enter one value' in g.txt('#bmsg'), 'an empty scan')
    g.p.locator('[data-draft=b-fat]').fill('99')
    g.tap('[data-act=bsave]')
    g.ok('Check the body fat' in g.txt('#bmsg'), 'a value out of range', g.txt('#bmsg'))
    g.p.locator('[data-draft=b-fat]').fill('14.5')
    g.p.locator('[data-draft=b-smm]').fill('35.3')
    g.p.locator('[data-draft=b-kg]').fill('75.4')
    g.tap('[data-act=bsave]')
    g.eq(g.st()['body'][-1], {'d': '2026-12-22', 'kg': 75.4, 'fat': 14.5, 'smm': 35.3}, 'the scan')
    g.ok('−0.5 points' in g.txt('.figs'), 'the change', g.txt('.figs'))
    g.open('p-be')
    g.tap('[data-act=bdel]', 0)
    g.eq(len(g.st()['body']), 1, 'delete the scan')
    g.tap('[data-act=seg][data-v=tests]')
    def put(sel, x, key=None):
        f = g.p.locator(sel)
        f.fill(x)
        f.press(key) if key else f.blur()
        g.p.wait_for_timeout(120)
        return g.p.locator(sel).input_value()
    put('[data-row="8"]', '1236')
    g.eq(g.st()['rowTests'], {'4': 1200, '8': 1236}, 'the row test')
    g.ok('Test pace' in g.txt() and '2:01' in g.txt(), 'the paces')
    g.eq(put('[data-row="8"]', '12360'), '1236', 'a wrong value: the field shows the saved test')
    g.ok('Enter a value from 500 to 2000' in g.txt('#toast'), 'and a message', g.txt('#toast'))
    g.eq(g.st()['rowTests'], {'4': 1200, '8': 1236}, 'and the saved test stays')
    put('[data-row="8"]', '1250', 'Enter')
    g.ok('2:00' in g.txt(), 'the Enter key shows the new paces at once')
    put('[data-row="8"]', '')
    g.eq(g.st()['rowTests'], {'4': 1200}, 'an empty field deletes the test')
    g.open('t-pull')
    put('[data-mark=pull][data-w="16"]', '11')
    g.eq(g.st()['marks']['pull'], {'8': 9, '16': 11}, 'the pull-up test')
    g.eq(put('[data-mark=pull][data-w="16"]', '500'), '11', 'a wrong number of pull-ups')
    g.eq(g.st()['marks']['pull'], {'8': 9, '16': 11}, 'changes nothing')
    g.tap('[data-act=seg][data-v=gaps]')
    g.tap('[data-act=gapok][data-g=g2]')
    g.tap('[data-act=gapok][data-g=g2]')
    g.eq(g.st()['gaps']['g2'], {'status': 'Working', 'streak': 2}, 'two live rounds')
    g.tap('[data-act=gapok][data-g=g2]')
    g.ok('You can close this gap' in g.txt(), 'the text after 3')
    g.tap('[data-act=gapno][data-g=g2]')
    g.eq(g.st()['gaps']['g2']['streak'], 0, 'the count starts again')
    g.eq(g.st()['seg'], 'gaps', 'the part stays')
    return g.done()

# ---------------------------------------------------------------- timer
def t_timer(b):
    g = Pg(b, S(), now='2027-01-04T18:00:00', clock='install')
    g.eq(g.txt('h1'), 'Engine day', 'Monday of Week 10')
    g.open('b-row')
    g.p.clock.run_for(100)
    g.ok('4 × 4' in g.txt('details[data-id=b-row]'), 'the row of Week 10 is 4 × 4 minutes')
    q = g.js("CampPlan.dayPlan(10,0,{elbow:true,hard:true,knee:'clear',names:{}}).blocks.filter(b=>b.key==='row')[0].timers[0]")
    g.tap('[data-act=timer]')
    g.eq(g.txt('#tmN'), q['seq'][0]['n'] if q['seq'][0]['k'] == 'easy' else 'Get ready', 'the first part')
    g.ok(g.js("document.getElementById('main').inert"), 'the page behind the timer is not active')
    seq = q['seq'][:]
    if seq[0]['k'] != 'easy': seq = [{'n': 'Get ready', 's': 10, 'k': 'easy'}] + seq
    total = 0
    for i, x in enumerate(seq):
        g.p.clock.run_for(400)
        g.eq(g.txt('#tmN'), x['n'], 'part %d' % i)
        g.eq('go' in g.js("document.querySelector('.timer').className").split(), x['k'] == 'go', 'yellow only for work, part %d' % i)
        g.p.clock.fast_forward(x['s'] * 1000 - 600 + (100 if i == 0 else 0))
        g.p.clock.run_for(200)
        total += x['s']
    g.p.clock.run_for(300)
    g.eq(g.txt('#tmN'), 'Done', 'the end after %d seconds' % total)
    g.tap('[data-act=tend]')
    g.eq(g.js("document.getElementById('timerBox').innerHTML"), '', 'the timer is closed')
    g.ok(not g.js("document.getElementById('main').inert"), 'the page is active again')
    g.eq(g.js("document.activeElement.getAttribute('data-fk')"), 't-row0', 'the focus is back')
    # pause, continue, skip, back, close with a question
    g.tap('[data-act=timer]')
    g.p.clock.run_for(3000)
    a = g.txt('#tmD')
    g.tap('[data-act=tpause]')
    g.p.clock.fast_forward(60000)
    g.eq(g.txt('#tmD'), a, 'pause stops the time')
    g.tap('[data-act=tpause]')
    g.p.clock.run_for(2000)
    g.ok(g.txt('#tmD') != a, 'continue')
    n0 = g.txt('#tmN')
    g.tap('[data-act=tskip]')
    n1 = g.txt('#tmN')
    g.ok(n1 != n0, 'skip', n1)
    g.p.clock.run_for(5000)
    d = g.txt('#tmD')
    g.tap('[data-act=tback]')
    g.ok(g.txt('#tmN') == n1 and g.txt('#tmD') != d, 'back: the start of the part')
    g.tap('[data-act=tback]')
    g.eq(g.txt('#tmN'), n0, 'back again: the part before')
    g.p.keyboard.press('Escape')
    g.ok(g.p.locator('.timer').count() == 0 or 'End' in g.txt('#tmB'), 'Escape')
    if g.p.locator('.timer').count(): g.tap('[data-act=tend]')
    g.tap('[data-act=timer]')
    g.p.clock.fast_forward(20000)
    g.p.clock.run_for(200)
    g.tap('[data-act=tclose]')
    g.ok('End' in g.txt('#tmB') and 'Continue' in g.txt('#tmB'), 'the page asks before it ends a timer')
    g.tap('[data-act=tpause]')
    g.p.clock.run_for(1000)
    g.eq(g.p.locator('.timer').count(), 1, 'continue after the question')
    g.tap('[data-act=tsound]')
    g.eq(g.st()['sound'], False, 'the sound is off')
    g.tap('[data-act=tclose]')
    g.tap('[data-act=tend]')
    g.eq(g.p.locator('.timer').count(), 0, 'closed')
    # the phone sleeps: the timer uses the clock
    g.tap('[data-act=timer]')
    g.p.clock.run_for(500)
    g.p.clock.fast_forward(q['seq'][0]['s'] * 1000 + 11000)
    g.p.clock.run_for(200)
    g.ok(g.txt('#tmN') != 'Get ready' and g.p.locator('.timer').count() == 1, 'after a sleep, the timer shows the correct part', g.txt('#tmN'))
    return g.done()

# ---------------------------------------------------------------- storage, tabs, dates
def t_storage(b):
    BAR = 'This browser does not keep your data at this time'
    g = Pg(b, S(seg='weight'))
    g.js("()=>{window.__set=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new Error('full')}}")
    g.tap('[data-act=done]')
    g.ok('Not saved' in g.txt('#toast'), 'a full storage: the message does not say Done', g.txt('#toast'))
    for v in ('today', 'week', 'progress', 'data'):
        g.go(v)
        g.ok(BAR in g.txt('#storeBar') and g.p.locator('#storeBar .alert').is_visible(), v + ': the warning is above the page')
    g.go('progress')
    g.p.locator('[data-draft=w-v]').fill('167')
    g.tap('[data-act=wsave]')
    g.ok('Not saved' in g.txt('#toast'), 'the message does not say Saved', g.txt('#toast'))
    g.go('data')
    g.p.set_input_files('#ifile', tmp(V2))
    g.p.wait_for_selector('[data-act=impreplace]')
    g.tap('[data-act=impreplace]')
    g.ok('did not keep it' in g.txt('#imsg'), 'the message of the import', g.txt('#imsg'))
    g.tap('[data-act=undo]')
    g.ok('9 weights' in g.txt(), 'the copy from before the import is there until the page closes')
    g.js("()=>{Storage.prototype.setItem=window.__set}")
    g.tap('[data-act=impreplace]')
    g.eq(len(g.st()['weights']), 9, 'with space again, the page saves all data')
    g.eq(g.txt('#storeBar'), '', 'and the warning goes away')
    n, f = g.done()
    h = Pg(b, init="Object.defineProperty(window,'localStorage',{get:function(){throw new Error('no')}});")
    h.ok('BJJ' in h.txt('h1') or 'Study' in h.txt('h1'), 'the page works without storage')
    h.ok(BAR in h.txt('#storeBar'), 'the warning')
    h.day(8, 0)
    h.tap('[data-act=done]')
    h.eq(h.js("document.querySelector('[data-act=done]').getAttribute('aria-pressed')"), 'true', 'the tap works')
    n2, f2 = h.done()
    BAD = '{"v":3,"weeks":{"w1":'
    k = Pg(b, raw=BAD)
    for i in range(2):
        k.eq(k.js("localStorage.getItem('%s-bad')" % KEY), BAD, 'the damaged data has one copy')
        k.ok('could not read the old data' in k.txt('#storeBar'), 'the warning')
        k.tap('[data-act=ready][data-v="2"]') if i == 0 else None
        k.p.reload()
        k.p.wait_for_selector('h1')
    k.go('data')
    k.tap('[data-act=copybad]')
    k.eq(k.clip(), BAD, 'the user can copy it, also after a change and a new load')
    k.p.set_input_files('#ifile', tmp(V2))
    k.p.wait_for_selector('[data-act=impreplace]')
    k.tap('[data-act=impreplace]')
    k.eq(len(k.st()['weights']), 8, 'an import works after it')
    k.tap('[data-act=delbad]')
    k.ok('Tap again' in k.txt(), 'a delete needs a second tap')
    k.p.clock.set_fixed_time('2026-12-22T10:00:02')
    k.tap('[data-act=delbad]')
    k.eq(k.js("localStorage.getItem('%s-bad')" % KEY), None, 'the copy is deleted')
    k.eq(k.txt('#storeBar'), '', 'the warning is gone')
    n3, f3 = k.done()
    m = Pg(b, raw='{"v":3,"weeks":{"w8":{"days":"x","ex":7,"log":[1]},"zz":4},"weights":[{"d":"x","kg":"a"},{"d":"2026-12-20","kg":75}],"lifts":{"squat":"x"},"names":{"tue":5},"gp":[1],"body":"a","pains":{"a":1}}')
    for v in ('today', 'week', 'progress', 'more', 'status', 'data', 'plan', 'gameplan', 'videos'): m.go(v)
    m.tap('[data-act=vid]')
    m.eq(m.st()['weights'], [{'d': '2026-12-20', 'kg': 75}], 'damaged parts do not stop the page, and the correct weight stays')
    n4, f4 = m.done()
    return n + n2 + n3 + n4, f + f2 + f3 + f4

def t_record(b):
    """The record of a day that is not done waits in the data. A past day keeps its old body status."""
    st = S()
    st['weeks']['w5']['snap'] = {'1': {'e': 1, 'h': 0, 'k': 'return', 'w': 0, 't': 0}}
    g = Pg(b, st, hash='#week')
    g.js("()=>{for(var i=0;i<3;i++)document.querySelector('[data-act=wstep][data-v=\"-1\"]').click()}")
    rec = st['weeks']['w5']['log']['1']
    load = "CampPlan.weekLoad(JSON.parse(localStorage.getItem('%s')),5)" % KEY
    l0 = g.js(load)
    g.tap('[data-act=wdone]', 1)
    w = g.st()['weeks']['w5']
    g.ok(w['days'][1] is False and '1' not in w['log'], 'the day is not done')
    g.eq(g.js(load), l0 - 630, 'its load does not count')
    g.ok('comes back' in g.txt('#toast'), 'the message', g.txt('#toast'))
    g.p.reload()
    g.p.wait_for_selector('.wkhead')
    g.js("()=>{for(var i=0;i<3;i++)document.querySelector('[data-act=wstep][data-v=\"-1\"]').click()}")
    g.tap('[data-act=wdone]', 1)
    w = g.st()['weeks']['w5']
    g.eq(w['log']['1'], rec, 'after a new load and a second tap, the record is back')
    g.eq(w['snap']['1'], st['weeks']['w5']['snap']['1'], 'the body status of that day is back')
    g.eq(g.js(load), l0, 'the load is the same as before')
    # two entries of one day, and a long note
    g.go('status')
    for x in ('2', '6'):
        g.open('s-add')
        g.p.locator('[data-draft=p-p]').fill('right knee')
        g.p.locator('[data-draft=p-l]').fill(x)
        g.tap('[data-act=psave]')
    g.tap('[data-act=pdel]')
    g.p.locator('#toast [data-act=undel]').click()
    g.day(8, 0)
    g.open('log')
    g.p.locator('#lnote').fill('x' * 6000)
    g.js("window.dispatchEvent(new Event('pagehide'))")
    a = g.st()
    g.p.reload()
    g.p.wait_for_selector('h1')
    g.tap('[data-act=ready][data-v="2"]')
    z = g.st()
    g.eq([p['lvl'] for p in z['pains']], [4, 2, 6], 'the two pain entries stay after a new load')
    g.eq(len(z['weeks']['w8']['log']['0']['note']), 6000, 'the long note stays complete')
    g.eq(z['pains'], a['pains'], 'the same entries')
    return g.done()

def t_taps(b):
    """The first tap after a typed value works, with a finger and with a mouse. A typed value is saved when the app closes."""
    N, F = 0, []
    for mobile in (True, False):
        g = Pg(b, S(), mobile=mobile)
        def tap(sel):
            q = g.p.locator('.view:not([hidden]) ' + sel).first
            q.scroll_into_view_if_needed()
            r = q.bounding_box()
            x, y = r['x'] + r['width'] / 2, r['y'] + min(r['height'], 40) / 2
            if mobile: g.p.touchscreen.tap(x, y)
            else:
                g.p.mouse.move(x, y)
                g.p.mouse.down()
                g.p.wait_for_timeout(120)
                g.p.mouse.up()
            g.p.wait_for_timeout(150)
        log = lambda: g.st()['weeks']['w8']['log']['0']
        g.day(8, 0)
        g.open('log')
        g.p.locator('#lmin').fill('75')
        tap('[data-act=log][data-f=rpe][data-v="9"]')
        g.eq((log()['min'], log()['rpe']), (75, 9), 'the minutes and the next tap')
        g.p.locator('#lmin').fill('80')
        tap('#lnote')
        g.eq(g.js("document.activeElement.id"), 'lnote', 'the next field gets the focus')
        g.p.keyboard.type('New. ')
        g.p.wait_for_timeout(650)
        g.ok('New.' in log()['note'] and log()['min'] == 80, 'the text is in the record', log())
        g.p.locator('#lmin').fill('2000')
        g.p.locator('#lmin').blur()
        g.eq((log()['min'], g.p.locator('#lmin').input_value()), (600, '600'), 'the limit of the minutes')
        g.go('progress')
        g.tap('[data-act=seg][data-v=tests]')
        g.p.locator('[data-row="8"]').fill('1236')
        tap('details[data-id=t-pull]>summary')
        g.ok(g.js("document.querySelector('details[data-id=t-pull]').open"), 'the next tap opens the pull-up test')
        g.ok('1236' in g.txt('details[data-id=t-row]>summary'), 'and the page shows the new test')
        g.p.locator('[data-row="16"]').fill('1250')
        tap('[data-row="20"]')
        g.eq(g.js("document.activeElement.getAttribute('data-row')"), '20', 'the next test field gets the focus')
        # the app goes to the background while a field has the focus
        g.p.keyboard.type('1260')
        g.js("()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))}")
        g.eq(g.st()['rowTests'], {'4': 1200, '8': 1236, '16': 1250, '20': 1260}, 'the typed test is saved')
        g.js("()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))}")
        g.go('data')
        g.open('d-names')
        g.p.locator('input[data-k=tue]').fill('Coach A')
        g.js("window.dispatchEvent(new Event('pagehide'))")
        g.eq(g.st()['names'], {'tue': 'Coach A'}, 'the typed name is saved')
        n, f = g.done()
        N += n
        F += [('finger: ' if mobile else 'mouse: ') + x for x in f]
    return N, F

def t_tabs(b):
    g = Pg(b, S())
    q = g.page('fixed', NOW)
    q.goto(URL, wait_until='domcontentloaded')
    q.wait_for_selector('h1')
    q.locator('#view-today [data-act=done]').click()
    g.p.wait_for_function("document.querySelector('#view-today [data-act=done]').getAttribute('aria-pressed')==='true'")
    g.ok(True, 'the second tab updates the first tab')
    # a page that comes back to the front reads newer data
    g.js("k=>{var s=JSON.parse(localStorage.getItem(k));s.t=Date.now()+1000;s.weeks.w8.days[1]=false;localStorage.setItem(k,JSON.stringify(s));document.dispatchEvent(new Event('visibilitychange'))}", KEY)
    g.p.wait_for_function("document.querySelector('#view-today [data-act=done]').getAttribute('aria-pressed')==='false'")
    g.ok(True, 'the page in front has the newer data')
    return g.done()

# The clock of the device, the time zone, the day on the page, and the line below the belt
DATES = (
    ('2026-10-15T12:00:00', 'America/Toronto', 'Monday, November 2', 'The plan starts on November 2'),
    ('2026-11-02T00:01:00', 'America/Toronto', 'Monday, November 2', 'Week 1 of 36'),
    ('2027-03-14T03:30:00', 'America/Toronto', 'Sunday, March 14', 'Week 19 of 36'),
    ('2027-03-15T00:10:00', 'America/Toronto', 'Monday, March 15', 'Week 20 of 36'),
    ('2027-01-20T09:00:00', 'Asia/Hong_Kong', 'Wednesday, January 20', 'Week 12 of 36'),
    ('2027-01-19T23:50:00', 'Asia/Tokyo', 'Tuesday, January 19', 'Week 12 of 36'),
    ('2027-07-09T21:00:00', 'America/Toronto', 'Friday, July 9', 'Tomorrow'),
    ('2027-07-10T07:00:00', 'America/Toronto', 'Saturday, July 10', 'Today'),
    ('2027-07-11T09:00:00', 'America/Toronto', 'Sunday, July 11', 'Complete'),
    ('2027-08-01T09:00:00', 'America/Toronto', 'Sunday, July 11', 'The camp is complete'),
)
def dates(b, cases):
    N, F = 0, []
    for now, tz, day, meta in cases:
        summer = now[:10] < '2026-11-01' or now[:10] >= '2027-03-14'
        off = {'America/Toronto': '-04:00' if summer else '-05:00', 'Asia/Hong_Kong': '+08:00', 'Asia/Tokyo': '+09:00'}[tz]
        g = Pg(b, S(), now=now + off, tz=tz)
        g.eq(g.txt('.dayhead time'), day, now + ' ' + tz)
        g.ok(meta in g.txt('.meta'), meta, g.txt('.meta'))
        for v in ('week', 'progress', 'more', 'plan', 'videos', 'data', 'status'): g.go(v)
        n, f = g.done()
        N += n
        F += [now + ': ' + x for x in f]
    return N, F
def t_dates1(b): return dates(b, DATES[:4])
def t_dates2(b): return dates(b, DATES[4:7])
def t_dates3(b): return dates(b, DATES[7:])

def t_midnight(b):
    g = Pg(b, S(), now='2026-12-22T23:58:30-05:00', clock='install')
    g.eq(g.txt('.dayhead time'), 'Tuesday, December 22', 'before midnight')
    g.p.clock.run_for(150000)
    g.eq(g.txt('.dayhead time'), 'Wednesday, December 23', 'after midnight, the page shows the new day')
    g.day(8, 0)
    g.p.clock.run_for(24 * 60 * 1000)
    g.ok('Monday' in g.txt('.dayhead time'), 'a selected day stays')
    return g.done()

def flight(b, start, zone, steps):
    """The page stays open, and the time zone of the device changes."""
    g = Pg(b, S(), tz=None, clock=None)
    c = g.ctx.new_cdp_session(g.p)
    c.send('Emulation.setTimezoneOverride', {'timezoneId': zone})
    g.p.clock.set_fixed_time(start)
    g.p.reload()
    g.p.wait_for_selector('h1')
    for tz, now, day, w, d in steps:
        c.send('Emulation.setTimezoneOverride', {'timezoneId': tz})
        g.p.clock.set_fixed_time(now)
        g.js("document.dispatchEvent(new Event('visibilitychange'))")
        g.p.wait_for_function("t=>document.querySelector('.dayhead time').textContent===t", arg=day)
        g.ok('Week %d of 36' % w in g.txt('.meta'), '%s %s: Week %d' % (tz, now, w), g.txt('.meta'))
        g.ok(g.p.locator('#view-today [data-act=today]').count() == 0, day + ' is today')
        g.eq(g.js("CampPlan.iso(CampPlan.addDays(CampPlan.weekStart(%d),%d))" % (w, d)), now[:10], 'the date of the day')
        if g.p.locator('#view-today [data-act=done]').count():
            g.tap('[data-act=done]')
            g.eq(g.st()['weeks']['w%d' % w]['days'][d], True, day + ': the tick is on the correct day')
    return g.done()
def t_flight1(b): return flight(b, '2027-01-15T09:00:00-05:00', 'America/Toronto', (
    ('Asia/Hong_Kong', '2027-01-16T18:00:00+08:00', 'Saturday, January 16', 11, 5), ('Asia/Hong_Kong', '2027-01-18T09:00:00+08:00', 'Monday, January 18', 12, 0),
    ('Asia/Tokyo', '2027-01-20T09:00:00+09:00', 'Wednesday, January 20', 12, 2), ('Asia/Hong_Kong', '2027-01-25T09:00:00+08:00', 'Monday, January 25', 13, 0)))
def t_flight2(b): return flight(b, '2027-01-31T20:00:00+08:00', 'Asia/Hong_Kong', (
    ('America/Toronto', '2027-02-01T18:00:00-05:00', 'Monday, February 1', 14, 0), ('America/Toronto', '2027-02-04T18:00:00-05:00', 'Thursday, February 4', 14, 3), ('America/Toronto', '2027-02-07T18:00:00-05:00', 'Sunday, February 7', 14, 6)))

# ---------------------------------------------------------------- sync and offline
P0 = 'data/users/u1/camp'
P1 = 'data/users/u1/inbox'
def fake(docs, fail=False, off=False): return FAKE % (json.dumps(docs), json.dumps(fail), json.dumps(off))
def newer():
    """The data of a different device, with one more weight."""
    x = S(t=2000000000000, synced=True)
    x['weights'] = x['weights'] + [{'d': '2026-12-21', 'kg': 75.3}]
    return x
def sync(b, runs):
    """Each run has a name, the data of the device, the data of the account, and the checks."""
    N, F = 0, []
    for name, st, docs, f, *k in runs:
        g = Pg(b, st, init=fake(docs, **(k[0] if k else {})))
        g.p.wait_for_timeout(250)
        f(g)
        n, x = g.done()
        N += n
        F += [name + ': ' + i for i in x]
    return N, F
def t_sync1(b):
    new = newer()
    pull = (lambda g: (g.eq(len(g.st()['weights']), 9, 'the newer data comes from the account'), g.go('data'), g.ok('Sync is on' in g.txt(), 'the text')))
    def merge(g):
        g.eq(len(g.st()['weights']), 9, 'the records of the two')
        g.eq(g.js("__db.sets"), 1, 'one write')
        g.eq(len(g.js("__db.docs['%s'].weights" % P0)), 9, 'the account has the two')
        g.ok(g.st('-before-sync') is not None, 'a copy of the data before')
    def push(g):
        g.eq(g.js("__db.sets"), 1, 'the first write')
        g.go('week')
        g.tap('[data-act=wdone]', 1)
        g.p.wait_for_timeout(1500)
        g.eq(g.js("__db.docs['%s'].weeks.w8.days[1]" % P0), True, 'a change goes to the account')
        g.eq(g.js("__db.sets"), 2, 'one write for one change')
        r = copy.deepcopy(new)
        r['t'] = 2100000000000
        r['weeks']['w8']['days'][2] = True
        g.js("([p,d])=>__fire(p,d)", [P0, r])
        g.eq(g.st()['weeks']['w8']['days'][2], True, 'a change of the other device shows')
        g.eq(g.js("document.querySelectorAll('[data-act=wdone]')[2].getAttribute('aria-pressed')"), 'true', 'and the view is new')
        g.js("([p,d])=>__fire(p,d)", [P1, {'scans': [{'id': 'a1', 'd': '2026-12-21', 'kg': 75.1, 'fat': 14.4}]}])
        g.eq(len(g.st()['body']), 2, 'a scan from the inbox')
        g.js("([p,d])=>__fire(p,d)", [P1, {'scans': [{'id': 'a1', 'd': '2026-12-21', 'kg': 75.1, 'fat': 14.4}]}])
        g.eq(len(g.st()['body']), 2, 'the same scan only one time')
    return sync(b, (('pull', S(t=5, synced=True), {P0: new}, pull), ('merge', S(t=5), {P0: new}, merge), ('push', S(t=5), {}, push)))
def t_sync2(b):
    error = (lambda g: (g.go('data'), g.ok('Sync stopped because of an error' in g.txt(), 'the text of an error'), g.eq(len(g.st()['weights']), 8, 'the data is safe')))
    off = (lambda g: (g.go('data'), g.ok('only on this device' in g.txt(), 'no account'), g.ok(g.p.locator('[data-act=savefile]').count() == 1, 'the backup')))
    device = (lambda g: (g.eq(len(g.st()['weights']), 9, 'a new device gets the data'), g.ok('First visit' not in g.txt(), 'no first visit card')))
    old = (lambda g: (g.eq(g.st()['v'], 3, 'data of version 2 from the account'), g.eq(len(g.st()['weights']), 8, 'its weights')))
    return sync(b, (('error', S(t=5), {}, error, {'fail': True}), ('off', S(t=5), {}, off, {'off': True}), ('new device', None, {P0: newer()}, device), ('old account data', None, {P0: V2}, old)))

def t_offline(b):
    srv, url = serve()
    g = Pg(b, S(), sw='allow', url=url, clock=None)
    g.p.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    g.p.wait_for_function("navigator.serviceWorker.controller")
    g.p.wait_for_timeout(300)
    g.ok(g.js("caches.keys()") == ['nextgen27-1'], 'the cache', g.js("caches.keys()"))
    g.p.reload()
    g.p.wait_for_selector('h1')
    srv.down = True
    t = time.time()
    g.p.reload(wait_until='domcontentloaded')
    g.p.wait_for_selector('h1')
    g.ok(time.time() - t < 3, 'an error page of the server: the page comes from the cache at once', round(time.time() - t, 1))
    srv.down = False
    srv.delay = 9
    t = time.time()
    g.p.reload(wait_until='commit', timeout=12000)
    g.p.wait_for_selector('.dayhead', timeout=12000)
    s = time.time() - t
    g.ok(3 < s < 7, 'a slow network: the page comes from the cache after 4 seconds', round(s, 1))
    srv.delay = 0
    g.p.wait_for_timeout(200)
    srv.shutdown()
    srv.server_close()
    t = time.time()
    g.p.reload(wait_until='domcontentloaded')
    g.p.wait_for_selector('h1')
    g.ok(time.time() - t < 3, 'offline: the page opens at once', round(time.time() - t, 1))
    g.eq(len(g.st()['weights']), 8, 'offline: the data is there')
    g.go('week')
    g.tap('[data-act=wdone]', 1)
    g.eq(g.st()['weeks']['w8']['days'][1], True, 'offline: a change is saved')
    g.errs = [e for e in g.errs if 'net::' not in e and 'ServiceWorker' not in e]
    return g.done()

def t_fonts(b):
    """The font server does not answer. The page does not wait for it."""
    t = time.time()
    held = []
    g = Pg(b, S(), fonts=lambda r: held.append(r))
    g.p.wait_for_selector('h1')
    g.ok(time.time() - t < 3, 'the page is there at once', round(time.time() - t, 1))
    g.eq(g.js("(l=>[l.crossOrigin,l.media])(document.querySelector('link[rel=stylesheet]'))"), ['anonymous', 'print'], 'the style sheet of the fonts: with CORS, and it does not block')
    for r in held: r.abort()
    n, f = g.done()
    css = "@font-face{font-family:'Barlow';src:local('Arial')}"
    h = Pg(b, S(), fonts=lambda r: r.fulfill(status=200, content_type='text/css', headers={'access-control-allow-origin': '*'}, body=css))
    h.p.wait_for_function("document.querySelector('link[rel=stylesheet]').media==='all'")
    h.ok(True, 'the fonts are used after the load')
    n2, f2 = h.done()
    return n + n2, f + f2

# ---------------------------------------------------------------- layout and access
VIEWS = ('today', 'week', 'progress', 'more', 'status', 'data', 'plan', 'workouts', 'gameplan', 'videos', 'rules', 'fuel', 'facts')
def layout(b, widths):
    N, F = 0, []
    st = S(seg='tests')
    st['names'] = {'tue': 'A coach with a very long name indeed', 'away': 'The academy with the long name'}
    for w in widths:
        g = Pg(b, st, w=w, h=740, mobile=w < 700)
        for v in VIEWS:
            g.go(v)
            g.js("document.querySelectorAll('.view:not([hidden]) details').forEach(d=>{d.open=true})")
            g.p.wait_for_timeout(60)
            segs = ('load', 'weight', 'body', 'tests', 'gaps') if v == 'progress' else ('',)
            for sg in segs:
                if sg:
                    g.tap('[data-act=seg][data-v=%s]' % sg)
                    g.p.wait_for_timeout(40)
                o = g.js("document.documentElement.scrollWidth-innerWidth")
                g.ok(o <= 0, '%d px %s %s: too wide' % (w, v, sg), o)
                bad = g.js("""()=>{var out=[],W=innerWidth;document.querySelectorAll('.view:not([hidden]) button,.view:not([hidden]) a,.view:not([hidden]) input,.view:not([hidden]) select,.view:not([hidden]) summary,.tabs a').forEach(function(e){
                    var r=e.getBoundingClientRect(),s=getComputedStyle(e);if(!r.width||s.display==='inline'||s.visibility==='hidden')return;
                    if(r.height<40||r.width<28)out.push('small '+(e.getAttribute('data-fk')||e.textContent.slice(0,20))+' '+Math.round(r.width)+'x'+Math.round(r.height));
                    if((r.right>W+1||r.left<-1)&&!e.closest('.segs,.tbl'))out.push('outside '+(e.getAttribute('data-fk')||e.textContent.slice(0,20)));});
                    document.querySelectorAll('.view:not([hidden]) button,.view:not([hidden]) .num,.view:not([hidden]) h1,.view:not([hidden]) h2,.view:not([hidden]) summary b').forEach(function(e){if(e.scrollWidth>e.clientWidth+2&&e.clientWidth>0&&getComputedStyle(e).display!=='inline')out.push('cut '+(e.getAttribute('data-fk')||e.textContent.slice(0,24)));});
                    return out.slice(0,6)}""")
                g.ok(not bad or w >= 1000 and all(x.startswith('small') for x in bad), '%d px %s %s' % (w, v, sg), bad)
        n, f = g.done()
        N += n
        F += f
    return N, F
def t_layout1(b): return layout(b, (320, 390, 1440))
def t_layout2(b): return layout(b, (360, 430, 768))
def t_layout3(b): return layout(b, (600, 1000, 1280))

def t_access(b):
    g = Pg(b, S())
    for v in VIEWS:
        g.go(v)
        g.js("document.querySelectorAll('.view:not([hidden]) details').forEach(d=>{d.open=true})")
        g.p.wait_for_timeout(60)
        for sg in (('load', 'weight', 'body', 'tests', 'gaps') if v == 'progress' else ('',)):
            if sg: g.tap('[data-act=seg][data-v=%s]' % sg)
            bad = g.js("""()=>{var out=[],ids={};document.querySelectorAll('[id]').forEach(function(e){if(ids[e.id])out.push('two ids '+e.id);ids[e.id]=1;});
              document.querySelectorAll('.view:not([hidden]) button,.view:not([hidden]) a').forEach(function(e){if(!(e.getAttribute('aria-label')||e.textContent).trim())out.push('no name '+e.outerHTML.slice(0,90));});
              document.querySelectorAll('.view:not([hidden]) input,.view:not([hidden]) select,.view:not([hidden]) textarea').forEach(function(e){if(!e.getAttribute('aria-label')&&!(e.labels&&e.labels.length))out.push('no label '+e.outerHTML.slice(0,90));});
              document.querySelectorAll('.view:not([hidden]) label[for]').forEach(function(e){if(!document.getElementById(e.htmlFor))out.push('label without a field '+e.htmlFor);});
              document.querySelectorAll('.view:not([hidden]) [data-fk]').forEach(function(e){var k=e.getAttribute('data-fk');if(document.querySelectorAll('.view:not([hidden]) [data-fk="'+k+'"]').length>1)out.push('two keys '+k);});
              document.querySelectorAll('a[href^="#"]').forEach(function(e){var h=e.getAttribute('href').slice(1);if(h&&!document.getElementById('view-'+h)&&!document.getElementById(h))out.push('dead link '+h);});
              if(/undefined|NaN|\\[object|null/.test(document.querySelector('.view:not([hidden])').innerText))out.push('bad text');
              var H=document.querySelectorAll('.view:not([hidden]) h1,.view:not([hidden]) h2');if(H.length<1)out.push('no heading');return out.slice(0,8)}""")
            g.ok(not bad, v + ' ' + sg, bad)
    # keyboard: the focus stays on the same button after a change
    g.go('week')
    g.p.locator('[data-fk=ck1]').focus()
    g.p.keyboard.press('Space')
    g.eq(g.js("document.activeElement.getAttribute('data-fk')"), 'ck1', 'the focus stays')
    g.eq(g.st()['weeks']['w8']['days'][1], True, 'the space key works')
    g.go('today')
    g.p.reload()
    g.p.wait_for_selector('h1')
    g.p.keyboard.press('Tab')
    g.eq(g.js("document.activeElement.className"), 'skip', 'the first stop is the skip link')
    g.p.keyboard.press('Enter')
    g.p.wait_for_timeout(80)
    g.ok(not g.js("document.getElementById('view-today').hidden"), 'the skip link keeps the view')
    g.js("document.activeElement.blur()")
    names = []
    for _ in range(14):
        g.p.keyboard.press('Tab')
        names.append(g.js("(document.activeElement.getAttribute('aria-label')||document.activeElement.textContent).trim().slice(0,24)"))
    g.ok(len(set(names)) > 9, 'the tab key moves through the page', names)
    return g.done()

def contrast(b, dark):
    g = Pg(b, S(seg='gaps'), dark=dark)
    F = []
    for v in VIEWS:
        g.go(v)
        g.js("document.querySelectorAll('.view:not([hidden]) details').forEach(d=>{d.open=true})")
        for sg in (('load', 'weight', 'body', 'tests', 'gaps') if v == 'progress' else ('',)):
            if sg: g.tap('[data-act=seg][data-v=%s]' % sg)
            bad = g.js("""()=>{function L(c){var a=c.map(function(v){v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*a[0]+.7152*a[1]+.0722*a[2]}
              function P(s){var m=s.match(/[\\d.]+/g);return m?m.map(Number):[0,0,0,0]}var out=[],seen={};
              var w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),n;while(n=w.nextNode()){var e=n.parentElement;if(!n.textContent.trim()||e.closest('[hidden],script,style,svg,.skip,.toast')||e.disabled||e.closest(':disabled'))continue;
              var s=getComputedStyle(e),c=P(s.color),q=e,bg=null;while(q&&!bg){var b=P(getComputedStyle(q).backgroundColor);if(b.length<4||b[3]>0)bg=b;q=q.parentElement}bg=bg||[255,255,255];var a=L(c),d=L(bg),r=(Math.max(a,d)+.05)/(Math.min(a,d)+.05);
              if(r<4.5){var k=s.color+'|'+bg.slice(0,3);if(!seen[k]){seen[k]=1;out.push(r.toFixed(2)+' '+n.textContent.trim().slice(0,24)+' '+k)}}}return out}""")
            g.ok(not bad, 'contrast %s %s %s' % ('dark' if dark else 'light', v, sg), bad)
    return g.done()
def t_contrast_light(b): return contrast(b, False)
def t_contrast_dark(b): return contrast(b, True)

ALL = {k[2:]: f for k, f in list(globals().items()) if k.startswith('t_')}
SLOW = ('layout1', 'layout2', 'layout3', 'offline', 'sync1', 'today', 'taps', 'storage')     # These start first
def one(k):
    t = time.time()
    with sync_playwright() as p:
        b = p.chromium.launch()
        try: n, f = ALL[k](b)
        except Exception as e:
            tb = [x for x in traceback.format_exc().split('\n') if 'line' in x]
            n, f = 0, ['STOPPED: ' + str(e).split('\n')[0][:300] + ' | ' + ' '.join(x.strip() for x in tb[-4:])[:500]]
        b.close()
    return k, n, f, time.time() - t
if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    names = sys.argv[1:] or list(ALL)
    bad = 0
    tot = 0
    t0 = time.time()
    with ThreadPoolExecutor(max(2, min(10, (os.cpu_count() or 4) - 2))) as ex:
        for k, n, f, s in ex.map(one, sorted(names, key=lambda k: k not in SLOW)):
            tot += n
            bad += len(f)
            print('%-16s %4d checks  %s  %.0f s' % (k, n, 'ok' if not f else 'FAIL', s))
            for x in f[:14]: print('     - ' + x)
    print('TOTAL', tot, 'checks,', bad, 'problems,', round(time.time() - t0), 's')
