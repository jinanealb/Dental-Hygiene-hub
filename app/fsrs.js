/* FSRS-5 spaced repetition (same maths as ts-fsrs 4.7 with short-term steps on, no fuzz unless asked).
   Pure functions, no DOM: used by the app (global FSRS) and by tests (require("./fsrs.js")).
   Ratings: 1 Again · 2 Hard · 3 Good · 4 Easy.  States: 0 New · 1 Learning · 2 Review · 3 Relearning.
   A card's schedule: { st, due, s, d, reps, lapses, last, sd }  (times in ms, s = stability in days, d = difficulty 1–10,
   sd = scheduled days of the current interval). */
const FSRS = (() => {
  const W5 = Object.freeze([0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925,
    1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621]);
  const DECAY = -0.5, FACTOR = 19 / 81, S_MIN = 0.01, S_MAX = 36500;
  const MIN = 60e3, DAY = 864e5;
  const Rating = Object.freeze({ Again: 1, Hard: 2, Good: 3, Easy: 4 });
  const State = Object.freeze({ New: 0, Learning: 1, Review: 2, Relearning: 3 });
  const r8 = x => +(+x).toFixed(8);
  const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

  /* opts: retention (0.9), maxInterval (36500), w (19 numbers), dayStartHour (4: a "day" rolls over at 4 am local),
     tzOffsetMin (function ms → minutes east of UTC; default: this device's local time), fuzz (false). */
  function create(opts = {}) {
    const w = (opts.w && opts.w.length === 19 ? opts.w : W5).slice();
    const retention = opts.retention || 0.9, maxIvl = opts.maxInterval || S_MAX;
    if (!(retention > 0 && retention <= 1)) throw new Error("retention must be in (0, 1]");
    const dayStart = opts.dayStartHour == null ? 4 : opts.dayStartHour;
    const tzOff = opts.tzOffsetMin || (ms => -new Date(ms).getTimezoneOffset());
    const fuzz = !!opts.fuzz;
    const ivlMod = r8((Math.pow(retention, 1 / DECAY) - 1) / FACTOR);

    /* --- the FSRS-5 formulas --- */
    const forgetting = (t, s) => r8(Math.pow(1 + FACTOR * t / s, DECAY));                       // R after t days
    const initS = g => Math.max(w[g - 1], 0.1);
    const constrainD = d => Math.min(Math.max(r8(d), 1), 10);
    const initD = g => constrainD(w[4] - Math.exp((g - 1) * w[5]) + 1);
    const nextD = (d, g) => {
      const delta = -w[6] * (g - 3);
      const damped = d + r8(delta * (10 - d) / 9);                       // linear damping
      return constrainD(r8(w[7] * initD(4) + (1 - w[7]) * damped));      // mean reversion toward Easy's start
    };
    const recallS = (d, s, r, g) => r8(clamp(s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) *
      (Math.exp((1 - r) * w[10]) - 1) * (g === 2 ? w[15] : 1) * (g === 4 ? w[16] : 1)), S_MIN, 36500));
    const forgetS = (d, s, r) => r8(clamp(w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) *
      Math.exp((1 - r) * w[14]), S_MIN, 36500));
    const shortS = (s, g) => r8(clamp(s * Math.exp(w[17] * (g - 3 + w[18])), S_MIN, 36500));
    const ivl = (s, elapsed, seed) => {
      const i = Math.min(Math.max(1, Math.round(s * ivlMod)), maxIvl);
      return fuzz ? applyFuzz(i, elapsed, seed) : i;
    };

    /* --- days: elapsed days count calendar days in her time zone, rolling over at dayStart --- */
    const dayIndex = ms => Math.floor((ms + tzOff(ms) * MIN - dayStart * 3600e3) / DAY);
    const elapsedDays = (last, now) => last ? Math.max(0, dayIndex(now) - dayIndex(last)) : 0;
    const endOfDay = now => (dayIndex(now) + 1) * DAY - tzOff(now) * MIN + dayStart * 3600e3;   // next rollover

    function applyFuzz(i, elapsed, seed) {          // same ranges as Anki / ts-fsrs, deterministic per card + review
      if (i < 2.5) return Math.round(i);
      let delta = 1;
      for (const [a, b, f] of [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]]) delta += f * Math.max(Math.min(i, b) - a, 0);
      const v = Math.min(i, maxIvl);
      let lo = Math.max(2, Math.round(v - delta)); const hi = Math.min(Math.round(v + delta), maxIvl);
      if (v > elapsed) lo = Math.max(lo, elapsed + 1);
      lo = Math.min(lo, hi);
      let h = 2166136261; for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
      return Math.floor(((h >>> 0) / 4294967296) * (hi - lo + 1) + lo);
    }

    const blank = (now = Date.now()) => ({ st: State.New, due: now, s: 0, d: 0, reps: 0, lapses: 0, last: null, sd: 0 });

    /* One answer. Returns { card, log } where log = what to keep in the review history. */
    function next(card, now, g, seedKey = "") {
      if (![1, 2, 3, 4].includes(g)) throw new Error("rating must be 1–4");
      const c = { ...blank(now), ...card };
      const el = c.st === State.New ? 0 : elapsedDays(c.last, now);
      const n = { ...c, reps: c.reps + 1, last: now };
      const seed = seedKey + ":" + n.reps;
      const at = (mins) => now + mins * MIN, atDays = days => now + days * DAY;
      if (c.st === State.New) {
        n.d = initD(g); n.s = initS(g);
        if (g === 4) { n.sd = ivl(n.s, el, seed); n.due = atDays(n.sd); n.st = State.Review; }
        else { n.sd = 0; n.due = at([0, 1, 5, 10][g]); n.st = State.Learning; }
      } else if (c.st === State.Learning || c.st === State.Relearning) {
        n.d = nextD(c.d, g); n.s = shortS(c.s, g);
        if (g === 1) { n.sd = 0; n.due = at(5); n.st = c.st; }
        else if (g === 2) { n.sd = 0; n.due = at(10); n.st = c.st; }
        else if (g === 3) { n.sd = ivl(n.s, el, seed); n.due = atDays(n.sd); n.st = State.Review; }
        else { const good = ivl(shortS(c.s, 3), el, seed); n.sd = Math.max(ivl(n.s, el, seed), good + 1); n.due = atDays(n.sd); n.st = State.Review; }
      } else {                                         // Review
        const r = forgetting(el, c.s);
        n.d = nextD(c.d, g);
        if (g === 1) {
          n.s = clamp(r8(c.s / Math.exp(w[17] * w[18])), S_MIN, forgetS(c.d, c.s, r));
          n.sd = 0; n.due = at(5); n.st = State.Relearning; n.lapses = c.lapses + 1;
        } else {
          const sH = recallS(c.d, c.s, r, 2), sG = recallS(c.d, c.s, r, 3), sE = recallS(c.d, c.s, r, 4);
          let iH = ivl(sH, el, seed), iG = ivl(sG, el, seed);
          iH = Math.min(iH, iG); iG = Math.max(iG, iH + 1);
          const iE = Math.max(ivl(sE, el, seed), iG + 1);
          n.s = [0, 0, sH, sG, sE][g]; n.sd = [0, 0, iH, iG, iE][g]; n.due = atDays(n.sd); n.st = State.Review;
        }
      }
      const log = { t: now, g, st: c.st, el, s: c.s, d: c.d, sd: c.sd };   // the state before this answer (enough to undo)
      return { card: n, log };
    }
    const preview = (card, now) => ({ 1: next(card, now, 1).card, 2: next(card, now, 2).card, 3: next(card, now, 3).card, 4: next(card, now, 4).card });

    /* Chance (0–1) she still remembers the card at time `at` (0 for a card never studied). */
    const retrievability = (card, at = Date.now()) =>
      !card || card.st === State.New || !card.s ? 0 : forgetting(Math.max(0, (at - (card.last || at)) / DAY), card.s);

    const isDue = (card, now = Date.now()) => (card.due || 0) < endOfDay(now);
    const isLearning = card => card.st === State.Learning || card.st === State.Relearning;
    const mastered = card => card.st === State.Review && card.s >= 21;

    /* Old cards (SM-2 style: interval days, ease, reps, lapses, due) → FSRS state, keeping the same due date. */
    function fromSM2(old, now = Date.now()) {
      const reps = old.reps || 0, lapses = old.lapses || 0, due = old.due || now;
      if (!reps) return { ...blank(now), due: Math.min(due, now), lapses };
      const interval = old.interval || 0, ease = old.ease || 2.5;
      const s = Math.max(0.5, interval);
      const d = clamp(5 + (2.5 - ease) * 3.75, 1, 10);                 // ease 2.5 → 5, 1.3 → 9.5, 3.0 → 3.1
      const last = interval ? due - interval * DAY : due - 10 * MIN;
      return { st: interval ? State.Review : State.Relearning, due, s: r8(s), d: r8(d), reps, lapses, last: Math.min(last, now), sd: interval };
    }

    return { w, retention, ivlMod, Rating, State, blank, next, preview, retrievability, forgetting, isDue, isLearning,
      mastered, fromSM2, dayIndex, elapsedDays, endOfDay,
      _f: { initS, initD, nextD, recallS, forgetS, shortS, ivl } };
  }
  return { create, W5, Rating, State, DECAY, FACTOR, DAY, MIN };
})();
if (typeof module !== "undefined" && module.exports) module.exports = FSRS;
