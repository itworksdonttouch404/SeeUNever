import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passportStatus, walkMinutes, dayWalkPlan, parseBackup } from '../logic.js';

test('passport valid well beyond the trip is ok', () => {
  assert.equal(passportStatus('2029-01-01', '2027-04-10', '2026-12-29'), 'ok');
});

test('passport that expires during the trip is flagged', () => {
  assert.equal(passportStatus('2027-01-01', '2027-04-10', '2026-12-29'), 'expires-during-trip');
});

test('passport expiring within 6 months of today warns', () => {
  assert.equal(passportStatus('2027-03-01', '2027-02-01', '2026-12-29'), 'warn');
});

test('passport already expired shows expired, not ok', () => {
  assert.equal(passportStatus('2026-06-01', '2027-04-10', '2026-12-29'), 'expired');
});

test('walk minutes at 80 m per minute, zero for missing or negative', () => {
  assert.equal(walkMinutes(800), 10);
  assert.equal(walkMinutes(undefined), 0);
  assert.equal(walkMinutes(null), 0);
  assert.equal(walkMinutes(-50), 0);
});

test('day plan flags stops over the walking limit and suggests rest after 15 minutes', () => {
  const items = [
    { id: 'a', walkToNextMeters: 300 },
    { id: 'b', walkToNextMeters: 500 },
    { id: 'c', walkToNextMeters: 1300 },
    { id: 'd' },
  ];
  const plan = dayWalkPlan(items, 400);
  assert.equal(plan.totalMeters, 2100);
  assert.deepEqual(plan.overLimit, [1, 2]);
  assert.deepEqual(plan.restAfter, [2]);
});

test('day plan handles empty and missing walking data without crashing', () => {
  assert.deepEqual(dayWalkPlan([], 400), { totalMeters: 0, overLimit: [], restAfter: [] });
  const plan = dayWalkPlan([{ id: 'x', walkToNextMeters: 'abc' }], 400);
  assert.equal(plan.totalMeters, 0);
});

test('backup parse accepts a valid trip file', () => {
  const text = JSON.stringify({ version: 1, trip: { name: 'Manchester', items: [], travelers: [] } });
  const r = parseBackup(text);
  assert.equal(r.ok, true);
  assert.equal(r.data.trip.name, 'Manchester');
});

test('backup parse rejects corrupted or wrong-format files with a message', () => {
  assert.equal(parseBackup('{not json').ok, false);
  assert.equal(parseBackup(JSON.stringify({ hello: 1 })).ok, false);
  const r = parseBackup(JSON.stringify({ version: 1, trip: 'oops' }));
  assert.equal(r.ok, false);
  assert.ok(typeof r.error === 'string' && r.error.length > 0);
});

import { daysUntil, tripStatus, countdownText, totalSpent, packingProgress, migrateV1, parseBackupV2 } from '../logic.js';

test('days until counts whole days, negative when in the past', () => {
  assert.equal(daysUntil('2026-12-29', '2027-01-03'), 5);
  assert.equal(daysUntil('2027-01-03', '2026-12-29'), -5);
});

test('trip status: upcoming, active, completed by date', () => {
  const t = { startDate: '2027-04-03', endDate: '2027-04-10' };
  assert.equal(tripStatus(t, '2026-12-29'), 'upcoming');
  assert.equal(tripStatus(t, '2027-04-05'), 'active');
  assert.equal(tripStatus(t, '2027-04-11'), 'completed');
});

test('manual completion wins over date', () => {
  const t = { startDate: '2027-04-03', endDate: '2027-04-10', completedAt: '2027-01-01' };
  assert.equal(tripStatus(t, '2026-12-29'), 'completed');
});

test('countdown copy for each state, with singular day', () => {
  const t = { startDate: '2027-04-03', endDate: '2027-04-10' };
  assert.equal(countdownText(t, '2027-04-02'), '1 day until nobody can reach me');
  assert.equal(countdownText(t, '2026-12-29'), '95 days until nobody can reach me');
  assert.equal(countdownText(t, '2027-04-05'), 'Disappearance in progress. Ignore your inbox. ✈️');
  assert.equal(countdownText(t, '2027-04-11'), 'Disappearance successfully completed ✅');
});

test('total spent sums numeric costs only', () => {
  assert.equal(totalSpent([{ cost: 120 }, { cost: '50' }, { cost: 30.5 }, {}]), 200.5);
  assert.equal(totalSpent([]), 0);
});

test('packing progress counts done items', () => {
  assert.deepEqual(packingProgress([{ done: true }, { done: false }, { done: true }]), { done: 2, total: 3 });
  assert.deepEqual(packingProgress([]), { done: 0, total: 0 });
});

test('migrate a v1 single trip into a v2 trip with new fields', () => {
  const v1 = { name: 'Manchester', startDate: '2027-04-03', endDate: '2027-04-10', walkLimitMeters: 400,
    travelers: [{ id: 'a', name: 'Me' }], items: [{ id: 'i', title: 'Hotel', cost: undefined }] };
  const t = migrateV1(v1, 'id-1');
  assert.equal(t.id, 'id-1');
  assert.equal(t.name, 'Manchester');
  assert.equal(t.items[0].cost, 0);
  assert.deepEqual(t.packing, []);
  assert.equal(t.budget, null);
});

test('backup v2 accepts a trips array and rejects bad shapes', () => {
  const ok = parseBackupV2(JSON.stringify({ version: 2, trips: [{ id: '1', name: 'A', items: [], travelers: [] }] }));
  assert.equal(ok.ok, true);
  assert.equal(parseBackupV2(JSON.stringify({ version: 2, trips: 'x' })).ok, false);
  assert.equal(parseBackupV2('nope').ok, false);
});
