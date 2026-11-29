/* Clean up garbled chapter names (e.g. "Module 1 ERGOnOMiCS AnD PERiODOnt AL inSt RUMEnt At iOn").
   Some PDFs store their chapter list with broken small-caps text. We rebuild the words using the book's own
   body text as a dictionary, then show them in normal Title Case. Fixed names are saved on the shelf doc
   (chapFix: {original: fixed}) so other devices and later opens don't redo the work. */
const CHAPFIX_EXTRA = "the to and in of for with on at a an by or from finger fingers rest rests root area specific specialized classification sharpening instrument instruments instrumentation technique techniques".split(" ");
const chapSmall = new Set("a an and as at by for from in of on or the to with vs".split(" "));
const chapPre = /^\s*((?:module|chapter|section|part|unit)\s+\d+[.:]?\s*)/i;
function chapShouting(t) {
  const letters = (t || "").replace(chapPre, "").replace(/[^A-Za-z]/g, "");
  return letters.length > 2 && letters.replace(/[^A-Z]/g, "").length >= letters.length * 0.4;
}
function chapGarbled(t) { return chapShouting(t) && /[A-Z][a-z]+[A-Z]|[a-z][A-Z]|(^|\s)t\s/.test(t.replace(chapPre, "")); }
function chapTitleCase(words) {
  return words.map((w, i) => (i > 0 && chapSmall.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
function chapSegment(s, freq, total) {
  // s: lowercase letters only. Least-cost split into words; unknown words cost a lot per letter.
  const L = Math.log(total + 1), n = s.length, best = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(0);
  best[0] = 0;
  for (let i = 1; i <= n; i++) for (let j = Math.max(0, i - 24); j < i; j++) {
    const w = s.slice(j, i), f = freq.get(w);
    const c = f ? L - Math.log(f) : 12 + 4 * w.length;
    if (best[j] + c < best[i]) { best[i] = best[j] + c; from[i] = j; }
  }
  const out = []; for (let i = n; i > 0; i = from[i]) out.unshift(s.slice(from[i], i));
  return out;
}
function chapFixTitle(t, freq, total) {
  const m = t.match(chapPre);
  const pre = m ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : "";
  const rest = t.slice(pre.length);
  const fixed = rest.split(/([:;,()\/&–—]|\s-\s|\d+)/).map(part => {
    if (!/[A-Za-z]/.test(part)) return part;
    const words = freq ? chapSegment(part.replace(/[^A-Za-z]/g, "").toLowerCase(), freq, total) : part.trim().toLowerCase().split(/\s+/);
    let s = chapTitleCase(words);
    return (/^\s/.test(part) ? " " : "") + s.charAt(0).toUpperCase() + s.slice(1) + (/\s$/.test(part) ? " " : "");
  }).join("").replace(/\s+([:;,)])/g, "$1").replace(/\s{2,}/g, " ").trim();
  return pre + fixed;
}
function chapWalk(items, fn) { for (const o of items || []) { fn(o); chapWalk(o.c, fn); } }
function chapApply(fix) { chapWalk(S.idx && S.idx.outline, o => { if (fix[o.t]) { o.t0 = o.t0 || o.t; o.t = fix[o.t0]; } else if (o.t0 && fix[o.t0]) o.t = fix[o.t0]; }); }
async function fixChapterNames(b) {
  if (!S.idx || !S.idx.outline) return;
  if (b.chapP && chapApplyPages(S.idx.outline, b.chapP)) S.chapters = buildChapters(S.idx.outline || []);
  const needPages = !b.chapP && b.text && chapNeedsPages(S.idx.outline);
  if (b.chapAdd) { chapMerge(S.idx.outline, b.chapAdd); S.chapters = buildChapters(S.idx.outline || []); }
  const needAdd = !b.chapAdd && b.text && chapGaps(S.idx.outline).length > 0;
  let any = false; chapWalk(S.idx.outline, o => { if (chapGarbled(o.t)) any = true; });
  if (!any && !needAdd && !needPages) return;
  const bad = []; chapWalk(S.idx.outline, o => { if (chapShouting(o.t)) bad.push(o); });
  const namesDone = !any || (b.chapFix && bad.every(o => b.chapFix[o.t0 || o.t]));
  if (namesDone && b.chapFix) chapApply(b.chapFix);
  if (namesDone && !needAdd && !needPages) { S.chapters = buildChapters(S.idx.outline || []); return; }
  try {
    const pages = (await (await fetch(blobUrl(b.text))).json()).pages || [];
    if (S.book !== b) return;
    if (needPages) {
      const arr = chapFillPages(S.idx.outline, pages); chapApplyPages(S.idx.outline, arr); b.chapP = arr;
      shelfCol().doc(b.id).update({ chapP: arr }).catch(() => {});
      if (namesDone && !needAdd) { S.chapters = buildChapters(S.idx.outline || []); renderSide(); return; }
    }
    if (needAdd) {
      const add = chapFindGaps(S.idx.outline, pages);
      b.chapAdd = add; chapMerge(S.idx.outline, add);
      shelfCol().doc(b.id).update({ chapAdd: add }).catch(() => {});
    }
    if (namesDone) { S.chapters = buildChapters(S.idx.outline || []); renderSide(); return; }
    const freq = new Map(); let total = 0;
    for (const p of pages) for (const w of (p || "").toLowerCase().match(/[a-z]+/g) || []) { if (w.length > 1 || w === "a") { freq.set(w, (freq.get(w) || 0) + 1); total++; } }
    for (const w of CHAPFIX_EXTRA) freq.set(w, Math.max(freq.get(w) || 0, 20)), total += 20;
    const fix = {}; for (const o of bad) fix[o.t0 || o.t] = chapFixTitle(o.t0 || o.t, freq, total);
    chapApply(fix);
    S.chapters = buildChapters(S.idx.outline || []); renderSide();
    shelfCol().doc(b.id).update({ chapFix: fix }).catch(() => {});
  } catch (e) { console.warn(e); }
}

/* Fill chapters missing from a book's own chapter list (e.g. Gehrig's PDF lists Module 8 then Module 10).
   For each gap between numbered entries, look in the page text between the neighbours for the chapter's
   title page ("9 M o d u l e" / "Chapter 9") and its running header ("Module 9 Technique Essentials… 215").
   Found entries are saved on the shelf doc (chapAdd: {title: page}; {} = checked, nothing missing). */
const chapNumRe = /^\s*(module|chapter)\s+(\d+)\b/i;
function chapGaps(outline) {
  const found = []; // {n, p, word, list}
  const walk = xs => { for (const o of xs || []) { const m = (o.t || "").match(chapNumRe); if (m && o.p) found.push({ n: +m[2], p: o.p, word: m[1], list: xs }); walk(o.c); } };
  walk(outline);
  if (found.length < 3) return [];
  const byN = new Map(); for (const f of found) if (!byN.has(f.n)) byN.set(f.n, f);
  const nums = [...byN.keys()].sort((a, b) => a - b), gaps = [];
  for (let i = 1; i < nums.length; i++) for (let n = nums[i - 1] + 1; n < nums[i]; n++) gaps.push({ n, lo: byN.get(nums[i - 1]), hi: byN.get(nums[i]) });
  return gaps.length <= 12 ? gaps : [];
}
function chapFindGaps(outline, pages) {
  const add = {};
  for (const g of chapGaps(outline)) {
    const word = g.lo.word.charAt(0).toUpperCase() + g.lo.word.slice(1).toLowerCase();
    const spaced = word.split("").join("\\s*");
    const titleRe = new RegExp(`(^|\\n)\\s*${g.n}\\s*(\\n|$)\\s*${spaced}|(^|\\n)\\s*${g.n}\\s+${spaced}|${spaced}\\s+${g.n}\\s*(\\n|$)`, "i");
    const headRe = new RegExp(`^\\s*${word}\\s+${g.n}\\s+(.+?)\\s+\\d{1,4}\\s*$`, "i");
    let start = 0; const titles = new Map();
    for (let p = g.lo.p + 1; p < g.hi.p; p++) {
      const t = pages[p - 1] || "";
      if (!start && titleRe.test(t.slice(0, 400))) start = p;
      const m = (t.split("\n")[0] || "").match(headRe);
      if (m) { titles.set(m[1], (titles.get(m[1]) || 0) + 1); if (!start) start = p; }
    }
    if (!start) continue;
    const title = [...titles].sort((a, b) => b[1] - a[1])[0];
    add[`${word} ${g.n}${title ? " " + title[0].replace(/\s{2,}/g, " ").trim() : ""}`] = start;
  }
  return add;
}
function chapMerge(outline, add) {
  if (!outline || !add || outline.chapMerged) return;
  const gaps = chapGaps(outline);
  for (const [t, p] of Object.entries(add)) {
    const m = t.match(chapNumRe), g = m && gaps.find(x => x.n === +m[2]);
    const list = g ? g.lo.list : outline;
    if (list.some(o => o.t === t)) continue;
    let i = list.findIndex(o => o.p > p); if (i < 0) i = list.length;
    list.splice(i, 0, { t, p, added: true });
  }
  outline.chapMerged = true;
}

/* Fill in page numbers when a book's chapter list has none (e.g. Brand & Isselhard "Orofacial Anatomy": every entry
   has p = null, so chapters can't be opened). Pages are found in the book's own text, walking the list in order:
   - "12 Incisors": the first page with the running header "CHAPTER 12", then back to just after the previous
     chapter / unit title page / answer page (".e2"), because the opening page has no header;
   - "UNIT II …": the unit's title page; anything else: the first page (from where we are) that contains the title.
   Saved on the shelf doc as chapP: [page per entry, in list order]. */
const chapFlat = outline => { const out = []; chapWalk(outline, o => out.push(o)); return out; };
const chapKey = t => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/f[fil]/g, "");
function chapNeedsPages(outline) { const f = chapFlat(outline); return f.length >= 5 && f.filter(o => !o.p).length > f.length * 0.6; }
function chapFillPages(outline, pages) {
  const C = pages.map(p => String(p || "").toLowerCase().replace(/\s+/g, "")), K = C.map(chapKey), n = C.length;
  const isChapHead = i => /chapter\d/.test(C[i].slice(0, 150)), isUnitPage = i => K[i].length < 160 && /unit[ivx\d]/.test(K[i]), isEPage = i => /\d\.e\d/.test(C[i].slice(0, 150));
  const flat = chapFlat(outline), res = flat.map(o => o.p || 0), main = [];
  // pass 1: numbered chapters ("12 Incisors") and units, in order
  let c = 0;
  flat.forEach((o, idx) => {
    const t = String(o.t || "").trim(), ch = !o.p && t.match(/^(\d{1,3})[\s.:]+\S/), un = !o.p && t.match(/^unit\s+([ivx]+|\d+)\b/i);
    if (o.p) { main.push(idx); c = Math.max(c, o.p - 1); return; }
    let p = 0;
    if (ch) { const re = new RegExp(`chapter${ch[1]}(?!\\d)`);
      for (let i = c; i < n; i++) if (re.test(C[i].slice(0, 150))) { let s = i; while (s - 1 >= c && !isChapHead(s - 1) && !isUnitPage(s - 1) && !isEPage(s - 1)) s--; p = s + 1; break; } }
    else if (un) { // the unit's title page: short, starts with "UNIT II Dental Anatomy" (numbers may be written as Roman numerals)
      const roman = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"], num = /^\d+$/.test(un[1]) ? roman[+un[1]] || un[1] : un[1].toLowerCase();
      const key = "unit" + num + chapKey(t.replace(/^unit\s+\S+/i, ""));
      const rest = chapKey(t.replace(/^unit\s+\S+/i, ""));
      for (let i = c; i < n; i++) if (K[i].length < 160 && (K[i].replace(/^\d+/, "").startsWith(key) || (rest.length > 3 && K[i].includes(rest) && new RegExp(`unit${num}(?![ivx])`).test(K[i])))) { p = i + 1; break; } }
    if (p) { res[idx] = p; main.push(idx); c = p - 1; }
  });
  // pass 2: everything else, looked up only between its chapter's start and the next chapter/unit
  let last = 0; // entries follow the book's order, so each lookup starts where the previous one was found
  flat.forEach((o, idx) => {
    if (res[idx]) { last = res[idx]; return; }
    const prev = main.filter(i => i < idx).pop(), next = main.find(i => i > idx);
    const lo0 = prev != null ? res[prev] - 1 : 0, hi = next != null ? Math.max(lo0 + 1, res[next]) : n, lo = Math.min(Math.max(lo0, last - 1), hi - 1);
    const t = String(o.t || "").trim(), ans = t.match(/^chapter\s*(\d{1,3})\b/i);
    let p = 0;
    if (ans) { const re = new RegExp(`chapter${ans[1]}(?!\\d)`); for (let i = lo; i < Math.min(n, hi + 12); i++) if (isEPage(i) && re.test(C[i].slice(0, 150))) { p = i; break; } } // the answers sit on the ".e" pages right after the chapter
    if (!p) { const k = chapKey(t); if (k.length >= 4) for (let i = lo; i < hi; i++) if (K[i].includes(k)) { p = i + 1; break; } }
    res[idx] = p || lo + 1; last = res[idx];
  });
  return res;
}
function chapApplyPages(outline, arr) { const f = chapFlat(outline); if (!Array.isArray(arr) || arr.length !== f.length) return false; f.forEach((o, i) => { if (!o.p && arr[i]) o.p = arr[i]; }); return true; }
