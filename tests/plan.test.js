// Tests for the plan logic of the NextGen 2027 camp tracker.
// Run: node --test tests/plan.test.js   (CAMP_HTML can point to another tracker file)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const file = process.env.CAMP_HTML || path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(file, 'utf8');
const m = html.match(/<script id="plan-logic">([\s\S]*?)<\/script>/);
const sandbox = { window: {} };
if (m) vm.runInNewContext(m[1], sandbox);
const P = sandbox.window.CampPlan || {};

const WEEKS = Array.from({ length: 36 }, (_, i) => i + 1);
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const FULL = { elbow: true, hard: true, knee: 'clear' };
const VARIANTS = [];
for (const elbow of [true, false]) for (const hard of [true, false]) for (const knee of ['protect', 'return', 'clear']) for (const tired of [true, false]) VARIANTS.push({ elbow, hard, knee, tired });
const day = (w, d, st) => P.dayPlan(w, d, st || FULL);
const plain = (x) => JSON.parse(JSON.stringify(x));          // The plan runs in a vm realm. deepEqual compares prototypes.
const keys = (s) => plain(s.blocks.map((b) => b.key));
const block = (s, key) => s.blocks.find((b) => b.key === key);
const lines = (s) => s.blocks.map((b) => b.lines.join('\n')).join('\n');
const text = (s) => [s.title, s.note, s.alerts.map((a) => a.t).join(' '), s.blocks.map((b) => [b.name, b.note].concat(plain(b.lines)).join(' ')).join(' ')].join(' ');
/* The lines, block names, and timers of a session. The notes and the alerts are not here: they name what you must not do. */
const work = (s) => s.blocks.map((b) => [b.name].concat(plain(b.lines), plain(b.timers.map((t) => t.name))).join('\n')).join('\n');
const ENG = (w) => (w >= 6 && w <= 28 ? 0 : 3);              // The day of the Engine day
const PWR = (w) => (w >= 6 && w <= 28 ? 3 : 0);              // The day of the Power day
const HOME_P2 = WEEKS.filter((w) => w >= 17 && w <= 28);
const light = (w) => P.isLight(w);

/* ---------- Structure ---------- */
test('the page has the plan script', () => { assert.ok(m, 'no <script id="plan-logic">'); assert.equal(typeof P.dayPlan, 'function'); });

test('each week has 7 days with a title, in each version of the plan', () => {
  for (const w of WEEKS) for (const d of DAYS) for (const st of VARIANTS) {
    const s = day(w, d, st);
    assert.ok(s.title.length > 0, `week ${w} day ${d}`);
    assert.doesNotMatch(JSON.stringify(s), /undefined|NaN|null/, `week ${w} day ${d}`);
  }
});

test('no name mark stays in the text, and each pace mark is known', () => {
  for (const w of WEEKS) for (const d of DAYS) for (const st of VARIANTS) {
    for (const x of JSON.stringify(day(w, d, st)).match(/\{\w+\}/g) || []) assert.match(x, /^\{(easy|steady|hard|race|start)\}$/, `week ${w} day ${d}`);
  }
  for (const w of WEEKS) for (const t of P.weekTasks(w, FULL)) assert.doesNotMatch(t.label + t.det, /\{\w+\}/, `task ${t.id}`);
});

test('the names come from the data. With no names, the text is neutral', () => {
  assert.equal(day(9, 1).title, 'BJJ, Tuesday class');
  assert.equal(day(9, 1, { ...FULL, names: { tue: 'Coach A' } }).title, 'BJJ, Coach A');
  assert.match(P.weekTasks(36, FULL).find((t) => t.id === 'postmortem').det, /your Wednesday coach/);
  assert.match(P.weekTasks(36, { ...FULL, names: { wed: 'Coach B' } }).find((t) => t.id === 'postmortem').det, /with Coach B/);
});

test('a gym day takes 60 minutes or less, and the blocks give the total', () => {
  for (const w of WEEKS) for (const d of DAYS) for (const st of VARIANTS) {
    const s = day(w, d, st);
    if (s.kind !== 'gym') continue;
    assert.ok(s.mins <= 60, `week ${w} day ${d}: ${s.mins} minutes`);
    assert.equal(s.blocks.reduce((a, b) => a + b.mins, 0), s.mins);
  }
});

test('no session and no task uses the bike, a kettlebell, a heavy bag, or a back extension bench', () => {
  const no = /\bbikes?\b|kettlebell|heavy bag|back extension/i;
  for (const w of WEEKS) {
    for (const d of DAYS) for (const st of VARIANTS) assert.doesNotMatch(text(day(w, d, st)), no, `week ${w} day ${d}`);
    assert.doesNotMatch(P.weekTasks(w, FULL).map((t) => t.label + t.det).join(' '), no, `tasks of week ${w}`);
  }
});

test('each block has a unique key in its session, so that the exercise ticks do not mix', () => {
  for (const w of WEEKS) for (const d of DAYS) for (const st of VARIANTS) { const k = keys(day(w, d, st)); assert.equal(new Set(k).size, k.length, `week ${w} day ${d}: ${k}`); }
});

/* ---------- History ---------- */
test('Weeks 1 to 8 keep their lines, so that the old exercise ticks stay correct', () => {
  const all = [];
  for (let w = 1; w <= 8; w++) for (const d of DAYS) for (const elbow of [false, true]) for (const hard of [false, true]) {
    const s = day(w, d, { elbow, hard, knee: 'clear' });
    all.push([w, d, elbow, hard, s.blocks.filter((b) => ['before', 'focus', 'rounds', 'after', 'recover', 'next', 'tempo'].indexOf(b.key) < 0).map((b) => [b.key, plain(b.lines)])]);
  }
  assert.equal(crypto.createHash('sha1').update(JSON.stringify(all)).digest('hex'), '5ba18fa9fe6628690952536bb24773d6428f0d0f');
});

test('the knee status changes nothing before Week 8', () => {
  for (let w = 1; w < 8; w++) for (const d of DAYS) assert.deepEqual(plain(day(w, d, { ...FULL, knee: 'protect' })), plain(day(w, d)), `week ${w} day ${d}`);
});

test('in Week 8, each knee status has the same number of lines in each block of a gym day', () => {
  for (const d of [0, 3]) for (const knee of ['protect', 'return']) {
    const a = day(8, d), b = day(8, d, { ...FULL, knee });
    assert.deepEqual(keys(b), keys(a));
    assert.deepEqual(plain(b.blocks.map((x) => x.lines.length)), plain(a.blocks.map((x) => x.lines.length)), `day ${d} ${knee}`);
  }
});

/* ---------- Body status ---------- */
test('with no elbow clearance, a gym day has no arm load and no weight on the hands', () => {
  const load = /\b(row|rower|rowing|carry|carries|push-up|pull-up|pulldown|hang|hanging|swing|crawl|sprawl|bench press|dumbbell|pallof|chop|side plank)\b/i;
  for (const w of WEEKS) for (const d of DAYS) for (const knee of P.KNEE) {
    const s = day(w, d, { elbow: false, hard: false, knee });
    if (s.kind !== 'gym') continue;
    assert.doesNotMatch(lines(s), load, `week ${w} day ${d} ${knee}`);
    if (P.phaseOf(w).n < 4) assert.ok(s.alerts.some((a) => a.id === 'elbow'), `week ${w} day ${d} has no elbow alert`);
  }
});

test('with no elbow clearance, no other session has the rower, a hard round, or a simulation', () => {
  for (const w of WEEKS.filter((x) => x >= 8)) for (const d of DAYS) for (const knee of P.KNEE) for (const tired of [true, false]) {
    const s = day(w, d, { elbow: false, hard: true, knee, tired });
    if (s.kind === 'gym' || s.kind === 'comp') continue;
    assert.notEqual(s.kind, 'sim', `week ${w} day ${d}`);
    assert.doesNotMatch(work(s).replace(/ in a row/g, ''), /\brow\b|\brower\b|push-up|pull-up|carry|\d hard|at match pace|full pace|grip drills/i, `week ${w} day ${d} ${knee}: ${s.title}`);
  }
});

test('with an injured elbow and an injured knee, the striking day is easy cardio', () => {
  for (const w of [8, 10, 16, 20, 32]) { const s = day(w, 5, { elbow: false, hard: false, knee: 'protect' }); assert.equal(s.kind, 'cardio', `week ${w}`); assert.match(lines(s), /no hands/); }
});

test('knee status protect: no session has a jump, a lunge, a swing, a hook, or a hard round', () => {
  const no = /\bjumps?\b|\bbounds?\b|\bhop\b|lunge|split squat|\bswings?\b|sprawl|drop to stick|half-kneeling|copenhagen|hip flexor stretch|deep squat|step-up|back squat|bear crawl|fire hydrant|tempo/i;
  for (const w of WEEKS.filter((x) => x >= 8)) for (const d of DAYS) for (const elbow of [true, false]) for (const hard of [true, false]) for (const tired of [true, false]) {
    const s = day(w, d, { elbow, hard, tired, knee: 'protect' });
    assert.doesNotMatch(work(s), no, `week ${w} day ${d}: ${s.title}`);
    if (s.kind !== 'comp') { assert.ok(!['bjj', 'sim'].includes(s.kind), `week ${w} day ${d}`); assert.doesNotMatch(work(s), /at match pace|full pace|\d hard rounds?/i, `week ${w} day ${d}`); }
  }
});

