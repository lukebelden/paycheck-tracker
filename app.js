(() => {
'use strict';

/* ---------- helpers ---------- */
const KEY = 'pt-data-v1', SYNC_KEY = 'pt-sync-v1', GIST_FILE = 'paycheck-tracker-data.json';
const $ = id => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const today = () => ymd(new Date());
const sum = (l, f) => l.reduce((t, x) => t + f(x), 0);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dec = h => (Math.round(h * 100) / 100).toFixed(2); // timecard style, e.g. 7.70
const fmtHD = h => `${fmtH(h)} (${dec(h)})`;
const fmtH = h => { const t = Math.round(h * 60), hh = Math.floor(t / 60), mm = t % 60; return mm ? `${hh}h ${mm}m` : `${hh}h`; };
const fmtDate = (s, o = { weekday: 'short', month: 'short', day: 'numeric' }) => parse(s).toLocaleDateString('en-US', o);
const fmtTime = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + pad(m) : ''}${h < 12 ? 'am' : 'pm'}`; };
const toHM = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const daysUntil = s => Math.round((parse(s) - parse(today())) / 864e5);

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FREQ = {
  weekly: { label: 'Weekly', m: 52 / 12 },
  biweekly: { label: 'Every 2 weeks', m: 26 / 12 },
  monthly: { label: 'Monthly', m: 1 },
  quarterly: { label: 'Every 3 months', m: 1 / 3 },
  yearly: { label: 'Yearly', m: 1 / 12 }
};
const TAX_MODES = {
  none: 'Show pay before taxes',
  or: 'Estimate for Oregon (2026)',
  fed: 'Federal only (state with no income tax)',
  flat: 'Use my own percentage'
};
const CATS = ['Housing', 'Utilities', 'Phone & internet', 'Transportation', 'Insurance', 'Streaming', 'Music', 'Gaming', 'Software', 'Fitness', 'Food', 'Loans & credit', 'Other'];
const QUICK = [
  ['Rent', 'bill', 'Housing', 'monthly'], ['Electric', 'bill', 'Utilities', 'monthly'], ['Phone', 'bill', 'Phone & internet', 'monthly'],
  ['Internet', 'bill', 'Phone & internet', 'monthly'], ['Car insurance', 'bill', 'Insurance', 'monthly'], ['Car payment', 'bill', 'Loans & credit', 'monthly'],
  ['Netflix', 'subscription', 'Streaming', 'monthly'], ['Spotify', 'subscription', 'Music', 'monthly'], ['Xbox Game Pass', 'subscription', 'Gaming', 'monthly'],
  ['Gym', 'subscription', 'Fitness', 'monthly'], ['Amazon Prime', 'subscription', 'Other', 'yearly']
];

/* ---------- data ---------- */
function defaults() {
  return {
    settings: { taxMode: 'none', taxPct: 0, weekStart: 1, jobs: [], activeJob: null, budget: newBudget(), historyDays: 7, updatedAt: 0 },
    shifts: [],
    bills: [],
    paychecks: [], // paychecks you confirmed: {id, jobId, a, b (pay period), date (day paid), amount}
    goals: [], // savings goals: {id, name, target, by (optional date)}
    deposits: [], // money put toward a goal: {id, goalId, date, amount (negative = took out), start (saved before the goal was added)}
    bank: [] // optional, one record: {id: 'bank', on, amount, date and at (when it was typed), goalsHere, pending: ['billId|due'] (paid, but not out of the account yet)}
  };
}
// Budget rules. kind: save (set aside) | spend; how: pay (% of the paycheck) | pct (% of what's left after bills) | fixed ($ per paycheck).
// covers: 'bill' or 'subscription' means those come out of this rule's share. Whatever no rule takes is also yours to spend.
// The presets are the commonly recommended splits of take-home pay:
//   50/30/20 https://www.chase.com/personal/banking/education/budgeting-saving/50-20-30-budget-rule
//   70/20/10 https://www.nerdwallet.com/finance/learn/70-20-10-budget
//   80/20    https://www.supermoney.com/80-20-budget-rule
const SAVE20 = { id: 'rule-savings', name: 'Savings', kind: 'save', how: 'pay', value: 20 };
const PRESETS = {
  '50/30/20': { note: 'Half your pay for needs (bills, groceries, gas), 30% for wants (subscriptions, eating out, fun), 20% for savings and paying off debt.', rules: [
    { id: 'rule-needs', name: 'Needs', kind: 'spend', how: 'pay', value: 50, covers: 'bill' },
    { id: 'rule-wants', name: 'Wants', kind: 'spend', how: 'pay', value: 30, covers: 'subscription' }, SAVE20] },
  '80/20': { note: 'Save 20% first. The other 80% covers everything, bills included.', rules: [SAVE20] },
  '70/20/10': { note: '70% for all living costs, 20% for savings, 10% for paying off debt or giving.', rules: [SAVE20,
    { id: 'rule-debt', name: 'Debt payoff or giving', kind: 'save', how: 'pay', value: 10 }] }
};
const presetRules = k => PRESETS[k].rules.map(r => ({ ...r }));
function newBudget() { return { jobId: null, rules: presetRules('50/30/20') }; }
// A job template: pay rate, usual hours per week, and the usual week of scheduled shifts.
// The default week is 4 days x 9:00-5:30 with a 30-minute unpaid break = 32 paid hours.
function newJob(name) {
  return { id: uid(), name: name || 'New job', rate: 0, weeklyHours: 32, payFreq: 'biweekly', periodEnd: '', payLag: 5, payEarly: 0, payLate: 0, breakRule: '6h',
    template: [1, 2, 3, 4].map(day => ({ day, start: '09:00', end: '17:30' })) };
}
// Each shift can have a schedule (start/end) and the actual time worked (minutes, set later).
const spanMin = (a, b) => { if (!a || !b) return 0; let d = mins(b) - mins(a); if (d <= 0) d += 1440; return d; };
const hasActual = x => x.minutes !== undefined && x.minutes !== null && x.minutes !== '';
// Each job's unpaid break comes out of scheduled time only. Actual time is used exactly as typed.
// Meal breaks follow Oregon's chart: one from 6 hours, two from 14, three from 22. The 10-minute rest breaks are paid, so they don't count here.
//   https://www.oregon.gov/boli/workers/pages/meals-and-breaks.aspx
const BREAK_MIN = 30, BREAKS = { none: 'No unpaid break', '6h': 'On shifts of 6 hours or more', all: 'On every shift' };
function breakFor(j, span) { // unpaid minutes in a scheduled shift this long
  if (!j || span <= BREAK_MIN || (j.breakRule !== '6h' && j.breakRule !== 'all')) return 0;
  const meals = span >= 22 * 60 ? 3 : span >= 14 * 60 ? 2 : span >= 6 * 60 || j.breakRule === 'all' ? 1 : 0;
  return meals * BREAK_MIN;
}
const paidSpan = (j, a, b) => { const m = spanMin(a, b); return m - breakFor(j, m); };
const shiftJob = x => jobs().find(j => j.id === x.jobId) || (jobs().length === 1 ? jobs()[0] : null); // with one job, shifts without a job count as its own
const schedMin = x => paidSpan(shiftJob(x), x.start, x.end); // scheduled time that gets paid
// Older data: v1 shifts had start/end and an unpaid break; turn the worked time into actual minutes.
function cleanShift(x) {
  if (!x || x.breakMin === undefined) return x;
  const { breakMin, ...rest } = x;
  return { ...rest, minutes: hasActual(x) ? +x.minutes : Math.max(0, spanMin(x.start, x.end) - (+breakMin || 0)) };
}
function cleanTemplateRow(r) {
  if (r.start && r.end) return { day: +r.day, start: r.start, end: r.end };
  return { day: +r.day, start: '09:00', end: toHM(540 + (+r.minutes || 0)) }; // rows saved as hours only
}
function normalize(d) {
  const base = defaults(), st = { ...base.settings, ...(d && d.settings) };
  if (!Array.isArray(st.jobs)) st.jobs = [];
  if (!st.budget || !Array.isArray(st.budget.rules)) st.budget = newBudget();
  if (st.job !== undefined && !st.jobs.length) { // data saved before multiple jobs existed
    st.jobs.push({ ...newJob(st.job), id: 'job-1', rate: +st.rate || 0, weeklyHours: +st.weeklyHours || 0, breakMin: +st.breakMin || 0, template: st.template || [] });
    st.activeJob = 'job-1';
  }
  for (const k of ['job', 'rate', 'weeklyHours', 'breakMin', 'template']) delete st[k];
  st.jobs = st.jobs.map(j => {
    const { breakMin, ...rest } = j;
    return { payFreq: 'biweekly', periodEnd: '', payLag: 5, payEarly: 0, payLate: 0, breakRule: '6h', ...rest, template: (j.template || []).map(cleanTemplateRow) };
  });
  if (!(d && d.settings && TAX_MODES[d.settings.taxMode])) st.taxMode = +st.taxPct ? 'flat' : 'none'; // older data had only a percentage
  return {
    settings: st,
    shifts: Array.isArray(d && d.shifts) ? d.shifts.map(cleanShift) : [],
    bills: Array.isArray(d && d.bills) ? d.bills : [],
    paychecks: Array.isArray(d && d.paychecks) ? d.paychecks : [],
    goals: Array.isArray(d && d.goals) ? d.goals : [],
    deposits: Array.isArray(d && d.deposits) ? d.deposits : [],
    bank: Array.isArray(d && d.bank) ? d.bank : []
  };
}
/* Demo mode: made-up data kept under its own storage key. It never syncs and never touches real data. */
const DEMO_KEY = 'pt-demo-v1', DEMO_FLAG = 'pt-demo-on';
let demo = (() => { try { return localStorage.getItem(DEMO_FLAG) === '1'; } catch (e) { return false; } })();
const dataKey = () => demo ? DEMO_KEY : KEY;
function demoData() {
  const t = new Date(), d = n => ymd(addDays(t, n)), now = Date.now();
  const mon = (() => { const x = new Date(t.getFullYear(), t.getMonth(), t.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); })(); // runs before settings exist, so no weekOf()
  const a = { id: 'demo-a', name: 'Burrito Barn', rate: 17.25, weeklyHours: 30, payFreq: 'biweekly', periodEnd: ymd(addDays(mon, -1)), payLag: 5, breakRule: '6h',
    template: [1, 3, 5].map(day => ({ day, start: '10:00', end: '20:00' })) };
  const b = { id: 'demo-b', name: 'Weekend Delivery', rate: 15, weeklyHours: 8, payFreq: 'weekly', periodEnd: ymd(addDays(mon, -1)), payLag: 3, breakRule: '6h',
    template: [6, 0].map(day => ({ day, start: '12:00', end: '16:00' })) };
  const settings = { taxMode: 'or', taxPct: 0, weekStart: 1, jobs: [a, b], activeJob: a.id, updatedAt: now,
    budget: { jobId: a.id, rules: newBudget().rules } };
  const shifts = [];
  const ws = (() => { const x = new Date(t.getFullYear(), t.getMonth(), t.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); })();
  for (let w = -4; w <= 1; w++) for (const job of [a, b]) for (const r of job.template) {
    const date = ymd(addDays(ws, w * 7 + (r.day + 6) % 7));
    const worked = date < ymd(t) ? paidSpan(job, r.start, r.end) + [-25, 0, 15, -10, 5][shifts.length % 5] : null; // past days have actual time
    shifts.push({ id: `demo-${job.id}-${date}`, jobId: job.id, date, start: r.start, end: r.end, minutes: worked, rate: job.rate, note: '', updatedAt: now });
  }
  const bill = (name, amount, type, category, freq, next, autopay) => ({ id: 'demo-' + name.toLowerCase().replace(/\W+/g, '-'), name, amount, type, category, freq, next, day: parse(next).getDate(), autopay, note: '', updatedAt: now,
    history: freq === 'monthly' ? [1, 2, 3].map(i => { const due = addMonths(next, -i); return { date: due, amount, due }; }) : [] });
  const bills = [
    bill('Rent', 950, 'bill', 'Housing', 'monthly', d(9), false),
    bill('Electric', 78.4, 'bill', 'Utilities', 'monthly', d(4), true),
    bill('Phone', 45, 'bill', 'Phone & internet', 'monthly', d(-1), false),
    bill('Car insurance', 118, 'bill', 'Insurance', 'monthly', d(16), true),
    bill('Netflix', 15.49, 'subscription', 'Streaming', 'monthly', d(2), true),
    bill('Spotify', 11.99, 'subscription', 'Music', 'monthly', d(11), true),
    bill('Gym', 24.99, 'subscription', 'Fitness', 'monthly', d(20), true),
    bill('Cloud storage', 29.99, 'subscription', 'Software', 'yearly', d(45), true)
  ];
  const pe = parse(a.periodEnd), pa = ymd(addDays(pe, -27)), pb = ymd(addDays(pe, -14));
  const paychecks = [{ id: 'demo-check-1', jobId: a.id, a: pa, b: pb, date: ymd(addDays(parse(pb), 5)), amount: 770.74, stubMin: 3330, gross: 957.38, tax: 186.64, updatedAt: now }];
  const goals = [{ id: 'demo-goal-1', name: 'Emergency fund', target: 500, by: '', createdAt: now - 1, updatedAt: now }, { id: 'demo-goal-2', name: 'Vacation', target: 800, by: d(150), createdAt: now, updatedAt: now }];
  const deposits = [{ id: 'demo-dep-1', goalId: 'demo-goal-1', date: d(-20), amount: 180, start: true, updatedAt: now }, { id: 'demo-dep-2', goalId: 'demo-goal-1', date: d(0), amount: 60, updatedAt: now }];
  const bank = [{ id: 'bank', on: true, amount: 905.2, date: d(0), at: now, goalsHere: true, pending: [], updatedAt: now }];
  return { settings, shifts, bills, paychecks, goals, deposits, bank };
}
/* ---------- passcode lock: AES-256-GCM, key from the passcode with PBKDF2 (250,000 rounds) ----------
   The passcode itself is never stored. Real data on this device and the synced Gist copy are both encrypted. */
const LOCK_KEY = 'pt-lock-v1';
let lockMeta = (() => { try { return JSON.parse(localStorage.getItem(LOCK_KEY)); } catch (e) { return null; } })(); // { salt }
let cryptoKey = null, locked = false;
if (lockMeta && demo) { demo = false; try { localStorage.removeItem(DEMO_FLAG); } catch (e) { } }
const b64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const isBox = x => !!(x && x.enc === 'aes-gcm-pbkdf2' && x.ct);
async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(salt), iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptJSON(obj, key, salt) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { enc: 'aes-gcm-pbkdf2', v: 1, salt, iv: b64(iv), ct: b64(ct) };
}
async function decryptJSON(box, key) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
/* "Remember this device": the unlock key (never the passcode) is kept in this browser's IndexedDB as a
   non-extractable CryptoKey, so the page can use it but can't read it out. Each device chooses for itself. */
let remembered = false;
function keyStore(mode, fn) {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('no IndexedDB'));
    const o = indexedDB.open('pt-keys', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('k');
    o.onerror = () => rej(o.error);
    o.onsuccess = () => { const db = o.result, tx = db.transaction('k', mode), r = fn(tx.objectStore('k')); tx.oncomplete = () => { db.close(); res(r && r.result); }; tx.onerror = () => { db.close(); rej(tx.error); }; };
  });
}
const rememberKey = (key, salt) => keyStore('readwrite', st => st.put({ key, salt }, 'remember')).then(() => { remembered = true; });
const forgetKey = () => { remembered = false; return keyStore('readwrite', st => st.delete('remember')).catch(() => { }); };
const savedKey = () => keyStore('readonly', st => st.get('remember')).catch(() => null);
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(dataKey()));
    if (isBox(d)) { locked = true; return defaults(); } // stays locked until the passcode is entered
    if (d) return normalize(d);
  } catch (e) { }
  if (!demo && lockMeta) locked = true; // lock is on: never start with blank data that could overwrite the encrypted copy
  return demo ? demoData() : defaults();
}
function setDemo(on) {
  demo = on;
  if (on) { locked = false; $('lockScreen').hidden = true; $('lockIn').value = ''; } // from the lock screen: only made-up data opens, the real data stays encrypted
  try { if (on) localStorage.setItem(DEMO_FLAG, '1'); else localStorage.removeItem(DEMO_FLAG); } catch (e) { }
  if (!on && lockMeta) { location.reload(); return; } // back to real data: unlock again with the passcode
  if (on) { data = demoData(); persist(); } else data = load();
  showDay();
  $('demoBar').hidden = !demo; setSyncUI(); go('home');
  if (!on && sync.token) doSync();
  toast(on ? 'Demo mode: everything you see is made up' : 'Back to your own data');
}
let data = load();
const S = () => data.settings;
const jobs = () => S().jobs || [];
const J = () => jobs().find(j => j.id === S().activeJob) || jobs()[0] || null;
const jobName = id => (jobs().find(j => j.id === id) || {}).name || '';
const jobPicker = () => jobs().length > 1 ? `<label class="pick">Job <select id="jobPick">${jobs().map(j => `<option value="${esc(j.id)}"${J() && J().id === j.id ? ' selected' : ''}>${esc(j.name)}</option>`).join('')}</select></label>` : '';
const live = l => l.filter(x => !x.deleted);
let persistChain = Promise.resolve();
function persist() {
  if (locked) return;
  if (demo || !lockMeta) { try { localStorage.setItem(dataKey(), JSON.stringify(data)); } catch (e) { } return; }
  if (!cryptoKey) return;
  const snap = JSON.parse(JSON.stringify(data)), key = cryptoKey, salt = lockMeta.salt;
  persistChain = persistChain.then(async () => { localStorage.setItem(KEY, JSON.stringify(await encryptJSON(snap, key, salt))); }).catch(() => { });
}
function commit() { persist(); render(); queueSync(); }
function touchSettings() { S().updatedAt = Date.now(); persist(); queueSync(); }

/* ---------- shifts ---------- */
// Pay uses the actual time once it's entered, and the scheduled time until then.
const shiftHours = s => (hasActual(s) ? Math.max(0, +s.minutes || 0) : schedMin(s)) / 60;
const needsActual = s => !hasActual(s) && s.date < today();
const overnight = s => !!(s.start && s.end) && mins(s.end) <= mins(s.start); // ends after midnight; the shift stays on its start date
const canQuickLog = s => !hasActual(s) && s.date <= today(); // today's shift or a past one with no actual time yet
// Inline box to type the actual total: 7.70, 7:42 or 7h 42m
const actualBox = s => `<div class="actual-box"><input type="text" inputmode="decimal" data-qa="${esc(s.id)}" placeholder="Actual, e.g. 7.70" aria-label="Actual hours for ${esc(fmtDate(s.date))}" autocomplete="off"><button type="button" class="btn small" data-act="save-actual" data-id="${esc(s.id)}">Save</button></div>`;
function parseHours(v) {
  v = String(v || '').trim().toLowerCase(); let m;
  if ((m = v.match(/^(\d{1,2}):(\d{1,2})$/))) return +m[1] * 60 + +m[2];
  if ((m = v.match(/^(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\s*(?:(\d{1,2})\s*m(?:in(?:utes?)?)?)?$/))) return Math.round(+m[1] * 60) + (+m[2] || 0);
  if ((m = v.match(/^(\d{1,2})\s*m(?:in(?:utes?)?)?$/))) return +m[1];
  if (/^\d*\.?\d+$/.test(v)) return Math.round(+v * 60);
  return null;
}
function saveActual(id, f) {
  const s = data.shifts.find(x => x.id === id); if (!s || !f) return;
  const m = parseHours(f.value);
  if (m === null || m <= 0 || m > 24 * 60) { toast('Type the actual time like 7.70, 7:42 or 7h 42m'); f.focus(); return; }
  s.minutes = m; s.updatedAt = Date.now(); commit();
  toast(`Saved ${fmtHD(m / 60)} for ${fmtDate(s.date)}`, () => { s.minutes = null; s.updatedAt = Date.now(); commit(); });
}
const schedLabel = s => s.start && s.end ? `${fmtTime(s.start)}–${fmtTime(s.end)}${overnight(s) ? ' (next day)' : ''}` : '';
const rateOf = s => (s.rate === undefined || s.rate === null || s.rate === '') ? (J() ? +J().rate || 0 : 0) : +s.rate;
const shiftPay = s => shiftHours(s) * rateOf(s);
/* ---------- taxes (estimates, single filer, 2026 rates) ----------
   Sources: IRS 2026 inflation adjustments; SSA 2026 wage base; Oregon DOR 2026 withholding
   formula (OR-W-4 / Pub 150-206-436); Oregon Employment Dept (Paid Leave Oregon);
   Oregon DCBS (Workers' Benefit Fund: 1.8 cents an hour, half paid by the worker). */
const FED = { std: 16100, br: [[0, .10], [12400, .12], [50400, .22], [105700, .24], [201775, .32], [256225, .35], [640600, .37]] };
const SS_BASE = 184500;
const ORE = { std: 2910, credit: 263, creditMaxAgi: 100000, br: [[0, .0475], [4550, .0675], [11400, .0875], [125000, .099]], transit: .001, paidLeave: .006, wbf: .009, addBelow: 50000 };
function bracketTax(x, br) {
  let t = 0;
  for (let i = 0; i < br.length; i++) { const lo = br[i][0], hi = i + 1 < br.length ? br[i + 1][0] : Infinity; if (x > lo) t += (Math.min(x, hi) - lo) * br[i][1]; }
  return t;
}
/* ---------- pay periods and paychecks ---------- */
const PAYF = {
  weekly: { label: 'Every week', n: 52 },
  biweekly: { label: 'Every 2 weeks (biweekly)', n: 26 },
  semimonthly: { label: 'Twice a month (1st–15th, 16th–end)', n: 24 },
  monthly: { label: 'Once a month', n: 12 }
};
const payF = j => PAYF[j.payFreq] ? j.payFreq : 'biweekly';
function periodFor(j, dateStr) { // [first day, last day] of the pay period holding dateStr
  const d = parse(dateStr), f = payF(j), y = d.getFullYear(), m = d.getMonth();
  if (f === 'semimonthly') return d.getDate() <= 15 ? [ymd(new Date(y, m, 1)), ymd(new Date(y, m, 15))] : [ymd(new Date(y, m, 16)), ymd(new Date(y, m + 1, 0))];
  if (f === 'monthly') return [ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0))];
  const len = f === 'weekly' ? 7 : 14;
  const first = j.periodEnd ? addDays(parse(j.periodEnd), 1) : weekOf(new Date(2026, 0, 5)); // anchor: day after a known period end
  const k = Math.floor(Math.round((d - first) / 864e5) / len), st = addDays(first, k * len);
  return [ymd(st), ymd(addDays(st, len - 1))];
}
const payday = (j, end) => ymd(addDays(parse(end), +j.payLag || 0));
// Some jobs pay on any of a few days (for example Monday to Wednesday): the window around the usual payday.
const payRange = (j, pay) => [ymd(addDays(parse(pay), -(+j.payEarly || 0))), ymd(addDays(parse(pay), +j.payLate || 0))];
function rangeLabel(j, pay) {
  const [x, y] = payRange(j, pay), dx = daysUntil(x), dy = daysUntil(y);
  if (x === y) return dx === 0 ? 'Payday today (expected)' : dx === 1 ? 'Payday tomorrow (expected)' : (dx < 0 ? 'Was expected ' : 'Expected payday ') + fmtDate(x);
  if (dy < 0) return `Was expected ${fmtDate(x)} – ${fmtDate(y)}`;
  if (dx <= 0) return `Payday could be today, latest ${fmtDate(y)}`;
  return `Expected payday ${fmtDate(x)} – ${fmtDate(y)}`;
}
function checkNet(g, j, hours) { // taxes worked out for one paycheck, the way withholding annualizes it
  const m = S().taxMode;
  if (m === 'flat') return g * (1 - Math.min(60, +S().taxPct || 0) / 100);
  if (m !== 'or' && m !== 'fed') return g;
  const n = PAYF[payF(j)].n;
  return g - sum(taxLines(g * n, hours * n, true), l => l[1]) / n;
}
function paycheck(j, [a, b]) {
  const ss = jobShifts(j).filter(s => s.date >= a && s.date <= b), g = sum(ss, shiftPay), hours = sum(ss, shiftHours);
  return { a, b, pay: payday(j, b), hours, gross: g, net: checkNet(g, j, hours), count: ss.length, logged: ss.filter(hasActual).length };
}
const prevPeriod = (j, p) => periodFor(j, ymd(addDays(parse(p[0]), -1)));
function upcomingChecks(j) { // the next paycheck, and the period still being worked if that's a different one
  const cur = periodFor(j, today()), prev = prevPeriod(j, cur);
  return payRange(j, payday(j, prev[1]))[1] >= today() ? [paycheck(j, prev), paycheck(j, cur)] : [paycheck(j, cur), null];
}
const rangeText = c => `${fmtDate(c.a, { month: 'short', day: 'numeric' })} – ${fmtDate(c.b, { month: 'short', day: 'numeric' })}`;
// The pay schedule is known once the job has a pay period end date (set by hand or by the first confirmed check).
const schedKnown = j => !!j.periodEnd || !(payF(j) === 'weekly' || payF(j) === 'biweekly');
const jobChecks = j => live(data.paychecks || []).filter(p => p.jobId === j.id).sort((x, y) => (x.date || '').localeCompare(y.date || ''));
const paidFor = (j, c) => { // the confirmed check for a pay period: same period end, or paid within that payday's range
  const [x, y] = payRange(j, c.pay), l = jobChecks(j);
  return l.find(p => p.b && p.b === c.b) || l.find(p => p.date >= ymd(addDays(parse(x), -2)) && p.date <= ymd(addDays(parse(y), 2)));
};
const shortDate = s => fmtDate(s, { month: 'short', day: 'numeric' });
function unpaidSoFar(j) { // shifts worked after the last confirmed paycheck's period
  const last = jobChecks(j).reduce((m, p) => { const e = p.b || ymd(addDays(parse(p.date), -(+j.payLag || 0))); return e > m ? e : m; }, ''); // no dates entered: guess from the pay day
  const ss = jobShifts(j).filter(s => s.date > last && s.date <= today()), g = sum(ss, shiftPay), hours = sum(ss, shiftHours);
  return { hours, gross: g, net: checkNet(g, j, hours), count: ss.length, logged: ss.filter(hasActual).length, from: ss.length ? ss.map(s => s.date).sort()[0] : '' };
}
// Take-home for a set of shifts: confirmed paychecks count as what you really got, the rest is estimated.
function yearTakeHome(j, ss) {
  const y = today().slice(0, 4), got = jobChecks(j).filter(p => (p.date || '').startsWith(y));
  const covered = s => got.some(p => p.a && p.b && s.date >= p.a && s.date <= p.b);
  return sum(got, p => +p.amount || 0) + net(sum(ss.filter(s => !covered(s)), shiftPay));
}
// Pay stub check (optional): the hours and pay you typed from a stub, next to what you logged for the same dates.
const hasNum = v => v !== undefined && v !== null && v !== '';
const gapText = m => fmtH(Math.abs(m) / 60).replace(/^0h /, ''); // 30m, 1h 5m
function stubCheck(j, p) { // p: {a, b, stubMin, gross}. Returns null when there's nothing to compare
  if (!hasNum(p.stubMin) && !hasNum(p.gross)) return null;
  if (!p.a || !p.b) return { ok: false, tag: 'Needs dates', text: 'Add the pay period dates, and the app compares your stub with your shifts.' };
  const c = paycheck(j, [p.a, p.b]);
  if (!c.count) return { ok: false, tag: 'No shifts', text: 'You have no shifts saved for those dates, so there is nothing to compare.' };
  const rate = c.hours ? c.gross / c.hours : +j.rate || 0, out = []; let ok = true, tag = 'Matches stub';
  if (hasNum(p.stubMin)) {
    const gap = Math.round(+p.stubMin - c.hours * 60), near = Math.max(1, Math.ceil(c.count * .6)); // timecards round each shift to 0.01 h
    if (Math.abs(gap) <= near) out.push(`Hours match: ${fmtHD(+p.stubMin / 60)}.`);
    else {
      ok = false; tag = `Stub ${gapText(gap)} ${gap < 0 ? 'short' : 'over'}`;
      out.push(`Your stub has ${gapText(gap)} (${dec(Math.abs(gap) / 60)}) ${gap < 0 ? 'less' : 'more'} than you logged: ${dec(+p.stubMin / 60)} on the stub, ${dec(c.hours)} in the app. That's about ${money(Math.abs(gap) / 60 * rate)} before tax.`,
        gap < 0 ? 'If the dates are right, ask your manager about it.' : 'Look for a shift you forgot to add.');
    }
    if (c.logged < c.count) out.push(`${c.count - c.logged} shift${c.count - c.logged === 1 ? ' has' : 's have'} no actual hours yet, so scheduled hours were used.`);
  }
  if (hasNum(p.gross)) {
    const want = hasNum(p.stubMin) ? +p.stubMin / 60 * rate : c.gross, gap = cents(+p.gross - want);
    if (Math.abs(gap) > Math.max(1, rate * .02 * c.count)) {
      if (ok) tag = `Pay ${money(Math.abs(gap))} ${gap < 0 ? 'short' : 'over'}`;
      ok = false;
      out.push(`Pay before tax is ${money(Math.abs(gap))} ${gap < 0 ? 'less' : 'more'} than your hourly rate times ${hasNum(p.stubMin) ? 'the hours on the stub' : 'the hours you logged'}.${gap > 0 ? ' That can be overtime or tips.' : ''}`);
    } else out.push('Pay before tax matches your rate.');
  }
  return { ok, tag, text: out.join(' ') };
}
function checkCard(j, c, title) {
  const [rx, ry] = payRange(j, c.pay), d = daysUntil(rx), paid = paidFor(j, c), name = jobs().length > 1 ? ' · ' + esc(j.name) : '';
  if (paid && paid.a && paid.b) c = paycheck(j, [paid.a, paid.b]); // the dates you entered from your pay stub
  const stub = paid && stubCheck(j, paid);
  if (paid) return `<div class="check paidcheck">
    <div class="check-top"><span>Paid${name}</span><b>${fmtDate(paid.date)}</b></div>
    <div class="check-amt"><b>${money(paid.amount)}</b><small>you got paid · estimate was ≈ ${money(taxOn() ? c.net : c.gross)}</small></div>
    <small>Pay period ${rangeText(c)} · ${fmtHD(c.hours)}</small>
    ${stub ? `<p class="stubres${stub.ok ? '' : ' warn'}">${stub.ok ? '✓ ' : ''}${esc(stub.text)}</p>` : ''}
    <div class="row-btns"><button type="button" class="btn small ghost" data-act="pay-edit" data-id="${esc(paid.id)}">Edit</button>${stub ? '' : `<button type="button" class="btn small ghost" data-act="pay-edit" data-stub="1" data-id="${esc(paid.id)}">Check my pay stub</button>`}</div>
  </div>`;
  const late = daysUntil(ry) < 0; // only after the whole payday window has passed
  return `<div class="check expected${late ? ' late' : ''}">
    <div class="check-top"><span>${title}${name} · <i>${late ? 'not confirmed yet' : 'expected'}</i></span><b>${rangeLabel(j, c.pay)}</b></div>
    <div class="check-amt"><b>≈ ${money(taxOn() ? c.net : c.gross)}</b><small>${taxOn() ? `estimated take-home · ≈ ${money(c.gross)} before tax` : 'estimated, before tax'}</small></div>
    <small>Pay period ${rangeText(c)} · ${fmtHD(c.hours)} · ${c.logged} of ${c.count} shift${c.count === 1 ? '' : 's'} with actual hours</small>
    ${d <= 3 ? `<div class="row-btns"><button type="button" class="btn small" data-act="pay-confirm" data-job="${esc(j.id)}" data-a="${c.a}" data-b="${c.b}" data-pay="${c.pay}">I got paid</button></div>` : ''}
  </div>`;
}
function firstCheckCard(j) { // pay schedule not known yet: no made-up paydays
  const u = unpaidSoFar(j), name = jobs().length > 1 ? ' · ' + esc(j.name) : '';
  return `<div class="check expected">
    <div class="check-top"><span>Next paycheck${name} · <i>expected</i></span><b>Payday not known yet</b></div>
    <div class="check-amt"><b>≈ ${money(taxOn() ? u.net : u.gross)}</b><small>earned so far, not paid yet${taxOn() ? ` · ≈ ${money(u.gross)} before tax` : ', before tax'}</small></div>
    <small>${u.count ? `Since ${shortDate(u.from)} · ${fmtHD(u.hours)} · ${u.logged} of ${u.count} shift${u.count === 1 ? '' : 's'} with actual hours` : 'No shifts worked yet'}</small>
    <small class="est">When your ${jobChecks(j).length ? 'next' : 'first'} check comes, press <b>I got paid</b> and type the amount and the pay period dates from your pay stub. The app then works out your next paydays.</small>
    <div class="row-btns"><button type="button" class="btn small" data-act="pay-confirm" data-job="${esc(j.id)}">I got paid</button></div>
  </div>`;
}
function payCards(j) {
  if (!schedKnown(j)) return firstCheckCard(j);
  const [n, cur] = upcomingChecks(j);
  return checkCard(j, n, 'Next paycheck') + (cur ? checkCard(j, cur, 'Pay period in progress') : '');
}
function pastRows(j) { // confirmed checks, plus past paydays (on the known schedule) still waiting for you to confirm
  const rows = [], seen = new Set();
  if (schedKnown(j)) {
    const [n, cur] = upcomingChecks(j); let p = prevPeriod(j, [n.a, n.b]);
    for (const c of [n, cur]) { const pd = c && paidFor(j, c); if (pd) seen.add(pd.id); } // already shown as a card
    const first = jobShifts(j).reduce((m, s) => s.date < m ? s.date : m, '9'); // unconfirmed checks stay listed however old they are
    for (let i = 0; i < 6 || (i < 400 && p[1] >= first); i++) {
      const c = paycheck(j, p), pd = paidFor(j, c);
      if (pd) { seen.add(pd.id); rows.push({ c, pd }); } else if (c.count) rows.push({ c });
      p = prevPeriod(j, p);
    }
  }
  for (const pd of jobChecks(j)) if (!seen.has(pd.id)) rows.push({ pd, c: pd.a && pd.b ? paycheck(j, [pd.a, pd.b]) : null });
  return rows;
}
function pastChecks(j) {
  const cut = histCut(), shown = pastRows(j).filter(r => !r.pd || r.pd.date >= cut); // older confirmed checks are on the History page
  shown.sort((x, y) => ((y.pd ? y.pd.date : y.c.pay) || '').localeCompare((x.pd ? x.pd.date : x.c.pay) || ''));
  if (!shown.length) return '';
  return `<table class="tax checks"><thead><tr><th>Payday</th><th>Hours</th><th>Take-home</th><th>Status</th></tr></thead><tbody>${shown.map(({ c, pd }) => `<tr>
    <td>${shortDate(pd ? pd.date : c.pay)}<small>${pd && pd.a && pd.b ? `${shortDate(pd.a)} – ${shortDate(pd.b)}` : c ? rangeText(c) : 'no pay period entered'}</small></td>
    <td>${c ? fmtHD(c.hours) : '—'}</td><td>${pd ? `<b>${money(pd.amount)}</b>${c ? `<small>estimate was ≈ ${money(taxOn() ? c.net : c.gross)}</small>` : ''}` : c ? `≈ ${money(taxOn() ? c.net : c.gross)}<small>estimate</small>` : '—'}</td>
    <td>${pd ? `<button type="button" class="linkbtn paid-tag" data-act="pay-edit" data-id="${esc(pd.id)}">✓ Paid</button>${(x => x ? `<small class="${x.ok ? '' : 'due-late'}">${x.tag}</small>` : '')(stubCheck(j, pd))}`
      : `<button type="button" class="btn small" data-act="pay-confirm" data-job="${esc(j.id)}" data-a="${c.a}" data-b="${c.b}" data-pay="${c.pay}">Not confirmed · I got paid</button>`}</td></tr>`).join('')}</tbody></table>`;
}

