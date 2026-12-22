const GOENV = require("./lib/env.js");
/* LMS: the elimination line. In every week the table can show, the first
   safe row under the block of those out carries the line, and only that row;
   the rows above it are exactly the ones out that week; no line in a week
   where nobody went out; the label is drawn and is not matched by a search;
   and it holds with your own row on either side of it. */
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
        return { n: rows.length, cuts, red, label: lbl ? getComputedStyle(lbl, "::before").content : null,
          ids: rows.map((tr) => +tr.querySelector("[data-entry]").getAttribute("data-entry")) };
      });
      const nRed = r.red.filter(Boolean).length;
      if (!nRed || nRed === r.n) { none++; if (r.cuts.length) bad.push(v + ": a line with nobody on one side"); continue; }
      seen++;
      if (r.cuts.length !== 1) { bad.push(v + ": " + r.cuts.length + " lines"); continue; }
      const k = r.cuts[0];
      if (k !== nRed || !r.red.slice(0, k).every(Boolean) || r.red.slice(k).some(Boolean)) bad.push(v + ": line at row " + k + " with " + nRed + " out");
      if (r.label !== '"Elimination line"') bad.push(v + ": label " + r.label);
    }
    chk(!bad.length && seen > 0, who + ": in " + seen + " weeks with managers out, one line, right under them, labelled; " + none + " weeks without", bad.slice(0, 3).join(" | "));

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
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