test('hard rounds, match pace, and a simulation need the elbow, the knee, and the switch', () => {
  const hot = /at match pace|full pace|effort [789]\b|\d hard rounds?|\d+ rounds of 5 minutes at/i;
  let n = 0;
  for (const w of WEEKS.filter((x) => x >= 8)) for (const d of DAYS) {
    const ok = day(w, d);
    if (!['bjj', 'sim'].includes(ok.kind)) continue;
    if (hot.test(work(ok))) n++;
    for (const st of [{ ...FULL, elbow: false }, { ...FULL, hard: false }, { ...FULL, knee: 'return' }, { ...FULL, knee: 'protect' }]) {
      const s = day(w, d, st);
      assert.notEqual(s.kind, 'sim', `week ${w} day ${d}`);
      assert.doesNotMatch(work(s), hot, `week ${w} day ${d}: ${JSON.stringify(st)}`);
      assert.ok(s.rpe <= 6, `week ${w} day ${d}: effort ${s.rpe}`);
      assert.ok(s.mins * s.rpe <= ok.mins * ok.rpe, `week ${w} day ${d}`);
    }
  }
  assert.ok(n >= 20, 'the full plan has ' + n + ' hard sessions');
});

test('knee status protect: no jump, split stance, side lunge, step-up, squat with a bar, or swing', () => {
  const no = /\bjump\b|bound|split squat|split jump|lateral lunge|step-up|back squat|\bswing\b|sprawl|single-leg squat|bear crawl|drop to stick|half-kneeling|copenhagen/i;
  for (const w of WEEKS.filter((x) => x >= 8 && x !== 36)) for (const d of DAYS) for (const elbow of [true, false]) {
    const s = day(w, d, { ...FULL, elbow, knee: 'protect' });
    if (s.kind !== 'gym') continue;
    assert.doesNotMatch(lines(s), no, `week ${w} day ${d} elbow ${elbow}`);
    assert.ok(s.alerts.some((a) => a.id === 'knee'), `week ${w} day ${d}`);
  }
});

test('knee status protect: no class and no simulation, and the day keeps a tick and a small load', () => {
  for (const w of WEEKS.filter((x) => x >= 8)) for (const d of DAYS) for (const elbow of [true, false]) {
    const kind = day(w, d).kind;
    if (kind !== 'bjj' && kind !== 'sim') continue;
    const s = day(w, d, { ...FULL, elbow, knee: 'protect' });
    assert.equal(s.kind, 'cardio', `week ${w} day ${d}`);
    assert.match(s.title, elbow ? /^Study and easy row( \(optional\))?$/ : /^Study and easy cardio( \(optional\))?$/);
    assert.equal(s.tick, true); assert.ok(s.mins * s.rpe <= 100);
    assert.match(s.alerts.find((a) => a.id === 'knee').t, kind === 'sim' ? /before a match simulation/ : /No class until the physiotherapist allows it/);
  }
});

test('knee status return: jumps on two legs only, no hard rounds, and no turn on the injured leg', () => {
  for (const w of WEEKS.filter((x) => x >= 8 && x < 35)) for (const d of DAYS) {
    const s = day(w, d, { ...FULL, knee: 'return' });
    if (s.kind === 'gym') assert.doesNotMatch(lines(s), /split jump|bound|drop jump|skater|copenhagen|single-leg squat/i, `week ${w} day ${d}`);
    if (s.kind === 'bjj') { assert.match(block(s, 'rounds').lines.join(' '), /No hard rounds/); assert.ok(s.rpe <= 7); }
    if (s.kind === 'strike') assert.match(s.alerts[0].t, /Do not turn on the injured leg/);
  }
});

test('knee status return: the class focus uses no triangle, closed guard, figure-four, or entanglement', () => {
  for (const w of WEEKS.filter((x) => x >= 8)) for (const d of DAYS) {
    const s = day(w, d, { ...FULL, knee: 'return' });
    if (s.kind !== 'bjj' || !block(s, 'focus')) continue;
    const t = block(s, 'focus').lines.filter((l) => !/^Back: .* No figure-four|Keep the injured leg out of each entanglement/.test(l)).join(' ');
    assert.doesNotMatch(t, /triangle|closed guard|figure-four|entanglement|butterfly hook/i, `week ${w} day ${d}`);
  }
});

test('knee status return: the dose of a week is never more than the usual dose', () => {
  const swings = (w, st) => DAYS.reduce((a, d) => {
    const t = lines(day(w, d, st)), r = t.match(/[Ss]wing[^\n]*: (\d) series/) || t.match(/the push-up: (\d)\./);
    return a + (r ? 20 * r[1] : (/swing with two hands: 5 fast reps each 30 seconds, 4 sets\. Use/.test(t) ? 20 : 0));
  }, 0);
  const squats = (w, st) => DAYS.reduce((a, d) => { const r = lines(day(w, d, st)).match(/Back squat: (\d) × (?:\d to )?(\d)/); return a + (r ? r[1] * r[2] : 0); }, 0);
  const sprints = (w, st) => DAYS.reduce((a, d) => a + (/10 × 10 seconds hard/.test(lines(day(w, d, st))) ? 1 : 0), 0);
  const back = { ...FULL, knee: 'return' };
  for (const w of WEEKS.filter((x) => x >= 8)) {
    assert.ok(swings(w, back) <= swings(w), `week ${w}: ${swings(w, back)} swings, usual ${swings(w)}`);
    assert.ok(squats(w, back) <= squats(w), `week ${w}: ${squats(w, back)} squats, usual ${squats(w)}`);
    assert.ok(sprints(w, back) <= sprints(w), `week ${w}`);
    assert.ok(P.planLoad(w, back) <= P.planLoad(w), `week ${w}`);
  }
  assert.equal(swings(8), 20); assert.equal(swings(10), 40); assert.equal(squats(10), 18);
});

test('knee status return: the swing has a maximum of 2 series, at 80 percent power', () => {
  let n = 0;
  for (const w of WEEKS.filter((x) => x >= 8 && x < 35)) for (const d of DAYS) {
    const b = block(day(w, d, { ...FULL, knee: 'return' }), 'explode');
    if (!b || !/swing/i.test(b.lines.join(' '))) continue;
    const all = b.lines.join(' ') + ' ' + b.note, r = all.match(/: (\d) series/) || all.match(/the push-up: (\d)\./);
    assert.ok(r && +r[1] <= 2, `week ${w} day ${d}: ${all}`);
    assert.match(all, /80 percent power/, `week ${w} day ${d}`);
    n++;
  }
  assert.ok(n >= 12, 'the swing is in ' + n + ' sessions');
});

test('the knee steps go from protect to clear, and each step has clear conditions', () => {
  assert.deepEqual(plain(P.KNEE_STEPS.map((x) => x.k)), ['protect', 'return', 'clear']);
  for (const x of P.KNEE_STEPS) { assert.ok(x.now.length >= 3); if (x.k !== 'clear') assert.ok(x.next.some((t) => /physiotherapist agrees/.test(t))); }
  assert.equal(P.status({}).knee, 'protect', 'the safe default');
});

test('the first 2 weeks after knee clearance have 2 sets of the jumps', () => {
  const sets = (w, st) => +lines(day(w, 3, st)).match(/split jumps\. Each leg\. (\d) sets/)[1];
  assert.equal(sets(10), 3);
  assert.equal(sets(10, { ...FULL, kneeW: 10 }), 2);
  assert.equal(sets(11, { ...FULL, kneeW: 10 }), 2);
  assert.equal(sets(11, { ...FULL, kneeW: 9 }), 3);
});

test('hard rounds need the permission of the switch and a cleared knee', () => {
  for (const w of WEEKS.filter((x) => x >= 8)) for (const d of DAYS) {
    const s = day(w, d, { ...FULL, hard: false });
    if (s.kind === 'bjj' && P.phaseOf(w).n < 4) assert.match(block(s, 'rounds').lines.join(' '), /No hard rounds/i, `week ${w} day ${d}`);
    if (['bjj', 'sim', 'comp'].includes(s.kind)) assert.ok(s.alerts.some((a) => a.id === 'hard'), `week ${w} day ${d}`);
    if (['gym', 'strike', 'cardio'].includes(s.kind)) assert.deepEqual(plain(s), plain(day(w, d)), 'the switch must not change the gym');
  }
});

test('with full clearance, no session has an alert', () => { for (const w of WEEKS) for (const d of DAYS) assert.equal(day(w, d).alerts.length, 0, `week ${w} day ${d}`); });

test('the light version has fewer sets, an easy row, and no test', () => {
  const st = { ...FULL, tired: true };
  assert.match(lines(day(10, 3, st)), /Back squat: 2 ×/);
  assert.match(lines(day(10, 0, st)), /Easy row: 22 minutes/);
  assert.equal(block(day(16, 0, st), 'jump'), undefined);
  assert.equal(day(10, 1, st).title, 'BJJ, Tuesday class (light)');
  assert.match(block(day(31, 5, st), 'sim').lines[0], /^2 rounds/);
  assert.match(lines(day(30, 0, st)), /Box jump, step down: 2 × 3/); assert.match(lines(day(30, 0, st)), /Back squat: 2 × 3, RPE 7/);
  assert.match(block(day(35, 1, st), 'rounds').lines[0], /No hard rounds/);
  for (const w of WEEKS.filter((x) => x >= 9)) for (const d of DAYS) assert.ok(day(w, d, st).mins * day(w, d, st).rpe <= day(w, d).mins * day(w, d).rpe, `week ${w} day ${d}`);
});

