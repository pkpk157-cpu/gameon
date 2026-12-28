const GOENV = require("./lib/env.js");
/* GoatCounter's wiring, with count.js arriving the way it does on a phone:
   after the app has drawn its first page. The page a visit opens on is
   counted, once, however late count.js comes; tab changes after it count in
   order; a visit with counting switched off sends nothing, early or late;
   and count.js never arriving costs the app nothing. count.js is stood in
   for by a stub that records what it is asked to count. */
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), path = require("path");
const APP = GOENV.APP, PORT = 8829;
let fails = 0; const chk = (ok, m, x) => { console.log((ok ? "  ok   " : "  FAIL ") + m + (x ? "  " + x : "")); if (!ok) fails++; };
const T = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const srv = http.createServer((q, r) => { let u = q.url.split("?")[0]; if (u === "/") u = "/index.html";
  fs.readFile(path.join(APP, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": T[path.extname(u)] || "application/octet-stream" }); r.end(b); }); });
const STUB = 'window.goatcounter = window.goatcounter || {}; window.__gc = window.__gc || [];' +
  'window.goatcounter.count = function (o) { if (localStorage.getItem("skipgc") === "t") return; window.__gc.push((o && o.event ? "event " : "") + (o && o.path)); };';

(async () => {
  await new Promise((r) => srv.listen(PORT, r));
  const b = await chromium.launch({ executablePath: GOENV.CHROME });
  const visit = async (delay, opts) => {
    opts = opts || {};
    const c = await b.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    if (opts.off) await c.addInitScript(() => { try { localStorage.setItem("skipgc", "t"); } catch (e) {} });
    await c.route(/gc\.zgo\.at\/count\.js/, async (route) => {
      if (delay == null) return route.abort();
      await new Promise((x) => setTimeout(x, delay));
      route.fulfill({ status: 200, contentType: "application/javascript", body: STUB });
    });
    await c.route((u) => !/localhost|gc\.zgo\.at/.test(u.toString()), (r) => r.abort());
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    await p.goto("http://localhost:" + PORT + "/index.html?gcdev=1#classic", { waitUntil: "domcontentloaded" });
    await p.waitForSelector("table.classictbl tbody tr", { timeout: 15000 });
    await p.waitForTimeout((delay || 0) + 700);
    const opened = await p.evaluate(() => (window.__gc || []).slice());
    await p.evaluate(() => { location.hash = "#lms"; }); await p.waitForTimeout(500);
    await p.evaluate(() => { location.hash = "#monthly"; }); await p.waitForTimeout(500);
    const after = await p.evaluate(() => (window.__gc || []).slice());
    await c.close();
    return { opened, after, er };
  };
  for (const d of [0, 800, 2500]) {
    const r = await visit(d);
    chk(JSON.stringify(r.opened) === '["/classic"]', "count.js after " + d + "ms: the page the visit opened on is counted, once", JSON.stringify(r.opened));
    chk(JSON.stringify(r.after) === '["/classic","/lms","/monthly"]', "count.js after " + d + "ms: then each tab change, in order", JSON.stringify(r.after));
    chk(!r.er.length, "count.js after " + d + "ms: no JS errors", r.er.slice(0, 2).join(" | "));
  }
  const off = await visit(800, { off: true });
  chk(!off.after.length, "counting switched off: nothing sent, early or late", JSON.stringify(off.after));
  const never = await visit(null);
  chk(!never.after.length && !never.er.length, "count.js never arriving: nothing counted and no errors", JSON.stringify(never.er.slice(0, 1)));
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
