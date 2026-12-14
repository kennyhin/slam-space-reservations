'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { FakeSheet, FakeCalendarWorld, loadGas } = require('./gas-fakes');

const reminder = `A FRIENDLY CLEANUP REMINDER FOR THE CAFE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Thanks for helping us keep the Cafe nice for everyone! When you're done:
• Please leave the space clean and pick up any spills.
• If there's food in the trash cans, please tie up the bag before you leave, then set it outside or in the hallway so the cleaning crew can grab it.
• Please never leave trash cans open overnight or over the weekend, because open food draws mites and bugs.
Thank you!`;
const email = 'teacher@example.com';

function submit(space, dates) {
  const sheet = new FakeSheet('Reservations', [[]]);
  const { ctx, call, mail } = loadGas({ sheet, world: new FakeCalendarWorld() });
  ctx.verifyToken = () => ({ valid: true, email });
  const result = call('handleFormSubmission', {
    teacherName: 'Lee', gradeLevel: '5', purpose: 'Class gathering', space,
    entries: dates.map(date => ({ date, startTime: '09:00', endTime: '10:00' }))
  });
  assert.equal(result.saved, dates.length);
  return { ctx, call, sheet, mail };
}

function requesterMessage(mail, subject) {
  const matches = mail.map(([message]) => message)
    .filter(message => message.to === email && message.subject.includes(subject));
  assert.equal(matches.length, 1);
  assert.equal(matches[0].htmlBody, undefined);
  return matches[0];
}

for (const space of ['cafegym', 'es-turf']) {
  const cafe = space === 'cafegym';
  for (const dates of [['2027-01-12'], ['2027-01-12', '2027-01-13']]) {
    test(`${space} request for ${dates.length} date(s)`, () => {
      const { mail } = submit(space, dates);
      const { body } = requesterMessage(mail, 'Reservation Request Received');
      if (cafe) assert.ok(body.endsWith(reminder));
      else assert.ok(!body.includes('CLEANUP REMINDER'));
    });
  }

  for (const legacy of [false, true]) {
    test(`${space} approval via ${legacy ? 'sheet' : 'admin page'}`, () => {
      const { ctx, call, sheet, mail } = submit(space, ['2027-01-12']);
      if (legacy) ctx.handleApprovalLocked(sheet, 2);
      else assert.equal(call('approveRowApi', { id: sheet.rows[1][13] }).success, true);
      const { body } = requesterMessage(mail, 'Reservation Approved');
      if (cafe) assert.ok(body.endsWith(reminder + '\n\n— SLAM Athletics Administration'));
      else assert.ok(!body.includes('CLEANUP REMINDER'));
    });
  }
}

test('renamed Cafe spaces match by label or id', () => {
  const { ctx } = loadGas({ sheet: new FakeSheet('Reservations', [[]]), world: new FakeCalendarWorld() });
  assert.ok(ctx.isCafeSpace('es-gym', 'ES Gym-Cafe'));
  assert.ok(ctx.isCafeSpace('ES-CAFE', 'Gym'));
});

test('deployment copy matches Apps Script byte for byte', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file));
  assert.deepEqual(read('gas/Code.gs'), read('CODE_DEPLOY.gs'));
});
