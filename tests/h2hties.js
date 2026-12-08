const GOENV = require("./lib/env.js");
/* A UCL group table takes its places from FPL: by points, then points scored,
   and two level on both share a place, as they do on FPL. The table counts
   real managers only (FPL's "AVERAGE" row is not one), the UCL/UEL tag goes
   with the place, and in a finished group everyone in first is its winner.
   Checked on the league as it stands and on a group built to tie at the line. */
const fs = require("fs"), vm = require("vm");
const APP = GOENV.APP;
function load() {
  const s = { window: {}, console,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: { documentElement: { setAttribute() {} } } };
  vm.createContext(s);
  vm.runInContext(fs.readFileSync(APP + "/config.js", "utf8"), s);
  s.window.GO_STORE = { config: () => s.window.GO_DEFAULT_CONFIG, overrides: () => ({}) };
  vm.runInContext(fs.readFileSync(APP + "/compute.js", "utf8"), s);
  return { C: s.window.GO_COMPUTE, CFG: s.window.GO_DEFAULT_CONFIG };
}
let fails = 0;
const chk = (n, ok, d) => { console.log((ok ? "  ok   " : "  FAIL ") + n + (d ? "  " + d : "")); if (!ok) fails++; };
const { C, CFG } = load();
const q = CFG.h2h.qualify, dest = (p) => p <= q.uclPerGroup ? "UCL" : p <= q.uclPerGroup + q.uelPerGroup ? "UEL" : "";

// ---- the league as it stands: every place is FPL's, among real managers ----
{
  const ds = JSON.parse(fs.readFileSync(APP + "/data.json", "utf8")).dataset;
  const h = C.h2h(ds);
  let rows = 0, wrong = [];
  h.groups.forEach((g, gi) => {
    const res = ((ds.h2h[CFG.h2hGroupLeagueIds[gi]] || {}).results || []).filter((r) => r.entry);
    g.table.forEach((t) => {
      rows++;
      const r = res.find((x) => x.entry === t.id);
      const want = res.filter((o) => o.total > r.total || (o.total === r.total && o.points_for > r.points_for)).length + 1;
      if (t.pos !== want || t.dest !== dest(want)) wrong.push(g.name + " " + t.name + " " + t.pos + "/" + t.dest + " want " + want + "/" + dest(want));
    });
    for (let i = 1; i < g.table.length; i++) if (g.table[i].pos < g.table[i - 1].pos) wrong.push(g.name + " out of order at " + i);
  });
  chk("live league: " + rows + " rows, every place and tag as FPL ranks them", rows > 0 && !wrong.length, wrong.slice(0, 3).join(" | "));
}

// ---- a group built to tie: level at the UEL line and level at the top ----
{
  const ds = JSON.parse(fs.readFileSync(APP + "/data.json", "utf8")).dataset;
  const lid = CFG.h2hGroupLeagueIds[0];
  const mk = (id, total, pf) => ({ entry: id, entry_name: "T" + id, player_name: "P" + id, total, points_for: pf,
    matches_won: Math.floor(total / 3), matches_drawn: total % 3, matches_lost: 0 });
  ds.h2h = Object.assign({}, ds.h2h);
  ds.h2h[lid] = { league: { name: "UCL Group A (Game On R1)" }, results: [
    mk(1, 30, 900), mk(2, 30, 900),           // joint first
    mk(3, 27, 880), mk(4, 24, 870), mk(5, 24, 870), // 3rd, joint 4th on the UEL line
    { entry: null, entry_name: "AVERAGE", player_name: "", total: 24, points_for: 860, matches_won: 8, matches_drawn: 0, matches_lost: 6 },
    mk(6, 21, 850), mk(7, 21, 840) ] };
  const t = C.h2h(ds).groups[0].table;
  const got = t.map((x) => x.id + ":" + x.pos + (x.dest ? x.dest : "")).join(" ");
  chk("joint first share 1st and the UCL", t[0].pos === 1 && t[1].pos === 1 && t[0].dest === "UCL" && t[1].dest === "UCL", got);
  chk("third is 3rd, not 4th", t[2].pos === 3 && t[2].dest === "UEL", got);
  chk("level at the UEL line: both 4th, both in the UEL spot", t[3].pos === 4 && t[4].pos === 4 && t[3].dest === "UEL" && t[4].dest === "UEL", got);
  chk("AVERAGE is not a row and takes no place: next real manager is 6th", t.length === 7 && t[5].pos === 6 && t[6].pos === 7 && !t[5].dest, got);
  const prof = C.managerProfile(ds, 5);
  chk("the profile reads the same place and tag", prof.h2h && prof.h2h.pos === 4 && prof.h2h.dest === "UEL", JSON.stringify(prof.h2h));
}

console.log(fails ? "\nFAILS: " + fails : "\nALL OK");
process.exit(fails ? 1 : 0);
