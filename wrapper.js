'use strict';
const { DAY } = require('./emulator');
const enc = day => day == null ? null : `/Date(${day * DAY})/`;   // calendar day -> UTC midnight
class Lost extends Error {}
// The channel loses an exchange with probability p: half before the receiver commits, half after.
class Channel {
  constructor(sf, p, rnd) { this.sf = sf; this.p = p; this.rnd = rnd; this.n = 0; }
  call(fn) { this.n++; const u = this.rnd(); if (u < this.p / 2) throw new Lost('request'); const r = JSON.parse(JSON.stringify(fn())); if (u < this.p) throw new Lost('response'); return r; }
}
const POLICIES = {
  P0: { retry: 1, callerKey: false, pull: false },  // server-assigned key, no retry
  P1: { retry: 3, callerKey: false, pull: false },  // server-assigned key, blind retry
  P2: { retry: 3, callerKey: false, pull: true },   // server-assigned key, pull before retry
  P3: { retry: 3, callerKey: true, pull: false },   // caller-assigned key, retry
};
class Wrapper {
  constructor(sf, ch, policy, { cache = true, skew = 60 } = {}) { Object.assign(this, { sf, ch, pol: POLICIES[policy], cache, skew }); this.tok = null; }
  token() { if (this.cache && this.tok && this.tok.exp - this.skew > this.sf.now) return this.tok.t; const r = this.sf.token(); this.tok = { t: r.access_token, exp: this.sf.now + r.expires_in }; return this.tok.t; }
  send(fn) { let r = this.ch.call(() => fn(this.token())); if (r.http === 401) { this.tok = null; r = this.ch.call(() => fn(this.token())); } return r; }
  payload(a, key) {
    const ret = a.act ?? a.exp;
    const p = { __metadata: { uri: 'EmployeeTime' }, approvalStatus: 'APPROVED', startDate: enc(a.s), endDate: enc(ret == null ? null : ret - 1), loaExpectedReturnDate: enc(a.exp), loaActualReturnDate: enc(a.act), timeType: a.type, userId: a.user };
    if (key) p.externalCode = key; return p;
  }
  pull(user) { return this.send(t => this.sf.read(t, user)).body.d.results; }
  find(a) { return this.pull(a.user).find(r => r.timeType === a.type && r.s === a.s); }   // natural key: employee, type, start
  push(a) {
    const key = a.key || (this.pol.callerKey ? 'cid-' + a.id : null); let resend = false;
    for (let i = 0; i < this.pol.retry; i++) {
      try {
        if (!a.key && !key && this.pol.pull && (resend || a.unsure)) { const m = this.find(a); if (m) a.key = m.key; a.unsure = false; }
        const r = this.send(t => this.sf.upsert(t, this.payload(a, a.key || key)));
        const item = r.body.d[0];
        if (item.status === 'OK') { a.key = item.key.split('=')[1]; a.unsure = false; return { ok: true }; }
        return { ok: false, rejected: true, message: item.message };
      } catch (e) { if (!(e instanceof Lost)) throw e; resend = true; if (!a.key) a.unsure = true; }
    }
    return { ok: false, unknown: true };
  }
  del(a) {
    let key = a.key || (this.pol.callerKey ? 'cid-' + a.id : null);
    for (let i = 0; i < this.pol.retry; i++) {
      try {
        if (!key && this.pol.pull) { const m = this.find(a); if (!m) return { ok: true }; key = a.key = m.key; }
        if (!key) return { ok: true, local: true };       // nothing to address downstream
        const r = this.send(t => this.sf.remove(t, key));
        if (r.http === 200 || r.http === 404) return { ok: true };
      } catch (e) { if (!(e instanceof Lost)) throw e; }
    }
    return { ok: false, unknown: true };
  }
}
module.exports = { Wrapper, Channel, Lost, POLICIES, enc };
