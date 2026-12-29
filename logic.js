// Pure logic for the trip planner. No DOM, no storage: testable in Node.

const WALK_METERS_PER_MINUTE = 80;
const REST_AFTER_MINUTES = 15;
const DEFAULT_LIMIT_METERS = 400;

function toDate(s) {
  const d = new Date(s + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) ? null : d;
}

function addMonths(d, n) {
  const r = new Date(d.getTime());
  r.setUTCMonth(r.getUTCMonth() + n);
  return r;
}

// Returns 'expired' | 'expires-during-trip' | 'warn' | 'ok'.
export function passportStatus(expiry, returnDate, today) {
  const exp = toDate(expiry);
  const now = toDate(today);
  const ret = toDate(returnDate);
  if (!exp || !now) return 'warn';
  if (exp < now) return 'expired';
  if (ret && exp < ret) return 'expires-during-trip';
  if (exp < addMonths(now, 6)) return 'warn';
  return 'ok';
}

export function walkMinutes(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) return 0;
  return meters / WALK_METERS_PER_MINUTE;
}

// items: array in day order; walkToNextMeters is the walk from this item to the next.
// overLimit: indexes of items whose walk exceeds limitMeters.
// restAfter: indexes of items after which a rest stop is suggested.
export function dayWalkPlan(items, limitMeters = DEFAULT_LIMIT_METERS) {
  let totalMeters = 0;
  const overLimit = [];
  const restAfter = [];
  items.forEach((item, i) => {
    const m = typeof item.walkToNextMeters === 'number' && Number.isFinite(item.walkToNextMeters)
      ? Math.max(0, item.walkToNextMeters) : 0;
    totalMeters += m;
    if (m > limitMeters) overLimit.push(i);
    if (walkMinutes(m) >= REST_AFTER_MINUTES) restAfter.push(i);
  });
  return { totalMeters, overLimit, restAfter };
}

export function parseBackup(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' };
  }
  if (!obj || typeof obj !== 'object' || obj.version !== 1) {
    return { ok: false, error: 'This is not a trip backup file (version 1).' };
  }
  const t = obj.trip;
  if (!t || typeof t !== 'object' || typeof t.name !== 'string' ||
      !Array.isArray(t.items) || !Array.isArray(t.travelers)) {
    return { ok: false, error: 'The trip data in this file is incomplete.' };
  }
  return { ok: true, data: obj };
}

// ---- Trip-level logic (v2) ----

const DAY_MS = 86400000;
const isoMs = (s) => Date.parse(s + 'T00:00:00Z');

// Whole days from fromIso to toIso (negative if toIso is earlier).
export function daysUntil(fromIso, toIso) {
  return Math.round((isoMs(toIso) - isoMs(fromIso)) / DAY_MS);
}

// 'upcoming' | 'active' | 'completed'. A manual completion overrides the dates.
export function tripStatus(trip, today) {
  if (trip.completedAt) return 'completed';
  if (today < trip.startDate) return 'upcoming';
  if (today <= trip.endDate) return 'active';
  return 'completed';
}

export function countdownText(trip, today) {
  const status = tripStatus(trip, today);
  if (status === 'upcoming') {
    const n = daysUntil(today, trip.startDate);
    return `${n} ${n === 1 ? 'day' : 'days'} until nobody can reach me`;
  }
  if (status === 'active') return 'Disappearance in progress. Ignore your inbox.';
  return 'Disappearance successfully completed';
}

export function totalSpent(items) {
  return items.reduce((sum, it) => {
    const n = typeof it.cost === 'string' ? Number(it.cost) : it.cost;
    return sum + (typeof n === 'number' && Number.isFinite(n) ? n : 0);
  }, 0);
}

export function packingProgress(list) {
  return { done: list.filter((p) => p.done).length, total: list.length };
}

// Turns a version 1 single trip into a version 2 trip. Keeps every existing field.
export function migrateV1(v1, id) {
  return {
    id,
    name: v1.name,
    startDate: v1.startDate,
    endDate: v1.endDate,
    walkLimitMeters: v1.walkLimitMeters ?? DEFAULT_LIMIT_METERS,
    budget: null,
    completedAt: null,
    travelers: v1.travelers || [],
    items: (v1.items || []).map((it) => ({ cost: 0, ...it, cost: typeof it.cost === 'number' ? it.cost : 0 })),
    packing: [],
  };
}

