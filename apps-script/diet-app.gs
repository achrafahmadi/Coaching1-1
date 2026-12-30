/**
 * Diet Generator — Achraf Ahmadi Coaching
 * Google Sheets backend for the diet app (achrafahmadi.com/diet)
 * and the coach admin page (achrafahmadi.com/diet-admin).
 *
 * SETUP (once):
 * 1. Open your Google Sheet → Extensions → Apps Script → paste this whole file → Save.
 * 2. Select the function "setup" at the top → Run → allow permissions.
 * 3. Project Settings (gear icon) → Script Properties → Add script property:
 *      Property: ADMIN_PASSWORD     Value: <a long password only you know>
 *    This is the password for the admin page. It is never in the website's code.
 * 4. Deploy → New deployment → type "Web app"
 *      Execute as: Me      Who has access: Anyone
 *    → Deploy → copy the Web app URL (ends with /exec).
 * 5. Paste that URL into diet.html and diet-admin.html at:  const API_URL = '...';
 *
 * UPDATING this file later: paste it, Save, then Deploy → Manage deployments →
 * pencil icon → Version: "New version" → Deploy. The URL stays the same.
 */

const TABS = {
  clients: 'Clients',
  activity: 'Activity',
  weights: 'Weigh-ins',
};

const CLIENT_COLS = [
  'Phone', 'Name', 'Joined', 'Last active', 'Goal', 'Sex', 'Age', 'Height (cm)',
  'Start weight (kg)', 'Latest weight (kg)', 'Weekly change (kg)', 'Advice',
  'Training days', 'Activity', 'Body fat', 'Carb adj (g)', 'Maintenance kcal',
  'Training kcal', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Rest kcal',
  'Meals logged', 'Perfect days', 'Streak', 'XP', 'Level', 'Training day plan',
  'Language', 'PIN (hashed)', 'State (do not edit)'
];
// Columns added after the first version. They are appended to the right of the sheet automatically.
const EXTRA_COLS = ['Coach notes', 'Added by'];
const ACTIVITY_COLS = ['Timestamp', 'Phone', 'Name', 'Type', 'Date', 'Details', 'kcal'];
const WEIGHT_COLS = ['Timestamp', 'Phone', 'Name', 'Date', 'Weight (kg)'];

const PIN_MAX_TRIES = 5;          // wrong PINs before a number is locked
const PIN_LOCK_SECONDS = 15 * 60; // lock time
const ADMIN_MAX_TRIES = 8;
const ADMIN_LOCK_SECONDS = 30 * 60;
const PIN_LONG_TRIES = 20;        // wrong PINs in a row before the long lock
const PIN_LONG_SECONDS = 6 * 60 * 60;
const SIGNUPS_PER_HOUR = 200;     // stops a script from filling the sheet with fake accounts
const ADMIN_SESSION_HOURS = 12;   // the coach signs in again after this
const MAX_BODY = 300000;          // characters

/* ---------------- one-time setup ---------------- */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  makeTab_(ss, TABS.clients, CLIENT_COLS, '#0D1B2A');
  makeTab_(ss, TABS.activity, ACTIVITY_COLS, '#4F46E5');
  makeTab_(ss, TABS.weights, WEIGHT_COLS, '#15803D');
  const c = ss.getSheetByName(TABS.clients);
  c.getRange('A:A').setNumberFormat('@');
  c.setColumnWidth(12, 260); c.setColumnWidth(28, 420);
  c.hideColumns(CLIENT_COLS.length - 1, 2); // PIN + State
  ensureExtraCols_(c);
  ss.getSheetByName(TABS.activity).getRange('B:B').setNumberFormat('@');
  ss.getSheetByName(TABS.weights).getRange('B:B').setNumberFormat('@');
  const s1 = ss.getSheetByName('Sheet1');
  if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  Logger.log('Setup done. Now set ADMIN_PASSWORD and deploy as a Web app.');
}
function makeTab_(ss, name, cols, color) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, cols.length).setValues([cols])
      .setFontWeight('bold').setFontColor('#FFFFFF').setBackground(color);
  }
  sh.setFrozenRows(1);
  sh.setFrozenColumns(name === TABS.clients ? 2 : 0);
  sh.setTabColor(color);
}

/* ---------------- web app ---------------- */
function doGet() {
  return json_({ ok: true, app: 'Diet Generator API', time: new Date() });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if (String(e.postData.contents || '').length > MAX_BODY) return json_({ ok: false, error: 'too_big' });
    lock.waitLock(15000);
    const req = JSON.parse(e.postData.contents || '{}') || {};
    if (req.action === 'login') return json_(login_(req));
    if (req.action === 'sync') return json_(sync_(req));
    if (req.action === 'deleteAccount') return json_(deleteAccount_(req));
    if (String(req.action || '').indexOf('admin') === 0) return json_(admin_(req));
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    console.error(err && err.stack || err);   // details stay in the Apps Script log
    return json_({ ok: false, error: 'server_error' });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- helpers ---------------- */
// Digits only, no leading zeros: how numbers were stored (and PINs hashed) in the first version.
function rawPhone_(p) { return String(p || '').replace(/[^\d]/g, '').replace(/^0+/, ''); }
// Same number however it is typed: 0612345678, 612345678, +212 612345678 and 00212612345678 all match.
function cleanPhone_(p) {
  const d = rawPhone_(p);
  return (d.length === 9 && /^[567]/.test(d)) ? '212' + d : d;
}
// PIN hashes use the number exactly as it is stored in that row, so old accounts keep working.
function pinHash_(sh, row, pin) { return hash_(rawPhone_(sh.getRange(row, col_('Phone')).getValue()) + ':' + pin); }
function txt_(p) { return "'" + p; } // force plain text so Sheets keeps the full number
// Text typed by a client must never run as a formula in the sheet (e.g. a name starting with "=").
function cell_(v, max) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number') return isFinite(v) ? v : '';
  if (typeof v === 'boolean' || v instanceof Date) return v;
  const t = (typeof v === 'object' ? '' : String(v)).slice(0, max || 1000);
  if (/^[+-]?\d+(\.\d+)?$/.test(t)) return t;
  return /^[\s]*[=+\-@']/.test(t) ? "'" + t : t;
}
function hash_(s) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'aac-diet:' + s);
  return raw.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}
function sheet_(name) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name); }
// Same number written two ways (0612…, 612…, 212612…) is one client. If old duplicates exist,
// the most recently active row is used.
function findRows_(sh, phone) {
  const n = sh.getLastRow();
  if (n < 2) return [];
  const ids = sh.getRange(2, 1, n - 1, 1).getValues();
  const rows = [];
  for (let i = 0; i < ids.length; i++) if (cleanPhone_(ids[i][0]) === phone) rows.push(i + 2);
  if (rows.length < 2) return rows;
  const la = col_('Last active');
  const t = r => { const v = sh.getRange(r, la).getValue(); const d = v instanceof Date ? v : new Date(v); return isNaN(d) ? 0 : d.getTime(); };
  return rows.map(r => [r, t(r)]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
function findRow_(sh, phone) {
  const rows = findRows_(sh, phone);
  return rows.length ? rows[0] : -1;
}

// Columns are found by their header name, so new columns can be added safely.
let COLS_ = null;
function ensureExtraCols_(sh) {
  const last = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, last).getValues()[0].map(String);
  let n = last;
  EXTRA_COLS.forEach(name => {
    if (head.indexOf(name) === -1) {
      n++;
      sh.getRange(1, n).setValue(name).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#C9A84C');
      head.push(name);
    }
  });
  return head;
}
function cols_() {
  if (COLS_) return COLS_;
  const head = ensureExtraCols_(sheet_(TABS.clients));
  COLS_ = {};
  head.forEach((h, i) => { if (h) COLS_[h] = i + 1; });
  return COLS_;
}
function col_(name) {
  const c = cols_()[name];
  if (!c) throw new Error('Missing column: ' + name);
  return c;
}
function rowObj_(vals) {
  const o = {}; const C = cols_();
  Object.keys(C).forEach(k => { o[k] = vals[C[k] - 1]; });
  return o;
}
function newRow_() {
  const C = cols_(); const n = Math.max.apply(null, Object.keys(C).map(k => C[k]));
  return new Array(n).fill('');
}
function parseState_(s) { try { return JSON.parse(s || 'null'); } catch (x) { return null; } }
function iso_(d) { return d instanceof Date ? d.toISOString() : (d || ''); }

// Failed-attempt counters (kept in the script cache, so they expire by themselves).
function tries_(key) { return Number(CacheService.getScriptCache().get(key) || 0); }
function fail_(key, secs) { const c = CacheService.getScriptCache(); c.put(key, String(tries_(key) + 1), secs); }
function clearFails_(key) { CacheService.getScriptCache().remove(key); }
// Wrong PINs: 5 in a row lock the number for 15 minutes, 20 lock it for 6 hours.
function pinLocked_(phone) { return tries_('pin:' + phone) >= PIN_MAX_TRIES || tries_('pinlong:' + phone) >= PIN_LONG_TRIES; }
function pinFail_(phone) { fail_('pin:' + phone, PIN_LOCK_SECONDS); fail_('pinlong:' + phone, PIN_LONG_SECONDS); }
function pinClear_(phone) { clearFails_('pin:' + phone); clearFails_('pinlong:' + phone); }

/* ---------------- login ---------------- */
function login_(req) {
  const phone = cleanPhone_(req.phone);
  const pin = String(req.pin || '');
  if (phone.length < 8) return { ok: false, error: 'bad_phone' };
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'bad_pin' };
  if (pinLocked_(phone)) return { ok: false, error: 'locked' };
  const sh = sheet_(TABS.clients);
  const row = findRow_(sh, phone);
  const now = new Date();
  if (row === -1) {
    if (tries_('signups') >= SIGNUPS_PER_HOUR) return { ok: false, error: 'busy' };
    fail_('signups', 60 * 60);
    const vals = newRow_();
    vals[col_('Phone') - 1] = txt_(phone);
    vals[col_('Name') - 1] = cell_(req.name, 60);
    vals[col_('Joined') - 1] = now;
    vals[col_('Last active') - 1] = now;
    vals[col_('PIN (hashed)') - 1] = hash_(phone + ':' + pin);
    vals[col_('Added by') - 1] = 'Client';
    sh.appendRow(vals);
    logActivity_(phone, req.name, 'signup', '', 'New client');
    return { ok: true, isNew: true, state: null, training: null, proto: null };
  }
  const saved = sh.getRange(row, col_('PIN (hashed)')).getValue();
  if (saved && saved !== pinHash_(sh, row, pin)) {
    pinFail_(phone);
    return { ok: false, error: 'wrong_pin' };
  }
  pinClear_(phone);
  if (!saved) sh.getRange(row, col_('PIN (hashed)')).setValue(pinHash_(sh, row, pin));
  sh.getRange(row, col_('Last active')).setValue(now);
  const name = sh.getRange(row, col_('Name')).getValue();
  const state = parseState_(sh.getRange(row, col_('State (do not edit)')).getValue());
  const training = trainingOut_(state), proto = protoOut_(state);
  if (state) delete state.proto;   // the phone only ever gets the protocol through protoOut_ (nothing when it is hidden)
  // The App Store / Google Play version has no medication schedule, so it is never sent any of it.
  if (req.app === 'store') { if (state) delete state.ptaken; return { ok: true, isNew: false, name: name, state: state, training: training }; }
  return { ok: true, isNew: false, name: name, state: state, training: training, proto: proto };
}

