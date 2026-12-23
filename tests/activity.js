const GOENV = require("./lib/env.js");
/* Active / Inactive, one page in the profile sheet's League group, a tab
   each. Active: every manager's transfers and hits up to the latest
   gameweek whose deadline has passed, Wildcard and Free Hit weeks left out,
   checked against their history and chips, ranked by whichever heading is
   tapped with level managers sharing a place. Inactive: the rule is six or more gameweeks in a row without a
   transfer, counted back from the latest gameweek whose deadline has passed
   (FPL banks at most five free transfers). Checked on the league against its
   own history, at the edges of the rule on a dataset built for it, and on
   the page: reached from the profile sheet's League group, one line saying
   these are probably inactive, every listed manager with their last transfer,
   captain and chips in columns, a tap opens their profile, the whole list can be scrolled to, nothing wider than
   the phone. An old #inactive link opens the Inactive tab. */
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), path = require("path");
const APP = GOENV.APP, PORT = 8827;
const H = require(path.join(APP, "tests/audit/harness.js")).loadCompute();
const C = H.C, ds = H.ds;
let fails = 0; const chk = (ok, m, x) => { console.log((ok ? "  ok   " : "  FAIL ") + m + (x ? "  " + x : "")); if (!ok) fails++; };
const T = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const srv = http.createServer((q, r) => { let u = q.url.split("?")[0]; if (u === "/") u = "/index.html";
  fs.readFile(path.join(APP, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": T[path.extname(u)] || "application/octet-stream" }); r.end(b); }); });

// ---- the rule, on the league as it stands ----
const R = C.inactive(ds), upTo = C.currentGw(ds);
const streak = (id) => { const h = ds.history[id] || {}; let n = 0; for (let g = upTo; g >= 1; g--) { if (h[g] && !h[g].tr) n++; else break; } return n; };
const want = ds.managers.filter((m) => streak(m.id) >= 6).map((m) => m.id).sort();
chk(R.upTo === upTo && R.rows.map((r) => r.id).sort().join() === want.join(), "league: listed are exactly the " + want.length + " with 6+ gameweeks without a transfer up to GW" + upTo);
chk(R.rows.every((r, i) => !i || R.rows[i - 1].noTr >= r.noTr), "league: longest without a transfer first");
chk(R.rows.every((r) => r.noTr === streak(r.id)), "league: each streak is the manager's own");
chk(R.rows.every((r) => (r.since == null) === (r.noTr === upTo)), "league: 'all season' only for one who never made a transfer");

// ---- active: transfers and hits, Wildcard and Free Hit weeks left out ----
{
  const A = C.activity(ds);
  const bad = A.rows.filter((r) => {
    const h = ds.history[r.id] || {}, skip = new Set((ds.chips[r.id] || []).filter((c) => c.n === "wildcard" || c.n === "freehit").map((c) => c.gw));
    let tr = 0, cost = 0; for (let g = 1; g <= upTo; g++) if (h[g] && !skip.has(g)) { tr += h[g].tr || 0; cost += h[g].h || 0; }
    return r.transfers !== tr || r.hitPts !== cost || r.hits !== cost / 4;
  });
  chk(A.upTo === upTo && A.rows.length === ds.managers.length && !bad.length, "active: every manager's transfers and hits, Wildcard and Free Hit weeks left out", bad.length + " wrong");
  // a week turned into a Wildcard week with nine transfers: they do not count
  const d = JSON.parse(JSON.stringify(ds));
  const id = d.managers.find((m) => !(d.chips[m.id] || []).some((c) => c.gw === 2)).id, g = 2;
  const base = C.activity(d).rows.find((r) => r.id === id).transfers - (d.history[id][g].tr || 0);
  d.chips[id] = (d.chips[id] || []).concat([{ n: "wildcard", gw: g }]);
  d.history[id][g].tr = 9; d.history[id][g].h = 0;
  chk(C.activity(d).rows.find((r) => r.id === id).transfers === base, "active: a Wildcard week's transfers do not count");
}

// ---- the edges of the rule ----
{
  const d = JSON.parse(JSON.stringify(ds));
  const ids = d.managers.slice(0, 3).map((m) => m.id);
  const set = (id, gws) => { for (let g = 1; g <= upTo; g++) if (d.history[id][g]) d.history[id][g].tr = gws.includes(g) ? 1 : 0; };
  set(ids[0], [upTo - 6]);          // exactly six without
  set(ids[1], [upTo - 5]);          // five without: banking, not inactive
  set(ids[2], [upTo]);              // a transfer in the latest week
  const r = C.inactive(d), got = (id) => r.rows.find((x) => x.id === id);
  chk(got(ids[0]) && got(ids[0]).noTr === 6 && got(ids[0]).since === upTo - 6, "edge: six gameweeks without is listed, since the right week");
  chk(!got(ids[1]), "edge: five without is not (FPL banks five)");
  chk(!got(ids[2]), "edge: a transfer in the latest gameweek clears it");
}

(async () => {
  await new Promise((r) => srv.listen(PORT, r));
  const b = await chromium.launch({ executablePath: GOENV.CHROME });
  for (const w of [320, 412]) {
    const c = await b.newContext({ viewport: { width: w, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    await p.goto("http://localhost:" + PORT + "/index.html#classic", { waitUntil: "domcontentloaded" });
    await p.waitForSelector("table.classictbl tbody tr", { timeout: 15000 });
    await p.click("#barYou"); await p.waitForTimeout(400);
    const inLeague = await p.evaluate(() => { const b = document.querySelector("#pfActivity"); if (!b) return null;
      const m = b.closest(".menu"); return { label: b.textContent.trim(), group: m && m.querySelector(".lab-sm") ? m.querySelector(".lab-sm").textContent.trim() : "" }; });
    chk(inLeague && inLeague.label === "Active / Inactive" && /^League$/i.test(inLeague.group), w + "px: 'Active / Inactive' sits in the League group of the menu", JSON.stringify(inLeague));
    await p.click("#pfActivity"); await p.waitForTimeout(700);
    // the Active tab: all managers, ranked by transfers, then by hits on a tap
    const act = async () => p.evaluate(() => ({ hash: location.hash, tab: (document.querySelector("[data-atab].on") || {}).textContent,
      rows: [...document.querySelectorAll(".acttbl tbody tr")].map((tr) => ({ id: +tr.querySelector("[data-entry]").getAttribute("data-entry"),
        pos: +tr.children[0].textContent, cl: tr.querySelector("td.c-cl").textContent.trim(),
        tr: +tr.children[3].textContent.replace(/\D/g, ""), hits: +tr.children[4].firstChild.textContent.replace(/\D/g, "") })),
      heads: [...document.querySelectorAll(".acttbl thead th")].map((th) => th.getAttribute("aria-label") || th.textContent.replace(/[\u2191\u2193]/g, "").trim()),
      goHead: (document.querySelector(".acttbl thead th.c-cl") || {}).textContent,
      fits: (() => { const f = document.querySelector('[data-view="activity"] .freeze'); return !!f && f.scrollWidth <= f.clientWidth + 1; })(),
      wide: document.documentElement.scrollWidth > innerWidth + 1 }));
    const ranked = (rows, k) => rows.every((r, i) => (!i || rows[i - 1][k] >= r[k]) && r.pos === rows.filter((o) => o[k] > r[k]).length + 1);
    const A = C.activity(ds), byId = {}; A.rows.forEach((r) => (byId[r.id] = r));
    const a1 = await act();
    chk(a1.hash === "#activity" && a1.tab === "Active" && a1.rows.length === ds.managers.length && !a1.wide && a1.fits, w + "px: opens on Active, every manager, every column on screen without scrolling sideways", a1.rows.length + " rows");
    chk(a1.rows.every((r) => r.tr === byId[r.id].transfers && r.hits === byId[r.id].hits), w + "px: each row's transfers and hits are the app's own");
    const clOf = {}; C.classic(ds).forEach((c) => (clOf[c.id] = String(c.computedRank)));
    chk(JSON.stringify(a1.heads) === JSON.stringify(["#", "Team", "Game On rank", "Transfers", "Hits"]) && a1.rows.every((r) => r.cl === clOf[r.id]),
      w + "px: a GO column with each manager's place in the Game On classic table, that table's own", a1.heads.join(","));
    chk(a1.goHead === "GO", w + "px: the column is headed GO", a1.goHead);
    chk(ranked(a1.rows, "tr"), w + "px: ranked by transfers, level managers share a place");
    await p.click('th[data-asort="hits"]'); await p.waitForTimeout(250);
    const a2 = await act();
    chk(ranked(a2.rows, "hits"), w + "px: tapping Hits ranks by hits");
    await p.click('[data-atab="inactive"]'); await p.waitForTimeout(400);
    const pg = await p.evaluate(() => ({ hash: location.hash, intro: (document.querySelector('[data-view="activity"] .callout') || {}).textContent || "",
      heads: [...document.querySelectorAll(".intbl thead th")].map((th) => th.textContent.trim()),
      rows: [...document.querySelectorAll(".intbl tbody tr")].map((tr) => ({ id: tr.querySelector("[data-entry]").getAttribute("data-entry"),
        who: tr.querySelector(".who").textContent, cells: [...tr.querySelectorAll("td.num")].map((td) => td.textContent.trim()) })),
      fits: (() => { const f = document.querySelector('[data-view="activity"] .freeze'); return !!f && f.scrollWidth <= f.clientWidth + 1; })(),
      pageWide: document.documentElement.scrollWidth > innerWidth + 1 }));
    chk(pg.hash === "#activity/inactive" && /probably inactive/.test(pg.intro), w + "px: the Inactive tab opens with the line saying these are probably inactive");
    chk(JSON.stringify(pg.heads) === JSON.stringify(["Team", "Last transfer", "Captain since", "Chips"]), w + "px: headed Team, Last transfer, Captain since, Chips", pg.heads.join(","));
    // each row against the manager's own history, picks and chips
    const capOf = (gw, id) => { const pk = (ds.picks[gw] || {})[id]; const c = pk && pk.p.find((x) => x[2]); return c ? c[0] : null; };
    const rowOk = (r, i) => {
      const id = +r.id, h = ds.history[id] || {}; let last = null; for (let g = upTo; g >= 1; g--) if (h[g] && h[g].tr) { last = g; break; }
      const c0 = capOf(upTo, id); let since = upTo; while (since > 1 && c0 != null && capOf(since - 1, id) === c0) since--;
      return id === R.rows[i].id && r.who === R.rows[i].entryName &&
        r.cells[0] === (last ? "GW" + last : "None") && r.cells[1] === (c0 != null ? "GW" + since : "\u2014") &&
        r.cells[2] === String((ds.chips[id] || []).length);
    };
    chk(pg.rows.length === R.rows.length && pg.rows.every(rowOk), w + "px: every listed manager, in order, with their last transfer, captain and chips", pg.rows.length + " rows");
    chk(!pg.pageWide && pg.fits, w + "px: every column on screen, nothing wider than the phone");
    // the last row can be scrolled into full view
    const lastOk = await p.evaluate(async () => { const f = document.querySelector('[data-view="activity"] .freeze'); const rows = document.querySelectorAll(".intbl tbody tr"); if (!rows.length) return true;
      f.scrollTop = f.scrollHeight; window.scrollTo(0, document.documentElement.scrollHeight); await new Promise((x) => setTimeout(x, 150));
      const last = rows[rows.length - 1], nav = document.querySelector("nav, .tabbar, #tabs"); const navTop = nav ? nav.getBoundingClientRect().top : innerHeight;
      return last.getBoundingClientRect().bottom <= Math.min(navTop, f.getBoundingClientRect().bottom) + 1; });
    chk(lastOk, w + "px: the whole list can be scrolled to, the last one clear of the tab bar");
    if (pg.rows.length) {
      await p.evaluate(() => { window.scrollTo(0, 0); const f = document.querySelector('[data-view="activity"] .freeze'); if (f) f.scrollTop = 0; });
      await p.click(".intbl tbody td.name"); await p.waitForTimeout(600);
      const h = await p.evaluate(() => location.hash);
      chk(h === "#profile/" + pg.rows[0].id, w + "px: tapping a manager opens their profile", h);
    }
    await p.goto("http://localhost:" + PORT + "/index.html#inactive", { waitUntil: "domcontentloaded" }); await p.waitForTimeout(900);
    const old = await p.evaluate(() => ({ hash: location.hash, tab: (document.querySelector("[data-atab].on") || {}).textContent, rows: document.querySelectorAll(".intbl tbody tr").length }));
    chk(old.hash === "#activity/inactive" && old.tab === "Inactive" && old.rows === R.rows.length, w + "px: an old #inactive link opens the Inactive tab", JSON.stringify(old));
    chk(!er.length, w + "px: no JS errors", er.slice(0, 2).join(" | "));
    await c.close();
  }
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