test('the light version of a gym day has less work than the usual version, from Week 9', () => {
  /* Only the jumps and the lifts: a carry circuit has rounds, not sets. */
  const sets = (s) => s.blocks.filter((x) => x.key === 'explode' || x.key === 'strength').reduce((a, x) => a + (x.lines.join('\n').match(/(\d+) ×/g) || []).reduce((c, y) => c + parseInt(y, 10), 0), 0);
  const series = (s) => { const r = lines(s).match(/the push-up: (\d)\./); return r ? +r[1] : 0; };
  for (const w of WEEKS.filter((x) => x >= 9)) for (const d of DAYS) {
    const a = day(w, d), b = day(w, d, { ...FULL, tired: true });
    if (a.kind !== 'gym') continue;
    assert.ok(b.mins < a.mins || (light(w) || P.isRamp(w) || P.isTravel(w)), `week ${w} day ${d}: ${b.mins} minutes, usual ${a.mins}`);
    assert.ok(sets(b) + 4 * series(b) < sets(a) + 4 * series(a) || light(w) || P.isRamp(w) || P.isTravel(w) || P.isTest(w), `week ${w} day ${d}: ${sets(b)} sets, usual ${sets(a)}`);
    assert.doesNotMatch(lines(b), /5-minute row test|maximum reps|seconds hard|minutes hard/, `week ${w} day ${d}`);
  }
});

/* ---------- The week ---------- */
test('the week order: Engine, class, class, Power, easy cardio, striking, rest', () => {
  for (const w of WEEKS.filter((x) => x >= 6 && x <= 28 && !P.isTravel(x) && !light(x))) {
    assert.deepEqual(plain(DAYS.map((d) => day(w, d).kind)), ['gym', 'bjj', 'bjj', 'gym', 'cardio', 'strike', 'rest'], `week ${w}`);
    assert.equal(day(w, 0).title, 'Engine day'); assert.equal(day(w, 3).title, 'Power day');
  }
});

test('from Week 29 the week order is Power, class, class, rest, class, match simulation, rest', () => {
  for (const w of [29, 30, 31, 33, 34]) assert.deepEqual(plain(DAYS.map((d) => day(w, d).kind)), ['gym', 'bjj', 'bjj', 'rest', 'bjj', 'sim', 'rest'], `week ${w}`);
});

test('from Week 4, Sunday is a rest day', () => { for (const w of WEEKS.filter((x) => x >= 4 && x !== 11)) assert.equal(day(w, 6).kind, 'rest', `week ${w}`); });

test('no heavy leg work on the day before a class at home, from Week 6 to Week 28', () => {
  for (const w of WEEKS.filter((x) => x >= 6 && x <= 28)) for (const d of [0, 1]) {
    if (day(w, d + 1).kind !== 'bjj') continue;
    assert.doesNotMatch(lines(day(w, d)), /back squat|leg press|deadlift|split squat/i, `week ${w} day ${d}`);
  }
});

test('a rest day has no tick, and each other session has one', () => {
  for (const w of WEEKS) for (const d of DAYS) { const s = day(w, d); assert.equal(s.tick, s.kind !== 'rest'); if (s.kind === 'rest') assert.equal(s.mins * s.rpe, 0); else assert.ok(s.mins > 0 && s.rpe > 0, `week ${w} day ${d}`); }
});

/* ---------- Load ---------- */
test('each full week is 130 percent or less of the last 4 full weeks', () => {
  const L = {}; for (const w of WEEKS) L[w] = P.planLoad(w);
  for (const w of WEEKS.filter((x) => x >= 5 && x <= 34)) {
    if (light(w)) continue;
    const prev = WEEKS.filter((x) => x < w && !light(x)).slice(-4);
    const r = L[w] / (prev.reduce((a, x) => a + L[x], 0) / prev.length);
    assert.ok(r <= 1.3, `week ${w}: ${r.toFixed(2)}`);
  }
});

test('a light week has 65 percent or less of the load of the full week before it', () => {
  for (const w of [8, 20, 24, 28, 32]) assert.ok(P.planLoad(w) <= 0.65 * P.planLoad(w - 1), `week ${w}`);
});

test('no more than 3 full weeks come in a row, from Week 9 to Week 34', () => {
  let run = 0; for (let w = 9; w <= 34; w++) { run = light(w) ? 0 : run + 1; assert.ok(run <= 3 || (w === 18 || w === 19), `week ${w}: ${run}`); }
});

test('the first full week after a break is a ramp week: 2 sets, a shorter row, and no hard round', () => {
  for (const w of [9, 15]) {
    assert.ok(P.isRamp(w));
    assert.match(lines(day(w, 3)), /Back squat: 2 ×/);
    assert.match(lines(day(w, 0)), /3 × [46] minutes/);
    assert.doesNotMatch(block(day(w, 1), 'rounds').name, /hard/);
    assert.ok(P.planLoad(w) < 0.85 * P.planLoad(w + 1), `week ${w}`);
  }
});

test('Week 13 comes after a light week: 2 sets, 3 efforts, and rounds at effort 6', () => {
  assert.match(lines(day(13, 0)), /3 × 4 minutes hard/); assert.equal(day(13, 0).blocks[1].timers[0].secs, 21 * 60);
  assert.match(lines(day(13, 3)), /2 sets/); assert.doesNotMatch(lines(day(13, 3)), /3 ×|3 sets/);
  assert.ok(day(13, 1).rpe <= 6); assert.match(day(13, 3).note, /Power day of Week 9/); assert.ok(P.isRamp(9));
});

test('in Week 35, only Tuesday and Saturday have rounds at match pace', () => {
  assert.deepEqual(DAYS.filter((d) => /match pace/i.test(block(day(35, d), 'rounds') ? block(day(35, d), 'rounds').lines.join(' ') : (day(35, d).kind === 'sim' ? 'match pace' : ''))), [1, 5]);
  for (const d of [2, 4]) assert.ok(day(35, d).rpe <= 5);
});

test('the taper cuts the load by 40 to 60 percent, and it keeps the intensity', () => {
  const full = P.planLoad(34);
  assert.ok(P.planLoad(35) >= 0.4 * full && P.planLoad(35) <= 0.6 * full, String(P.planLoad(35) / full));
  const event = day(36, 5).mins * day(36, 5).rpe;
  assert.ok(P.planLoad(36) - event <= 0.4 * full);
  for (const w of [35, 36]) { const s = day(w, 0); assert.equal(s.title, 'Sharp day'); assert.ok(s.mins <= 25); assert.match(lines(s), /Back squat: 2 × 3 at the weight of Week 34/); assert.match(lines(s), /4 × 10 seconds hard/); }
});

/* ---------- Explosive work ---------- */
test('the explosive work follows the order Fire, Force, Flight, and a new jump starts with 2 sets', () => {
  assert.deepEqual(plain([1, 5, 17, 29].map((w) => P.explodeStage(w))), ['Fire', 'Force', 'Flight', 'Sharp']);
  for (const w of [17, 21, 25]) assert.equal(P.SETS[w], 2, `week ${w}`);
  const T = (w) => lines(day(w, PWR(w)));
  for (const w of WEEKS.filter((x) => x < 25)) assert.doesNotMatch(T(w), /drop jump/i, `week ${w}`);
  for (const w of WEEKS.filter((x) => x < 21)) assert.doesNotMatch(T(w), /skater/i, `week ${w}`);
  for (const w of WEEKS.filter((x) => x >= 17 && x < 25 && !light(x))) assert.match(T(w), /drop to stick/i, `week ${w}`);
  for (const w of [25, 26, 27]) assert.match(T(w), /Drop jump from a low step/, `week ${w}`);
});

test('the volume of the explosive work changes by 20 percent or more in the full weeks of Phase 2', () => {
  for (const w of [18, 19, 22, 23, 26, 27]) { const a = P.SETS[w - 1], b = P.SETS[w]; assert.ok(Math.abs(b - a) / a >= 0.2, `week ${w}`); }
  for (const w of [18, 19, 22, 23, 26, 27]) { const a = P.ROUNDS[w - 1], b = P.ROUNDS[w]; assert.ok(Math.abs(b - a) / a >= 0.2, `rounds of week ${w}`); }
});

test('the swing and push-up series has 40 to 100 reps, on a clock', () => {
  for (const w of Object.keys(P.ROUNDS)) {
    const b = block(day(+w, 0), 'explode'), reps = 20 * P.ROUNDS[w];
    assert.ok(reps >= 40 && reps <= 100);
    assert.match(b.lines.join(' '), new RegExp('This is ' + reps + ' reps of each'));
    assert.ok(b.timers.length === 1);
  }
});

/* ---------- Strength ---------- */
test('the strength work: 5 to 6 reps in Phase 1, 3 to 5 in Phase 2, and 3 in Phase 3 and the taper', () => {
  for (const w of [10, 11, 16]) assert.match(lines(day(w, 3)), /Back squat: 3 × 5 to 6/, `week ${w}`);
  for (const w of [17, 18, 19, 21, 22, 23, 25, 26, 27]) assert.match(lines(day(w, 3)), /Back squat: 3 × 3 to 5, RPE 8/, `week ${w}`);
  for (const w of [20, 24, 28]) assert.match(lines(day(w, 3)), /Back squat: 2 × 3 to 5, RPE 8/, `light week ${w} keeps the intensity`);
  for (const w of [29, 30, 31, 33, 34]) assert.match(lines(day(w, 0)), /Back squat: 3 × 3, RPE 8/, `week ${w}`);
});

