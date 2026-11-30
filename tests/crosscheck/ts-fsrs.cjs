// Optional: compare app/fsrs.js with the reference ts-fsrs 4.7.1 on random histories.
// cd tests/crosscheck && npm pack ts-fsrs@4.7.1 && tar xzf ts-fsrs-4.7.1.tgz && node ts-fsrs.cjs   (then delete package/ and the .tgz)
// Random review histories through ts-fsrs 4.7.1 and our app/fsrs.js; every field must match.
const ts = require(process.env.TS_FSRS || "./package/dist/index.cjs");
const FSRS = require(require("path").join(__dirname, "../../app/fsrs.js"));
const ours = FSRS.create({ dayStartHour: 0, tzOffsetMin: () => 0 });
const ref = ts.fsrs({ enable_fuzz: false, enable_short_term: true });
let rnd = 12345; const rand = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;
let checks = 0, bad = 0;
for (let k = 0; k < 400; k++) {
  let now = Date.UTC(2026, 10, 30, 15, 0, 0);
  let a = ts.createEmptyCard(new Date(now)), b = ours.blank(now);
  for (let step = 0; step < 25; step++) {
    // wait: sometimes minutes (same day), sometimes until due, sometimes late/early
    const r = rand();
    if (r < 0.25) now += Math.floor(rand() * 30) * 60e3;
    else now = Math.max(now, a.due.getTime()) + Math.floor((rand() - 0.3) * 6) * 864e5;
    if (now < (a.last_review ? a.last_review.getTime() : 0)) now = a.last_review.getTime();
    const g = 1 + Math.floor(rand() * 4);
    a = ref.next(a, new Date(now), g).card;
    b = ours.next(b, now, g).card;
    checks++;
    const same = a.state === b.st && a.due.getTime() === b.due && Math.abs(a.stability - b.s) < 1e-6 &&
      Math.abs(a.difficulty - b.d) < 1e-6 && a.reps === b.reps && a.lapses === b.lapses && a.scheduled_days === b.sd;
    if (!same) { if (bad++ < 5) console.log("MISMATCH", k, step, g, { st: a.state, due: a.due.getTime(), s: a.stability, d: a.difficulty, sd: a.scheduled_days, lapses: a.lapses }, b); break; }
  }
}
console.log(`${checks} answers compared, ${bad} mismatches`);
// golden values for the repo tests
const t0 = Date.UTC(2026, 10, 30, 15, 0, 0); let c = ts.createEmptyCard(new Date(t0)), t = t0; const out = [];
for (const [g, wait] of [[3, 0], [3, 10], [3, 3], [2, 0], [1, 0], [3, 5], [4, 0], [3, 0]]) {
  t = (wait === 0 ? Math.max(t, c.due.getTime()) : t + wait * 60e3);
  c = ref.next(c, new Date(t), g).card;
  out.push([g, t - t0, c.state, c.due.getTime() - t0, c.stability, c.difficulty, c.scheduled_days, c.lapses]);
}
console.log(JSON.stringify(out));
