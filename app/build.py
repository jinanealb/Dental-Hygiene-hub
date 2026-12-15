#!/usr/bin/env python3
"""Merge the Semester 1 planner into Chairside Study -> app/app.html"""
import re, os, sys
D = os.path.dirname(os.path.abspath(__file__))
SP = os.path.dirname(D)
src = open(os.path.join(SP, 'chairside.html'), encoding='utf-8').read()
tpl = open(os.path.join(SP, 'semester.template.html'), encoding='utf-8').read()
sessions = open(os.path.join(SP, 'sessions.json'), encoding='utf-8').read().strip()

def rep(s, old, new, count=1):
    n = s.count(old)
    if n != count:
        sys.exit(f'expected {count} of {old[:70]!r}, found {n}')
    return s.replace(old, new)

def rx(s, pat, new, count=1, flags=0):
    out, n = re.subn(pat, new, s, flags=flags)
    if n != count:
        sys.exit(f'expected {count} of /{pat[:70]}/, found {n}')
    return out

# ---------- planner data from the template ----------
a = tpl.index('const CAL = /*SESSIONS*/;')
b = tpl.index('/* ---------- helpers ---------- */')
data = tpl[a:b].replace('/*SESSIONS*/', sessions)
r1 = tpl.index('const RB={'); r2 = tpl.index('let readWeek=null;')
data += '\n' + tpl[r1:r2]
plan = open(os.path.join(D, 'plan.js'), encoding='utf-8').read().replace('/*DATA*/', data)
_n = '\nloadLocal();rebuild();render();lastRoute=route();'
assert plan.count(_n) == 1
plan = plan.replace(_n, '\n' + open(os.path.join(D, 'notes.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'cards-ui.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'cards-edit.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'cards-tests.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'pic.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'mock-data.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'mock.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'ai.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'voice.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'tutor.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'listen.js'), encoding='utf-8').read() + _n)

s = src
# ---------- fonts + look ----------
s = rx(s, r'<link rel="stylesheet" href="https://fonts\.googleapis\.com/css2\?family=Fredoka[^"]*">',
       '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap">')
s = rx(s, r'--font-display:[^;]*;', '--font-display:"Inter Tight","Inter","Segoe UI",system-ui,sans-serif;')
s = rx(s, r'--font-body:[^;]*;', '--font-body:"Inter","Segoe UI",system-ui,-apple-system,sans-serif;')
# calmer, more neutral palettes (accents unchanged)
s = rx(s, r'--bg:#F6F3FF; --bg2:#FFF0F6; --surface:#FFFFFF; --ink:#2E2747; --muted:#746C92; --line:#E5DEFA;',
       '--bg:#F5F5F8; --bg2:#F5F5F8; --surface:#FFFFFF; --ink:#1C1B24; --muted:#636275; --line:#E2E2EA;')
s = rx(s, r'--accent-soft:#EDE7FF; --desk:#EEE9FC;', '--accent-soft:#EEEAFB; --desk:#ECECF1;')
s = rx(s, r'--r:14px; --shadow:[^;]*;', '--r:4px; --shadow:0 1px 2px rgba(20,20,40,.06), 0 6px 20px rgba(20,20,40,.08);')
s = rx(s, r':root\[data-pal="blush"\]\{[^}]*\}', ':root[data-pal="blush"]{ --bg:#F7F5F6; --bg2:#F7F5F6; --ink:#231B1F; --muted:#6E6268; --line:#E8E1E4; --accent:#C23D64; --accent-soft:#F9E6EC; --desk:#EEEAEC }')
s = rx(s, r':root\[data-pal="mint"\]\{[^}]*\}', ':root[data-pal="mint"]{ --bg:#F4F7F6; --bg2:#F4F7F6; --ink:#17221F; --muted:#5C6B67; --line:#DEE6E3; --accent:#17836A; --accent-soft:#E1F1EB; --desk:#E9EEEC }')
s = rx(s, r':root\[data-pal="peach"\]\{[^}]*\}', ':root[data-pal="peach"]{ --bg:#F8F6F4; --bg2:#F8F6F4; --ink:#241C17; --muted:#6E645D; --line:#E9E3DD; --accent:#C9571F; --accent-soft:#F9E8DC; --desk:#EFEBE7 }')
s = rx(s, r'#libView\{background:radial-gradient\([^\n]*\n', '#libView{background:var(--bg)}\n')

