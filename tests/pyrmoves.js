const GOENV = require("./lib/env.js");
/* The Pyramid between mini-seasons. Promotion and relegation (top 5 of each
   division up, bottom 5 down, none above Elite or below Conference) read off
   the rosters the Pyramid builds, every manager once; the Pyramid page lines
   up a mini-season not yet started once the one before it is final, and opens
   on it; Winnings has a Pyramid section, each finished mini-season's prizes
   and who went up and down in every division, the same people both pages
   name. Nothing wider than the phone, no errors. */
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), path = require("path");
const APP = GOENV.APP, PORT = 8818;
const H = require(path.join(APP, "tests/audit/harness.js")).loadCompute();
const K = H.C, ds = H.ds, P = K.pyramid(ds), cfg = H.cfg;
let fails = 0; const chk = (ok, m, x) => { console.log((ok ? "  ok   " : "  FAIL ") + m + (x ? "  " + x : "")); if (!ok) fails++; };
const J = JSON.stringify;
const pc = (cfg && cfg.pyramid) || { promoteCount: 5, relegateCount: 5 };
const order = P.divisions.map((d) => d.key);

// ---- the calculation ----------------------------------------------------
chk(K.pyramidMoves(ds, 0) === null && K.pyramidMoves(ds, 9) === null, "no moves into the first mini-season, or one that does not exist");
P.seasons.forEach((se, si) => {
  if (!si) return;
  const M = K.pyramidMoves(ds, si), prev = P.seasons[si - 1];
  const ids = []; M.divisions.forEach((d) => d.rows.forEach((r) => ids.push(+r.id)));
  const roster = []; Object.keys(P.rosters[se.key]).forEach((k) => P.rosters[se.key][k].forEach((id) => roster.push(+id)));
  chk(ids.length === roster.length && new Set(ids).size === ids.length && M.final === prev.complete,
      se.name + ": every manager in its divisions once, settled only when " + prev.name + " is finished", J({ n: ids.length, final: M.final }));
  const was = {}; prev.divisions.forEach((d) => d.rows.forEach((r) => (was[r.id] = { at: order.indexOf(d.key), pos: r.pos, n: d.rows.length })));
  let bad = [];
  M.divisions.forEach((d, di) => d.rows.forEach((r) => {
    const w = was[r.id], want = !w ? "new" : w.at > di ? "up" : w.at < di ? "down" : "stay";
    if (r.came !== want) bad.push([r.id, r.came, want]);
  }));
  chk(!bad.length, se.name + ": up, down, stayed or new is where each manager was against where he is now", J(bad.slice(0, 3)));
  if (prev.complete) {
    const per = M.divisions.map((d, di) => [d.up.length, d.down.length]);
    chk(per.every((x, di) => x[0] === (di < order.length - 1 ? pc.promoteCount : 0) && x[1] === (di > 0 ? pc.relegateCount : 0)),
        se.name + ": " + pc.promoteCount + " up into each division but the bottom, " + pc.relegateCount + " down into each but the top", J(per));
    const okUp = M.divisions.every((d) => d.up.every((r) => r.was.pos <= pc.promoteCount));
    const okDown = M.divisions.every((d) => d.down.every((r) => r.was.pos > was[r.id].n - pc.relegateCount));
    chk(okUp && okDown, se.name + ": those who went up finished in their division's top " + pc.promoteCount + ", those who went down in its bottom " + pc.relegateCount);
  }
});

