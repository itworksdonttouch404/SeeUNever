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