# square corners everywhere in the app stylesheet (keep circles: dots, swatches, pins)
st = s.index('<style>\n/* Layout'); en = s.index('</style>', st)
css = s[st:en]
def rad(m):
    v = m.group(1)
    if '%' in v:
        return m.group(0)
    nums = [int(x) for x in re.findall(r'(\d+)px', v)]
    def f(n):
        return 0 if n == 0 else 2 if n <= 3 else 3 if n <= 7 else 4 if n <= 16 else 6
    out = re.sub(r'(\d+)px', lambda mm: f'{f(int(mm.group(1)))}px', v)
    return f'border-radius:{out}'
css = re.sub(r'border-radius:([^;}]+)', rad, css)
css = css.replace('.cover:hover{transform:translateY(-3px) rotate(-.6deg)}', '.cover:hover{transform:translateY(-2px)}')
css = css.replace('.dueBox{background:linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 70%,#ff8fb8));', '.dueBox{background:var(--accent);')
css = css.replace('.btn{display:inline-flex;align-items:center;gap:6px;border:1.5px solid', '.btn{display:inline-flex;align-items:center;gap:6px;border:1px solid')
css = css.replace('font-weight:700;font-size:14px;white-space:nowrap}', 'font-weight:600;font-size:13.5px;white-space:nowrap}', 1)
css = css.replace('#readView{position:fixed;inset:0;', '#readView{position:fixed;inset:0;z-index:30;')
css += '\n' + open(os.path.join(D, 'plan.css'), encoding='utf-8').read()
css += '\n' + open(os.path.join(D, 'notes.css'), encoding='utf-8').read()
css += '\n' + open(os.path.join(D, 'cards.css'), encoding='utf-8').read()
css += '\n' + open(os.path.join(D, 'ai.css'), encoding='utf-8').read()
css += '\n' + open(os.path.join(D, 'tutor.css'), encoding='utf-8').read()
css += '\n' + open(os.path.join(D, 'listen.css'), encoding='utf-8').read()
s = s[:st] + css + s[en:]

