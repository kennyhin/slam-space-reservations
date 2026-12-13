const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('practice picker maps Monday through Sunday to local calendar days', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('../js/form.js'), 'utf8'), context);
  const days = vm.runInContext('PRACTICE_DAYS.map(d => [d, DAY_NAMES[d], DAY_NAMES_SHORT[d]])', context);
  for (let i = 0; i < 7; i++) {
    const date = new Date(2026, 11, 14 + i);
    assert.deepEqual(Array.from(days[i]), [
      date.getDay(),
      date.toLocaleDateString('en-US', { weekday: 'long' }),
      date.toLocaleDateString('en-US', { weekday: 'short' }),
    ]);
  }
});

test('weekend practice dates retain the times assigned to each day', async () => {
  const fields = {
    'coach-start-date': { value: '2026-12-19' },
    'coach-end-date': { value: '2026-12-20' },
  };
  const context = vm.createContext({
    document: { getElementById: id => fields[id], querySelector: () => null },
    CONFIG: { SCRIPT_URL: 'https://example.invalid' },
    Auth: { getToken: () => 'test' },
    fetch: async () => ({ json: async () => ({ holidays: [] }) }),
  });
  const form = vm.runInContext(fs.readFileSync(require.resolve('../js/form.js'), 'utf8') + '\nReservationForm', context);
  form.data.coachDays = [6, 0];
  const times = { coachDay1Start: '07:00', coachDay1End: '14:30', coachDay2Start: '08:00', coachDay2End: '09:00' };
  form._getTimeValue = id => times[id];
  form._generateId = () => 'test-group';
  form._clearMessages = form._renderCoachEntriesList = form._updatePreview = () => {};
  await form._generatePracticeSchedule();
  assert.deepEqual(JSON.parse(JSON.stringify(form.data.entries)), [
    { date: '2026-12-19', startTime: '07:00', endTime: '14:30' },
    { date: '2026-12-20', startTime: '08:00', endTime: '09:00' },
  ]);
});