test('from Week 9, the warm-up sets come before the first heavy lift', () => {
  let n = 0;
  for (const w of WEEKS.filter((x) => x >= 9)) for (const d of DAYS) for (const knee of P.KNEE) for (const tired of [true, false]) {
    const b = block(day(w, d, { ...FULL, knee, tired }), 'strength');
    if (!b || !/Back squat|Leg press/.test(b.lines.join(' '))) continue;
    assert.match(b.lines[0], /^Warm-up sets: /, `week ${w} day ${d} ${knee}`);
    assert.match(b.lines[1], /^(Back squat|Leg press): /, `week ${w} day ${d} ${knee}`);
    n++;
  }
  assert.ok(n > 100);
  assert.match(block(day(8, 3), 'strength').note, /warm-up sets/);
});

test('the side strength and the long hold stay in the program from Week 9 to Week 34', () => {
  for (const w of WEEKS.filter((x) => x >= 9 && x <= 34 && ![12, 13].includes(x))) {
    const t = DAYS.map((d) => lines(day(w, d))).join('\n');
    assert.match(t, /Copenhagen plank/, `week ${w}`);
    if (w !== 14) assert.match(t, /Body-lock squeeze/, `week ${w}`);
    assert.ok((t.match(/cable chop/g) || []).length <= 1, `week ${w} has the chop two times`);
  }
});

test('no set goes to failure: each strength block tells you to keep good reps', () => {
  for (const w of WEEKS.filter((x) => x < 35)) for (const d of DAYS) { const s = day(w, d); if (s.kind !== 'gym') continue; const b = block(s, 'strength'); if (b && !/Travel/.test(s.title) && w >= 9 && P.phaseOf(w).n !== 1) assert.match(b.note, /good reps left/, `week ${w}`); }
});

test('each home week from Week 5 to Week 34 trains a squat or press, a hinge, a push, a pull, and the neck', () => {
  for (const w of WEEKS.filter((x) => x >= 5 && x <= 34 && ![12, 13].includes(x))) {
    const t = DAYS.map((d) => lines(day(w, d))).join('\n');
    for (const re of [/Back squat/, /Romanian deadlift/, /bench press/, /Pull-up|One-arm dumbbell row/, /Neck flexion/]) assert.match(t, re, `week ${w} ${re}`);
  }
});

/* ---------- Rower ---------- */
test('from Week 9, the row comes before the lifts on the Engine day', () => {
  for (const w of [9, 10, 11, 15, 16]) { const k = keys(day(w, 0)); assert.ok(k.indexOf('row') < k.indexOf('strength'), `week ${w}: ${k}`); }
});

test('the row: steady, then 4 × 4 minutes, then match rounds and 4 × 4 in turn', () => {
  const row = (w) => { const b = block(day(w, ENG(w)), 'row'); return b.name + ' ' + b.lines.join(' '); };
  assert.match(row(9), /3 × 6 minutes at RPE 6/);
  for (const w of [10, 11, 18, 21, 23, 26]) assert.match(row(w), /4 × 4 minutes hard/, `week ${w}`);
  assert.match(row(15), /3 × 4 minutes hard/);
  for (const [w, b] of [[17, 10], [19, 15], [22, 20]]) assert.match(row(w), new RegExp(b + ' seconds hard, ' + (60 - b) + ' seconds easy'), `week ${w}`);
  for (const w of [25, 27]) assert.match(row(w), /30 seconds at your test pace/, `week ${w}`);
});

test('no row effort at full power is longer than 20 seconds', () => {
  for (const w of WEEKS) for (const d of DAYS) for (const b of day(w, d).blocks) for (const l of b.lines) { const x = l.match(/(\d+) seconds hard/); if (x) assert.ok(+x[1] <= 20, `week ${w}: ${l}`); }
});

test('the row test is in Weeks 4, 8, 16, 20, 24, 28, and 32, and it comes before the hard work', () => {
  const has = WEEKS.filter((w) => DAYS.some((d) => day(w, d).blocks.some((b) => b.name === 'Row test')));
  assert.deepEqual(has, [4, 8, 16, 20, 24, 28, 32]);
  for (const w of [16, 20, 24, 28, 32]) for (const d of DAYS) { const k = keys(day(w, d)); if (!day(w, d).blocks.some((b) => b.name === 'Row test')) continue; for (const x of ['strength', 'explode', 'carry']) if (k.includes(x)) assert.ok(k.indexOf('row') < k.indexOf(x), `week ${w}: ${k}`); }
});

test('the last tests are on Thursday of Week 32, 5 days after the largest simulation', () => {
  const s = day(32, 3);
  assert.equal(s.title, 'Test day'); assert.deepEqual(keys(s), ['prime', 'jump', 'row']);
  assert.equal(P.SIM[31].n, Math.max(...Object.values(plain(P.SIM)).map((x) => x.n)));
  assert.doesNotMatch(lines(day(32, 0)), /test|jump/i);
  assert.equal(block(day(32, 3, { ...FULL, knee: 'return' }), 'jump'), undefined);
  assert.equal(day(32, 3, { ...FULL, elbow: false }).kind, 'rest');
});

test('the row paces come from the 5-minute test, and the zones get faster in order', () => {
  const p = P.rowPaces(1250), sec = (s) => { const [a, b] = s.split(':').map(Number); return a * 60 + b; };
  assert.equal(p.test, '2:00');
  const fast = (z) => sec(p[z].split(' to ')[0]), slow = (z) => sec(p[z].split(' to ')[1]);
  assert.ok(slow('easy') > fast('easy') && fast('easy') > slow('steady') && fast('steady') > slow('hard') && fast('hard') > sec(p.test));
  assert.equal(P.rowPaces(0), null);
});

test('the pace marks use the last test, and give no text before the first test', () => {
  assert.equal(P.rowText('Row{easy}', {}, 5), 'Row');
  assert.match(P.rowText('Row{easy}', { 4: 1250 }, 5), /^Row, pace 2:1\d to 2:2\d \/500m$/);
  assert.equal(P.lastTest({ 4: 1200, 8: 1250 }, 8).m, 1200);
  assert.equal(P.lastTest({ 4: 1200, 8: 1250 }, 8, true).m, 1250);
  assert.match(P.rowText('Go{start}', { 4: 1200, 8: 1250 }, 8), /2:05/);
});

test('each rower block gives the stroke rate', () => {
  for (const w of WEEKS) for (const d of DAYS) for (const st of VARIANTS) for (const b of day(w, d, st).blocks) {
    if (b.key !== 'row' || !b.lines.some((l) => /^Row|^Easy row|Match rounds|power strokes/i.test(l)) || w <= 3 || w >= 35 || b.mins === 0) continue;
    assert.match(b.lines.join(' '), /s\/m/, `week ${w} day ${d}`);
  }
});

/* ---------- Timers ---------- */
test('each timer is correct: the steps give the total, and it fits in the block', () => {
  let n = 0;
  for (const w of WEEKS) for (const d of DAYS) for (const st of VARIANTS) for (const b of day(w, d, st).blocks) for (const t of b.timers) {
    n++;
    assert.equal(t.seq.reduce((a, x) => a + x.s, 0), t.secs);
    for (const x of t.seq) { assert.ok(x.s > 0 && x.n && ['go', 'easy', 'rest'].includes(x.k), t.name); }
    if (b.mins) assert.ok(t.secs <= b.mins * 60 + 1, `week ${w} day ${d}: ${t.name} ${t.secs} s in ${b.mins} minutes`);
  }
  assert.ok(n > 100);
});

test('the timer of the match rounds has one burst in each minute', () => {
  const t = block(day(17, 0), 'row').timers[0], go = t.seq.filter((x) => x.k === 'go');
  assert.equal(go.length, 25); assert.ok(go.every((x) => x.s === 10)); assert.equal(t.secs, 29 * 60);
  const u = block(day(10, 0), 'row').timers[0];
  assert.deepEqual(plain(u.seq.filter((x) => x.k === 'go').map((x) => x.s)), [240, 240, 240, 240]);
});

/* ---------- BJJ ---------- */
test('hard rounds are on Tuesday only, from Week 10 to Week 27', () => {
  for (const w of WEEKS.filter((x) => x >= 8 && x < 35)) for (const d of DAYS) { const s = day(w, d); if (s.kind === 'bjj' && /\d hard/.test(block(s, 'rounds').name)) { assert.equal(d, 1, `week ${w}`); assert.ok(P.HARD[w] >= 2 && P.HARD[w] <= 4); } }
  assert.equal(WEEKS.filter((w) => P.HARD[w]).length, 12);
});

test('each class from Week 8 has a focus with a success rule, and a plan before and after the class', () => {
  for (const w of WEEKS.filter((x) => x >= 8)) for (const d of DAYS) { const s = day(w, d); if (s.kind !== 'bjj') continue; assert.deepEqual(keys(s), ['before', 'focus', 'rounds', 'after'], `week ${w} day ${d}`); assert.match(block(s, 'focus').lines.join(' '), /Success:/); }
});

test('the class focus covers each primary gap in Phase 1 and Phase 2', () => {
  assert.equal(P.focusKey(8), 'escape'); assert.equal(P.focusKey(10), 'butterfly'); assert.equal(P.focusKey(15), 'bodylock'); assert.equal(P.focusKey(30), 'plan');
  assert.deepEqual([...new Set(HOME_P2.map((w) => P.focusKey(w)))].sort(), ['bodylock', 'butterfly', 'escape', 'finish', 'guard']);
});