/* ---------------- sync ---------------- */
function sync_(req) {
  const phone = cleanPhone_(req.phone);
  if (pinLocked_(phone)) return { ok: false, error: 'locked' };
  const sh = sheet_(TABS.clients);
  const row = findRow_(sh, phone);
  if (row === -1) return { ok: false, error: 'not_found' };
  const saved = sh.getRange(row, col_('PIN (hashed)')).getValue();
  if (saved !== pinHash_(sh, row, String(req.pin || ''))) {
    pinFail_(phone);
    return { ok: false, error: 'wrong_pin' };
  }

  // If the coach changed the plan since this phone last saw it, the coach's plan wins
  // and is sent back to the app.
  let coachUpdate = null;
  let server = null;
  if (req.state) {
    const noTicks = req.app === 'store' || req.state.ptaken === undefined;
    req.state = cleanState_(req.state);
    server = parseState_(sh.getRange(row, col_('State (do not edit)')).getValue());
    // Only the coach can switch the training program on or off.
    req.state.training = (server && server.training) || null;
    // Same for the TRT / AI protocol: doses and days only ever come from the coach.
    req.state.proto = (server && server.proto) || null;
    // An app that doesn't know about dose ticks must not erase the ones made on the website.
    if (noTicks) req.state.ptaken = (server && server.ptaken) || {};
    // A client can't switch focus alone: the request waits for the coach to approve it.
    // setFocus '-' (or the focus they already have) cancels the request.
    const tr = req.state.training;
    if (req.setFocus && tr && tr.on) {
      const t2 = Object.assign({}, tr);
      const f = (program_().focuses || []).find(x => x.id === req.setFocus && !x.priv && hasEx_(x));
      if (f && f.id !== tr.focus) {
        if (tr.req !== f.id) {
          t2.req = f.id; t2.reqN = f.n; t2.reqAt = today_();
          logActivity_(phone, sh.getRange(row, col_('Name')).getValue(), 'focus', '', 'Asked to switch training focus to ' + f.n);
        }
      } else { delete t2.req; delete t2.reqN; delete t2.reqAt; }
      req.state.training = t2;
    }
    delete req.state.tdraft;
    const srvRev = (server && server.coachRev) || 0;
    if (srvRev > (req.state.coachRev || 0)) {
      if (server.profile) req.state.profile = server.profile;
      if (server.choices) req.state.choices = server.choices;
      req.state.coachRev = srvRev;
      // Keep any history the server has that the phone doesn't (e.g. after the coach merged duplicates).
      const h = { log: {}, weights: {}, tlog: [], tbest: {}, ptaken: {} };
      req.state.log = req.state.log || {}; req.state.weights = req.state.weights || {};
      Object.keys(server.log || {}).forEach(d => { if (!req.state.log[d]) { req.state.log[d] = server.log[d]; h.log[d] = server.log[d]; } });
      Object.keys(server.weights || {}).forEach(d => { if (req.state.weights[d] == null) { req.state.weights[d] = server.weights[d]; h.weights[d] = server.weights[d]; } });
      Object.keys(server.ptaken || {}).forEach(d => { if (!req.state.ptaken[d]) { req.state.ptaken[d] = server.ptaken[d]; h.ptaken[d] = server.ptaken[d]; } });
      const seen = {}; (req.state.tlog = req.state.tlog || []).forEach(x => seen[x.d + x.day] = 1);
      (server.tlog || []).forEach(x => { if (!seen[x.d + x.day]) { req.state.tlog.push(x); h.tlog.push(x); } });
      req.state.tlog.sort((x, y) => x.d < y.d ? -1 : x.d > y.d ? 1 : 0);
      req.state.tbest = req.state.tbest || {};
      Object.keys(server.tbest || {}).forEach(k => { if (!req.state.tbest[k] || server.tbest[k].v > req.state.tbest[k].v) { req.state.tbest[k] = server.tbest[k]; h.tbest[k] = server.tbest[k]; } });
      coachUpdate = { profile: server.profile || null, choices: server.choices || null, coachRev: srvRev, history: h };
    }
  }

  const s = req.summary || {};
  const set = (k, v) => { if (v !== undefined && v !== null) sh.getRange(row, col_(k)).setValue(cell_(v)); };
  set('Last active', new Date());
  if (!coachUpdate) {
    if (s.name) set('Name', String(s.name).slice(0, 60));
    set('Goal', s.goal); set('Sex', s.sex); set('Age', s.age); set('Height (cm)', s.height);
    set('Training days', s.days); set('Activity', s.activity); set('Body fat', s.bf);
    set('Carb adj (g)', s.carbAdj); set('Maintenance kcal', s.tdee);
    set('Training kcal', s.kcal); set('Protein (g)', s.P); set('Carbs (g)', s.C); set('Fat (g)', s.F);
    set('Rest kcal', s.restKcal); set('Training day plan', s.plan);
  }
  set('Start weight (kg)', s.startWeight); set('Latest weight (kg)', s.latestWeight);
  set('Weekly change (kg)', s.weeklyChange); set('Advice', s.advice);
  set('Meals logged', s.mealsLogged); set('Perfect days', s.perfectDays);
  set('Streak', s.streak); set('XP', s.xp); set('Level', s.level);
  set('Language', s.lang);
  if (req.state) {
    const str = fitState_(req.state);
    if (str) sh.getRange(row, col_('State (do not edit)')).setValue(str);
  }

  const ev = req.event;
  if (ev && ev.type) {
    logActivity_(phone, s.name, ev.type, ev.date || '', ev.details || '', ev.kcal || '');
    if (ev.type === 'weight' && ev.kg) {
      sheet_(TABS.weights).appendRow([new Date(), txt_(phone), cell_(s.name, 60), cell_(ev.date, 10), Number(ev.kg) || '']);
    }
  }
  if (req.app === 'store') {
    if (coachUpdate) delete coachUpdate.history.ptaken;
    return { ok: true, coachUpdate: coachUpdate, training: trainingOut_(req.state || server) };
  }
  return { ok: true, coachUpdate: coachUpdate, training: trainingOut_(req.state || server), proto: protoOut_(req.state || server) };
}

