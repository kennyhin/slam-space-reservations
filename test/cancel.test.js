'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeSheet, FakeCalendarWorld, loadGas } = require('./gas-fakes');

const date = '2099-09-09';
const id = 'reservation-1';
function setup(status = 'Approved', withAdvanced = true) {
  const sheet = new FakeSheet('Reservations', [[], [date, 'requester@example.invalid', 'Requester', 'Staff',
    'Workshop', 'cafegym', date, '13:00', '14:00', status, status === 'Approved', '', false, id]]);
  const world = new FakeCalendarWorld();
  const gas = loadGas({ world, sheet, withAdvanced });
  const cal = gas.calendarIds.cafegym;
  world.cal(cal);
  const row = gas.ctx.findRowById(sheet, id);
  const event = { date, start: row.startTime, end: row.endTime,
    summary: gas.ctx.reservationEventTitle(row), description: gas.ctx.reservationEventDescription(row) };
  return { ...gas, sheet, world, cal, event, cancel: params => gas.get({ action: 'cancelRow', id, ...params }) };
}

test('legacy approved event is silently removed and the slot becomes available', () => {
  const s = setup();
  s.world.addSingle(s.cal, s.event);
  const conflict = () => s.ctx.checkConflict('cafegym', date, '13:00', '14:00');
  const feed = () => s.get({ action: 'getEvents', startDate: date, endDate: date }).events;
  assert.ok(conflict());
  assert.equal(feed().length, 1);
  const result = s.cancel({ email: 'untrusted@example.invalid' });
  assert.equal(result.success, true);
  assert.ok(result.cancellation.includes(s.adminEmail));
  assert.ok(!result.cancellation.includes('untrusted'));
  assert.match(result.cancellation, /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/);
  assert.equal(s.sheet.getRange(2, 10).getNote(), result.cancellation);
  assert.equal(s.get({ action: 'getAdminRow', id }).row.cancellation, result.cancellation);
  assert.equal(s.get({ action: 'getPendingRows' }).rows[0].status, 'Cancelled');
  assert.equal(s.sheet.getRange(2, 11).getValue(), false);
  assert.equal(s.sheet.getLastRow(), 2);
  assert.equal(conflict(), null);
  assert.equal(feed().length, 0);
  assert.equal(s.world.calls.length, 1);
  assert.equal(s.world.calls[0].opts.sendUpdates, 'none');
  const before = s.sheet.snapshot();
  assert.deepEqual(s.cancel(), result);
  assert.equal(s.sheet.snapshot(), before);
  assert.equal(s.world.calls.length, 1);
  assert.equal(s.mail.length + s.gmailCalls.length, 0);
});

test('pending cancellation is terminal across admin and sheet actions', () => {
  const s = setup('Pending');
  assert.equal(s.cancel().success, true);
  for (const action of ['approveRow', 'overrideApproveRow', 'previewOverride', 'denyRow', 'sendConflictEmail']) {
    assert.match(s.get({ action, id }).error, /cancelled/i);
  }
  s.sheet.getRange(2, 11).setValue(true);
  s.ctx.handleApproval(s.sheet, 2);
  assert.equal(s.sheet.getRange(2, 11).getValue(), false);
  assert.equal(s.sheet.getRange(2, 10).getValue(), 'Cancelled');
  assert.equal(s.world.calls.length + s.mail.length + s.gmailCalls.length, 0);
});

test('missing and invalid sessions cannot cancel', () => {
  const s = setup();
  for (const adminSession of [undefined, 'invalid']) {
    assert.equal(s.cancel({ adminSession }).error, 'Unauthorized');
  }
  assert.equal(s.sheet.getRange(2, 10).getValue(), 'Approved');
  assert.equal(s.world.reads.length + s.world.calls.length, 0);
});

test('ambiguous identical events are preserved and flagged for review', () => {
  const s = setup();
  s.world.addSingle(s.cal, s.event);
  s.world.addSingle(s.cal, s.event);
  assert.match(s.cancel().cancellation, /ambiguous/);
  assert.equal(s.world.calls.length, 0);
  assert.equal(s.sheet.getRange(2, 10).getValue(), 'Cancelled');
});

test('stored override event ID distinguishes identical events', () => {
  const s = setup();
  const own = s.world.addSingle(s.cal, s.event);
  s.world.addSingle(s.cal, s.event);
  s.sheet.getRange(2, 16).setValue(JSON.stringify({ type: 'override-approve', reservationEventId: own.iCalUID }));
  assert.match(s.cancel().cancellation, /removed/);
  assert.deepEqual(s.world.calls.map(c => c.id), [own.id]);
});

test('other descriptions, foreign row tags and recurring events are preserved', () => {
  const s = setup();
  s.world.addSingle(s.cal, { ...s.event, description: 'Practice' });
  const tagged = s.world.addSingle(s.cal, s.event);
  s.world.calendarApp().getCalendarById(s.cal).getEventById(tagged.iCalUID)
    .setTag('slamReservationRowId', 'other');
  s.world.addSeries(s.cal, { ...s.event, id: 'practice', dates: [date] });
  assert.match(s.cancel().cancellation, /Check the space calendar/);
  assert.equal(s.world.calls.length, 0);
});

test('legacy event can be released without the advanced service', () => {
  const s = setup('Approved', false);
  s.world.addSingle(s.cal, s.event);
  assert.match(s.cancel().cancellation, /removed/);
  assert.equal(s.ctx.checkConflict('cafegym', date, '13:00', '14:00'), null);
});

test('dashboard omits past reservations and retains their sheet rows', () => {
  const s = setup('Cancelled');
  s.sheet.getRange(2, 7).setValue('2000-01-01');
  assert.deepEqual(s.get({ action: 'getPendingRows' }).rows, []);
  assert.equal(s.sheet.getLastRow(), 2);
  assert.equal(s.get({ action: 'getAdminRow', id }).row.status, 'Cancelled');
});

test('deletion failure leaves the reservation cancelled with a calendar warning', () => {
  const s = setup();
  s.world.addSingle(s.cal, s.event);
  s.world.failNext.remove = new Error('Service unavailable');
  assert.match(s.cancel().cancellation, /Check the space calendar/);
  assert.equal(s.sheet.getRange(2, 10).getValue(), 'Cancelled');
  assert.ok(s.ctx.checkConflict('cafegym', date, '13:00', '14:00'));
  assert.equal(s.mail.length + s.gmailCalls.length, 0);
});
