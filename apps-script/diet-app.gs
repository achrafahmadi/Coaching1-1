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
    lock.waitLock(15000);
    const req = JSON.parse(e.postData.contents || '{}');
    if (req.action === 'login') return json_(login_(req));
    if (req.action === 'sync') return json_(sync_(req));
    if (String(req.action || '').indexOf('admin') === 0) return json_(admin_(req));
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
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
function hash_(s) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'aac-diet:' + s);
  return raw.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}
function sheet_(name) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name); }
function findRow_(sh, phone) {
  const n = sh.getLastRow();
  if (n < 2) return -1;
  const ids = sh.getRange(2, 1, n - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (cleanPhone_(ids[i][0]) === phone) return i + 2;
  return -1;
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

/* ---------------- login ---------------- */
function login_(req) {
  const phone = cleanPhone_(req.phone);
  const pin = String(req.pin || '');
  if (phone.length < 8) return { ok: false, error: 'bad_phone' };
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'bad_pin' };
  const key = 'pin:' + phone;
  if (tries_(key) >= PIN_MAX_TRIES) return { ok: false, error: 'locked' };
  const sh = sheet_(TABS.clients);
  const row = findRow_(sh, phone);
  const now = new Date();
  if (row === -1) {
    const vals = newRow_();
    vals[col_('Phone') - 1] = txt_(phone);
    vals[col_('Name') - 1] = String(req.name || '').slice(0, 60);
    vals[col_('Joined') - 1] = now;
    vals[col_('Last active') - 1] = now;
    vals[col_('PIN (hashed)') - 1] = hash_(phone + ':' + pin);
    vals[col_('Added by') - 1] = 'Client';
    sh.appendRow(vals);
    logActivity_(phone, req.name, 'signup', '', 'New client');
    return { ok: true, isNew: true, state: null };
  }
  const saved = sh.getRange(row, col_('PIN (hashed)')).getValue();
  if (saved && saved !== pinHash_(sh, row, pin)) {
    fail_(key, PIN_LOCK_SECONDS);
    return { ok: false, error: 'wrong_pin' };
  }
  clearFails_(key);
  if (!saved) sh.getRange(row, col_('PIN (hashed)')).setValue(pinHash_(sh, row, pin));
  sh.getRange(row, col_('Last active')).setValue(now);
  const name = sh.getRange(row, col_('Name')).getValue();
  const state = parseState_(sh.getRange(row, col_('State (do not edit)')).getValue());
  return { ok: true, isNew: false, name: name, state: state };
}

/* ---------------- sync ---------------- */
function sync_(req) {
  const phone = cleanPhone_(req.phone);
  const key = 'pin:' + phone;
  if (tries_(key) >= PIN_MAX_TRIES) return { ok: false, error: 'locked' };
  const sh = sheet_(TABS.clients);
  const row = findRow_(sh, phone);
  if (row === -1) return { ok: false, error: 'not_found' };
  const saved = sh.getRange(row, col_('PIN (hashed)')).getValue();
  if (saved !== pinHash_(sh, row, String(req.pin || ''))) {
    fail_(key, PIN_LOCK_SECONDS);
    return { ok: false, error: 'wrong_pin' };
  }

  // If the coach changed the plan since this phone last saw it, the coach's plan wins
  // and is sent back to the app.
  let coachUpdate = null;
  if (req.state) {
    const server = parseState_(sh.getRange(row, col_('State (do not edit)')).getValue());
    const srvRev = (server && server.coachRev) || 0;
    if (srvRev > (req.state.coachRev || 0)) {
      if (server.profile) req.state.profile = server.profile;
      if (server.choices) req.state.choices = server.choices;
      req.state.coachRev = srvRev;
      coachUpdate = { profile: server.profile || null, choices: server.choices || null, coachRev: srvRev };
    }
  }

  const s = req.summary || {};
  const set = (k, v) => { if (v !== undefined && v !== null) sh.getRange(row, col_(k)).setValue(v); };
  set('Last active', new Date());
  if (!coachUpdate) {
    set('Name', s.name);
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
    const str = JSON.stringify(req.state);
    if (str.length < 48000) sh.getRange(row, col_('State (do not edit)')).setValue(str);
  }

  const ev = req.event;
  if (ev && ev.type) {
    logActivity_(phone, s.name, ev.type, ev.date || '', ev.details || '', ev.kcal || '');
    if (ev.type === 'weight' && ev.kg) {
      sheet_(TABS.weights).appendRow([new Date(), txt_(phone), s.name || '', ev.date || '', Number(ev.kg)]);
    }
  }
  return { ok: true, coachUpdate: coachUpdate };
}

function logActivity_(phone, name, type, date, details, kcal) {
  sheet_(TABS.activity).appendRow([new Date(), txt_(phone), name || '', type, date || '', details || '', kcal || '']);
}

/* ---------------- admin (coach) ---------------- */
function admin_(req) {
  const stored = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!stored) return { ok: false, error: 'admin_not_set' };
  if (tries_('admin') >= ADMIN_MAX_TRIES) return { ok: false, error: 'locked' };
  if (String(req.password || '') !== stored) {
    fail_('admin', ADMIN_LOCK_SECONDS);
    return { ok: false, error: 'wrong_password' };
  }
  clearFails_('admin');
  switch (req.action) {
    case 'adminLogin': return { ok: true };
    case 'adminList': return adminList_();
    case 'adminClient': return adminClient_(req);
    case 'adminCreate': return adminCreate_(req);
    case 'adminUpdate': return adminUpdate_(req);
  }
  return { ok: false, error: 'unknown_action' };
}

