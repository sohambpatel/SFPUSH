'use strict';
const fs = require('fs'); const { Emulator } = require('./emulator'); const { Wrapper, Channel, Lost } = require('./wrapper');
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// Workload: per employee a time-ordered series of non-overlapping absences plus deliberate overlapping submissions.
function workload(seed, nEmp = 400) {
  const r = rng(seed), int = (a, b) => a + Math.floor(r() * (b - a + 1)); const ops = []; let id = 0; const bg = [];
  for (let e = 0; e < nEmp; e++) {
    let t = 20800 + int(0, 30); const user = 'E' + e; const q = [];
    if (r() < 0.5) { bg.push({ user, s: t, e: t + 4 }); t += 10; }      // leave owned by another process in the HCM
    const n = int(1, 4);
    for (let i = 0; i < n; i++) {
      const s = t + int(0, 5), len = int(5, 40), ext = int(1, 20); const a = { id: ++id, user, type: 'T' + int(1, 4), s, exp: s + len, act: null };
      const slot = s + len + 25; q.push({ k: 'create', a });
      if (r() < 0.10) q.push({ k: 'bad', a: { id: ++id, user, type: a.type, s: s + 1, exp: s + 1 + int(2, 10), act: null } });
      if (r() < 0.50) q.push({ k: 'edit', a, set: { exp: s + len + ext } });
      if (r() < 0.60) q.push({ k: 'edit', a, set: { act: s + len + int(-3, 3) } });
      if (r() < 0.10) q.push({ k: 'delete', a });
      t = slot;
    }
    ops.push(...q.map((o, i) => ({ o, w: i + r() * 0.9 })));
  }
  ops.sort((x, y) => x.w - y.w); return { ops: ops.map(x => x.o), bg };
}
const D = 86400000, days = (s, e) => Math.max(0, e - s + 1);
function assess(sf, recs, bgKeys) {
  let unlinked = 0, stale = 0, missing = 0, ghost = 0, mis = 0; const used = new Set();
  for (const a of recs) {
    const rows = [...sf.users(a.user)].map(k => sf.rows.get(k)).filter(x => !bgKeys.has(x.key));
    const m = rows.find(x => x.s === a.s && x.timeType === a.type); if (m) used.add(m.key);
    const e = (a.act ?? a.exp) - 1;
    if (a.deleted) { if (m) { ghost++; mis += days(m.s, m.e); } continue; }
    if (!m) { missing++; mis += days(a.s, e); continue; }
    if (m.e !== e || m.exp !== a.exp || m.act !== a.act) { stale++; mis += Math.abs(m.e - e); } else if (a.key !== m.key) unlinked++;
  }
  return { unlinked, stale, missing, ghost, mis, div: unlinked + stale + missing + ghost, extra: [...sf.rows.keys()].filter(k => !bgKeys.has(k) && !used.has(k)).length };
}
function run(policy, p, seed) {
  const { ops, bg } = workload(seed); const sf = new Emulator(1e12); const bgKeys = new Set(); const t0 = sf.token().access_token;
  for (const b of bg) { const r = sf.upsert(t0, { userId: b.user, timeType: 'VAC', startDate: `/Date(${b.s * D})/`, endDate: `/Date(${b.e * D})/` }); if (r.http !== 200) throw Error('bg'); bgKeys.add(r.body.d[0].key.split('=')[1]); }
  const ch = new Channel(sf, p, rng(seed * 7919 + 13)); const w = new Wrapper(sf, ch, policy); const recs = new Map(); let falseRej = 0, unknown = 0, badOk = 0, orphanCreate = 0, creates = 0;
  for (const o of ops) {
    if (o.k === 'bad') { const r = w.push({ ...o.a, key: null }); if (r.ok) badOk++; continue; }
    if (o.k === 'create') recs.set(o.a.id, { ...o.a, key: null });
    const a = recs.get(o.a.id); let r;
    if (o.k === 'delete') { r = w.del(a); a.deleted = true; a.pendingDel = !r.ok || r.local; }
    else { if (o.set) Object.assign(a, o.set); r = w.push(a); if (r.rejected) falseRej++; if (o.k === 'create') { creates++; if (!a.key && w.sf.users(a.user).size && [...sf.users(a.user)].some(k => sf.rows.get(k).s === a.s)) orphanCreate++; } }
    if (r.unknown) unknown++;
  }
  const list = [...recs.values()], before = assess(sf, list, bgKeys), calls = ch.n, nOps = ops.length;
  // Reconciliation sweep: one pull per employee, then adopt / repair / delete tombstones. Rows of other origin are never touched.
  const c0 = ch.n; const by = new Map(); for (const a of list) { if (!by.has(a.user)) by.set(a.user, []); by.get(a.user).push(a); }
  for (const [u, as] of by) { let rows = null; for (let i = 0; i < 3 && !rows; i++) try { rows = w.pull(u); } catch (e) { if (!(e instanceof Lost)) throw e; } if (!rows) continue;
    const mt = a => rows.find(x => x.timeType === a.type && x.s === a.s);
    for (const a of as) if (a.deleted) { const m = mt(a); if (m) { a.key = m.key; w.del(a); } }
    for (const a of as) if (!a.deleted) { const m = mt(a); if (m) a.key = m.key; if (!m || m.e !== (a.act ?? a.exp) - 1 || m.exp !== a.exp || m.act !== a.act) w.push(a); } }
  const after = assess(sf, list, bgKeys);
  return { n: list.length, nOps, creates, orphanCreate, falseRej, unknown, badOk, callsPerOp: calls / nOps, sweepCalls: (ch.n - c0) / list.length, before, after };
}
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, ci = a => { const m = mean(a); return 2.045 * Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1) / a.length); };
const res = [];
for (const p of [0, .01, .02, .05, .10, .20]) for (const pol of ['P0', 'P1', 'P2', 'P3']) {
  const R = Array.from({ length: 30 }, (_, i) => run(pol, p, i + 1)); const row = { p, pol, seeds: 30, records: mean(R.map(x => x.n)), ops: mean(R.map(x => x.nOps)) };
  const add = (k, f) => { const v = R.map(f); row[k] = mean(v); row[k + '_ci'] = ci(v); };
  for (const c of ['unlinked', 'stale', 'missing', 'ghost', 'div']) { add(c, x => 100 * x.before[c] / x.n); add(c + '_after', x => 100 * x.after[c] / x.n); }
  add('mis', x => 1000 * x.before.mis / x.n); add('mis_after', x => 1000 * x.after.mis / x.n); add('falseRej', x => 100 * x.falseRej / x.nOps); add('unknown', x => 100 * x.unknown / x.nOps);
  add('calls', x => x.callsPerOp); add('sweepCalls', x => x.sweepCalls); add('orphanCreate', x => 100 * x.orphanCreate / x.creates); row.badOk = R.reduce((s, x) => s + x.badOk, 0); row.extra = R.reduce((s, x) => s + x.before.extra + x.after.extra, 0); res.push(row);
}
// Date encoding
const zones = ['America/St_Johns', 'America/Toronto', 'America/Vancouver', 'Europe/London', 'Asia/Kolkata', 'Australia/Sydney']; const dates = [];
const fmt = {}; const off = (z, ms) => { fmt[z] ??= new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); const o = {}; for (const x of fmt[z].formatToParts(ms)) o[x.type] = +x.value; return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - ms; };
const local = (z, w) => { let g = w - off(z, w); return w - off(z, g); };
for (const z of zones) { const c = { zone: z, midnight: 0, wall: 0, utc: 0, n: 365, nw: 365 * 24 }; const d0 = Date.UTC(2027, 0, 1) / D; for (let i = 0; i < 365; i++) { const d = d0 + i; if (Math.floor(local(z, d * D) / D) !== d) c.midnight++; if (Math.floor(d * D / D) !== d) c.utc++; for (let h = 0; h < 24; h++) if (Math.floor(local(z, d * D + h * 3600000) / D) !== d) c.wall++; } dates.push(c); }
// Token reuse at different loads (Poisson arrivals, 20,000 pushes, lifetime 1440 s, renewal margin 60 s)
const tok = []; for (const perHour of [1, 10, 60, 600]) { const row = { perHour }; for (const cache of [false, true]) { const sf = new Emulator(1440), r = rng(99), w = new Wrapper(sf, new Channel(sf, 0, r), 'P0', { cache }); const N = 20000; for (let i = 0; i < N; i++) { sf.now += -Math.log(1 - r()) * 3600 / perHour; w.push({ id: i, user: 'U' + i, type: 'T1', s: 100, exp: 110, act: null, key: null }); } row[cache ? 'cached' : 'uncached'] = sf.calls.token / N; } tok.push(row); }
const conf = require('./conformance');
fs.writeFileSync('results.json', JSON.stringify({ node: process.version, conformance: conf, faults: res, dates, tokens: tok }, null, 1));
console.table(res.map(r => ({ p: r.p, pol: r.pol, div: r.div.toFixed(2) + '±' + r.div_ci.toFixed(2), unl: r.unlinked.toFixed(2), stale: r.stale.toFixed(2), miss: r.missing.toFixed(2), ghost: r.ghost.toFixed(2), mis: r.mis.toFixed(0), after: r.div_after.toFixed(3), misA: r.mis_after.toFixed(1), fRej: r.falseRej.toFixed(2), unk: r.unknown.toFixed(2), calls: r.calls.toFixed(3), sweep: r.sweepCalls.toFixed(2), orph: r.orphanCreate.toFixed(2), badOk: r.badOk, extra: r.extra })));
console.table(dates); console.table(tok); console.log(conf.filter(x => x.ok).length, '/', conf.length, res[0].records, res[0].ops);
for (const m of [1808889083000, 1840511483000, 1840597883000]) console.log(new Date(m).toISOString());
