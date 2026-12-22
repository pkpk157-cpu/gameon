const GOENV = require("./lib/env.js");
/* Zone lines. LMS: in every week the table can show, the first safe row
   under the block of those out carries the elimination line, and only that
   row; the rows above it are exactly the ones out; no line in a week where
   nobody went out; it holds with your own row either side of it; a search
   does not match its words. Pyramid: in every division of every mini season,
   a promotion line under the promoted places where there is a division above,
   a relegation line over the relegated places where there is one below, and
   neither where there is not. Every label is centred on its table, with an
   arrow at each end pointing into its zone. */
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), path = require("path");
const APP = GOENV.APP, PORT = 8826;
const H = require(path.join(APP, "tests/audit/harness.js")).loadCompute();
const C = H.C, ds = H.ds;
let fails = 0; const chk = (ok, m, x) => { console.log((ok ? "  ok   " : "  FAIL ") + m + (x ? "  " + x : "")); if (!ok) fails++; };
const T = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const srv = http.createServer((q, r) => { let u = q.url.split("?")[0]; if (u === "/") u = "/index.html";
  fs.readFile(path.join(APP, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": T[path.extname(u)] || "application/octet-stream" }); r.end(b); }); });
const lms = C.lms(ds);
const last = lms.perGw.filter((w) => w.table.some((r) => r.eliminated)).slice(-1)[0];
const lastOut = last.table.filter((r) => r.eliminated).slice(-1)[0].id;
const firstSafe = last.table.filter((r) => !r.eliminated)[0].id;

(async () => {
  await new Promise((r) => srv.listen(PORT, r));
  const b = await chromium.launch({ executablePath: GOENV.CHROME });
  for (const [who, me] of [["first safe is you", firstSafe], ["last out is you", lastOut]]) {
    const c = await b.newContext({ viewport: { width: 390, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    await c.addInitScript((id) => { try { localStorage.setItem("go12.me", String(id)); } catch (e) {} }, me);
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    await p.goto("http://localhost:" + PORT + "/index.html#lms", { waitUntil: "domcontentloaded" });
    await p.waitForSelector("table.lmstbl tbody tr", { timeout: 15000 });
    const weeks = await p.evaluate(() => [...document.querySelectorAll("#lmsGwSel option")].map((o) => o.value));
    let bad = [], seen = 0, none = 0;
    for (const v of weeks) {
      await p.selectOption("#lmsGwSel", v); await p.waitForTimeout(120);
      const r = await p.evaluate(() => {
        const rows = [...document.querySelectorAll("table.lmstbl tbody tr")];
        const cuts = rows.map((tr, i) => tr.classList.contains("cut") ? i : -1).filter((i) => i >= 0);
        const red = rows.map((tr) => tr.classList.contains("gone"));
        const lbl = document.querySelector("table.lmstbl tr.cut .cutlbl");
        const t = document.querySelector("table.lmstbl").getBoundingClientRect(), lr = lbl && lbl.getBoundingClientRect();
        return { n: rows.length, cuts, red, label: lbl ? getComputedStyle(lbl, "::before").content : null,
          off: lr ? Math.abs((lr.left + lr.right) / 2 - (t.left + t.right) / 2) : null,
          ids: rows.map((tr) => +tr.querySelector("[data-entry]").getAttribute("data-entry")) };
      });
      const nRed = r.red.filter(Boolean).length;
      if (!nRed || nRed === r.n) { none++; if (r.cuts.length) bad.push(v + ": a line with nobody on one side"); continue; }
      seen++;
      if (r.cuts.length !== 1) { bad.push(v + ": " + r.cuts.length + " lines"); continue; }
      const k = r.cuts[0];
      if (k !== nRed || !r.red.slice(0, k).every(Boolean) || r.red.slice(k).some(Boolean)) bad.push(v + ": line at row " + k + " with " + nRed + " out");
      if (!/^"\u25B2\s+Elimination line\s+\u25B2"$/.test(r.label)) bad.push(v + ": label " + r.label);
      if (r.off == null || r.off > 2) bad.push(v + ": label off centre by " + r.off);
    }
    chk(!bad.length && seen > 0, who + ": in " + seen + " weeks with managers out, one line, right under them, labelled \u25B2 Elimination line \u25B2 and centred; " + none + " weeks without", bad.slice(0, 3).join(" | "));

    // the week it opens on, against the app's own reckoning
    await p.selectOption("#lmsGwSel", String(weeks.find((v) => +v === last.gw) || weeks[0]));
    await p.waitForTimeout(150);
    const outIds = last.table.filter((x) => x.eliminated).map((x) => x.id);
    const above = await p.evaluate(() => { const rows = [...document.querySelectorAll("table.lmstbl tbody tr")];
      const k = rows.findIndex((tr) => tr.classList.contains("cut"));
      return { k, ids: rows.slice(0, k).map((tr) => +tr.querySelector("[data-entry]").getAttribute("data-entry")),
        me: rows.findIndex((tr) => tr.classList.contains("me")) };
    });
    if (weeks.some((v) => +v === last.gw)) {
      chk(above.ids.slice().sort().join() === outIds.slice().sort().join(), who + ": GW" + last.gw + ": above the line are exactly the " + outIds.length + " out", above.ids.length + " above");
      chk(me === firstSafe ? above.me === above.k : above.me === above.k - 1, who + ": your row sits on the right side of it", JSON.stringify(above));
    }
    await p.fill("#lmsSearch", "line"); await p.waitForTimeout(150);
    const hidden = await p.evaluate(() => { const cut = document.querySelector("table.lmstbl tr.cut"); return !cut || cut.style.display === "none" || cut.querySelector(".who").textContent.toLowerCase().indexOf("line") !== -1; });
    chk(hidden, who + ": a search for 'line' does not turn up the row under the line");
    chk(!er.length, who + ": no JS errors", er.slice(0, 2).join(" | "));
    await c.close();
  }
  // ---- Pyramid ----
  const pc = H.cfg.pyramid, order = (pc.divisions || []).map((d) => d.key);
  const c = await b.newContext({ viewport: { width: 390, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
  const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
  await p.goto("http://localhost:" + PORT + "/index.html#pyramid", { waitUntil: "domcontentloaded" });
  await p.waitForSelector("#pyrSeason", { timeout: 15000 });
  const seasons = await p.evaluate(() => [...document.querySelectorAll("#pyrSeason option")].map((o) => o.value));
  let pbad = [], tables = 0;
  for (const se of seasons) {
    await p.selectOption("#pyrSeason", se); await p.waitForTimeout(150);
    const divs = await p.evaluate(() => [...document.querySelectorAll("#pyrDiv option")].map((o) => o.value));
    for (const dv of divs) {
      await p.selectOption("#pyrDiv", dv); await p.waitForTimeout(120);
      const r = await p.evaluate(() => {
        const tb = document.querySelector(".view.active table.zlines"); if (!tb) return null;
        const rows = [...tb.querySelectorAll("tbody tr")];
        const idx = (c) => rows.map((tr, i) => tr.classList.contains(c) ? i : -1).filter((i) => i >= 0);
        const lab = (c) => { const l = tb.querySelector("tr." + c + " .cutlbl"); return l ? getComputedStyle(l, "::before").content : null; };
        const t = tb.getBoundingClientRect();
        return { n: rows.length, top: idx("zone-top"), bot: idx("zone-bot"), promo: idx("cut-promo"), releg: idx("cut-releg"),
          lp: lab("cut-promo"), lr: lab("cut-releg"),
          off: [...tb.querySelectorAll("tr.cut .cutlbl")].map((l) => { const r = l.getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - (t.left + t.right) / 2); }) };
      });
      if (!r) continue; // a line-up card, not a table
      tables++;
      const at = order.indexOf(dv), rise = at > 0, fall = at !== -1 && at < order.length - 1, tag = se + "/" + dv;
      const wantP = rise && r.top.length ? [r.top[r.top.length - 1] + 1] : [];
      const wantR = fall && r.bot.length ? [r.bot[0]] : [];
      if (JSON.stringify(r.promo) !== JSON.stringify(wantP)) pbad.push(tag + ": promotion line at " + r.promo + " want " + wantP);
      if (JSON.stringify(r.releg) !== JSON.stringify(wantR)) pbad.push(tag + ": relegation line at " + r.releg + " want " + wantR);
      if (wantP.length && !/^"\u25B2\s+Promotion\s+\u25B2"$/.test(r.lp)) pbad.push(tag + ": promotion label " + r.lp);
      if (wantR.length && !/^"\u25BC\s+Relegation\s+\u25BC"$/.test(r.lr)) pbad.push(tag + ": relegation label " + r.lr);
      if (r.off.some((o) => o > 2)) pbad.push(tag + ": a label off centre by " + Math.max(...r.off));
    }
  }
  chk(!pbad.length && tables > 0, "Pyramid: " + tables + " division tables, promotion line under the promoted (green \u25B2), relegation over the relegated (red \u25BC), only where a division above or below exists, centred", pbad.slice(0, 3).join(" | "));
  chk(!er.length, "Pyramid: no JS errors", er.slice(0, 2).join(" | "));
  await c.close();
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