// Version 2 backup: { version: 2, trips: [...] }.
export function parseBackupV2(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' };
  }
  if (!obj || typeof obj !== 'object' || (obj.version !== 2 && obj.version !== 3) || !Array.isArray(obj.trips)) {
    return { ok: false, error: 'This is not a SeeUNever backup file.' };
  }
  const bad = obj.trips.some((t) => !t || typeof t !== 'object' || typeof t.name !== 'string' ||
    !Array.isArray(t.items) || !Array.isArray(t.travelers));
  if (bad) return { ok: false, error: 'One or more trips in this file are incomplete.' };
  return { ok: true, data: obj };
}

// ---- Version 3: itinerary status, expenses with split, readiness ----

export const PACK_CATEGORIES = ['Documents', 'Clothes', 'Tech', 'Health', 'Toiletries', 'Other'];
export const EXPENSE_CATEGORIES = ['Stay', 'Food', 'Transport', 'Tickets', 'Shopping', 'Other'];
export const ITEM_STATUSES = ['planned', 'done', 'skipped'];
export const ME = 'me';

const num = (v) => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};

// Fills in fields added in later versions. Never removes or renames anything.
export function normalizeTrip(t) {
  return {
    ...t,
    walkLimitMeters: t.walkLimitMeters ?? DEFAULT_LIMIT_METERS,
    budget: t.budget ?? null,
    completedAt: t.completedAt ?? null,
    coverId: t.coverId ?? null,
    travelers: (t.travelers || []).map((p) => ({ emergencyName: '', emergencyPhone: '', ...p })),
    items: (t.items || []).map((it) => ({ status: 'planned', cost: num(it.cost), ...it, cost: num(it.cost) })),
    expenses: t.expenses || [],
    packing: (t.packing || []).map((p) => ({ category: 'Other', ...p })),
  };
}

export function expensesTotal(expenses) {
  return expenses.reduce((sum, e) => sum + num(e.amount), 0);
}

// Spending by label: booking types and expense categories, largest first.
export function spendByCategory(items, expenses) {
  const totals = new Map();
  const add = (label, n) => { if (n > 0) totals.set(label, (totals.get(label) || 0) + n); };
  items.forEach((it) => add(it.type || 'Other', num(it.cost)));
  expenses.forEach((e) => add(e.category || 'Other', num(e.amount)));
  return [...totals.entries()].map(([label, total]) => ({ label, total }))
    .sort((a, b) => b.total - a.total);
}

// Net balance per person in cents. Positive = is owed money; negative = owes money.
// people: array of ids, including ME. Each expense is split equally among its split list
// (or everyone, if the list is empty or missing).
export function splitBalances(expenses, people) {
  const bal = Object.fromEntries(people.map((p) => [p, 0]));
  expenses.forEach((e) => {
    const cents = Math.round(num(e.amount) * 100);
    if (cents <= 0) return;
    const payer = people.includes(e.payer) ? e.payer : ME;
    const among = (e.split && e.split.length ? e.split : people).filter((p) => people.includes(p));
    if (!among.length) return;
    const share = cents / among.length;
    bal[payer] += cents;
    among.forEach((p) => { bal[p] -= share; });
  });
  Object.keys(bal).forEach((k) => { bal[k] = Math.round(bal[k]); });
  return bal;
}

// Smallest set of payments that settles the balances. Returns [{from, to, cents}].
export function settle(balances) {
  const debtors = [];
  const creditors = [];
  Object.entries(balances).forEach(([id, c]) => {
    if (c < -0.5) debtors.push({ id, c: -c });
    else if (c > 0.5) creditors.push({ id, c });
  });
  const out = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].c, creditors[j].c);
    out.push({ from: debtors[i].id, to: creditors[j].id, cents: Math.round(pay) });
    debtors[i].c -= pay;
    creditors[j].c -= pay;
    if (debtors[i].c < 0.5) i++;
    if (creditors[j].c < 0.5) j++;
  }
  return out;
}

