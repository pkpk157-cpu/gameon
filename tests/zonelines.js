const GOENV = require("./lib/env.js");
/* Zone lines. LMS: in every week the table can show, the first safe row
   under the block of those out carries the elimination line, and only that
   row; the rows above it are exactly the ones out; no line in a week where
   nobody went out; it holds with your own row either side of it; a search
   does not match its words. Pyramid: in every division of every mini season,
   a promotion line under the promoted places where there is a division above,
   a relegation line over the relegated places where there is one below, and
   neither where there is not. UCL: in every group, a UCL places line under
   the UCL places and a UEL places line under the UEL ones. Classic and MoM:
   a Prize places line under the last paid place, in every month that pays,
   and none on a searched Classic table. Every label is centred on its table,
   with an arrow at each end pointing into its zone. The LMS table heads its
   Game On place GO, as the Active table does. */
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
  // ---- the rest: UCL groups, Classic, MoM, and the LMS heading ----
  {
    const c = await b.newContext({ viewport: { width: 390, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    const read = () => p.evaluate(() => {
      const tb = document.querySelector(".view.active table.zlines"); if (!tb) return null;
      const rows = [...tb.querySelectorAll("tbody tr")], t = tb.getBoundingClientRect();
      const idx = (c) => rows.map((tr, i) => tr.classList.contains(c) ? i : -1).filter((i) => i >= 0);
      const lab = (c) => { const l = tb.querySelector("tr." + c + " .cutlbl"); return l ? getComputedStyle(l, "::before").content : null; };
      return { ids: rows.map((tr) => +tr.querySelector("[data-entry]").getAttribute("data-entry")),
        ucl: idx("cut-ucl"), uel: idx("cut-uel"), prize: idx("cut-prize"), lu: lab("cut-ucl"), le: lab("cut-uel"), lpz: lab("cut-prize"),
        off: [...tb.querySelectorAll("tr.cut .cutlbl")].map((l) => { const r = l.getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - (t.left + t.right) / 2); }) };
    });
    const firstAfter = (rows, inZone) => { let k = 0; while (k < rows.length && inZone(rows[k])) k++; return k > 0 && k < rows.length && !rows.slice(k).some(inZone) ? [k] : []; };
    const J = JSON.stringify;

    // UCL groups
    await p.goto("http://localhost:" + PORT + "/index.html#h2h", { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#grpSel", { timeout: 15000 });
    const H2 = C.h2h(ds), gbad = [];
    for (let gi = 0; gi < H2.groups.length; gi++) {
      await p.selectOption("#grpSel", String(gi)); await p.waitForTimeout(100);
      const r = await read(), g = H2.groups[gi].table;
      if (!r) { gbad.push(gi + ": no table"); continue; }
      const wu = firstAfter(g, (t) => t.dest === "UCL"), we = firstAfter(g, (t) => !!t.dest);
      const wantE = J(we) === J(wu) ? [] : we;
      if (J(r.ucl) !== J(wu)) gbad.push(H2.groups[gi].name + ": UCL line " + r.ucl + " want " + wu);
      if (J(r.uel) !== J(wantE)) gbad.push(H2.groups[gi].name + ": UEL line " + r.uel + " want " + wantE);
      if (wu.length && !/^"\u25B2\s+UCL places\s+\u25B2"$/.test(r.lu)) gbad.push(gi + ": UCL label " + r.lu);
      if (wantE.length && !/^"\u25B2\s+UEL places\s+\u25B2"$/.test(r.le)) gbad.push(gi + ": UEL label " + r.le);
      if (r.off.some((o) => o > 2)) gbad.push(gi + ": a label off centre");
    }
    const pills = await p.evaluate(() => document.querySelectorAll(".view.active table.grptbl .pill").length);
    chk(pills === 0, "UCL: no UCL or UEL tags beside the names, the lines say it", String(pills));
    chk(!gbad.length, "UCL: in all " + H2.groups.length + " groups, a UCL places line under the UCL places and a UEL places line under the UEL ones, centred", gbad.slice(0, 3).join(" | "));

    // Classic: the prize line, and none on a searched table
    await p.goto("http://localhost:" + PORT + "/index.html#classic", { waitUntil: "domcontentloaded" });
    await p.waitForSelector("table.classictbl tbody tr", { timeout: 15000 });
    const cl = C.classic(ds), rc = await read(), wantC = firstAfter(cl, (r) => r.prize > 0);
    chk(rc && J(rc.prize) === J(wantC) && wantC.length && /^"\u25B2\s+Prize places\s+\u25B2"$/.test(rc.lpz) && !rc.off.some((o) => o > 2),
      "Classic: a Prize places line under the last of the " + wantC[0] + " paid places, centred", rc && J({ at: rc.prize, label: rc.lpz }));
    await p.fill("#classicSearch", "a"); await p.waitForTimeout(200);
    const rs = await read();
    chk(rs && !rs.prize.length, "Classic: no prize line on a searched table", rs && J(rs.prize));

    // MoM: every month that pays
    await p.goto("http://localhost:" + PORT + "/index.html#monthly", { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#monthSel", { timeout: 15000 });
    const months = C.monthly(ds), mbad = []; let paying = 0;
    for (const M of months) {
      await p.selectOption("#monthSel", M.key); await p.waitForTimeout(100);
      const r = await read(), want = firstAfter(M.rows, (x) => x.prize > 0);
      if (!r) { if (M.rows.length) mbad.push(M.key + ": no table"); continue; }
      if (want.length) paying++;
      if (J(r.prize) !== J(want)) mbad.push(M.key + ": line " + r.prize + " want " + want);
      if (want.length && !/^"\u25B2\s+Prize places\s+\u25B2"$/.test(r.lpz)) mbad.push(M.key + ": label " + r.lpz);
    }
    chk(!mbad.length && paying > 0, "MoM: in the " + paying + " months that pay, a Prize places line under the last paid place", mbad.slice(0, 3).join(" | "));

    // LMS heading
    await p.goto("http://localhost:" + PORT + "/index.html#lms", { waitUntil: "domcontentloaded" });
    await p.waitForSelector("table.lmstbl", { timeout: 15000 });
    const head = await p.evaluate(() => { const th = document.querySelector("table.lmstbl th.c-cl"); return th && { t: th.textContent.trim(), a: th.getAttribute("aria-label") }; });
    chk(head && head.t === "GO" && head.a === "Game On rank", "LMS: the Game On place is headed GO", J(head));
    chk(!er.length, "UCL, Classic, MoM, LMS: no JS errors", er.slice(0, 2).join(" | "));
    await c.close();
  }
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
