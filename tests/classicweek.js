const GOENV = require("./lib/env.js");
/* The classic tab's gameweek view. Beside a short search, a Season / GWn
   switch; GWn is the current gameweek (the latest whose deadline has passed)
   and shows every manager ranked by that week's points after hits. Each
   figure must be the one the season table's GW column shows for the same
   manager, places are shared by anyone level, a hit reads under the score,
   the search works in both views and survives the switch, nothing is wider
   than the phone, and the season table comes back as it was. */
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), path = require("path");
const APP = GOENV.APP, PORT = 8824;
const H = require(path.join(APP, "tests/audit/harness.js")).loadCompute();
const C = H.C, ds = H.ds;
let fails = 0; const chk = (ok, m, x) => { console.log((ok ? "  ok   " : "  FAIL ") + m + (x ? "  " + x : "")); if (!ok) fails++; };
const J = JSON.stringify;
const T = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const srv = http.createServer((q, r) => { let u = q.url.split("?")[0]; if (u === "/") u = "/index.html";
  fs.readFile(path.join(APP, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": T[path.extname(u)] || "application/octet-stream" }); r.end(b); }); });
const gw = C.currentGw(ds);
const n = (s) => Number(String(s).replace(/\u2212/g, "-").replace(/[^\d-]/g, ""));

(async () => {
  await new Promise((r) => srv.listen(PORT, r));
  const b = await chromium.launch({ executablePath: GOENV.CHROME });
  for (const w of [320, 412]) {
    const c = await b.newContext({ viewport: { width: w, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    await p.goto("http://localhost:" + PORT + "/index.html#classic", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".classictbl tbody tr", { timeout: 15000 });
    await p.waitForTimeout(400);

    const season = await p.evaluate(() => {
      const out = {};
      document.querySelectorAll(".classictbl tbody tr").forEach((tr) => {
        const id = tr.querySelector("[data-entry]").getAttribute("data-entry");
        out[id] = tr.children[3].textContent.trim();
      });
      const bar = document.querySelector(".classicbar"), btns = [...document.querySelectorAll(".cweek .segb")];
      return { gwCol: out, labels: btns.map((x) => x.textContent.trim()), active: btns.map((x) => x.classList.contains("active")),
        oneLine: bar && btns.length ? Math.abs(bar.querySelector("#classicSearch").getBoundingClientRect().top - btns[0].getBoundingClientRect().top) < 12 : false };
    });
    chk(J(season.labels) === J(["Season", "GW" + gw]) && J(season.active) === J([true, false]), w + "px: Season / GW" + gw + " switch, Season on by default", J(season.labels));
    chk(season.oneLine, w + "px: the search and the switch share one line");
    // the table is its own scrolling box that ends on screen, in both views
    const scrolls = () => p.evaluate(async () => {
      const f = document.querySelector(".view.active .freeze");
      if (!f) return { box: false };
      f.scrollTop = 0; f.scrollTop = 500; await new Promise((x) => setTimeout(x, 60));
      const r = { box: true, inside: f.scrollHeight > f.clientHeight + 50, moved: f.scrollTop > 0,
        onScreen: f.getBoundingClientRect().bottom <= innerHeight + 2 };
      f.scrollTop = 0; return r;
    });
    const sc1 = await scrolls();
    chk(sc1.box && sc1.inside && sc1.moved && sc1.onScreen, w + "px: the season table scrolls inside the screen", J(sc1));

    await p.click('.cweek .segb[data-week="1"]'); await p.waitForTimeout(300);
    const week = await p.evaluate(() => ({
      rows: [...document.querySelectorAll(".cweektbl tbody tr")].map((tr) => ({
        id: tr.querySelector("[data-entry]").getAttribute("data-entry"),
        pos: tr.children[0].textContent.trim(),
        pts: tr.children[2].querySelector("b").textContent.trim(),
        hit: (tr.children[2].querySelector(".cwhit") || {}).textContent || "",
        bench: tr.children[3].textContent.trim() })),
      meta: (document.querySelector(".cweekmeta") || {}).textContent || "",
      pageWide: document.documentElement.scrollWidth > innerWidth + 1 }));
    chk(week.rows.length === ds.managers.length, w + "px: every manager in the week", week.rows.length + " of " + ds.managers.length);
    const sc2 = await scrolls();
    chk(sc2.box && sc2.inside && sc2.moved && sc2.onScreen, w + "px: the gameweek table scrolls inside the screen", J(sc2));
    const off = week.rows.filter((r) => n(r.pts) !== n(season.gwCol[r.id]));
    chk(!off.length, w + "px: each manager's points are the season table's GW figure", off.slice(0, 3).map((r) => r.id + " " + r.pts + " vs " + season.gwCol[r.id]).join(" | "));
    const wrongApp = week.rows.filter((r) => n(r.pts) !== C.gwScore(ds, +r.id, gw) || n(r.bench) !== C.gwBench(ds, +r.id, gw));
    chk(!wrongApp.length, w + "px: points and bench are the app's own for GW" + gw, wrongApp.slice(0, 3).map((r) => r.id).join(","));
    let order = true, places = true;
    week.rows.forEach((r, i) => {
      if (i && n(week.rows[i - 1].pts) < n(r.pts)) order = false;
      const want = week.rows.filter((o) => n(o.pts) > n(r.pts)).length + 1;
      if (n(r.pos) !== want) places = false;
    });
    chk(order, w + "px: highest points first");
    chk(places, w + "px: a place is one more than the managers ahead; level managers share it");
    const hits = week.rows.filter((r) => { const h = ((ds.history[r.id] || {})[gw] || {}).h || 0; return h ? n(r.hit) !== -h : r.hit !== ""; });
    chk(!hits.length, w + "px: a hit shows under the score, and only where there is one", hits.slice(0, 3).map((r) => r.id + " '" + r.hit + "'").join(" | "));
    chk(/managers/.test(week.meta) && !week.pageWide, w + "px: status line, nothing wider than the phone", J({ meta: week.meta, pageWide: week.pageWide }));

    // search in the week view, kept across the switch both ways
    const pick = ds.managers[7];
    await p.fill("#classicSearch", pick.entryName); await p.waitForTimeout(200);
    const vis = () => p.evaluate(() => [...document.querySelectorAll("#classicPanel tbody tr")].filter((t) => t.style.display !== "none").map((t) => t.querySelector("[data-entry]").getAttribute("data-entry")));
    const v1 = await vis();
    chk(v1.includes(String(pick.id)) && v1.length < ds.managers.length, w + "px: search finds the manager in the week view", v1.length + " shown");
    await p.click('.cweek .segb[data-week="0"]'); await p.waitForTimeout(250);
    const v2 = await vis();
    chk(v2.includes(String(pick.id)) && v2.length === v1.length, w + "px: back on Season the search still applies", v2.length + " shown");
    await p.fill("#classicSearch", ""); await p.waitForTimeout(200);
    const all = await p.evaluate(() => document.querySelectorAll(".classictbl tbody tr").length);
    chk(all === ds.managers.length, w + "px: the season table is all there again", String(all));
    chk(!er.length, w + "px: no JS errors", er.slice(0, 2).join(" | "));
    await c.close();
  }
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