// Trip readiness: six checks, each either done or not. Pure logic, no AI.
export function readiness(trip, today) {
  const travelers = trip.travelers;
  const passportsOk = travelers.length > 0 && travelers.every((p) => {
    if (!p.passportExpiry) return false;
    const s = passportStatus(p.passportExpiry, trip.endDate, today);
    return s === 'ok' || s === 'warn';
  });
  const contactsOk = travelers.length > 0 && travelers.every((p) => p.emergencyPhone);
  const packingOk = trip.packing.length > 0 && trip.packing.every((p) => p.done);
  const checks = [
    { id: 'bookings', label: 'Bookings added', done: trip.items.length > 0, go: '#plan' },
    { id: 'travelers', label: 'Travellers added', done: travelers.length > 0, go: '#crew' },
    { id: 'passports', label: 'Passports valid for the trip', done: passportsOk, go: '#crew' },
    { id: 'contacts', label: 'Emergency contacts saved', done: contactsOk, go: '#crew' },
    { id: 'packing', label: 'Packing list finished', done: packingOk, go: '#packing' },
    { id: 'budget', label: 'Budget set', done: trip.budget !== null && trip.budget !== undefined, go: '#money' },
  ];
  const doneCount = checks.filter((c) => c.done).length;
  return { percent: Math.round((doneCount / checks.length) * 100), checks };
}

// ---------- Phase 2: during the trip ----------
const HOUR = 3600000;
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad2 = (n) => String(n).padStart(2, '0');