/* ---------------- a client deletes their own account ---------------- */
// Needs the number and the right PIN. Removes the client, their activity and their weigh-ins for good.
function deleteAccount_(req) {
  const phone = cleanPhone_(req.phone);
  if (phone.length < 8) return { ok: false, error: 'bad_phone' };
  if (pinLocked_(phone)) return { ok: false, error: 'locked' };
  const sh = sheet_(TABS.clients), rows = findRows_(sh, phone);
  const saved = rows.length ? sh.getRange(rows[0], col_('PIN (hashed)')).getValue() : '';
  // Same answer for an unknown number and a wrong PIN, so nobody can find out who is a client.
  if (!saved || saved !== pinHash_(sh, rows[0], String(req.pin || ''))) { pinFail_(phone); return { ok: false, error: 'wrong_pin' }; }
  [TABS.activity, TABS.weights].forEach(tab => {   // emptied in one go: deleting row by row is too slow
    const t = sheet_(tab), n = t.getLastRow(); if (n < 2) return;
    const last = String.fromCharCode(64 + t.getLastColumn()), ids = t.getRange(2, 2, n - 1, 1).getValues(), areas = [];
    for (let i = 0; i < ids.length; i++) {
      if (cleanPhone_(ids[i][0]) !== phone) continue;
      let j = i; while (j + 1 < ids.length && cleanPhone_(ids[j + 1][0]) === phone) j++;
      areas.push('A' + (i + 2) + ':' + last + (j + 2)); i = j;
    }
    if (areas.length) t.getRangeList(areas).clearContent();
  });
  rows.sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
  pinClear_(phone);
  logActivity_('', '', 'account-deleted', '', 'A client deleted their account');
  return { ok: true };
}

function logActivity_(phone, name, type, date, details, kcal) {
  sheet_(TABS.activity).appendRow([new Date(), txt_(phone), cell_(name, 60), cell_(type, 30), cell_(date, 10), cell_(details, 1000), Number(kcal) || '']);
}

/* ---------------- admin (coach) ---------------- */
// The password is only sent once, to sign in. It gives back a random session key that the admin page
// uses for everything else. Keys end after 12 hours, on sign out, or when the password is changed.
function sessions_() { return parseState_(PropertiesService.getScriptProperties().getProperty('ADMIN_SESSIONS')) || {}; }
function saveSessions_(o) { PropertiesService.getScriptProperties().setProperty('ADMIN_SESSIONS', JSON.stringify(o)); }
function sessionKey_(token, stored) { return hash_('session:' + token + ':' + stored); }
function adminLogin_(req, stored) {
  if (tries_('admin') >= ADMIN_MAX_TRIES) return { ok: false, error: 'locked' };
  if (hash_('admin:' + String(req.password || '')) !== hash_('admin:' + stored)) {
    fail_('admin', ADMIN_LOCK_SECONDS);
    if (tries_('admin') === ADMIN_MAX_TRIES) logActivity_('', 'Security', 'security', '', 'Admin login locked for 30 minutes after ' + ADMIN_MAX_TRIES + ' wrong passwords');
    return { ok: false, error: 'wrong_password' };
  }
  clearFails_('admin');
  const now = Date.now(), all = sessions_(), keep = {};
  Object.keys(all).filter(k => all[k] > now).sort((x, y) => all[y] - all[x]).slice(0, 4).forEach(k => { keep[k] = all[k]; });
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  keep[sessionKey_(token, stored)] = now + ADMIN_SESSION_HOURS * 36e5;
  saveSessions_(keep);
  return { ok: true, token: token, weak: stored.length < 12 };
}
function admin_(req) {
  const stored = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!stored) return { ok: false, error: 'admin_not_set' };
  if (req.action === 'adminLogin') return adminLogin_(req, stored);
  const all = sessions_(), k = sessionKey_(String(req.token || ''), stored);
  if (!req.token || !(all[k] > Date.now())) return { ok: false, error: 'session_expired' };
  if (req.action === 'adminLogout') { delete all[k]; saveSessions_(all); return { ok: true }; }
  switch (req.action) {
    case 'adminList': return adminList_();
    case 'adminClient': return adminClient_(req);
    case 'adminCreate': return adminCreate_(req);
    case 'adminUpdate': return adminUpdate_(req);
    case 'adminGetProgram': return { ok: true, program: program_() };
    case 'adminSaveProgram': return adminSaveProgram_(req);
    case 'adminMerge': return adminMerge_(req);
  }
  return { ok: false, error: 'unknown_action' };
}

// What the admin page shows for one client.
function clientView_(r, full) {
  const raw = parseState_(r['State (do not edit)']);
  const st = raw && Object.assign(cleanState_(raw), { training: raw.training || null, proto: raw.proto || null });
  const weights = (st && st.weights) || {};
  const wDates = Object.keys(weights).sort();
  const log = (st && st.log) || {};
  const logDates = Object.keys(log).filter(d => log[d] && log[d].done && log[d].done.length).sort();
  const o = {
    phone: cleanPhone_(r['Phone']),
    name: r['Name'] || '',
    joined: iso_(r['Joined']),
    lastActive: iso_(r['Last active']),
    addedBy: r['Added by'] || '',
    goal: r['Goal'] || '', sex: r['Sex'] || '', age: r['Age'], height: r['Height (cm)'],
    startWeight: r['Start weight (kg)'], latestWeight: r['Latest weight (kg)'],
    weeklyChange: r['Weekly change (kg)'], advice: r['Advice'] || '',
    days: r['Training days'], activity: r['Activity'] || '', bf: r['Body fat'] || '', carbAdj: r['Carb adj (g)'],
    tdee: r['Maintenance kcal'], kcal: r['Training kcal'], P: r['Protein (g)'], C: r['Carbs (g)'], F: r['Fat (g)'],
    restKcal: r['Rest kcal'], mealsLogged: r['Meals logged'], perfectDays: r['Perfect days'],
    streak: r['Streak'], xp: r['XP'], level: r['Level'] || '', lang: r['Language'] || '',
    notes: r['Coach notes'] || '',
    hasPlan: !!(st && st.profile),
    lastLog: logDates.length ? logDates[logDates.length - 1] : '',
    lastWeigh: wDates.length ? wDates[wDates.length - 1] : '',
    weights: wDates.slice(-90).map(d => [d, weights[d]]),
    training: !!(st && st.training && st.training.on),
    protoOn: !!(st && st.proto && st.proto.on),
    focusReq: (st && st.training && st.training.on && st.training.req) ? { id: st.training.req, n: st.training.reqN || st.training.req, at: st.training.reqAt || '' } : null,
    lastWorkout: (st && st.tlog && st.tlog.length) ? st.tlog[st.tlog.length - 1].d : '',
    pg: progress_(st),
  };
  if (full) {
    o.profile = (st && st.profile) || null;
    o.coachRev = (st && st.coachRev) || 0;
    o.log = Object.keys(log).sort().slice(-91).map(d => ({ date: d, type: log[d].type, done: (log[d].done || []).length }));
    o.badges = (st && st.badges) || [];
    o.choices = (st && st.choices) || {};
    o.trainingInfo = (st && st.training) || null;
    o.proto = (st && st.proto) || null;
    o.ptaken = (st && st.ptaken) || {};
    o.today = today_();
    o.tlog = ((st && st.tlog) || []).slice(-TLOG_MAX);
    o.tbest = (st && st.tbest) || {};
  }
  return o;
}

// Quick progress numbers for the client list (the client page works out the full report itself).
// w4: weight trend in kg/week over the last 28 days (null if fewer than 3 weigh-ins over 7+ days).
// meals7: share of planned meals logged in the last 7 days. wo7: workouts logged in the last 7 days.
function progress_(st) {
  if (!st) return null;
  const tz = Session.getScriptTimeZone(), now = new Date();
  const ymd = d => Utilities.formatDate(d, tz, 'yyyy-MM-dd');
  const since = n => ymd(new Date(now.getTime() - n * 864e5));
  const w = st.weights || {}, d28 = since(27);
  const pts = Object.keys(w).filter(d => d >= d28).sort().map(d => [new Date(d + 'T12:00:00').getTime() / 864e5, +w[d]]);
  let w4 = null;
  if (pts.length >= 3 && pts[pts.length - 1][0] - pts[0][0] >= 7) {
    const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
    const num = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0), den = pts.reduce((a, p) => a + (p[0] - mx) * (p[0] - mx), 0);
    w4 = den ? Math.round(num / den * 7 * 100) / 100 : null;
  }
  const nm = +(st.profile && st.profile.meals) || 0, MEALS = nm ? { T: nm + 1, H: nm + 1, R: nm } : { T: 7, H: 7, R: 5 }, td = +(st.profile && st.profile.days) || 0, dflt = (td * MEALS.T + (7 - td) * MEALS.R) / 7;
  let done = 0, tot = 0;
  for (let i = 0; i < 7; i++) {
    const l = (st.log || {})[since(i)];
    tot += l ? (MEALS[l.type] || 7) : dflt; done += l && l.done ? Math.min(l.done.length, MEALS[l.type] || 7) : 0;
  }
  const d7 = since(6);
  return { w4: w4, meals7: tot ? Math.round(done / tot * 100) : null,
    wo7: (st.tlog || []).filter(x => x.d >= d7).length, days: td, goal: (st.profile && st.profile.goal) || '' };
}

function allRows_() {
  const sh = sheet_(TABS.clients);
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, sh.getLastColumn()).getValues().map(rowObj_);
}

function adminList_() {
  const all = allRows_().filter(r => r['Phone'] !== '').map(r => clientView_(r, false));
  // One entry per number: keep the most recently active, count the rest as duplicates.
  const by = {};
  all.forEach(c => {
    const o = by[c.phone];
    if (!o) { by[c.phone] = c; c.dupes = 0; return; }
    const newer = String(c.lastActive) > String(o.lastActive) ? c : o;
    newer.dupes = (o.dupes || 0) + 1; by[c.phone] = newer;
  });
  return { ok: true, clients: Object.keys(by).map(k => by[k]) };
}

