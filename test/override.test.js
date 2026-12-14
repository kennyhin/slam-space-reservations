'use strict';
process.env.TZ = 'America/Los_Angeles';

const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeSheet, FakeCalendarWorld, loadGas } = require('./gas-fakes');

const HEADER = ['Timestamp', 'Submitted By', 'Teacher Name', 'Grade Level', 'Purpose', 'Space', 'Date',
  'Start Time', 'End Time', 'Status', 'Approve', 'Conflict Notes', 'Send Conflict Email', 'Row ID', 'Group ID'];
const DATE = '2026-12-17';
const ROW_ID = 'req-holiday-shop';
const CONFLICT_NOTES = '"ES Coed Rec Basketball Practice (2-3)" at 3:15 PM; "ES Boys Competitive Basketball Practice (4-5)" at 4:00 PM; "ES Girls Competitive Basketball Practice (4-5)" at 5:10 PM';

function requestRow(overrides) {
  const r = Object.assign({
    ts: '2026-11-20T17:00:00.000Z', email: 'desiree.example@slamnv.org', name: 'Desiree Example', grade: 'Staff',
    purpose: 'Parent night holiday shop', space: 'cafegym', date: DATE, start: '15:00', end: '20:00',
    status: 'CONFLICT', notes: CONFLICT_NOTES, id: ROW_ID
  }, overrides || {});
  return [r.ts, r.email, r.name, r.grade, r.purpose, r.space, r.date, r.start, r.end, r.status, false, r.notes, false, r.id, ''];
}

// Mirrors Kenny's screenshot: three practices overlap 3–8 PM on Thu Dec 17 in the Cafegym.
function setup(opts) {
  opts = opts || {};
  const world = new FakeCalendarWorld();
  const sheet = new FakeSheet('Reservations', [HEADER, requestRow(opts.row)], opts.maxColumns || 26);
  // Load once just to read the real calendar ids from Code.gs.
  const ids = loadGas({ sheet, world }).calendarIds;
  const CAFE = ids['cafegym'], TURF = ids['es-turf'];
  world.cal(CAFE); world.cal(TURF); world.cal(ids['kinder-playground']);

  world.addSeries(CAFE, { id: 'coedrec', summary: 'ES Coed Rec Basketball Practice (2-3)',
    dates: ['2026-12-03', '2026-12-10', '2026-12-17', '2027-01-07'], start: '15:15', end: '16:00' });
  world.addSeries(CAFE, { id: 'boyscomp', summary: 'ES Boys Competitive Basketball Practice (4-5)',
    dates: ['2026-12-15', '2026-12-17', '2026-12-22'], start: '16:00', end: '17:10' });
  world.addSingle(CAFE, { id: 'girlscomp1217', summary: 'ES Girls Competitive Basketball Practice (4-5)',
    date: DATE, start: '17:10', end: '18:30' });
  world.addSingle(CAFE, { id: 'morningassembly', summary: 'Morning Assembly', date: DATE, start: '08:00', end: '09:00' });
  world.addSingle(CAFE, { id: 'lateclub', summary: 'Evening Club (starts when request ends)', date: DATE, start: '20:00', end: '21:00' });
  world.addSingle(CAFE, { id: 'spiritweek', summary: 'Winter Spirit Week', date: DATE, allDay: true });
  world.addSeries(TURF, { id: 'turfpractice', summary: 'MS Soccer Practice', dates: ['2026-12-10', DATE], start: '15:30', end: '17:00' });

  const gas = loadGas({ sheet, world, withAdvanced: opts.withAdvanced !== false, lockAvailable: opts.lockAvailable !== false });
  return Object.assign({ world, sheet, CAFE, TURF }, gas);
}

const mutations = world => world.calls.filter(c => c.api !== 'addGuest');
const liveTitles = (s, calId, date) => s.world.liveOn(calId, new Date(date + 'T00:00:00'), new Date(date + 'T23:59:59')).map(e => e.summary).sort();

function previewIds(s) {
  const p = s.get({ action: 'previewOverride', id: ROW_ID });
  assert.equal(p.success, true, JSON.stringify(p));
  return p.bump.map(b => b.id);
}

test('preview lists exactly the overlapping occurrences on that date and is read-only', () => {
  const s = setup();
  const before = s.sheet.snapshot();
  const p = s.get({ action: 'previewOverride', id: ROW_ID });
  assert.equal(p.success, true);
  assert.deepEqual(p.bump.map(b => [b.title, b.date, b.start, b.end, b.recurring]), [
    ['ES Coed Rec Basketball Practice (2-3)', DATE, '15:15', '16:00', true],
    ['ES Boys Competitive Basketball Practice (4-5)', DATE, '16:00', '17:10', true],
    ['ES Girls Competitive Basketball Practice (4-5)', DATE, '17:10', '18:30', false]
  ]);
  // Instance ids, never the series ids.
  assert.ok(p.bump[0].id.startsWith('coedrec_') && p.bump[0].recurringEventId === 'coedrec');
  assert.ok(p.bump[1].id.startsWith('boyscomp_'));
  assert.deepEqual(p.keep.map(k => k.title), ['Winter Spirit Week']);
  assert.equal(mutations(s.world).length, 0);
  assert.equal(s.sheet.snapshot(), before);
  assert.equal(s.mail.length, 0);
});

