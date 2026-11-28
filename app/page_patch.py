# Book pages: robust loading on iPad Safari + show why a page failed (applied by build.py after ipad_patch)
def apply(s, rep):
    # if streaming a book part fails, download the part whole and open it from memory
    s = rep(s, '      : (part.a ? pdfjsLib.getDocument({ url: blobUrl(part.a), isEvalSupported: false }).promise',
        '      : (part.a ? pdfjsLib.getDocument({ url: blobUrl(part.a), isEvalSupported: false }).promise.catch(async err => {\n'
        '                    console.warn("streamed load failed, downloading whole part", err);\n'
        '                    const r = await fetch(blobUrl(part.a)); if (!r.ok) throw new Error("download failed (error " + r.status + ")");\n'
        '                    return pdfjsLib.getDocument({ data: new Uint8Array(await r.arrayBuffer()), isEvalSupported: false }).promise; })')
    # show the reason under "tap to retry"
    s = rep(s, '    if (gen === S.gen) { S.rendered.delete(p); el.classList.add("err"); }',
        '    if (gen === S.gen) { S.rendered.delete(p); el.classList.add("err"); const pn = el.querySelector(".pn"); if (pn) pn.dataset.why = String((e && (e.message || e.name)) || e).slice(0, 140); }')
    s = rep(s, '.page.err .pn::after{content:" · tap to retry"}',
        '.page.err .pn::after{content:" · tap to retry" "\\A" attr(data-why);white-space:pre-wrap;font-size:11px}\n.page .pn{text-align:center;max-width:90%}')
    return s