const annualGross = () => sum(jobs(), j => (+j.weeklyHours || 0) * (+j.rate || 0)) * 52;
const annualHours = () => sum(jobs(), j => +j.weeklyHours || 0) * 52;
// Yearly amounts for yearly gross G. withheld = what paychecks take out; otherwise the tax for the year, as on a tax return.
// They differ for Oregon: with 0 allowances on the OR-W-4 (the form's default), a paycheck gets no personal credit, and the
// state's formula adds the credit amount on top for pay under $50,000 a year. Filing a return settles the difference.
function taxLines(G, hours, withheld) {
  const fed = bracketTax(Math.max(0, G - FED.std), FED.br);
  const lines = [['Federal income tax', fed], ['Social Security (6.2%)', Math.min(G, SS_BASE) * .062], ['Medicare (1.45%)', G * .0145 + Math.max(0, G - 200000) * .009]];
  if (S().taxMode === 'or') {
    const lim = G < 125000 ? 8750 : G >= 145000 ? 0 : 8750 * (145000 - G) / 20000; // federal tax subtraction
    const base = bracketTax(Math.max(0, G - Math.min(fed, lim) - ORE.std), ORE.br);
    const orTax = withheld ? (G > 0 ? base + (G < ORE.addBelow ? ORE.credit : 0) : 0)
      : Math.max(0, base - (G <= ORE.creditMaxAgi ? ORE.credit : 0));
    lines.push(['Oregon income tax', orTax], ['Oregon transit tax (0.1%)', G * ORE.transit], ['Paid Leave Oregon (0.6%)', Math.min(G, SS_BASE) * ORE.paidLeave],
      ['Workers\' Benefit Fund (0.9¢ an hour)', hours * ORE.wbf]);
  }
  return lines;
}
function taxRate() {
  const m = S().taxMode;
  if (m === 'flat') return Math.min(60, +S().taxPct || 0) / 100;
  if (m !== 'or' && m !== 'fed') return 0;
  const G = annualGross();
  return G > 0 ? sum(taxLines(G, annualHours(), true), l => l[1]) / G : 0;
}
const taxOn = () => taxRate() > 0;
const taxNote = () => `${(taxRate() * 100).toFixed(1)}% ${S().taxMode === 'or' ? 'Oregon est.' : S().taxMode === 'fed' ? 'federal est.' : 'est.'}`;
const net = g => g * (1 - taxRate());
const weekOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() - S().weekStart + 7) % 7)); };
const byTime = (a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || '');
const shiftsBetween = (a, b) => live(data.shifts).filter(s => s.date >= a && s.date <= b).sort(byTime);

/* ---------- bills ---------- */
function addMonths(s, n, day) {
  const d = parse(s), y = d.getFullYear(), m = d.getMonth() + n;
  const dim = new Date(y, m + 1, 0).getDate();
  return ymd(new Date(y, m, Math.min(day || d.getDate(), dim)));
}
function advance(b, s) {
  switch (b.freq) {
    case 'weekly': return ymd(addDays(parse(s), 7));
    case 'biweekly': return ymd(addDays(parse(s), 14));
    case 'monthly': return addMonths(s, 1, b.day);
    case 'quarterly': return addMonths(s, 3, b.day);
    default: return addMonths(s, 12, b.day);
  }
}
const monthly = b => (+b.amount || 0) * (FREQ[b.freq] || FREQ.monthly).m;
// Time to pay after the due date (b.grace): a number of days, or 'next' = any day before the next due date.
// Bills with nothing chosen: autopay is charged on the day, loans run to the next due date, the rest get 5 days.
const GRACE = [['0', 'None, pay by the due date'], ['3', '3 days'], ['5', '5 days'], ['7', '7 days'], ['10', '10 days'], ['15', '15 days'], ['next', 'Until the next due date']];
const defaultGrace = (cat, auto) => auto ? '0' : cat === 'Loans & credit' ? 'next' : '5';
const graceOf = b => b.grace === undefined || b.grace === null ? defaultGrace(b.category, b.autopay) : String(b.grace);
function payBy(b, due) { // last day to pay; never runs into the next due date
  const g = graceOf(b), cap = ymd(addDays(parse(advance(b, due)), -1)), d = g === 'next' ? cap : ymd(addDays(parse(due), +g || 0));
  return d < cap ? d : cap;
}
function dueText(b) {
  const s = b.next, by = payBy(b, s), left = daysUntil(by);
  if (daysUntil(s) < 0 && left >= 0) return `Was due ${shortDate(s)} · <span class="due-soon">${left === 0 ? 'last day to pay' : `${left} day${left === 1 ? '' : 's'} left, pay by ${shortDate(by)}`}</span>`;
  return dueDay(daysUntil(s) < 0 ? by : s) + (by > s && daysUntil(s) >= 0 ? ` · pay by ${shortDate(by)}` : '');
}
function dueDay(s) {
  const n = daysUntil(s);
  if (n < 0) return `<span class="due-late">${-n} day${n === -1 ? '' : 's'} overdue</span>`;
  if (n === 0) return '<span class="due-soon">Due today</span>';
  if (n === 1) return '<span class="due-soon">Due tomorrow</span>';
  if (n <= 7) return `<span class="due-soon">Due in ${n} days</span>`;
  return `Due ${fmtDate(s, { month: 'short', day: 'numeric' })}`;
}
// One line icon per bill category, drawn on a 24px grid
const ICONS = {
  Housing: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', Utilities: 'M13 3L5 14h6l-1 7 8-11h-6z', 'Phone & internet': 'M8 3h8v18H8zM11 18h2',
  Transportation: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2M17 16v2', Insurance: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z', Streaming: 'M4 5h16v11H4zM9 20h6M10.5 8.5v4l3.5-2z',
  Music: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z', Gaming: 'M7 8h10a4 4 0 0 1 4 4v3a2.5 2.5 0 0 1-4.5 1.5L15 15H9l-1.5 1.5A2.5 2.5 0 0 1 3 15v-3a4 4 0 0 1 4-4zM8 10v3M6.5 11.5h3M16 11.5h.01',
  Software: 'M7 18a4 4 0 0 1-.5-8 6 6 0 0 1 11.5 1.5A3.3 3.3 0 0 1 17.5 18z', Fitness: 'M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10', Food: 'M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 3c-2 2-3 5-3 9h3zM17 12v9',
  'Loans & credit': 'M3 6h18v12H3zM3 10h18M7 15h3', Other: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6'
};
const icon = c => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[c] || ICONS.Other}"/></svg>`;
function shortDue(b) {
  const by = payBy(b, b.next);
  return daysUntil(b.next) < 0 && daysUntil(by) >= 0 ? `<span class="due-soon">Pay by ${shortDate(by)}</span>` : dueDay(daysUntil(b.next) < 0 ? by : b.next);
}
function billRow(b, withPaid, slim) { // slim: one line per bill, for Home
  return `<li class="item bill${slim ? ' slim' : ''}" data-act="edit-bill" data-id="${esc(b.id)}" role="button" tabindex="0">
    ${icon(b.category)}
    <div class="grow"><b>${esc(b.name)}</b>
    <small>${slim ? shortDue(b) : dueText(b) + (b.freq === 'monthly' || !FREQ[b.freq] ? '' : ' · ' + esc(FREQ[b.freq].label)) + (b.autopay ? ' · Autopay' : '')}</small></div>
    <div class="side"><span class="amt">${money(+b.amount || 0)}</span>
    ${withPaid ? `<button type="button" class="paid" data-act="paid" data-id="${esc(b.id)}" aria-label="Mark ${esc(b.name)} as paid">Mark paid</button>` : ''}</div>
  </li>`;
}