function adminClient_(req) {
  const phone = cleanPhone_(req.phone);
  const sh = sheet_(TABS.clients);
  const row = findRow_(sh, phone);
  if (row === -1) return { ok: false, error: 'not_found' };
  const r = rowObj_(sh.getRange(row, 1, 1, sh.getLastColumn()).getValues()[0]);
  const client = clientView_(r, true);
  // Latest activity for this client, newest first.
  const act = sheet_(TABS.activity);
  const an = act.getLastRow();
  const activity = [];
  if (an >= 2) {
    const vals = act.getRange(2, 1, an - 1, ACTIVITY_COLS.length).getValues();
    for (let i = vals.length - 1; i >= 0 && activity.length < 80; i--) {
      if (cleanPhone_(vals[i][1]) === phone) {
        activity.push({ ts: iso_(vals[i][0]), type: vals[i][3], date: iso_(vals[i][4]), details: vals[i][5], kcal: vals[i][6] });
      }
    }
  }
  client.activity = activity;
  client.dupes = findRows_(sh, phone).slice(1).map(rr => {
    const o = rowObj_(sh.getRange(rr, 1, 1, sh.getLastColumn()).getValues()[0]);
    const st = parseState_(o['State (do not edit)']);
    return { name: o['Name'] || '', stored: String(o['Phone']), joined: iso_(o['Joined']), lastActive: iso_(o['Last active']),
      days: st ? Object.keys(st.log || {}).length : 0, weighIns: st ? Object.keys(st.weights || {}).length : 0, workouts: st && st.tlog ? st.tlog.length : 0 };
  });
  return { ok: true, client: client };
}

const PROFILE_KEYS = ['goal', 'sex', 'age', 'weight', 'height', 'bf', 'activity', 'days', 'carbAdj', 'peri', 'meals'];
function cleanProfile_(p) {
  if (!p) return null;
  const o = {};
  PROFILE_KEYS.forEach(k => { if (p[k] !== undefined && p[k] !== null && p[k] !== '') o[k] = p[k]; });
  ['age', 'weight', 'height', 'days', 'carbAdj', 'peri', 'meals'].forEach(k => { if (o[k] !== undefined) o[k] = Number(o[k]); });
  // Only real values: numbers must be numbers, choices must be plain words.
  ['age', 'weight', 'height', 'days', 'carbAdj', 'peri', 'meals'].forEach(k => { if (o[k] !== undefined && !isFinite(o[k])) delete o[k]; });
  ['goal', 'sex', 'bf', 'activity'].forEach(k => { if (o[k] !== undefined && !/^[A-Za-z ]{1,20}$/.test(String(o[k]))) delete o[k]; });
  if (o.meals !== undefined && [0, 3, 4, 5].indexOf(o.meals) < 0) delete o.meals;   // meals a day: 0 = standard
  return o;
}
// What a phone sends is never trusted: keep only the shapes the app really uses, so nothing harmful
// can be stored and shown later in the coach's admin.
const DATE_RE_ = /^\d{4}-\d{2}-\d{2}$/;
function cleanState_(st) {
  if (!st || typeof st !== 'object' || Array.isArray(st)) return {};
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const arr = v => Array.isArray(v) ? v : [];
  const str = (v, n) => (typeof v === 'string' || typeof v === 'number') ? String(v).slice(0, n) : '';
  const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
  const o = Object.assign({}, st);
  o.profile = st.profile ? cleanProfile_(obj(st.profile)) : null;
  o.choices = cleanChoices_(st.choices) || {};
  o.log = {};
  Object.keys(obj(st.log)).forEach(d => {
    const l = st.log[d];
    if (!DATE_RE_.test(d) || !l || ['T', 'H', 'R'].indexOf(l.type) < 0) return;
    o.log[d] = { type: l.type, done: arr(l.done).map(Number).filter(i => i >= 0 && i < 20 && i % 1 === 0).slice(0, 20) };
  });
  o.weights = {};
  Object.keys(obj(st.weights)).forEach(d => { const w = num(st.weights[d]); if (DATE_RE_.test(d) && w > 0 && w < 700) o.weights[d] = w; });
  o.tlog = arr(st.tlog).filter(x => x && DATE_RE_.test(x.d)).map(x => ({ d: x.d, day: str(x.day, 8), n: str(x.n, 40),
    x: arr(x.x).slice(0, 20).filter(e => e).map(e => ({ n: str(e.n, 60), s: arr(e.s).slice(0, 12).filter(Array.isArray).map(p => [num(p[0]), num(p[1])]) })) }));
  o.tbest = {};
  Object.keys(obj(st.tbest)).forEach(k => { const b = st.tbest[k]; if (b && k.length <= 60) o.tbest[k] = { kg: num(b.kg), r: num(b.r), v: num(b.v), d: DATE_RE_.test(b.d) ? b.d : '' }; });
  // Doses the client ticked: { date: { trt|ai: dose text } }, the last 6 months.
  o.ptaken = {};
  Object.keys(obj(st.ptaken)).filter(d => DATE_RE_.test(d)).sort().slice(-190).forEach(d => {
    const t = obj(st.ptaken[d]), k = {};
    PROTO_IDS.forEach(id => { if (/^[\d.]{1,8} mg$/.test(String(t[id]))) k[id] = t[id]; });
    if (Object.keys(k).length) o.ptaken[d] = k;
  });
  o.badges = arr(st.badges).filter(b => /^[\w-]{1,20}$/.test(String(b)));
  o.xp = num(st.xp);
  if (st.coachRev !== undefined) o.coachRev = num(st.coachRev);
  return o;
}
// Food choices: { T|H|R: { mealIndex: { P|C|F: food name } } }
function cleanChoices_(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  ['T', 'H', 'R'].forEach(d => {
    if (!c[d] || typeof c[d] !== 'object') return;
    out[d] = {};
    Object.keys(c[d]).forEach(i => {
      if (!/^\d{1,2}$/.test(i) || !c[d][i]) return;
      out[d][i] = {};
      ['P', 'C', 'F'].forEach(k => { if (typeof c[d][i][k] === 'string') out[d][i][k] = c[d][i][k].slice(0, 60); });
    });
  });
  return out;
}
function writeSummary_(sh, row, s) {
  if (!s) return;
  const set = (k, v) => { if (v !== undefined && v !== null) sh.getRange(row, col_(k)).setValue(cell_(v)); };
  set('Goal', s.goal); set('Sex', s.sex); set('Age', s.age); set('Height (cm)', s.height);
  set('Training days', s.days); set('Activity', s.activity); set('Body fat', s.bf);
  set('Carb adj (g)', s.carbAdj); set('Maintenance kcal', s.tdee);
  set('Training kcal', s.kcal); set('Protein (g)', s.P); set('Carbs (g)', s.C); set('Fat (g)', s.F);
  set('Rest kcal', s.restKcal);
}

function adminCreate_(req) {
  const phone = cleanPhone_(req.phone);
  const pin = String(req.pin || '');
  const name = String(req.name || '').trim().slice(0, 60);
  if (phone.length < 8) return { ok: false, error: 'bad_phone' };
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'bad_pin' };
  if (name.length < 2) return { ok: false, error: 'bad_name' };
  const sh = sheet_(TABS.clients);
  if (findRow_(sh, phone) !== -1) return { ok: false, error: 'exists' };
  const now = new Date();
  const profile = cleanProfile_(req.profile);
  let state = null;
  if (profile) {
    const today = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    const weights = {}; if (profile.weight) weights[today] = profile.weight;
    state = { profile: profile, choices: {}, log: {}, xp: 0, badges: [], shop: {}, weights: weights, upsell: { shown: [] }, coachRev: 1 };
  }
  const vals = newRow_();
  vals[col_('Phone') - 1] = txt_(phone);
  vals[col_('Name') - 1] = cell_(name, 60);
  vals[col_('Joined') - 1] = now;
  vals[col_('PIN (hashed)') - 1] = hash_(phone + ':' + pin);
  vals[col_('State (do not edit)') - 1] = state ? JSON.stringify(state) : '';
  vals[col_('Coach notes') - 1] = cell_(req.notes, 5000);
  vals[col_('Added by') - 1] = 'Coach';
  if (profile && profile.weight) {
    vals[col_('Start weight (kg)') - 1] = profile.weight;
    vals[col_('Latest weight (kg)') - 1] = profile.weight;
  }
  sh.appendRow(vals);
  writeSummary_(sh, sh.getLastRow(), req.summary);
  logActivity_(phone, name, 'coach', '', 'Client added by coach' + (profile ? ' with a plan' : ''));
  return { ok: true };
}