test('the match simulation adds rounds first, then makes the rests shorter, then copies the event', () => {
  const S = (w) => P.SIM[w];
  assert.deepEqual([29, 30, 31].map((w) => S(w).n), [3, 4, 5]);
  assert.ok(S(33).rest < S(31).rest && S(33).n < S(31).n);
  assert.match(S(34).say, /Competition format/);
  assert.equal(S(35).n, 2); assert.equal(S(32), undefined);
  for (const w of [29, 30, 31, 33, 34, 35]) { const t = block(day(w, 5), 'sim').timers[0]; assert.equal(t.seq.filter((x) => x.k === 'go').length, S(w).n); assert.ok(t.seq.filter((x) => x.k === 'go').every((x) => x.s === 300)); }
});

/* ---------- Taper and event ---------- */
test('the event is on the Saturday of Week 36', () => {
  assert.equal(day(36, 5).kind, 'comp'); assert.equal(P.iso(P.addDays(P.weekStart(36), 5)), P.iso(P.COMP));
  assert.deepEqual(keys(day(36, 5)), ['morning', 'prime', 'between', 'after']);
});

test('in the event week, the last class is on Wednesday with no hard rounds', () => {
  assert.match(block(day(36, 2), 'rounds').lines.join(' '), /No hard rounds/);
  assert.equal(day(36, 1).opt, true); assert.equal(day(36, 3).kind, 'rest'); assert.equal(day(36, 4).kind, 'cardio');
});

/* ---------- Trip ---------- */
test('the travel weeks are Weeks 11 to 14, and each flight day is a rest day', () => {
  assert.deepEqual(plain(P.TRAVEL_W), [11, 12, 13, 14]);
  for (const [w, d] of [[11, 4], [12, 0], [12, 4], [14, 0]]) { const s = day(w, d); assert.equal(s.kind, 'rest', `week ${w} day ${d}`); assert.match(s.title, /flight/i); }
});

test('no hard class and no gym session in the first 2 days after a long flight', () => {
  for (const [w, d] of [[11, 5], [11, 6]]) assert.ok(['rest', 'cardio'].includes(day(w, d).kind));
  assert.match(day(14, 1).title, /light/);
});

test('in the travel weeks, no session needs the rower, and the third trip week has 2 classes, a leg session, and an engine session', () => {
  assert.deepEqual(plain(DAYS.map((d) => day(13, d).kind)), ['gym', 'bjj', 'bjj', 'gym', 'rest', 'bjj', 'rest']);
  assert.equal(day(13, 5).opt, true);
  assert.ok(!WEEKS.filter((w) => w === 12 || w === 13).some((w) => DAYS.some((d) => day(w, d).blocks.some((b) => b.name === 'Row test'))));
});

test('the travel sessions follow the knee status', () => {
  for (const [w, d] of [[12, 2], [13, 3], [13, 0]]) { const s = day(w, d, { ...FULL, knee: 'protect' }); assert.doesNotMatch(lines(s), /jump|split|\brun\b|single-leg squat/i, `week ${w} day ${d}`); }
});

test('the return week has 2 light classes, one Power day, and no Engine day', () => {
  assert.deepEqual(plain(DAYS.map((d) => day(14, d).title)).filter((t) => /Engine/.test(t)), []);
  assert.equal(day(14, 3).title, 'Power day'); assert.ok(light(14));
});

/* ---------- Tasks ---------- */
test('the week tasks keep the old ids, so that the old ticks stay', () => {
  const ids = (w) => plain(P.weekTasks(w, FULL).map((t) => t.id));
  for (const [w, id] of [[1, 'elbow'], [1, 'gaprows'], [3, 'elbow48'], [3, 'gp-inner'], [4, 'gp-intel'], [10, 'trip'], [10, 'rules27'], [17, 'tune'], [18, 'film'], [28, 'div'], [29, 'reg'], [30, 'charts'], [34, 'scout'], [35, 'plan'], [35, 'day'], [36, 'sleep'], [36, 'postmortem'], [5, 'fast'], [5, 'video'], [5, 'gtg'], [5, 'weight'], [5, 'review']]) assert.ok(ids(w).includes(id), `week ${w} ${id}`);
  for (const w of WEEKS) assert.equal(new Set(ids(w)).size, ids(w).length);
});

test('each fasting day is a full rest day, and there is no fasting on the trip, before a test week, and in the taper', () => {
  for (const w of WEEKS) for (const d of P.fastDays(w)) assert.equal(day(w, d).kind, 'rest', `week ${w} day ${d}`);
  for (const w of [11, 12, 13, 15, 19, 23, 27, 31, 35, 36]) assert.equal(P.fastDays(w).length, 0, `week ${w}`);
  for (const w of [29, 30, 33, 34]) assert.deepEqual(plain(P.fastDays(w)), [6], `week ${w}`);
  for (const w of WEEKS.filter((x) => x >= 9)) assert.equal(P.weekTasks(w, FULL).some((t) => t.id === 'fast'), P.fastDays(w).length > 0, `week ${w}`);
});

test('the tests have a task, and the strength practice needs a cleared knee', () => {
  const has = (w, id, st) => P.weekTasks(w, st || FULL).some((t) => t.id === id);
  for (const w of [8, 16, 20, 24, 28]) assert.ok(has(w, 'pull'), `week ${w}`);
  for (const w of [20, 24, 28]) assert.ok(has(w, 'pace'), `week ${w}`);
  assert.ok(has(8, 'knee') && has(9, 'knee') && has(20, 'hop') && has(16, 'step'));
  assert.ok(has(10, 'gtg')); assert.ok(!has(10, 'gtg', { ...FULL, knee: 'protect' })); assert.ok(!has(30, 'gtg'));
});

test('each test task has its day in the week, and it obeys the body status', () => {
  const has = (w, id, st) => P.weekTasks(w, st || FULL).some((t) => t.id === id);
  for (const w of [20, 24, 28]) { assert.match(block(day(w, 1), 'rounds').lines[0], /^1 hard round of 5 minutes/, `week ${w}`); assert.equal(day(w, 1).rpe, 6); }
  for (const w of [16, 20, 24, 28]) { const k = keys(day(w, 3)); assert.ok(k.includes('pull') && k.indexOf('pull') < k.indexOf('strength'), `week ${w}: ${k}`); }
  assert.ok(keys(day(20, 0)).includes('jump'));
  for (const w of WEEKS.filter((x) => x >= 8)) for (const st of [{ ...FULL, knee: 'protect' }, { ...FULL, knee: 'return' }, { ...FULL, hard: false }, { ...FULL, elbow: false }]) {
    assert.ok(!has(w, 'pace', st), `week ${w}`);
    if (st.knee !== 'clear') { assert.ok(!has(w, 'hop', st)); assert.ok(!has(w, 'gtg', st)); }
    if (st.knee === 'protect') { assert.ok(!has(w, 'film', st), `week ${w}`); assert.doesNotMatch(P.weekTasks(w, st).map((t) => t.det).join(' '), /Test 1 point/); }
    if (!st.elbow) assert.ok(!has(w, 'pull', st), `week ${w}`);
  }
  for (const w of WEEKS.filter((x) => x >= 5 && x < 29)) assert.doesNotMatch(P.weekTasks(w, FULL).map((t) => t.det).join(' '), /open mat/i, `week ${w} has no open mat`);
});

test('the dates stay correct when the time zone changes while the page is open', () => {
  const old = process.env.TZ, seen = [];
  try {
    for (const tz of ['America/Toronto', 'Asia/Hong_Kong', 'Asia/Tokyo', 'America/Toronto', 'Pacific/Auckland', 'America/Los_Angeles', 'UTC']) {
      process.env.TZ = tz;
      seen.push(new Date(2027, 0, 18).getTimezoneOffset());
      assert.equal(P.iso(P.weekStart(1)), '2026-11-02', tz); assert.equal(P.iso(P.START), '2026-11-02', tz); assert.equal(P.iso(P.COMP), '2027-07-10', tz);
      for (const w of WEEKS) for (const d of DAYS) { const q = P.addDays(P.weekStart(w), d); assert.equal(P.weekOf(q), w, `${tz} week ${w} day ${d}`); assert.equal((q.getDay() + 6) % 7, d, `${tz} week ${w} day ${d}`); assert.equal(P.daysBetween(P.START, q), (w - 1) * 7 + d); }
      assert.equal(P.weekOf(new Date(2027, 0, 18, 9)), 12, tz); assert.equal(P.weekOf(new Date(2027, 0, 17, 23, 59)), 11, tz);
      assert.equal(P.daysBetween(new Date(2027, 0, 18, 23), P.COMP), 173, tz);
      assert.equal(P.targetAt(new Date(2027, 2, 1)), 75.5); assert.equal(P.targetAt(new Date(2026, 10, 29)), 73);
    }
  } finally { if (old == null) delete process.env.TZ; else process.env.TZ = old; }
  assert.ok(new Set(seen).size >= 5, 'the time zone of the test did not change: ' + seen);
});

test('the monthly body scan is in one week of each month', () => {
  const W = WEEKS.filter((w) => P.scanWeek(w));
  assert.deepEqual(W, [5, 9, 14, 18, 22, 26, 31, 35]);
  assert.match(P.weightText(9), /monthly body scan/); assert.doesNotMatch(P.weightText(10), /monthly/);
});