// What the admin page shows for one client.
function clientView_(r, full) {
  const st = parseState_(r['State (do not edit)']);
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
  };
  if (full) {
    o.profile = (st && st.profile) || null;
    o.coachRev = (st && st.coachRev) || 0;
    o.log = Object.keys(log).sort().slice(-35).map(d => ({ date: d, type: log[d].type, done: (log[d].done || []).length }));
    o.badges = (st && st.badges) || [];
    o.choices = (st && st.choices) || {};
  }
  return o;
}

function allRows_() {
  const sh = sheet_(TABS.clients);
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, sh.getLastColumn()).getValues().map(rowObj_);
}

function adminList_() {
  return { ok: true, clients: allRows_().filter(r => r['Phone'] !== '').map(r => clientView_(r, false)) };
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
  return { ok: true, client: client };
}

const PROFILE_KEYS = ['goal', 'sex', 'age', 'weight', 'height', 'bf', 'activity', 'days', 'carbAdj'];
function cleanProfile_(p) {
  if (!p) return null;
  const o = {};
  PROFILE_KEYS.forEach(k => { if (p[k] !== undefined && p[k] !== null && p[k] !== '') o[k] = p[k]; });
  ['age', 'weight', 'height', 'days', 'carbAdj'].forEach(k => { if (o[k] !== undefined) o[k] = Number(o[k]); });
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
  const set = (k, v) => { if (v !== undefined && v !== null) sh.getRange(row, col_(k)).setValue(v); };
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
  vals[col_('Name') - 1] = name;
  vals[col_('Joined') - 1] = now;
  vals[col_('PIN (hashed)') - 1] = hash_(phone + ':' + pin);
  vals[col_('State (do not edit)') - 1] = state ? JSON.stringify(state) : '';
  vals[col_('Coach notes') - 1] = String(req.notes || '');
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
    sh.getRange(row, col_('Coach notes')).setValue(String(req.notes));
  }
  if (req.name && String(req.name).trim().length >= 2) {
    sh.getRange(row, col_('Name')).setValue(String(req.name).trim().slice(0, 60));
    changes.push('name');
  }
  if (req.pin !== undefined && req.pin !== '') {
    const pin = String(req.pin);
    if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'bad_pin' };
    sh.getRange(row, col_('PIN (hashed)')).setValue(pinHash_(sh, row, pin));
    clearFails_('pin:' + phone);
    changes.push('PIN');
  }
  const profile = cleanProfile_(req.profile);
  const choices = cleanChoices_(req.choices);
  if (profile || choices) {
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
    st.coachRev = (st.coachRev || 0) + 1;
    cell.setValue(JSON.stringify(st));
  }
  if (changes.length) logActivity_(phone, name, 'coach', '', 'Coach updated ' + changes.join(', '));
  return { ok: true };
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
