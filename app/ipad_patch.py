# iPad: Pencil tool, smoother scrolling, per-device file addresses, server labels (applied by build.py)
def apply(s, rep):
    s = rep(s, '  <symbol id="i-pin" viewBox="0 0 24 24">', '  <symbol id="i-pen" viewBox="0 0 24 24"><path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/></symbol>\n  <symbol id="i-pin" viewBox="0 0 24 24">')
    s = rep(s, '<button class="ib" data-mode="note" title="Tap the page to drop a note" aria-label="Note tool"><svg class="icon"><use href="#i-pin"/></svg></button>',
      '<button class="ib" data-mode="note" title="Tap the page to drop a note" aria-label="Note tool"><svg class="icon"><use href="#i-pin"/></svg></button>\n      <button class="ib" data-mode="ink" title="Pencil: write, draw and mark up the page" aria-label="Pencil tool"><svg class="icon"><use href="#i-pen"/></svg></button>')
    s = rep(s, '  $("#pages").classList.toggle("mode-note", m === "note");\n  hideSelbar();',
      '  $("#pages").classList.toggle("mode-note", m === "note");\n  $("#pages").classList.toggle("mode-ink", m === "ink");\n  if (typeof inkbar !== "undefined") { inkbar.hidden = m !== "ink"; if (m === "ink") renderInkbar(); }\n  hideSelbar();')
    s = rep(s, 'toast(b.dataset.mode === "box" ? "Drag across the page to highlight an area." : "Tap the page where you want a note."); });',
      'toast(b.dataset.mode === "box" ? "Drag across the page to highlight an area." : b.dataset.mode === "ink" ? (IS_IOS ? "Write with your Apple Pencil. Your finger still scrolls." : "Draw with your mouse or pen. Scroll with the wheel.") : "Tap the page where you want a note."); });')
    s = rep(s, '''  $('[data-mode="box"]').hidden = b.kind === "epub";''', '''  $('[data-mode="box"]').hidden = b.kind === "epub"; $('[data-mode="ink"]').hidden = b.kind === "epub";''')
    s = rep(s, '''      pins.append(h("button", { class: "tag", onclick: ev => { ev.stopPropagation(); editAnn(a); } }, a.label || "Bookmark"));
    }
  }
}''', '''      pins.append(h("button", { class: "tag", onclick: ev => { ev.stopPropagation(); editAnn(a); } }, a.label || "Bookmark"));
    }
  }
  drawInk(p, layer);
}''')
    s = rep(s, '  if (!items.length) { out.push(', '  const inkPages = [...new Set(S.anns.filter(a => a.type === "ink").map(a => a.page))].sort((a, b) => a - b);\n  if (inkPages.length && !S.noteFilter) out.push(h("div", { class: "grp" }, h("h4", {}, "Pencil notes"), h("div", { class: "chips" }, inkPages.map(p => h("button", { class: "chip", onclick: () => goto(p) }, icon("pen"), pgl(p))))));\n  if (!items.length) { out.push(')
    s = rep(s, '    let dpr = Math.min(window.devicePixelRatio || 1, 2);\n    const maxPx = 10e6;', '    let dpr = Math.min(window.devicePixelRatio || 1, 2);\n    const maxPx = IS_IOS ? 4.5e6 : 10e6;')
    s = rep(s, '  for (const p of [...S.rendered]) if (p < first - 4 || p > last + 4) unrender(p);', '  const keep = IS_IOS ? 2 : 4;\n  for (const p of [...S.rendered]) if (p < first - keep || p > last + keep) unrender(p);')
    s = rep(s, 'function pump() {\n  while (S.busy < 2 && S.queue.length) {', 'let flingT = 0;\nfunction pump() {\n  const max = S.flinging ? 1 : 2;\n  while (S.busy < max && S.queue.length) {')
    s = rep(s, '$("#scroller").addEventListener("scroll", () => { if (raf) return;', '$("#scroller").addEventListener("scroll", () => { S.flinging = true; clearTimeout(flingT); flingT = setTimeout(() => { S.flinging = false; pump(); }, 140); if (raf) return;')
    s = rep(s, 'const blobUrl = id => "/_blob/" + id;', 'const blobUrl = id => (S.aurl && S.aurl[id]) || "/_blob/" + id;')
    s = rep(s, '  try { const r = await S.assets.list(); S.usage = r.usage; renderLibrary(); } catch (e) {}', '  try { const r = await S.assets.list(); S.usage = r.usage; S.aurl = Object.fromEntries((r.assets || []).filter(a => a.url).map(a => [a.id, a.url])); renderLibrary(); } catch (e) {}')
    s = rep(s, '''    S.idx = await (await fetch(blobUrl(b.index))).json();
  } catch (e) { $("#pages").replaceChildren(h("p", { style: { padding: "40px" } }, "Couldn't load this book. Check your connection and try again.")); return; }''',
      '''    const ir = await fetch(blobUrl(b.index)); if (!ir.ok) throw Object.assign(new Error("HTTP " + ir.status), { status: ir.status });
    S.idx = await ir.json();
  } catch (e) {
    const blocked = e && (e.status === 401 || e.status === 403);
    $("#pages").replaceChildren(h("div", { class: "attach" }, h("h2", {}, "Couldn't load this book"),
      h("p", { class: "muted" }, blocked ? "This browser is refusing your book files. On an iPad or iPhone in Safari: Settings → Apps → Safari → turn off Prevent Cross-Site Tracking, then reload." : "Check your connection and try again." + (e && e.status ? ` (error ${e.status})` : "")),
      h("button", { class: "btn primary", onclick: () => openBook(b.id) }, "Try again")));
    return;
  }''')
    s = rep(s, 'S.local ? `Books on this computer: ${fmtMB(S.usage.bytes)}`', 'S.local ? `Books on your ${S.server ? "server" : "computer"}: ${fmtMB(S.usage.bytes)}`')
    # a restored book whose file isn't here yet: ask for it before anything else
    s = rep(s, '  syncPanelBtns();\n  try {\n    const ir = await fetch(blobUrl(b.index));', '  syncPanelBtns();\n  if (b.needsFile) { showAttach(b); return; }\n  try {\n    const ir = await fetch(blobUrl(b.index));')
    # ...and when that file is added, rebuild its chapter list, search text and cover here
    s = rep(s, '      if (where === "cloud") await shelfCol().doc(id).update({ storage: "cloud", parts }); else await idb.put(`${id}/meta`, parts);',
      """      if (where === "cloud") {
        const upd = { storage: "cloud", parts };
        if (attach.needsFile) {
          P.step(3); P.set(0.94, "Saving chapters and search index");
          upd.index = (await up(new Blob([JSON.stringify(r.index)], { type: "application/json" }), "application/json")).id;
          let tj = JSON.stringify({ v: 1, pages: r.texts });
          if (tj.length > PART_MAX) tj = JSON.stringify({ v: 1, pages: r.texts.map(t => t.slice(0, Math.floor(PART_MAX / r.n) - 20)) });
          upd.text = (await up(new Blob([tj], { type: "application/json" }), "application/json")).id;
          upd.textPages = r.textPages; upd.needsFile = false;
          if (r.coverBlob) try { upd.cover = (await up(r.coverBlob, "image/jpeg")).id; } catch (e) {}
        }
        await shelfCol().doc(id).update(upd); Object.assign(attach, upd);
        const cur = S.books.find(x => x.id === id); if (cur && cur !== attach) Object.assign(cur, upd);
      } else await idb.put(`${id}/meta`, parts);""")
    # same book chosen again: say it's already on the shelf (or use the file for a restored book that's missing it)
    s = rep(s, '''async function addBook(file, where, attach) {
  const kind = kindOf(file);
  if (!kind) { toast(`${file.name} isn't a PDF or EPUB file.`); return false; }''', '''async function addBook(file, where, attach) {
  const kind = kindOf(file);
  if (!kind) { toast(`${file.name} isn't a PDF or EPUB file.`); return false; }
  if (!attach) {
    const same = S.books.find(b => b.bytes === file.size && (b.kind || "pdf") === kind) || S.books.find(b => b.fileName && b.fileName === file.name);
    if (same) {
      const pick = await new Promise(res => openSheet(
        h("h3", {}, "This book is already on your shelf"),
        h("p", { style: { margin: 0 } }, same.needsFile ? `“${same.title}” is on your shelf but its file wasn't added yet. Use this file for it?` : `“${same.title}” is already there. You don't need to add it again.`),
        h("div", { class: "row end" },
          h("button", { class: "btn", onclick: () => { closeSheet(true); res("skip"); } }, "Cancel"),
          h("button", { class: "btn", onclick: () => { closeSheet(true); res("copy"); } }, "Add a second copy"),
          same.needsFile ? h("button", { class: "btn primary", onclick: () => { closeSheet(true); res("attach"); } }, "Use this file")
            : h("button", { class: "btn primary", onclick: () => { closeSheet(true); res("open"); } }, "Open it")), { locked: true }));
      if (pick === "open") { openBook(same.id); return false; }
      if (pick === "attach") { if (await addBook(file, S.local ? "cloud" : "device", same)) openBook(same.id); return false; }
      if (pick !== "copy") return false;
    }
  }''')
    # Windows short names (ILLUST~1.EPU) hide the real extension: look inside the file instead
    s = rep(s, '''  const files = [...e.target.files].filter(f => { if (kindOf(f)) return true; toast(`${f.name} isn't a PDF or EPUB file.`); return false; });''',
      '''  const files = [];
  for (let f of e.target.files) {
    if (!kindOf(f)) {
      let head = ""; try { head = new TextDecoder("latin1").decode(await f.slice(0, 1024).arrayBuffer()); } catch (err) {}
      const k = head.includes("%PDF-") ? "pdf" : head.startsWith("PK") && head.includes("application/epub+zip") ? "epub" : null;
      if (k) f = new File([f], f.name.replace(/\\.[^.]{0,4}$/, "") + "." + k, { type: k === "pdf" ? "application/pdf" : "application/epub+zip", lastModified: f.lastModified });
    }
    if (kindOf(f)) files.push(f); else toast(`${f.name} isn't a PDF or EPUB file.`);
  }''')
    # garbled chapter names from some PDFs: rebuild them from the book's own text (app/chapfix.js)
    s = rep(s, '  S.chapters = buildChapters(S.idx.outline || []);', '  S.chapters = buildChapters(S.idx.outline || []);\n  fixChapterNames(b);')
    return s
