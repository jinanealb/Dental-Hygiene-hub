package main

import (
	"net/http"
	"os"
	"path/filepath"
	"strconv"
)

// appBuild identifies the app version: the time app.html was last put live.
func appBuild() string {
	fi, err := os.Stat(filepath.Join(appDir, "app.html"))
	if err != nil {
		return ""
	}
	return strconv.FormatInt(fi.ModTime().UnixMilli(), 36)
}

// serveSW: the service worker that lets the app start without internet.
// The app page is always fetched fresh when online (a copy is kept for offline starts); pdf.js and icons are
// cached; lecture files saved by the Notes screen are served from their offline copy. Everything else goes to
// the network untouched (the login page is never cached).
func serveSW(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Write([]byte(swJS))
}

const swJS = `"use strict";
const SHELL = "cs-shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== location.origin) return;
  if (req.mode === "navigate" && (u.pathname === "/" || u.pathname === "/index.html")) {
    e.respondWith(fetch(req).then(r => {
      if (r.ok && !r.redirected && (r.headers.get("content-type") || "").includes("text/html")) { const c = r.clone(); caches.open(SHELL).then(x => x.put("/", c)); }
      return r;
    }).catch(() => caches.open(SHELL).then(x => x.match("/")).then(r => r || Response.error())));
    return;
  }
  if (u.pathname.startsWith("/vendor/") || u.pathname.startsWith("/icon-") || u.pathname === "/manifest.webmanifest") {
    e.respondWith(caches.open(SHELL).then(x => x.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) x.put(req, r.clone()); return r; }))));
    return;
  }
  if (u.pathname.startsWith("/_blob/") && !req.headers.has("range")) {
    e.respondWith(caches.open("cs-files").then(x => x.match(req)).then(hit => hit || fetch(req)).catch(() => fetch(req)));
  }
});
`