test('the weight target holds 75 to 76 kg from November 30', () => {
  assert.equal(P.targetAt(new Date(2026, 10, 15)), 73); assert.equal(P.targetAt(new Date(2027, 2, 1)), 75.5);
  assert.deepEqual(plain(P.bandAt(new Date(2027, 2, 1))), { lo: 75, hi: 76 }); assert.equal(P.bandAt(new Date(2026, 10, 20)), null);
  assert.equal(P.bandText(), '75 to 76 kg (165.3 to 167.6 lb)');
});

test('the week line gives the primary content of each week', () => {
  assert.equal(P.weekLine(10), 'BJJ: butterfly guard top. Engine: 4 × 4 minutes.');
  assert.equal(P.weekLine(19), 'BJJ: mount and armbar escapes. Engine: match rounds, 15-second efforts.');
  assert.match(P.weekLine(33), /4 rounds with 6 minutes/);
  for (const w of WEEKS) assert.ok(P.weekLine(w).length > 0, `week ${w}`);
});

/* ---------- Records ---------- */
const blank = (x) => Object.assign(P.migrate(null), { cleared: true, hard: true, knee: 'clear' }, x || {});
const week = (x) => Object.assign(P.blankWeek(), x);

test('a lift record finds its exercise in the text of each phase', () => {
  const id = (l) => { const x = P.liftOf(l); return x && x.id; };
  assert.equal(id('Back squat: 3 × 5 to 6, RPE 7 to 8. Rest 2 to 3 minutes'), 'squat');
  assert.equal(id('Push-up, and later the dumbbell bench press: 3 × 8 to 12'), 'bench');
  assert.equal(id('One-arm dumbbell row: 3 × 10 each arm. Do it between the bench press sets'), 'dbrow');
  assert.equal(id('Pull-up or lat pulldown: 3 × 6 to 8'), 'pullup');
  assert.equal(id('Rounds of the swing and the push-up: 2. This is 40 reps of each'), null);
  assert.equal(id('Box jump, step down: 3 × 3'), null);
  const seen = new Set(); for (const w of WEEKS) for (const d of DAYS) for (const b of day(w, d).blocks) for (const l of b.lines) if (P.liftOf(l)) seen.add(P.liftOf(l).id);
  for (const L of P.LIFTS) if (L.id !== 'legpress') assert.ok(seen.has(L.id), L.id);
});

test('the next weight: add a step at the top reps with 2 reps left. If not, keep it', () => {
  const line = 'Back squat: 3 × 5 to 6, RPE 7 to 8', L = (r, rpe, u) => [{ d: '2027-01-07', w: 185, u: u || 'lb', r, rpe }];
  assert.deepEqual(plain(P.nextLoad(line, L(6, 8), 'lb')), { w: 195, go: 'up', last: L(6, 8)[0] });
  assert.equal(P.nextLoad(line, L(6, 9), 'lb').go, 'same');
  assert.equal(P.nextLoad(line, L(5, 8), 'lb').w, 185);
  assert.equal(P.nextLoad(line, L(4, 9), 'lb').w, 175);
  assert.equal(P.nextLoad(line, L(6, 8), 'lb', true).w, 185, 'a light week keeps the weight');
  assert.equal(P.nextLoad(line, L(6, 9), 'kg').w, 83.75);
  assert.equal(P.nextLoad(line, [], 'lb'), null); assert.equal(P.nextLoad('Dead bug: 3 × 8', L(6, 8), 'lb'), null);
});

test('the estimated maximum uses the reps in reserve, and only sets of 10 reps or fewer', () => {
  assert.equal(Math.round(P.oneRep({ w: 185, r: 6, rpe: 8 })), 234);
  assert.equal(P.oneRep({ w: 100, r: 12, rpe: 8 }), 0); assert.equal(P.oneRep({ w: 0, r: 5, rpe: 8 }), 0);
});

test('the load is minutes × effort. A completed session with no log uses the planned values', () => {
  const s = blank({ weeks: { w10: week({ days: [true, true, false, false, false, false, false], log: { 1: { rpe: 7, min: 80 }, 6: { rpe: 5, min: 60 } } }) } });
  assert.equal(P.dayLoad(s, 10, 0), day(10, 0).mins * day(10, 0).rpe);
  assert.equal(P.dayLoad(s, 10, 1), 560); assert.equal(P.dayLoad(s, 10, 2), 0);
  assert.equal(P.dayLoad(s, 10, 6), 300, 'an extra session on a rest day counts');
  assert.equal(P.weekLoad(s, 10), P.dayLoad(s, 10, 0) + 560 + 300);
});

test('the base load uses the last 4 full weeks, and it does not use the planned light weeks', () => {
  const full = week({ days: [true, true, true, true, false, true, false] }), W = {}; for (let w = 9; w <= 19; w++) W['w' + w] = plain(full);
  const s = blank({ weeks: W });
  assert.equal(P.baseLoad(s, 17), (P.weekLoad(s, 11) + P.weekLoad(s, 13) + P.weekLoad(s, 15) + P.weekLoad(s, 16)) / 4);
  assert.equal(P.baseLoad(blank(), 17), 0);
  assert.ok(P.outlook(s, 17, 0) > 0);
});

test('the prompts: pain, tired days, low energy, and a fast increase of the load', () => {
  const ids = (s, w, d) => plain(P.advice(s, w, d).map((a) => a.id));
  assert.deepEqual(ids(blank(), 10, 2), []);
  assert.deepEqual(ids(blank({ weeks: { w10: week({ log: { 0: { pain: 4, part: 'knee' }, 1: { pain: 3, part: 'Knee' } } }) } }), 10, 2), ['pain']);
  assert.deepEqual(ids(blank({ weeks: { w10: week({ ready: [1, 1, 1, 0, 0, 0, 0] }) } }), 10, 2), ['tired']);
  assert.deepEqual(ids(blank({ weeks: { w9: week({ energy: 4 }), w10: week({ energy: 4 }) } }), 10, 2), ['energy']);
  const low = week({ log: { 1: { rpe: 5, min: 60 } } });
  assert.deepEqual(ids(blank({ weeks: { w5: plain(low), w6: plain(low), w7: plain(low), w9: plain(low), w10: week({}) } }), 10, 0), ['load']);
});

test('a completed day keeps the body status of that day', () => {
  const s = blank({ knee: 'clear', weeks: { w10: week({ snap: { 3: { e: 1, h: 1, k: 'protect', w: 0, t: 0 } } }) } });
  assert.match(lines(P.sessionAt(s, 10, 3)), /Leg press/); assert.match(lines(P.sessionAt(s, 11, 3)), /Back squat/);
  assert.deepEqual(plain(P.snapOf(s, 11, 3)), { e: 1, h: 1, k: 'clear', w: 0, t: 0 });
});

test('the text for the journal has the fields of the database', () => {
  const s = blank({ lifts: { squat: [{ d: '2027-01-07', w: 185, u: 'lb', r: 6, rpe: 8 }] }, weeks: { w10: week({ days: [false, true, true, true, false, false, false], log: { 1: { rpe: 7, min: 90, en: 6, note: 'Release and reset.' }, 2: { rpe: 6, min: 90, en: 7, pain: 2, part: 'knee' } } }) } });
  assert.equal(P.dayText(s, 10, 1), 'Date: 2027-01-05\nType: Class, BJJ, Tuesday class\nEnergy Level: 6\nInjury Flag: No\nKey Takeaway: Release and reset.\nEffort: 7 of 10, 90 minutes');
  assert.match(P.dayText(s, 10, 2), /Injury Flag: Yes, knee, 2 of 10/);
  assert.match(P.dayText(s, 10, 3), /Back squat: 185 lb × 6, RPE 8/);
  const t = P.weekText(s, 10);
  assert.match(t, /^Week Start: 2027-01-04\nSessions Attended: 2\nNotes:/); assert.match(t, /Energy: 6\.5 of 10/); assert.match(t, /Next Week Focus: BJJ: butterfly guard top/);
});

/* ---------- Data ---------- */
test('migration of version 1 moves the old session ticks to days', () => {
  const s = P.migrate({ weeks: { w5: { items: { strA: [true], strB: [true], bjj: [true, false, true] } }, w36: { items: { comp: [true] } } } });
  assert.equal(s.v, 3); assert.deepEqual(plain(s.weeks.w5.days), [true, true, false, false, true, false, true]); assert.equal(s.weeks.w36.days[5], true);
});

const V2 = { v: 2, weeks: { w8: { items: { review: [true] }, days: [true, false, false, false, false, false, false], ex: { d0: { 'row:0': true } }, energy: 7, note: 'ok', sleep: [true, true, false, false, false, false, false], order: [1, 0, 2, 3, 4, 5, 6] } },
  weights: [{ d: '2026-12-20', kg: 75.6 }], tests: { a: 1 }, rowTests: { 4: '1210' }, gaps: { g1: { status: 'Working', streak: 2 } }, videos: { v1: { status: 'Watching', bought: false } }, gp: { inner: 'Why' }, body: [{ d: '2026-11-26', kg: 74.2, fat: 16.1 }], inboxDone: ['s1'], unit: 'kg', cleared: true, hard: true, seg: 'row', t: 1000, synced: true };

