'use strict';
// In-memory fakes for the Apps Script services used by gas/Code.gs.
// Loads Code.gs into a vm context so tests run with no network and never
// touch a real Sheet or Calendar.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE_PATH = path.join(__dirname, '..', 'gas', 'Code.gs');

// ── Sheets ──────────────────────────────────────────────────

class FakeRange {
  constructor(sheet, row, col) { this.sheet = sheet; this.row = row; this.col = col; }
  _cell() { return this.sheet._cell(this.row, this.col); }
  getValue() { const v = this.sheet._get(this.row, this.col); return v === undefined ? '' : v; }
  setValue(v) { this.sheet._hook('setValue', this, v); this.sheet._set(this.row, this.col, v); return this; }
  setBackground(v) { this._cell().background = v; return this; }
  setFontColor(v) { this._cell().fontColor = v; return this; }
  setFontWeight(v) { this._cell().fontWeight = v; return this; }
  setFontStyle(v) { this._cell().fontStyle = v; return this; }
  setNote(v) { this._cell().note = v; return this; }
  getNote() { return this._cell().note || ''; }
  insertCheckboxes() { this._cell().checkbox = true; return this; }
}

class FakeSheet {
  constructor(name, rows, maxColumns) {
    this.name = name;
    this.rows = rows.map(r => r.slice());
    this.maxColumns = maxColumns || 26;
    this.fmt = {};
    this.hooks = [];
  }
  getName() { return this.name; }
  getMaxColumns() { return this.maxColumns; }
  insertColumnsAfter(after, n) { this.maxColumns += n; }
  getLastRow() { return this.rows.length; }
  appendRow(r) { this.rows.push(r.slice()); }
  deleteRow(i) { this.rows.splice(i - 1, 1); }
  _cell(r, c) { const k = r + ':' + c; return this.fmt[k] || (this.fmt[k] = {}); }
  _get(r, c) { const row = this.rows[r - 1]; return row ? row[c - 1] : undefined; }
  _set(r, c, v) {
    if (c > this.maxColumns) throw new Error('Range out of bounds: column ' + c + ' > ' + this.maxColumns);
    while (this.rows.length < r) this.rows.push([]);
    this.rows[r - 1][c - 1] = v;
  }
  _hook(kind, range, v) { this.hooks.forEach(h => h(kind, range, v)); }
  getRange(r, c, height = 1, width = 1) {
    if (c > this.maxColumns) throw new Error('Range out of bounds: column ' + c + ' > ' + this.maxColumns);
    const range = new FakeRange(this, r, c);
    range.getValues = () => Array.from({ length: height }, (_, i) =>
      Array.from({ length: width }, (_, j) => this._get(r + i, c + j) ?? ''));
    return range;
  }
  getDataRange() {
    const width = Math.max(...this.rows.map(r => r.length));
    const values = this.rows.map(r => {
      const out = [];
      for (let i = 0; i < width; i++) out.push(r[i] === undefined ? '' : r[i]);
      return out;
    });
    return { getValues: () => values };
  }
  setFrozenRows() {}
  snapshot() { return JSON.stringify({ rows: this.rows, fmt: this.fmt, maxColumns: this.maxColumns }); }
}

// ── Calendars ───────────────────────────────────────────────
// Each calendar holds stand-alone events and recurring series. A series
// expands into instances whose ids are `<seriesId>_<YYYYMMDDTHHMMSSZ>`,
// exactly like the real Calendar API. Per-instance exceptions live in
// series.exceptions[instanceId].

function iso(dateStr, time) { return new Date(dateStr + 'T' + time + ':00'); }
function instanceSuffix(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }

class FakeCalendarWorld {
  constructor() {
    this.calendars = {};     // calId → { singles: [], series: [] }
    this.calls = [];         // every mutation: { api, calId, id, args }
    this.reads = [];
    this.seq = 0;
    this.failNext = {};      // api name → Error to throw once
  }
  cal(calId) { return this.calendars[calId] || (this.calendars[calId] = { singles: [], series: [] }); }

  addSingle(calId, { id, summary, date, start, end, allDay, description, extendedProperties }) {
    id = id || ('single' + (++this.seq));
    const ev = {
      id, iCalUID: id + '@google.com', summary, description: description || '', status: 'confirmed',
      extendedProperties: extendedProperties || undefined,
      start: allDay ? { date } : { dateTime: iso(date, start).toISOString() },
      end:   allDay ? { date: nextDay(date) } : { dateTime: iso(date, end).toISOString() },
      guests: []
    };
    this.cal(calId).singles.push(ev);
    return ev;
  }

  addSeries(calId, { id, summary, dates, start, end }) {
    const s = { id, iCalUID: id + '@google.com', summary, dates, start, end, status: 'confirmed',
      recurrence: ['RRULE:FREQ=WEEKLY'], exceptions: {} };
    this.cal(calId).series.push(s);
    return s;
  }