test('override removes only same-date overlapping instances; series, other dates, other spaces untouched', () => {
  const s = setup();
  const ids = previewIds(s);
  const res = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(res.success, true, JSON.stringify(res));
  assert.equal(res.status, 'Approved');

  // Same day in the Cafegym: practices gone, non-overlapping + all-day kept, new event added.
  assert.deepEqual(liveTitles(s, s.CAFE, DATE), [
    'Cafegym — Desiree Example (Staff)',
    'Evening Club (starts when request ends)',
    'Morning Assembly',
    'Winter Spirit Week'
  ]);
  // Other dates of the same recurring series are untouched.
  assert.deepEqual(liveTitles(s, s.CAFE, '2026-12-10'), ['ES Coed Rec Basketball Practice (2-3)']);
  assert.deepEqual(liveTitles(s, s.CAFE, '2027-01-07'), ['ES Coed Rec Basketball Practice (2-3)']);
  assert.deepEqual(liveTitles(s, s.CAFE, '2026-12-15'), ['ES Boys Competitive Basketball Practice (4-5)']);
  assert.deepEqual(liveTitles(s, s.CAFE, '2026-12-22'), ['ES Boys Competitive Basketball Practice (4-5)']);
  // Series masters still exist and were never mutated.
  const series = s.world.cal(s.CAFE).series.map(x => x.id);
  assert.deepEqual(series, ['coedrec', 'boyscomp']);
  for (const c of mutations(s.world)) {
    assert.notEqual(c.id, 'coedrec');
    assert.notEqual(c.id, 'boyscomp');
  }
  // Recurring occurrences cancelled per instance; stand-alone event removed.
  const patched = s.world.calls.filter(c => c.api === 'patch');
  assert.deepEqual(patched.map(c => c.id.split('_')[0]).sort(), ['boyscomp', 'coedrec']);
  patched.forEach(c => assert.deepEqual(c.resource, { status: 'cancelled' }));
  assert.deepEqual(s.world.calls.filter(c => c.api === 'remove').map(c => c.id), ['girlscomp1217']);
  // Other space untouched.
  assert.ok(mutations(s.world).every(c => c.calId === s.CAFE));
  assert.deepEqual(liveTitles(s, s.TURF, DATE), ['MS Soccer Practice']);

  // Sheet: approved with the same status value/colors as normal approve.
  const status = s.sheet.getRange(2, 10);
  assert.equal(status.getValue(), 'Approved');
  assert.equal(s.sheet.fmt['2:10'].background, '#DCFCE7');
  assert.equal(s.sheet.fmt['2:10'].fontColor, '#166534');
  assert.equal(s.sheet.getRange(2, 11).getValue(), true);
  assert.match(status.getNote(), /Approved \(Override\)/);
});

test('override sends no email and no invites', () => {
  const s = setup();
  const ids = previewIds(s);
  s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(s.mail.length, 0, 'MailApp.sendEmail must never be called');
  assert.equal(s.gmailCalls.length, 0, 'GmailApp must never be called');
  assert.equal(s.world.calls.filter(c => c.api === 'addGuest').length, 0, 'no guests => no invites');
  const created = s.world.calls.filter(c => c.api === 'createEvent');
  assert.equal(created.length, 1);
  assert.equal(created[0].title, 'Cafegym — Desiree Example (Staff)');
  assert.equal(created[0].opts.description, 'Purpose: Parent night holiday shop\nRequested by: desiree.example@slamnv.org');
  assert.equal(created[0].opts.guests, undefined);
  assert.equal(created[0].opts.sendInvites, undefined);
  for (const c of s.world.calls.filter(c => c.api === 'patch' || c.api === 'remove')) {
    assert.equal(c.opts.sendUpdates, 'none', c.api + ' ' + c.id + ' must use sendUpdates:none');
  }
  // The code path itself contains no mail calls.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'gas', 'Code.gs'), 'utf8');
  const start = src.indexOf('// ADMIN API — OVERRIDE & APPROVE');
  const end = src.indexOf('// ADMIN API — SPACE SETTINGS');
  const section = src.slice(start, end);
  assert.ok(start > 0 && end > start);
  assert.doesNotMatch(section.replace(/^\s*\/\/.*$/gm, ''), /MailApp|GmailApp|addGuest|sendInvites|sendUpdates:\s*'(all|externalOnly)'/);
});

