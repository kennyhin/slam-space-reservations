// ============================================================
// Code.gs - SLAM Space Reservations Backend
// ============================================================

const CALENDAR_IDS = {
  'cafegym':           'c_312121ab4260fc7d2045f8298fd1aa135c36d62f7dba93137d4a70c177b5ce72@group.calendar.google.com',
  'es-turf':           'c_a5a420a35120dc73009599256852b43f3707ca70a2af0ea6b3de2311d5cfce7a@group.calendar.google.com',
  'kinder-playground': 'c_e58aaacc91b7d88d6dc7937e2ee8a1799d1efdc338f60f3daefa301cdd25c91b@group.calendar.google.com'
};

const SPACE_LABELS = {
  'cafegym':           'Cafegym',
  'es-turf':           'ES Turf',
  'kinder-playground': 'Kinder Playground'
};

const SPACE_COLORS = {
  'cafegym':           '#E31837',
  'es-turf':           '#8CC63F',
  'kinder-playground': '#2D3748'
};

const SHEET_NAME     = 'Reservations';
const ALLOWED_DOMAIN = 'slamnv.org';
const ADMIN_EMAIL    = 'kenny.hin@slamnv.org';
const DAYS_AHEAD     = 90;
const ADMIN_PAGE_URL = 'https://kennyhin.github.io/slam-space-reservations/admin.html';
const SITE_URL       = 'https://kennyhin.github.io/slam-space-reservations/';
const SPACE_SETTINGS_KEY = 'SPACE_SETTINGS';
const NOTIFICATION_SETTINGS_KEY = 'SPACE_NOTIFICATION_EMAILS';
const ADMIN_SESSION_TTL_SEC = 28800; // 8 hours

// Admin emails allowed to sign in (password stored in Script Properties, not source code)
const ADMIN_EMAILS = ['kenny.hin@slamnv.org'];  // Add more emails here to grant access

// Always invited on approved calendar events for Cafegym, ES Turf, and Kinder Playground
const CALENDAR_INVITE_GUESTS = [
  'victoria.hernandez@slamnv.org',
  'cynthia.garcia@slamnv.org',
  'teresa.myro@slamnv.org'
];
const CALENDAR_INVITE_SPACES = {
  'cafegym': true,
  'es-turf': true,
  'kinder-playground': true
};

// Column index map (1-based)
const COL = {
  TIMESTAMP:       1,
  SUBMITTED_BY:    2,
  TEACHER_NAME:    3,
  GRADE_LEVEL:     4,
  PURPOSE:         5,
  SPACE:           6,
  DATE:            7,
  START_TIME:      8,
  END_TIME:        9,
  STATUS:          10,
  APPROVE:         11,
  CONFLICT_NOTES:  12,
  NOTIFY_CONFLICT: 13,
  ROW_ID:          14,
  GROUP_ID:        15,
  OVERRIDE_LOG:    16   // added by Override & Approve; header created on first use
};

// ============================================================
// DATE / TIME HELPERS
// ============================================================

function isCafeSpace(spaceId, spaceLabel) {
  return /cafe/i.test(spaceId) || /cafe/i.test(spaceLabel);
}

function cafeCleanupReminder() {
  return `A FRIENDLY CLEANUP REMINDER FOR THE CAFE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Thanks for helping us keep the Cafe nice for everyone! When you're done:
• Please leave the space clean and pick up any spills.
• If there's food in the trash cans, please tie up the bag before you leave, then set it outside or in the hallway so the cleaning crew can grab it.
• Please never leave trash cans open overnight or over the weekend, because open food draws mites and bugs.
Thank you!`;
}

function formatDateLong(dateStr) {
  if (!dateStr) return '';
  try {
    var d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  } catch (e) { return dateStr; }
}

function formatTime12(timeStr) {
  if (!timeStr) return '';
  try {
    var parts = timeStr.split(':');
    var h    = parseInt(parts[0]);
    var m    = (parts[1] || '00').substring(0, 2);
    var ampm = h >= 12 ? 'PM' : 'AM';
    var h12  = h % 12 || 12;
    return h12 + ':' + m + ' ' + ampm;
  } catch (e) { return timeStr; }
}

function generateRowId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

// ============================================================
// WEB APP ENTRY POINTS
// ============================================================

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || '';
    if (action === 'getEvents')         return getEvents(e);
    if (action === 'getAdminRow')       return getAdminRow(e);
    if (action === 'getPendingRows')    return getPendingRows(e);
    if (action === 'approveRow')        return approveRowApi(e.parameter);
    if (action === 'cancelRow')         return cancelRowApi(e.parameter);
    if (action === 'denyRow')           return denyRowApi(e.parameter);
    if (action === 'sendConflictEmail') return sendConflictEmailApi(e.parameter);
    if (action === 'previewOverride')   return previewOverrideApi(e.parameter);
    if (action === 'overrideApproveRow') return overrideApproveRowApi(e.parameter);
    if (action === 'getSpaces')         return getSpacesApi(e);
    if (action === 'getSpaceSettings')  return getSpaceSettingsApi(e);
    if (action === 'getNotificationSettings') return getNotificationSettingsApi(e);
    if (action === 'getHolidays')       return getHolidaysApi(e);
    if (action === 'adminLogin')        return adminLoginApi(e.parameter);
    return jsonResp({ error: 'Invalid action' });
  } catch (err) {
    return jsonResp({ error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    // Route admin API actions
    if (data.action === 'approveRow')        return approveRowApi(data);
    if (data.action === 'cancelRow')         return cancelRowApi(data);
    if (data.action === 'denyRow')           return denyRowApi(data);
    if (data.action === 'sendConflictEmail') return sendConflictEmailApi(data);
    if (data.action === 'previewOverride')   return previewOverrideApi(data);
    if (data.action === 'overrideApproveRow') return overrideApproveRowApi(data);
    if (data.action === 'saveSpaceSettings') return saveSpaceSettingsApi(data);
    if (data.action === 'saveNotificationSettings') return saveNotificationSettingsApi(data);
    if (data.action === 'adminLogin') return adminLoginApi(data);

    // Default: teacher form submission
    return handleFormSubmission(data);
  } catch (err) {
    return jsonResp({ error: err && err.message ? err.message : String(err) });
  }
}

// ============================================================
// FORM SUBMISSION
// ============================================================

function handleFormSubmission(data) {
  var auth = verifyToken(data.token);
  if (!auth.valid) return jsonResp({ error: 'Unauthorized' });

  if (!data.teacherName || !data.gradeLevel || !data.purpose || !data.space) {
    return jsonResp({ success: false, message: 'Missing required field' });
  }

  var entries = [];
  if (data.entries && Array.isArray(data.entries) && data.entries.length > 0) {
    entries = data.entries;
  } else if (data.date && data.startTime && data.endTime) {
    entries = [{ date: data.date, startTime: data.startTime, endTime: data.endTime }];
  } else {
    return jsonResp({ success: false, message: 'No date entries provided' });
  }

  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow([
      'Timestamp', 'Submitted By', 'Teacher Name', 'Grade Level', 'Purpose',
      'Space', 'Date', 'Start Time', 'End Time', 'Status',
      'Approve', 'Conflict Notes', 'Send Conflict Email', 'Row ID', 'Group ID'
    ]);
    sheet.getRange(1, 1, 1, 15).setFontWeight('bold').setBackground('#0B0B0B').setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  }

  var groupId         = data.groupId   || '';
  var isCoach         = data.isCoach   || false;
  var savedCount      = 0;
  var conflictCount   = 0;
  var skippedHolidays = 0;
  var savedRowIds     = [];

  // Holiday dates to skip (only fetched for coach practice submissions)
  var holidaySet = (isCoach && groupId) ? getHolidayDates() : {};

  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    if (!entry.date || !entry.startTime || !entry.endTime) continue;

    // Skip school holidays for coach practice schedules
    if (holidaySet[entry.date]) { skippedHolidays++; continue; }

    var conflict = checkConflict(data.space, entry.date, entry.startTime, entry.endTime);
    var rowId    = generateRowId();

    var newRow = sheet.getLastRow() + 1;
    sheet.appendRow([
      new Date(), auth.email, data.teacherName, data.gradeLevel, data.purpose,
      data.space, entry.date, entry.startTime, entry.endTime,
      conflict ? 'CONFLICT' : 'Pending',
      false,
      conflict || '',
      conflict ? false : '',
      rowId,
      groupId
    ]);

    sheet.getRange(newRow, COL.APPROVE).insertCheckboxes();

    if (conflict) {
      sheet.getRange(newRow, COL.STATUS).setBackground('#FEE2E2').setFontColor('#991B1B').setFontWeight('bold');
      sheet.getRange(newRow, COL.CONFLICT_NOTES).setBackground('#FEE2E2').setFontColor('#991B1B').setFontStyle('italic');
      sheet.getRange(newRow, COL.NOTIFY_CONFLICT).insertCheckboxes().setBackground('#FEE2E2');
      conflictCount++;
    } else {
      sheet.getRange(newRow, COL.STATUS).setBackground('#FEF9C3').setFontColor('#92400E');
    }

    savedRowIds.push({ rowId: rowId, date: entry.date, conflict: conflict });
    savedCount++;
  }

  var spaceName        = getSpaceLabel(data.space);
  var entriesFormatted = '';
  for (var j = 0; j < savedRowIds.length; j++) {
    var saved = savedRowIds[j];
    var matchEntry = null;
    for (var k = 0; k < entries.length; k++) {
      if (entries[k].date === saved.date) { matchEntry = entries[k]; break; }
    }
    if (!matchEntry) continue;
    entriesFormatted += 'Date:     ' + formatDateLong(saved.date) + '\n';
    entriesFormatted += 'Time:     ' + formatTime12(matchEntry.startTime) + ' – ' + formatTime12(matchEntry.endTime) + '\n';
    if (saved.conflict) entriesFormatted += '          ⚠️ CONFLICT\n';
    if (j < savedRowIds.length - 1) entriesFormatted += '\n';
  }

  // ── Email teacher ─────────────────────────────────────────
  var teacherSubject, teacherBody;
  if (savedCount === 1) {
    teacherSubject = '📋 Reservation Request Received — ' + spaceName + ' on ' + formatDateLong(entries[0].date);
    teacherBody =
      'Hi ' + data.teacherName + ',\n\n' +
      'Your space reservation request has been received and is now pending admin approval.\n\n' +
      'REQUEST DETAILS\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      'Space:    ' + spaceName + '\n' +
      'Purpose:  ' + data.purpose + '\n' +
      'Grade:    ' + data.gradeLevel + '\n' +
      entriesFormatted +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
      'You will receive an email once an admin reviews your request.';
  } else {
    teacherSubject = '📋 Reservation Request Received — ' + spaceName + ' (' + savedCount + ' dates)';
    teacherBody =
      'Hi ' + data.teacherName + ',\n\n' +
      'Your space reservation request has been received and is now pending admin approval.\n\n' +
      'REQUEST DETAILS\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      'Space:    ' + spaceName + '\n' +
      'Purpose:  ' + data.purpose + '\n' +
      'Grade:    ' + data.gradeLevel + '\n\n' +
      'DATES (' + savedCount + ')\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      entriesFormatted +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
      'Each date will be individually reviewed. You will receive a separate email per date.';
  }
  if (isCafeSpace(data.space, spaceName)) teacherBody += '\n\n' + cafeCleanupReminder();
  MailApp.sendEmail({ to: auth.email, subject: teacherSubject, body: teacherBody });

  // ── FYI: other spaces on same date ───────────────────────
  var fyiLines     = [];
  var datesChecked = {};
  for (var fi = 0; fi < entries.length; fi++) {
    var fyiDate = entries[fi].date;
    if (!datesChecked[fyiDate]) {
      datesChecked[fyiDate] = true;
      var fyiEvents = getOtherSpaceEventsOnDate(data.space, fyiDate);
      if (fyiEvents.length > 0) {
        var prefix = entries.length > 1 ? formatDateLong(fyiDate) + ':\n  ' : '';
        fyiLines.push(prefix + fyiEvents.join('\n  '));
      }
    }
  }

  // ── Email admin ───────────────────────────────────────────
  var adminSubject;
  if (isCoach && groupId) {
    adminSubject = (conflictCount > 0 ? '⚠️ ' : '🏃 ') +
      'Coach Practice Schedule — ' + data.teacherName + ' | ' + spaceName + ' | ' + savedCount + ' dates';
  } else if (conflictCount > 0) {
    adminSubject = '⚠️ CONFLICT — New Reservation — ' + data.teacherName + ' | ' + spaceName;
  } else if (savedCount === 1) {
    adminSubject = '🔔 New Reservation — ' + data.teacherName + ' | ' + spaceName + ' | ' + formatDateLong(savedRowIds[0].date);
  } else {
    adminSubject = '🔔 New Reservation — ' + data.teacherName + ' | ' + spaceName + ' | ' + savedCount + ' dates';
  }

  var adminBody =
    (isCoach && groupId
      ? 'A coach has submitted a full practice schedule.\n\n'
      : 'A new space reservation request has been submitted.\n\n') +
    'Coach/Teacher: ' + data.teacherName + '\n' +
    'Grade/Role:    ' + data.gradeLevel  + '\n' +
    'Purpose:       ' + data.purpose     + '\n' +
    'Space:         ' + spaceName        + '\n' +
    (skippedHolidays > 0 ? '\n📅 ' + skippedHolidays + ' date(s) skipped (school holiday).\n' : '') +
    '\nSCHEDULE (' + savedCount + ' dates)\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
    entriesFormatted +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
    (conflictCount > 0
      ? '\n⚠️ ' + conflictCount + ' date(s) have CONFLICTS with existing calendar events.\n'
      : '') +
    (fyiLines.length > 0
      ? '\nℹ️ FYI — OTHER SPACES ALSO HAVE EVENTS ON THIS DATE\n' +
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
        fyiLines.join('\n') + '\n' +
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
        '(Different space — not a conflict.)\n'
      : '') +
    '\n👉 REVIEW REQUESTS: ' + ADMIN_PAGE_URL + '\n' +
    '\n📊 View spreadsheet: ' + SpreadsheetApp.getActiveSpreadsheet().getUrl();

  var ssUrl = SpreadsheetApp.getActiveSpreadsheet().getUrl();
  var adminEmail = buildEmail(adminBody, [
    { url: ADMIN_PAGE_URL, label: 'Review Requests →' },
    { url: ssUrl,          label: 'View Spreadsheet' }
  ]);
  MailApp.sendEmail({ to: getNotificationRecipients(data.space), subject: adminSubject, body: adminEmail.body, htmlBody: adminEmail.htmlBody });

  return jsonResp({ success: true, saved: savedCount, conflicts: conflictCount, skippedHolidays: skippedHolidays });
}