  instancesOf(series) {
    return series.dates.map(date => {
      const s = iso(date, series.start), e = iso(date, series.end);
      const id = series.id + '_' + instanceSuffix(s);
      const ex = series.exceptions[id] || {};
      return {
        id, iCalUID: series.iCalUID, recurringEventId: series.id, summary: series.summary,
        status: ex.status || 'confirmed',
        start: { dateTime: s.toISOString() }, end: { dateTime: e.toISOString() },
        originalStartTime: { dateTime: s.toISOString() }
      };
    });
  }

  expanded(calId) {
    const c = this.cal(calId);
    let all = c.singles.slice();
    c.series.forEach(s => { all = all.concat(this.instancesOf(s)); });
    return all;
  }

  liveOn(calId, from, to) {
    return this.expanded(calId).filter(ev => ev.status !== 'cancelled').filter(ev => {
      const s = ev.start.dateTime ? new Date(ev.start.dateTime) : new Date(ev.start.date + 'T00:00:00');
      const e = ev.end.dateTime ? new Date(ev.end.dateTime) : new Date(ev.end.date + 'T00:00:00');
      return s < to && e > from;
    });
  }

  findAny(calId, id) {
    const c = this.cal(calId);
    const single = c.singles.find(e => e.id === id);
    if (single) return { kind: 'single', ev: single };
    const master = c.series.find(s => s.id === id);
    if (master) return { kind: 'master', ev: master };
    for (const s of c.series) {
      const inst = this.instancesOf(s).find(i => i.id === id);
      if (inst) return { kind: 'instance', ev: inst, series: s };
    }
    return null;
  }

  _maybeFail(api) {
    const err = this.failNext[api];
    if (err) { delete this.failNext[api]; throw err; }
  }

  // Advanced Calendar service: Calendar.Events.*
  advanced() {
    const world = this;
    const clone = o => JSON.parse(JSON.stringify(o));
    return {
      Events: {
        list(calId, opts) {
          world.reads.push({ api: 'list', calId, opts });
          if (opts && opts.iCalUID) return { items: clone(world.cal(calId).singles.filter(ev => ev.iCalUID === opts.iCalUID)) };
          if (!opts || !opts.singleEvents) throw new Error('fake only supports singleEvents:true');
          const from = new Date(opts.timeMin), to = new Date(opts.timeMax);
          return { items: clone(world.liveOn(calId, from, to)) };
        },
        get(calId, id) {
          world.reads.push({ api: 'get', calId, id });
          const f = world.findAny(calId, id);
          if (!f) throw new Error('API call to calendar.events.get failed with error: Not Found');
          if (f.kind === 'master') {
            const m = f.ev;
            return clone({ id: m.id, iCalUID: m.iCalUID, summary: m.summary, status: m.status, recurrence: m.recurrence,
              start: { dateTime: iso(m.dates[0], m.start).toISOString() }, end: { dateTime: iso(m.dates[0], m.end).toISOString() } });
          }
          return clone(f.ev);
        },
        patch(resource, calId, id, opts) {
          world.calls.push({ api: 'patch', calId, id, resource: clone(resource), opts: clone(opts || {}) });
          world._maybeFail('patch');
          const f = world.findAny(calId, id);
          if (!f) throw new Error('API call to calendar.events.patch failed with error: Not Found');
          if (f.kind === 'master') { f.ev.status = resource.status || f.ev.status; return clone(f.ev); }
          if (f.kind === 'instance') {
            f.series.exceptions[id] = Object.assign({}, f.series.exceptions[id], resource);
            return clone(Object.assign({}, f.ev, resource));
          }
          Object.assign(f.ev, resource);
          return clone(f.ev);
        },
        remove(calId, id, opts) {
          world.calls.push({ api: 'remove', calId, id, opts: clone(opts || {}) });
          world._maybeFail('remove');
          const c = world.cal(calId);
          const idx = c.singles.findIndex(e => e.id === id);
          if (idx >= 0) { c.singles.splice(idx, 1); return; }
          const sIdx = c.series.findIndex(s => s.id === id);
          if (sIdx >= 0) { c.series.splice(sIdx, 1); return; }   // deleting a master kills the whole series
          const f = world.findAny(calId, id);
          if (f && f.kind === 'instance') { f.series.exceptions[id] = { status: 'cancelled' }; return; }
          throw new Error('API call to calendar.events.delete failed with error: Resource has been deleted');
        },
        instances() { throw new Error('not used'); },
        insert() { throw new Error('override must create events via CalendarApp'); }
      }
    };
  }