test('audit log column 16 is created with header and records everything needed to undo', () => {
  const s = setup({ maxColumns: 15 });
  const ids = previewIds(s);
  s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(s.sheet.getRange(1, 16).getValue(), 'Override Log');
  // Existing columns not shifted.
  assert.deepEqual(s.sheet.rows[0].slice(0, 15), HEADER);
  assert.equal(s.sheet.getRange(2, 14).getValue(), ROW_ID);
  const log = JSON.parse(s.sheet.getRange(2, 16).getValue());
  assert.equal(log.state, 'done');
  assert.equal(log.admin, s.adminEmail);
  assert.equal(log.calendarId, s.CAFE);
  assert.ok(log.reservationEventId.endsWith('@google.com'));
  assert.equal(log.bumped.length, 3);
  for (const b of log.bumped) {
    assert.equal(b.status, 'removed');
    assert.equal(b.date, DATE);
    assert.ok(b.title && b.start && b.end && b.eventId && b.calendarId && b.at);
  }
  const coed = log.bumped.find(b => b.title.startsWith('ES Coed'));
  assert.equal(coed.recurringEventId, 'coedrec');
  assert.match(s.sheet.getRange(2, 16).getNote(), /ES Boys Competitive Basketball Practice \(4-5\) \| 2026-12-17 4:00 PM–5:10 PM \| removed/);
  assert.ok(s.logs.some(l => /\[override\] REMOVED .*coedrec_/.test(l)));
  // Detail view gets a summary for the UI.
  const row = s.get({ action: 'getAdminRow', id: ROW_ID }).row;
  assert.equal(row.status, 'Approved');
  assert.equal(row.override.state, 'done');
  assert.equal(row.override.removedCount, 3);
});

test('double call is idempotent: one reservation event, no errors, same end state', () => {
  const s = setup();
  const ids = previewIds(s);
  const r1 = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  const stateAfterFirst = s.sheet.snapshot();
  const callsAfterFirst = s.world.calls.length;
  const r2 = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(r1.success, true);
  assert.equal(r2.success, true);
  assert.equal(r2.alreadyDone, true);
  assert.equal(r2.reservationEventId, r1.reservationEventId);
  assert.equal(s.world.calls.length, callsAfterFirst, 'second call makes no calendar changes');
  assert.equal(s.sheet.snapshot(), stateAfterFirst);
  assert.equal(s.world.calls.filter(c => c.api === 'createEvent').length, 1);
  assert.equal(s.lockState.acquired, s.lockState.released);
});

test('retry after failure creating the event: practices not re-touched, one event, finishes', () => {
  const s = setup();
  const ids = previewIds(s);
  s.world.failNext.createEvent = new Error('Service invoked too many times');
  const r1 = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.match(r1.error, /Override failed.*safe to try again/);
  assert.equal(s.sheet.getRange(2, 10).getValue(), 'CONFLICT');
  const midLog = JSON.parse(s.sheet.getRange(2, 16).getValue());
  assert.equal(midLog.state, 'in-progress');
  assert.equal(midLog.bumped.filter(b => b.status === 'removed').length, 3);

  const r2 = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(r2.success, true, JSON.stringify(r2));
  assert.equal(liveTitles(s, s.CAFE, DATE).filter(t => t.startsWith('Cafegym —')).length, 1);
  assert.equal(s.world.calls.filter(c => c.api === 'patch').length, 2, 'no extra patch calls on retry');
  const log = JSON.parse(s.sheet.getRange(2, 16).getValue());
  assert.equal(log.state, 'done');
  assert.equal(log.runs.length, 2);
  assert.equal(log.bumped.length, 3);
  assert.equal(s.mail.length, 0);
});

test('retry after failure AFTER the event was created does not duplicate it', () => {
  const s = setup();
  const ids = previewIds(s);
  let failed = false;
  s.sheet.hooks.push((kind, range, v) => {
    if (!failed && range.col === 10 && v === 'Approved') { failed = true; throw new Error('Sheet timeout'); }
  });
  const r1 = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.ok(r1.error);
  const r2 = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(r2.success, true, JSON.stringify(r2));
  assert.equal(s.world.calls.filter(c => c.api === 'createEvent').length, 1);
  assert.equal(liveTitles(s, s.CAFE, DATE).filter(t => t.startsWith('Cafegym —')).length, 1);
  assert.equal(s.sheet.getRange(2, 10).getValue(), 'Approved');
});

test('occurrence already removed by someone else is not an error', () => {
  const s = setup();
  const ids = previewIds(s);
  // Remove the girls practice between preview and confirm, plus make a patch race to "gone".
  s.world.cal(s.CAFE).singles = s.world.cal(s.CAFE).singles.filter(e => e.id !== 'girlscomp1217');
  s.world.failNext.patch = new Error('API call to calendar.events.patch failed with error: Resource has been deleted');
  const res = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(res.success, true, JSON.stringify(res));
  assert.equal(res.bumped.length, 2);
  assert.ok(res.bumped.some(b => b.status === 'already-removed'));
});