// Local start time of a booking, or null when it has no date.
export function startMs(it) {
  if (!it.date) return null;
  const ms = new Date(`${it.date}T${it.time || '00:00'}:00`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function todaysItems(trip, todayIso) {
  return trip.items
    .filter((it) => it.date === todayIso)
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}

// Heads-up list for the Today view. level 'now' = within 24 hours or urgent; 'soon' = prepare.
export function remindersFor(trip, nowMs, todayIso) {
  const out = [];
  const open = trip.items.filter((it) => it.status !== 'done' && it.status !== 'skipped');
  open.forEach((it) => {
    const start = startMs(it);
    if (start === null) return;
    const diff = start - nowMs;
    if (diff < 0 || diff > 24 * HOUR) return;
    const when = diff < HOUR ? 'within the hour' : 'within 24 hours';
    out.push({ id: `soon-${it.id}`, level: 'now', text: `${it.title} starts ${when}${it.time ? ' at ' + it.time : ''}.` });
  });
  open.forEach((it) => {
    const start = startMs(it);
    if (start === null || it.confirmation || !['Flight', 'Hotel'].includes(it.type)) return;
    const diff = start - nowMs;
    if (diff >= 0 && diff <= 7 * 24 * HOUR) {
      out.push({ id: `conf-${it.id}`, level: 'soon', text: `${it.title} has no confirmation code. Add it before you travel.` });
    }
  });
  trip.travelers.forEach((t) => {
    if (!t.passportExpiry || !trip.endDate) return;
    const s = passportStatus(t.passportExpiry, trip.endDate, todayIso);
    if (s === 'expired' || s === 'expires-during-trip') {
      out.push({ id: `pp-${t.id}`, level: 'now', text: `${t.name}'s passport ${s === 'expired' ? 'has expired' : 'expires during the trip'}.` });
    }
  });
  const unpacked = trip.packing.filter((p) => !p.done).length;
  const days = trip.startDate ? daysUntil(todayIso, trip.startDate) : null;
  if (unpacked && days !== null && days >= 0 && days <= 2) {
    const word = unpacked === 1 ? 'thing' : 'things';
    const when = days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`;
    out.push({ id: 'pack', level: 'soon', text: `${unpacked} ${word} still unpacked. Leaving ${when}.` });
  }
  return out;
}

// Reads a pasted or uploaded confirmation into a draft. The user always checks it before saving.
export function parseBookingText(text = '') {
  const t = String(text).replace(/\r/g, '');
  const d = {};
  const flight = t.match(/\b([A-Z]{2})\s?(\d{2,4})\b/);
  const conf = t.match(/(?:confirmation|booking\s*ref(?:erence)?|reference|conf\.?)\s*(?:code|no\.?|number)?\s*[:#]?\s*([A-Z0-9]{5,8})\b/i);
  if (conf) d.confirmation = conf[1].toUpperCase();
  const iso = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const dmy = t.match(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(20\d{2})\b/);
  const mdy = t.match(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/);
  if (iso) d.date = `${iso[1]}-${iso[2]}-${iso[3]}`;
  else if (dmy && MONTHS[dmy[2].toLowerCase()]) d.date = `${dmy[3]}-${pad2(MONTHS[dmy[2].toLowerCase()])}-${pad2(dmy[1])}`;
  else if (mdy && MONTHS[mdy[1].toLowerCase()]) d.date = `${mdy[3]}-${pad2(MONTHS[mdy[1].toLowerCase()])}-${pad2(mdy[2])}`;
  const time = t.match(/\b(1[0-2]|0?[1-9]):([0-5]\d)\s*(am|pm)\b/i) || t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (time) {
    let h = Number(time[1]);
    const mer = time[3] && time[3].toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    d.time = `${pad2(h)}:${time[2]}`;
  }
  const cost = t.match(/(?:grand total|total|amount paid|price)\s*:?\s*(?:[A-Z]{3}\s*|[£$€]\s*|RM\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/i);
  if (cost) d.cost = Number(cost[1].replace(/,/g, ''));
  if (flight) { d.type = 'Flight'; d.title = `Flight ${flight[1]}${flight[2]}`; }
  else if (/check-?in|check-?out|hotel|room|night/i.test(t)) d.type = 'Hotel';
  else if (/train|coach|bus|transfer|taxi|ferry|transport/i.test(t)) d.type = 'Transport';
  return d;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// One read-only HTML file for family. Never includes passports, emergency contacts or confirmation codes.
export function buildShareHtml(trip, { includeCosts = false } = {}) {
  const items = [...trip.items].sort((a, b) =>
    `${a.date || '9999-99-99'} ${a.time || ''}`.localeCompare(`${b.date || '9999-99-99'} ${b.time || ''}`));
  const byDate = {};
  items.forEach((it) => { (byDate[it.date || 'No date'] ||= []).push(it); });
  const sections = Object.keys(byDate).map((d) => `<h2>${esc(d)}</h2><ul>` + byDate[d].map((it) =>
    `<li><b>${esc(it.time || '')}</b> ${esc(it.title)}${it.place ? `<br><span class="m">${esc(it.place)}</span>` : ''}` +
    `${it.status === 'done' ? ' <span class="m">(done)</span>' : ''}` +
    `${includeCosts && it.cost ? ` <span class="m">cost ${esc(it.cost)}</span>` : ''}</li>`).join('') + '</ul>').join('');
  const people = trip.travelers.map((t) => esc(t.name)).join(', ') || 'Just me';
  const total = includeCosts ? `<p class="m">Spent so far: ${esc(totalSpent(trip.items) + expensesTotal(trip.expenses))}</p>` : '';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(trip.name)} itinerary</title>
<style>body{font-family:system-ui,sans-serif;background:#e7f0e9;color:#15263b;margin:0;padding:20px;max-width:560px;margin:auto}
h1{font-size:1.6rem;margin:0 0 4px}h2{font-size:1.05rem;margin:18px 0 6px}ul{list-style:none;padding:0;margin:0;background:#fff;border-radius:16px;overflow:hidden}
li{padding:12px 16px;border-top:1px solid #dde8df}li:first-child{border-top:0}.m{color:#5e6f66;font-size:.9rem}</style></head>
<body><h1>${esc(trip.name)}</h1><p class="m">${esc(trip.startDate)} to ${esc(trip.endDate)} · ${people}</p>
${total}${sections || '<p class="m">Nothing planned yet.</p>'}
<p class="m" style="margin-top:24px">Read-only copy made with SeeUNever. Passport numbers, emergency contacts and confirmation codes are not included.</p></body></html>`;
}
