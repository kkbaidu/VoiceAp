/**
 * VoiceAp UG waitlist — Google Apps Script backend.
 * Saves each sign-up as a row in the Google Sheet this script is attached to.
 * Setup steps: see waitlist/README.md.
 */

const SHEET_NAME = 'Waitlist';
const HEADERS = [
  'Joined at', 'Email', 'UG email?', 'First name', 'Affiliation', 'Level',
  'Hall / hostel', 'Would use it for', 'Ambassador?', 'Source'
];

function doPost(e) {
  const p = (e && e.parameter) || {};

  // Honeypot: real people never fill this hidden field.
  if (p.website) return json_({ ok: true });

  const email = String(p.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) {
    return json_({ ok: false, error: 'invalid_email' });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_();

    // One row per email: skip duplicates.
    const last = sheet.getLastRow();
    if (last > 1) {
      const emails = sheet.getRange(2, 2, last - 1, 1).getValues();
      for (let i = 0; i < emails.length; i++) {
        if (String(emails[i][0]).toLowerCase() === email) return json_({ ok: true, duplicate: true });
      }
    }

    sheet.appendRow([
      new Date(),
      safe_(email, 120),
      p.ugEmail === 'yes' ? 'yes' : 'no',
      safe_(p.name, 60),
      safe_(p.affiliation, 40),
      safe_(p.level, 20),
      safe_(p.hall, 60),
      safe_(p.useFor, 300),
      p.ambassador === 'yes' ? 'yes' : 'no',
      safe_(p.source, 40)
    ]);
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

// Visiting the web-app URL in a browser shows this, which is a quick way to check it's deployed.
function doGet() {
  return json_({ ok: true, service: 'VoiceAp UG waitlist' });
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

// Trim, cap length, and stop spreadsheet formula injection (values starting with = + - @).
function safe_(value, max) {
  let s = String(value == null ? '' : value).trim().slice(0, max);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