// ============================================================
// GET EVENTS (calendar feed — accepts optional date range)
// ============================================================

function getEvents(e) {
  var token = (e && e.parameter && e.parameter.token) ? String(e.parameter.token) : '';
  var ok = isAdminSessionAuthorized(e) || verifyToken(token).valid;
  if (!ok) return jsonResp({ error: 'Unauthorized' });

  var now, to;
  if (e.parameter.startDate && e.parameter.endDate) {
    now = new Date(e.parameter.startDate + 'T00:00:00');
    to  = new Date(e.parameter.endDate   + 'T23:59:59');
  } else {
    now = new Date();
    to  = new Date(now.getTime() + DAYS_AHEAD * 24 * 60 * 60 * 1000);
  }

  var events = [];
  getSpaceSettings().forEach(function(space) {
    var spaceId = space.id;
    if (!space.calendarId) return;
    var cal = CalendarApp.getCalendarById(space.calendarId);
    if (!cal) return;
    var raw = cal.getEvents(now, to);
    for (var i = 0; i < raw.length; i++) {
      var ev = raw[i];
      events.push({
        id:          spaceId + '::' + encodeURIComponent(ev.getId()),
        title:       ev.getTitle(),
        start:       ev.getStartTime().toISOString(),
        end:         ev.getEndTime().toISOString(),
        space:       spaceId,
        description: ev.getDescription() || ''
      });
    }
  });

  return jsonResp({ events: events });
}

// ============================================================
// ADMIN API — GET ROW BY ID
// ============================================================

function getAdminRow(e) {
  var rowId = (e && e.parameter && e.parameter.id) ? String(e.parameter.id) : '';

  if (!isAdminSessionAuthorized(e)) return jsonResp({ error: 'Unauthorized' });
  if (!rowId)                       return jsonResp({ error: 'Missing row ID' });

  var sheet = getSheet();
  if (!sheet) return jsonResp({ error: 'Sheet not found' });

  var row = findRowById(sheet, rowId);
  if (!row) return jsonResp({ error: 'Request not found' });

  return jsonResp({ row: row });
}

// ============================================================
// ADMIN API — GET ALL ROWS (dashboard)
// ============================================================

function getPendingRows(e) {
  if (!isAdminSessionAuthorized(e)) return jsonResp({ error: 'Unauthorized' });

  var sheet = getSheet();
  if (!sheet) return jsonResp({ rows: [] });

  var today  = new Date();
  today.setHours(0, 0, 0, 0);

  var values     = sheet.getDataRange().getValues();
  var rows       = [];

  for (var i = 1; i < values.length; i++) {
    var r  = values[i];
    var id = String(r[COL.ROW_ID - 1] || '');
    if (!id) continue;

    var dateStr = normalizeDate(r[COL.DATE - 1]);
    var rowDate = dateStr ? new Date(dateStr + 'T00:00:00') : null;

    if (rowDate && rowDate < today) {
      continue;
    }

    rows.push({
      id:            id,
      teacherEmail:  r[COL.SUBMITTED_BY   - 1],
      teacherName:   r[COL.TEACHER_NAME   - 1],
      gradeLevel:    r[COL.GRADE_LEVEL    - 1],
      purpose:       r[COL.PURPOSE        - 1],
      spaceId:       r[COL.SPACE          - 1],
      spaceName:     getSpaceLabel(r[COL.SPACE - 1]),
      date:          dateStr,
      startTime:     normalizeTime(r[COL.START_TIME - 1]),
      endTime:       normalizeTime(r[COL.END_TIME   - 1]),
      status:        String(r[COL.STATUS - 1] || ''),
      conflictNotes: String(r[COL.CONFLICT_NOTES - 1] || ''),
      groupId:       String(r[COL.GROUP_ID - 1] || ''),
      timestamp:     r[COL.TIMESTAMP - 1] ? new Date(r[COL.TIMESTAMP - 1]).toISOString() : ''
    });
  }

  // Newest first
  rows.sort(function(a, b) { return new Date(b.timestamp) - new Date(a.timestamp); });
  return jsonResp({ rows: rows });
}

// ============================================================
// ADMIN API — APPROVE
// ============================================================