  // CalendarApp
  calendarApp() {
    const world = this;
    const wrap = (calId, ev) => ({
      getId: () => ev.iCalUID,
      getTitle: () => ev.summary,
      isRecurringEvent: () => !!(ev.recurrence || ev.recurringEventId),
      isAllDayEvent: () => !!ev.start.date,
      getTag: key => ev.extendedProperties?.private?.[key] || '',
      getDescription: () => ev.description || '',
      getStartTime: () => ev.start.dateTime ? new Date(ev.start.dateTime) : new Date(ev.start.date + 'T00:00:00'),
      getEndTime: () => ev.end.dateTime ? new Date(ev.end.dateTime) : new Date(ev.end.date + 'T00:00:00'),
      addGuest(email) {
        world.calls.push({ api: 'addGuest', calId, id: ev.id, email });
        const real = world.findAny(calId, ev.id);
        if (real && real.ev.guests) real.ev.guests.push(email);
        return this;
      },
      setTag(k, v) {
        const real = world.findAny(calId, ev.id).ev;
        real.extendedProperties = real.extendedProperties || { private: {} };
        real.extendedProperties.private[k] = v;
        return this;
      },
      deleteEvent() { world.calls.push({ api: 'CalendarApp.deleteEvent', calId, id: ev.id }); world.findAny(calId, ev.id).ev.status = 'cancelled'; }
    });
    return {
      getCalendarById(calId) {
        if (!world.calendars[calId]) return null;
        return {
          getEventById(uid) {
            const event = world.expanded(calId).find(ev => ev.iCalUID === uid && ev.status !== 'cancelled');
            return event ? wrap(calId, event) : null;
          },
          getEvents(from, to) { return world.liveOn(calId, from, to).map(ev => wrap(calId, ev)); },
          createEvent(title, start, end, opts) {
            world.calls.push({ api: 'createEvent', calId, title, start: start.toISOString(), end: end.toISOString(), opts: JSON.parse(JSON.stringify(opts || {})) });
            world._maybeFail('createEvent');
            const id = 'created' + (++world.seq);
            const ev = {
              id, iCalUID: id + '@google.com', summary: title, description: (opts && opts.description) || '',
              status: 'confirmed', start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() }, guests: []
            };
            world.cal(calId).singles.push(ev);
            return wrap(calId, ev);
          }
        };
      },
      getDefaultCalendar() { throw new Error('not used'); }
    };
  }
}

function nextDay(date) {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

// ── Load Code.gs ────────────────────────────────────────────

const { randomUUID } = require('node:crypto');

function loadGas({ sheet, world, withAdvanced = true, lockAvailable = true }) {
  const mail = [];
  const gmailCalls = [];
  const logs = [];
  const lockState = { acquired: 0, released: 0 };

  const gmailProxy = new Proxy({}, { get(_, prop) { return (...args) => { gmailCalls.push({ prop, args }); }; } });

  const password = randomUUID();
  const properties = new Map([['ADMIN_PASSWORD', password]]);
  const cache = new Map();
  const sandbox = {
    console: { log: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')), warn: () => {} },
    Logger: { log: m => logs.push(String(m)) },
    MailApp: { sendEmail: (...args) => mail.push(args) },
    GmailApp: gmailProxy,
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (!lockAvailable) return false; lockState.acquired++; return true; },
        waitLock: () => { lockState.acquired++; },
        releaseLock: () => { lockState.released++; }
      })
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties.get(key) ?? null, setProperty: (key, value) => properties.set(key, value) }) },
    CacheService: { getScriptCache: () => ({ get: key => cache.get(key) ?? null, put: (key, value) => cache.set(key, value) }) },
    Utilities: { getUuid: randomUUID },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: s => ({ body: s, setMimeType() { return this; } })
    },
    SpreadsheetApp: {
      flush() {},
      getActiveSpreadsheet: () => ({
        getSheetByName: n => (n === sheet.name ? sheet : null),
        getUrl: () => 'https://example.invalid/sheet'
      })
    },
    UrlFetchApp: { fetch: () => { throw new Error('no network in tests'); } },
    CalendarApp: world.calendarApp(),
    ScriptApp: {},
    Session: { getScriptTimeZone: () => 'America/Los_Angeles' }
  };
  if (withAdvanced) sandbox.Calendar = world.advanced();

  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(CODE_PATH, 'utf8'), ctx, { filename: 'Code.gs' });

  const adminEmail = vm.runInContext('ADMIN_EMAILS[0]', ctx);
  const { sessionToken: adminSession } = JSON.parse(ctx.adminLoginApi({ email: adminEmail, password }).body);
  if (!adminSession) throw new Error('Test admin login failed');
  const calendarIds = vm.runInContext('CALENDAR_IDS', ctx);

  const call = (fnName, params) => {
    const out = ctx[fnName](Object.assign({ adminSession }, params));
    return JSON.parse(out.body);
  };
  const get = params => JSON.parse(ctx.doGet({ parameter: Object.assign({ adminSession }, params) }).body);

  return { ctx, call, get, mail, gmailCalls, logs, lockState, calendarIds, adminEmail };
}

module.exports = { FakeSheet, FakeCalendarWorld, loadGas, iso };