test('migration of version 2 keeps all data, and a second run changes nothing', () => {
  const a = P.migrate(plain(V2)), b = P.migrate(plain(a));
  assert.deepEqual(plain(b), plain(a));
  assert.deepEqual(plain(a.weeks.w8.ex), V2.weeks.w8.ex); assert.deepEqual(plain(a.weeks.w8.order), V2.weeks.w8.order); assert.deepEqual(plain(a.weeks.w8.sleep), V2.weeks.w8.sleep);
  assert.equal(a.weeks.w8.energy, 7); assert.deepEqual(plain(a.weights), V2.weights); assert.deepEqual(plain(a.gaps), V2.gaps); assert.deepEqual(plain(a.videos), V2.videos); assert.equal(a.gp.inner, 'Why'); assert.deepEqual(plain(a.body), V2.body); assert.deepEqual(plain(a.inboxDone), ['s1']); assert.equal(a.rowTests[4], 1210);
  assert.equal(a.unit, 'kg'); assert.equal(a.cleared, true); assert.equal(a.hard, true); assert.equal(a.seg, 'tests'); assert.equal(a.t, 1000); assert.equal(a.synced, true);
  assert.equal(a.knee, 'protect', 'the knee starts with the safe status');
});

test('a session that was done with the old tracker keeps the plan that the old tracker showed', () => {
  const s = P.migrate({ v: 2, cleared: true, hard: true, weeks: { w5: { days: [true, true, false, false, false, false, false] }, w8: { days: [true, true, false, false, false, false, false] } } });
  assert.equal(s.knee, 'protect');
  assert.match(lines(P.sessionAt(s, 8, 0)), /Box jump/, 'the Monday that was done'); assert.equal(P.sessionAt(s, 8, 1).kind, 'bjj', 'the class that was done');
  assert.notEqual(P.sessionAt(s, 8, 2).kind, 'bjj', 'a day that is not done obeys the knee status'); assert.doesNotMatch(lines(P.sessionAt(s, 9, 3)), /jump/i);
  assert.equal(s.weeks.w5.snap, undefined, 'the weeks before the knee steps need no status');
  assert.equal(P.migrate({ v: 3, weeks: { w8: { days: [true, false, false, false, false, false, false] } } }).weeks.w8.snap, undefined, 'a file of this tracker does not change');
});