function approveRowApi(data) {
  if (!isAdminDataAuthorized(data)) return jsonResp({ error: 'Unauthorized' });
  if (!data.id) return jsonResp({ error: 'Missing row ID' });

  return withReservationLock(function() { return approveRowLocked(data); });
}

function approveRowLocked(data) {
  var sheet = getSheet();
  if (!sheet) return jsonResp({ error: 'Sheet not found' });

  var row = findRowById(sheet, data.id);
  if (!row) return jsonResp({ error: 'Request not found' });
  if (row.status === 'Cancelled') return jsonResp({ error: 'This reservation was cancelled and cannot be changed.' });

  var statusCell = sheet.getRange(row.rowIndex, COL.STATUS);
  if (statusCell.getValue() === 'Approved') {
    return jsonResp({ success: true, message: 'Already approved' });
  }

  // Re-check for conflict at approval time
  var conflict = checkConflict(row.spaceId, row.date, row.startTime, row.endTime);
  if (conflict) {
    statusCell.setValue('CONFLICT').setBackground('#FEE2E2').setFontColor('#991B1B').setFontWeight('bold');
    sheet.getRange(row.rowIndex, COL.CONFLICT_NOTES)
      .setValue('Conflicts with: ' + conflict).setBackground('#FEE2E2').setFontColor('#991B1B');
    return jsonResp({ error: 'conflict', conflictNotes: conflict });
  }

  // Create calendar event
  var startDt = parseDateTime(row.date, row.startTime);
  var endDt   = parseDateTime(row.date, row.endTime);
  var calNote = '';
  try {
    var calId = getCalendarId(row.spaceId);
    var cal = calId ? CalendarApp.getCalendarById(calId) : null;
    if (cal) {
      var evt = cal.createEvent(
        reservationEventTitle(row),
        startDt, endDt,
        { description: reservationEventDescription(row) }
      );
      try { evt.setTag(OVERRIDE_TAG_KEY, String(row.id)); } catch (err) {}
      evt.addGuest(row.teacherEmail);
      addSpaceInviteGuests(evt, row.spaceId);
    }
  } catch (err) {
    calNote = 'Calendar event could not be created automatically: ' + err.message;
  }

  // Update sheet
  statusCell.setValue('Approved').setBackground('#DCFCE7').setFontColor('#166534').setFontWeight('normal');
  sheet.getRange(row.rowIndex, COL.APPROVE).setValue(true).setBackground('#DCFCE7');

  // Check for other-space events on the same day (FYI only)
  var fyiEvents  = getOtherSpaceEventsOnDate(row.spaceId, row.date);
  var fyiSection = '';
  if (fyiEvents.length > 0) {
    fyiSection =
      '\nℹ️ FYI — OTHER SPACES HAVE EVENTS ON THIS DAY\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      fyiEvents.join('\n') + '\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      'These are at different spaces and do not affect your reservation.\n';
  }

  // Email teacher
  MailApp.sendEmail({
    to: row.teacherEmail,
    subject: '✅ Reservation Approved — ' + row.spaceName + ' on ' + formatDateLong(row.date),
    body:
      'Hi ' + row.teacherName + ',\n\n' +
      'Great news! Your space reservation has been approved.\n\n' +
      'APPROVED RESERVATION\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      'Space:    ' + row.spaceName + '\n' +
      'Purpose:  ' + row.purpose   + '\n' +
      'Grade:    ' + row.gradeLevel + '\n' +
      'Date:     ' + formatDateLong(row.date) + '\n' +
      'Time:     ' + formatTime12(row.startTime) + ' – ' + formatTime12(row.endTime) + '\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
      'This reservation is now on the SLAM Reservations calendar.\n' +
      (calNote ? '\nNote: ' + calNote + '\n' : '') +
      fyiSection +
      (isCafeSpace(row.spaceId, row.spaceName) ? '\n' + cafeCleanupReminder() + '\n' : '') +
      '\n— SLAM Athletics Administration'
  });

  return jsonResp({ success: true });
}

function withReservationLock(work) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return work();
  } finally {
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}

function cancelRowApi(data) {
  var session = verifyAdminSession(data && data.adminSession);
  if (!session.valid) return jsonResp({ error: 'Unauthorized' });
  if (!data.id) return jsonResp({ error: 'Missing row ID' });
  return withReservationLock(function() {
    var sheet = getSheet();
    var row = sheet && findRowById(sheet, data.id);
    if (!row) return jsonResp({ error: 'Request not found' });
    if (row.status === 'Cancelled') return jsonResp({ success: true, cancellation: row.cancellation });
    if (['Approved', 'Pending', 'CONFLICT', 'CONFLICT - Notified'].indexOf(row.status) < 0) {
      return jsonResp({ error: 'This reservation cannot be cancelled.' });
    }

    var log = parseOverrideLog(readOverrideLogCell(sheet, row.rowIndex));
    var outcome;
    try {
      outcome = removeReservationEvent(sheet, row, log && log.reservationEventId);
    } catch (err) {
      outcome = 'Check the space calendar. Event removal could not be verified.';
    }
    var audit = 'Cancelled by ' + session.email + ' at ' + new Date().toISOString() + '. ' + outcome;
    sheet.getRange(row.rowIndex, COL.APPROVE).setValue(false);
    var statusCell = sheet.getRange(row.rowIndex, COL.STATUS);
    var priorNote = statusCell.getNote();
    statusCell.setNote(priorNote ? priorNote + '\n' + audit : audit).setBackground('#E5E7EB')
      .setFontColor('#374151').setFontWeight('bold').setValue('Cancelled');
    return jsonResp({ success: true, cancellation: statusCell.getNote() });
  });
}

function removeReservationEvent(sheet, row, storedId) {
  var calendarId = getCalendarId(row.spaceId);
  var calendar = calendarId && CalendarApp.getCalendarById(calendarId);
  if (!calendar) throw new Error('Calendar unavailable');
  var start = parseDateTime(row.date, row.startTime);
  var end = parseDateTime(row.date, row.endTime);
  var candidates = storedId ? [calendar.getEventById(storedId)].filter(Boolean) : calendar.getEvents(start, end);
  var matches = candidates.filter(function(event) {
    if (event.isRecurringEvent() || event.isAllDayEvent()) return false;
    var tag = event.getTag(OVERRIDE_TAG_KEY);
    if (tag) return tag === String(row.id);
    return event.getTitle() === reservationEventTitle(row) &&
      event.getDescription() === reservationEventDescription(row) &&
      +event.getStartTime() === +start && +event.getEndTime() === +end;
  });
  if (!matches.length) {
    if (storedId && !candidates.length) return 'Reservation event already absent from the space calendar.';
    if (!storedId && row.status !== 'Approved' && !candidates.length) return 'No calendar event found.';
    return 'No verified reservation event found. Check the space calendar.';
  }
  var event = matches[0];
  var legacyMatch = !storedId && !event.getTag(OVERRIDE_TAG_KEY);
  if (matches.length !== 1 || (legacyMatch && (row.status !== 'Approved' || hasIdenticalApproval(sheet, row)))) {
    return 'Event ownership is ambiguous. Check the space calendar.';
  }
  if (hasAdvancedCalendar()) {
    // CalendarApp returns an iCalUID. Resolve the API id, including for imported UIDs.
    var items = Calendar.Events.list(calendarId, { iCalUID: event.getId(), maxResults: 2 }).items || [];
    if (items.length !== 1 || items[0].recurrence || items[0].recurringEventId) {
      return 'Calendar event identity could not be verified. Check the space calendar.';
    }
    try { Calendar.Events.remove(calendarId, items[0].id, { sendUpdates: 'none' }); }
    catch (err) { if (!isGoneError(err)) throw err; }
  } else {
    event.deleteEvent();
  }
  return 'Reservation event removed from the space calendar.';
}

// Legacy approvals lack row tags, so identical approved requests cannot be distinguished.
function hasIdenticalApproval(sheet, row) {
  return sheet.getDataRange().getValues().slice(1).some(function(r) {
    return String(r[COL.ROW_ID - 1]) !== String(row.id) && r[COL.STATUS - 1] === 'Approved' &&
      r[COL.SPACE - 1] === row.spaceId && normalizeDate(r[COL.DATE - 1]) === row.date &&
      normalizeTime(r[COL.START_TIME - 1]) === row.startTime && normalizeTime(r[COL.END_TIME - 1]) === row.endTime &&
      r[COL.TEACHER_NAME - 1] === row.teacherName && r[COL.SUBMITTED_BY - 1] === row.teacherEmail &&
      r[COL.GRADE_LEVEL - 1] === row.gradeLevel && r[COL.PURPOSE - 1] === row.purpose;
  });
}

// Shared title/description format for reservation events on a space calendar
// (used by approveRowApi and overrideApproveRowApi so they never drift apart).
function reservationEventTitle(row) {
  return row.spaceName + ' — ' + row.teacherName + ' (' + row.gradeLevel + ')';
}

function reservationEventDescription(row) {
  return 'Purpose: ' + row.purpose + '\nRequested by: ' + row.teacherEmail;
}

// ============================================================
// ADMIN API — DENY
// ============================================================

function denyRowApi(data) {
  if (!isAdminDataAuthorized(data)) return jsonResp({ error: 'Unauthorized' });
  if (!data.id) return jsonResp({ error: 'Missing row ID' });

  return withReservationLock(function() { return denyRowLocked(data); });
}