function adminUpdate_(req) {
  const phone = cleanPhone_(req.phone);
  const sh = sheet_(TABS.clients);
  const row = findRow_(sh, phone);
  if (row === -1) return { ok: false, error: 'not_found' };
  const name = sh.getRange(row, col_('Name')).getValue();
  const changes = [];
  if (req.notes !== undefined) {
    sh.getRange(row, col_('Coach notes')).setValue(cell_(req.notes, 5000));
  }
  if (req.name && String(req.name).trim().length >= 2) {
    sh.getRange(row, col_('Name')).setValue(cell_(String(req.name).trim(), 60));
    changes.push('name');
  }
  if (req.pin !== undefined && req.pin !== '') {
    const pin = String(req.pin);
    if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'bad_pin' };
    sh.getRange(row, col_('PIN (hashed)')).setValue(pinHash_(sh, row, pin));
    pinClear_(phone);
    changes.push('PIN');
  }
  const profile = cleanProfile_(req.profile);
  const choices = cleanChoices_(req.choices);
  const training = (req.training && (typeof req.training.on === 'boolean' || req.training.focus || req.training.decline)) ? req.training : null;
  let proto = null;
  if (req.proto) {
    proto = cleanProto_(req.proto);
    if (!proto) return { ok: false, error: 'bad_protocol' };
  }
  if (profile || choices || training || proto) {
    const cell = sh.getRange(row, col_('State (do not edit)'));
    const st = parseState_(cell.getValue()) ||
      { choices: {}, log: {}, xp: 0, badges: [], shop: {}, weights: {}, upsell: { shown: [] } };
    if (profile) {
      st.profile = Object.assign({}, st.profile || {}, profile);
      if (!Object.keys(st.weights || {}).length && st.profile.weight) {
        st.weights = {};
        st.weights[Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')] = st.profile.weight;
      }
      writeSummary_(sh, row, req.summary);
      changes.push('plan (' + [st.profile.goal, st.profile.weight + ' kg', 'carb adj ' + (st.profile.carbAdj || 0) + ' g'].join(' | ') + ')');
    }
    if (choices) {
      st.choices = choices;
      changes.push('foods');
    }
    if (training) {
      const was = st.training || {};
      const on = typeof training.on === 'boolean' ? training.on : !!was.on;
      const focus = String(training.focus || was.focus || '').slice(0, 12);
      st.training = { on: on, start: on ? (was.on && was.start ? was.start : today_()) : (was.start || ''), since: was.since || today_(), focus: focus };
      // A pending client request stays until the coach sets a focus (approve) or declines it.
      if (was.req && !training.focus && !training.decline) { st.training.req = was.req; st.training.reqN = was.reqN; st.training.reqAt = was.reqAt; }
      if (typeof training.on === 'boolean' && training.on !== !!was.on) changes.push(on ? 'training program ON' : 'training program OFF');
      if (training.focus && training.focus !== was.focus) changes.push('training focus: ' + focus + (was.req === training.focus ? ' (approved client request)' : ''));
      if (training.decline && was.req) changes.push('declined focus request (' + (was.reqN || was.req) + ')');
    }
    if (proto) {
      const was = st.proto || {}, before = was.items || {};
      // Doses are only expected from the day a schedule was set, so changing it never invents missed days.
      PROTO_IDS.forEach(id => {
        const n = proto.items[id], o = before[id]; if (!n) return;
        const same = o && was.on && ['mode', 'every', 'start'].every(k => o[k] === n[k]) && String(o.days) === String(n.days);
        n.since = same ? o.since : today_();
      });
      st.proto = proto;
      changes.push(proto.on ? 'protocol (' + PROTO_IDS.filter(id => proto.items[id]).map(id => { const x = proto.items[id];
        return x.n + ' ' + x.dose + ' mg ' + (x.mode === 'week' ? 'on ' + x.days.map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join('/') : 'every ' + x.every + ' day(s) from ' + x.start); }).join(' | ') + ')' : 'protocol OFF');
    }
    // Training and protocol come from the server on every sync; only plan or food changes need the phone to refresh.
    if (profile || choices) st.coachRev = (st.coachRev || 0) + 1;
    cell.setValue(JSON.stringify(st));
  }
  if (changes.length) logActivity_(phone, name, 'coach', '', 'Coach updated ' + changes.join(', '));
  return { ok: true };
}

/* ---------------- merge duplicate rows of one number ---------------- */
// Keeps the most recently active row (its login PIN stays), copies over the other rows'
// meal log, weigh-ins, workouts and notes where the kept row has nothing, then deletes them.
function adminMerge_(req) {
  const phone = cleanPhone_(req.phone);
  const sh = sheet_(TABS.clients);
  const rows = findRows_(sh, phone);
  if (rows.length < 2) return { ok: true, merged: 0 };
  const width = sh.getLastColumn();
  const keep = rows[0];
  const kv = rowObj_(sh.getRange(keep, 1, 1, width).getValues()[0]);
  const st = parseState_(kv['State (do not edit)']) || { choices: {}, log: {}, xp: 0, badges: [], shop: {}, weights: {}, upsell: { shown: [] } };
  st.log = st.log || {}; st.weights = st.weights || {}; st.tlog = st.tlog || []; st.tbest = st.tbest || {}; st.badges = st.badges || []; st.ptaken = st.ptaken || {};
  let notes = String(kv['Coach notes'] || '');
  let joined = kv['Joined'], startW = kv['Start weight (kg)'];
  rows.slice(1).forEach(r => {
    const o = rowObj_(sh.getRange(r, 1, 1, width).getValues()[0]);
    const os = parseState_(o['State (do not edit)']);
    if (os) {
      Object.keys(os.log || {}).forEach(d => { if (!st.log[d]) st.log[d] = os.log[d]; });
      Object.keys(os.weights || {}).forEach(d => { if (st.weights[d] == null) st.weights[d] = os.weights[d]; });
      const seen = {}; st.tlog.forEach(x => seen[x.d + x.day] = 1);
      (os.tlog || []).forEach(x => { if (!seen[x.d + x.day]) st.tlog.push(x); });
      Object.keys(os.tbest || {}).forEach(k => { if (!st.tbest[k] || os.tbest[k].v > st.tbest[k].v) st.tbest[k] = os.tbest[k]; });
      (os.badges || []).forEach(b => { if (st.badges.indexOf(b) < 0) st.badges.push(b); });
      st.xp = Math.max(st.xp || 0, os.xp || 0);
      if (!st.profile && os.profile) st.profile = os.profile;
      if (!st.training && os.training) st.training = os.training;
      if (!st.proto && os.proto) st.proto = os.proto;
      Object.keys(os.ptaken || {}).forEach(d => { if (!st.ptaken[d]) st.ptaken[d] = os.ptaken[d]; });
    }
    if (o['Coach notes'] && notes.indexOf(String(o['Coach notes'])) < 0) notes += (notes ? '\n' : '') + o['Coach notes'];
    if (o['Joined'] && (!joined || new Date(o['Joined']) < new Date(joined))) { joined = o['Joined']; if (o['Start weight (kg)']) startW = o['Start weight (kg)']; }
  });
  st.tlog.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  if (st.tlog.length > TLOG_MAX) st.tlog = st.tlog.slice(-TLOG_MAX);
  st.coachRev = (st.coachRev || 0) + 1;   // the phone picks up the merged history
  const str = fitState_(st);
  if (!str) return { ok: false, error: 'too_big' };
  sh.getRange(keep, col_('State (do not edit)')).setValue(str);
  sh.getRange(keep, col_('Coach notes')).setValue(cell_(notes, 20000));
  if (joined) sh.getRange(keep, col_('Joined')).setValue(joined);
  if (startW) sh.getRange(keep, col_('Start weight (kg)')).setValue(startW);
  rows.slice(1).sort((a, b) => b - a).forEach(r => sh.deleteRow(r));   // bottom-up so row numbers stay valid
  logActivity_(phone, kv['Name'], 'coach', '', 'Coach merged ' + (rows.length - 1) + ' duplicate account(s) into this one');
  return { ok: true, merged: rows.length - 1 };
}

/* ---------------- TRT / AI protocol (coach only) ---------------- */
// st.proto = { on, items: { trt|ai: { n, dose (mg), note, mode: 'every'|'week', every, days: [0-6, Sunday = 0], start, since } } }
const PROTO_IDS = ['trt', 'ai'];
const PROTO_MAX_MG = { trt: 1000, ai: 10 };   // anything above is a typing mistake
// Returns null if anything is wrong: a dose is never guessed or corrected.
function cleanProto_(p) {
  if (!p || typeof p !== 'object' || typeof p.on !== 'boolean') return null;
  const items = {};
  for (let i = 0; i < PROTO_IDS.length; i++) {
    const id = PROTO_IDS[i], x = p.items && p.items[id];
    if (!x) continue;
    const dose = Number(x.dose), n = String(x.n || '').trim();
    if (!n || n.length > 40 || !(dose > 0 && dose <= PROTO_MAX_MG[id])) return null;
    const start = String(x.start || '');
    if (!DATE_RE_.test(start) || isNaN(new Date(start + 'T12:00:00'))) return null;
    const o = { n: n, dose: Math.round(dose * 1000) / 1000, note: String(x.note || '').trim().slice(0, 60), start: start };
    if (!(o.dose > 0)) return null;
    if (x.mode === 'week') {
      const days = (Array.isArray(x.days) ? x.days : []).map(Number).filter((d, j, a) => d >= 0 && d <= 6 && d % 1 === 0 && a.indexOf(d) === j).sort();
      if (!days.length) return null;
      o.mode = 'week'; o.days = days;
    } else if (x.mode === 'every') {
      const e = Number(x.every);
      if (!(e >= 1 && e <= 60 && e % 1 === 0)) return null;
      o.mode = 'every'; o.every = e;
    } else return null;
    items[id] = o;
  }
  if (p.on && !Object.keys(items).length) return null;
  return { on: p.on, items: items };
}
function protoOut_(st) { const p = st && st.proto; return p && p.on ? { on: true, items: p.items } : null; }

