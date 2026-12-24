/* Google Apps Script for "Room to move? · مساحة للحركة؟"
   1. Create a new Google Sheet > Extensions > Apps Script. Paste this file and Save.
   2. Change KEY below to your own secret word (you type it on the admin page).
   3. Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone.
   4. Copy the Web app URL and paste it into ENDPOINT at the top of common.js. */
const MAX = 1000;
const KEY = 'ROOM';

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Room');
  if (!sh) {
    sh = ss.insertSheet('Room');
    sh.appendRow(['Timestamp', 'ID', 'Gender', 'Place', 'Lat', 'Lon', 'Close lines', 'Palestine lines', 'Data']);
  }
  return sh;
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function safe_(s, n) { s = String(s || '').slice(0, n); return /^[=+\-@]/.test(s) ? "'" + s : s; }

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_();
    const raw = e.postData.contents;
    if (raw.length > 48000) return out_({ ok: false, error: 'size' });
    const d = JSON.parse(raw);
    if (d && d.action === 'delete') {
      if (d.key !== KEY) return out_({ ok: false, error: 'key' });
      const ids = (d.ids || []).map(String), n = sh.getLastRow() - 1;
      if (n < 1) return out_({ ok: true, deleted: 0 });
      const col = sh.getRange(2, 2, n, 1).getValues();
      let del = 0;
      for (let i = n - 1; i >= 0; i--) { if (ids.indexOf(String(col[i][0])) >= 0) { sh.deleteRow(i + 2); del++; } }
      return out_({ ok: true, deleted: del });
    }
    if (sh.getLastRow() - 1 >= MAX) return out_({ ok: false, full: true });
    if (!d || !d.id || !d.place || !Array.isArray(d.close) || !Array.isArray(d.pal)) return out_({ ok: false, error: 'bad' });
    sh.appendRow([new Date(), safe_(d.id, 40), safe_(d.g, 2), safe_(d.place.short || d.place.name, 120),
      Number(d.place.lat) || '', Number(d.place.lon) || '', d.close.length, d.pal.length, raw]);
    return out_({ ok: true });
  } finally { lock.releaseLock(); }
}

function doGet(e) {
  const sh = sheet_();
  const n = Math.max(0, sh.getLastRow() - 1);
  if (e.parameter.count) return out_({ count: n, max: MAX });
  if (e.parameter.key !== KEY) return out_({ error: 'key' });
  const v = n ? sh.getRange(2, 1, n, 9).getValues() : [];
  return out_({ max: MAX, rows: v.map(function (r) { return { ts: r[0], data: r[8] }; }) });
}
