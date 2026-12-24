const GOENV = require("./lib/env.js");
/* Every table in the app can be read to its last row on a phone. On each tab
   and sub-page, in each view a switch on it offers, at 320px and 412px: every
   scrolling table frame ends on screen, above the tab bar; scrolled to its
   end (and the page with it), its last row is in full view; and nothing is
   wider than the phone. The Classic table once lost its frame's scrolling
   to a missing wrapper rule and nothing caught it; this would have. */
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), path = require("path");
const APP = GOENV.APP, PORT = 8828;
let fails = 0; const chk = (ok, m, x) => { console.log((ok ? "  ok   " : "  FAIL ") + m + (x ? "  " + x : "")); if (!ok) fails++; };
const T = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const srv = http.createServer((q, r) => { let u = q.url.split("?")[0]; if (u === "/") u = "/index.html";
  fs.readFile(path.join(APP, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": T[path.extname(u)] || "application/octet-stream" }); r.end(b); }); });

// [label, hash, a click to make first (a switch on the page), or null]
const VIEWS = [
  ["Classic", "classic", null], ["Classic GW", "classic", '.cweek .segb[data-week="1"]'],
  ["MoM", "monthly", null], ["LMS", "lms", null], ["Pyramid", "pyramid", null],
  ["UCL standings", "h2h", null], ["UCL matches", "h2h", '.segb[data-mode="matches"]'],
  ["Voluntary", "vol", null],
  ["Winnings", "winnings", null], ["Winnings MoM", "winnings", '[data-wtab="mom"]'], ["Winnings Pyramid", "winnings", '[data-wtab="pyramid"]'],
  ["Active", "activity", null], ["Inactive", "activity/inactive", null],
  ["Price changes", "prices", null], ["Player stats", "prices/stats", null],
  ["Gameweek returns", "stats/gw", null], ["Gameweek selections", "stats/picks", null], ["Squad values", "stats/value", null],
  ["Season", "stats/season", null], ["All time", "stats/fame", null],
  ["Transfer market", "market", null], ["Suspensions", "bans", null], ["Gameweek status", "gwstatus", null]
];

(async () => {
  await new Promise((r) => srv.listen(PORT, r));
  const b = await chromium.launch({ executablePath: GOENV.CHROME });
  for (const w of [320, 412]) {
    const c = await b.newContext({ viewport: { width: w, height: 740 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    let tables = 0; const bad = [], none = [];
    for (const [label, hash, click] of VIEWS) {
      await p.goto("http://localhost:" + PORT + "/index.html#" + hash, { waitUntil: "domcontentloaded" });
      await p.waitForTimeout(tables ? 700 : 2000);
      if (click) { const el = await p.$(click); if (!el) { bad.push(label + ": its switch is missing"); continue; } await el.click(); await p.waitForTimeout(350); }
      const r = await p.evaluate(async () => {
        const nav = document.querySelector("#navbar"); const navTop = nav && nav.getBoundingClientRect().height ? nav.getBoundingClientRect().top : innerHeight;
        // every scrolling frame, and every table that sits in the page itself
        const frames = [...document.querySelectorAll(".view.active .freeze")].filter((f) => f.getBoundingClientRect().height > 0);
        const loose = [...document.querySelectorAll(".view.active table")].filter((t) => !t.closest(".freeze") && t.getBoundingClientRect().height > 0);
        const out = [];
        for (const f of frames.concat(loose)) {
          const rows = f.querySelectorAll("tbody tr, .fx, .fxg, .inrow");
          const last = rows[rows.length - 1] || f.lastElementChild;
          if (!last) continue;
          if (f.tagName === "TABLE") {
            // in the page: scrolling the page brings its last row into view; a
            // table in a sideways-scrolling box may run wider, the page may not
            last.scrollIntoView({ block: "end" }); await new Promise((x) => setTimeout(x, 60));
            // then on, so the row clears the tab bar, as far as the page goes
            window.scrollBy(0, last.getBoundingClientRect().bottom - navTop + 4); await new Promise((x) => setTimeout(x, 80));
            const lr = last.getBoundingClientRect();
            out.push({ frameEnds: true, lastIn: lr.bottom <= navTop + 1 && lr.top >= 0, scrolls: false, fb: 0, lb: Math.round(lr.bottom), nav: Math.round(navTop), rows: rows.length });
            window.scrollTo(0, 0); continue;
          }
          f.scrollTop = f.scrollHeight;
          window.scrollTo(0, document.documentElement.scrollHeight);
          await new Promise((x) => setTimeout(x, 120));
          const fr = f.getBoundingClientRect(), lr = last.getBoundingClientRect();
          const scrolls = getComputedStyle(f).overflowY !== "visible" && f.scrollHeight > f.clientHeight + 2;
          out.push({ frameEnds: fr.bottom <= navTop + 1 || !scrolls, lastIn: lr.bottom <= Math.min(fr.bottom, navTop) + 1 && lr.top >= 0,
            scrolls, fb: Math.round(fr.bottom), lb: Math.round(lr.bottom), nav: Math.round(navTop), rows: rows.length });
          f.scrollTop = 0; window.scrollTo(0, 0);
        }
        return { frames: out, wide: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      if (!r.frames.length) { none.push(label); continue; }
      r.frames.forEach((f, i) => {
        tables++;
        const tag = label + (r.frames.length > 1 ? " #" + (i + 1) : "");
        if (!f.frameEnds) bad.push(tag + ": the table's frame runs past the screen (" + f.fb + " > " + f.nav + ")");
        if (!f.lastIn) bad.push(tag + ": its last row cannot be scrolled into view (" + f.lb + ")");
      });
      if (r.wide) bad.push(label + ": wider than the phone");
    }
    chk(!bad.length && tables > 0, w + "px: " + tables + " tables and frames across " + (VIEWS.length - none.length) + " views, each read to its last row on screen", bad.slice(0, 4).join(" | "));
    if (none.length) console.log("    (no table on: " + none.join(", ") + ")");
    chk(!er.length, w + "px: no JS errors", er.slice(0, 2).join(" | "));
    await c.close();
  }
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
