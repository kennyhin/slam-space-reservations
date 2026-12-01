#!/usr/bin/env node
'use strict';
// Mock-mode UI check for the admin "Override & Approve" flow.
//
// Serves the repo locally, opens admin.html in a phone viewport and fakes
// every Apps Script response via Playwright request interception. Nothing
// here ships in production: admin.html has no mock switch; all faking
// happens in this harness.
//
// Usage:
//   PLAYWRIGHT_PATH=/path/to/node_modules/playwright \
//   node scripts/mock-ui/run.js [outDir]
//
// Needs python3 (for http.server) and Chrome at /usr/bin/google-chrome
// (override with CHROME_PATH).

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const REPO = path.join(__dirname, '..', '..');
const OUT = process.argv[2] || path.join(REPO, 'screenshots');
const PORT = 8765 + Math.floor(Math.random() * 1000);
const ROW_ID = 'mock-holiday-shop';
const DATE = '2026-12-17';

// ── Fake backend state ─────────────────────────────────────
const state = { approved: false, overrideCalls: [] };

const row = () => ({
  id: ROW_ID,
  rowIndex: 2,
  teacherEmail: 'desiree.example@slamnv.org',
  teacherName: 'Desiree Example',
  gradeLevel: 'Staff',
  purpose: 'Parent night holiday shop',
  spaceId: 'cafegym',
  spaceName: 'Cafegym',
  date: DATE,
  startTime: '15:00',
  endTime: '20:00',
  status: state.approved ? 'Approved' : 'CONFLICT',
  conflictNotes: state.approved ? '' :
    '"ES Coed Rec Basketball Practice (2-3)" at 3:15 PM; "ES Boys Competitive Basketball Practice (4-5)" at 4:00 PM; "ES Girls Competitive Basketball Practice (4-5)" at 5:10 PM',
  groupId: '',
  override: state.approved ? { state: 'done', reservationEventId: 'created123@google.com', removedCount: 3 } : null
});

const at = (d, t) => new Date(d + 'T' + t + ':00').toISOString();
const PRACTICES = [
  { key: 'coed', title: 'ES Coed Rec Basketball Practice (2-3)', start: '15:15', end: '16:00', days: ['2026-12-03', '2026-12-10', DATE], recurring: true },
  { key: 'boys', title: 'ES Boys Competitive Basketball Practice (4-5)', start: '16:00', end: '17:10', days: ['2026-12-01', '2026-12-08', '2026-12-15', DATE], recurring: true },
  { key: 'girls', title: 'ES Girls Competitive Basketball Practice (4-5)', start: '17:10', end: '18:30', days: [DATE], recurring: false }
];
const instanceId = (p, d) => p.recurring ? p.key + 'series_' + at(d, p.start).replace(/[-:]/g, '').replace(/\.\d{3}/, '') : p.key + d;

function calendarEvents() {
  const events = [];
  PRACTICES.forEach(p => p.days.forEach(d => {
    if (state.approved && d === DATE) return;   // bumped by override
    events.push({ id: 'cafegym::' + encodeURIComponent(p.key + '@google.com'), title: p.title, start: at(d, p.start), end: at(d, p.end), space: 'cafegym', description: '' });
  }));
  events.push({ id: 'es-turf::' + encodeURIComponent('turf@google.com'), title: 'MS Soccer Practice', start: at('2026-12-16', '15:30'), end: at('2026-12-16', '17:00'), space: 'es-turf', description: '' });
  if (state.approved) {
    events.push({ id: 'cafegym::' + encodeURIComponent('created123@google.com'), title: 'Cafegym — Desiree Example (Staff)',
      start: at(DATE, '15:00'), end: at(DATE, '20:00'), space: 'cafegym',
      description: 'Purpose: Parent night holiday shop\nRequested by: desiree.example@slamnv.org' });
  }
  return events;
}

const bumpList = () => PRACTICES.map(p => ({
  id: instanceId(p, DATE), recurringEventId: p.recurring ? p.key + 'series' : '', recurring: p.recurring,
  title: p.title, date: DATE, start: p.start, end: p.end, allDay: false
}));