/* ---------------- training program (coach only) ---------------- */
// The program has one version per muscle focus. Each focus is stored in its own Script Property
// (PROGRAM2_F_<id>, they are size-limited) plus PROGRAM2_META for the name, notes and focus list.
// Clients only receive their own focus, and only while the coach has switched the program on.
const X_ = (n, sets, reps, rpe, note, yt) => ({ n: n, sets: sets, reps: reps, rpe: rpe, rest: '', note: note || '', vid: yt ? 'https://youtu.be/' + yt : '' });
const DEFAULT_PROGRAM = {
  name: 'Upper / Lower Hypertrophy — 4 days',
  notes: 'Train 4 days a week (e.g. Mon, Tue, Thu, Fri or Sat), in the order shown. Weeks 1-14 repeat the same workouts; week 15 is a full rest week, then start again.\nStart each exercise at a weight you can do with good form at the bottom of the rep range, same weight on every set. When you have hit the top of the range on all sets twice (not necessarily in a row), add the smallest weight jump and start again at the bottom.\nRPE: 10 = no reps left in the tank, 9 = 1 left, 8 = 2 left, 7 = 3 left.',
  focuses: [
    { id: 'arms', n: 'Arms & Delts', days: [
      { id: 'U1', n: 'Upper 1', ex: [
        X_("Seated Front Raise (Dumbbell)", 1, '10-15', '10', "Cable or dumbbell. Brief hold at the top. Or: Seated Front Raise (Cable)", 'hSE_NDKUr4E'),
        X_("Seated Anterior Delt Press", 3, '6-10', '7-10', "1 second hold in the stretched position", '8muG4l-2qzw'),
        X_("Standing Lateral Raise (Cable)", 3, '10-17', '8-10', "Wrist level & across body. 1 second hold in the stretched position", 'hLrFCb1fm3w'),
        X_("Standing Overhead Tricep Extension (Cable)", 3, '10-15', '10', "Triceps lengthened. 1 second hold in the stretched position", 'jtLTcED38Dg'),
        X_("Prone Rear Delt Fly (Dumbbell)", 1, '10-15', '10', "Brief hold at top", 'CI4YSJjkHiI'),
        X_("Prone Rear Delt Row (Cable)", 3, '6-10', '7-10', "Cable or dumbbell. 1 second hold in the stretched position. Or: Prone Rear Delt Row (Dumbbell)", 'X9HZqdwLG2Y'),
        X_("Standing Bicep Curl (Cable)", 3, '10-17', '10', "Biceps in lengthened position. 1 second hold in the stretched position", 'fV9BpknCjGM')] },
      { id: 'L1', n: 'Lower 1', ex: [
        X_("Glute Bridge (Barbell)", 1, '10-15', '10', "Brief hold at top", '6EhYj5eSngY'),
        X_("Romanian Deadlift (Barbell)", 2, '6-10', '7-8', "2 second hold in the stretched position", 'zzy69jeonuQ'),
        X_("Hip Dominant Leg Press", 2, '6-10', '7-9', "No pause", '2WzJbFY__lk'),
        X_("Seated Leg Curl", 2, '6-10', '8-10', "2 second hold in the stretched position. Or: Lying Hamstring Curl", '_tDFqltIZaA'),
        X_("Seated Calf Raise", 2, '6-10', '8-10', "2-3 sec pause at the bottom & drive ankles forward as much as possible", 'wunwfcVol2I')] },
      { id: 'U2', n: 'Upper 2', ex: [
        X_("Bench Press (Dumbbell)", 2, '6-10', '7-10', "1 second hold in the stretched position", 'hm_TrCkhJgo'),
        X_("Lat Dominant Row (Cable)", 2, '6-10', '7-10', "1 second hold in the stretched position", '0G3W83dFUeY'),
        X_("Incline Bench Press (Dumbbell)", 2, '6-10', '7-10', "1 second hold in the stretched position", '6Oa_GPkz8QQ'),
        X_("Neutral Grip Lat Pulldown", 2, '6-10', '7-10', "1 second hold in the stretched position", 'KgZqDuNx7rI'),
        X_("Tricep Extension (Cable)", 2, '10-15', '10', "Position: on knees. 1 second hold in the stretched position", '38lXlNqTRbU'),
        X_("Hammer Curl (Cable)", 2, '10-15', '10', "Position: facing away. 1 second hold in the stretched position", 'Bx4A5FYZfAU')] },
      { id: 'L2', n: 'Lower 2', ex: [
        X_("Quad Dominant Leg Press", 2, '6-10', '7-9', "2 second hold in the stretched position. Or: Hack Squat", 'A218isnErfM'),
        X_("Leg Extension", 2, '10-15', '10', "Brief hold at top", 'tRWzcZ5cnNc'),
        X_("Sissy Squat", 2, '1+', '9-10', "As many good reps as you can. On hack squat or as in the video. 1 second hold in the stretched position", 'VUiFlZ2FsKA'),
        X_("Standing Lateral Raise (Dumbbell)", 3, '10-15', '10', "Brief hold at top", 'Y29xKcze8Ik'),
        X_("Straight Leg Calf Raise", 2, '6-10', '7-9', "2 second hold at the bottom", '2SOQbnSJSbo'),
        X_("Abs Crunch (Cable)", 2, '6-10', '7-9', "Position: kneel down. 1 second hold in the stretched position", '_GUFTy1oBZY')] }] },
    { id: 'torso', n: 'Chest & Back', days: [
      { id: 'U1', n: 'Upper 1', ex: [
        X_("Bench Press (Dumbbell)", 3, '6-10', '7-10', "1 second hold in the stretched position", 'hm_TrCkhJgo'),
        X_("Lat Dominant Row (Cable)", 3, '6-10', '7-10', "1 second hold in the stretched position", '0G3W83dFUeY'),
        X_("Incline Bench Press (Dumbbell)", 3, '6-10', '7-10', "1 second hold in the stretched position", '6Oa_GPkz8QQ'),
        X_("Neutral Grip Lat Pulldown", 3, '6-10', '7-10', "1 second hold in the stretched position", 'KgZqDuNx7rI'),
        X_("Tricep Extension (Cable)", 2, '10-15', '10', "Position: on knees. 1 second hold in the stretched position", '38lXlNqTRbU'),
        X_("Hammer Curl (Cable)", 2, '10-15', '10', "Position: facing away. 1 second hold in the stretched position", 'Bx4A5FYZfAU')] },
      { id: 'L1', n: 'Lower 1', ex: [
        X_("Glute Bridge (Barbell)", 1, '10-15', '10', "Brief hold at top", '6EhYj5eSngY'),
        X_("Romanian Deadlift (Barbell)", 2, '6-10', '7-8', "2 second hold in the stretched position", 'zzy69jeonuQ'),
        X_("Hip Dominant Leg Press", 2, '6-10', '7-9', "No pause", '2WzJbFY__lk'),
        X_("Seated Leg Curl", 2, '6-10', '8-10', "2 second hold in the stretched position. Or: Lying Hamstring Curl", '_tDFqltIZaA'),
        X_("Seated Calf Raise", 2, '6-10', '8-10', "2-3 sec pause at the bottom & drive ankles forward as much as possible", 'wunwfcVol2I')] },
      { id: 'U2', n: 'Upper 2', ex: [
        X_("Seated Front Raise (Dumbbell)", 1, '10-15', '10', "Cable or dumbbell. Brief hold at the top. Or: Seated Front Raise (Cable)", 'hSE_NDKUr4E'),
        X_("Seated Anterior Delt Press", 2, '6-10', '7-10', "1 second hold in the stretched position", '8muG4l-2qzw'),
        X_("Standing Lateral Raise (Cable)", 2, '10-17', '8-10', "Wrist level & across body. 1 second hold in the stretched position", 'hLrFCb1fm3w'),
        X_("Standing Overhead Tricep Extension (Cable)", 2, '10-15', '10', "Triceps lengthened. 1 second hold in the stretched position", 'jtLTcED38Dg'),
        X_("Prone Rear Delt Fly (Dumbbell)", 1, '10-15', '10', "Brief hold at top", 'CI4YSJjkHiI'),
        X_("Prone Rear Delt Row (Cable)", 3, '6-10', '7-10', "Cable or dumbbell. 1 second hold in the stretched position. Or: Prone Rear Delt Row (Dumbbell)", 'X9HZqdwLG2Y'),
        X_("Standing Bicep Curl (Cable)", 2, '10-17', '10', "Biceps in lengthened position. 1 second hold in the stretched position", 'fV9BpknCjGM')] },
      { id: 'L2', n: 'Lower 2', ex: [
        X_("Quad Dominant Leg Press", 2, '6-10', '7-9', "2 second hold in the stretched position. Or: Hack Squat", 'A218isnErfM'),
        X_("Leg Extension", 2, '10-15', '10', "Brief hold at top", 'tRWzcZ5cnNc'),
        X_("Sissy Squat", 2, '1+', '9-10', "As many good reps as you can. On hack squat or as in the video. 1 second hold in the stretched position", 'VUiFlZ2FsKA'),
        X_("Standing Lateral Raise (Dumbbell)", 2, '10-15', '10', "Brief hold at top", 'Y29xKcze8Ik'),
        X_("Straight Leg Calf Raise", 2, '6-10', '7-9', "2 second hold at the bottom", '2SOQbnSJSbo'),
        X_("Standing Chest Fly (Cable)", 3, '6-10', '7-9', "1 second hold in the stretched position", 'T7unVbaT7bM'),
        X_("Abs Crunch (Cable)", 2, '6-10', '7-9', "Position: kneel down. 1 second hold in the stretched position", '_GUFTy1oBZY')] }] },
    { id: 'quads', n: 'Quads', days: [
      { id: 'L1', n: 'Lower 1', ex: [
        X_("Quad Dominant Leg Press", 3, '6-10', '7-9', "2 second hold in the stretched position. Or: Hack Squat", 'A218isnErfM'),
        X_("Leg Extension", 3, '10-15', '10', "Brief hold at top", 'tRWzcZ5cnNc'),
        X_("Sissy Squat", 3, '1+', '9-10', "As many good reps as you can. On hack squat or as in the video. 1 second hold in the stretched position", 'VUiFlZ2FsKA'),
        X_("Straight Leg Calf Raise", 2, '6-10', '7-9', "2 second hold at the bottom", '2SOQbnSJSbo'),
        X_("Abs Crunch (Cable)", 2, '6-10', '7-9', "Position: kneel down. 1 second hold in the stretched position", '_GUFTy1oBZY')] },
      { id: 'U1', n: 'Upper 1', ex: [
        X_("Seated Front Raise (Dumbbell)", 1, '10-15', '10', "Cable or dumbbell. Brief hold at the top. Or: Seated Front Raise (Cable)", 'hSE_NDKUr4E'),
        X_("Seated Anterior Delt Press", 2, '6-10', '7-10', "1 second hold in the stretched position", '8muG4l-2qzw'),
        X_("Standing Lateral Raise (Cable)", 2, '10-17', '8-10', "Wrist level & across body. 1 second hold in the stretched position", 'hLrFCb1fm3w'),
        X_("Standing Overhead Tricep Extension (Cable)", 2, '10-15', '10', "Triceps lengthened. 1 second hold in the stretched position", 'jtLTcED38Dg'),
        X_("Prone Rear Delt Fly (Dumbbell)", 1, '10-15', '10', "Brief hold at top", 'CI4YSJjkHiI'),
        X_("Prone Rear Delt Row (Cable)", 2, '6-10', '7-10', "Cable or dumbbell. 1 second hold in the stretched position. Or: Prone Rear Delt Row (Dumbbell)", 'X9HZqdwLG2Y'),
        X_("Standing Bicep Curl (Cable)", 2, '10-17', '10', "Biceps in lengthened position. 1 second hold in the stretched position", 'fV9BpknCjGM')] },
      { id: 'L2', n: 'Lower 2', ex: [
        X_("Glute Bridge (Barbell)", 1, '10-15', '10', "Brief hold at top", '6EhYj5eSngY'),
        X_("Romanian Deadlift (Barbell)", 2, '6-10', '7-8', "2 second hold in the stretched position", 'zzy69jeonuQ'),
        X_("Hip Dominant Leg Press", 3, '6-10', '7-9', "No pause", '2WzJbFY__lk'),
        X_("Quad Dominant Split Squat", 1, '6-10', '7-9', "2 second hold in the stretched position", '2YhcpVkhrH4'),
        X_("Seated Leg Curl", 2, '6-10', '8-10', "2 second hold in the stretched position. Or: Lying Hamstring Curl", '_tDFqltIZaA'),
        X_("Seated Calf Raise", 2, '6-10', '8-10', "2-3 sec pause at the bottom & drive ankles forward as much as possible", 'wunwfcVol2I')] },
      { id: 'U2', n: 'Upper 2', ex: [
        X_("Bench Press (Dumbbell)", 2, '6-10', '7-10', "1 second hold in the stretched position", 'hm_TrCkhJgo'),
        X_("Lat Dominant Row (Cable)", 2, '6-10', '7-10', "1 second hold in the stretched position", '0G3W83dFUeY'),
        X_("Incline Bench Press (Dumbbell)", 2, '6-10', '7-10', "1 second hold in the stretched position", '6Oa_GPkz8QQ'),
        X_("Neutral Grip Lat Pulldown", 2, '6-10', '7-10', "1 second hold in the stretched position", 'KgZqDuNx7rI'),
        X_("Tricep Extension (Cable)", 2, '10-15', '10', "Position: on knees. 1 second hold in the stretched position", '38lXlNqTRbU'),
        X_("Hammer Curl (Cable)", 2, '10-15', '10', "Position: facing away. 1 second hold in the stretched position", 'Bx4A5FYZfAU')] }] },
    { id: 'glutes', n: 'Glutes & Hamstrings', days: [
      { id: 'L1', n: 'Lower 1', ex: [
        X_("Glute Bridge (Barbell)", 2, '10-15', '10', "Brief hold at top", '6EhYj5eSngY'),
        X_("Romanian Deadlift (Barbell)", 2, '6-10', '7-8', "2 second hold in the stretched position", 'zzy69jeonuQ'),
        X_("Hip Dominant Leg Press", 3, '6-10', '7-9', "No pause", '2WzJbFY__lk'),
        X_("Seated Leg Curl", 2, '6-10', '8-10', "2 second hold in the stretched position. Or: Lying Hamstring Curl", '_tDFqltIZaA'),
        X_("Seated Calf Raise", 2, '6-10', '8-10', "2-3 sec pause at the bottom & drive ankles forward as much as possible", 'wunwfcVol2I'),
        X_("Glute Medius Kickback (Cable)", 2, '10-15', '10', "2 second hold in the stretched position", 'wkkZfPrEU40')] },
      { id: 'U1', n: 'Upper 1', ex: [
        X_("Seated Front Raise (Dumbbell)", 1, '10-15', '10', "Cable or dumbbell. Brief hold at the top. Or: Seated Front Raise (Cable)", 'hSE_NDKUr4E'),
        X_("Seated Anterior Delt Press", 2, '6-10', '7-10', "1 second hold in the stretched position", '8muG4l-2qzw'),
        X_("Standing Lateral Raise (Cable)", 2, '10-17', '8-10', "Wrist level & across body. 1 second hold in the stretched position", 'hLrFCb1fm3w'),
        X_("Standing Overhead Tricep Extension (Cable)", 2, '10-15', '10', "Triceps lengthened. 1 second hold in the stretched position", 'jtLTcED38Dg'),
        X_("Prone Rear Delt Fly (Dumbbell)", 1, '10-15', '10', "Brief hold at top", 'CI4YSJjkHiI'),
        X_("Prone Rear Delt Row (Cable)", 2, '6-10', '7-10', "Cable or dumbbell. 1 second hold in the stretched position. Or: Prone Rear Delt Row (Dumbbell)", 'X9HZqdwLG2Y'),
        X_("Standing Bicep Curl (Cable)", 2, '10-17', '10', "Biceps in lengthened position. 1 second hold in the stretched position", 'fV9BpknCjGM')] },
      { id: 'L2', n: 'Lower 2', ex: [
        X_("Quad Dominant Leg Press", 3, '6-10', '7-9', "2 second hold in the stretched position. Or: Hack Squat", 'A218isnErfM'),
        X_("Leg Extension", 3, '10-15', '10', "Brief hold at top", 'tRWzcZ5cnNc'),
        X_("Sissy Squat", 3, '1+', '9-10', "As many good reps as you can. On hack squat or as in the video. 1 second hold in the stretched position", 'VUiFlZ2FsKA'),
        X_("Straight Leg Calf Raise", 2, '6-10', '7-9', "2 second hold at the bottom", '2SOQbnSJSbo'),
        X_("Abs Crunch (Cable)", 2, '6-10', '7-9', "Position: kneel down. 1 second hold in the stretched position", '_GUFTy1oBZY')] },
      { id: 'U2', n: 'Upper 2', ex: [
        X_("Bench Press (Dumbbell)", 2, '6-10', '7-10', "1 second hold in the stretched position", 'hm_TrCkhJgo'),
        X_("Lat Dominant Row (Cable)", 2, '6-10', '7-10', "1 second hold in the stretched position", '0G3W83dFUeY'),
        X_("Incline Bench Press (Dumbbell)", 2, '6-10', '7-10', "1 second hold in the stretched position", '6Oa_GPkz8QQ'),
        X_("Neutral Grip Lat Pulldown", 2, '6-10', '7-10', "1 second hold in the stretched position", 'KgZqDuNx7rI'),
        X_("Tricep Extension (Cable)", 2, '10-15', '10', "Position: on knees. 1 second hold in the stretched position", '38lXlNqTRbU'),
        X_("Hammer Curl (Cable)", 2, '10-15', '10', "Position: facing away. 1 second hold in the stretched position", 'Bx4A5FYZfAU')] }] },
    // Private programs (priv): only clients the coach assigns get them, with their own name and notes.
    { id: 'saad', n: 'SAAD program', priv: true,
      notes: 'Train 6 days a week: Day 1, Day 2, Day 3, then repeat Day 1, Day 2, Day 3.\nStart each exercise at a weight you can do with good form at the bottom of the rep range. When you hit the top of the range on all sets, add a little weight.\nRPE: 10 = no reps left in the tank, 9 = 1 left, 8 = 2 left, 7 = 3 left.',
      days: [
      { id: 'S1', n: 'Day 1', ex: [
        X_("Incline Dumbbell Chest Press", 3, '10-15', '7-10', '', '6Oa_GPkz8QQ'),
        X_("Dumbbell Chest Press", 3, '10-15', '7-10', '', 'hm_TrCkhJgo'),
        X_("Hammer Curls", 3, '6-10', '10'),
        X_("Curls", 3, '6-10', '7-10'),
        X_("Forearm Curls", 2, '10-15', '7-10'),
        X_("Palms-Down Wrist Curls", 2, '10-15', '7-10'),
        X_("Lateral Raises", 3, '10-15', '7-10', '', 'Y29xKcze8Ik'),
        X_("Dumbbell Shoulder Press", 3, '10-15', '7-10'),
        X_("Rear Delt Cable Pull", 3, '10-15', '7-10'),
        X_("Triceps Pushdowns", 3, '10-15', '7-10'),
        X_("Overhead Triceps Extension", 3, '10-15', '7-10')] },
      { id: 'S2', n: 'Day 2', ex: [
        X_("Barbell Row", 3, '6-10', '7-10'),
        X_("Lat Pulldown", 3, '10-15', '7-10'),
        X_("Hammer Curls", 3, '6-10', '10'),
        X_("Curls", 3, '6-10', '7-10'),
        X_("Forearm Curls", 2, '10-15', '7-10'),
        X_("Palms-Down Wrist Curls", 2, '10-15', '7-10'),
        X_("Lateral Raises", 3, '10-15', '7-10', '', 'Y29xKcze8Ik'),
        X_("Dumbbell Shoulder Press", 3, '10-15', '7-10'),
        X_("Rear Delt Cable Pull", 3, '10-15', '7-10'),
        X_("Triceps Pushdowns", 3, '10-15', '7-10'),
        X_("Overhead Triceps Extension", 3, '10-15', '7-10')] },
      { id: 'S3', n: 'Day 3', ex: [
        X_("Hack Squat", 3, '10-15', '7-10'),
        X_("Leg Extension", 3, '10-15', '7-10', '', 'tRWzcZ5cnNc'),
        X_("Seated Hamstring Curl", 3, '10-15', '7-10', '', '_tDFqltIZaA'),
        X_("Calf Raises", 3, '10-15', '7-10', '', '2SOQbnSJSbo')] }] }
  ]
};
// One Sheets cell holds at most 50,000 characters. Keep a full 15-week program of workouts,
// and if the state still doesn't fit, drop the oldest workouts rather than stop saving.
const TLOG_MAX = 64;
function fitState_(st) {
  let str = JSON.stringify(st);
  while (str.length >= 48000 && st.tlog && st.tlog.length > 8) {
    st.tlog = st.tlog.slice(Math.ceil(st.tlog.length / 8));
    str = JSON.stringify(st);
  }
  return str.length < 48000 ? str : '';
}
function today_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function program_() {
  const P = PropertiesService.getScriptProperties();
  const meta = parseState_(P.getProperty('PROGRAM2_META'));
  if (!meta) return DEFAULT_PROGRAM;
  const focuses = (meta.focuses || []).map(f => parseState_(P.getProperty('PROGRAM2_F_' + f.id)) || { id: f.id, n: f.n, priv: !!f.priv, days: [] });
  // Private programs added to the code after the coach first saved the program still show up.
  DEFAULT_PROGRAM.focuses.forEach(f => { if (f.priv && !focuses.some(x => x.id === f.id) && (meta.dropped || []).indexOf(f.id) < 0) focuses.push(f); });
  return { name: meta.name, notes: meta.notes, focuses: focuses };
}
const hasEx_ = f => f && (f.days || []).some(d => d.ex && d.ex.length);
function focusOf_(prog, id) {
  const fs = prog.focuses || [];
  return fs.find(f => f.id === id && hasEx_(f)) || fs.find(f => !f.priv && hasEx_(f)) || fs[0] || null;
}
function trainingOut_(st) {
  const t = st && st.training;
  if (!t || !t.on) return null;
  const prog = program_(), f = focusOf_(prog, t.focus);
  if (!f) return null;
  const days = f.days.filter(d => d.ex && d.ex.length);
  // A private program stands on its own: its own name and notes, no focus choices.
  if (f.priv) return { on: true, start: t.start || '', focus: f.id, req: '', reqN: '', focuses: [],
    prog: { name: f.n, notes: f.notes || '', focus: '', own: true, days: days } };
  return { on: true, start: t.start || '', focus: f.id, req: t.req || '', reqN: t.reqN || '',
    focuses: (prog.focuses || []).filter(x => !x.priv && hasEx_(x)).map(x => ({ id: x.id, n: x.n })),
    prog: { name: prog.name, notes: prog.notes, focus: f.n, days: days } };
}
function cleanDays_(days) {
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  return (Array.isArray(days) ? days : []).slice(0, 7).map((d, i) => ({
    id: str(d.id, 8) || ('D' + (i + 1)), n: str(d.n, 40) || ('Day ' + (i + 1)),
    ex: (Array.isArray(d.ex) ? d.ex : []).slice(0, 14).filter(e => e && String(e.n || '').trim())
      .map(e => ({ n: str(e.n, 60).trim(), sets: Math.max(1, Math.min(10, parseInt(e.sets, 10) || 1)),
        reps: str(e.reps, 12), rpe: str(e.rpe, 8), rest: str(e.rest, 16), note: str(e.note, 120),
        vid: /^https:\/\//.test(String(e.vid || '')) ? str(e.vid, 200) : '' })) }));
}
function adminSaveProgram_(req) {
  const p = req.program;
  if (!p || !Array.isArray(p.focuses) || !p.focuses.length) return { ok: false, error: 'bad_program' };
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const P = PropertiesService.getScriptProperties();
  const meta = { name: str(p.name, 80) || 'Program', notes: str(p.notes, 1500), focuses: [] };
  const out = [];
  for (let i = 0; i < Math.min(12, p.focuses.length); i++) {
    const f = p.focuses[i];
    const id = str(f.id, 12).replace(/[^\w-]/g, '') || ('f' + i);
    const clean = { id: id, n: str(f.n, 40) || 'Focus', days: cleanDays_(f.days) };
    if (f.priv) { clean.priv = true; clean.notes = str(f.notes, 1500); }
    const s = JSON.stringify(clean);
    if (s.length > 8500) return { ok: false, error: 'program_too_big' };
    out.push([id, s]); meta.focuses.push({ id: id, n: clean.n, priv: !!clean.priv });
  }
  // Remember private programs the coach removed, so they don't come back from the defaults.
  meta.dropped = DEFAULT_PROGRAM.focuses.filter(f => f.priv && !meta.focuses.some(x => x.id === f.id)).map(f => f.id);
  out.forEach(x => P.setProperty('PROGRAM2_F_' + x[0], x[1]));
  P.setProperty('PROGRAM2_META', JSON.stringify(meta));
  logActivity_('', 'Coach', 'coach', '', 'Coach updated the training program');
  return { ok: true, program: program_() };
}

/* ---------------- formatting + cleanup ---------------- */
function formatTabs_(ss) {
  const W = {
    Clients: [120,140,135,135,90,70,50,80,100,100,100,300,90,100,90,90,110,100,85,85,85,90,95,90,70,60,120,520,75],
    Activity: [135,120,140,140,95,440,70],
    'Weigh-ins': [135,120,140,95,95]
  };
  Object.keys(W).forEach(name => {
    const sh = ss.getSheetByName(name); if (!sh) return;
    W[name].forEach((w, i) => sh.setColumnWidth(i + 1, w));
    const rows = Math.max(sh.getMaxRows() - 1, 1);
    sh.getRange(2, 1, rows, sh.getMaxColumns()).setVerticalAlignment('middle').setWrap(false).setFontSize(10);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setWrap(true).setVerticalAlignment('middle');
    sh.setRowHeight(1, 36);
  });
  const ts = 'dd/mm/yyyy HH:mm';
  ss.getSheetByName('Clients').getRange('C2:D').setNumberFormat(ts);
  ss.getSheetByName('Activity').getRange('A2:A').setNumberFormat(ts);
  ss.getSheetByName('Weigh-ins').getRange('A2:A').setNumberFormat(ts);
  ss.getSheetByName('Weigh-ins').getRange('E2:E').setNumberFormat('0.0');
}

/** Run once from the editor: removes rows whose name starts with "TEST" and tidies the layout. */
function tidy() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  [[TABS.clients, 2], [TABS.activity, 3], [TABS.weights, 3]].forEach(([name, nameCol]) => {
    const sh = ss.getSheetByName(name); const last = sh.getLastRow(); if (last < 2) return;
    const names = sh.getRange(2, nameCol, last - 1, 1).getValues();
    for (let i = names.length - 1; i >= 0; i--) if (String(names[i][0]).indexOf('TEST') === 0) sh.deleteRow(i + 2);
  });
  formatTabs_(ss);
}