function denyRowLocked(data) {
  var sheet = getSheet();
  if (!sheet) return jsonResp({ error: 'Sheet not found' });

  var row = findRowById(sheet, data.id);
  if (!row) return jsonResp({ error: 'Request not found' });
  if (row.status === 'Cancelled') return jsonResp({ error: 'This reservation was cancelled and cannot be changed.' });

  var reason = (data.reason || '').trim() || 'No reason provided.';

  sheet.getRange(row.rowIndex, COL.STATUS)
    .setValue('Denied')
    .setBackground('#E5E7EB').setFontColor('#374151').setFontWeight('bold');

  var denyEmail = buildEmail(
    'Hi ' + row.teacherName + ',\n\n' +
    'Unfortunately, your space reservation request has been denied.\n\n' +
    'REQUEST DETAILS\n' +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
    'Space:    ' + row.spaceName  + '\n' +
    'Purpose:  ' + row.purpose    + '\n' +
    'Grade:    ' + row.gradeLevel + '\n' +
    'Date:     ' + formatDateLong(row.date) + '\n' +
    'Time:     ' + formatTime12(row.startTime) + ' – ' + formatTime12(row.endTime) + '\n' +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
    'REASON\n' +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
    reason + '\n' +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
    'Please submit a new request if needed: ' + SITE_URL + '\n\n' +
    '— SLAM Athletics Administration',
    [{ url: SITE_URL, label: 'Submit New Request' }]
  );
  MailApp.sendEmail({ to: row.teacherEmail, subject: '❌ Reservation Request Denied — ' + row.spaceName + ' on ' + formatDateLong(row.date), body: denyEmail.body, htmlBody: denyEmail.htmlBody });

  return jsonResp({ success: true });
}

// ============================================================
// ADMIN API — SEND CONFLICT EMAIL
// ============================================================

function sendConflictEmailApi(data) {
  if (!isAdminDataAuthorized(data)) return jsonResp({ error: 'Unauthorized' });
  if (!data.id) return jsonResp({ error: 'Missing row ID' });

  return withReservationLock(function() { return sendConflictEmailLocked(data); });
}

function sendConflictEmailLocked(data) {
  var sheet = getSheet();
  if (!sheet) return jsonResp({ error: 'Sheet not found' });

  var row = findRowById(sheet, data.id);
  if (!row) return jsonResp({ error: 'Request not found' });
  if (row.status === 'Cancelled') return jsonResp({ error: 'This reservation was cancelled and cannot be changed.' });

  var conflictEmail = buildEmail(
    'Hi ' + row.teacherName + ',\n\n' +
    'Unfortunately, your space reservation request has a scheduling conflict and cannot be approved at this time.\n\n' +
    'YOUR REQUEST\n' +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
    'Space:    ' + row.spaceName  + '\n' +
    'Purpose:  ' + row.purpose    + '\n' +
    'Grade:    ' + row.gradeLevel + '\n' +
    'Date:     ' + formatDateLong(row.date) + '\n' +
    'Time:     ' + formatTime12(row.startTime) + ' – ' + formatTime12(row.endTime) + '\n' +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
    (row.conflictNotes ? 'CONFLICT\n' + row.conflictNotes + '\n\n' : '') +
    'Submit a new request for a different time or date: ' + SITE_URL + '\n\n' +
    '— SLAM Athletics Administration',
    [{ url: SITE_URL, label: 'Submit New Request' }]
  );
  MailApp.sendEmail({ to: row.teacherEmail, subject: '⚠️ Reservation Conflict — ' + row.spaceName + ' on ' + formatDateLong(row.date), body: conflictEmail.body, htmlBody: conflictEmail.htmlBody });

  sheet.getRange(row.rowIndex, COL.STATUS)
    .setValue('CONFLICT - Notified').setBackground('#FECACA').setFontColor('#7F1D1D');

  return jsonResp({ success: true });
}

// ============================================================
// ADMIN API — OVERRIDE & APPROVE
// ------------------------------------------------------------
// Approves a CONFLICT request by cancelling ONLY the conflicting
// occurrences on that date in that space's calendar, then adding the
// reservation to the space calendar.
//
// Safety rules (do not loosen without reading the tests in test/):
//  * NO email of any kind: no MailApp/GmailApp, no guests on the new
//    event, and every Calendar API mutation uses sendUpdates:'none'.
//  * Uses the Advanced Calendar service (Calendar.Events.*) so every
//    occurrence has its own instance id. A recurring occurrence is
//    cancelled with Events.patch({status:'cancelled'}) on the INSTANCE
//    id, which creates a one-off exception and leaves the series and
//    all other dates untouched. A series master (an event with a
//    `recurrence` rule) is never patched or removed.
//  * Only touches events that the admin confirmed in the dialog AND
//    still overlap the request window on that date in that space.
//    Any new, unconfirmed conflict aborts the whole call with no changes.
//  * Idempotent: guarded by LockService; the reservation event id and
//    every bumped occurrence are written to the Override Log column
//    (col P) before/after each step so a retry resumes cleanly.
// ============================================================

var OVERRIDE_LOG_HEADER = 'Override Log';
var OVERRIDE_TAG_KEY    = 'slamReservationRowId';

function previewOverrideApi(data) {
  if (!isAdminDataAuthorized(data)) return jsonResp({ error: 'Unauthorized' });
  if (!data.id) return jsonResp({ error: 'Missing row ID' });
  if (!hasAdvancedCalendar()) return jsonResp({ error: advancedCalendarMissingMessage() });

  var sheet = getSheet();
  if (!sheet) return jsonResp({ error: 'Sheet not found' });
  var row = findRowById(sheet, data.id);
  if (!row) return jsonResp({ error: 'Request not found' });
  if (row.status === 'Cancelled') return jsonResp({ error: 'This reservation was cancelled and cannot be changed.' });
  if (row.status === 'Denied') return jsonResp({ error: 'This request was denied. Override is not available.' });

  // Read-only: nothing below writes to the sheet or any calendar.
  var log  = parseOverrideLog(readOverrideLogCell(sheet, row.rowIndex));
  var cand = getOverrideCandidates(row, log && log.reservationEventId ? [log.reservationEventId] : []);
  return jsonResp({
    success:   true,
    id:        row.id,
    status:    row.status,
    spaceId:   row.spaceId,
    spaceName: row.spaceName,
    date:      row.date,
    startTime: row.startTime,
    endTime:   row.endTime,
    bump:      cand.bump,
    keep:      cand.keep
  });
}

function overrideApproveRowApi(data) {
  var session = verifyAdminSession(data && data.adminSession);
  if (!session.valid) return jsonResp({ error: 'Unauthorized' });
  if (!data.id) return jsonResp({ error: 'Missing row ID' });
  if (!hasAdvancedCalendar()) return jsonResp({ error: advancedCalendarMissingMessage() });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    return jsonResp({ error: 'busy', message: 'Another approval is running. Please try again in a moment.' });
  }

  try {
    var sheet = getSheet();
    if (!sheet) return jsonResp({ error: 'Sheet not found' });
    var row = findRowById(sheet, data.id);
    if (!row) return jsonResp({ error: 'Request not found' });
    if (row.status === 'Cancelled') return jsonResp({ error: 'This reservation was cancelled and cannot be changed.' });

    var log = parseOverrideLog(readOverrideLogCell(sheet, row.rowIndex));

    if (row.status === 'Approved') {
      if (log && log.state === 'done') return jsonResp(overrideSuccessPayload(log, true));
      if (!log) return jsonResp({ success: true, alreadyApproved: true, message: 'Already approved (no override needed).' });
      // status Approved but log not finished: fall through and finish the run.
    }
    if (row.status === 'Denied') return jsonResp({ error: 'This request was denied. Override is not available.' });

    var confirmed = parseConfirmedIds(data.confirmedIds);
    var ownIds    = log && log.reservationEventId ? [log.reservationEventId] : [];
    var cand      = getOverrideCandidates(row, ownIds);

    // Abort with NO changes if anything conflicts that the admin did not confirm.
    var unconfirmed = cand.bump.filter(function(o) { return confirmed.indexOf(o.id) === -1; });
    if (unconfirmed.length) {
      overrideLogLine('ABORT row ' + row.id + ': ' + unconfirmed.length + ' unconfirmed conflict(s): ' +
        unconfirmed.map(function(o) { return o.title + ' ' + o.start + '-' + o.end + ' [' + o.id + ']'; }).join('; '));
      return jsonResp({
        error:       'new_conflicts',
        message:     'New conflicts appeared since you opened the dialog. Nothing was changed — please review and confirm again.',
        unconfirmed: unconfirmed,
        bump:        cand.bump,
        keep:        cand.keep
      });
    }

    var nowIso = new Date().toISOString();
    if (!log) {
      log = {
        v: 1,
        type: 'override-approve',
        rowId: String(row.id),
        space: row.spaceId,
        calendarId: cand.calendarId,
        request: { date: row.date, start: row.startTime, end: row.endTime },
        admin: session.email,
        startedAt: nowIso,
        state: 'in-progress',
        reservationEventId: '',
        bumped: [],
        runs: []
      };
    }
    log.state = 'in-progress';
    log.runs = log.runs || [];
    log.runs.push({ at: nowIso, admin: session.email });

    // 1. Record the plan BEFORE mutating anything (so a crash still leaves an audit trail).
    cand.bump.forEach(function(o) {
      var entry = findLogEntry(log, o.id);
      if (!entry) {
        entry = {
          title: o.title, date: o.date, start: o.start, end: o.end,
          calendarId: cand.calendarId, eventId: o.id,
          recurringEventId: o.recurringEventId, iCalUID: o.iCalUID,
          status: 'pending'
        };
        log.bumped.push(entry);
      }
    });
    ensureOverrideLogColumn(sheet);
    writeOverrideLog(sheet, row.rowIndex, log);

    // 2. Cancel the confirmed, still-overlapping occurrences (instance-only).
    cand.bump.forEach(function(o) {
      var entry  = findLogEntry(log, o.id);
      var result = cancelOccurrence(cand.calendarId, o.id, row);
      entry.status = result.status;
      if (result.reason) entry.reason = result.reason;
      entry.at = new Date().toISOString();
      overrideLogLine(result.status.toUpperCase() + ' row ' + row.id + ': "' + o.title + '" ' + o.date + ' ' +
        o.start + '-' + o.end + ' cal=' + cand.calendarId + ' id=' + o.id +
        (o.recurringEventId ? ' series=' + o.recurringEventId : '') + (result.reason ? ' (' + result.reason + ')' : ''));
    });
    // Entries planned by an earlier, interrupted run that no longer show up as conflicts.
    log.bumped.forEach(function(entry) {
      if (entry.status !== 'pending') return;
      entry.status = isEventCancelled(cand.calendarId, entry.eventId) ? 'removed' : 'skipped';
      if (entry.status === 'skipped') entry.reason = 'no longer overlaps';
      entry.at = new Date().toISOString();
    });
    writeOverrideLog(sheet, row.rowIndex, log);

    // 3. Add the reservation to the space calendar (once).
    var reservationEventId = ensureReservationEvent(sheet, row, log, cand);

    // 4. Approve on the sheet — same status value/colors as normal approve.
    sheet.getRange(row.rowIndex, COL.STATUS)
      .setValue('Approved').setBackground('#DCFCE7').setFontColor('#166534').setFontWeight('normal')
      .setNote('Approved (Override) by ' + log.admin + ' — see Override Log column. No emails were sent.');
    sheet.getRange(row.rowIndex, COL.APPROVE).setValue(true).setBackground('#DCFCE7');

    log.state = 'done';
    log.completedAt = new Date().toISOString();
    log.reservationEventId = reservationEventId;
    writeOverrideLog(sheet, row.rowIndex, log);
    overrideLogLine('DONE row ' + row.id + ': reservation event ' + reservationEventId + ', ' +
      log.bumped.filter(function(b) { return b.status === 'removed'; }).length + ' occurrence(s) removed');

    var payload = overrideSuccessPayload(log, false);
    payload.keep = cand.keep;
    return jsonResp(payload);
  } catch (err) {
    overrideLogLine('ERROR row ' + data.id + ': ' + (err && err.message ? err.message : err));
    return jsonResp({ error: 'Override failed: ' + (err && err.message ? err.message : String(err)) + '. It is safe to try again.' });
  } finally {
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}