test('new unconfirmed conflict aborts with no changes and returns the fresh list', () => {
  const s = setup();
  const ids = previewIds(s);
  s.world.addSingle(s.CAFE, { id: 'surprise', summary: 'Surprise Volleyball Practice', date: DATE, start: '18:30', end: '19:30' });
  const before = s.sheet.snapshot();
  const res = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(res.error, 'new_conflicts');
  assert.deepEqual(res.unconfirmed.map(u => u.id), ['surprise']);
  assert.equal(res.bump.length, 4);
  assert.equal(mutations(s.world).length, 0);
  assert.equal(s.sheet.snapshot(), before);

  // Re-confirming with the fresh list succeeds.
  const ok = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(res.bump.map(b => b.id)) });
  assert.equal(ok.success, true);
  assert.equal(ok.bumped.length, 4);
});

test("request's own existing event is never removed or duplicated", () => {
  const s = setup();
  s.world.addSingle(s.CAFE, { id: 'ownevent', summary: 'Cafegym — Desiree Example (Staff)', date: DATE, start: '15:00', end: '20:00' });
  const ids = previewIds(s);
  assert.ok(!ids.includes('ownevent'));
  const res = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(res.success, true);
  assert.equal(res.reservationEventId, 'ownevent@google.com');
  assert.ok(s.world.calls.every(c => c.id !== 'ownevent'));
  assert.equal(s.world.calls.filter(c => c.api === 'createEvent').length, 0);
});

test('confirmed ids alone cannot remove an event that does not overlap', () => {
  const s = setup();
  const ids = previewIds(s).concat(['morningassembly', 'lateclub', 'coedrec', 'turfpractice_20261217T233000Z']);
  const res = s.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: JSON.stringify(ids) });
  assert.equal(res.success, true);
  const touched = mutations(s.world).map(c => c.id);
  ['morningassembly', 'lateclub', 'coedrec', 'turfpractice_20261217T233000Z'].forEach(id => assert.ok(!touched.includes(id), id));
});

test('lock busy => no changes; missing advanced service => clear error', () => {
  const busy = setup({ lockAvailable: false });
  const r = busy.get({ action: 'overrideApproveRow', id: ROW_ID, confirmedIds: '[]' });
  assert.equal(r.error, 'busy');
  assert.equal(mutations(busy.world).length, 0);

  const noAdv = setup({ withAdvanced: false });
  const r2 = noAdv.get({ action: 'previewOverride', id: ROW_ID });
  assert.match(r2.error, /Advanced Google Calendar service/);
});

test('unauthorized callers are rejected', () => {
  const s = setup();
  for (const action of ['previewOverride', 'overrideApproveRow']) {
    for (const auth of [{}, { adminSession: 'invalid-session' }]) {
      const data = { action, id: ROW_ID, ...auth };
      const get = s.ctx.doGet({ parameter: data });
      const post = s.ctx.doPost({ postData: { contents: JSON.stringify(data) } });
      assert.equal(JSON.parse(get.body).error, 'Unauthorized');
      assert.equal(JSON.parse(post.body).error, 'Unauthorized');
    }
  }
  assert.equal(mutations(s.world).length, 0);
});

test('normal Approve behaviour is unchanged (guests + teacher email, blocked on conflict)', () => {
  const s = setup();
  const blocked = s.get({ action: 'approveRow', id: ROW_ID });
  assert.equal(blocked.error, 'conflict');
  assert.equal(mutations(s.world).length, 0);

  const free = setup({ row: { date: '2026-12-18', start: '15:00', end: '16:00', status: 'Pending', notes: '' } });
  const ok = free.get({ action: 'approveRow', id: ROW_ID });
  assert.equal(ok.success, true);
  const created = free.world.calls.filter(c => c.api === 'createEvent');
  assert.equal(created.length, 1);
  assert.equal(created[0].title, 'Cafegym — Desiree Example (Staff)');
  assert.equal(free.world.calls.filter(c => c.api === 'addGuest').length, 4);  // teacher + 3 space approvers
  assert.equal(free.mail.length, 1);
  assert.equal(free.sheet.getRange(2, 10).getValue(), 'Approved');
});

test('CODE_DEPLOY.gs is identical to gas/Code.gs', () => {
  const fs = require('node:fs'), path = require('node:path');
  const a = fs.readFileSync(path.join(__dirname, '..', 'gas', 'Code.gs'), 'utf8');
  const b = fs.readFileSync(path.join(__dirname, '..', 'CODE_DEPLOY.gs'), 'utf8');
  assert.equal(a, b);
});