# ---------- shell: header with tab bar, planner view, library as a tab ----------
NAV = [('today', 'Coming up', '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
       ('due', 'Due', '<rect x="4" y="5" width="16" height="15.5" rx="1"/><path d="M8 3v4M16 3v4M4 9.5h16"/><path d="m8.8 14.6 2.2 2.2 4.2-4.4"/>'),
       ('cards', 'Cards', '<rect x="3.5" y="7" width="13" height="13" rx="1"/><path d="M7.5 4h13v13"/><path d="M7 13.5h6"/>'),
       ('readings', 'Readings', '<path d="M4 5.5c2.5-1 5-1 8 1v13c-3-2-5.5-2-8-1z"/><path d="M20 5.5c-2.5-1-5-1-8 1v13c3-2 5.5-2 8-1z"/>'),
       ('classes', 'Classes', '<path d="M4 6.5 12 3l8 3.5-8 3.5z"/><path d="M7 8.3v5.2c0 1.6 2.2 3 5 3s5-1.4 5-3V8.3"/>'),
       ('notes', 'Notes', '<path d="M6 3.5h10.5L19 6v14.5H6z"/><path d="M9 9h7M9 12.5h7M9 16h4"/><path d="m14.5 20.5 4.8-6.6 1.6 1.2-4.8 6.6-2 .8z"/>'),
       ('library', 'Books', '<path d="M5 4h4v16H5zM10 4h4v16h-4z"/><path d="m15 5 3.6-.9 3 15-3.6.9z"/>')]
nav = ''.join(f'<a href="#{k}" data-tab="{k}"><svg viewBox="0 0 24 24">{ic}</svg>{lab}{"<span class=badge id=dlBadge hidden></span>" if k=="due" else "<span class='badge fcb' id=fcBadge hidden></span>" if k=="cards" else ""}</a>' for k, lab, ic in NAV)
TOOTH = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 4c-3 0-5 2.4-5 6 0 4 1.6 6.3 2.4 10.5C7.2 25 7.8 28 9.6 28c2 0 2-5.6 3.4-7.6.9-1.3 2.7-1.3 3.6 0C18 22.4 18 28 20.2 28c1.8 0 2.4-3 3.2-7.5C24.3 16.3 26 14 26 10c0-3.6-2-6-5-6-2.4 0-3.6 1.4-5 1.4S11.4 4 9 4z" fill="#fff"/></svg>'
shell = f'''<header class="app"><div class="in">
  <div class="abrand"><span class="mk">{TOOTH}</span><span><b>Chairside Study</b><small>Dental Hygiene · Semester 1 · Oxford College</small></span></div>
  <nav id="appNav" aria-label="Sections">{nav}</nav>
  <button class="btn ghost" id="btnPhone" title="Open on your phone">Phone</button>
  <span id="sync" aria-live="polite"></span>
</div></header>
<section id="planView"><div id="pv" aria-live="polite"></div></section>
'''
s = rep(s, '<section id="libView">', shell + '<section id="libView" hidden>')
# Books tab matches the rest (Dec 7): no colour picker (always purple), no old "Review cards" button (Cards tab does that)
s = rep(s, '  if (!PALS.some(p => p[0] === k)) k = "lavender";', '  k = "lavender";')
# library header: drop the logo (it's in the app header now) and the old Readings button
s = rx(s, r'<div class="brand">\s*<svg viewBox="0 0 32 32".*?</svg>\s*<h1>Chairside Study</h1>\s*</div>', '<div class="brand"><h1>Books</h1></div>', flags=re.S)
s = rep(s, '      <button class="btn" id="btnReadings"><svg class="icon"><use href="#i-book"/></svg>Readings</button>\n', '')
s = rep(s, '    <div class="foot" id="foot"></div>\n', '    <div class="foot" id="foot"></div>\n    <div><button class="btn ghost" id="btnBackup">Back up or move my data</button></div>\n')
# old full-screen readings overlay is now the Readings tab
s = rx(s, r'<section id="rdView" hidden>.*?</section>\n', '', flags=re.S)

# ---------- reader / readings wiring ----------
s = rep(s, '  if ($("#rdView").hidden) S.backToReadings = false;\n', '  S.backToReadings = false;\n')
s = rep(s, '$("#libView").hidden = true; $("#readView").hidden = false;', 'document.body.classList.add("reading"); $("#readView").hidden = false; window.scrollTo(0, 0);')
s = rep(s, '$("#readView").hidden = true; $("#libView").hidden = false; hideSelbar(); renderLibrary(); refreshDue(); if (S.backToReadings) { S.backToReadings = false; openReadings(); }',
       '$("#readView").hidden = true; document.body.classList.remove("reading"); hideSelbar(); renderLibrary(); refreshDue(); if (S.backToReadings) { S.backToReadings = false; openReadings(); } else if (window.planRender) planRender();')
s = rep(s, 'function openReadings() { if (!rdWeek) rdWeek = rdThisWeek(); $("#rdView").hidden = false; hideSelbar(); renderReadings(); }',
       'function openReadings() { if (location.hash !== "#readings") location.hash = "#readings"; else if (window.planRender) planRender(); }')
s = rep(s, 'function closeReadings() { $("#rdView").hidden = true; }', 'function closeReadings() {}')
s = rx(s, r'\$\("#btnReadings"\)\.onclick = openReadings;\n.*?\$\("#rdToday"\)\.onclick = [^\n]*\n', '', flags=re.S)
# remember the chosen book also re-renders the readings tab
s = rep(s, 'closeSheet(); rdOpen(key, ch); }', 'closeSheet(); if (window.planRender) planRender(); rdOpen(key, ch); }')

# ---------- storage: tell the planner when the account is ready ----------
s = rep(s, '  if (!db || !user) { S.offline = true; renderLibrary(); return; }', '  if (!db || !user) { S.offline = true; renderLibrary(); window.planStoreReady && planStoreReady(); return; }')
s = rep(s, '  if (!S.uid) { S.offline = true; renderLibrary(); return; }', '  if (!S.uid) { S.offline = true; renderLibrary(); window.planStoreReady && planStoreReady(); return; }\n  window.planStoreReady && planStoreReady();')
s = rep(s, 'h("b", {}, "Sign in to claude.ai to open your shelf. ")', 'h("b", {}, S.local ? "Can\'t reach the Chairside Study app on your computer. " : "Sign in to claude.ai to open your shelf. ")')
# local app: book files always go to the computer (so the phone gets them too)
s = rep(s, 'if (await addBook(files[0], "device", b)) openBook(b.id); return; }', 'if (await addBook(files[0], S.local ? "cloud" : "device", b)) openBook(b.id); return; }')
s = rep(s, '  chooseStorage(files);\n};', '  if (S.local) { (async () => { for (const f of files) await addBook(f, "cloud"); })(); return; }\n  chooseStorage(files);\n};')
s = rep(s, 'h("h2", {}, "This book\'s file is kept on your devices")', 'h("h2", {}, S.local ? "Add this book\'s file once" : "This book\'s file is kept on your devices")')

s = rep(s, '`Cloud storage: ${fmtMB(S.usage.bytes)} of ${fmtMB(S.usage.maxBytes)} used`', 'S.local ? `Books on this computer: ${fmtMB(S.usage.bytes)}` : `Cloud storage: ${fmtMB(S.usage.bytes)} of ${fmtMB(S.usage.maxBytes)} used`')
s = rep(s, 'h("p", { class: "muted" }, `To read “${b.title}” here, choose', 'S.local ? h("p", { class: "muted" }, `Choose the ${b.kind === "epub" ? "EPUB" : "PDF"} for “${b.title}” from this computer once. It\'s saved in your Chairside Study folder, so your phone can open it too. Your highlights, notes and flashcards are already here.`) : h("p", { class: "muted" }, `To read “${b.title}” here, choose')
s = rep(s, 'h("p", { class: "small muted" }, "On a phone, download the file to the phone first', 'S.local ? null : h("p", { class: "small muted" }, "On a phone, download the file to the phone first')
s = rep(s, '.attach{max-width:560px;', '.attach{max-width:min(560px,calc(100vw - 32px));')
s = rep(s, '      await idb.put(`${id}/meta`, parts);\n      P.set(1, "Done"); closeSheet(true); toast(`“${attach.title}” is ready on this device.`);',
  '      if (where === "cloud") await shelfCol().doc(id).update({ storage: "cloud", parts }); else await idb.put(`${id}/meta`, parts);\n      P.set(1, "Done"); closeSheet(true); toast(where === "cloud" ? `“${attach.title}” is saved on your computer and opens on your phone too.` : `“${attach.title}” is ready on this device.`);')
s = rep(s, '''  let hit = null;
  const walk = items => { for (const o of items || []) { if (hit) return; const t = (o.t || "").trim(); if (o.p && (re1.test(t) || re2.test(t))) { hit = o; return; } walk(o.c); } };
  walk(S.idx.outline);
  if (hit) {''', '''  const fc = findChapter(S.idx.outline, n, S.book && S.book.pages), hit = fc && fc.o;
  if (hit) {''')
# highlight colours: dock the bar at the top (or bottom) of the reader so it never covers the selection
s = rep(s, '''    const lr = [...range.getClientRects()].pop() || range.getBoundingClientRect();
    showSelbar(lr); return;''', '''    showSelbar(range.getBoundingClientRect()); return;''')
s = rep(s, '''  const last = range.getClientRects(); const lr = last[last.length - 1] || range.getBoundingClientRect();
  showSelbar(lr);''', '''  showSelbar(range.getBoundingClientRect());''')
s = rep(s, '''  bar.hidden = false;
  const bw = bar.offsetWidth, bh = bar.offsetHeight;
  let top = r.bottom + 10; if (top + bh > innerHeight - 12) top = Math.max(60, r.top - bh - 10);
  let left = Math.min(innerWidth - bw - 12, Math.max(12, r.left + r.width / 2 - bw / 2));
  Object.assign(bar.style, { top: top + "px", left: left + "px" });''', '''  bar.classList.add("dock");
  bar.hidden = false;
  const rb = $("#readView .rbar").getBoundingClientRect(), bh = bar.offsetHeight;
  const atTop = r.top > rb.bottom + bh + 12;
  bar.classList.toggle("bottom", !atTop);
  Object.assign(bar.style, atTop ? { top: rb.bottom + "px", bottom: "auto", left: "", right: "" } : { top: "auto", bottom: "0px", left: "", right: "" });''')
s = rep(s, '    await pdfjsLib.renderTextLayer({ textContentSource: tc, container: tl, viewport: vp, textDivs: [] }).promise;',
  '    await pdfjsLib.renderTextLayer({ textContentSource: tc, container: tl, viewport: vp, textDivs: [] }).promise;\n    addEndOfContent(tl);')
# notes sync: keep strokes/highlights that are still saving (a stale reload no longer hides them) and
# redraw only pages whose notes actually changed (was: every page with notes, after every stroke)
s = rep(s, '''    const before = new Set(S.anns.flatMap(annPages));
    S.anns = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const touched = new Set([...before, ...S.anns.flatMap(annPages)]);
    touched.forEach(drawAnns);''', '''    const before = annSig(S.anns);
    S.anns = annMergePending(snap.docs.map(d => ({ id: d.id, ...d.data() })), b.id);
    const after = annSig(S.anns);
    new Set([...before.keys(), ...after.keys()]).forEach(p => { if (before.get(p) !== after.get(p)) drawAnns(p); });''')
s = rep(s, '''  try { await annCol(S.book.id).doc(id).set(data); return true; }
  catch (e) { toast(''', '''  const book = S.book.id; ANN_PEND.set.set(id, { a, book });
  try { await annCol(book).doc(id).set(data); return true; }
  catch (e) { ANN_PEND.set.delete(id); toast(''')
s = rep(s, '''async function deleteAnn(a) { try { await''', '''async function deleteAnn(a) { ANN_PEND.set.delete(a.id); ANN_PEND.del.add(a.id); try { await''')
# ink engine: page canvases follow the PDF page (made when drawn, freed when unrendered); "the page canvas" means
# the PDF canvas only (the ink canvas sits inside the note layer)
s = rep(s, '    el.querySelector("canvas")?.remove(); el.prepend(c); el.classList.add("ready");', '    el.querySelector(":scope > canvas")?.remove(); el.prepend(c); el.classList.add("ready"); inkPageReady(p);')
s = rep(s, '  el.querySelector("canvas")?.remove(); el.querySelector(".textLayer")?.remove(); el.classList.remove("ready");', '  el.querySelector(":scope > canvas")?.remove(); el.querySelector(".textLayer")?.remove(); el.classList.remove("ready"); inkPageGone(p);')
s = rep(s, 'const el = S.els[r[0] - 1]; const c = el && el.querySelector("canvas");', 'const el = S.els[r[0] - 1]; const c = el && el.querySelector(":scope > canvas");')
import ipad_patch
s = ipad_patch.apply(s, rep)
import page_patch
s = page_patch.apply(s, rep)
# ---------- scripts ----------
local = open(os.path.join(D, 'local.js'), encoding='utf-8').read()
extras = open(os.path.join(D, 'extras.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'ink.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'chapfix.js'), encoding='utf-8').read() + '\n' + open(os.path.join(D, 'fsrs.js'), encoding='utf-8').read().replace('if (typeof module !== "undefined" && module.exports) module.exports = FSRS;', '') + '\n' + open(os.path.join(D, 'cards.js'), encoding='utf-8').read()
s = rep(s, '<script>\n"use strict";\nconst PDFJS', '<script>\n' + local + '</script>\n<script>\n"use strict";\nconst PDFJS')
s = rep(s, '\nboot();\n</script>', '\n' + extras + '\nboot();\n</script>\n<script>\n' + plan + '</script>')
s = rep(s, '<title>Chairside Study</title>', '<title>Chairside Study</title>')
open(os.path.join(D, 'app.html'), 'w', encoding='utf-8').write(s)
print('ok', len(s))
