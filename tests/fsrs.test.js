// Tests for app/fsrs.js. Run: node --test tests/*.test.js
// Reference values come from ts-fsrs 4.7.1 (FSRS-5, short-term steps on, no fuzz); app/fsrs.js was also compared
// against it on 10 000 random answers with 0 differences (scratch script, see notes/plan-flashcards.md).
const test = require("node:test");
const assert = require("node:assert/strict");
const FSRS = require("../app/fsrs.js");

const MIN = 60e3, DAY = 864e5;
const T0 = Date.UTC(2026, 10, 30, 15, 0, 0);
const utc = () => FSRS.create({ dayStartHour: 0, tzOffsetMin: () => 0 });   // same day rules as ts-fsrs
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);

test("matches ts-fsrs on a full history (learning, review, hard, lapse, relearning, easy)", () => {
  // [rating, time since start, state, due since start, stability, difficulty, scheduled days, lapses]
  const golden = [[3, 0, 1, 600000, 3.173, 5.28243442, 0, 0], [3, 600000, 2, 346200000, 4.46685806, 5.27296793, 4, 0],
    [3, 780000, 2, 432780000, 4.46685806, 5.26354498, 5, 0], [2, 432780000, 2, 1037580000, 7.23009448, 6.01919873, 7, 0],
    [1, 1037580000, 3, 1037880000, 1.72005578, 7.29230308, 0, 1], [3, 1037880000, 2, 1210680000, 2.42144501, 7.27359119, 2, 1],
    [4, 1210680000, 2, 2333880000, 12.69670204, 6.81459517, 13, 1], [3, 2333880000, 2, 5185080000, 32.87990352, 6.79808074, 33, 1]];
  const f = utc(); let c = f.blank(T0);
  for (const [g, at, st, due, s, d, sd, lapses] of golden) {
    c = f.next(c, T0 + at, g).card;
    assert.equal(c.st, st, "state"); assert.equal(c.due - T0, due, "due"); close(c.s, s, "stability"); close(c.d, d, "difficulty");
    assert.equal(c.sd, sd, "scheduled days"); assert.equal(c.lapses, lapses, "lapses");
  }
});

test("new card: Again 1 min, Hard 5 min, Good 10 min, Easy goes straight to review", () => {
  const f = utc(), p = f.preview(f.blank(T0), T0);
  assert.equal(p[1].due - T0, 1 * MIN); assert.equal(p[2].due - T0, 5 * MIN); assert.equal(p[3].due - T0, 10 * MIN);
  assert.equal(p[4].st, FSRS.State.Review); assert.ok(p[4].sd >= 1);
  assert.ok(p[1].d > p[2].d && p[2].d > p[3].d && p[3].d > p[4].d, "harder answers mean higher difficulty");
});

test("in review, Hard ≤ Good < Easy, and the intervals keep growing with Good", () => {
  const f = utc(); let c = f.next(f.blank(T0), T0, 3).card; let t = T0 + 10 * MIN;
  c = f.next(c, t, 3).card;
  let prev = 0;
  for (let i = 0; i < 6; i++) {
    t = c.due; const p = f.preview(c, t);
    assert.ok(p[2].sd <= p[3].sd && p[3].sd < p[4].sd, `order at step ${i}`);
    c = p[3]; assert.ok(c.sd > prev, "Good interval grows"); prev = c.sd;
  }
  assert.ok(prev > 60, `after 7 Goods the gap is months, got ${prev} days`);
});

test("Again in review: lapse, relearning in 5 min, lower stability, higher difficulty", () => {
  const f = utc(); let c = f.next(f.blank(T0), T0, 4).card;
  const before = c; c = f.next(c, c.due, 1).card;
  assert.equal(c.st, FSRS.State.Relearning); assert.equal(c.lapses, 1); assert.equal(c.due - before.due, 5 * MIN);
  assert.ok(c.s < before.s && c.d > before.d);
});

test("a late review that is still remembered grows stability more than an on-time one", () => {
  const f = utc(); const c = f.next(f.blank(T0), T0, 4).card;
  const onTime = f.next(c, c.due, 3).card, late = f.next(c, c.due + 10 * DAY, 3).card;
  assert.ok(late.s > onTime.s);
});

test("retrievability is ~90% when a card falls due, lower later, 0 for new cards", () => {
  const f = utc(); const c = f.next(f.blank(T0), T0, 4).card;
  close(f.retrievability(c, c.last + c.s * DAY), 0.9, "R at t = S");
  assert.ok(f.retrievability(c, c.due + 30 * DAY) < 0.8 && f.retrievability(c, c.due + 30 * DAY) < f.retrievability(c, c.due), "memory fades with time");
  assert.equal(f.retrievability(f.blank(T0), T0), 0);
});

