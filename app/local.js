"use strict";
/* Local mode: when the Chairside Study app on your computer serves this page, it sets window.__LOCAL__.
   This gives the page the same db / assets / user calls it uses as an artifact, backed by files on your computer. */
(function () {
  if (window.claude || !window.__LOCAL__) return;
  document.documentElement.classList.add(window.__LOCAL__.mode === "server" ? "server" : "local");
  const enc = encodeURIComponent;
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined, cache: "no-store" });
    if (r.status === 401) { location.assign("/login"); throw { code: "signed_out", message: "Signed out" }; }
    if (!r.ok) throw { code: "unavailable", message: "The server answered " + r.status };
    return r.status === 204 ? null : r.json();
  };
  const meta = { fromCache: false, hasPendingWrites: false };
  const clone = v => v == null ? undefined : JSON.parse(JSON.stringify(v));
  const docSnap = (path, data) => ({ id: path.split("/").pop(), exists: data != null, data: () => clone(data), metadata: meta });
  const colSnap = rows => { const docs = rows.map(r => docSnap(r.path, r.data)); return { docs, size: docs.length, empty: !docs.length, docChanges: () => docs.map((d, i) => ({ type: "added", doc: d, oldIndex: -1, newIndex: i })), metadata: meta }; };
  const subs = new Set();
  async function refresh(s) {
    try {
      const j = await api("GET", (s.kind === "doc" ? "/api/doc?p=" : "/api/col?p=") + enc(s.path));
      const key = JSON.stringify(j); if (key === s.last) return; s.last = key;
      s.next(s.kind === "doc" ? docSnap(s.path, j.data) : colSnap(j.docs));
    } catch (e) { if (s.err) s.err(e); }
  }
  const changed = () => subs.forEach(refresh);
  let ver = null;
  const poll = async () => { try { const v = (await api("GET", "/api/ver")).v; if (ver !== null && v !== ver) changed(); ver = v; } catch (e) {} };
  setInterval(poll, 2500); poll();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) changed(); });
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const listen = (kind, path, next, err) => { const s = { kind, path, next, err }; subs.add(s); refresh(s); return () => subs.delete(s); };
  function docRef(path) {
    return {
      id: path.split("/").pop(), path,
      get: async () => docSnap(path, (await api("GET", "/api/doc?p=" + enc(path))).data),
      set: async d => { await api("PUT", "/api/doc?p=" + enc(path), d); changed(); },
      update: async d => { await api("PATCH", "/api/doc?p=" + enc(path), d); changed(); },
      delete: async () => { await api("DELETE", "/api/doc?p=" + enc(path)); changed(); },
      onSnapshot: (next, err) => listen("doc", path, next, err),
      collection: sub => colRef(path + "/" + sub),
    };
  }
  function colRef(path) {
    const q = {
      path,
      doc: id => docRef(path + "/" + (id || rid())),
      add: async d => { const r = docRef(path + "/" + rid()); await r.set(d); return r; },
      get: async () => colSnap((await api("GET", "/api/col?p=" + enc(path))).docs),
      onSnapshot: (next, err) => listen("col", path, next, err),
      where: () => q, orderBy: () => q, limit: () => q,
    };
    return q;
  }
  const db = { doc: docRef, collection: colRef };
  const assets = {
    upload: async (blob, opts) => {
      const type = (opts && opts.type) || blob.type || "application/octet-stream";
      const r = await fetch("/api/assets", { method: "POST", headers: { "Content-Type": type }, body: blob });
      if (!r.ok) throw { code: r.status === 413 ? "too_large" : "unavailable", message: "Upload failed (" + r.status + ")" };
      return r.json();
    },
    delete: async id => { await fetch("/api/assets/" + enc(id), { method: "DELETE" }); },
    list: () => api("GET", "/api/assets"),
  };
  const user = { id: async () => "local", me: async () => ({ id: "local", name: "" }), isOwner: () => true, canEdit: () => true, can: () => true, profiles: async () => ({}) };
  const caps = { db, assets, user };
  window.claude = { use: name => Promise.resolve(caps[name] || null) };
})();