// Lists every event on the request's date in the request's space calendar
// and splits them into:
//   bump — timed occurrences that overlap the request window (removable)
//   keep — overlapping things we never remove (all-day events, series masters)
//   own  — this request's own reservation event (never removed)
function getOverrideCandidates(row, ownIds) {
  var calendarId = getCalendarId(row.spaceId);
  if (!calendarId) throw new Error('No calendar configured for space ' + row.spaceId);

  var reqStart = parseDateTime(row.date, row.startTime);
  var reqEnd   = parseDateTime(row.date, row.endTime);
  var dayStart = parseDateTime(row.date, '00:00');
  var dayEnd   = new Date(dayStart.getTime());
  dayEnd.setDate(dayEnd.getDate() + 1);

  var items = [];
  var pageToken;
  do {
    var opts = {
      timeMin: dayStart.toISOString(),
      timeMax: dayEnd.toISOString(),
      singleEvents: true,     // expand recurring series into per-date instances
      showDeleted: false,
      maxResults: 250
    };
    if (pageToken) opts.pageToken = pageToken;
    var resp = Calendar.Events.list(calendarId, opts) || {};
    items = items.concat(resp.items || []);
    pageToken = resp.nextPageToken;
  } while (pageToken);

  var out = { calendarId: calendarId, bump: [], keep: [], own: [] };
  items.forEach(function(item) {
    if (!item || item.status === 'cancelled') return;
    if (isOwnReservationEvent(item, row, ownIds || [])) { out.own.push(item); return; }

    if (item.start && item.start.date && !item.start.dateTime) {
      out.keep.push(describeOccurrence(item, 'all-day event (never removed by override)'));
      return;
    }
    var s = new Date(item.start && item.start.dateTime);
    var e = new Date(item.end && item.end.dateTime);
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return;
    if (!(s < reqEnd && e > reqStart)) return;                 // same day, no overlap
    if (normalizeDate(s) !== row.date) return;                  // different date (multi-day edge)
    if (item.recurrence && item.recurrence.length) {
      out.keep.push(describeOccurrence(item, 'recurring series (never removed by override)'));
      return;
    }
    out.bump.push(describeOccurrence(item));
  });
  out.bump.sort(function(a, b) { return a.startIso < b.startIso ? -1 : a.startIso > b.startIso ? 1 : 0; });
  return out;
}

function describeOccurrence(item, keepReason) {
  var allDay = !!(item.start && item.start.date && !item.start.dateTime);
  var s = allDay ? null : new Date(item.start.dateTime);
  var e = allDay ? null : new Date(item.end.dateTime);
  var d = {
    id:               String(item.id || ''),
    recurringEventId: String(item.recurringEventId || ''),
    iCalUID:          String(item.iCalUID || ''),
    recurring:        !!item.recurringEventId,
    title:            String(item.summary || '(no title)'),
    date:             allDay ? String(item.start.date) : normalizeDate(s),
    start:            allDay ? '' : normalizeTime(s),
    end:              allDay ? '' : normalizeTime(e),
    startIso:         allDay ? '' : s.toISOString(),
    endIso:           allDay ? '' : e.toISOString(),
    allDay:           allDay
  };
  if (keepReason) d.reason = keepReason;
  return d;
}

function isOwnReservationEvent(item, row, ownIds) {
  var priv = (item.extendedProperties && item.extendedProperties['private']) || {};
  if (priv[OVERRIDE_TAG_KEY]) return String(priv[OVERRIDE_TAG_KEY]) === String(row.id);
  for (var i = 0; i < ownIds.length; i++) {
    var own = String(ownIds[i] || '');
    if (!own) continue;
    if (own === String(item.iCalUID || '') || own === String(item.id || '')) return true;
    if (own.replace(/@google\.com$/, '') === String(item.id || '')) return true;
  }
  // An identical event created by an earlier approval of this same row.
  if (!item.recurringEventId && item.start && item.start.dateTime &&
      String(item.summary || '') === reservationEventTitle(row) &&
      new Date(item.start.dateTime).getTime() === parseDateTime(row.date, row.startTime).getTime() &&
      new Date(item.end.dateTime).getTime()   === parseDateTime(row.date, row.endTime).getTime()) {
    return true;
  }
  return false;
}

// Cancels exactly one occurrence. Re-reads the event first and refuses to
// touch series masters, other dates, or anything that no longer overlaps.
// Returns { status: 'removed' | 'already-removed' | 'skipped', reason? }.
function cancelOccurrence(calendarId, eventId, row) {
  var ev;
  try {
    ev = Calendar.Events.get(calendarId, eventId);
  } catch (err) {
    if (isGoneError(err)) return { status: 'already-removed' };
    throw err;
  }
  if (!ev || ev.status === 'cancelled') return { status: 'already-removed' };
  if (ev.recurrence && ev.recurrence.length) return { status: 'skipped', reason: 'is a recurring series master' };
  if (ev.recurringEventId && ev.id === ev.recurringEventId) return { status: 'skipped', reason: 'is a recurring series master' };
  if (!ev.start || !ev.start.dateTime) return { status: 'skipped', reason: 'all-day event' };

  var s = new Date(ev.start.dateTime), e = new Date(ev.end.dateTime);
  if (normalizeDate(s) !== row.date) return { status: 'skipped', reason: 'not on ' + row.date };
  if (!(s < parseDateTime(row.date, row.endTime) && e > parseDateTime(row.date, row.startTime))) {
    return { status: 'skipped', reason: 'no longer overlaps' };
  }

  try {
    if (ev.recurringEventId) {
      // One occurrence of a recurring series: mark only this instance cancelled.
      Calendar.Events.patch({ status: 'cancelled' }, calendarId, ev.id, { sendUpdates: 'none' });
    } else {
      // Stand-alone event: delete it (it stays restorable from Calendar's Trash).
      Calendar.Events.remove(calendarId, ev.id, { sendUpdates: 'none' });
    }
  } catch (err) {
    if (isGoneError(err)) return { status: 'already-removed' };
    throw err;
  }
  return { status: 'removed' };
}

function isEventCancelled(calendarId, eventId) {
  try {
    var ev = Calendar.Events.get(calendarId, eventId);
    return !ev || ev.status === 'cancelled';
  } catch (err) {
    if (isGoneError(err)) return true;
    throw err;
  }
}

function isGoneError(err) {
  var msg = String(err && err.message ? err.message : err);
  return /\b(404|410)\b|not found|has been deleted|resource.*deleted/i.test(msg);
}