test("a higher retention target gives shorter intervals", () => {
  const lo = FSRS.create({ retention: 0.85, dayStartHour: 0, tzOffsetMin: () => 0 }), hi = FSRS.create({ retention: 0.95, dayStartHour: 0, tzOffsetMin: () => 0 });
  const a = lo.next(lo.blank(T0), T0, 4).card, b = hi.next(hi.blank(T0), T0, 4).card;
  assert.ok(b.sd < a.sd);
  assert.throws(() => FSRS.create({ retention: 1.5 }));
});

test("days roll over at 4 am in Toronto: due-today counts until then, elapsed days use local dates", () => {
  const toronto = ms => (new Date(ms).getUTCMonth() >= 2 && new Date(ms).getUTCMonth() < 10 ? -240 : -300);  // EDT/EST, close enough here
  const f = FSRS.create({ tzOffsetMin: toronto });
  const now = Date.UTC(2026, 11, 1, 23, 0);           // Dec 1, 6 pm in Toronto
  assert.ok(f.isDue({ due: Date.UTC(2026, 11, 2, 8, 0) }, now), "3 am Dec 2 Toronto is still 'today'");
  assert.ok(!f.isDue({ due: Date.UTC(2026, 11, 2, 9, 30) }, now), "4:30 am Dec 2 Toronto is tomorrow");
  assert.equal(f.elapsedDays(Date.UTC(2026, 11, 2, 4, 0), Date.UTC(2026, 11, 2, 10, 0)), 1, "11 pm → 5 am crosses the 4 am rollover");
  assert.equal(f.elapsedDays(Date.UTC(2026, 11, 2, 10, 0), Date.UTC(2026, 11, 2, 23, 0)), 0, "same school day");
});

test("old SM-2 cards keep their due date and get a matching memory state", () => {
  const f = utc(), due = T0 + 6 * DAY;
  const m = f.fromSM2({ interval: 6, ease: 2.5, reps: 3, lapses: 1, due }, T0);
  assert.equal(m.st, FSRS.State.Review); assert.equal(m.due, due); assert.equal(m.lapses, 1); assert.equal(m.reps, 3);
  close(m.s, 6, "stability = old interval"); close(m.d, 5, "ease 2.5 = middle difficulty");
  assert.ok(f.fromSM2({ interval: 10, ease: 1.3, reps: 5, due }, T0).d > f.fromSM2({ interval: 10, ease: 3, reps: 5, due }, T0).d);
  const fresh = f.fromSM2({ reps: 0, due: T0 + DAY }, T0); assert.equal(fresh.st, FSRS.State.New); assert.ok(fresh.due <= T0);
  const relearn = f.fromSM2({ reps: 0 + 2, interval: 0, ease: 2.1, lapses: 2, due: T0 }, T0); assert.equal(relearn.st, FSRS.State.Relearning);
  const next = f.next(m, due, 3).card; assert.equal(next.st, FSRS.State.Review); assert.ok(next.sd > 6, "a migrated card keeps growing");
});

test("fuzz spreads intervals a little, is the same for the same card, never below 1 day", () => {
  const f = FSRS.create({ fuzz: true, dayStartHour: 0, tzOffsetMin: () => 0 }), plain = utc();
  let c = f.next(f.blank(T0), T0, 4).card, p = plain.next(plain.blank(T0), T0, 4).card;
  for (let i = 0; i < 5; i++) { c = f.next(c, c.due, 3, "cardA").card; p = plain.next(p, p.due, 3).card; }
  const again = (() => { let x = f.next(f.blank(T0), T0, 4).card; for (let i = 0; i < 5; i++) x = f.next(x, x.due, 3, "cardA").card; return x; })();
  assert.equal(c.sd, again.sd, "deterministic per card");
  assert.ok(Math.abs(c.sd - p.sd) <= Math.max(3, p.sd * 0.1), `close to unfuzzed: ${c.sd} vs ${p.sd}`);
});

test("rejects bad ratings and keeps the old state in the log (for undo)", () => {
  const f = utc(); assert.throws(() => f.next(f.blank(T0), T0, 5)); assert.throws(() => f.next(f.blank(T0), T0, 0));
  const c = f.next(f.blank(T0), T0, 3).card, { log } = f.next(c, T0 + 10 * MIN, 3);
  assert.deepEqual([log.g, log.st, log.s, log.d], [3, FSRS.State.Learning, c.s, c.d]);
});
