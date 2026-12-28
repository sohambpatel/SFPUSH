'use strict';
// Behavioural emulator of the EmployeeTime contract (upsert / delete / read) behind a pass-through gateway.
// Rules come from the integration specification and public SAP KBAs 2836870 and 2991465. It is NOT SAP software.
const DAY = 86400000;
const toMs = s => { const m = /^\/Date\((-?\d+)\)\/$/.exec(s || ''); return m ? Number(m[1]) : null; };
const dayOf = ms => Math.floor(ms / DAY);            // receiver truncates to the UTC calendar day
class Emulator {
  constructor(tokenTtl = 1440) { this.rows = new Map(); this.byUser = new Map(); this.seq = 0; this.tokens = new Map(); this.ttl = tokenTtl; this.now = 0; this.calls = { token: 0, upsert: 0, delete: 0, read: 0 }; }
  token() { this.calls.token++; const t = 'tok' + (++this.seq); this.tokens.set(t, this.now + this.ttl); return { access_token: t, token_type: 'Bearer', expires_in: this.ttl }; }
  auth(t) { const e = this.tokens.get(t); return e !== undefined && e > this.now; }
  users(u) { if (!this.byUser.has(u)) this.byUser.set(u, new Set()); return this.byUser.get(u); }
  err(key, message) { return { http: 400, body: { d: [{ key: `EmployeeTime/externalCode=${key || ''}`, status: 'ERROR', editStatus: 'FAILED', message, index: 0, httpCode: 400 }] } }; }
  upsert(token, p) {
    this.calls.upsert++;
    if (!this.auth(token)) return { http: 401, body: {} };
    for (const f of ['userId', 'timeType', 'startDate', 'endDate']) if (!p[f]) return this.err(p.externalCode, `Required field [${f}] is missing`);
    const s = dayOf(toMs(p.startDate)), e = dayOf(toMs(p.endDate));
    if (e < s) return this.err(p.externalCode, 'End date is before start date');
    if (p.loaActualReturnDate && dayOf(toMs(p.loaActualReturnDate)) !== e + 1) return this.err(p.externalCode, 'Actual return date must be one day later than end date.');
    const key = p.externalCode || ('srv' + (++this.seq).toString(16).padStart(8, '0'));
    for (const k of this.users(p.userId)) { if (k === key) continue; const r = this.rows.get(k); if (s <= r.e && r.s <= e) return this.err(p.externalCode, 'An entry is already recorded on calendar for period'); }
    const d = f => p[f] ? dayOf(toMs(p[f])) : null;
    this.rows.set(key, { key, userId: p.userId, timeType: p.timeType, s, e, exp: d('loaExpectedReturnDate'), act: d('loaActualReturnDate') });
    this.users(p.userId).add(key);
    return { http: 200, body: { d: [{ key: `EmployeeTime/externalCode=${key}`, status: 'OK', editStatus: 'UPSERTED', message: null, index: 0, httpCode: 200, inlineResults: null }] } };
  }
  remove(token, key) { this.calls.delete++; if (!this.auth(token)) return { http: 401, body: {} }; const r = this.rows.get(key); if (!r) return { http: 404, body: {} }; this.rows.delete(key); this.users(r.userId).delete(key); return { http: 200, body: {} }; }
  read(token, userId) { this.calls.read++; if (!this.auth(token)) return { http: 401, body: {} }; return { http: 200, body: { d: { results: [...this.users(userId)].map(k => ({ ...this.rows.get(k) })) } } }; }
}
module.exports = { Emulator, DAY, dayOf, toMs };
