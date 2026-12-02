const GOENV = require("./lib/env.js");
/* A profile's Form chart, a whole season long. Each gameweek keeps a column
   wide enough for its number, its points and its place; past what the card
   holds the chart scrolls sideways and opens on the latest week. Every
   gameweek is numbered, every week's points and place are printed and are
   the app's own, no two labels sit on each other, nothing is wider than the
   phone, and switching a series off and on keeps the place it was scrolled
   to. The same holds for two managers side by side on the compare page,
   whose weeks carry two bars, two numbers and two places each. */
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), path = require("path");
const APP = GOENV.APP, PORT = 8819;
const H = require(path.join(APP, "tests/audit/harness.js")).loadCompute();
const K = H.C, ds = H.ds;
let fails = 0; const chk = (ok, m, x) => { console.log((ok ? "  ok   " : "  FAIL ") + m + (x ? "  " + x : "")); if (!ok) fails++; };
const J = JSON.stringify;
const ord = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const T = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const srv = http.createServer((q, r) => { let u = q.url.split("?")[0]; if (u === "/") u = "/index.html";
  fs.readFile(path.join(APP, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": T[path.extname(u)] || "application/octet-stream" }); r.end(b); }); });
(async () => {
  await new Promise((r) => srv.listen(PORT, r));
  const b = await chromium.launch({ executablePath: GOENV.CHROME });
  const who = ds.managers.slice(0, 8).map((m) => m.id);
  for (const w of [320, 412]) {
    const c = await b.newContext({ viewport: { width: w, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    let first = true;
    for (const id of who) {
      const fm = K.form(ds, id);
      if (fm.length < 2) continue;
      await p.goto("http://localhost:" + PORT + "/index.html#profile/" + id, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(first ? 2200 : 700);
      const g = await p.evaluate(() => {
        const sc = document.querySelector("#formBox .fscroll"), svg = sc && sc.querySelector("svg");
        if (!svg) return null;
        const box = (e) => e.getBBox();
        const labs = [...svg.querySelectorAll(".dlP, .dlR")].map(box);
        let overlap = 0;
        for (let i = 0; i < labs.length; i++) for (let j = i + 1; j < labs.length; j++) {
          const a = labs[i], c = labs[j];
          if (a.x < c.x + c.width - 1 && c.x < a.x + a.width - 1 && a.y < c.y + c.height - 2 && c.y < a.y + a.height - 2) overlap++;
        }
        return { wide: sc.classList.contains("wide"), atEnd: Math.abs(sc.scrollLeft + sc.clientWidth - sc.scrollWidth) <= 2, scrolls: sc.scrollWidth > sc.clientWidth + 1,
          gws: [...svg.querySelectorAll(".axG")].map((t) => t.textContent.replace(/^GW/, "")),
          pts: [...svg.querySelectorAll(".dlP")].map((t) => t.textContent), ranks: [...svg.querySelectorAll(".dlR")].map((t) => t.textContent),
          overlap, pageWide: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      const wantGw = fm.map((x) => String(x.gw)), wantP = fm.map((x) => Number(x.p).toLocaleString("en-US")), wantR = fm.filter((x) => x.r).map((x) => ord(x.r));
      const wide = 268 / (fm.length - 1) < 34;
      chk(g && g.wide === wide && (!wide || (g.scrolls && g.atEnd)), w + "px #" + id + ": " + fm.length + " weeks: " + (wide ? "scrolls, opening on the latest" : "fits the card"), J(g && { wide: g.wide, atEnd: g.atEnd }));
      chk(g && J(g.gws) === J(wantGw), w + "px #" + id + ": every gameweek numbered, in order", g && g.gws.join(","));
      chk(g && J(g.pts) === J(wantP) && J(g.ranks) === J(wantR), w + "px #" + id + ": every week's points and place printed, the app's own", g && J({ p: g.pts.length, r: g.ranks.length }));
      chk(g && g.overlap === 0 && !g.pageWide, w + "px #" + id + ": no label on another, nothing wider than the phone", g && J({ overlap: g.overlap, pageWide: g.pageWide }));
      if (first && g && g.wide) {
        await p.evaluate(() => { document.querySelector("#formBox .fscroll").scrollLeft = 40; });
        await p.click('#formBox button[data-series="r"]'); await p.waitForTimeout(250);
        const k1 = await p.evaluate(() => ({ sl: Math.round(document.querySelector("#formBox .fscroll").scrollLeft), r: document.querySelectorAll("#formBox .dlR").length }));
        await p.click('#formBox button[data-series="r"]'); await p.waitForTimeout(250);
        const k2 = await p.evaluate(() => ({ sl: Math.round(document.querySelector("#formBox .fscroll").scrollLeft), r: document.querySelectorAll("#formBox .dlR").length }));
        chk(k1.sl === 40 && k1.r === 0 && k2.sl === 40 && k2.r === wantR.length, w + "px: switching position off and on keeps the place it was scrolled to", J({ k1, k2 }));
      }
      first = false;
    }
    chk(!er.length, w + "px: no JS errors", er.slice(0, 2).join(" | "));
    await c.close();

    // ---- compare: the reader against three others, head to head ----
    const me = who[0];
    const cc = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await cc.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    await cc.addInitScript((id) => { try { localStorage.setItem("go12.me", String(id)); } catch (e) {} }, me);
    const q = await cc.newPage(); const qer = []; q.on("pageerror", (e) => qer.push(e.message));
    let firstC = true;
    for (const id of who.slice(1, 4)) {
      const fa = K.form(ds, me), fb = K.form(ds, id);
      if (fa.length < 2 || fb.length < 2) continue;
      await q.goto("http://localhost:" + PORT + "/index.html#profile/" + id, { waitUntil: "domcontentloaded" }); await q.waitForTimeout(firstC ? 2200 : 900);
      const btn = await q.$("text=/Head to head|Compare/i");
      chk(!!btn, w + "px #" + id + ": head to head opens from the profile");
      if (!btn) continue;
      await btn.click(); await q.waitForTimeout(1500);
      const g = await q.evaluate(() => {
        const sc = document.querySelector("#cmpForm .fscroll"), svg = sc && sc.querySelector("svg");
        if (!svg) return null;
        const labs = [...svg.querySelectorAll(".dlW, .dlR")].map((e) => e.getBBox());
        let overlap = 0;
        for (let i = 0; i < labs.length; i++) for (let j = i + 1; j < labs.length; j++) {
          const a = labs[i], c = labs[j];
          if (a.x < c.x + c.width - 1 && c.x < a.x + a.width - 1 && a.y < c.y + c.height - 2 && c.y < a.y + a.height - 2) overlap++;
        }
        const t = (sel) => [...svg.querySelectorAll(sel)].map((e) => e.textContent);
        return { wide: sc.classList.contains("wide"), atEnd: Math.abs(sc.scrollLeft + sc.clientWidth - sc.scrollWidth) <= 2, scrolls: sc.scrollWidth > sc.clientWidth + 1,
          gws: t(".axG").map((x) => x.replace(/^GW/, "")), pa: t(".dlW.a"), pb: t(".dlW.b"), ra: t(".dlR.a"), rb: t(".dlR.b"),
          overlap, pageWide: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      const gwsAll = [...new Set(fa.map((x) => x.gw).concat(fb.map((x) => x.gw)))].sort((x, y) => x - y);
      const P = (f) => f.map((x) => Number(x.p).toLocaleString("en-US")), R = (f) => f.filter((x) => x.r).map((x) => ord(x.r));
      const wide = 268 / (gwsAll.length - 1) < 50;
      chk(g && g.wide === wide && (!wide || (g.scrolls && g.atEnd)), w + "px vs #" + id + ": " + gwsAll.length + " weeks: " + (wide ? "scrolls, opening on the latest" : "fits the card"), J(g && { wide: g.wide, atEnd: g.atEnd }));
      chk(g && J(g.gws) === J(gwsAll.map(String)), w + "px vs #" + id + ": every gameweek numbered, in order", g && g.gws.join(","));
      chk(g && J(g.pa) === J(P(fa)) && J(g.pb) === J(P(fb)), w + "px vs #" + id + ": both managers' points every week, the app's own", g && J({ a: g.pa.length, b: g.pb.length }));
      chk(g && J(g.ra) === J(R(fa)) && J(g.rb) === J(R(fb)), w + "px vs #" + id + ": both managers' places every week, the app's own", g && J({ a: g.ra.length, b: g.rb.length }));
      chk(g && g.overlap === 0 && !g.pageWide, w + "px vs #" + id + ": no label on another, nothing wider than the phone", g && J({ overlap: g.overlap, pageWide: g.pageWide }));
      if (firstC && g && g.wide) {
        const sl = () => q.evaluate(() => { const sc = document.querySelector("#cmpForm .fscroll"); return { sl: Math.round(sc.scrollLeft), b: sc.querySelectorAll(".dlW.b").length }; });
        await q.evaluate(() => { document.querySelector("#cmpForm .fscroll").scrollLeft = 50; });
        await q.click('#cmpForm button[data-side="b"]'); await q.waitForTimeout(300);
        const k1 = await sl();
        await q.click('#cmpForm button[data-side="b"]'); await q.waitForTimeout(300);
        const k2 = await sl();
        chk(k1.sl === 50 && k1.b === 0 && k2.sl === 50 && k2.b === fb.length, w + "px: switching a manager off and on keeps the place it was scrolled to", J({ k1, k2 }));
      }
      firstC = false;
    }
    chk(!qer.length, w + "px compare: no JS errors", qer.slice(0, 2).join(" | "));
    await cc.close();
  }
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