const T = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const srv = http.createServer((q, r) => { let u = q.url.split("?")[0]; if (u === "/") u = "/index.html";
  fs.readFile(path.join(APP, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": T[path.extname(u)] || "application/octet-stream" }); r.end(b); }); });

(async () => {
  await new Promise((r) => srv.listen(PORT, r));
  const b = await chromium.launch({ executablePath: GOENV.CHROME });
  const me = ds.managers[0].id;
  // the season the page should open on, and the line-up it should draw
  const act = P.seasons.filter((s) => s.played > 0), at = act.length ? P.seasons.indexOf(act[act.length - 1]) : 0;
  const between = P.seasons[at].complete && P.seasons[at + 1] && !P.seasons[at + 1].played;
  const upcoming = between ? P.seasons[at + 1] : null, Mup = between ? K.pyramidMoves(ds, at + 1) : null;
  const done = P.seasons.filter((s) => s.complete);
  for (const w of [320, 412]) {
    const c = await b.newContext({ viewport: { width: w, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route((u) => !/localhost/.test(u.toString()), (r) => r.abort());
    await c.addInitScript((id) => { try { localStorage.setItem("go12.me", String(id)); } catch (e) {} }, me);
    const p = await c.newPage(); const er = []; p.on("pageerror", (e) => er.push(e.message));
    await p.goto("http://localhost:" + PORT + "/index.html#pyramid", { waitUntil: "domcontentloaded" }); await p.waitForTimeout(2500);
    const opened = await p.evaluate(() => document.querySelector("#pyrSeason").value);
    chk(opened === (between ? upcoming.key : P_KEY(P, at)), w + "px: the Pyramid opens on " + (between ? "the next mini-season's divisions, once they are final" : "the mini-season being played"), opened);
    if (between) {
      for (const d of Mup.divisions) {
        await p.selectOption("#pyrDiv", d.key); await p.waitForTimeout(250);
        const got = await p.evaluate(() => ({ ids: [...document.querySelectorAll("table.pyline tbody td.name")].map((x) => +x.getAttribute("data-entry")),
          came: [...document.querySelectorAll("table.pyline tbody tr")].map((x) => x.classList.contains("came-up") ? "up" : x.classList.contains("came-down") ? "down" : "stay"),
          lead: (document.querySelector(".pylead") || {}).textContent || "", wide: document.documentElement.scrollWidth > innerWidth + 1,
          points: !!document.querySelector("table.pyline .prize") }));
        chk(J(got.ids) === J(d.rows.map((r) => +r.id)) && J(got.came) === J(d.rows.map((r) => (r.came === "new" ? "stay" : r.came))) &&
            got.lead.indexOf("Starts GW") === 0 && !got.wide && !got.points,
            w + "px: " + upcoming.name + " " + d.name + ": its " + d.rows.length + " managers, arrivals first and marked, no points or prizes yet", J({ lead: got.lead.slice(0, 60), wide: got.wide }));
      }
    }
    await p.goto("http://localhost:" + PORT + "/index.html#winnings", { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1500);
    chk(await p.evaluate(() => JSON.stringify([...document.querySelectorAll("#winTab button")].map((x) => x.textContent + (x.classList.contains("on") ? "*" : "")))) === J(["Everyone*", "MoM", "Pyramid"]),
        w + "px: Winnings opens on Everyone, with a Pyramid section beside it");
    await p.click('[data-wtab="pyramid"]'); await p.waitForTimeout(500);
    if (!done.length) {
      chk(await p.evaluate(() => /No mini-season has finished yet/.test(document.querySelector('section.view.active').textContent)), w + "px: no mini-season finished: it says so");
    } else {
      const SEA = done[done.length - 1], si = P.seasons.indexOf(SEA), M = K.pyramidMoves(ds, si + 1);
      const got = await p.evaluate(() => [...document.querySelectorAll("section.view.active table.pwtbl")].map((t) => {
        const out = { prize: [], up: [], down: [], xp: {} }; let at = null;
        [...t.querySelectorAll("tr")].forEach((tr) => {
          if (tr.classList.contains("pwsub")) { const x = tr.textContent; at = /Prizes/.test(x) ? "prize" : /Promoted/.test(x) ? "up" : "down"; return; }
          const id = +tr.getAttribute("data-entry"); out[at].push(id);
          const pz = tr.querySelector(".prize"); if (pz) out.xp[id] = (out.xp[id] || 0) + 1;
        });
        return out;
      }));
      const want = SEA.divisions.map((d, di) => {
        const up = M && di > 0 ? M.divisions[di - 1].up.filter((r) => r.was.div === d.key).map((r) => +r.id) : [];
        const won = d.rows.filter((r) => r.prize > 0).map((r) => +r.id);
        const xp = {}; won.forEach((id) => (xp[id] = 1));
        return { prize: won.filter((id) => up.indexOf(id) === -1), up,
          down: M && di < SEA.divisions.length - 1 ? M.divisions[di + 1].down.filter((r) => r.was.div === d.key).map((r) => +r.id) : [], xp };
      });
      const sortXp = (g) => Object.assign({}, g, { xp: Object.keys(g.xp).sort().map((k) => k + ":" + g.xp[k]) });
      chk(J(got.map(sortXp)) === J(want.map(sortXp)), w + "px: " + SEA.name + ", every division: who went up (with any XP they won) and who went down, the same people the Pyramid page lines up; a Prizes list only for winners nobody promoted",
          J(got.map((g) => [g.prize.length, g.up.length, g.down.length])));
      const named = got.map((g) => g.prize.concat(g.up, g.down));
      chk(named.every((ids) => new Set(ids).size === ids.length) && got.every((g) => Object.values(g.xp).every((n) => n === 1)),
          w + "px: nobody is named twice in a division, and each XP once");
      chk(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), w + "px: nothing wider than the phone");
      await p.click("section.view.active table.pwtbl tbody tr[data-entry]"); await p.waitForTimeout(600);
      chk(await p.evaluate(() => /^#profile\//.test(location.hash)), w + "px: a manager there opens his profile", await p.evaluate(() => location.hash));
      await p.goBack(); await p.waitForTimeout(600);
    }
    chk(!er.length, w + "px: no JS errors", er.slice(0, 2).join(" | "));
    await c.close();
  }
  await b.close(); srv.close();
  console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
  process.exit(fails ? 1 : 0);
})();
function P_KEY(P, at) { return P.seasons[at].key; }