// Creates the reservation event on the space calendar exactly once.
// Same title/description as approveRowApi, but NO guests and NO invites.
function ensureReservationEvent(sheet, row, log, cand) {
  if (cand.own.length) {
    var existing = cand.own[0];
    return String(existing.iCalUID || existing.id);
  }
  var cal = CalendarApp.getCalendarById(cand.calendarId);
  if (!cal) throw new Error('Could not open calendar for ' + row.spaceName);
  var evt = cal.createEvent(
    reservationEventTitle(row),
    parseDateTime(row.date, row.startTime),
    parseDateTime(row.date, row.endTime),
    { description: reservationEventDescription(row) }
  );
  try { evt.setTag(OVERRIDE_TAG_KEY, String(row.id)); } catch (err) {}
  var id = String(evt.getId());
  log.reservationEventId = id;
  log.reservationEventCreatedAt = new Date().toISOString();
  writeOverrideLog(sheet, row.rowIndex, log);   // persist immediately so a retry never duplicates
  overrideLogLine('CREATED row ' + row.id + ': reservation event ' + id + ' on ' + cand.calendarId);
  return id;
}

function overrideSuccessPayload(log, alreadyDone) {
  return {
    success: true,
    alreadyDone: !!alreadyDone,
    status: 'Approved',
    override: true,
    reservationEventId: log.reservationEventId,
    bumped: (log.bumped || []).map(function(b) {
      return { id: b.eventId, title: b.title, date: b.date, start: b.start, end: b.end, status: b.status, recurring: !!b.recurringEventId };
    })
  };
}

function parseConfirmedIds(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String);
  var str = String(value);
  try {
    var parsed = JSON.parse(str);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch (err) {}
  return str.split(',').map(function(s) { return s.trim(); }).filter(String);
}

function findLogEntry(log, eventId) {
  for (var i = 0; i < log.bumped.length; i++) {
    if (log.bumped[i].eventId === eventId) return log.bumped[i];
  }
  return null;
}

function ensureOverrideLogColumn(sheet) {
  if (sheet.getMaxColumns() < COL.OVERRIDE_LOG) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), COL.OVERRIDE_LOG - sheet.getMaxColumns());
  }
  var header = sheet.getRange(1, COL.OVERRIDE_LOG);
  var value  = header.getValue();
  if (value === OVERRIDE_LOG_HEADER) return;
  if (value !== '' && value !== null && value !== undefined) {
    throw new Error('Column ' + COL.OVERRIDE_LOG + ' header is "' + value + '", expected "' + OVERRIDE_LOG_HEADER + '". Not overwriting it.');
  }
  header.setValue(OVERRIDE_LOG_HEADER).setFontWeight('bold').setBackground('#0B0B0B').setFontColor('#FFFFFF');
}

function readOverrideLogCell(sheet, rowIndex) {
  if (sheet.getMaxColumns() < COL.OVERRIDE_LOG) return '';
  return sheet.getRange(rowIndex, COL.OVERRIDE_LOG).getValue();
}

function parseOverrideLog(value) {
  if (!value) return null;
  try {
    var log = JSON.parse(String(value));
    if (log && log.type === 'override-approve') { log.bumped = log.bumped || []; return log; }
  } catch (err) {}
  return null;
}

function summarizeOverrideLog(log) {
  if (!log) return null;
  return {
    state: log.state,
    admin: log.admin,
    completedAt: log.completedAt || '',
    reservationEventId: log.reservationEventId || '',
    removedCount: (log.bumped || []).filter(function(b) { return b.status === 'removed' || b.status === 'already-removed'; }).length
  };
}

// Cell value = JSON (machine-readable, used for retries);
// cell note  = plain-English summary for undoing by hand.
function writeOverrideLog(sheet, rowIndex, log) {
  var lines = [
    'OVERRIDE & APPROVE (' + log.state + ')',
    'By: ' + log.admin + ' · started ' + log.startedAt + (log.completedAt ? ' · done ' + log.completedAt : ''),
    'Calendar: ' + log.calendarId,
    'Reservation event: ' + (log.reservationEventId || '(not created yet)'),
    'Bumped occurrences (' + log.bumped.length + '):'
  ];
  log.bumped.forEach(function(b) {
    lines.push('• ' + b.title + ' | ' + b.date + ' ' + formatTime12(b.start) + '–' + formatTime12(b.end) +
      ' | ' + b.status + (b.reason ? ' (' + b.reason + ')' : '') +
      ' | event ' + b.eventId + (b.recurringEventId ? ' | series ' + b.recurringEventId + ' (only this date)' : ''));
  });
  lines.push('No emails or calendar notifications were sent.');
  sheet.getRange(rowIndex, COL.OVERRIDE_LOG).setValue(JSON.stringify(log)).setNote(lines.join('\n'));
}

function overrideLogLine(msg) {
  var line = '[override] ' + msg;
  try { Logger.log(line); } catch (err) {}
  try { console.log(line); } catch (err) {}
}

function hasAdvancedCalendar() {
  return typeof Calendar !== 'undefined' && Calendar && Calendar.Events;
}

function advancedCalendarMissingMessage() {
  return 'Override needs the Advanced Google Calendar service. In the Apps Script editor: Services (+) → Google Calendar API → Add, then redeploy.';
}

// ============================================================
// ADMIN API — SPACE SETTINGS
// ============================================================

function getSpacesApi(e) {
  var token = (e && e.parameter && e.parameter.token) ? String(e.parameter.token) : '';
  var ok = isAdminSessionAuthorized(e) || verifyToken(token).valid;
  if (!ok) return jsonResp({ error: 'Unauthorized' });

  return jsonResp({
    success: true,
    spaces: getSpaceSettings().map(function(space) {
      return {
        id: space.id,
        label: space.label,
        color: space.color
      };
    })
  });
}

function getSpaceSettingsApi(e) {
  if (!isAdminSessionAuthorized(e)) return jsonResp({ error: 'Unauthorized' });
  if (!verifyLocationPin(e && e.parameter && e.parameter.locationPin)) return jsonResp({ error: 'Invalid location manager PIN' });

  return jsonResp({
    success: true,
    spaces: getSpaceSettings()
  });
}

function saveSpaceSettingsApi(data) {
  if (!isAdminDataAuthorized(data)) return jsonResp({ error: 'Unauthorized' });
  if (!verifyLocationPin(data.locationPin)) return jsonResp({ error: 'Invalid location manager PIN' });

  var spaces = normalizeSpaceSettings(data.spaces || []);
  if (!spaces.length) return jsonResp({ error: 'At least one location is required.' });

  PropertiesService.getScriptProperties()
    .setProperty(SPACE_SETTINGS_KEY, JSON.stringify(spaces));

  return jsonResp({ success: true, spaces: spaces });
}

function getDefaultSpaces() {
  return Object.keys(CALENDAR_IDS).map(function(spaceId) {
    return {
      id: spaceId,
      label: SPACE_LABELS[spaceId] || spaceId,
      color: SPACE_COLORS[spaceId] || '#888B8D',
      calendarId: CALENDAR_IDS[spaceId] || '',
      notificationEmails: ADMIN_EMAIL
    };
  });
}

function getSpaceSettings() {
  var defaults = getDefaultSpaces();
  var legacyNotifications = getLegacyNotificationSettings();
  defaults.forEach(function(space) {
    if (legacyNotifications[space.id]) space.notificationEmails = legacyNotifications[space.id];
  });

  try {
    var raw = PropertiesService.getScriptProperties().getProperty(SPACE_SETTINGS_KEY);
    if (!raw) return defaults;
    var saved = normalizeSpaceSettings(JSON.parse(raw));
    return saved.length ? saved : defaults;
  } catch (err) {
    return defaults;
  }
}

function normalizeSpaceSettings(spaces) {
  var seen = {};
  var cleaned = [];
  if (!Array.isArray(spaces)) return cleaned;

  spaces.forEach(function(space) {
    var label = String(space && space.label || '').trim();
    var id = String(space && space.id || '').trim().toLowerCase();
    if (!id && label) id = slugifySpaceId(label);
    id = slugifySpaceId(id);
    if (!id || !label || seen[id]) return;

    var color = String(space.color || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) color = '#888B8D';

    cleaned.push({
      id: id,
      label: label,
      color: color,
      calendarId: String(space.calendarId || '').trim(),
      notificationEmails: normalizeEmailList(space.notificationEmails || space.notificationEmail || '').join(', ')
    });
    seen[id] = true;
  });

  return cleaned;
}

function slugifySpaceId(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function verifyLocationPin(pin) {
  var expected = getLocationPin();
  if (!expected) return false;
  return String(pin || '') === expected;
}

function getSpaceById(spaceId) {
  var spaces = getSpaceSettings();
  for (var i = 0; i < spaces.length; i++) {
    if (spaces[i].id === spaceId) return spaces[i];
  }
  return null;
}

function getSpaceLabel(spaceId) {
  var space = getSpaceById(spaceId);
  return space ? space.label : (SPACE_LABELS[spaceId] || spaceId);
}

function getCalendarId(spaceId) {
  var space = getSpaceById(spaceId);
  return space ? space.calendarId : (CALENDAR_IDS[spaceId] || '');
}

function addSpaceInviteGuests(evt, spaceId) {
  if (!evt || !CALENDAR_INVITE_SPACES[spaceId]) return;
  CALENDAR_INVITE_GUESTS.forEach(function(email) {
    evt.addGuest(email);
  });
}

// ============================================================
// ADMIN API — NOTIFICATION SETTINGS
// ============================================================

function getNotificationSettingsApi(e) {
  if (!isAdminSessionAuthorized(e)) return jsonResp({ error: 'Unauthorized' });
  if (!verifyLocationPin(e && e.parameter && e.parameter.locationPin)) return jsonResp({ error: 'Invalid location manager PIN' });

  return jsonResp({
    success: true,
    settings: getNotificationSettings()
  });
}

function saveNotificationSettingsApi(data) {
  if (!isAdminDataAuthorized(data)) return jsonResp({ error: 'Unauthorized' });
  if (!verifyLocationPin(data.locationPin)) return jsonResp({ error: 'Invalid location manager PIN' });

  var incoming = data.settings || {};
  var spaces = getSpaceSettings();
  spaces.forEach(function(space) {
    space.notificationEmails = normalizeEmailList(incoming[space.id]).join(', ');
  });

  PropertiesService.getScriptProperties()
    .setProperty(SPACE_SETTINGS_KEY, JSON.stringify(spaces));

  return jsonResp({ success: true, settings: getNotificationSettings() });
}

function getNotificationSettings() {
  var defaults = {};
  getSpaceSettings().forEach(function(space) {
    var emails = normalizeEmailList(space.notificationEmails);
    defaults[space.id] = emails.length ? emails.join(', ') : ADMIN_EMAIL;
  });
  return defaults;
}

function getLegacyNotificationSettings() {
  var settings = {};
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(NOTIFICATION_SETTINGS_KEY);
    if (!raw) return settings;
    var saved = JSON.parse(raw);
    Object.keys(saved).forEach(function(spaceId) {
      var emails = normalizeEmailList(saved[spaceId]);
      if (emails.length) settings[spaceId] = emails.join(', ');
    });
  } catch (err) {}
  return settings;
}

