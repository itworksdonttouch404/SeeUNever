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