function handle(params) {
  const action = params.get('action');
  switch (action) {
    case 'getAdminRow': return { row: row() };
    case 'getSpaces': return { success: true, spaces: [
      { id: 'cafegym', label: 'Cafegym', color: '#C8102E' },
      { id: 'es-turf', label: 'ES Turf', color: '#16A34A' },
      { id: 'kinder-playground', label: 'Kinder Playground', color: '#2563EB' }] };
    case 'getEvents': return { events: calendarEvents() };
    case 'previewOverride': return { success: true, status: row().status, bump: bumpList(), keep: [] };
    case 'overrideApproveRow': {
      const confirmed = JSON.parse(params.get('confirmedIds') || '[]');
      state.overrideCalls.push(confirmed);
      state.approved = true;
      return { success: true, status: 'Approved', override: true, reservationEventId: 'created123@google.com',
        bumped: bumpList().map(b => ({ id: b.id, title: b.title, date: b.date, start: b.start, end: b.end, status: 'removed', recurring: b.recurring })) };
    }
    default: return { error: 'mock: unexpected action ' + action };
  }
}

// ── Run ────────────────────────────────────────────────────
async function waitForServer(url) {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(url); await r.text(); if (r.ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: REPO, stdio: 'ignore' });
  let browser;
  try {
    await waitForServer(`http://127.0.0.1:${PORT}/admin.html`);
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'America/Los_Angeles' });
    await context.addInitScript(() => {
      sessionStorage.setItem('slam_admin', JSON.stringify({ email: 'admin.example@slamnv.org', name: 'Admin Example' }));
    });
    const seen = [];
    await context.route('https://script.google.com/**', async route => {
      const params = new URL(route.request().url()).searchParams;
      seen.push(params.get('action'));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(handle(params)) });
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.goto(`http://127.0.0.1:${PORT}/admin.html?id=${ROW_ID}`);
    await page.waitForSelector('#btn-override', { state: 'visible' });
    await page.waitForSelector('.fc-daygrid-event');
    await page.waitForTimeout(400);

    // ≥44px tap targets for every action button.
    for (const id of ['btn-approve', 'btn-override', 'btn-deny', 'btn-conflict-email']) {
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(box && box.height >= 44, id + ' height ' + (box && box.height));
    }
    await page.screenshot({ path: path.join(OUT, '01-conflict-review-override-button.png'), fullPage: true });

    await page.locator('#btn-override').tap();
    await page.waitForSelector('#ovr-bump-list .ovr-item');
    await page.waitForTimeout(300);
    const items = await page.locator('#ovr-bump-list .ovr-item-title').allTextContents();
    assert.deepEqual(items, PRACTICES.map(p => p.title));
    for (const id of ['ovr-cancel', 'ovr-confirm']) {
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(box.height >= 44, id + ' height ' + box.height);
    }
    await page.screenshot({ path: path.join(OUT, '02-confirm-dialog.png') });

    await page.locator('#ovr-confirm').tap();
    await page.waitForSelector('#actioned-msg', { state: 'visible' });
    assert.deepEqual(state.overrideCalls, [bumpList().map(b => b.id)], 'client sends exactly the confirmed ids');
    // Let the success toast fade and the calendar reload.
    await page.waitForTimeout(3800);
    const dec17 = await page.locator(`td[data-date="${DATE}"] .fc-event-title`).allTextContents();
    assert.equal(dec17.length, 1, 'Dec 17 shows only the new event: ' + JSON.stringify(dec17));
    assert.match(dec17[0], /Cafegym — Desiree Example/);
    assert.match(await page.locator('#status-badge').textContent(), /Approved \(Override\)/);
    assert.equal(await page.locator('#conflict-banner').isVisible(), false, 'conflict banner hidden after override');
    await page.screenshot({ path: path.join(OUT, '03-after-calendar-only-new-event.png'), fullPage: true });

    assert.deepEqual(errors, [], 'page errors: ' + errors.join('; '));
    console.log('Mock UI check passed. Backend calls:', seen.join(', '));
    console.log('Screenshots in', OUT);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(err => { console.error(err); process.exit(1); });
