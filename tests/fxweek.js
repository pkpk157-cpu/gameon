const GOENV = require("./lib/env.js");
/* The UCL tab's Matches open on the current gameweek: the latest one whose
   deadline has passed. A finished week stays up until the next deadline, and
   the next week takes over the minute its deadline passes, not the minute
   the week before ends. The page clock is fixed either side of a deadline. */
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), path = require("path");
const APP = GOENV.APP, PORT = 8823;
const H = require(path.join(APP, "tests/audit/harness.js")).loadCompute();
const C = H.C, ds = H.ds;
let fails = 0; const chk = (ok, m, x) => { console.log((ok ? "  ok   " : "  FAIL ") + m + (x ? "  " + x : "")); if (!ok) fails++; };
const T = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const srv = http.createServer((q, r) => { let u = q.url.split("?")[0]; if (u === "/") u = "/index.html";
  fs.readFile(path.join(APP, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": T[path.extname(u)] || "application/octet-stream" }); r.end(b); }); });

const gws = C.fixtureGws(ds);
const dl = {}; ds.bootstrap.events.forEach((e) => { if (e.deadline_time) dl[e.id] = Date.parse(e.deadline_time); });
const want = (t) => { const p = gws.filter((g) => dl[g] != null && dl[g] <= t); return p.length ? p[p.length - 1] : gws[0]; };
// the next deadline in the data (the week just ended stays up until then),
// else any gameweek with one before it
const pivot = gws.find((g, i) => i > 0 && dl[g] > Date.now() && dl[gws[i - 1]] <= Date.now())
  || gws.find((g, i) => i > 0 && dl[g] != null && dl[gws[i - 1]] != null) || gws[1];
const prev = gws[gws.indexOf(pivot) - 1];
const cases = [
  ["a minute before GW" + pivot + "'s deadline: GW" + prev + " still", dl[pivot] - 60e3, prev],
  ["a minute after GW" + pivot + "'s deadline: GW" + pivot, dl[pivot] + 60e3, pivot],
  ["before the first deadline: the first gameweek", dl[gws[0]] - 86400e3, gws[0]],
  ["the real clock", Date.now(), want(Date.now())]
];

(async () => {
  await new Promise((r) => srv.listen(PORT, r));
  const b = await chromium.launch({ executablePath: GOENV.CHROME });
  for (const [name, t, gw] of cases) {
    const c = await b.newContext({ viewport: { width: 390, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    await p.clock.setFixedTime(new Date(t));
    await p.goto("http://localhost:" + PORT + "/index.html#h2h", { waitUntil: "domcontentloaded" });
    await p.waitForSelector('.segb[data-mode="matches"]', { timeout: 15000 }).catch(() => {});
    const btn = await p.$('.segb[data-mode="matches"]');
    if (!btn) { chk(false, name, "no Matches button"); await c.close(); continue; }
    await btn.click();
    await p.waitForSelector("#fxGw", { timeout: 8000 }).catch(() => {});
    const got = await p.evaluate(() => { const s = document.querySelector("#fxGw"); return s ? +s.value : null; });
    const head = await p.evaluate(() => { const w = document.querySelector("#grpPanel .fxw"); return w ? w.textContent : ""; });
    chk(got === gw && head.indexOf("Gameweek " + gw) === 0, name, "opened GW" + got + " · first match line '" + head + "'");
    chk(!er.length, name + ": no JS errors", er.slice(0, 2).join(" | "));
    await c.close();
  }
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