/* ---------- budget: each paycheck pays the bills due before the next one, then your rules share out the rest ---------- */
const BUD = () => S().budget;
const budJob = () => jobs().find(j => j.id === BUD().jobId) || jobs()[0] || null; // the job whose paydays the budget follows
const cents = n => Math.round(n * 100) / 100;
const lateDay = (j, c) => payRange(j, c.pay)[1]; // the last day a check could land: the safe one to plan bills around
const nextPeriod = (j, p) => periodFor(j, ymd(addDays(parse(p[1]), 1)));
// Estimated check. Days to come in weeks with nothing on the schedule count as your usual hours.
function estCheck(j, p) {
  const c = paycheck(j, p), ss = jobShifts(j); let extraH = 0;
  for (let a = p[0]; a <= p[1]; a = ymd(addDays(parse(a), 7))) {
    const end = ymd(addDays(parse(a), 6)), b = end < p[1] ? end : p[1];
    const from = a > today() ? a : today(); // a week already under way: only the days still to come
    if (from <= b && !ss.some(s => s.date >= a && s.date <= b)) extraH += (+j.weeklyHours || 0) * (daysUntil(b) - daysUntil(from) + 1) / 7;
  }
  const extra = extraH * (+j.rate || 0);
  return { ...c, amount: cents(checkNet(c.gross + extra, j, c.hours + extraH)), usual: extra > 0 };
}
// The check you're living on now (null before the first one), and the next one to come.
function budgetChecks(j) {
  const last = jobChecks(j).slice(-1)[0];
  let cur = null, p;
  if (last) {
    cur = { paid: last, start: last.date, amount: +last.amount || 0 };
    p = periodFor(j, ymd(addDays(parse(last.b || ymd(addDays(parse(last.date), -(+j.payLag || 0)))), 1)));
  } else {
    const up = upcomingChecks(j)[0]; p = prevPeriod(j, [up.a, up.b]);
  }
  for (let i = 0; i < 400; i++, p = nextPeriod(j, p)) { // skip checks already paid, and past ones you haven't confirmed
    const c = estCheck(j, p), pd = paidFor(j, c);
    if (last && pd && pd.id === last.id) continue;
    if (lateDay(j, c) >= today()) break;
    if (c.count) cur = { ...c, start: payRange(j, c.pay)[0] };
  }
  const next = estCheck(j, p);
  return { cur, next: { ...next, start: lateDay(j, next) }, end: lateDay(j, next), end2: lateDay(j, paycheck(j, nextPeriod(j, p))) };
}
function otherIncome(main, from, to) { // checks from your other jobs landing from one main payday up to the next
  const out = [];
  for (const j of jobs()) {
    if (j.id === main.id) continue;
    for (const pd of jobChecks(j)) if (pd.date >= from && pd.date < to) out.push({ name: j.name, amount: +pd.amount || 0, date: pd.date, paid: true });
    if (!schedKnown(j)) continue;
    let p = periodFor(j, to);
    for (let i = 0; i < 60; i++, p = prevPeriod(j, p)) {
      const c = estCheck(j, p), d = lateDay(j, c);
      if (d < from) break;
      if (d < to && c.amount > 0 && !paidFor(j, c)) out.push({ name: j.name, amount: c.amount, date: d, paid: false });
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}
function billsDue(after, to, paidSince) { // unpaid bills due after one day up to another, plus those already paid since payday
  const out = [];
  for (const b of live(data.bills)) {
    if (paidSince) for (const h of b.history || []) if (h.date >= paidSince) out.push({ name: b.name, due: h.due, amount: +h.amount || 0, type: b.type, paid: true });
    for (let d = b.next, i = 0; d && d <= to && i < 60; d = advance(b, d), i++) if (d > after) out.push({ name: b.name, due: d, by: payBy(b, d), amount: +b.amount || 0, type: b.type });
  }
  return out.sort((x, y) => x.due.localeCompare(y.due));
}
// Shares out what's left after bills: fixed amounts, then set-aside shares of the paycheck, then spending shares
// (minus the bills they cover), then percentages of whatever remains. Nothing can take more than is there.
function splitRules(left, income, bills) {
  const rules = BUD().rules, got = {}; let rest = Math.max(0, left);
  const covered = r => r.covers ? cents(sum(bills.filter(b => b.type === r.covers), b => b.amount)) : 0;
  const share = r => r.how === 'fixed' ? cents(+r.value || 0) : cents(income * (+r.value || 0) / 100);
  const want = r => cents(Math.max(0, share(r) - covered(r)));
  const take = (r, n) => { got[r.id] = Math.min(rest, n); rest = cents(rest - got[r.id]); };
  for (const r of rules) if (r.how === 'fixed') take(r, want(r));
  for (const kind of ['save', 'spend']) for (const r of rules) if (r.how === 'pay' && r.kind === kind) take(r, want(r));
  const base = rest;
  for (const r of rules) if (r.how === 'pct') take(r, cents(base * (+r.value || 0) / 100));
  return { rows: rules.map(r => ({ ...r, amount: got[r.id], share: share(r), covered: covered(r), short: r.how !== 'pct' && got[r.id] < want(r) })), free: rest };
}
function budgetPlan(j, which) {
  const { cur, next, end, end2 } = budgetChecks(j);
  const build = (c, to, bills) => {
    const others = otherIncome(j, c.start, to), income = cents(c.amount + sum(others, o => o.amount)), due = cents(sum(bills, b => b.amount));
    return { c, to, others, bills, income, due, left: cents(income - due), hold: 0 };
  };
  const n = build(next, end2, billsDue(cur ? end : '', end2, null));
  let p = n;
  if (which === 'cur' && cur) {
    p = build(cur, end, billsDue('', end, cur.start));
    p.hold = Math.min(Math.max(0, p.left), Math.max(0, -n.left)); // the next check can't cover its own bills: keep some of this one
  }
  const { rows, free } = splitRules(p.left - p.hold, p.income, p.bills);
  return { ...p, hasCur: !!cur, rows, free, spend: cents(sum(rows.filter(r => r.kind !== 'save'), r => r.amount) + free), save: cents(sum(rows.filter(r => r.kind === 'save'), r => r.amount)), days: Math.max(1, daysUntil(p.to) - daysUntil(p.c.start)) };
}

/* ---------- safe to spend (optional): the bank balance you type in, minus what it still has to cover ----------
   Only the amount is stored, never an account number or a login. The balance is a snapshot, so anything recorded
   after it was typed is handled here: a bill marked paid still counts until the next update, and a new paycheck
   isn't in the balance yet, so the app asks for a new one instead of guessing. */
const bankRec = () => (data.bank || []).find(x => x.id === 'bank');
const bankOn = () => { const b = bankRec(); return b && b.on && hasNum(b.amount) ? b : null; };
const billKey = (b, due) => b.id + '|' + due;
const afterBank = (k, date, at) => date > k.date || (date === k.date && (at || 0) > k.at);
const ageText = d => { const n = -daysUntil(d); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
function safePlan() {
  const k = bankOn(); if (!k) return null;
  const j = budJob(), known = j && schedKnown(j), to = known ? budgetChecks(j).end : ymd(addDays(new Date(), 14)), plan = known ? budgetPlan(j, 'cur') : null;
  const out = []; // paid bills that are still in the typed balance
  for (const b of live(data.bills)) for (const h of b.history || []) if (afterBank(k, h.date, h.at) || (k.pending || []).includes(billKey(b, h.due))) out.push({ name: b.name, amount: +h.amount || 0 });
  const unpaid = billsDue('', to), gs = goalList();
  const goals = k.goalsHere ? cents(sum(gs, g => Math.max(0, goalSaved(g.id))))
    : cents(Math.max(0, sum(gs, g => sum(goalDeposits(g.id).filter(d => !d.start && afterBank(k, d.date, d.updatedAt)), d => +d.amount || 0)))); // moved to savings since the balance was typed
  const due = cents(sum(unpaid, b => b.amount)), paid = cents(sum(out, b => b.amount)), hold = plan && plan.hasCur ? plan.hold : 0;
  return { k, to, known, unpaid, out, due, paid, goals, hold, safe: cents(k.amount - due - paid - goals - hold),
    payIn: live(data.paychecks).some(p => afterBank(k, p.date, p.at)), old: daysUntil(k.date) <= -7 };
}
const bankBtn = (text, ghost) => `<button type="button" class="btn small${ghost ? ' ghost' : ''}" data-act="bank-open">${text}</button>`;
function safeTop(p) { // the amount, or a request for a new balance when a paycheck came in after the last one
  if (p.payIn) return `<div class="saferow"><div class="grow"><b class="safeask">You got paid. What's your balance now?</b><small>The last one, ${money(p.k.amount)}, was from before your paycheck.</small></div>${bankBtn('Update balance')}</div>`;
  const neg = p.safe < 0, typed = `${money(p.k.amount)} in your account, typed ${ageText(p.k.date)}`;
  return `<div class="saferow"><div class="grow"><b class="safeamt${neg ? ' out' : ''}">${money(neg ? -p.safe : p.safe)}${neg ? ' short' : ''}</b>
    <small>${neg ? `for what your account has to cover until ${fmtDate(p.to)}` : `until ${fmtDate(p.to)}`}</small>
    <small${p.old ? ' class="due-soon"' : ''}>${typed}${p.old ? '. Time to update it' : ''}</small></div>${bankBtn('Update balance', !p.old)}</div>`;
}
function safeCard() { // Home, only when it's on
  const p = safePlan(); if (!p) return '';
  return `<section class="card safecard">${secHead('Safe to spend', 'budget', 'Budget')}${safeTop(p)}</section>`;
}
function safeSection() { // Budget: the whole sum, or an offer to turn it on
  const p = safePlan();
  if (!p) return `<section class="card calrem"><div class="grow"><h2>What's safe to spend?</h2><p class="note">Type in your bank balance and the app takes out upcoming bills and savings. No bank login.</p></div>${bankBtn('Set up')}</section>`;
  const row = (name, sub, n) => `<li class="bline"><div><b>${name}</b><small>${sub}</small></div><span class="amt">${money(n)}</span></li>`, names = l => esc(listOf(l.map(b => b.name)));
  const m = goalMoney();
  return `<section class="card safecard"><h2>Safe to spend</h2>${safeTop(p)}${p.payIn ? '' : `
    <ul class="blines">
      ${row('Bank balance', `Typed ${fmtDate(p.k.date)}`, p.k.amount)}
      ${row('Unpaid bills', p.unpaid.length ? `${names(p.unpaid)}, due by ${fmtDate(p.to)}` : `None due by ${fmtDate(p.to)}`, -p.due)}
      ${p.paid ? row('Paid, but still in that balance', names(p.out), -p.paid) : ''}
      ${p.hold ? row('Hold for the next bills', 'Your next paycheck looks too small for its bills', -p.hold) : ''}
      ${p.goals ? row(p.k.goalsHere ? 'Savings goals' : 'Moved to savings since', p.k.goalsHere ? 'Kept in this account' : 'Not in that balance yet', -p.goals) : ''}
    </ul>
    ${m && m.left > 0 && p.safe > 0 ? `<p class="note">${money(m.left)} of this paycheck's savings isn't in a goal yet, so it's still part of this amount.</p>` : ''}`}
    <p class="note"><b>Safe to spend</b> is what's really in your account, so it's the one to check before you buy something. It only knows about purchases once you update the balance. <b>Left to spend</b> is the plan for the whole paycheck and doesn't go down as you spend.</p></section>`;
}
function openBank() {
  const k = bankRec() || {}, on = !!bankOn(), week = ymd(addDays(new Date(), -7)), soon = ymd(addDays(new Date(), 3)), rows = [];
  for (const b of live(data.bills)) {
    if (b.next && b.next <= soon) rows.push({ b, due: b.next, sub: `${dueText(b)}. Ticking it marks it paid` });
    for (const h of b.history || []) { const wait = (k.pending || []).includes(billKey(b, h.due)); if (h.date >= week || (on && wait)) rows.push({ b, due: h.due, amount: h.amount, paid: true, out: !(on && wait), sub: `Marked paid ${shortDate(h.date)}` }); }
  }
  $('bankTitle').textContent = on ? 'Update your balance' : 'Set up safe to spend';
  $('kAmount').value = ''; $('kAmount').placeholder = on ? (+k.amount).toFixed(2) : 'e.g. 500'; $('kMsg').textContent = '';
  $('kGoals').value = k.goalsHere === false ? 'no' : 'yes';
  $('kBills').innerHTML = rows.length ? `<h3 class="sub">Which of these have left your account?</h3><p class="note">Tick the ones already taken out of the balance you typed.</p>${rows.map(x => `<label class="check kbill"><input type="checkbox" data-id="${esc(x.b.id)}" data-due="${esc(x.due)}"${x.paid ? ' data-paid="1"' : ''}${x.out ? ' checked' : ''}><span><b>${esc(x.b.name)} · ${money(+(x.paid ? x.amount : x.b.amount) || 0)}</b><small>${x.sub}</small></span></label>`).join('')}` : '';
  $('kOff').hidden = !on;
  $('bankDlg').showModal(); setTimeout(() => $('kAmount').focus(), 50);
}
$('bankForm').addEventListener('submit', e => {
  if (!e.submitter || e.submitter.value !== 'save') return;
  if ($('kAmount').value === '') { e.preventDefault(); $('kMsg').textContent = 'Type the balance your bank shows.'; $('kAmount').focus(); }
});
$('bankDlg').addEventListener('close', () => {
  const v = $('bankDlg').returnValue; $('bankDlg').returnValue = '';
  if (v !== 'save' && v !== 'off') return;
  const now = Date.now(), old = bankRec(), undo = [];
  const put = rec => { data.bank = [...(data.bank || []).filter(x => x.id !== 'bank'), rec]; };
  if (v === 'off') put({ id: 'bank', on: false, amount: null, goalsHere: old.goalsHere, updatedAt: now }); // the amount is forgotten too
  else {
    const pending = [];
    $('kBills').querySelectorAll('input').forEach(f => {
      const b = data.bills.find(x => x.id === f.dataset.id); if (!b) return;
      if (f.dataset.paid) { if (!f.checked) pending.push(billKey(b, f.dataset.due)); }
      else if (f.checked && b.next === f.dataset.due) { undo.push([b, { next: b.next, lastPaid: b.lastPaid, history: (b.history || []).slice() }]); payBill(b, now); }
    });
    put({ id: 'bank', on: true, amount: cents(+$('kAmount').value), date: today(), at: now, goalsHere: $('kGoals').value === 'yes', pending, updatedAt: now });
  }
  commit();
  const p = safePlan();
  toast(!p ? 'Safe to spend is off' : p.safe < 0 ? `You're ${money(-p.safe)} short until ${fmtDate(p.to)}` : `${money(p.safe)} is safe to spend`, () => {
    for (const [b, was] of undo) Object.assign(b, was, { updatedAt: Date.now() });
    put({ ...(old || { id: 'bank', on: false, amount: null }), updatedAt: Date.now() }); commit();
  });
});

/* ---------- backup reminder: once a month, or a week after "Not now" ---------- */
const BACKUP_FROM = 'pt-backup-from'; // the day this device started counting, for data that was never backed up
let backupFrom = today();
try { const v = localStorage.getItem(BACKUP_FROM); if (v) backupFrom = v; else localStorage.setItem(BACKUP_FROM, backupFrom); } catch (e) { }
function backupDue() {
  const k = S().backup || {};
  if (demo || locked || !(live(data.shifts).length || live(data.bills).length || live(data.paychecks).length)) return false;
  return daysUntil(k.at || backupFrom) <= -30 && !(k.later && k.later > today());
}

/* ---------- calendar reminders ----------
   The site has no server, so it can't send notifications. Instead it makes a calendar file (.ics) with repeating
   events and alerts for bills and paydays. An iPhone ignores a changed event that has the same UID, so the UID holds
   a fingerprint of the event: unchanged ones never double up, and a changed one comes in as new. The app remembers
   what it put in the file, and says which old events to delete. */
const REMIND = { 1: 'The day before', 3: '3 days before', 7: 'A week before' };
// calendar: what you confirmed is in your calendar. calTry: a file that was sent, but not confirmed yet.
const calOn = () => S().calendar && S().calendar.ok ? S().calendar : null;
const calWait = () => S().calTry || (S().calendar && !S().calendar.ok ? S().calendar : null); // the first version saved without asking
const remindDays = () => { const c = calWait() || calOn(); return c && REMIND[c.remind] ? +c.remind : 1; };
const dayNo = d => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)) / 864e5);
const finger = x => { let h = 5381; for (const c of JSON.stringify(x)) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
const icsText = t => String(t).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const icsLine = l => { // lines are at most 75 bytes, then carry on after a space
  let out = '', n = 0;
  for (const c of l) { const w = new TextEncoder().encode(c).length; if (n + w > 74) { out += '\r\n '; n = 1; } out += c; n += w; }
  return out;
};
function repeatRule(freq, day) { // day: day of the month. Short months use their last day, like the app does
  if (freq === 'weekly' || freq === 'biweekly') return `FREQ=WEEKLY;INTERVAL=${freq === 'weekly' ? 1 : 2}`;
  const days = day > 28 ? [28, 29, 30, 31].filter(d => d <= day).join(',') + ';BYSETPOS=-1' : day;
  return `FREQ=MONTHLY;INTERVAL=${freq === 'monthly' ? 1 : freq === 'quarterly' ? 3 : 12};BYMONTHDAY=${days}`;
}
function calEvents(remind = remindDays()) { // one entry per bill and job: {key, title, v (fingerprint), on: [[first day, last day]], rule, note, alerts}
  const out = [], before = remind === 1 ? '-PT15H' : `-P${remind - 1}DT15H`, morning = 'PT9H'; // 9 AM that many days before, and 9 AM on the day
  for (const b of live(data.bills)) {
    const day = b.day || parse(b.next).getDate(), wk = { weekly: 7, biweekly: 14 }[b.freq], mo = { quarterly: 3, monthly: 1 }[b.freq] || 12, g = graceOf(b);
    const title = `${b.name} ${b.autopay ? 'autopay' : 'due'}`, phase = wk ? dayNo(b.next) % wk : [day, (+b.next.slice(0, 4) * 12 + +b.next.slice(5, 7)) % mo];
    out.push({ key: 'bill-' + b.id, title, v: finger([title, b.freq, phase, g, remind]), on: [[b.next, b.next]], rule: repeatRule(b.freq, day), alerts: b.autopay ? [before] : [before, morning],
      note: `${money(+b.amount || 0)} when this was added.\n${b.autopay ? 'Make sure the money is in your account.' : (g === '0' ? 'Pay by this day.' : g === 'next' ? 'You can pay until the next due date.' : `You have ${g} days after this to pay.`) + ' Already paid? Ignore this one.'}` });
  }
  for (const j of jobs()) {
    if (!+j.rate || !schedKnown(j)) continue;
    const f = payF(j), len = { weekly: 7, biweekly: 14 }[f], on = [];
    let p = periodFor(j, ymd(addDays(new Date(), -45)));
    for (let i = 0; i < 40 && on.length < (len ? 1 : PAYF[f].n); i++, p = nextPeriod(j, p)) { const pay = payday(j, p[1]), r = payRange(j, pay); if (r[1] >= today() && !paidFor(j, { b: p[1], pay })) on.push(r); }
    if (!on.length) continue;
    out.push({ key: 'pay-' + j.id, title: `Payday: ${j.name}`, v: finger([j.name, f, len ? dayNo(on[0][0]) % len : +j.payLag || 0, +j.payEarly || 0, +j.payLate || 0]), on, rule: len ? repeatRule(f) : '', alerts: [morning],
      note: `${on[0][0] === on[0][1] ? 'Your check is expected today.' : 'Your check can land on any of these days.'} When it comes, open Paycheck Tracker and press I got paid.` });
  }
  return out;
}
function icsFile(events) {
  const day = d => d.replace(/-/g, ''), stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Paycheck Tracker//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Bills and paydays'];
  for (const e of events) for (const [a, b] of e.on) {
    lines.push('BEGIN:VEVENT', `UID:${e.key}-${e.v}${e.rule ? '' : '-' + day(a)}@paycheck-tracker`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day(a)}`, `DTEND;VALUE=DATE:${day(ymd(addDays(parse(b), 1)))}`);
    if (e.rule) lines.push('RRULE:' + e.rule);
    lines.push('SUMMARY:' + icsText(e.title), 'DESCRIPTION:' + icsText(e.note), 'TRANSP:TRANSPARENT');
    for (const t of e.alerts) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText(e.title), 'TRIGGER:' + t, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR', ''].map(icsLine).join('\r\n');
}
function calDiff(remind) { // null until you've said they're in your calendar; then what's new or changed, and which old events to delete
  const c = calOn(); if (!c || !c.items) return null;
  const now = calEvents(remind), keys = new Set(now.map(e => e.key)), ended = !!c.until && c.until < ymd(addDays(new Date(), 30));
  const add = now.filter(e => !c.items[e.key] || c.items[e.key].v !== e.v || (ended && !e.rule));
  const drop = Object.entries(c.items).filter(([k, x]) => !keys.has(k) || now.some(e => e.key === k && e.v !== x.v)).map(([, x]) => x.title);
  return add.length || drop.length ? { add, drop } : { add, drop, same: true };
}
const calStale = () => { const d = !demo && !locked && calDiff(); return d && !d.same ? d : null; };
const listOf = (l, n = 3) => l.slice(0, n).join(', ') + (l.length > n ? ` and ${l.length - n} more` : '');
const onIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const onPhone = onIOS || /Android/.test(navigator.userAgent);
let calRemind = 1;
function openCal() { calRemind = remindDays(); drawCal(); $('calDlg').showModal(); }
function drawCal() {
  const d = calDiff(calRemind), wait = !demo && calWait(), n = calEvents(calRemind).length;
  const btn = (act, text, ghost) => `<button type="button" class="btn wide${ghost ? ' ghost' : ''}" data-act="${act}">${text}</button>`, btns = l => `<div class="row-btns">${l.filter(Boolean).join('')}</div>`;
  // An iPhone shows "Add All" when the file is opened from Mail or Messages. From the Files app it often shows only a preview.
  const how = onIOS ? `<ol class="steps"><li>Tap ${wait ? '<b>Send it again</b>' : 'the green button'}, pick <b>Mail</b>, and send the file to yourself.</li><li>Open that email in the iPhone's <b>Mail</b> app and tap the file.</li><li>Tap <b>Add All</b> and pick a calendar under <b>On My iPhone</b>.</li></ol>
      <p class="note">Events saved there stay on this phone and don't show on your other devices. A calendar from an online account can remove them seconds after you add them.</p>
      <p class="note">Don't use the Mail app? Pick <b>Messages</b> and text it to yourself. Saving it to Files often shows the events with no way to add them.</p>`
    : onPhone ? '<ol class="steps"><li>Open the downloaded file with your calendar app.</li><li>Save the events.</li></ol>'
    : `<p class="empty need-box"><b>Do this on your phone.</b> Open this app there, go to <b>Bills</b> and tap <b>${wait ? 'Finish' : d ? 'Update' : 'Set up'}</b>. Alerts only show up where the events are.</p>
      <p class="note">Or download the file here, email it to yourself, and open that email on your phone. On an iPhone, use the Mail app, tap the file, then tap <b>Add All</b> and pick a calendar under <b>On My iPhone</b>.</p>`;
  const send = onIOS ? 'Send the file to myself' : 'Download the file', here = onIOS && !installed() && btn('cal-here', 'Open the file here instead', true), off = btn('cal-off', 'Stop using calendar reminders', true);
  const when = `<label>First alert for bills <select id="calWhen">${Object.entries(REMIND).map(([k, l]) => `<option value="${k}"${+k === calRemind ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="note">You also get one on the day itself, unless the bill is on autopay.</p>`;
  const drop = d && d.drop.length ? `<p class="empty need-box"><b>First, delete these from your calendar:</b> ${esc(d.drop.join(', '))}. Pick "Delete All Future Events" for each one.</p>` : '';
  $('calBody').innerHTML = wait ? `<p><b>Are the events in your Calendar app?</b> Wait a minute first, to be sure they stay. Look for one like "${esc(Object.values(wait.items || {}).map(x => x.title)[0] || 'Rent due')}". The dots inside this app don't count.</p>
      ${btns([btn('cal-yes', 'Yes, they stayed')])}
      <h3 class="sub">If not, try again</h3>${drop}${how}${btns([btn('cal-get', onIOS ? 'Send it again' : 'Download it again', true), here, off])}`
    : !d ? `<p>Get an alert on your phone at 9 AM for ${n === 1 ? 'your 1 bill or payday' : `your ${n} bills and paydays`}. They repeat, so you add them once.</p>${when}${how}${btns([btn('cal-get', send, !onPhone), here])}`
    : d.same ? `<p>Your calendar has everything. You only need to come back here if a bill or payday changes.</p>${when}${btns([btn('cal-all', 'Get the whole file again', true), off])}`
    : `<p>Some things changed since you added them.</p>${when}${drop}${d.add.length ? how : ''}${btns([d.add.length ? btn('cal-get', send, !onPhone) : btn('cal-done', 'I deleted them'), d.add.length && here, off])}`;
}
const calHold = () => { // what the calendar holds once the file is added
  const all = calEvents(calRemind), dated = all.filter(e => !e.rule).map(e => e.on[e.on.length - 1][0]).sort();
  return { at: today(), remind: calRemind, until: dated[0] || '', items: Object.fromEntries(all.map(e => [e.key, { v: e.v, title: e.title }])) };
};
function calConfirm(c) { // only now do reminders count as on
  if (S().calendar && !S().calendar.ok) delete S().calendar;
  S().calendar = { ...c, ok: true }; delete S().calTry; touchSettings(); render();
}
async function getCal(mode) { // mode: new (only what changed), all, here (opened in Safari instead of sent)
  if (demo) { toast('Exit the demo first. These are made-up bills.'); $('calDlg').close(); return; }
  const d = calDiff(calRemind), text = icsFile(mode !== 'all' && d && d.add.length ? d.add : calEvents(calRemind)), name = 'bills-and-paydays.ics';
  const file = new File([text], name, { type: 'text/calendar' }), share = mode !== 'here' && onIOS && navigator.canShare && navigator.canShare({ files: [file] });
  if (share) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('Sharing didn\'t work. Try again.'); return; } }
  if (S().calendar && !S().calendar.ok) delete S().calendar;
  S().calTry = calHold(); touchSettings(); render(); drawCal(); $('calDlg').scrollTop = 0;
  if (share) return;
  if (mode === 'here') { await persistChain; const u = URL.createObjectURL(file); location.href = u; setTimeout(() => URL.revokeObjectURL(u), 60000); } // Safari can show its own "Add All" list
  else saveFile(text, name, 'text/calendar');
}
document.addEventListener('change', e => { if (e.target.id === 'calWhen') { calRemind = +e.target.value; drawCal(); } });
function calCard() { // on the Bills page
  if (!live(data.bills).length) return '';
  const c = calOn(), stale = calStale(), wait = !demo && calWait();
  return `<section class="card calrem"><div class="grow"><h2>${wait ? 'Finish your phone reminders' : stale ? 'Your calendar needs an update' : c ? 'Calendar reminders are on' : 'Get reminded on your phone'}</h2>
    <p class="note">${wait ? 'The file is made. Check that the events are in your Calendar app.' : stale ? changedText(stale) : c ? `Added ${shortDate(c.at)}. Bills and paydays alert you at 9 AM.` : 'Put your bills and paydays in your phone\'s calendar, with alerts before they\'re due.'}</p></div>
    <button type="button" class="btn small${c && !stale && !wait ? ' ghost' : ''}" data-act="cal-open">${wait ? 'Finish' : stale ? 'Update' : c ? 'Change' : 'Set up'}</button></section>`;
}
const changedText = d => esc(d.add.length ? `New or changed: ${listOf(d.add.map(e => e.title))}` : `To remove: ${listOf(d.drop)}`);

/* ---------- year summary, to hold next to a W-2 ----------
   A W-2 goes by the day you were paid, so this adds up the paychecks you confirmed that year. Numbers from a pay
   stub are real; anything worked out from your shifts or take-home is marked with ≈. */
const payYears = () => [...new Set(live(data.paychecks).map(p => (p.date || '').slice(0, 4)).filter(Boolean))].sort().reverse();
function yearJobs(y) {
  const ps = live(data.paychecks).filter(p => (p.date || '').startsWith(y)).sort((a, b) => a.date.localeCompare(b.date)), ids = [...new Set([...jobs().map(j => j.id), ...ps.map(p => p.jobId)])];
  return ids.map(id => {
    const j = jobs().find(x => x.id === id) || { id, name: 'Deleted job', rate: 0 }, known = jobs().includes(j);
    const rows = ps.filter(p => p.jobId === id).map(p => {
      const c = p.a && p.b ? paycheck(j, [p.a, p.b]) : null, has = c && c.count, rate = has && c.hours ? c.gross / c.hours : +j.rate || 0, stub = hasNum(p.stubMin);
      const hours = stub ? +p.stubMin / 60 : has ? c.hours : null, gross = hasNum(p.gross) ? +p.gross : stub && rate ? cents(hours * rate) : has ? cents(c.gross) : null;
      const tax = hasNum(p.tax) ? +p.tax : gross === null ? null : cents(Math.max(0, gross - (+p.amount || 0)));
      return { p, hours, gross, tax, net: +p.amount || 0, est: { hours: !stub, gross: !hasNum(p.gross), tax: !hasNum(p.tax) } };
    });
    const tot = k => ({ n: sum(rows, x => x[k] || 0), est: rows.some(x => x.est[k]), none: rows.every(x => x[k] === null) });
    const got = rows.map(x => x.p), next = known && schedKnown(j) ? sum(jobShifts(j).filter(s => s.date.startsWith(y) && payday(j, periodFor(j, s.date)[1]).slice(0, 4) > y && !got.some(p => p.a && p.b && s.date >= p.a && s.date <= p.b)), shiftPay) : 0;
    return { j, rows, hours: tot('hours'), gross: tot('gross'), tax: tot('tax'), net: sum(rows, x => x.net), next,
      blank: rows.filter(x => x.gross === null).length, open: known ? pastRows(j).filter(r => !r.pd && r.c.pay.startsWith(y)).length : 0 };
  }).filter(x => x.rows.length);
}
const estMoney = t => t.none ? 'Not known' : (t.est ? '≈ ' : '') + money(t.n);
const estHours = t => t.none ? 'Not known' : (t.est ? '≈ ' : '') + fmtHD(t.n);
function yearNotes(x, y) {
  const n = +y + 1, out = [];
  if (x.open) out.push(`${x.open} paycheck${x.open === 1 ? " isn't" : "s aren't"} confirmed yet, so ${x.open === 1 ? "it isn't" : "they aren't"} counted.`);
  if (x.blank) out.push(`${x.blank} paycheck${x.blank === 1 ? ' has' : 's have'} no pay period dates or shifts, so only the take-home is counted.`);
  if (x.next > 0) out.push(`About ${money(x.next)} you earned in ${y} is paid in ${n}, so it belongs on your ${n} W-2.`);
  return out;
}
const YEAR_W2 = [['Pay before tax', 'Box 1 (box 1 is lower if money goes to things like a 401(k) or health insurance first)'], ['Taxes taken out', 'Boxes 2, 4, 6 and 17 added together, plus any state taxes your employer lists in box 14 (in Oregon, transit tax and Paid Leave)']];
function openYear(y) {
  const l = yearJobs(y), line = (a, b, sub) => `<li class="bline"><div><b>${a}</b>${sub ? `<small>${sub}</small>` : ''}</div><span class="amt">${b}</span></li>`;
  $('yrTitle').textContent = `${y} pay summary${y === today().slice(0, 4) ? ' so far' : ''}`;
  $('yrBody').innerHTML = `<p class="note">Paychecks you confirmed with a payday in ${y}, which is how a W-2 counts them. ≈ is an estimate, not a number from your pay stub.</p>
    ${l.map(x => `<h3 class="sub">${esc(x.j.name)}</h3><ul class="blines">${line('Hours paid', estHours(x.hours), `${x.rows.length} paycheck${x.rows.length === 1 ? '' : 's'}`)}${line('Pay before tax', estMoney(x.gross), 'Compare with box 1')}${line(x.tax.est ? 'Taxes and deductions' : 'Taxes taken out', estMoney(x.tax), 'Compare with boxes 2, 4, 6 and 17 together')}${line('Take-home', money(x.net), 'What reached you')}</ul>
    ${yearNotes(x, y).map(t => `<p class="note">${esc(t)}</p>`).join('')}`).join('')}
    <p class="note">The file lists every paycheck. It has private pay details and isn't encrypted.</p>`;
  $('yrSave').dataset.y = y; $('yearDlg').showModal();
}
function yearFile(y) { // one page that opens in any browser and prints
  const cell = (v, est, f) => `<td>${v === null ? '–' : (est ? '≈ ' : '') + f(v)}</td>`, h = v => dec(v);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${y} pay summary</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:820px;margin:24px auto;padding:0 16px;color:#111;background:#fff}h1{font-size:26px;margin:0}h2{margin:32px 0 8px;font-size:20px}.wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:15px}th,td{text-align:right;padding:7px 8px;border-bottom:1px solid #ccc;white-space:nowrap}th:first-child,td:first-child{text-align:left}tfoot td{font-weight:700;border-top:2px solid #111}small{display:block;color:#555}</style></head><body>
<h1>${y} pay summary</h1><p>Made ${fmtDate(today(), { month: 'long', day: 'numeric', year: 'numeric' })} with Paycheck Tracker. This is your own record, not a tax form.</p>
<p><b>≈ is an estimate.</b> Hours and pay come from the shifts you logged, and taxes are the gap between that pay and what reached you, so they can include other deductions. Numbers without ≈ were typed in from a pay stub or are what you received.</p>
${yearJobs(y).map(x => `<h2>${esc(x.j.name)}</h2><div class="wrap"><table><thead><tr><th>Paid on</th><th>Hours</th><th>Before tax</th><th>Taxes</th><th>Take-home</th></tr></thead><tbody>${x.rows.map(r => `<tr><td>${fmtDate(r.p.date, { month: 'short', day: 'numeric', year: 'numeric' })}${r.p.a && r.p.b ? `<small>${rangeText(r.p)}</small>` : ''}</td>${cell(r.hours, r.est.hours, h)}${cell(r.gross, r.est.gross, money)}${cell(r.tax, r.est.tax, money)}<td>${money(r.net)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td>${cell(x.hours.none ? null : x.hours.n, x.hours.est, h)}${cell(x.gross.none ? null : x.gross.n, x.gross.est, money)}${cell(x.tax.none ? null : x.tax.n, x.tax.est, money)}<td>${money(x.net)}</td></tr></tfoot></table></div>${yearNotes(x, y).map(t => `<p>${esc(t)}</p>`).join('')}`).join('')}
<h2>Compare with your W-2</h2><ul>${YEAR_W2.map(([a, b]) => `<li><b>${a}:</b> ${b}</li>`).join('')}</ul><p>If your W-2 is far off, compare it with the last pay stub of the year, which shows the totals for the year.</p></body></html>`;
}
function yearCard() { // top of History
  const ys = payYears(); if (!ys.length) return '';
  return `<section class="card yearcard"><h2>Year summary</h2><p class="note">Your total pay, hours and taxes, to compare with your W-2.</p><div class="row-btns">${ys.map(y => `<button type="button" class="btn small" data-act="year-open" data-y="${y}">${y}${y === today().slice(0, 4) ? ' so far' : ''}</button>`).join('')}</div></section>`;
}

/* ---------- views ---------- */
const TABS = ['home', 'schedule', 'jobs', 'bills', 'budget', 'history', 'settings'];
let tab = 'home', viewWeek = weekOf(new Date()), pickDay = today(), billFilter = 'all';
const VIEW_KEY = 'pt-schedule'; // week or month, remembered on this device
let schedView = 'week'; try { if (localStorage.getItem(VIEW_KEY) === 'month') schedView = 'month'; } catch (e) { }
function showDay(d = today()) { pickDay = d; viewWeek = weekOf(parse(d)); } // the day the Schedule tab is on; its week and month follow from it

function render() {
  for (const t of TABS) $('tab-' + t).hidden = t !== tab;
  document.querySelectorAll('.tabs [data-tab], .gear').forEach(b => {
    b.classList.toggle('on', b.dataset.tab === tab);
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (tab === 'home') renderHome();
  else if (tab === 'schedule') renderSchedule();
  else if (tab === 'jobs') renderJobs();
  else if (tab === 'bills') renderBills();
  else if (tab === 'budget') renderBudget();
  else if (tab === 'history') renderHistory();
  else renderSettings();
  const entering = tab !== lastTab; lastTab = tab;
  const at = [...document.querySelectorAll('.tabs button')].findIndex(b => b.dataset.tab === tab && !b.classList.contains('wideonly')), bar = document.querySelector('.tabs');
  bar.classList.toggle('none', at < 0); if (at >= 0) bar.style.setProperty('--t', at);
  $('tab-' + tab).classList.toggle('enter', entering); // sections slide in when you open a tab, not every time it redraws
  steppers($('tab-' + tab));
  if (!locked) moveNumbers($('tab-' + tab), entering);
}

/* ---------- minus and plus buttons on number boxes (instead of the browser's tiny arrows) ---------- */
const STEP = { setRate: .25, setHours: 1, setTax: .5, sHrs: .25, sMin: 5, gTarget: 10, gStart: 10, gmAmount: 5, kAmount: 10 }; // everything else moves by 1
function steppers(root) {
  root.querySelectorAll('input[type="number"]').forEach(f => {
    if (f.parentElement.classList.contains('step')) return;
    const box = document.createElement('span'); box.className = 'step';
    f.replaceWith(box); box.append(f); // the box comes first so its label still belongs to it; CSS puts minus on the left
    for (const [d, t] of [[-1, '−'], [1, '+']]) {
      const b = document.createElement('button');
      b.type = 'button'; b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); b.dataset.act = 'step'; b.dataset.d = d; b.textContent = t; // keyboards already have the arrow keys
      box.append(b);
    }
  });
}
function stepBy(btn) {
  const f = btn.parentElement.querySelector('input'), by = (STEP[f.id] || 1) * +btn.dataset.d;
  let v;
  if (f.value !== '') v = +f.value + by;
  else if (f.id === 'sHrs' && $('sStart').value && $('sEnd').value) v = schedMin(dlgSched()) / 60; // first tap: the scheduled hours, minus the break
  else if (+f.placeholder > 0) v = +f.placeholder; // first tap: the estimate
  else v = Math.max(0, by);
  if (f.min !== '') v = Math.max(+f.min, v);
  if (f.max !== '') v = Math.min(+f.max, v);
  f.value = Math.round(v * 100) / 100;
  f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true }));
}

/* ---------- light or dark (kept on this device only, not synced) ---------- */
const THEMES = { auto: 'Automatic', light: 'Light', dark: 'Dark' }, THEME_KEY = 'pt-theme';
let theme = 'auto';
try { const v = localStorage.getItem(THEME_KEY); if (THEMES[v]) theme = v; } catch (e) { }
const darkNow = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  document.documentElement.style.colorScheme = theme === 'auto' ? '' : theme;
  document.querySelector('meta[name="theme-color"]').content = (theme === 'auto' ? darkNow.matches : theme === 'dark') ? '#0d0d0e' : '#054a3a';
}
darkNow.addEventListener('change', applyTheme);
function setTheme(v) {
  if (!THEMES[v]) return;
  theme = v; try { localStorage.setItem(THEME_KEY, v); } catch (e) { }
  applyTheme(); render();
}
applyTheme();

/* ---------- motion (all of it is off when the device asks for reduced motion) ---------- */
let lastTab = '';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const seen = {}; // last amounts and bar lengths on screen, so a change moves from the old value to the new one
function moveNumbers(root, entering) {
  root.querySelectorAll('.hero .big:not(.words), .tile b, .ring b').forEach((el, i) => {
    const m = el.textContent.match(/^(.*?\$)([\d,]+\.\d\d)$/); if (!m) return;
    const key = `${tab}#${i}`, to = +m[2].replace(/,/g, ''), from = entering ? 0 : seen[key] ?? to;
    seen[key] = to;
    if (calm.matches || from === to) return;
    const end = el.textContent, t0 = performance.now(), ms = 650;
    const step = now => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms)), e = 1 - (1 - k) ** 3;
      el.textContent = k < 1 ? m[1].slice(0, -1) + money(from + (to - from) * e) : end;
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    step(t0); requestAnimationFrame(step);
  });
  root.querySelectorAll('.gbar span, .bar span, .track span').forEach((el, i) => {
    const row = el.closest('[data-id]'), key = `${tab}|${row ? row.dataset.id : i}`, to = el.style.width, from = entering ? '0%' : seen[key] ?? to;
    seen[key] = to;
    if (!calm.matches && from !== to) el.animate([{ width: from }, { width: to }], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}
const NOTE = '<svg viewBox="0 0 46 26"><rect width="46" height="26" rx="4" fill="#35e878"/><rect x="4" y="4" width="38" height="18" rx="3" fill="#0b8f58"/><circle cx="23" cy="13" r="5" fill="#7af27c"/></svg>';
const COIN = '<svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="13" fill="#ffd527"/><circle cx="13" cy="13" r="9" fill="#f79a00"/></svg>';
function cashRain() { // payday, or a savings goal reached
  if (calm.matches) return;
  const box = document.createElement('div'); box.className = 'rain'; box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 28; i++) {
    const el = document.createElement('i'), coin = i % 3 === 0, r = Math.random;
    el.innerHTML = coin ? COIN : NOTE; el.style.left = r() * 100 + '%'; el.style.width = (coin ? 24 : 44) + r() * 12 + 'px';
    const x = r() * 120 - 60, a = r() * 360;
    el.animate([{ transform: `translate(0,-60px) rotate(${a}deg)` }, { transform: `translate(${x}px,${innerHeight + 80}px) rotate(${a + r() * 540 - 270}deg) rotateX(${coin ? 0 : 540}deg)` }],
      { duration: 1700 + r() * 1100, delay: r() * 600, easing: 'cubic-bezier(.35,.1,.7,1)', fill: 'both' });
    box.append(el);
  }
  document.body.append(box); setTimeout(() => box.remove(), 3500);
}
function ring(parts, label, amount) { // where one paycheck goes
  const all = sum(parts, x => x[1]); if (!(all > 0)) return '';
  let at = 0; const on = parts.filter(x => x[1] > 0), gap = on.length > 1 ? 1 : 0;
  return `<div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true">${on.map(([k, v]) => {
    const len = v / all * 100, from = at; at += len;
    return `<circle class="${k}" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="${Math.max(.6, len - gap)} 100" stroke-dashoffset="${-from}"/>`;
  }).join('')}</svg><div><span>${label}</span><b>${amount}</b></div></div>`;
}

// A section that stays folded until you tap it. Remembers what's open while the screen redraws.
const openSecs = new Set();
const fold = (id, title, sub, body) => `<details class="fold" data-sec="${id}"${openSecs.has(id) ? ' open' : ''}><summary><span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></summary><div class="fold-body">${body}</div></details>`;
document.addEventListener('toggle', e => {
  const id = e.target.dataset && e.target.dataset.sec; if (!id) return;
  if (e.target.open) openSecs.add(id); else openSecs.delete(id);
}, true);
const secHead = (title, to, label) => `<div class="sechead"><h2>${title}</h2>${to ? `<button type="button" class="link" data-tab="${to}">${label} <span aria-hidden="true">→</span></button>` : ''}</div>`;

const inDays = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
const shiftOver = s => { // the scheduled end has passed, so the actual hours can be entered
  if (s.date !== today()) return s.date < today();
  const d = new Date(); return !!s.end && !overnight(s) && d.getHours() * 60 + d.getMinutes() >= mins(s.end);
};
function homeChecks() { // the next unpaid check of each job, soonest first; jobs with no known payday come last
  return jobs().filter(j => +j.rate).map(j => {
    if (!schedKnown(j)) return { j, u: unpaidSoFar(j) };
    const c = upcomingChecks(j).find(c => c && !paidFor(j, c));
    return c ? { j, c, on: payRange(j, c.pay) } : null;
  }).filter(Boolean).sort((a, b) => (a.on ? a.on[0] : '9').localeCompare(b.on ? b.on[0] : '9'));
}
function unconfirmed(j) { // the last payday came and went without "I got paid"
  if (!schedKnown(j)) return null;
  const n = upcomingChecks(j)[0], c = paycheck(j, prevPeriod(j, [n.a, n.b]));
  return c.count && !paidFor(j, c) ? c : null;
}
const confirmBtn = (j, c, cls = '') => `<button type="button" class="btn small ${cls}" data-act="pay-confirm" data-job="${esc(j.id)}"${c ? ` data-a="${c.a}" data-b="${c.b}" data-pay="${c.pay}"` : ''}>I got paid</button>`;
function heroCheck(x) {
  const many = jobs().length > 1 ? esc(x.j.name) + ' · ' : '';
  if (!x.c) return `<div class="hero">
    <p class="lbl">Next paycheck</p>
    <p class="big">≈ ${money(taxOn() ? x.u.net : x.u.gross)}</p>
    <p><b>${many}Payday not known yet</b></p>
    <p class="sub">${x.u.count ? `Estimated ${taxOn() ? 'take-home' : 'pay before tax'} earned since ${shortDate(x.u.from)}, ${fmtHD(x.u.hours)}.` : 'No unpaid shifts yet.'} When a check comes, press I got paid and the app works out your paydays.</p>
    ${confirmBtn(x.j, null)}</div>`;
  const [a, b] = x.on, d = daysUntil(a), when = d < 0 ? 'Any day now' : inDays(d);
  return `<div class="hero">
    <div class="herotop"><p class="lbl">Next paycheck</p><span class="tag"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>${when[0].toUpperCase() + when.slice(1)}</span></div>
    <p class="big">≈ ${money(taxOn() ? x.c.net : x.c.gross)}</p>
    <p><b>${many}${a === b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`}</b></p>
    <p class="sub">Estimated ${taxOn() ? 'take-home' : 'pay before tax'} for ${rangeText(x.c)}, ${fmtHD(x.c.hours)}.</p>
    ${d <= 3 ? confirmBtn(x.j, x.c) : ''}</div>`;
}

let calOff = 0; // which two weeks the Home calendar shows, counted in weeks from this one
const hourText = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + pad(m) : ''}${h < 12 ? 'a' : 'p'}`; };
function calDays(days) { // the shifts, unpaid bills and paydays on each of these days
  const t = today(), first = days[0], end = days[days.length - 1];
  const on = Object.fromEntries(days.map(d => [d, { shift: [], bill: [], pay: [] }]));
  for (const s of shiftsBetween(first, end)) on[s.date].shift.push(s);
  for (const b of live(data.bills)) for (let d = b.next, i = 0; d <= end && i < 400; i++) { if (on[d]) on[d].bill.push(b); const n = advance(b, d); if (n <= d) break; d = n; }
  for (const j of jobs()) {
    if (+j.rate && schedKnown(j)) for (let p = periodFor(j, ymd(addDays(parse(first), -75))), i = 0; i < 60; p = nextPeriod(j, p), i++) {
      const pay = payday(j, p[1]), [x, y] = payRange(j, pay); if (x > end) break;
      if (y >= t && on[x] && !paidFor(j, { b: p[1], pay })) on[x].pay.push(`${j.name}: ${rangeLabel(j, pay)}`); // a range shows once, on its first day
    }
    for (const p of jobChecks(j)) if (on[p.date]) on[p.date].pay.push(`${j.name}: you got paid ${money(p.amount)}`);
  }
  return on;
}
const shiftSpan = s => s.start && s.end ? `${hourText(s.start)}–${hourText(s.end)}` : fmtH(shiftHours(s));
function dayBtn(d, o, act, cls = '', extra = '') { // one calendar day: dots on phones, labels on wide screens
  const t = today(), chip = (c, text) => `<u class="${c}">${esc(text)}</u>`, shift = o.shift.map(shiftSpan), bill = o.bill.map(b => b.name);
  const says = [shift.length ? 'shift ' + shift.join(', ') : '', bill.length ? 'due: ' + bill.join(', ') : '', o.pay.length ? 'payday' : ''].filter(Boolean).join('; ');
  return `<button type="button" class="${d === t ? 'now' : d < t ? 'past' : ''}${cls}" data-act="${act}" data-date="${d}" aria-label="${esc(fmtDate(d))}${says ? ': ' + esc(says) : ''}"${extra}><em>${DAYS[parse(d).getDay()]}</em>${parse(d).getDate()}
      <span class="dots">${shift.length ? '<u class="shiftd"></u>' : ''}${bill.length ? '<u class="billd"></u>' : ''}${o.pay.length ? '<u class="payd"></u>' : ''}</span>
      <span class="chipset">${o.pay.length ? chip('payd', 'Payday') : ''}${shift.map(x => chip('shiftd', x)).join('')}${bill.slice(0, 2).map(x => chip('billd', x)).join('')}${bill.length > 2 ? chip('billd', `+${bill.length - 2} more`) : ''}</span></button>`;
}
const CAL_KEY = '<p><u class="shiftd"></u>Shift <u class="billd"></u>Bill due <u class="payd"></u>Payday</p>';
const calNames = days => days.slice(0, 7).map(d => `<i>${DAYS[parse(d).getDay()][0]}<s>${DAYS[parse(d).getDay()].slice(1)}</s></i>`).join('');
function twoWeeks() {
  const ws = addDays(weekOf(new Date()), 7 * calOff), days = [...Array(14)].map((_, i) => ymd(addDays(ws, i))), on = calDays(days);
  return `<div class="cal"><div class="cgrid">${calNames(days)}${days.map(d => dayBtn(d, on[d], 'home-day')).join('')}</div>${CAL_KEY}</div>`;
}
function calHead() {
  const a = addDays(weekOf(new Date()), 7 * calOff);
  return `<div class="sechead"><h2>Two week view</h2><div class="calnav"><span>${shortDate(ymd(a))} – ${shortDate(ymd(addDays(a, 13)))}</span>
    <button type="button" data-act="cal" data-d="-1" aria-label="Earlier">‹</button><button type="button" data-act="cal" data-d="1" aria-label="Later">›</button></div></div>`;
}
function homeGoals() { // wide screens only; phones have these on Budget
  const gs = goalList().slice(0, 2), m = goalMoney();
  return `<section class="card goals wideonly">${secHead('Savings goals', 'budget', 'Budget')}
    ${gs.length ? `<ul class="list">${gs.map(g => { const got = goalSaved(g.id), t = +g.target || 0, pc = t > 0 ? Math.max(0, Math.min(100, got / t * 100)) : 0;
      return `<li class="item goal" data-act="goal-edit" data-id="${esc(g.id)}" role="button" tabindex="0"><div class="grow"><b>${esc(g.name)}</b><small>${goalHint(g, cents(t - got), m)}</small></div>
        <span class="amt">${Math.floor(pc)}%<small>${money(got)} of ${money(t)}</small></span><div class="gbar"><span style="width:${pc}%"></span></div></li>`; }).join('')}</ul>`
      : '<p class="empty">Pick something to save for. <button type="button" class="btn small" data-act="goal-add">Add a goal</button></p>'}</section>`;
}
function renderHome() {
  const ws = weekOf(new Date()), wk = shiftsBetween(ymd(ws), ymd(addDays(ws, 6)));
  const hrs = sum(wk, shiftHours), pay = sum(wk, shiftPay);
  const goalH = sum(jobs(), j => +j.weeklyHours || 0), estWeek = sum(jobs(), j => (+j.weeklyHours || 0) * (+j.rate || 0)), estMonth = net(estWeek * 52 / 12);
  const bills = live(data.bills), billsMo = sum(bills, monthly), left = estMonth - billsMo;
  const pct = estMonth > 0 ? Math.min(100, billsMo / estMonth * 100) : 0;
  const t = today();
  const next = live(data.shifts).filter(s => s.date >= t).sort(byTime).filter(s => hasActual(s) ? s.date > t : !shiftOver(s)).slice(0, 3);
  const soon = ymd(addDays(new Date(), 14));
  const due = bills.filter(b => b.next <= soon).sort((a, b) => a.next.localeCompare(b.next));
  const mStart = t.slice(0, 8) + '01', mEnd = ymd(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0));
  const mShifts = shiftsBetween(mStart, mEnd);
  const missing = shiftsBetween(ymd(addDays(new Date(), -14)), t).filter(s => !hasActual(s) && shiftOver(s)).sort(byTime).reverse();
  const checks = homeChecks(), late = jobs().map(j => ({ j, c: unconfirmed(j) })).filter(x => x.c);
  const many = jobs().length > 1, budget = budgetCard(), stale = calStale(), backup = backupDue();
  const nudge = (title, sub, btns) => `<li class="item plain todo"><div class="grow"><b>${title}</b><small>${sub}</small></div><div class="nudge">${btns}</div></li>`;

  $('tab-home').innerHTML = `
  ${checks.length ? heroCheck(checks[0]) : `<div class="hero cash"><p class="lbl">Welcome</p><p class="big words">${J() ? `What does ${esc(J().name)} pay?` : 'Add your job'}</p>
    <p class="sub">${J() ? 'Enter your hourly rate' : 'Enter your workplace, hourly rate and usual hours'}, and your next paycheck shows up here.</p>
    <button type="button" class="btn small" data-act="${J() ? 'job-edit' : 'job-add'}">${J() ? 'Set my hourly rate' : 'Add a job'}</button>${J() || demo ? '' : ' <button type="button" class="btn small ghost" data-act="demo-on">Try the demo</button>'}</div>`}
  ${safeCard()}
  ${budget}

  ${missing.length || late.length || stale || backup ? `<section class="card todocard"><h2>To do</h2><ul class="list">${late.map(({ j, c }) => `<li class="item plain todo"><div class="grow"><b>Did you get paid${many ? ' by ' + esc(j.name) : ''}?</b><small>${rangeLabel(j, c.pay)} · ≈ ${money(taxOn() ? c.net : c.gross)}</small></div>${confirmBtn(j, c)}</li>`).join('')}
    ${missing.slice(0, 3).map(s => `<li class="item todo" data-act="edit-shift" data-id="${esc(s.id)}" role="button" tabindex="0"><div class="grow"><b>How long did you work ${s.date === t ? 'today' : fmtDate(s.date)}?</b><small>${many && jobName(s.jobId) ? esc(jobName(s.jobId)) + ' · ' : ''}Scheduled ${schedLabel(s) || fmtH(shiftHours(s))}</small></div>${actualBox(s)}</li>`).join('')}
    ${stale ? nudge('Update your calendar reminders', changedText(stale), '<button type="button" class="btn small" data-act="cal-open">Update</button>') : ''}
    ${backup ? nudge('Download a backup', `${(S().backup || {}).at ? `Your last one was ${shortDate(S().backup.at)}.` : 'It has been a month.'} It gets your data back if you lose your phone or forget your passcode.`, '<button type="button" class="btn small" data-act="export">Download</button><button type="button" class="btn small ghost" data-act="backup-later">Not now</button>') : ''}</ul>
    ${missing.length > 3 ? `<p class="note">${missing.length - 3} more on the Jobs page.</p>` : ''}</section>` : ''}

  <section class="card billcard">${secHead('Upcoming bills', 'bills', 'See all')}
  ${due.length ? `<ul class="list">${due.slice(0, 3).map(b => billRow(b, true, true)).join('')}</ul>${due.length > 3 ? `<p class="note">${due.length - 3} more due in the next 2 weeks.</p>` : ''}`
    : `<p class="empty">${bills.length ? 'Nothing due in the next 2 weeks.' : 'No bills yet.'} <button type="button" class="btn small" data-act="add-bill">Add a bill</button></p>`}</section>

  ${homeGoals()}

  <button type="button" class="btn big wide" data-act="${jobs().length ? 'add-shift' : 'add-bill'}">${jobs().length ? 'Add a shift' : 'Add a bill'}</button>

  ${jobs().length || bills.length ? `<section class="card calcard">${calHead()}
    ${jobs().length ? `<p class="weekline"><b>${money(pay)}</b> before tax · ${fmtH(hrs)} of ${fmtH(goalH)} this week</p><i class="gbar"><span style="width:${goalH ? Math.min(100, hrs / goalH * 100) : 0}%"></span></i>` : ''}
    ${twoWeeks()}</section>` : ''}

  ${jobs().length ? `<section class="card"><h2>Next shifts</h2>
  ${next.length ? `<ul class="list">${next.map(s => `<li class="item" data-act="edit-shift" data-id="${esc(s.id)}" role="button" tabindex="0">
      <div class="grow"><b>${s.date === t ? 'Today' : fmtDate(s.date)}</b><small>${many && jobName(s.jobId) ? esc(jobName(s.jobId)) + ' · ' : ''}${schedLabel(s) ? schedLabel(s) + ' · ' : ''}${fmtH(shiftHours(s))}</small></div>
      <span class="amt">${money(shiftPay(s))}</span></li>`).join('')}</ul>`
    : `<p class="empty">No upcoming shifts. <button type="button" class="btn small" data-act="goto-schedule">Fill in my usual week</button></p>`}</section>` : ''}

  ${checks.length > 1 ? `<section class="card others">${secHead('Other paychecks', 'jobs', 'Jobs')}<ul class="list">${checks.slice(1).map(x => `<li class="item" data-act="job-open" data-id="${esc(x.j.id)}" role="button" tabindex="0">
      <div class="grow"><b>${esc(x.j.name)}</b><small>${x.c ? rangeLabel(x.j, x.c.pay) : 'Payday not known yet'}</small></div>
      <div class="side"><span class="amt">≈ ${money(taxOn() ? (x.c || x.u).net : (x.c || x.u).gross)}</span>${!x.c || daysUntil(x.on[0]) <= 3 ? confirmBtn(x.j, x.c) : ''}</div></li>`).join('')}</ul></section>` : ''}

  ${estMonth || billsMo ? `<section class="card month"><h2>A usual month</h2>
    <div class="three"><div><span>Pay</span><b>≈ ${money(estMonth)}</b></div><div><span>Bills</span><b>${money(billsMo)}</b></div><div><span>Left over</span><b class="${left < 0 ? 'out' : 'inc'}">≈ ${money(left)}</b></div></div>
    <div class="bar"><span style="width:${pct}%"></span></div>
    <p>${bills.length ? `Bills take ${pct.toFixed(0)}% of your pay${taxOn() ? ' after tax' : ' before tax'}.` : 'Add your bills to see how much of your pay they take.'}${mShifts.length ? ` So far this month's shifts come to ${fmtH(sum(mShifts, shiftHours))} and ${money(sum(mShifts, shiftPay))} before tax.` : ''}</p>
  </section>` : ''}

  ${jobs().length || bills.length ? `<section class="card phoneonly">${secHead('History', 'history', 'Open')}<p class="note">Shifts, paychecks, paid bills and savings from more than ${histAge()} ago.</p></section>` : ''}`;
}

const shiftBtns = ss => ss.map(s => `<div class="shiftwrap"><button type="button" class="shift${hasActual(s) ? '' : ' sched'}" data-act="edit-shift" data-id="${esc(s.id)}">
        <span>${schedLabel(s) || 'Worked'}</span>
        <small>${jobs().length > 1 && jobName(s.jobId) ? esc(jobName(s.jobId)) + ' · ' : ''}${hasActual(s) ? `<b>${fmtHD(shiftHours(s))} worked</b> · ${money(shiftPay(s))}` : `${fmtH(shiftHours(s))} scheduled · est. ${money(shiftPay(s))}`}${s.note ? ' · ' + esc(s.note) : ''}</small>
        </button>${canQuickLog(s) ? actualBox(s) : ''}</div>`).join('');
const schedSum = (list, more) => { // hours and pay for the week or month on screen
  const hrs = sum(list, shiftHours), pay = sum(list, shiftPay);
  return `<div class="panel weeksum">
    <div class="three"><div><span>Hours</span><b>${fmtH(hrs)}</b></div><div><span>Before tax</span><b>${money(pay)}</b></div>${taxOn() ? `<div><span>Take-home</span><b>≈ ${money(net(pay))}</b></div>` : `<div><span>Shifts</span><b>${list.length}</b></div>`}</div>
    ${more(hrs)}${list.filter(hasActual).length} of ${list.length} shift${list.length === 1 ? '' : 's'} with actual hours</p>
  </div>`;
};
const schedNav = (what, title, sub) => `<div class="weeknav">
    <button type="button" data-act="${what}" data-d="-1" aria-label="Previous ${what}">‹</button>
    <div><b>${title}</b><small>${sub}</small></div>
    <button type="button" data-act="${what}" data-d="1" aria-label="Next ${what}">›</button>
  </div>`;
function renderSchedule() {
  $('tab-schedule').innerHTML = `
  <div class="seg" role="group" aria-label="Show">${[['week', 'Week'], ['month', 'Month']].map(([k, l]) => `<button type="button" class="${schedView === k ? 'on' : ''}" aria-pressed="${schedView === k}" data-act="sched-view" data-v="${k}">${l}</button>`).join('')}</div>
  ${schedView === 'month' ? monthView() : weekView()}`;
}
function monthView() {
  const p = parse(pickDay), y = p.getFullYear(), m = p.getMonth(), t = today();
  const days = [...Array(new Date(y, m + 1, 0).getDate())].map((_, i) => ymd(new Date(y, m, i + 1))), on = calDays(days);
  const list = shiftsBetween(days[0], days[days.length - 1]), isNow = pickDay.slice(0, 7) === t.slice(0, 7);
  const ws = weekOf(parse(days[0])), blanks = Math.round((parse(days[0]) - ws) / 864e5), o = on[pickDay];
  return `${schedNav('month', fmtDate(pickDay, { month: 'long' }), isNow ? 'This month' : y)}
  <section class="card moncard"><div class="cal"><div class="cgrid mon">${calNames([...Array(7)].map((_, i) => ymd(addDays(ws, i))))}${'<b class="blank"></b>'.repeat(blanks)}${days.map(d => dayBtn(d, on[d], 'month-day', d === pickDay ? ' pick' : '', ` aria-pressed="${d === pickDay}"`)).join('')}${'<b class="blank"></b>'.repeat((42 - blanks - days.length) % 7)}</div>${CAL_KEY}</div></section>
  <section class="card daycard"><div class="sechead"><h2>${fmtDate(pickDay)}${pickDay === t ? ' · Today' : ''}</h2><button type="button" class="btn small" data-act="add-shift" data-date="${pickDay}">Add a shift</button></div>
    ${o.shift.length ? `<div class="dsh">${shiftBtns(o.shift)}</div>` : '<p class="off">No shifts this day.</p>'}
    ${o.pay.length || o.bill.length ? `<ul class="dayinfo">${o.pay.map(x => `<li><u class="payd"></u><span>${esc(x)}</span></li>`).join('')}${o.bill.map(b => `<li><u class="billd"></u><span>${esc(b.name)} due</span><b>${money(+b.amount || 0)}</b></li>`).join('')}</ul>` : ''}
  </section>
  ${schedSum(list, () => '<p>')}
  ${isNow ? '' : '<div class="row-btns"><button type="button" class="btn ghost" data-act="month" data-d="0">Back to this month</button></div>'}`;
}
function weekView() {
  const ws = viewWeek, a = ymd(ws), b = ymd(addDays(ws, 6)), list = shiftsBetween(a, b), t = today();
  const goalH = sum(jobs(), j => +j.weeklyHours || 0);
  const isNow = a === ymd(weekOf(new Date()));
  const days = [...Array(7)].map((_, i) => addDays(ws, i));
  return `${schedNav('week', `${fmtDate(a, { month: 'short', day: 'numeric' })} – ${fmtDate(b, { month: 'short', day: 'numeric' })}`, isNow ? 'This week' : fmtDate(a, { year: 'numeric' }))}
  ${schedSum(list, hrs => `<i class="gbar"><span style="width:${goalH ? Math.min(100, hrs / goalH * 100) : 0}%"></span></i>
    <p>${dec(hrs)} of ${fmtH(goalH)} usual hours · `)}
  <div class="row-btns">
    ${jobPicker()}
    <button type="button" class="btn${list.length ? ' ghost' : ''}" data-act="fill">Fill usual week</button>
    <button type="button" class="btn ghost" data-act="copy-week">Copy last week</button>
    ${isNow ? '' : '<button type="button" class="btn ghost" data-act="week" data-d="0">Back to this week</button>'}
  </div>
  <ul class="days">${days.map(d => {
    const k = ymd(d), ss = list.filter(s => s.date === k);
    return `<li class="${k === t ? 'today' : ''}">
      <div class="dname"><b>${DAYS[d.getDay()]}</b><span>${d.getDate()}</span></div>
      <div class="dsh">${shiftBtns(ss) || '<span class="off">Off</span>'}</div>
      <button type="button" class="add" data-act="add-shift" data-date="${k}" aria-label="Add shift on ${DAYS_LONG[d.getDay()]}">+</button>
    </li>`;
  }).join('')}</ul>`;
}

function renderBills() {
  const all = live(data.bills).sort((a, b) => a.next.localeCompare(b.next));
  const shown = all.filter(b => billFilter === 'all' || b.type === billFilter);
  const mo = sum(all, monthly), subs = all.filter(b => b.type === 'subscription');
  const cats = {};
  for (const b of all) cats[b.category || 'Other'] = (cats[b.category || 'Other'] || 0) + monthly(b);
  const catList = Object.entries(cats).sort((a, b) => b[1] - a[1]), top = catList.length ? catList[0][1] : 1;
  const soon = ymd(addDays(new Date(), 14));
  const quick = `<div class="chips" aria-label="Common bills">${QUICK.map((q, i) => `<button type="button" data-act="quick" data-i="${i}">+ ${esc(q[0])}</button>`).join('')}</div>`;
  const group = (title, l) => l.length ? `<section class="card"><h2>${title}</h2><ul class="list">${l.map(b => billRow(b, true)).join('')}</ul></section>` : '';
  $('tab-bills').innerHTML = `
  <div class="tiles">
    <div class="tile"><span>Each month</span><b>${money(mo)}</b><small>${money(mo * 12)} a year</small></div>
    <div class="tile"><span>Subscriptions</span><b>${money(sum(subs, monthly))}</b><small>${subs.length} of your ${all.length} bills</small></div>
  </div>
  <div class="row-btns"><button type="button" class="btn wide" data-act="add-bill">+ Add a bill or subscription</button></div>
  ${calCard()}
  ${all.length ? fold('quick-bills', 'Common bills', 'Start from a ready-made one', quick) : quick}
  ${all.length ? `<div class="seg">${[['all', 'All'], ['bill', 'Bills'], ['subscription', 'Subscriptions']].map(([k, l]) => `<button type="button" class="${billFilter === k ? 'on' : ''}" aria-pressed="${billFilter === k}" data-act="filter" data-f="${k}">${l}</button>`).join('')}</div>` : ''}
  ${group('Due soon', shown.filter(b => b.next <= soon))}
  ${group('Later', shown.filter(b => b.next > soon))}
  ${shown.length ? '' : `<p class="empty" style="margin-top:14px">${all.length ? 'Nothing here yet.' : 'No bills yet. Tap a common one above, or add your own.'}</p>`}
  ${catList.length ? `<h2>Where it goes each month</h2><div class="cats">${catList.map(([c, v]) => `<div class="cat"><span>${esc(c)}</span><div class="track"><span style="width:${v / top * 100}%"></span></div><b>${money(v)}</b></div>`).join('')}</div>` : ''}
  ${data.bills.some(b => (b.history || []).length) ? HIST_BTN : ''}`;
}

let budView = 'cur';
const COVERS = { bill: 'bills', subscription: 'subscriptions' };
const ruleText = r => (r.how === 'fixed' ? `${money(+r.value || 0)} from each paycheck` : `${+r.value || 0}% of ${r.how === 'pay' ? 'your paycheck' : "what's left after bills"}`) + (r.covers ? `, ${COVERS[r.covers]} included` : '');
function ruleLine(r) { // how this paycheck's amount came about
  const over = cents(r.covered - r.share);
  if (over > 0) return `Your ${COVERS[r.covers]} are ${money(over)} over this ${money(r.share)} share`;
  const t = r.covered ? `${+r.value}% is ${money(r.share)}, minus ${money(r.covered)} of ${COVERS[r.covers]}` : ruleText({ ...r, covers: null });
  return t + (r.short ? '. Not enough left for all of it' : '');
}
const sig = l => JSON.stringify(l.map(r => [r.name, r.kind, r.how, +r.value, r.covers || '']));
const presetOf = () => Object.keys(PRESETS).find(k => sig(PRESETS[k].rules) === sig(BUD().rules)) || '';
function usePreset(k) {
  const old = BUD().rules; if (!PRESETS[k]) return;
  BUD().rules = presetRules(k); touchSettings(); render();
  toast(`Using the ${k} rule`, () => { BUD().rules = old; touchSettings(); render(); });
}
function budgetCard() { // short version for Home
  const j = budJob(); if (!j || !schedKnown(j)) return '';
  const p = budgetPlan(j, 'cur'); if (!p.hasCur) return '';
  const est = p.c.paid && p.others.every(o => o.paid) ? '' : '≈ ', short = p.left < 0, pc = p.income > 0 && !short ? Math.round(p.spend / p.income * 100) : 0;
  return `<section class="card leftcard">${secHead('Left to spend', 'budget', 'Budget')}${bankOn() ? '<p class="note planline">The plan for this whole paycheck. It doesn\'t go down as you spend.</p>' : ''}
    ${short ? `<p class="shortfall"><b>${est}${money(-p.left)} short</b>for bills due by ${fmtDate(p.to)}. Open Budget to see what can wait.</p>`
    : `<div class="leftrow">${ring([['spend', p.spend], ['rest', Math.max(0, p.income - p.spend)]], 'Left', est + money(p.spend))}
      <div class="leftinfo"><strong>${pc}%</strong><span>of the ${est}${money(p.income)} coming in</span>
      <i class="gbar"><span style="width:${pc}%"></span></i>
      <small>${money(p.due + p.hold)} for bills<br>${money(p.save)} for savings<br>Until ${fmtDate(p.to)}</small>
      <ul class="leftrows"><li>Coming in<b>${est}${money(p.income)}</b></li><li>Bills<b>${money(p.due + p.hold)}</b></li><li>Savings<b>${money(p.save)}</b></li><li>Until<b>${fmtDate(p.to)}</b></li></ul></div></div>`}</section>`;
}
function renderBudget() {
  const j = budJob(), rules = BUD().rules;
  const preset = presetOf();
  const rulesHtml = fold('rules', 'How your money is split', preset ? `Using ${preset}. Tap to change it` : 'Using your own rules. Tap to change them', `
  <label>Start from a common rule <select id="budPreset">${preset ? '' : '<option value="" selected>My own rules</option>'}${Object.keys(PRESETS).map(k => `<option value="${k}"${k === preset ? ' selected' : ''}>${k}${k === '50/30/20' ? ' (most common)' : ''}</option>`).join('')}</select></label>
  <p class="note">${preset ? PRESETS[preset].note + ' Tap a rule to change it.' : 'Pick a common rule to start over from it, or keep changing your own.'} Bills are always covered first.</p>
  <ul class="list">${rules.map(r => `<li class="item" data-act="rule-edit" data-id="${esc(r.id)}" role="button" tabindex="0">
      <div class="grow"><b>${esc(r.name)}<span class="badge${r.kind === 'save' ? ' save' : ''}">${r.kind === 'save' ? 'Set aside' : 'Spending'}</span></b><small>${ruleText(r)}</small></div>
      <span class="amt">${r.how === 'fixed' ? money(+r.value || 0) : (+r.value || 0) + '%'}</span></li>`).join('')}
    </ul>
  <div class="row-btns"><button type="button" class="btn" data-act="rule-add">Add a rule</button></div>`);
  if (!j || !schedKnown(j)) {
    $('tab-budget').innerHTML = `<h2>Budget</h2><p class="empty">${j ? `The budget needs to know when ${esc(j.name)} pays you. Confirm your first paycheck and it fills in.` : 'Add your job first, so the budget knows your paychecks.'}
      <button type="button" class="btn small" ${j ? `data-act="pay-confirm" data-job="${esc(j.id)}">I got paid` : 'data-act="job-add">Add a job'}</button></p>${safeSection()}${goalsHtml()}${rulesHtml}`;
    return;
  }
  const p = budgetPlan(j, budView);
  const isCur = p.hasCur && budView === 'cur', est = !p.c.paid || p.others.some(o => !o.paid), ap = est ? '≈ ' : '', short = p.left < 0;
  const unknown = jobs().filter(x => x.id !== j.id && !schedKnown(x) && +x.rate);
  const wait = p.bills.filter(b => !b.paid && b.by > p.to); // short on money: bills whose time to pay runs past the next payday
  const parts = [['bills', Math.min(p.due, p.income)], ['hold', p.hold], ['save', p.save], ['spend', p.spend]];
  const line = (cls, name, sub, amt) => `<li class="bline"><i class="sw ${cls}"></i><div><b>${name}</b><small>${sub}</small></div><span class="amt">${amt}</span></li>`;
  $('tab-budget').innerHTML = `
  <div class="hero">
    <p class="lbl">${short ? 'Short for bills' : 'Left to spend'} until ${fmtDate(p.to)}</p>
    <p class="big">${ap}${money(short ? -p.left : p.spend)}</p>
    <p>${short ? `Bills come to ${money(p.due)}, more than the ${money(p.income)} coming in.` : `About ${money(p.spend / p.days * 7)} a week · ${money(p.save)} to set aside`}</p>
  </div>
  ${safeSection()}
  ${p.hasCur ? `<div class="seg">${[['cur', 'This paycheck'], ['next', 'Next paycheck']].map(([k, l]) => `<button type="button" class="${budView === k ? 'on' : ''}" aria-pressed="${budView === k}" data-act="bud-view" data-v="${k}">${l}</button>`).join('')}</div>` : ''}
  ${jobs().length > 1 ? `<label>Plan around paydays from <select id="budJob">${jobs().map(x => `<option value="${esc(x.id)}"${x.id === j.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}
  ${short && wait.length ? `<p class="empty need-box">These can wait for the paycheck after this one: ${wait.map(b => `${esc(b.name)} (${money(b.amount)}, pay by ${fmtDate(b.by)})`).join(', ')}.</p>` : ''}
  ${short && isCur ? '<p class="empty need-box">If you held money back from your last paycheck, this is what it was for. Your rules start again once bills are covered.</p>' : ''}
  <h2>Where it goes</h2>
  ${ring(parts, 'Coming in', ap + money(p.income))}
  <ul class="blines">
    ${line('none', `${esc(j.name)} paycheck`, p.c.paid ? `Paid ${fmtDate(p.c.paid.date)}, your real take-home` : `Estimate${isCur ? ', not confirmed yet' : `, expected ${payRange(j, p.c.pay).filter((d, i, a) => a.indexOf(d) === i).map(d => fmtDate(d)).join(' – ')}`}${taxOn() ? '' : ', before tax'}${p.c.usual ? '. Uses your usual hours for weeks not on your schedule' : ''}`, `${p.c.paid ? '' : '≈ '}${money(p.c.amount)}`)}
    ${p.others.map(o => line('none', `${esc(o.name)} paycheck`, o.paid ? `Paid ${fmtDate(o.date)}` : `Estimate, by ${fmtDate(o.date)}`, `${o.paid ? '' : '≈ '}${money(o.amount)}`)).join('')}
    ${line('bills', 'Bills and subscriptions', `${p.bills.length} due by ${fmtDate(p.to)}`, money(-p.due))}
    ${p.hold ? line('hold', 'Hold for the next bills', "Your next paycheck looks too small for the bills it has to cover", money(-p.hold)) : ''}
    ${p.rows.map(r => line(r.kind === 'save' ? 'save' : 'spend', esc(r.name), ruleLine(r), money(r.amount))).join('')}
    ${p.free > 0 || !p.rows.some(r => r.kind !== 'save') ? line('spend', 'Everything else', 'Not taken by any rule, yours to spend', money(p.free)) : ''}
  </ul>
  ${isCur && !p.c.paid ? `<div class="row-btns"><button type="button" class="btn small" data-act="pay-confirm" data-job="${esc(j.id)}" data-a="${p.c.a}" data-b="${p.c.b}" data-pay="${p.c.pay}">I got paid</button></div>` : ''}
  ${!taxOn() && !p.c.paid ? '<p class="note">Estimates are before tax, so the real amount will be lower. Turn on a tax estimate in Settings.</p>' : ''}
  ${unknown.length ? `<p class="note">Not counted yet: ${unknown.map(x => esc(x.name)).join(', ')}. Its payday isn't known.</p>` : ''}
  ${goalsHtml()}
  ${fold('covered', 'Bills this paycheck covers', p.bills.length ? `${p.bills.length} due by ${fmtDate(p.to)}, ${money(p.due)}` : 'None', p.bills.length ? `<ul class="blines">${p.bills.map(b => `<li class="bline"><div><b>${esc(b.name)}</b><small>${b.paid ? '✓ Paid' : (b.by < today() ? 'Overdue, was due ' : b.due < today() ? 'Was due ' : 'Due ') + fmtDate(b.due) + (b.by > b.due && b.by >= today() ? ', pay by ' + fmtDate(b.by) : '')}</small></div><span class="amt">${money(b.amount)}</span></li>`).join('')}</ul>`
    : `<p class="empty">No bills due by ${fmtDate(p.to)}. <button type="button" class="btn small" data-act="add-bill">Add a bill</button></p>`)}
  ${rulesHtml}`;
}
/* ---------- savings goals ---------- */
const GOAL_IDEAS = [['Emergency fund', 500], ['Car repair', ''], ['Vacation', ''], ['New phone', ''], ['Moving out', '']];
const goalDeposits = id => live(data.deposits).filter(d => d.goalId === id).sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt || 0) - (a.updatedAt || 0));
const goalSaved = id => cents(sum(goalDeposits(id), d => +d.amount || 0));
const goalList = () => live(data.goals).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
function goalMoney() { // this paycheck's savings: planned (without debt payoff), already put toward goals, and still to put away
  const j = budJob(); if (!j || !schedKnown(j)) return null;
  const p = budgetPlan(j, 'cur'); if (!p.hasCur) return null;
  const plan = cents(sum(p.rows.filter(r => r.kind === 'save' && r.id !== 'rule-debt'), r => r.amount)), ids = new Set(goalList().map(g => g.id));
  const done = cents(sum(live(data.deposits).filter(d => ids.has(d.goalId) && !d.start && !d.left && d.date >= p.c.start), d => +d.amount || 0));
  return { plan, done, left: cents(Math.max(0, plan - Math.max(0, done))) };
}
function goalHint(g, left, m) {
  const j = budJob();
  if (left <= 0) return 'Reached. Nice work!';
  const days = g.by ? daysUntil(g.by) : 0;
  if (g.by && days < 0) return `${money(left)} to go. The date you picked, ${fmtDate(g.by)}, has passed`;
  if (g.by && j) { const n = Math.max(1, Math.floor(days / (365 / PAYF[payF(j)].n))); return `${money(left)} to go · about ${money(Math.ceil(left / n * 100) / 100)} from each paycheck to make it by ${shortDate(g.by)}`; }
  if (m && m.plan > 0) { const n = Math.ceil(left / m.plan); return `${money(left)} to go · about ${n} paycheck${n === 1 ? '' : 's'} if all your savings go here`; }
  return `${money(left)} to go`;
}
function goalsHtml() {
  const gs = goalList(), m = goalMoney(), have = new Set(gs.map(g => g.name.toLowerCase()));
  return `<h2>Savings goals</h2>
  ${gs.length && m && m.plan > 0 ? `<p class="note">${m.left > 0 ? `This paycheck sets aside ${money(m.plan)}. ${m.done > 0 ? `You've put ${money(m.done)} toward goals, so ` : ''}<b>${money(m.left)}</b> is still to put away.` : `All ${money(m.plan)} of this paycheck's savings is put away.`}</p>` : ''}
  ${gs.length ? `<ul class="list">${gs.map(g => {
    const got = goalSaved(g.id), t = +g.target || 0, left = cents(t - got), pc = t > 0 ? Math.max(0, Math.min(100, got / t * 100)) : 0;
    return `<li class="item goal" data-act="goal-edit" data-id="${esc(g.id)}" role="button" tabindex="0">
      <div class="grow"><b>${esc(g.name)}</b><small>${goalHint(g, left, m)}</small></div>
      <span class="amt">${money(got)}<small>of ${money(t)}</small></span>
      <div class="gbar" role="progressbar" aria-label="${esc(g.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(pc)}"><span style="width:${pc}%"></span></div>
      <button type="button" class="btn small" data-act="goal-money" data-id="${esc(g.id)}">Add or take out money</button></li>`;
  }).join('')}</ul>` : '<p class="empty">Pick something to save for. Each goal keeps a running total, so you can see how close you are.</p>'}
  <div class="chips" aria-label="Goal ideas">${GOAL_IDEAS.map((g, i) => have.has(g[0].toLowerCase()) ? '' : `<button type="button" data-act="goal-idea" data-i="${i}">+ ${g[0]}</button>`).join('')}</div>
  <div class="row-btns"><button type="button" class="btn" data-act="goal-add">Add a goal</button></div>`;
}
let editGoalId = null, moneyGoalId = null;
function openGoal(id, preset) {
  const g = id ? data.goals.find(x => x.id === id) : null, p = g || preset || {};
  editGoalId = g ? g.id : null;
  $('goalTitle').textContent = g ? 'Edit goal' : 'Add a goal';
  $('gName').value = p.name || ''; $('gTarget').value = p.target ?? ''; $('gBy').value = p.by || ''; $('gStart').value = '';
  $('gStartRow').hidden = !!g; $('gDelete').hidden = !g;
  goalHistory(); $('goalDlg').showModal();
  if (!g) setTimeout(() => $(p.name ? 'gTarget' : 'gName').focus(), 50);
}
function goalHistory() {
  const l = editGoalId ? goalDeposits(editGoalId) : [];
  $('gHistory').innerHTML = l.length ? `<h3 class="sub">History</h3><ul class="blines">${l.slice(0, 12).map(d => `<li class="bline"><div><b>${money(+d.amount || 0)}</b><small>${fmtDate(d.date)}${d.start ? ' · already saved' : d.left ? ' · left over from a paycheck' : d.amount < 0 ? ' · took out' : ''}</small></div>
    <button type="button" class="btn danger" data-act="dep-del" data-id="${esc(d.id)}" aria-label="Remove ${money(+d.amount || 0)} from ${esc(fmtDate(d.date))}">Remove</button></li>`).join('')}</ul>` : '';
}
function addDeposit(goalId, amount, date, start) {
  const d = { id: uid(), goalId, date, amount: cents(amount), ...(start ? { start: true } : {}), updatedAt: Date.now() };
  data.deposits.push(d); return d;
}
$('goalForm').addEventListener('submit', e => {
  if (!e.submitter || e.submitter.value !== 'save') return;
  const msg = !$('gName').value.trim() ? 'Give the goal a name.' : !(+$('gTarget').value > 0) ? 'Enter how much you want to save.' : '';
  $('gMsg').textContent = msg; if (msg) e.preventDefault();
});
$('goalDlg').addEventListener('close', () => {
  const v = $('goalDlg').returnValue; $('goalDlg').returnValue = ''; $('gMsg').textContent = '';
  if (v === 'save') {
    const old = editGoalId ? data.goals.find(x => x.id === editGoalId) : null;
    const g = { ...(old || { id: uid(), createdAt: Date.now() }), name: $('gName').value.trim(), target: cents(+$('gTarget').value), by: $('gBy').value, updatedAt: Date.now() };
    const i = data.goals.findIndex(x => x.id === g.id);
    if (i >= 0) data.goals[i] = g; else data.goals.push(g);
    if (!old && +$('gStart').value > 0) addDeposit(g.id, +$('gStart').value, today(), true);
    commit();
  } else if (v === 'delete' && editGoalId) {
    const g = data.goals.find(x => x.id === editGoalId);
    Object.assign(g, { deleted: true, updatedAt: Date.now() }); commit();
    toast(`${g.name} deleted`, () => { Object.assign(g, { deleted: false, updatedAt: Date.now() }); commit(); });
  } else render(); // history entries may have been removed
});
function openGoalMoney(id) {
  const g = data.goals.find(x => x.id === id); if (!g) return;
  moneyGoalId = id;
  const m = goalMoney(), got = goalSaved(id), left = Math.max(0, cents((+g.target || 0) - got));
  $('gmTitle').textContent = g.name;
  $('gmHint').textContent = `${money(got)} saved so far. Move the money in your bank's app too: this only keeps track.`;
  $('gmKind').value = 'in'; $('gmDate').value = today(); $('gmMsg').textContent = '';
  $('gmAmount').value = m && m.left > 0 && left > 0 ? Math.min(m.left, left).toFixed(2) : '';
  $('goalMoneyDlg').showModal(); setTimeout(() => $('gmAmount').select(), 50);
}
$('goalMoneyForm').addEventListener('submit', e => {
  if (!e.submitter || e.submitter.value !== 'save') return;
  const v = +$('gmAmount').value || 0, got = goalSaved(moneyGoalId);
  const msg = v <= 0 ? 'Enter an amount above 0.' : !$('gmDate').value ? 'Pick a date.' : $('gmKind').value === 'out' && v > got ? `You only have ${money(got)} in this goal.` : '';
  $('gmMsg').textContent = msg; if (msg) e.preventDefault();
});
$('goalMoneyDlg').addEventListener('close', () => {
  const v = $('goalMoneyDlg').returnValue; $('goalMoneyDlg').returnValue = '';
  const g = data.goals.find(x => x.id === moneyGoalId); if (v !== 'save' || !g) return;
  const out = $('gmKind').value === 'out', before = goalSaved(g.id), d = addDeposit(g.id, (out ? -1 : 1) * +$('gmAmount').value, $('gmDate').value), now = goalSaved(g.id);
  commit(); if (!out && before < g.target && now >= g.target) cashRain();
  toast(!out && before < g.target && now >= g.target ? `You reached your ${g.name} goal!` : `${g.name}: ${money(now)} saved`, () => { Object.assign(d, { deleted: true, updatedAt: Date.now() }); commit(); });
});

/* budget rule dialog */
let editRuleId = null;
function openRule(id) {
  const r = BUD().rules.find(x => x.id === id); editRuleId = r ? r.id : null;
  $('ruleTitle').textContent = r ? 'Edit rule' : 'Add a rule';
  $('rName').value = r ? r.name : ''; $('rKind').value = r ? r.kind : 'save'; $('rHow').value = r ? r.how : 'pay'; $('rValue').value = r ? r.value : '';
  $('rDelete').hidden = !r; $('rMsg').textContent = '';
  $('ruleDlg').showModal();
  setTimeout(() => $(r ? 'rValue' : 'rName').focus(), 50);
}
$('ruleForm').addEventListener('submit', e => {
  if (!e.submitter || e.submitter.value !== 'save') return;
  let msg = ''; const v = +$('rValue').value || 0;
  if (!$('rName').value.trim()) msg = 'Give the rule a name.';
  else if (v <= 0) msg = 'Enter an amount above 0.';
  else if ($('rHow').value !== 'fixed') {
    const room = cents(100 - sum(BUD().rules.filter(r => r.how === $('rHow').value && r.id !== editRuleId), r => +r.value || 0));
    if (v > room) msg = `Percentages can't add up to more than 100%. ${room > 0 ? `You have ${room}% left to give.` : 'Lower another rule first.'}`;
  }
  if (msg) { e.preventDefault(); $('rMsg').textContent = msg; }
});
$('ruleDlg').addEventListener('close', () => {
  const v = $('ruleDlg').returnValue; $('ruleDlg').returnValue = '';
  const rules = BUD().rules, i = rules.findIndex(r => r.id === editRuleId);
  if (v === 'save') {
    const rec = { id: editRuleId || uid(), name: $('rName').value.trim(), kind: $('rKind').value, how: $('rHow').value, value: cents(+$('rValue').value || 0) };
    if (i >= 0 && rules[i].covers && rec.kind === 'spend' && rec.how !== 'pct') rec.covers = rules[i].covers;
    if (i >= 0) rules[i] = rec; else rules.push(rec);
    touchSettings(); render();
  } else if (v === 'delete' && i >= 0) {
    const [old] = rules.splice(i, 1); touchSettings(); render();
    toast(`${old.name} deleted`, () => { BUD().rules.splice(i, 0, old); touchSettings(); render(); });
  }
});

function taxTable() {
  const G = annualGross();
  if (G <= 0) return '<p class="note">Add a job with an hourly rate and hours per week to see your tax estimate.</p>';
  const lines = taxLines(G, annualHours()), total = sum(lines, l => l[1]), m = 12;
  const more = sum(taxLines(G, annualHours(), true), l => l[1]) - total; // taken out of paychecks beyond the year's tax
  return `<p>On about ${money(G / m)} a month before tax (${money(G)} a year), ${more > 1 ? 'your tax for the year leaves' : 'you\'d take home'} about <b class="inc">${money((G - total) / m)}</b> a month.</p>
    ${more > 1 ? `<p>Your paychecks add up to about <b>${money((G - total - more) / m)}</b> a month. Jobs usually take out about ${money(more / m)} a month more Oregon tax than you owe, and you normally get it back when you file your Oregon return.</p>` : ''}
    <table class="tax"><thead><tr><th>Tax</th><th>Per month</th><th>Per year</th></tr></thead><tbody>
    ${lines.map(([n, v]) => `<tr><td>${n}</td><td>${money(v / m)}</td><td>${money(v)}</td></tr>`).join('')}
    <tr class="tot"><td>Total, ${(total / G * 100).toFixed(1)}% of pay</td><td>${money(total / m)}</td><td>${money(total)}</td></tr></tbody></table>
    <p class="note">An estimate for a single filer using 2026 rates and the standard deduction, based on your jobs' usual hours. ${S().taxMode === 'or' ? 'Paycheck estimates assume 0 allowances on your Oregon OR-W-4. ' : ''}Your real withholding depends on your W-4${S().taxMode === 'or' ? ' and OR-W-4' : ''}, and your refund or bill is settled when you file. Not tax advice.</p>`;
}
/* ---------- history: finished things older than a set age, grouped by year, month and week ----------
   This only changes where things are shown. The records stay where they are, so totals and estimates don't change. */
const HIST_AGES = { 7: '1 week', 14: '2 weeks', 30: '30 days', 90: '90 days' };
const HIST_BTN = '<div class="row-btns"><button type="button" class="btn ghost wide" data-tab="history">See History</button></div>';
const histDays = () => HIST_AGES[S().historyDays] ? +S().historyDays : 7;
const histAge = () => HIST_AGES[histDays()].replace(/^1 /, 'a ');
const histCut = () => ymd(addDays(new Date(), -histDays())); // days before this one are history
function histItems() {
  const cut = histCut(), out = [], add = (kind, date, x) => { if (date && date < cut) out.push({ kind, date, ...x }); };
  for (const s of live(data.shifts)) if (hasActual(s)) add('shift', s.date, { s });
  for (const p of live(data.paychecks)) add('check', p.date, { p, amount: +p.amount || 0 });
  for (const b of data.bills) for (const h of b.history || []) add('bill', h.date, { b, h, amount: +h.amount || 0 }); // deleted bills too: that money was still paid
  for (const d of live(data.deposits)) add('save', d.date, { d, amount: +d.amount || 0, g: data.goals.find(g => g.id === d.goalId) });
  return out.sort((x, y) => y.date.localeCompare(x.date));
}
function histTotals(l) {
  const of = k => l.filter(x => x.kind === k), sh = of('shift').map(x => x.s);
  return { hours: sum(sh, shiftHours), gross: sum(sh, shiftPay), shifts: sh.length, paid: sum(of('check'), x => x.amount), bills: sum(of('bill'), x => x.amount),
    saved: cents(sum(of('save').filter(x => !x.d.start), x => x.amount)) }; // money saved before the goal was added isn't a move
}
function histLine(t) {
  return [t.shifts && `${t.shifts} shift${t.shifts === 1 ? '' : 's'} worked, ${fmtH(t.hours)}`, t.paid && `${money(t.paid)} received`, t.bills && `${money(t.bills)} in bills`, t.saved && (t.saved > 0 ? `${money(t.saved)} saved` : `${money(-t.saved)} taken from savings`)].filter(Boolean).join(' · ') || 'Savings you already had';
}
const histSum = t => `<div class="histsum"><div class="four"><div><span>Shifts worked</span><b>${t.shifts}</b></div><div><span>Received</span><b class="inc">${money(t.paid)}</b></div><div><span>Bills paid</span><b>${money(t.bills)}</b></div><div><span>Saved</span><b>${money(t.saved)}</b></div></div>
    ${t.shifts ? `<p>${fmtHD(t.hours)} worked · ${money(t.gross)} earned before tax</p>` : ''}</div>`;
function histRow(x) {
  const row = (act, id, name, sub, amt) => `<li class="item${act ? '' : ' plain'}"${act ? ` data-act="${act}" data-id="${esc(id)}" role="button" tabindex="0"` : ''}><div class="grow"><b>${esc(name)}</b><small>${fmtDate(x.date)} · ${sub}</small></div><span class="amt">${amt}</span></li>`;
  if (x.kind === 'shift') return row('edit-shift', x.s.id, jobName(x.s.jobId) || 'Shift', `Shift${schedLabel(x.s) ? ' ' + schedLabel(x.s) : ''}`, `${fmtH(shiftHours(x.s))}<small>${money(shiftPay(x.s))} earned</small>`);
  if (x.kind === 'check') return row(jobName(x.p.jobId) ? 'pay-edit' : '', x.p.id, jobName(x.p.jobId) || 'Paycheck', `Paycheck${x.p.a && x.p.b ? ` for ${rangeText(x.p)}` : ''}`, `<span class="inc">+${money(x.amount)}</span>`);
  if (x.kind === 'bill') return row(x.b.deleted ? '' : 'edit-bill', x.b.id, x.b.name, `${x.b.type === 'subscription' ? 'Subscription' : 'Bill'} paid${x.h.due && x.h.due !== x.date ? `, due ${shortDate(x.h.due)}` : ''}`, money(-x.amount));
  return row(x.g && !x.g.deleted ? 'goal-edit' : '', x.d.goalId, x.g ? x.g.name : 'Savings', x.d.start ? 'Already saved' : x.d.left ? 'Left over, put into savings' : x.amount < 0 ? 'Took out of savings' : 'Put into savings', money(Math.abs(x.amount)));
}
function histGroups(l, key) { // [[key, items]], keeping the newest first
  const m = new Map();
  for (const x of l) { const k = key(x.date); if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); }
  return [...m];
}
function histWeekLabel(k, month) { // a week that crosses into another month shows only its days in this one, so month totals add up
  const p = parse(month + '-01'), mEnd = ymd(new Date(p.getFullYear(), p.getMonth() + 1, 0)), last = ymd(addDays(parse(histCut()), -1));
  const a = k < month + '-01' ? month + '-01' : k, b = [ymd(addDays(parse(k), 6)), mEnd, last].sort()[0];
  return a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`;
}
let histTop = '';
function renderHistory() {
  const all = histItems(), cut = histCut(), last = ymd(addDays(parse(cut), -1)), wk = d => ymd(weekOf(parse(d)));
  if (all.length) { // start with the newest year, month and week open
    const d = all[0].date, top = `${d.slice(0, 7)}/${wk(d)}`;
    if (top !== histTop) { histTop = top; for (const k of [d.slice(0, 4), d.slice(0, 7), top]) openSecs.add('h-' + k); }
  }
  const noHours = live(data.shifts).filter(s => !hasActual(s) && s.date < cut).length, owed = live(data.bills).filter(b => b.next < cut).length;
  const checks = sum(jobs(), j => pastRows(j).filter(r => !r.pd && lateDay(j, r.c) < cut).length), n = (k, one, many) => k ? `${k} ${k === 1 ? one : many}` : '';
  const open = [n(noHours, 'shift without actual hours', 'shifts without actual hours'), n(checks, 'check you haven\'t confirmed', 'checks you haven\'t confirmed'), n(owed, 'unpaid bill', 'unpaid bills')].filter(Boolean).join(', ');
  const so = k => last.startsWith(k) ? `Through ${shortDate(last)}` : '';
  $('tab-history').innerHTML = `<div class="histhead"><h2>History</h2><button type="button" class="btn small ghost" data-act="hist-set">Change time</button></div>
  <p class="note">Finished things from more than ${histAge()} ago. Tap one to see or fix it.</p>
  ${yearCard()}
  ${open ? `<p class="empty need-box">Still open, so not in here yet: ${open}.</p>` : ''}
  ${all.length ? histGroups(all, d => d.slice(0, 4)).map(([y, yl]) => `<div class="hyear">${fold('h-' + y, y, so(y), `${histSum(histTotals(yl))}
    ${histGroups(yl, d => d.slice(0, 7)).map(([m, ml]) => fold('h-' + m, fmtDate(m + '-01', { month: 'long' }), histLine(histTotals(ml)) + (so(m) && ` · ${so(m)}`),
      histGroups(ml, wk).map(([w, wl]) => fold(`h-${m}/${w}`, histWeekLabel(w, m), histLine(histTotals(wl)), `<ul class="list">${wl.map(histRow).join('')}</ul>`)).join(''))).join('')}`)}</div>`).join('')
    : `<p class="empty">Nothing here yet. Shifts, paychecks, paid bills and savings show up once they're more than ${histAge()} old.</p>`}`;
}

/* ---------- jobs tab: one title tab per job, then that job's page ---------- */
function jobShifts(j) {
  const only = jobs().length === 1;
  return live(data.shifts).filter(s => s.jobId === j.id || (only && !jobs().some(x => x.id === s.jobId)));
}
function renderJobs() {
  const js = jobs();
  if (!js.length) {
    $('tab-jobs').innerHTML = `<h2>Jobs</h2><p class="empty">No jobs yet. Add your first job to start tracking its schedule and pay.</p>
      <div class="row-btns"><button type="button" class="btn" data-act="job-add">Add a job</button></div>`;
    return;
  }
  const j = J(), all = jobShifts(j).sort(byTime), t = today();
  const ws = weekOf(new Date()), wk = all.filter(s => s.date >= ymd(ws) && s.date <= ymd(addDays(ws, 6)));
  const mStart = t.slice(0, 8) + '01', mEnd = ymd(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0));
  const mo = all.filter(s => s.date >= mStart && s.date <= mEnd);
  const worked = all.filter(hasActual), yr = worked.filter(s => s.date.slice(0, 4) === t.slice(0, 4));
  const upcoming = all.filter(s => s.date >= t).slice(0, 7);
  const cut = histCut(), per = schedKnown(j) ? periodFor(j, t)[0] : cut, since = per < cut ? per : cut; // shifts in a pay period still being worked stay listed too
  const recent = worked.filter(s => s.date <= t && s.date >= since).reverse();
  const missing = all.filter(needsActual).reverse();
  const wh = sum(worked, shiftHours);
  const row = (s, right) => `<li class="item" data-act="edit-shift" data-id="${esc(s.id)}" role="button" tabindex="0">
      <div class="grow"><b>${fmtDate(s.date)}</b><small>${schedLabel(s) ? schedLabel(s) + ' · ' : ''}${right}</small></div>
      <span class="amt inc">${money(shiftPay(s))}</span>${canQuickLog(s) ? actualBox(s) : ''}</li>`;
  $('tab-jobs').innerHTML = `
  <div class="jobtabs" role="tablist">${js.map(x => `<button type="button" role="tab" class="${x.id === j.id ? 'on' : ''}" data-act="job-view" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join('')}
    <button type="button" class="addjob" data-act="job-add">+ Add job</button></div>
  <div class="jobhead">
    <h2>${esc(j.name)}</h2>
    <p>${money(+j.rate || 0)} an hour · usual week ${fmtH(+j.weeklyHours || 0)} (${money((+j.rate || 0) * (+j.weeklyHours || 0))})</p>
    <div class="row-btns">
      <button type="button" class="btn" data-act="add-shift">Add shift</button>
      <button type="button" class="btn ghost" data-act="job-fill">Fill usual week</button>
      <button type="button" class="btn ghost" data-act="job-edit">Edit job</button>
    </div>
  </div>
  <div class="stats">
    <div class="stat"><span>This week</span><b>${fmtH(sum(wk, shiftHours))}</b><small>${dec(sum(wk, shiftHours))} h · ${money(sum(wk, shiftPay))}</small></div>
    <div class="stat"><span>This month</span><b>${fmtH(sum(mo, shiftHours))}</b><small>${dec(sum(mo, shiftHours))} h · ${money(sum(mo, shiftPay))}</small></div>
    <div class="stat"><span>Total worked</span><b>${fmtH(wh)}</b><small>${dec(wh)} h · ${money(sum(worked, shiftPay))} earned</small></div>
  </div>
  ${missing.length ? `<h2>Add your hours</h2><ul class="list">${missing.map(s => row(s, '<span class="due-soon">How long did you work?</span>')).join('')}</ul>` : ''}
  <h2>Paychecks</h2>
  ${payCards(j)}
  <p class="note">≈ means an estimate. Your real check may be a little different.</p>
  ${pastChecks(j)}
  <h2>Schedule</h2>
  ${upcoming.length ? `<ul class="list">${upcoming.map(s => row(s, hasActual(s) ? `${fmtH(shiftHours(s))} worked` : `${fmtH(shiftHours(s))} scheduled`)).join('')}</ul>`
    : `<p class="empty">Nothing scheduled yet. Tap <b>Fill usual week</b> or <b>Add shift</b>.</p>`}
  ${fold('recent', 'Recently worked', recent.length ? `Your last ${recent.length === 1 ? 'shift' : recent.length + ' shifts'}` : worked.length ? 'Nothing lately' : 'Nothing yet', recent.length ? `<ul class="list">${recent.map(s => row(s, `<b>${fmtHD(shiftHours(s))} worked</b>`)).join('')}</ul>`
    : `<p class="empty">${worked.length ? 'Nothing lately. Older shifts are in History.' : 'No actual hours logged yet. After a shift, tap it and enter the hours you worked.'}</p>`)}
  ${fold('totals', 'More totals', 'Shifts, average length and this year', `<div class="stats">
    <div class="stat"><span>Shifts worked</span><b>${worked.length}</b><small>all time</small></div>
    <div class="stat"><span>Average shift</span><b>${worked.length ? fmtH(wh / worked.length) : '–'}</b><small>actual time</small></div>
    <div class="stat"><span>This year</span><b>${fmtH(sum(yr, shiftHours))}</b><small>${money(sum(yr, shiftPay))}${taxOn() || jobChecks(j).length ? `, ~${money(yearTakeHome(j, yr))} take-home` : ''}</small></div>
  </div>`)}
  ${HIST_BTN}`;
}

function renderSettings() {
  const s = S(), j = J(), tpl = j ? j.template || [] : [];
  const tplHours = j ? sum(tpl, r => paidSpan(j, r.start, r.end) / 60) : 0;
  $('tab-settings').innerHTML = `
  <h2>Jobs</h2>
  ${jobs().length ? `<ul class="list">${jobs().map(x => `<li class="item" data-act="job-use" data-id="${esc(x.id)}" role="button" tabindex="0">
      <div class="grow"><b>${esc(x.name)}${j && x.id === j.id ? '<span class="badge">Selected</span>' : ''}</b>
      <small>${money(+x.rate || 0)}/h · ${fmtH(+x.weeklyHours || 0)} a week</small></div>
      <span class="amt inc">${money((+x.rate || 0) * (+x.weeklyHours || 0))}<small>/week</small></span></li>`).join('')}</ul>`
    : '<p class="empty">No jobs yet. Add one to start tracking shifts and pay.</p>'}
  <div class="row-btns"><button type="button" class="btn" data-act="job-add">Add a job</button></div>
  ${j ? fold('job', `Edit ${esc(j.name)}`, 'Name, rate, payday and usual week', `
    <label>Workplace <input id="setJob" value="${esc(j.name)}"></label>
    <div class="two">
      <label>Hourly rate ($) <input id="setRate" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(j.rate)}"></label>
      <label>Hours per week <input id="setHours" type="number" step="0.5" min="0" inputmode="decimal" value="${esc(j.weeklyHours)}"></label>
    </div>
    <p class="note">A new rate applies to new shifts. Shifts you already added keep the rate they were saved with.</p>
    <label>Unpaid 30-minute break <select id="setBreak">${Object.entries(BREAKS).map(([k, l]) => `<option value="${k}"${j.breakRule === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="note">The break comes out of scheduled hours and estimated pay. In Oregon, a 30-minute meal break is required from 6 hours, and it's unpaid only if you're off all duties. The 10-minute rest breaks are paid. Actual hours you type are never changed, so enter them without the break, the way a timecard shows paid time.</p>
    <h3 class="sub">Pay schedule</h3>
    <label>How often you're paid <select id="setPayFreq">${Object.entries(PAYF).map(([k, f]) => `<option value="${k}"${payF(j) === k ? ' selected' : ''}>${f.label}</option>`).join('')}</select></label>
    ${payF(j) === 'weekly' || payF(j) === 'biweekly' ? `<label>Last day of a recent pay period <input id="setPeriodEnd" type="date" value="${esc(j.periodEnd || '')}"></label>` : ''}
    <label>Payday is how many days after the period ends? <input id="setPayLag" type="number" min="0" max="31" step="1" inputmode="numeric" value="${esc(j.payLag ?? 5)}"></label>
    <div class="two">
      <label>Payday can come up to how many days early? <input id="setPayEarly" type="number" min="0" max="6" step="1" inputmode="numeric" value="${esc(j.payEarly || 0)}"></label>
      <label>…or how many days late? <input id="setPayLate" type="number" min="0" max="6" step="1" inputmode="numeric" value="${esc(j.payLate || 0)}"></label>
    </div>
    <p class="note">If your check can land on any of a few days (say Monday to Wednesday), set these so the app shows a payday range. A check isn't marked "not confirmed yet" until the whole range has passed, and getting paid early or late doesn't move your later paydays.</p>
    <p class="note">Your pay stub shows the pay period dates and the pay date. ${j.periodEnd || !(payF(j) === 'weekly' || payF(j) === 'biweekly') ? `Your next payday: <b>${(() => { const c = upcomingChecks(j).find(c => c && !paidFor(j, c)) || upcomingChecks(j)[0], [x, y] = payRange(j, c.pay); return x === y ? fmtDate(x) : fmtDate(x) + ' – ' + fmtDate(y); })()}</b>.` : 'Not set yet. It sets itself when you confirm your first paycheck (press <b>I got paid</b> on Home), or type the last day of a pay period from a pay stub here.'}</p>
    <h3 class="sub">Usual week</h3>
    <p class="note">"Fill usual week" adds these scheduled shifts for ${esc(j.name)}: ${fmtH(tplHours)} a week${tpl.some(r => breakFor(j, spanMin(r.start, r.end))) ? ', not counting unpaid breaks' : ''}. You add the actual hours each day after you work.</p>
    <div id="tplRows">${tpl.map((r, i) => `<div class="trow">
      <label>Day <select data-tpl="${i}" data-k="day">${DAYS.map((d, k) => `<option value="${k}"${+r.day === k ? ' selected' : ''}>${d}</option>`).join('')}</select></label>
      <label>Start <input type="time" data-tpl="${i}" data-k="start" value="${esc(r.start)}"></label>
      <label>End <input type="time" data-tpl="${i}" data-k="end" value="${esc(r.end)}"></label>
      <button type="button" data-act="tpl-del" data-i="${i}" aria-label="Remove">×</button></div>`).join('')}</div>
    <div class="row-btns"><button type="button" class="btn ghost small" data-act="tpl-add">Add a day</button>
      <button type="button" class="btn danger" data-act="job-del">Delete this job</button></div>`) : ''}
  <h2>Look</h2>
  <div class="seg" style="margin-top:0">${Object.entries(THEMES).map(([k, l]) => `<button type="button" class="${theme === k ? 'on' : ''}" aria-pressed="${theme === k}" data-act="theme" data-v="${k}">${l}</button>`).join('')}</div>
  <p class="note">Automatic follows your phone or computer.</p>
  <h2>App</h2>

  ${fold('taxes', 'Taxes', esc(TAX_MODES[s.taxMode] || ''), `
    <label>How to handle taxes <select id="setTaxMode">${Object.entries(TAX_MODES).map(([k, l]) => `<option value="${k}"${s.taxMode === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    ${s.taxMode === 'flat' ? `<label>Percent taken out of each paycheck <input id="setTax" type="number" step="0.5" min="0" max="60" inputmode="decimal" value="${esc(s.taxPct)}"></label>
      <p class="note">Tip: divide the total taxes on a recent pay stub by its gross pay.</p>` : ''}
    ${s.taxMode === 'or' || s.taxMode === 'fed' ? taxTable() : ''}
  `)}
  ${fold('bank', 'Safe to spend', bankOn() ? 'On' : 'Off', `
    <p>Type in your bank balance now and then, and the app shows how much you can spend after upcoming bills and savings. It never asks for an account number or a bank login.</p>
    <div class="row-btns">${bankBtn(bankOn() ? 'Update or turn off' : 'Set up')}</div>
  `)}
  ${fold('calendar', 'Calendar', `Week starts on ${DAYS_LONG[+s.weekStart] || 'Sunday'}`, `
    <label>Week starts on <select id="setWeek">${DAYS_LONG.map((d, i) => `<option value="${i}"${+s.weekStart === i ? ' selected' : ''}>${d}</option>`).join('')}</select></label>
  `)}
  ${fold('history', 'History', `Things move there after ${histAge()}`, `
    <label>Move things to History after <select id="setHist">${Object.entries(HIST_AGES).map(([k, l]) => `<option value="${k}"${histDays() === +k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="note">Nothing is deleted, and your totals stay the same. Unpaid bills, checks you haven't confirmed and shifts without actual hours stay on the main pages.</p>
  `)}
  ${fold('sync', 'Sync between phone and computer', demo ? 'Paused in demo mode' : sync.token ? 'On' : 'Off', `
    ${demo ? '<p class="note">Sync is paused in the demo. Exit the demo to change it.</p>' : sync.token ? `
      <p>Connected. Your data is saved to a private GitHub Gist and stays in step on every device you connect.</p>
      <p class="status" id="syncStatus">${esc(syncStatusText())}</p>
      <div class="row-btns"><button type="button" class="btn" data-act="sync-now">Sync now</button><button type="button" class="btn ghost" data-act="sync-off">Disconnect this device</button></div>
      ${sync.remoteSalt && !lockMeta ? '<p class="note">Forgot the passcode for your synced copy? <button type="button" class="btn danger" data-act="sync-replace">Replace it with this device\'s data</button></p>' : ''}`
    : `
      <p>Sync keeps your shifts and bills the same on your phone and computer. It saves them in a private (secret) Gist on your GitHub account.</p>
      <p class="note">1. <a href="https://github.com/settings/tokens/new?scopes=gist&description=Paycheck%20Tracker" target="_blank" rel="noopener">Create a GitHub token</a> with only the <b>gist</b> box ticked (set "Expiration" to what you like).<br>
      2. Paste it below and press Connect. Do the same on your other device with the same token.<br>
      The token is kept only in this browser.</p>
      <label>GitHub token <input id="tokenIn" type="password" autocomplete="off" spellcheck="false" placeholder="ghp_..."></label>
      <div class="row-btns"><button type="button" class="btn" data-act="sync-on">Connect</button></div>
      <p class="status" id="syncStatus">${esc(syncMsg)}</p>`}
  `)}
  ${fold('lock', 'Sign-in and demo', demo ? 'You are in the demo' : lockMeta ? (remembered ? 'Passcode is on · this device is remembered' : 'Passcode is on') : 'Passcode is off', `${lockPanel()}
    <h3 class="sub">Demo</h3>
    <p>${demo ? 'Everything here is made up. Your real data is untouched.' : `Look around with made-up jobs, shifts and bills. Your real data is kept aside.${lockMeta ? ' You can also open it from the lock screen.' : ''}`}</p>
    <div class="row-btns">${demo ? '<button type="button" class="btn" data-act="demo-off">Exit demo</button><button type="button" class="btn ghost" data-act="demo-reset">Reset demo data</button>' : '<button type="button" class="btn ghost" data-act="demo-on">Try the demo</button>'}</div>`)}
  ${fold('backup', 'Backup', S().backup && S().backup.at && !demo ? `Last downloaded ${shortDate(S().backup.at)}` : 'Download, restore or erase your data', `
    <div class="row-btns">
      <button type="button" class="btn ghost" data-act="export">Download backup</button>
      <label class="btn ghost" style="margin:0;color:var(--ink)">Restore from backup<input type="file" id="importIn" accept="application/json,.json" hidden></label>
      <button type="button" class="btn danger" data-act="reset">Erase all data on this device</button>
    </div>
    <p class="note">Home reminds you once a month. <b>The file isn't encrypted</b>, even with a passcode on, so keep it somewhere private.</p>
    <p class="note">Restoring merges the backup with what is already here.</p>
  `)}
`;
}

/* ---------- dialogs ---------- */
let editShiftId = null, editBillId = null;

function openShift(id, date) {
  const s = id ? data.shifts.find(x => x.id === id) : null;
  editShiftId = s ? s.id : null;
  const job = s ? (jobs().find(x => x.id === s.jobId) || null) : J();
  $('sJob').innerHTML = jobs().map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('') + (s && s.jobId && !job ? '<option value="">(deleted job)</option>' : '');
  $('sJob').value = job ? job.id : '';
  $('sJobRow').hidden = jobs().length < 2 && !(s && s.jobId && !job);
  if (!s && !date) { // no day picked: start the day after this job's latest shift
    const last = (job ? jobShifts(job) : live(data.shifts)).reduce((m, x) => x.date > m ? x.date : m, '');
    date = last ? ymd(addDays(parse(last), 1)) : today();
  }
  const tplDay = date && job ? (job.template || []).find(r => +r.day === parse(date).getDay()) : null;
  $('shiftTitle').textContent = s ? (needsActual(s) ? 'Add actual hours' : 'Edit shift') : 'Add shift';
  $('sDate').value = s ? s.date : (date || today());
  $('sStart').value = s ? (s.start || '') : (tplDay ? tplDay.start : '');
  $('sEnd').value = s ? (s.end || '') : (tplDay ? tplDay.end : '');
  const act = s && hasActual(s) ? +s.minutes : null;
  $('sHrs').value = act === null ? '' : Math.floor(act / 60); $('sMin').value = act === null ? '' : act % 60;
  dlgRate = s ? rateOf(s) : (job ? +job.rate || 0 : 0); // rate comes from the job (Settings); an edited shift keeps its own
  $('sNote').value = s ? (s.note || '') : '';
  $('sDelete').hidden = !s;
  shiftCalc();
  $('shiftDlg').showModal();
  if (s && needsActual(s)) setTimeout(() => $('sHrs').focus(), 50);
}
const dlgActual = () => ($('sHrs').value === '' && $('sMin').value === '') ? null : dlgMinutes();
let dlgRate = 0;
const dlgJob = () => jobs().find(x => x.id === $('sJob').value) || null;
const dlgMinutes = () => Math.max(0, Math.round((+$('sHrs').value || 0) * 60 + (+$('sMin').value || 0))); // hours may be decimal (7.70)
const dlgSched = () => ({ jobId: $('sJob').value, start: $('sStart').value, end: $('sEnd').value });
function shiftCalc() {
  const s = { ...dlgSched(), minutes: dlgActual(), rate: dlgRate };
  const span = spanMin(s.start, s.end), sm = schedMin(s), long = span > 16 * 60 || (hasActual(s) && s.minutes > 16 * 60);
  $('sCalc').classList.toggle('warn', long);
  if (long) { $('sCalc').textContent = `That's ${fmtH(Math.max(span, hasActual(s) ? s.minutes : 0) / 60)}, which is a very long shift. Check AM and PM. An overnight shift is fine: put the end time on the next morning, for example 10 PM to 6:30 AM.`; return; }
  const brk = span > sm ? ` after ${span - sm}m of unpaid break` : '';
  $('sCalc').textContent = hasActual(s)
    ? `${fmtHD(shiftHours(s))} worked · ${money(shiftPay(s))}${sm ? ` · scheduled ${fmtH(sm / 60)}${brk}${overnight(s) ? ', ends the next day' : ''}` : ''}`
    : sm ? `${fmtH(sm / 60)} scheduled${brk}${overnight(s) ? ', ends the next day' : ''} · est. ${money(shiftPay(s))}. Add actual hours after you work.` : 'Enter scheduled times, actual hours, or both.';
}
$('shiftDlg').addEventListener('close', () => {
  const v = $('shiftDlg').returnValue; $('shiftDlg').returnValue = '';
  if (v === 'save') {
    const rec = {
      id: editShiftId || uid(), jobId: $('sJob').value || null, date: $('sDate').value,
      start: $('sStart').value || null, end: $('sEnd').value || null, minutes: dlgActual(),
      rate: dlgRate, note: $('sNote').value.trim(), updatedAt: Date.now()
    };
    const i = data.shifts.findIndex(x => x.id === rec.id);
    if (i >= 0) data.shifts[i] = rec; else data.shifts.push(rec);
    showDay(rec.date);
    commit();
  } else if (v === 'delete' && editShiftId) {
    const s = data.shifts.find(x => x.id === editShiftId), prev = { ...s };
    Object.assign(s, { deleted: true, updatedAt: Date.now() });
    commit();
    toast('Shift deleted', () => { Object.assign(s, prev, { deleted: false, updatedAt: Date.now() }); commit(); });
  }
});

/* ---------- confirming a paycheck ---------- */
let payEdit = null; // {id?, jobId}
function openPay(o) {
  const j = jobs().find(x => x.id === o.jobId) || J(); if (!j) return;
  const pd = o.id ? live(data.paychecks).find(p => p.id === o.id) : null;
  payEdit = { id: pd ? pd.id : null, jobId: pd ? pd.jobId : j.id };
  const est = o.a && o.b ? paycheck(j, [o.a, o.b]) : unpaidSoFar(j);
  $('payTitle').textContent = pd ? 'Edit paycheck' : 'I got paid' + (jobs().length > 1 ? ' · ' + j.name : '');
  $('payHint').innerHTML = pd ? 'Change what you got, or delete it if you saved it by mistake.'
    : `Type the amount that actually reached you. The app estimated ≈ ${money(taxOn() ? est.net : est.gross)}.${schedKnown(j) ? '' : ' This is your first one, so its pay period sets your pay schedule. No pay stub handy? Leave the dates empty and the app guesses them.'}`;
  $('pAmount').value = pd ? pd.amount : '';
  $('pAmount').placeholder = (taxOn() ? est.net : est.gross).toFixed(2);
  $('pDate').value = pd ? pd.date : (o.pay && o.pay <= today() ? o.pay : today());
  $('pA').value = pd ? pd.a || '' : o.a || '';
  $('pB').value = pd ? pd.b || '' : o.b || '';
  $('pDelete').hidden = !pd;
  const stub = pd || {}, had = hasNum(stub.stubMin) || hasNum(stub.gross) || hasNum(stub.tax);
  $('pHours').value = hasNum(stub.stubMin) ? dec(stub.stubMin / 60) : ''; $('pGross').value = stub.gross ?? ''; $('pTax').value = stub.tax ?? '';
  $('pStub').open = !!(o.stub || had); payStub();
  $('payDlg').showModal();
  setTimeout(() => $(o.stub ? 'pHours' : 'pAmount').focus(), 50);
}
const stubFields = () => { // what's typed in the pay stub part; blank boxes stay out
  const m = $('pHours').value.trim() ? parseHours($('pHours').value) : null, n = id => $(id).value === '' ? null : cents(+$(id).value);
  return { stubMin: m, gross: n('pGross'), tax: n('pTax') };
};
function stubProblem() {
  const f = stubFields();
  if ($('pHours').value.trim() && !f.stubMin) return 'Type the hours like 62.30 or 62h 18m.';
  if (f.gross !== null && f.tax !== null && f.tax > f.gross) return 'Taxes can\'t be more than the pay before tax. Check the two boxes.';
  return '';
}
function payStub() { // compares while you type
  const j = payEdit && jobs().find(x => x.id === payEdit.jobId), bad = stubProblem(), r = j && !bad ? stubCheck(j, { a: $('pA').value, b: $('pB').value, ...stubFields() }) : null;
  $('pCmp').textContent = bad || (r ? (r.ok ? '✓ ' : '') + r.text : ''); $('pCmp').classList.toggle('warn', !!bad || !!(r && !r.ok));
}
for (const id of ['pHours', 'pGross', 'pTax', 'pA', 'pB']) $(id).addEventListener('input', payStub);
$('payForm').addEventListener('submit', e => {
  if (!e.submitter || e.submitter.value !== 'save') return;
  if (stubProblem()) { e.preventDefault(); $('pStub').open = true; $('pCmp').scrollIntoView({ block: 'center' }); return; }
  const a = $('pA').value, b = $('pB').value;
  if ((a && !b) || (b && !a)) { e.preventDefault(); toast('Type both pay period dates, or leave both empty'); return; }
  if (a && b && a > b) { e.preventDefault(); toast('The period start must be before its end'); return; }
  if (b && b > $('pDate').value) { e.preventDefault(); toast('The pay period should end on or before the day you got paid'); }
});
$('payDlg').addEventListener('close', () => {
  const v = $('payDlg').returnValue; $('payDlg').returnValue = '';
  if (!payEdit) return;
  const j = jobs().find(x => x.id === payEdit.jobId);
  if (v === 'save' && j) {
    const old = payEdit.id ? data.paychecks.find(p => p.id === payEdit.id) : null;
    const rec = { ...(old || { at: Date.now() }), id: payEdit.id || uid(), jobId: j.id, amount: +$('pAmount').value || 0, date: $('pDate').value, a: $('pA').value, b: $('pB').value, ...stubFields(), updatedAt: Date.now() };
    const i = data.paychecks.findIndex(p => p.id === rec.id);
    if (i >= 0) data.paychecks[i] = rec; else data.paychecks.push(rec);
    let msg = `Saved: paid ${money(rec.amount)} on ${fmtDate(rec.date)}`;
    if (!schedKnown(j) && !rec.b) { // first check, no pay stub dates: guess the period from the usual days between period end and payday
      rec.b = ymd(addDays(parse(rec.date), -(+j.payLag || 0))); rec.a = ymd(addDays(parse(rec.b), payF(j) === 'weekly' ? -6 : -13));
      msg += ` (pay period guessed: ${shortDate(rec.a)} – ${shortDate(rec.b)}, fix it in Edit job if your pay stub differs)`;
    }
    const first = jobChecks(j)[0];
    if (rec.b && (!schedKnown(j) || (first && first.id === rec.id && (payF(j) === 'weekly' || payF(j) === 'biweekly')))) { // your first check sets (or, when edited, fixes) the pay schedule
      j.periodEnd = rec.b; j.payLag = Math.max(0, Math.min(31, daysUntil(rec.date) - daysUntil(rec.b)));
      S().updatedAt = Date.now();
      msg += `. Next payday: ${fmtDate(payday(j, periodFor(j, ymd(addDays(parse(rec.b), 1)))[1]))}`;
    }
    const isNew = !payEdit.id;
    commit(); toast(msg); if (isNew) { cashRain(); askLeftover(j, rec); }
  } else if (v === 'delete' && payEdit.id) {
    const p = data.paychecks.find(x => x.id === payEdit.id), prev = { ...p };
    Object.assign(p, { deleted: true, updatedAt: Date.now() }); commit();
    toast('Paycheck deleted', () => { Object.assign(p, prev, { deleted: false, updatedAt: Date.now() }); commit(); });
  }
  payEdit = null;
});
/* ---------- payday: money left from the last paycheck ----------
   A leftover is marked, so it never counts toward the savings planned from the new paycheck. */
function askLeftover(j, rec) {
  const main = budJob(), l = jobChecks(j);
  if (!main || main.id !== j.id || l.length < 2 || l[l.length - 1].id !== rec.id) return; // only a newest check that follows another one
  setTimeout(() => { if (!locked && !document.querySelector('dialog[open]')) openLeft(rec.amount); }, calm.matches ? 0 : 1600); // after the falling cash
}
function openLeft(amount) {
  const gs = goalList().map(g => ({ g, done: goalSaved(g.id) >= (+g.target || 0) })).sort((x, y) => x.done - y.done);
  $('lHint').textContent = `Think of what you had just before this ${money(amount)} came in. Leave out money you still need for bills.`;
  $('lGoal').innerHTML = gs.map(({ g, done }) => `<option value="${esc(g.id)}">${esc(g.name)}${done ? ' (reached)' : ''}</option>`).join('') || `<option value="">Start a new goal: ${GOAL_IDEAS[0][0]}</option>`;
  $('lAmount').value = ''; $('lMsg').textContent = '';
  $('leftDlg').showModal(); setTimeout(() => $('lAmount').focus(), 50);
}
$('leftForm').addEventListener('submit', e => {
  if (!e.submitter || e.submitter.value !== 'save') return;
  if (!(+$('lAmount').value > 0)) { e.preventDefault(); $('lMsg').textContent = 'Enter an amount above 0, or press Nothing left.'; }
});
$('leftDlg').addEventListener('close', () => {
  const v = $('leftDlg').returnValue; $('leftDlg').returnValue = ''; if (v !== 'save') return;
  let g = data.goals.find(x => x.id === $('lGoal').value), made = null;
  if (!g) { g = made = { id: uid(), createdAt: Date.now(), name: GOAL_IDEAS[0][0], target: GOAL_IDEAS[0][1], by: '', updatedAt: Date.now() }; data.goals.push(g); }
  const before = goalSaved(g.id), d = Object.assign(addDeposit(g.id, +$('lAmount').value, today()), { left: true }), now = goalSaved(g.id), hit = before < g.target && now >= g.target;
  commit(); if (hit) cashRain();
  toast(hit ? `You reached your ${g.name} goal!` : `${money(d.amount)} added to ${g.name}. Move it in your bank's app too.`, () => { for (const x of [d, made]) if (x) Object.assign(x, { deleted: true, updatedAt: Date.now() }); commit(); });
});
let graceTouched = false; // until you pick a time to pay, it follows the category and autopay
function openBill(id, preset) {
  const b = id ? data.bills.find(x => x.id === id) : null;
  editBillId = b ? b.id : null;
  const p = b || preset || {};
  $('billTitle').textContent = b ? 'Edit ' + (b.type === 'bill' ? 'bill' : 'subscription') : 'Add bill or subscription';
  $('bName').value = p.name || '';
  $('bAmount').value = p.amount ?? '';
  $('bType').value = p.type || 'subscription';
  $('bFreq').value = p.freq || 'monthly';
  $('bNext').value = p.next || today();
  $('bCat').value = p.category || 'Other';
  $('bAuto').checked = !!p.autopay;
  $('bGrace').value = graceOf(p); graceTouched = !!b && b.grace !== undefined;
  $('bNote').value = p.note || '';
  $('bDelete').hidden = !b;
  $('billDlg').showModal();
  if (!b) setTimeout(() => (p.name ? $('bAmount') : $('bName')).focus(), 50);
}
$('billDlg').addEventListener('close', () => {
  const v = $('billDlg').returnValue; $('billDlg').returnValue = '';
  if (v === 'save') {
    const old = editBillId ? data.bills.find(x => x.id === editBillId) : null;
    const next = $('bNext').value;
    const rec = {
      ...(old || {}), id: editBillId || uid(), name: $('bName').value.trim(), amount: +$('bAmount').value || 0,
      type: $('bType').value, freq: $('bFreq').value, next, day: parse(next).getDate(), category: $('bCat').value, grace: $('bGrace').value,
      autopay: $('bAuto').checked, note: $('bNote').value.trim(), updatedAt: Date.now()
    };
    const i = data.bills.findIndex(x => x.id === rec.id);
    if (i >= 0) data.bills[i] = rec; else data.bills.push(rec);
    commit();
  } else if (v === 'delete' && editBillId) {
    const b = data.bills.find(x => x.id === editBillId), prev = { ...b };
    Object.assign(b, { deleted: true, updatedAt: Date.now() });
    commit();
    toast(`${b.name} deleted`, () => { Object.assign(b, prev, { deleted: false, updatedAt: Date.now() }); commit(); });
  }
});
$('bFreq').innerHTML = Object.entries(FREQ).map(([k, f]) => `<option value="${k}">${f.label}</option>`).join('');
$('bGrace').innerHTML = GRACE.map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
$('bGrace').addEventListener('change', () => { graceTouched = true; });
for (const id of ['bCat', 'bAuto']) $(id).addEventListener('change', () => { if (!graceTouched) $('bGrace').value = defaultGrace($('bCat').value, $('bAuto').checked); });
$('bCat').innerHTML = CATS.map(c => `<option>${esc(c)}</option>`).join('');
$('shiftForm').addEventListener('submit', e => {
  if (!e.submitter || e.submitter.value !== 'save') return;
  const st = $('sStart').value, en = $('sEnd').value;
  let msg = '';
  if (!!st !== !!en) msg = 'Enter both a start and an end time, or leave both empty.';
  else if (!st && dlgActual() === null) msg = 'Enter scheduled times, actual hours, or both.';
  if (msg) { e.preventDefault(); $('sCalc').textContent = msg; }
});
$('sCopy').addEventListener('click', () => {
  const m = schedMin(dlgSched()); if (!m) return;
  $('sHrs').value = Math.floor(m / 60); $('sMin').value = m % 60; shiftCalc();
});
$('sLastWeek').addEventListener('click', () => {
  const d = $('sDate').value; if (!d) return;
  const prev = ymd(addDays(parse(d), -7)), jid = $('sJob').value || (J() && J().id);
  const src = live(data.shifts).filter(x => x.date === prev && (!jid || x.jobId === jid || jobs().length === 1)).sort(byTime)[0];
  if (!src || !src.start) { $('sCalc').classList.add('warn'); $('sCalc').textContent = `Nothing to copy: there's no scheduled shift on ${fmtDate(prev)}.`; return; }
  $('sStart').value = src.start; $('sEnd').value = src.end; shiftCalc();
});
for (const id of ['sStart', 'sEnd', 'sHrs', 'sMin']) $(id).addEventListener('input', shiftCalc);
$('sJob').addEventListener('change', () => { // new shift: take the chosen job's rate
  const job = jobs().find(x => x.id === $('sJob').value);
  if (job && !editShiftId) dlgRate = +job.rate || 0;
  shiftCalc(); // the unpaid break depends on the job too
});

/* ---------- toast ---------- */
let toastTimer, toastUndo;
function toast(msg, undo) {
  $('toastMsg').textContent = msg;
  toastUndo = undo; $('toastUndo').hidden = !undo;
  $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}
$('toastUndo').addEventListener('click', () => { $('toast').hidden = true; if (toastUndo) toastUndo(); toastUndo = null; });

/* ---------- actions ---------- */
function fillWeek() {
  const job = J();
  if (!job) { toast('Add a job in Settings first'); return; }
  const tpl = job.template || [], ws = viewWeek;
  let n = 0; const added = [];
  for (const r of tpl) {
    const date = ymd(addDays(ws, (+r.day - S().weekStart + 7) % 7));
    if (live(data.shifts).some(s => s.date === date && (s.jobId || job.id) === job.id)) continue;
    const rec = { id: uid(), jobId: job.id, date, start: r.start, end: r.end, minutes: null, rate: +job.rate || 0, note: '', updatedAt: Date.now() };
    data.shifts.push(rec); added.push(rec); n++;
  }
  commit();
  toast(n ? `Added ${n} ${job.name} shift${n === 1 ? '' : 's'}` : `Those days already have ${job.name} shifts`,
    n ? () => { for (const r of added) Object.assign(r, { deleted: true, updatedAt: Date.now() }); commit(); } : null);
}
function copyLastWeek() { // copies last week's scheduled times into empty days of this week
  const job = J();
  if (!job) { toast('Add a job in Settings first'); return; }
  const ws = viewWeek, prevWk = shiftsBetween(ymd(addDays(ws, -7)), ymd(addDays(ws, -1))).filter(s => (s.jobId || job.id) === job.id && s.start && s.end);
  if (!prevWk.length) { toast(`Nothing to copy: last week has no scheduled ${job.name} shifts.`); return; }
  const added = [];
  for (const p of prevWk) {
    const date = ymd(addDays(parse(p.date), 7));
    if (live(data.shifts).some(s => s.date === date && (s.jobId || job.id) === job.id)) continue;
    const rec = { id: uid(), jobId: job.id, date, start: p.start, end: p.end, minutes: null, rate: +job.rate || 0, note: '', updatedAt: Date.now() };
    data.shifts.push(rec); added.push(rec);
  }
  commit();
  toast(added.length ? `Copied ${added.length} shift${added.length === 1 ? '' : 's'} from last week` : 'Those days already have shifts',
    added.length ? () => { for (const r of added) Object.assign(r, { deleted: true, updatedAt: Date.now() }); commit(); } : null);
}
function payBill(b, at) {
  b.history = [{ date: today(), at, amount: +b.amount || 0, due: b.next }, ...(b.history || [])]; // all of it is kept: the History page shows it
  b.lastPaid = today(); b.next = advance(b, b.next); b.updatedAt = at;
}
function markPaid(id, btn) {
  const b = data.bills.find(x => x.id === id); if (!b) return;
  const prev = { next: b.next, lastPaid: b.lastPaid, history: (b.history || []).slice() };
  payBill(b, Date.now());
  const row = btn && btn.closest('li');
  if (row && !calm.matches) { // saved right away; the row shows a check and slides off before the list redraws
    persist(); queueSync();
    btn.textContent = '✓ Paid'; btn.disabled = true; btn.classList.add('done');
    const h = row.offsetHeight; row.style.overflow = 'hidden';
    row.animate([{ height: h + 'px', opacity: 1 }, { height: h + 'px', opacity: 1, offset: .55 }, { height: h + 'px', opacity: 0, transform: 'translateX(40px)', offset: .8 }, { height: 0, minHeight: 0, paddingBlock: 0, opacity: 0, transform: 'translateX(40px)' }], { duration: 850, easing: 'ease-out', fill: 'forwards' });
    setTimeout(() => { if (row.isConnected) render(); }, 860);
  } else commit();
  toast(`${b.name} paid. Next due ${fmtDate(b.next, { month: 'short', day: 'numeric' })}`, () => { Object.assign(b, prev, { updatedAt: Date.now() }); commit(); });
}

document.addEventListener('click', e => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) { go(tabBtn.dataset.tab); return; }
  if (e.target.closest('.actual-box') && !e.target.closest('[data-act="save-actual"]')) return; // typing in the box, don't open the shift
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act;
  if (act === 'add-menu') {
    const x = homeChecks()[0], pb = $('addPaid'); pb.hidden = !x;
    if (x) { pb.dataset.job = x.j.id; for (const k of ['a', 'b', 'pay']) pb.dataset[k] = x.c ? x.c[k] : ''; }
    $('addShift').hidden = !jobs().length; $('addJob').hidden = !!jobs().length;
    $('addDlg').showModal(); return;
  }
  if (el.closest('#addDlg')) $('addDlg').close();
  if (act === 'save-actual') { e.stopPropagation(); saveActual(el.dataset.id, el.closest('.actual-box').querySelector('input')); return; }
  if (act === 'step') { e.preventDefault(); stepBy(el); return; }
  if (act === 'paid') { e.stopPropagation(); markPaid(el.dataset.id, el); }
  else if (act === 'edit-shift') openShift(el.dataset.id);
  else if (act === 'pay-confirm') openPay({ jobId: el.dataset.job, a: el.dataset.a, b: el.dataset.b, pay: el.dataset.pay });
  else if (act === 'pay-edit') openPay({ id: el.dataset.id, stub: !!el.dataset.stub });
  else if (act === 'add-shift') openShift(null, el.dataset.date);
  else if (act === 'bud-open') { budView = 'cur'; go('budget'); }
  else if (act === 'bud-view') { budView = el.dataset.v; render(); }
  else if (act === 'bank-open') openBank();
  else if (act === 'goal-add') openGoal(null);
  else if (act === 'goal-idea') { const g = GOAL_IDEAS[+el.dataset.i]; openGoal(null, { name: g[0], target: g[1] }); }
  else if (act === 'goal-edit') openGoal(el.dataset.id);
  else if (act === 'goal-money') openGoalMoney(el.dataset.id);
  else if (act === 'dep-del') { const d = data.deposits.find(x => x.id === el.dataset.id); if (d) { Object.assign(d, { deleted: true, updatedAt: Date.now() }); persist(); queueSync(); goalHistory(); } }
  else if (act === 'rule-add') openRule(null);
  else if (act === 'rule-edit') openRule(el.dataset.id);
  else if (act === 'edit-bill') openBill(el.dataset.id);
  else if (act === 'add-bill') openBill(null);
  else if (act === 'quick') { const q = QUICK[+el.dataset.i]; openBill(null, { name: q[0], type: q[1], category: q[2], freq: q[3] }); }
  else if (act === 'filter') { billFilter = el.dataset.f; render(); }
  else if (act === 'week') { const d = +el.dataset.d; const was = viewWeek; showDay(d ? ymd(addDays(parse(pickDay), 7 * d)) : today()); render();
    if (!calm.matches) document.querySelector('#tab-schedule .days').animate([{ opacity: 0, transform: `translateX(${viewWeek > was ? 40 : -40}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' }); }
  else if (act === 'month') {
    const d = +el.dataset.d, was = pickDay, p = parse(pickDay), to = ymd(new Date(p.getFullYear(), p.getMonth() + d, 1)), t = today();
    showDay(!d || to.slice(0, 7) === t.slice(0, 7) ? t : to); render();
    if (!calm.matches) document.querySelector('.cgrid.mon').animate([{ opacity: 0, transform: `translateX(${pickDay > was ? 40 : -40}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
  }
  else if (act === 'month-day') { showDay(el.dataset.date); render(); document.querySelector('.cgrid .pick').focus({ preventScroll: true }); }
  else if (act === 'sched-view') { schedView = el.dataset.v; try { localStorage.setItem(VIEW_KEY, schedView); } catch (e) { } render(); document.querySelector('#tab-schedule .seg .on').focus({ preventScroll: true }); }
  else if (act === 'hist-set') { openSecs.add('history'); go('settings'); const f = $('setHist'); f.scrollIntoView({ block: 'center' }); f.focus({ preventScroll: true }); }
  else if (act === 'fill') fillWeek();
  else if (act === 'copy-week') copyLastWeek();
  else if (act === 'goto-schedule') { showDay(); go('schedule'); fillWeek(); }
  else if (act === 'tpl-add' && J()) { J().template.push({ day: 5, start: '09:00', end: '17:00' }); touchSettings(); render(); }
  else if (act === 'tpl-del' && J()) { J().template.splice(+el.dataset.i, 1); touchSettings(); render(); }
  else if (act === 'job-view') { S().activeJob = el.dataset.id; touchSettings(); render(); }
  else if (act === 'job-edit') { openSecs.add('job'); go('settings'); setTimeout(() => { const f = $('setJob'); if (f) f.scrollIntoView({ block: 'center' }); }, 50); }
  else if (act === 'job-fill') { showDay(); fillWeek(); }
  else if (act === 'job-open') { S().activeJob = el.dataset.id; touchSettings(); go('jobs'); }
  else if (act === 'cal') { calOff += +el.dataset.d; render(); }
  else if (act === 'theme') setTheme(el.dataset.v);
  else if (act === 'home-day') { showDay(el.dataset.date); go('schedule'); }
  else if (act === 'home-week') { showDay(); go('schedule'); }
  else if (act === 'job-use') { S().activeJob = el.dataset.id; openSecs.add('job'); touchSettings(); render(); }
  else if (act === 'job-add') {
    const j = newJob(jobs().length ? 'Second job' : 'My job'); S().jobs.push(j); S().activeJob = j.id; touchSettings(); toast('Job added. Type its name, rate and usual week below.'); openSecs.add('job'); go('settings');
    setTimeout(() => { const f = $('setJob'); if (f) { f.focus(); f.select(); f.scrollIntoView({ block: 'center' }); } }, 50);
  }
  else if (act === 'job-del' && J()) {
    const j = J(), i = jobs().indexOf(j);
    if (confirm(`Delete the ${j.name} job? Shifts you already logged for it stay, with their pay.`)) {
      S().jobs.splice(i, 1); S().activeJob = jobs().length ? jobs()[0].id : null; touchSettings(); render();
      toast(`${j.name} deleted`, () => { S().jobs.splice(i, 0, j); S().activeJob = j.id; touchSettings(); render(); });
    }
  }
  else if (act === 'sync-on') connectSync();
  else if (act === 'sync-now') doSync();
  else if (act === 'sync-off') { if (confirm('Disconnect sync on this device? Your data stays here and in the Gist.')) { sync = {}; saveSync(); syncMsg = ''; setSyncUI(); render(); } }
  else if (act === 'export') exportData();
  else if (act === 'backup-later') { S().backup = { ...S().backup, later: ymd(addDays(new Date(), 7)) }; touchSettings(); render(); toast("OK, I'll ask again in a week"); }
  else if (act === 'cal-open') openCal();
  else if (act === 'cal-get') getCal('new');
  else if (act === 'cal-all') getCal('all');
  else if (act === 'cal-here') getCal('here');
  else if (act === 'cal-yes') { calConfirm(calWait()); $('calDlg').close(); toast('Calendar reminders are on'); }
  else if (act === 'cal-done') { calConfirm(calHold()); $('calDlg').close(); toast('Your calendar is up to date'); }
  else if (act === 'cal-off') { delete S().calendar; delete S().calTry; touchSettings(); render(); $('calDlg').close(); toast('Reminders off here. Delete the events from your calendar to stop the alerts.'); }
  else if (act === 'year-open') openYear(el.dataset.y);
  else if (act === 'year-save') { saveFile(yearFile(el.dataset.y), `pay-summary-${el.dataset.y}.html`, 'text/html'); $('yearDlg').close(); toast('Summary downloaded'); }
  else if (act === 'lock-on') lockOn();
  else if (act === 'lock-off') lockOff();
  else if (act === 'lock-now') forgetKey().then(() => location.reload());
  else if (act === 'lock-forget') forgetKey().then(() => { render(); toast('This device will ask for the passcode again'); });
  else if (act === 'lock-remember' && cryptoKey && lockMeta) rememberKey(cryptoKey, lockMeta.salt).then(() => { render(); toast('This device will stay unlocked'); }).catch(() => toast("This browser can't remember the device"));
  else if (act === 'sync-replace') { if (confirm('Replace the locked synced copy with the data on this device? The old synced copy will be overwritten.')) { sync.remoteSalt = null; saveSync(); doSync('replace'); } }
  else if (act === 'demo-on') setDemo(true);
  else if (act === 'demo-off') setDemo(false);
  else if (act === 'demo-reset') { data = demoData(); persist(); render(); toast('Demo data reset'); }
  else if (act === 'reset' && demo) { data = demoData(); persist(); render(); toast('Demo data reset'); }
  else if (act === 'reset') { if (confirm('Erase all shifts, bills and settings on this device? If sync is on, other devices keep their copy.')) { data = defaults(); sync = {}; saveSync(); persist(); setSyncUI(); render(); } }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.qa) { e.preventDefault(); saveActual(e.target.dataset.qa, e.target); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('li[data-act]')) { e.preventDefault(); e.target.click(); }
});
$('syncBtn').addEventListener('click', () => { if (sync.token) doSync(); else { openSecs.add('sync'); go('settings'); } });

// settings fields save on change without re-rendering mid-typing
document.addEventListener('change', e => {
  const t = e.target, s = S();
  const jobMap = { setJob: ['name', v => v.trim() || 'My job'], setRate: ['rate', v => +v || 0], setHours: ['weeklyHours', v => +v || 0], setBreak: ['breakRule', v => v], setPayFreq: ['payFreq', v => v], setPeriodEnd: ['periodEnd', v => v], setPayLag: ['payLag', v => Math.max(0, Math.min(31, Math.round(+v || 0)))], setPayEarly: ['payEarly', v => Math.max(0, Math.min(6, Math.round(+v || 0)))], setPayLate: ['payLate', v => Math.max(0, Math.min(6, Math.round(+v || 0)))] };
  if (t.id === 'setTaxMode') { s.taxMode = t.value; touchSettings(); render(); return; }
  const map = { setTax: ['taxPct', v => Math.min(60, Math.max(0, +v || 0))], setWeek: ['weekStart', v => +v] };
  if (t.id === 'setHist') { s.historyDays = +t.value; touchSettings(); render(); }
  else if (t.id === 'budPreset') usePreset(t.value);
  else if (t.id === 'budJob') { BUD().jobId = t.value; touchSettings(); render(); }
  else if (t.id === 'jobPick') { s.activeJob = t.value; touchSettings(); render(); }
  else if (jobMap[t.id] && J()) { const [k, f] = jobMap[t.id]; J()[k] = f(t.value); touchSettings(); render(); }
  else if (map[t.id]) {
    const [k, f] = map[t.id]; s[k] = f(t.value);
    if (k === 'weekStart') showDay();
    touchSettings();
  } else if (t.dataset.tpl !== undefined && J()) {
    const r = J().template[+t.dataset.tpl];
    if (t.dataset.k === 'day') r.day = +t.value; else if (t.value) r[t.dataset.k] = t.value;
    touchSettings(); render();
  } else if (t.id === 'importIn' && t.files[0]) importData(t.files[0]);
});

function saveFile(text, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function exportData() {
  if (!demo) { S().backup = { at: today() }; touchSettings(); }
  saveFile(JSON.stringify(data, null, 2), `paycheck-tracker-${today()}.json`, 'application/json');
  render(); toast('Backup downloaded. It isn\'t encrypted, so keep it somewhere private.');
}
function importData(file) {
  file.text().then(txt => { data = merge(data, normalize(JSON.parse(txt))); commit(); toast('Backup restored'); })
    .catch(() => toast('That file is not a Paycheck Tracker backup'));
}

/* ---------- routing ---------- */
function go(t) { tab = t; calOff = 0; if (location.hash !== '#' + t) history.replaceState(null, '', '#' + t); render(); window.scrollTo(0, 0); }
function fromHash() { const h = location.hash.slice(1); if (TABS.includes(h)) tab = h; }
addEventListener('hashchange', () => { fromHash(); render(); });

/* ---------- sync (private GitHub Gist) ---------- */
let sync = (() => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch (e) { return {}; } })();
let syncing = false, again = false, syncTimer, syncMsg = '', syncState = '';
function saveSync() { try { localStorage.setItem(SYNC_KEY, JSON.stringify(sync)); } catch (e) { } }
function syncStatusText() {
  if (syncState === 'busy') return 'Syncing…';
  if (syncState === 'err') return syncMsg;
  return sync.last ? 'Last synced ' + new Date(sync.last).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Not synced yet';
}
function setSyncUI() {
  $('syncBtn').classList.toggle('quiet', syncState !== 'err' && syncState !== 'busy'); // phones show just the dot when all is well
  const dot = $('syncDot'), txt = $('syncText');
  if (demo) { dot.className = 'dot busy'; txt.textContent = 'Demo mode'; return; }
  dot.className = 'dot' + (!sync.token ? '' : syncState === 'busy' ? ' busy' : syncState === 'err' ? ' err' : ' ok');
  txt.textContent = !sync.token ? 'On this device' : syncState === 'busy' ? 'Syncing…' : syncState === 'err' ? 'Sync problem' : 'Synced';
  const st = $('syncStatus'); if (st) st.textContent = sync.token ? syncStatusText() : syncMsg;
}
function queueSync() { if (!sync.token || demo || locked) return; clearTimeout(syncTimer); syncTimer = setTimeout(doSync, 2500); }

async function gh(path, opt = {}) {
  const r = await fetch('https://api.github.com' + path, {
    ...opt, cache: 'no-store',
    headers: { Authorization: 'Bearer ' + sync.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) }
  });
  if (r.status === 401) throw new Error('GitHub did not accept the token. Check it has the gist permission and has not expired.');
  if (r.status === 404) { const e = new Error('Gist not found'); e.code = 404; throw e; }
  if (!r.ok) throw new Error('GitHub error ' + r.status + '. Try again in a minute.');
  return r.json();
}
async function findGist() {
  for (let p = 1; p <= 10; p++) {
    const list = await gh(`/gists?per_page=100&page=${p}`);
    const g = list.find(g => g.files && g.files[GIST_FILE]);
    if (g) return g.id;
    if (list.length < 100) break;
  }
  return null;
}
function mergeList(a = [], b = []) {
  const m = new Map();
  for (const x of [...a, ...b]) { if (!x || !x.id) continue; const c = m.get(x.id); if (!c || (x.updatedAt || 0) > (c.updatedAt || 0)) m.set(x.id, x); }
  return [...m.values()];
}
function merge(a, b) {
  return {
    settings: (b.settings.updatedAt || 0) > (a.settings.updatedAt || 0) ? b.settings : a.settings,
    shifts: mergeList(a.shifts, b.shifts),
    bills: mergeList(a.bills, b.bills),
    paychecks: mergeList(a.paychecks, b.paychecks),
    goals: mergeList(a.goals, b.goals),
    deposits: mergeList(a.deposits, b.deposits),
    bank: mergeList(a.bank, b.bank)
  };
}
async function doSync(force) {
  if (!sync.token || demo || locked) return;
  if (syncing) { again = true; return; }
  syncing = true; syncState = 'busy'; setSyncUI();
  try {
    if (!sync.gistId) sync.gistId = await findGist();
    let remote = null, remoteText = null, remoteEnc = false;
    if (sync.gistId) {
      try {
        const g = await gh('/gists/' + sync.gistId);
        const f = g.files[GIST_FILE];
        if (f) {
          remoteText = f.truncated ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content;
          let parsed = JSON.parse(remoteText);
          if (isBox(parsed) && force !== 'replace') {
            sync.remoteSalt = parsed.salt; saveSync();
            if (!cryptoKey || lockMeta.salt !== parsed.salt) { const e = new Error('Your synced copy is locked with a passcode. Go to Settings → Passcode lock and enter the same passcode on this device.'); e.code = 'locked'; throw e; }
            try { parsed = await decryptJSON(parsed, cryptoKey); } catch (x) { throw new Error("This device's passcode doesn't match the synced copy. Turn the lock off here and on again with the passcode you used on your other device."); }
            remoteText = JSON.stringify(parsed); remote = normalize(parsed);
          } else if (!isBox(parsed)) remote = normalize(parsed);
          remoteEnc = isBox(JSON.parse(f.truncated ? remoteText : f.content));
        }
      } catch (e) { if (e.code === 404) sync.gistId = null; else throw e; }
    }
    const merged = remote ? merge(data, remote) : data;
    const plain = JSON.stringify(merged), wantEnc = !!(lockMeta && cryptoKey);
    const out = wantEnc ? JSON.stringify(await encryptJSON(merged, cryptoKey, lockMeta.salt)) : plain;
    if (!sync.gistId) {
      const g = await gh('/gists', { method: 'POST', body: JSON.stringify({ description: 'Paycheck Tracker data (kept in sync by the app)', public: false, files: { [GIST_FILE]: { content: out } } }) });
      sync.gistId = g.id;
    } else if (plain !== remoteText || wantEnc !== remoteEnc || force === 'replace') {
      await gh('/gists/' + sync.gistId, { method: 'PATCH', body: JSON.stringify({ files: { [GIST_FILE]: { content: out } } }) });
    }
    if (demo) return; // demo was switched on mid-sync: leave the demo data alone
    data = merge(data, normalize(merged)); // keep any edits made while syncing
    persist();
    sync.last = Date.now(); saveSync();
    syncState = ''; syncMsg = '';
    if (!document.querySelector('dialog[open]') && !(tab === 'settings' && document.activeElement && document.activeElement.matches('input,select'))) render();
  } catch (e) {
    syncState = 'err'; syncMsg = e.message || 'Could not reach GitHub. You may be offline.';
    if (e instanceof TypeError) syncMsg = 'Could not reach GitHub. You may be offline; changes are saved here and will sync later.';
  } finally {
    syncing = false; setSyncUI();
    if (again) { again = false; queueSync(); }
  }
}
async function connectSync() {
  const v = ($('tokenIn').value || '').trim();
  if (!v) { syncMsg = 'Paste your token first.'; setSyncUI(); return; }
  sync = { token: v }; syncMsg = 'Connecting…'; setSyncUI();
  try {
    await gh('/gists?per_page=1');
    saveSync(); render(); await doSync();
    toast(syncState === 'err' ? 'Connected, but the first sync failed' : 'Sync is on');
  } catch (e) { sync = {}; syncMsg = e.message; setSyncUI(); }
}
addEventListener('online', queueSync);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') queueSync(); });

/* ---------- lock screen and lock settings ---------- */
function showLock(msg) {
  $('lockScreen').hidden = false; $('lockMsg').textContent = msg || '';
  setTimeout(() => $('lockIn').focus(), 50);
}
async function openWith(key) { // throws if the key doesn't open this device's data
  const box = JSON.parse(localStorage.getItem(KEY));
  const mine = isBox(box) ? normalize(await decryptJSON(box, key)) : (box ? normalize(box) : defaults());
  if (demo) return false; // the demo was opened while this was unlocking
  data = mine;
  cryptoKey = key; locked = false; $('lockIn').value = '';
  $('lockScreen').hidden = true; showDay();
  persist(); render(); setSyncUI(); if (sync.token) doSync();
  return true;
}
async function unlock() {
  const pass = $('lockIn').value; if (!pass) return;
  $('lockMsg').textContent = 'Unlocking…';
  let key;
  try { key = await deriveKey(pass, lockMeta.salt); if (!await openWith(key)) return; }
  catch (e) { $('lockMsg').textContent = 'Wrong passcode. Try again.'; $('lockIn').select(); return; }
  if ($('lockRemember').checked) rememberKey(key, lockMeta.salt).then(() => { render(); toast('This device will stay unlocked'); }).catch(() => toast("This browser can't remember the device"));
}
async function tryRemembered() { // opens without the passcode on a remembered device
  const r = await savedKey();
  if (r && r.key && lockMeta && r.salt === lockMeta.salt) {
    try { remembered = true; if (await openWith(r.key)) return; } catch (e) { }
    await forgetKey(); // the passcode changed on another device: ask again
  } else if (r) await forgetKey();
  if (locked) showLock();
}
$('lockForm').addEventListener('submit', e => { e.preventDefault(); unlock(); });
$('lockForgot').addEventListener('click', () => {
  if (!confirm('Erase the locked data on this device and start over? Without the passcode it can never be opened again. A backup file you downloaded earlier can still be restored.')) return;
  try { localStorage.removeItem(KEY); localStorage.removeItem(LOCK_KEY); } catch (e) { }
  forgetKey().then(() => location.reload());
});
async function lockOn() {
  const a = $('lockNew').value, b = $('lockNew2').value;
  if (a.length < 4) { $('lockStatus').textContent = 'Use at least 4 characters.'; return; }
  if (a !== b) { $('lockStatus').textContent = "The two passcodes don't match."; return; }
  $('lockStatus').textContent = 'Turning on…';
  const salt = sync.remoteSalt || b64(crypto.getRandomValues(new Uint8Array(16))); // match the synced copy if it's already locked
  cryptoKey = await deriveKey(a, salt); lockMeta = { salt }; await forgetKey();
  try { localStorage.setItem(LOCK_KEY, JSON.stringify(lockMeta)); } catch (e) { }
  persist(); render(); toast('Passcode lock is on'); if (sync.token) doSync();
}
function lockOff() {
  if (!confirm('Turn off the passcode lock? Your data on this device and in the synced copy will no longer be encrypted.')) return;
  lockMeta = null; cryptoKey = null; sync.remoteSalt = null; saveSync(); forgetKey();
  try { localStorage.removeItem(LOCK_KEY); } catch (e) { }
  persist(); render(); toast('Passcode lock is off'); if (sync.token) doSync();
}
function lockPanel() {
  if (demo) return '<p class="note">Exit the demo to set up the passcode.</p>';
  return lockMeta ? `
    <p><b>On.</b> ${remembered ? '<b>This device is remembered:</b> it opens without the passcode. Anyone who can open this phone or computer can open the app.' : 'The app asks for your passcode each time it opens, and after 5 minutes in the background.'} Your data on this device and your synced copy are encrypted.</p>
    <div class="row-btns"><button type="button" class="btn" data-act="lock-now">Lock now${remembered ? ' and forget this device' : ''}</button>${remembered ? '<button type="button" class="btn ghost" data-act="lock-forget">Stop remembering</button>' : '<button type="button" class="btn ghost" data-act="lock-remember">Remember this device</button>'}<button type="button" class="btn ghost" data-act="lock-off">Turn off</button></div>
    <p class="note">Remembering is set on each device separately. The passcode itself is never saved, and your synced copy stays encrypted either way.</p>`
  : `
    <p>Ask for a passcode when the app opens, and encrypt your data on this device and in your synced copy.${sync.remoteSalt ? ' <b>Your synced copy is already locked: enter the same passcode you used on your other device.</b>' : ''}</p>
    <div class="two"><label>Passcode <input type="password" id="lockNew" autocomplete="new-password"></label>
    <label>Type it again <input type="password" id="lockNew2" autocomplete="new-password"></label></div>
    <div class="row-btns"><button type="button" class="btn" data-act="lock-on">Turn on</button></div>
    <p class="note"><b>Don't forget it.</b> If you lose the passcode, your data can't be recovered. Download a backup first (below).</p>
    <p class="status" id="lockStatus"></p>`;
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') hiddenAt = Date.now();
  else if (lockMeta && !locked && !demo && !remembered && hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000) location.reload(); // auto-lock
});

/* ---------- start ---------- */
steppers(document);
fromHash();
$('demoBar').hidden = !demo;
render();
setSyncUI();
if (locked) tryRemembered(); else if (sync.token) doSync();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