test('random damage in a file does not stop the page, and the correct records stay', () => {
  const FILE = { ...plain(V2), v: 3, knee: 'return', kneeD: '2026-12-20', names: { tue: 'A' }, lifts: { squat: [{ d: '2026-12-17', w: 150, u: 'lb', r: 5, rpe: 8 }] }, pains: [{ d: '2026-12-02', part: 'knee', lvl: 3, note: 'x' }], marks: { pull: { 8: 9 }, pace: { 20: 3 } } };
  FILE.weeks.w8.log = { 0: { rpe: 7, min: 60, en: 6, note: 'a' }, 3: { rpe: 6, min: 45, pain: 2, part: 'knee' } }; FILE.weeks.w8.ready = [2, 0, 1, 0, 0, 0, 0]; FILE.weeks.w8.snap = { 0: { e: 1, h: 1, k: 'clear', w: 0, t: 0 } }; FILE.weeks.w8.off = { 1: { g: { rpe: 8, min: 90, note: 'c' }, s: { e: 1, h: 0, k: 'return', w: 0, t: 0 } }, 3: { g: { rpe: 5, min: 30 } } };
  Object.assign(FILE, { clearedD: '2026-12-01', hardD: '2026-12-02' });
  const JUNK = [null, 0, -1, 1e9, '', 'x', [], {}, [1], { a: 1 }, true];
  let seed = 7; const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const damage = (x, times) => {
    for (let i = 0; i < times; i++) for (let at = x; ;) {
      const ks = Object.keys(at); if (!ks.length) break;
      const k = ks[rnd(ks.length)]; if (at[k] && typeof at[k] === 'object' && rnd(4)) { at = at[k]; continue; }
      at[k] = plain(JUNK[rnd(JUNK.length)]); break;
    }
    return x;
  };
  for (let i = 0; i < 400; i++) {
    const a = P.migrate(damage(plain(FILE), rnd(5))), b = P.migrate(damage(plain(FILE), rnd(5))), m = P.mergeStates(plain(a), plain(b));
    assert.deepEqual(plain(P.migrate(plain(a))), plain(a), 'a second migration changes nothing'); assert.deepEqual(plain(P.mergeStates(plain(a), plain(a))), plain(a), 'a merge with itself changes nothing');
    for (const x of [a, b]) {
      for (const e of x.weights) assert.ok(m.weights.some((q) => q.d === e.d), 'the weights stay');
      for (const w of Object.keys(x.weeks)) { x.weeks[w].days.forEach((v, d) => assert.ok(!v || m.weeks[w].days[d], 'the days stay')); for (const d of Object.keys(x.weeks[w].log || {})) assert.ok(m.weeks[w].log[d], 'the records stay'); }
    }
    for (const d of DAYS) assert.doesNotMatch(P.dayText(m, 8, d) + P.weekText(m, 8) + JSON.stringify(P.sessionAt(m, 8, d)) + JSON.stringify(P.advice(m, 8, d)), /undefined|NaN|\[object/);
  }
});

test('migration of empty or bad data gives a usable state', () => {
  for (const x of [null, undefined, 5, 'x', [], {}, { weeks: 3, weights: 'a', gp: 4, lifts: [], pains: {}, marks: 7, names: 'x' }, { weeks: { w3: null, w4: { days: 'x', ex: 4, log: 5, ready: 3, snap: [] } } }]) {
    const s = P.migrate(x); assert.equal(s.v, 3); assert.ok(Array.isArray(s.weights) && s.weights.length === 0); for (const w of WEEKS) { P.weekDone(s, w); P.weekLoad(s, w); P.weekText(s, w); }
  }
});

test('the clean functions remove values that the page cannot use', () => {
  const s = P.migrate({ v: 3, weights: [{ d: '2026-12-01', kg: 75 }, { d: 'bad', kg: 75 }, { d: '2026-12-02', kg: 9000 }], lifts: { squat: [{ d: '2026-12-10', w: 185, u: 'lb', r: 6, rpe: 8 }, { d: '2026-12-10', w: 190, u: 'lb', r: 5, rpe: 8 }, { w: 5 }], other: [{ d: '2026-12-10', w: 5 }] }, marks: { pull: { 8: 9, 40: 3, 16: 900 } }, names: { tue: ' A ', hack: 'x' }, pains: [{ d: '2026-12-02', part: 'knee', lvl: 4 }, { d: '2026-12-02', part: 'knee', lvl: 4 }, { part: 'x' }], weeks: { w9: { log: { 1: { rpe: 44, min: 90 }, 9: { rpe: 5 } }, ready: [1, 9, 3], snap: { 1: { k: 'bad' } } } } });
  assert.equal(s.weights.length, 1); assert.deepEqual(plain(s.lifts), { squat: [{ d: '2026-12-10', w: 190, u: 'lb', r: 5, rpe: 8 }] }); assert.deepEqual(plain(s.marks.pull), { 8: 9 }); assert.deepEqual(plain(s.names), { tue: 'A' }); assert.equal(s.pains.length, 1);
  assert.deepEqual(plain(s.weeks.w9.log), { 1: { min: 90 } }); assert.deepEqual(plain(s.weeks.w9.ready), [1, 0, 3, 0, 0, 0, 0]); assert.equal(s.weeks.w9.snap, undefined);
});

test('a swap changes the places of two days, and a bad order gives the planned days', () => {
  const o = P.swapDays(null, 1, 3); assert.deepEqual(plain(o), [0, 3, 2, 1, 4, 5, 6]); assert.ok(P.isPlanned(P.swapDays(o, 1, 3)));
  for (const bad of [[0, 0, 2, 3, 4, 5, 6], [1, 2], 'x', null, [0, 1, 2, 3, 4, 5, 7]]) assert.ok(P.isPlanned(P.orderOf({ order: bad })));
  const s = blank({ weeks: { w10: week({ order: plain(o) }) } }), x = P.sessionAt(s, 10, 1); assert.equal(x.title, 'Power day'); assert.equal(x.from, 3);
});

test('sync: the decision for each case', () => {
  assert.equal(P.syncDecision({ t: 5 }, null, true), 'push'); assert.equal(P.syncDecision({ t: 0 }, null, false), 'none');
  assert.equal(P.syncDecision({ t: 0 }, { t: 9 }, false), 'pull'); assert.equal(P.syncDecision({ t: 5, synced: false }, { t: 9 }, true), 'merge');
  assert.equal(P.syncDecision({ t: 5, synced: true }, { t: 9 }, true), 'pull'); assert.equal(P.syncDecision({ t: 9, synced: true }, { t: 5 }, true), 'push'); assert.equal(P.syncDecision({ t: 9, synced: true }, { t: 9 }, true), 'none');
});

test('merge keeps the ticks, logs, lifts, tests, and notes of the two copies', () => {
  const A = P.migrate(plain(V2)), B = P.migrate({ v: 3, weeks: { w8: { days: [false, true], log: { 1: { rpe: 6, min: 60, note: 'b' } }, note: 'second', ready: [0, 1, 0, 0, 0, 0, 0] }, w9: { days: [true] } }, weights: [{ d: '2026-12-21', kg: 75.8 }], lifts: { squat: [{ d: '2026-12-17', w: 185, u: 'lb', r: 6, rpe: 8 }] }, marks: { pull: { 8: 9 } }, pains: [{ d: '2026-12-02', part: 'knee', lvl: 4 }], names: { tue: 'A' }, gaps: { g1: { status: 'Open', streak: 3 } }, gp: { inner: 'Goal' } });
  for (const [L, R] of [[A, B], [B, A]]) {
    const x = P.mergeStates(L, R);
    assert.deepEqual(plain(x.weeks.w8.days).slice(0, 2), [true, true]); assert.equal(x.weeks.w9.days[0], true); assert.equal(x.weeks.w8.log[1].rpe, 6); assert.match(x.weeks.w8.note, /ok/); assert.match(x.weeks.w8.note, /second/); assert.equal(x.weeks.w8.ready[1], 1);
    assert.equal(x.weights.length, 2); assert.equal(x.lifts.squat.length, 1); assert.equal(x.marks.pull[8], 9); assert.equal(x.pains.length, 1); assert.equal(x.names.tue, 'A'); assert.deepEqual(plain(x.gaps.g1), { status: 'Working', streak: 3 }); assert.match(x.gp.inner, /Why/); assert.match(x.gp.inner, /Goal/); assert.equal(x.body.length, 1);
  }
  assert.deepEqual(plain(P.mergeStates(A, A).gp), { inner: 'Why' }, 'the same note stays one time');
});

test('merge: the later change of the knee status wins. With the same date, the safer status wins', () => {
  const k = (knee, kneeD) => P.migrate({ v: 3, knee, kneeD });
  assert.equal(P.mergeStates(k('clear', '2027-01-10'), k('protect', '2027-01-05')).knee, 'clear');
  assert.equal(P.mergeStates(k('clear', '2027-01-05'), k('protect', '2027-01-10')).knee, 'protect');
  assert.equal(P.mergeStates(k('clear', ''), k('return', '')).knee, 'return');
});

test('merge: the two switches follow the later change, and without a date the safer value wins', () => {
  const k = (x) => P.migrate({ v: 3, ...x }), m = (a, b) => { const x = P.mergeStates(k(a), k(b)); return [x.cleared, x.hard]; };
  const NOW = { cleared: false, hard: false, clearedD: '2026-12-10', hardD: '2026-12-10', t: 50 }, OLD = { cleared: true, hard: true, clearedD: '2026-11-23', hardD: '2026-12-05', t: 99 };
  assert.deepEqual(m(NOW, OLD), [false, false], 'an older permission does not come back'); assert.deepEqual(m(OLD, NOW), [false, false]);
  assert.deepEqual(m({ ...NOW, clearedD: '2026-11-01' }, OLD), [true, false], 'each switch has its own date');
  assert.deepEqual(m({ cleared: true, hard: true }, {}), [false, false], 'no dates: the safer value');
  assert.deepEqual(m({ cleared: true, hard: true }, { cleared: true, hard: true }), [true, true]);
});

test('merge keeps the two different notes of one session', () => {
  const s = (note, rpe) => P.migrate({ v: 3, weeks: { w8: { days: [true], log: { 0: { rpe, min: 60, note } } } } });
  const x = P.mergeStates(s('Phone.', 7), s('Computer.', 6)); assert.deepEqual(plain(x.weeks.w8.log[0]), { rpe: 7, min: 60, note: 'Phone.\nComputer.' });
  assert.equal(P.mergeStates(x, s('Computer.', 6)).weeks.w8.log[0].note, 'Phone.\nComputer.', 'a second merge adds nothing');
});

test('the record of a day that is not done waits in the data, and it does not count', () => {
  const g = { rpe: 8, min: 90, note: 'Frame first.' }, q = { e: 1, h: 1, k: 'clear', w: 6, t: 0 };
  const s = P.migrate({ v: 3, weeks: { w5: { days: [false, false], off: { 1: { g, s: q }, 9: { g }, 2: 4 } }, w6: { days: [true], off: { 0: { g } } }, w7: { days: [true], log: { 0: { rpe: 3, min: 30 } }, off: { 0: { g } } } } });
  assert.deepEqual(plain(s.weeks.w5.off), { 1: { g, s: q } }); assert.equal(P.weekLoad(s, 5), 0); assert.doesNotMatch(P.weekText(s, 5), /Frame first/);
  assert.deepEqual(plain(s.weeks.w6.log), { 0: g }, 'a done day gets the record'); assert.equal(s.weeks.w6.off, undefined);
  assert.deepEqual(plain(s.weeks.w7.log), { 0: { rpe: 3, min: 30 } }, 'a newer record stays'); assert.equal(s.weeks.w7.off, undefined);
  const x = P.mergeStates(s, P.migrate({ v: 3, weeks: { w5: { days: [false, true] } } })); assert.deepEqual(plain(x.weeks.w5.log), { 1: g }, 'the other copy has the day as done'); assert.equal(x.weeks.w5.off, undefined);
});

test('two pain entries of one day stay, and a long note stays complete', () => {
  const e = (lvl, note) => ({ d: '2026-12-22', part: 'Knee', lvl, note: note || '' }), s = P.migrate({ v: 3, pains: [e(2), e(6), e(6), e(6, 'After the class')] });
  assert.deepEqual(plain(s.pains.map((p) => [p.lvl, p.note])), [[2, ''], [6, ''], [6, 'After the class']]);
  const n = 'x'.repeat(P.NOTE), z = P.migrate({ v: 3, pains: [e(1, n)], gp: { inner: n }, weeks: { w8: { days: [true], note: n, log: { 0: { note: n } } } } });
  for (const t of [z.pains[0].note, z.gp.inner, z.weeks.w8.note, z.weeks.w8.log[0].note]) assert.equal(t.length, P.NOTE);
});

test('a profile adds names, notes, and the injury log, and it does not replace your text', () => {
  const s = P.migrate({ v: 3, names: { tue: 'Mine' }, gp: { inner: 'My words' }, weights: [{ d: '2026-12-20', kg: 75 }] });
  const p = { kind: 'profile', names: { tue: 'Other', wed: 'B' }, gp: { inner: 'Old text' }, pains: [{ d: '2026-12-02', part: 'knee', lvl: 4 }], marks: { pace: { 1: 1.5 } } };
  assert.equal(P.kindOf(p), 'profile'); assert.equal(P.kindOf({ weeks: {} }), 'backup'); assert.equal(P.kindOf({}), ''); assert.equal(P.kindOf('x'), '');
  const x = P.applyProfile(s, p), y = P.applyProfile(x, p);
  assert.equal(x.names.tue, 'Mine'); assert.equal(x.names.wed, 'B'); assert.equal(x.gp.inner, 'My words\nOld text'); assert.equal(x.pains.length, 1); assert.equal(x.marks.pace[1], 1.5); assert.equal(x.weights.length, 1);
  assert.deepEqual(plain(y), plain(x), 'a second import changes nothing');
});

/* ---------- Body scans ---------- */
test('a body scan keeps the known values in their ranges, and a bad scan gives null', () => {
  assert.deepEqual(plain(P.cleanScan({ d: '2026-11-26', kg: '74.25', fat: 16, visc: 400, x: 1 })), { d: '2026-11-26', kg: 74.25, fat: 16 });
  for (const x of [null, {}, { d: '2026-11-26' }, { d: 'x', kg: 70 }]) assert.equal(P.cleanScan(x), null);
  assert.equal(P.scanValue({ kg: 75, fat: 16 }, 'fatKg'), 12); assert.equal(P.scanValue({ kg: 75, fat: 16 }, 'ffm'), 63); assert.equal(P.scanValue({ kg: 75 }, 'ffm'), null);
});

test('the inbox adds each scan one time, and a deleted scan does not come back', () => {
  const s = P.migrate(null), box = { scans: [{ id: 'a', d: '2026-11-26', kg: 74 }, { d: '2026-11-27', kg: 74 }] };
  assert.equal(P.importInbox(s, box), 1); assert.equal(P.importInbox(s, box), 0); s.body = []; assert.equal(P.importInbox(s, box), 0); assert.equal(s.body.length, 0); assert.equal(P.importInbox(s, null), 0);
});

/* ---------- Content ---------- */
test('the game plan has 4 stages, 10 parts, and 3 points in each part', () => {
  assert.deepEqual(plain(P.GP.map((s) => s.name)), ['Pre-fight', 'Fight', 'Winning', 'Post-fight']);
  const g = P.GP.flatMap((s) => plain(s.groups)); assert.equal(g.length, 10); for (const x of g) assert.equal(x.items.length, 3); assert.equal(new Set(g.map((x) => x.id)).size, 10);
});

test('the gaps and the video sets keep their ids', () => {
  assert.deepEqual(plain(P.GAPS.map((g) => g.id)), ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8']); assert.deepEqual(plain(P.VIDEOS.map((v) => v.id)), ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8']);
  assert.ok(P.GAPS.filter((g) => g.tier === 1).length === 3);
});

test('the text of the plan has no contraction, em dash, or Latin abbreviation', () => {
  const all = []; for (const w of WEEKS) { for (const d of DAYS) for (const st of VARIANTS) all.push(text(day(w, d, st))); for (const t of P.weekTasks(w, FULL)) all.push(t.label + ' ' + t.det); }
  all.push(JSON.stringify([P.PHASES, P.GP, P.GAPS, P.VIDEOS, P.KNEE_STEPS, P.STOP_RULES, P.MARKS]));
  for (const t of all) assert.doesNotMatch(t, /—|\b(e\.g|i\.e|etc)\b|\b(don|doesn|isn|can|won|aren|didn|couldn|shouldn)['’]t\b|\b(it|that|you|we|they)['’](s|re|ll|ve)\b/i, t.slice(0, 80));
});