function getNotificationRecipients(spaceId) {
  var settings = getNotificationSettings();
  var emails = normalizeEmailList(settings[spaceId]);
  if (!emails.length) emails = [ADMIN_EMAIL];
  return emails.join(',');
}

function normalizeEmailList(value) {
  if (!value) return [];
  var raw = Array.isArray(value) ? value.join(',') : String(value);
  var seen = {};
  var emails = [];
  raw.split(/[,\n;]/).forEach(function(item) {
    var email = String(item || '').trim().toLowerCase();
    if (!email) return;
    if (email.indexOf('@') === -1) return;
    if (seen[email]) return;
    seen[email] = true;
    emails.push(email);
  });
  return emails;
}

function getNotificationAdminEmails() {
  var admins = {};
  ADMIN_EMAILS.forEach(function(email) { admins[String(email).toLowerCase()] = true; });
  var settings = getNotificationSettings();
  Object.keys(settings).forEach(function(spaceId) {
    normalizeEmailList(settings[spaceId]).forEach(function(email) {
      admins[email] = true;
    });
  });
  return Object.keys(admins);
}

// ============================================================
// AUTH & SHARED HELPERS
// ============================================================

function isAdmin(email) {
  var normalized = String(email || '').toLowerCase();
  if (!normalized.endsWith('@' + ALLOWED_DOMAIN)) return false;
  if (ADMIN_EMAILS.indexOf(normalized) !== -1) return true;
  return getNotificationAdminEmails().indexOf(normalized) !== -1;
}

function getAdminPassword() {
  return PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') || '';
}

function getLocationPin() {
  return PropertiesService.getScriptProperties().getProperty('LOCATION_SETTINGS_PIN') || '';
}

function generateSessionToken() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}

function adminLoginApi(data) {
  var email = String((data && data.email) || '').trim().toLowerCase();
  var password = String((data && data.password) || '');
  if (!email || !password) return jsonResp({ error: 'Email and password required' });
  if (!isAdmin(email)) return jsonResp({ error: 'Unauthorized' });

  var expected = getAdminPassword();
  if (!expected) {
    return jsonResp({ error: 'Admin login is not configured. Run setupAdminSecrets() in Apps Script.' });
  }
  if (password !== expected) return jsonResp({ error: 'Unauthorized' });

  var token = generateSessionToken();
  var name = email.split('@')[0].replace(/\./g, ' ').replace(/\b\w/g, function(c) { return c.toUpperCase(); });
  CacheService.getScriptCache().put(
    'admin_session_' + token,
    JSON.stringify({ email: email, name: name }),
    ADMIN_SESSION_TTL_SEC
  );
  return jsonResp({
    success: true,
    sessionToken: token,
    email: email,
    name: name,
    expiresIn: ADMIN_SESSION_TTL_SEC
  });
}

function verifyAdminSession(sessionToken) {
  if (!sessionToken) return { valid: false };
  try {
    var raw = CacheService.getScriptCache().get('admin_session_' + sessionToken);
    if (!raw) return { valid: false };
    var session = JSON.parse(raw);
    if (!session.email || !isAdmin(session.email)) return { valid: false };
    return { valid: true, email: session.email, name: session.name || session.email };
  } catch (err) {
    return { valid: false };
  }
}

function isAdminSessionAuthorized(e) {
  var session = (e && e.parameter && e.parameter.adminSession) ? String(e.parameter.adminSession) : '';
  return verifyAdminSession(session).valid;
}

function isAdminDataAuthorized(data) {
  var session = (data && data.adminSession) ? String(data.adminSession) : '';
  return verifyAdminSession(session).valid;
}

// Run once from the Apps Script editor to generate new credentials.
// View output in Executions → Logs. Credentials are stored in Script Properties only.
function setupAdminSecrets() {
  var props = PropertiesService.getScriptProperties();
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  var password = '';
  for (var i = 0; i < 20; i++) {
    password += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  var pin = String(Math.floor(100000 + Math.random() * 900000));
  props.setProperty('ADMIN_PASSWORD', password);
  props.setProperty('LOCATION_SETTINGS_PIN', pin);
  Logger.log('New admin password: ' + password);
  Logger.log('New location manager PIN: ' + pin);
  Logger.log('Save these somewhere secure. They are NOT stored in source code.');
}

function verifyToken(token) {
  if (!token) return { valid: false };
  try {
    var res = UrlFetchApp.fetch(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
      { muteHttpExceptions: true }
    );
    var p = JSON.parse(res.getContentText());
    if (p.error || !p.email) return { valid: false };
    if (!p.email.endsWith('@' + ALLOWED_DOMAIN)) return { valid: false };
    return { valid: true, email: p.email, name: p.name };
  } catch (err) {
    return { valid: false };
  }
}

function jsonResp(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

// Builds { body, htmlBody } — keeps plain text and adds HTML with linked text for each URL.
function buildEmail(plainBody, links) {
  var html = plainBody
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>\n');
  links.forEach(function(link) {
    var escaped = link.url.replace(/&/g, '&amp;');
    html = html.replace(escaped,
      '<a href="' + escaped + '" style="color:#C8102E;font-weight:600">' + link.label + '</a>');
  });
  return {
    body:     plainBody,
    htmlBody: '<div style="font-family:sans-serif;font-size:14px;line-height:1.7;color:#111">' + html + '</div>'
  };
}

// Returns { 'YYYY-MM-DD': true } for every date in the Holidays sheet.
// Auto-creates the Holidays sheet with instructions if it doesn't exist yet.
function getHolidayDates() {
  var result = {};
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName('Holidays');
    if (!sheet) {
      sheet = ss.insertSheet('Holidays');
      sheet.getRange(1, 1).setValue('Holiday / School Closure Dates')
        .setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
      sheet.getRange(2, 1).setValue('(Enter dates below in any format, e.g. 2026-09-07 or 9/7/2026)')
        .setFontColor('#888888').setFontStyle('italic');
      sheet.setColumnWidth(1, 260);
      return result;
    }
    var values = sheet.getDataRange().getValues();
    for (var i = 0; i < values.length; i++) {
      var ds = normalizeDate(values[i][0]);
      if (ds) result[ds] = true;
    }
  } catch(e) {}
  return result;
}

// API endpoint: returns holiday date strings for the form to filter client-side.
function getHolidaysApi(e) {
  var token = (e && e.parameter && e.parameter.token) ? String(e.parameter.token) : '';
  if (!verifyToken(token).valid) return jsonResp({ error: 'Unauthorized' });
  var holidays = Object.keys(getHolidayDates());
  return jsonResp({ holidays: holidays });
}

function getSheet() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
}

function findRowById(sheet, rowId) {
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][COL.ROW_ID - 1]) === String(rowId)) {
      var r = values[i];
      return {
        id:            rowId,
        rowIndex:      i + 1,
        teacherEmail:  r[COL.SUBMITTED_BY    - 1],
        teacherName:   r[COL.TEACHER_NAME    - 1],
        gradeLevel:    r[COL.GRADE_LEVEL     - 1],
        purpose:       r[COL.PURPOSE         - 1],
        spaceId:       r[COL.SPACE           - 1],
        spaceName:     getSpaceLabel(r[COL.SPACE - 1]),
        date:          normalizeDate(r[COL.DATE       - 1]),
        startTime:     normalizeTime(r[COL.START_TIME - 1]),
        endTime:       normalizeTime(r[COL.END_TIME   - 1]),
        status:        r[COL.STATUS          - 1],
        conflictNotes: r[COL.CONFLICT_NOTES  - 1] || '',
        groupId:       String(r[COL.GROUP_ID - 1] || ''),
        cancellation:  r[COL.STATUS - 1] === 'Cancelled' ? sheet.getRange(i + 1, COL.STATUS).getNote() : '',
        override:      summarizeOverrideLog(parseOverrideLog(r[COL.OVERRIDE_LOG - 1]))
      };
    }
  }
  return null;
}

// ============================================================
// CONFLICT CHECK & FYI
// ============================================================

function checkConflict(spaceId, dateStr, startTimeStr, endTimeStr) {
  try {
    var calId = getCalendarId(spaceId);
    if (!calId) return null;
    var cal    = CalendarApp.getCalendarById(calId);
    if (!cal)  return null;
    var startDt = parseDateTime(dateStr, startTimeStr);
    var endDt   = parseDateTime(dateStr, endTimeStr);
    var events  = cal.getEvents(startDt, endDt);
    if (events.length === 0) return null;
    return events.map(function(ev) {
      var s    = ev.getStartTime();
      var h    = s.getHours(), m = s.getMinutes();
      var ampm = h >= 12 ? 'PM' : 'AM';
      var h12  = h % 12 || 12;
      var mStr = m < 10 ? '0' + m : '' + m;
      return '"' + ev.getTitle() + '" at ' + h12 + ':' + mStr + ' ' + ampm;
    }).join('; ');
  } catch (err) {
    return null;
  }
}

function getOtherSpaceEventsOnDate(excludeSpaceId, dateStr) {
  var fyi = [];
  try {
    var startDt = new Date(dateStr + 'T00:00:00');
    var endDt   = new Date(dateStr + 'T23:59:59');
    getSpaceSettings().forEach(function(space) {
      var spaceId = space.id;
      if (spaceId === excludeSpaceId) return;
      if (!space.calendarId) return;
      var cal = CalendarApp.getCalendarById(space.calendarId);
      if (!cal) return;
      var events = cal.getEvents(startDt, endDt);
      if (events.length === 0) return;
      var label = space.label || getSpaceLabel(spaceId);
      var names = events.map(function(ev) {
        var s    = ev.getStartTime();
        var h    = s.getHours(), m = s.getMinutes();
        var ampm = h >= 12 ? 'PM' : 'AM';
        var h12  = h % 12 || 12;
        var mStr = m < 10 ? '0' + m : '' + m;
        return '"' + ev.getTitle() + '" at ' + h12 + ':' + mStr + ' ' + ampm;
      });
      fyi.push(label + ': ' + names.join(', '));
    });
  } catch (err) {}
  return fyi;
}

// ============================================================
// APPROVAL TRIGGER (spreadsheet checkbox — col K)
// Run createApproveTrigger() once from the Apps Script editor.
// ============================================================

function createApproveTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'onEditApprove') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('onEditApprove')
    .forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet())
    .onEdit()
    .create();
  Logger.log('✅ Approval trigger installed.');
}

function onEditApprove(e) {
  var sheet = e.range.getSheet();
  if (sheet.getName() !== SHEET_NAME) return;
  var col = e.range.getColumn();
  var row = e.range.getRow();
  if (row <= 1) return;
  if (String(e.value) !== 'TRUE') return;
  if (col === COL.APPROVE)          handleApproval(sheet, row);
  else if (col === COL.NOTIFY_CONFLICT) handleConflictNotification(sheet, row);
}

function handleApproval(sheet, row) {
  return withReservationLock(function() { return handleApprovalLocked(sheet, row); });
}

function handleApprovalLocked(sheet, row) {
  if (sheet.getRange(row, COL.STATUS).getValue() === 'Cancelled') {
    sheet.getRange(row, COL.APPROVE).setValue(false);
    return;
  }
  var statusCell = sheet.getRange(row, COL.STATUS);
  if (statusCell.getValue() === 'Approved') return;

  var rowData      = sheet.getRange(row, 1, 1, 14).getValues()[0];
  var teacherEmail = rowData[COL.SUBMITTED_BY  - 1];
  var teacherName  = rowData[COL.TEACHER_NAME  - 1];
  var gradeLevel   = rowData[COL.GRADE_LEVEL   - 1];
  var purpose      = rowData[COL.PURPOSE       - 1];
  var spaceId      = rowData[COL.SPACE         - 1];
  var spaceName    = getSpaceLabel(spaceId);
  var dateStr      = normalizeDate(rowData[COL.DATE       - 1]);
  var startTimeStr = normalizeTime(rowData[COL.START_TIME - 1]);
  var endTimeStr   = normalizeTime(rowData[COL.END_TIME   - 1]);

  var conflict = checkConflict(spaceId, dateStr, startTimeStr, endTimeStr);
  if (conflict) {
    sheet.getRange(row, COL.APPROVE).setValue(false);
    statusCell.setValue('CONFLICT').setBackground('#FEE2E2').setFontColor('#991B1B').setFontWeight('bold');
    sheet.getRange(row, COL.CONFLICT_NOTES).setValue('Conflicts with: ' + conflict).setBackground('#FEE2E2').setFontColor('#991B1B');
    var nc = sheet.getRange(row, COL.NOTIFY_CONFLICT);
    if (nc.getValue() === '' || nc.getValue() === false) nc.insertCheckboxes();
    nc.setValue(false).setBackground('#FEE2E2');
    MailApp.sendEmail({
      to: getNotificationRecipients(spaceId),
      subject: '⚠️ Approval Blocked — Conflict on ' + spaceName + ' (' + formatDateLong(dateStr) + ')',
      body: 'Approval blocked for ' + teacherName + '\'s reservation.\n\nConflicts with: ' + conflict
    });
    return;
  }

  var calNote = '';
  try {
    var calId = getCalendarId(spaceId);
    var cal = calId ? CalendarApp.getCalendarById(calId) : null;
    if (cal) {
      var evt = cal.createEvent(
        spaceName + ' — ' + teacherName + ' (' + gradeLevel + ')',
        parseDateTime(dateStr, startTimeStr), parseDateTime(dateStr, endTimeStr),
        { description: 'Purpose: ' + purpose + '\nRequested by: ' + teacherEmail }
      );
      try { if (rowData[COL.ROW_ID - 1]) evt.setTag(OVERRIDE_TAG_KEY, String(rowData[COL.ROW_ID - 1])); } catch (err) {}
      evt.addGuest(teacherEmail);
      addSpaceInviteGuests(evt, spaceId);
    }
  } catch (err) { calNote = err.message; }

  statusCell.setValue('Approved').setBackground('#DCFCE7').setFontColor('#166534').setFontWeight('normal');
  sheet.getRange(row, COL.APPROVE).setBackground('#DCFCE7');

  MailApp.sendEmail({
    to: teacherEmail,
    subject: '✅ Reservation Approved — ' + spaceName + ' on ' + formatDateLong(dateStr),
    body:
      'Hi ' + teacherName + ',\n\nYour space reservation has been approved.\n\n' +
      'Space: ' + spaceName + ' | Date: ' + formatDateLong(dateStr) +
      ' | Time: ' + formatTime12(startTimeStr) + ' – ' + formatTime12(endTimeStr) + '\n\n' +
      (calNote ? 'Note: ' + calNote + '\n\n' : '') +
      (isCafeSpace(spaceId, spaceName) ? cafeCleanupReminder() + '\n\n' : '') +
      '— SLAM Athletics Administration'
  });
}

function handleConflictNotification(sheet, row) {
  return withReservationLock(function() { return handleConflictNotificationLocked(sheet, row); });
}

function handleConflictNotificationLocked(sheet, row) {
  if (sheet.getRange(row, COL.STATUS).getValue() === 'Cancelled') {
    sheet.getRange(row, COL.NOTIFY_CONFLICT).setValue(false);
    return;
  }
  var statusCell = sheet.getRange(row, COL.STATUS);
  if (statusCell.getValue() === 'CONFLICT - Notified') return;

  var rowData       = sheet.getRange(row, 1, 1, 14).getValues()[0];
  var teacherEmail  = rowData[COL.SUBMITTED_BY   - 1];
  var teacherName   = rowData[COL.TEACHER_NAME   - 1];
  var spaceId       = rowData[COL.SPACE          - 1];
  var spaceName     = getSpaceLabel(spaceId);
  var dateStr       = normalizeDate(rowData[COL.DATE       - 1]);
  var startTimeStr  = normalizeTime(rowData[COL.START_TIME - 1]);
  var endTimeStr    = normalizeTime(rowData[COL.END_TIME   - 1]);
  var conflictNotes = rowData[COL.CONFLICT_NOTES - 1];

  MailApp.sendEmail({
    to: teacherEmail,
    subject: '⚠️ Reservation Conflict — ' + spaceName + ' on ' + formatDateLong(dateStr),
    body:
      'Hi ' + teacherName + ',\n\nYour reservation has a scheduling conflict and cannot be approved.\n\n' +
      'Space: ' + spaceName + ' | Date: ' + formatDateLong(dateStr) +
      ' | Time: ' + formatTime12(startTimeStr) + ' – ' + formatTime12(endTimeStr) + '\n\n' +
      (conflictNotes ? 'Conflict: ' + conflictNotes + '\n\n' : '') +
      'Please submit a new request for a different time.\n\n— SLAM Athletics Administration'
  });

  statusCell.setValue('CONFLICT - Notified').setBackground('#FECACA').setFontColor('#7F1D1D');
  sheet.getRange(row, COL.NOTIFY_CONFLICT).setBackground('#FECACA');
}

// ── Date/Time normalizers ─────────────────────────────────────

function normalizeDate(val) {
  if (!val) return '';
  if (val instanceof Date) {
    var y  = val.getFullYear();
    var mo = String(val.getMonth() + 1).padStart(2, '0');
    var d  = String(val.getDate()).padStart(2, '0');
    return y + '-' + mo + '-' + d;
  }
  return String(val).split('T')[0];
}

function normalizeTime(val) {
  if (!val) return '00:00';
  if (val instanceof Date) {
    return String(val.getHours()).padStart(2, '0') + ':' + String(val.getMinutes()).padStart(2, '0');
  }
  return String(val);
}

function parseDateTime(dateStr, timeStr) {
  var parts = timeStr.split(':');
  var dt    = new Date(dateStr + 'T00:00:00');
  dt.setHours(parseInt(parts[0]) || 0, parseInt(parts[1]) || 0, 0, 0);
  return dt;
}
