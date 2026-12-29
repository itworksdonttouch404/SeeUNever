// Money ledger: deterministic allocation, multi-currency conversion, balances and settlement.
// No AI, no network. Every amount is an integer number of cents (minor units).
import { parseBookingText } from './logic.js';

export const ME = 'me';
export const DEFAULT_BASE = 'MYR';
export const PAY_METHODS = ['Card', 'Cash', 'Other'];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const uid = () => Math.random().toString(36).slice(2, 10);
export const fmt = (cents) => (Math.round(cents) / 100).toFixed(2);

// Splits total into equal parts. The first (total mod n) people get one extra cent.
export function allocateEqual(total, ids) {
  const n = ids.length;
  if (!n) return [];
  const base = Math.floor(total / n);
  let rem = total - base * n;
  return ids.map((person) => {
    const cents = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem -= 1;
    return { person, cents };
  });
}

// Splits total by weights (largest-remainder method). Result always sums to total exactly.
export function allocateWeighted(total, list) {
  const W = list.reduce((s, x) => s + x.weight, 0);
  if (W <= 0) return allocateEqual(total, list.map((x) => x.person));
  const raw = list.map((x) => {
    const exact = (total * x.weight) / W;
    const floor = Math.floor(exact);
    return { person: x.person, cents: floor, frac: exact - floor };
  });
  let rem = total - raw.reduce((s, x) => s + x.cents, 0);
  const order = raw.map((_, i) => i).sort((a, b) => raw[b].frac - raw[a].frac || a - b);
  for (const i of order) {
    if (rem <= 0) break;
    raw[i].cents += 1;
    rem -= 1;
  }
  return raw.map(({ person, cents }) => ({ person, cents }));
}

export function peopleOf(trip) {
  return [ME, ...trip.travelers.map((t) => t.id)];
}

export function personName(trip, id) {
  if (id === ME) return 'You';
  return trip.travelers.find((t) => t.id === id)?.name || 'Someone';
}

export function resolvePerson(name, trip) {
  const n = String(name).trim().toLowerCase();
  if (['me', 'you', 'myself'].includes(n)) return ME;
  const t = trip.travelers.find((x) => x.name.trim().toLowerCase() === n);
  return t ? t.id : null;
}

export function toCents(text) {
  const v = Number(String(text).replace(/,/g, ''));
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null;
}

// "Pad thai 12.50: Ali, Mum"  (people optional; no names = everyone)
export function parseItemLines(text, trip) {
  const items = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(.+?)\s+([\d.,]+)\s*(?::\s*(.+))?$/);
    if (!m) return { error: `Could not read "${line}". Use: Name 12.50: Ali, Mum` };
    const cents = toCents(m[2]);
    if (cents === null) return { error: `Could not read the amount in "${line}".` };
    let people = null;
    if (m[3]) {
      people = [];
      for (const n of m[3].split(',')) {
        const id = resolvePerson(n, trip);
        if (!id) return { error: `Unknown name "${n.trim()}". Use a traveller's name or "me".` };
        if (!people.includes(id)) people.push(id);
      }
    }
    items.push({ name: m[1].trim(), cents, people });
  }
  return { items };
}

// "Ali 30" (amounts) or "Ali 50%" (percentages); never both.
export function parseSplitLines(text, trip) {
  const rows = [];
  let kind = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(.+?)\s+([\d.,]+)\s*(%)?$/);
    if (!m) return { error: `Could not read "${line}". Use: Ali 30 or Ali 50%` };
    const k = m[3] ? 'percent' : 'amount';
    if (kind && kind !== k) return { error: 'Use either amounts or percentages, not both.' };
    kind = k;
    const person = resolvePerson(m[1], trip);
    if (!person) return { error: `Unknown name "${m[1].trim()}".` };
    if (rows.some((r) => r.person === person)) return { error: `${m[1].trim()} is listed twice.` };
    const value = k === 'percent' ? Number(m[2]) : toCents(m[2]);
    if (value === null) return { error: `Could not read "${line}".` };
    rows.push({ person, value });
  }
  return { kind: kind || 'amount', rows };
}

// Builds a validated expense. input.amountCents is the original total in input.currency.
export function buildExpense(input, trip) {
  const fail = (error) => ({ ok: false, error });
  const people = peopleOf(trip);
  const base = trip.baseCurrency || DEFAULT_BASE;
  const amountCents = Math.round(num(input.amountCents));
  if (!String(input.title || '').trim()) return fail('Add a name for this expense.');
  if (!(amountCents > 0)) return fail('Enter an amount above zero.');
  if (!input.date) return fail('Pick a date.');
  if (!people.includes(input.paidBy)) return fail('Choose who paid.');
  const currency = String(input.currency || base).trim().toUpperCase();
  let rate = 1;
  if (currency !== base) {
    rate = Number(input.rate);
    if (!(rate > 0)) return fail(`Enter the rate: ${base} per 1 ${currency}.`);
  }
  const baseCents = Math.round(amountCents * rate);
  const mode = input.mode || 'equal';
  let shares;

  if (mode === 'equal') {
    const ids = (input.selected && input.selected.length ? input.selected : people).filter((p) => people.includes(p));
    shares = allocateEqual(amountCents, ids);
  } else if (mode === 'items') {
    const items = input.items || [];
    if (!items.length) return fail('Add at least one item line.');
    const tax = Math.round(num(input.tax));
    const svc = Math.round(num(input.serviceCharge));
    const itemsSum = items.reduce((s, i) => s + i.cents, 0);
    if (itemsSum + tax + svc !== amountCents) {
      return fail(`Items, tax and service add up to ${fmt(itemsSum + tax + svc)}, but the total is ${fmt(amountCents)}.`);
    }
    const sub = new Map();
    items.forEach((it) => {
      const ids = it.people && it.people.length ? it.people : people;
      allocateEqual(it.cents, ids).forEach(({ person, cents }) => sub.set(person, (sub.get(person) || 0) + cents));
    });
    const extra = new Map(allocateWeighted(tax + svc, [...sub.entries()].map(([person, cents]) => ({ person, weight: cents })))
      .map((x) => [x.person, x.cents]));
    shares = [...sub.keys()].map((person) => ({ person, cents: sub.get(person) + (extra.get(person) || 0) }));
  } else if (mode === 'custom') {
    const rows = input.custom || [];
    if (!rows.length) return fail('Add a split line for each person.');
    if (input.customKind === 'percent') {
      const pct = rows.reduce((s, r) => s + r.value, 0);
      if (Math.abs(pct - 100) > 0.0001) return fail(`Percentages add up to ${pct}%, not 100%.`);
      shares = allocateWeighted(amountCents, rows.map((r) => ({ person: r.person, weight: r.value })));
    } else {
      const sum = rows.reduce((s, r) => s + r.value, 0);
      if (sum !== amountCents) return fail(`Shares add up to ${fmt(sum)}, but the total is ${fmt(amountCents)}.`);
      shares = rows.map((r) => ({ person: r.person, cents: r.value }));
    }
  } else {
    return fail('Unknown split type.');
  }
  shares = shares.filter((s) => s.cents > 0);
  if (!shares.length) return fail('Nobody is sharing this expense.');

  let payments;
  if (input.payments && input.payments.length) {
    const sum = input.payments.reduce((s, p) => s + p.cents, 0);
    if (sum !== amountCents) return fail(`Payments add up to ${fmt(sum)}, but the total is ${fmt(amountCents)}.`);
    payments = input.payments.filter((p) => p.cents > 0);
  } else {
    payments = [{ person: input.paidBy, cents: amountCents }];
  }

  const baseShares = allocateWeighted(baseCents, shares.map((s) => ({ person: s.person, weight: s.cents })));
  const basePayments = allocateWeighted(baseCents, payments.map((p) => ({ person: p.person, weight: p.cents })));

  return {
    ok: true,
    expense: {
      id: input.id || uid(),
      title: String(input.title).trim(),
      merchant: String(input.merchant || '').trim(),
      date: input.date,
      category: input.category || 'Other',
      paymentMethod: input.paymentMethod || 'Other',
      notes: String(input.notes || '').trim(),
      currency,
      amountCents,
      rate,
      baseCurrency: base,
      baseCents,
      payments,
      shares,
      basePayments,
      baseShares,
      mode,
      items: mode === 'items' ? input.items : [],
      tax: Math.round(num(input.tax)),
      serviceCharge: Math.round(num(input.serviceCharge)),
      attachmentId: input.attachmentId ?? null,
      attachmentName: input.attachmentName ?? null,
      amount: amountCents / 100,
    },
  };
}

// Brings an expense saved by an older version into the current shape. Nothing is lost.
export function upgradeExpense(e, trip) {
  if (e.amountCents !== undefined) return e;
  const base = trip.baseCurrency || DEFAULT_BASE;
  const people = peopleOf(trip);
  const amountCents = Math.round(num(e.amount) * 100);
  const among = (e.split && e.split.length ? e.split : people).filter((p) => people.includes(p));
  const shares = allocateEqual(amountCents, among.length ? among : people);
  const payer = people.includes(e.payer) ? e.payer : ME;
  return {
    id: e.id, title: e.title || 'Expense', merchant: '', date: e.date, category: e.category || 'Other',
    paymentMethod: 'Other', notes: '', currency: base, amountCents, rate: 1, baseCurrency: base,
    baseCents: amountCents, payments: [{ person: payer, cents: amountCents }], shares,
    basePayments: [{ person: payer, cents: amountCents }],
    baseShares: shares.map((s) => ({ ...s })), mode: 'equal', items: [], tax: 0, serviceCharge: 0,
    attachmentId: null, attachmentName: null, amount: amountCents / 100,
  };
}

export function upgradeTrip(trip) {
  return {
    ...trip,
    baseCurrency: trip.baseCurrency || DEFAULT_BASE,
    reimbursements: trip.reimbursements || [],
    expenses: (trip.expenses || []).map((e) => upgradeExpense(e, trip)),
  };
}

// Per-person totals in base currency cents. Recorded reimbursements move money between people.
// net > 0: is owed money. net < 0: owes money.
export function ledger(trip) {
  const people = peopleOf(trip);
  const row = Object.fromEntries(people.map((p) => [p, { person: p, paid: 0, owed: 0, sent: 0, received: 0, net: 0, status: 'settled' }]));
  trip.expenses.forEach((e) => {
    e.basePayments.forEach((p) => { if (row[p.person]) row[p.person].paid += p.cents; });
    e.baseShares.forEach((s) => { if (row[s.person]) row[s.person].owed += s.cents; });
  });
  (trip.reimbursements || []).forEach((r) => {
    if (row[r.from]) row[r.from].sent += r.cents;
    if (row[r.to]) row[r.to].received += r.cents;
  });
  return people.map((p) => {
    const r = row[p];
    r.net = r.paid - r.owed + r.sent - r.received;
    const touched = r.sent > 0 || r.received > 0;
    r.status = r.net === 0 ? 'settled' : touched ? 'partially settled' : 'unsettled';
    return r;
  });
}

// Fewest-transfer plan (largest creditor and debtor matched first). Deterministic.
export function settlePlan(rows) {
  const debtors = rows.filter((r) => r.net < 0).map((r) => ({ person: r.person, cents: -r.net }));
  const creditors = rows.filter((r) => r.net > 0).map((r) => ({ person: r.person, cents: r.net }));
  debtors.sort((a, b) => b.cents - a.cents);
  creditors.sort((a, b) => b.cents - a.cents);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const c = Math.min(debtors[i].cents, creditors[j].cents);
    if (c > 0) out.push({ from: debtors[i].person, to: creditors[j].person, cents: c });
    debtors[i].cents -= c;
    creditors[j].cents -= c;
    if (debtors[i].cents === 0) i += 1;
    if (creditors[j].cents === 0) j += 1;
  }
  return out;
}

export function summary(trip) {
  const rows = ledger(trip);
  const base = trip.baseCurrency || DEFAULT_BASE;
  const totalBase = trip.expenses.reduce((s, e) => s + e.baseCents, 0);
  const cat = new Map();
  const cur = new Map();
  trip.expenses.forEach((e) => {
    cat.set(e.category, (cat.get(e.category) || 0) + e.baseCents);
    cur.set(e.currency, (cur.get(e.currency) || 0) + e.amountCents);
  });
  const byCategory = [...cat.entries()].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total);
  const byCurrency = [...cur.entries()].map(([currency, total]) => ({ currency, total })).sort((a, b) => b.total - a.total);
  const recent = [...trip.expenses].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 5);
  return { baseCurrency: base, totalBase, byCategory, byCurrency, recent, rows, transfers: settlePlan(rows) };
}

// Same date, same currency, same amount and same merchant or name = probable duplicate.
export function findDuplicate(trip, cand) {
  const key = (s) => String(s || '').trim().toLowerCase();
  return trip.expenses.find((e) => e.id !== cand.id && e.date === cand.date && e.currency === cand.currency
    && e.amountCents === cand.amountCents && key(e.merchant || e.title) === key(cand.merchant || cand.title)) || null;
}

// Suggests values from pasted or uploaded text receipts. Never saved without the user checking.
const SYMBOLS = [[/\bRM\b|RM\s?\d/, 'MYR'], [/£/, 'GBP'], [/€/, 'EUR'], [/\$/, 'USD'], [/¥/, 'JPY']];
export function parseReceiptText(text = '') {
  const lines = String(text).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const amountOn = (re) => {
    const hits = lines.filter((l) => re.test(l)).map((l) => l.match(/\d[\d,]*(?:\.\d{1,2})?/g)).filter(Boolean);
    if (!hits.length) return null;
    const last = hits[hits.length - 1].slice(-1)[0];
    return toCents(last);
  };
  const d = parseBookingText(text);
  let currency = null;
  for (const [re, code] of SYMBOLS) { if (re.test(text)) { currency = code; break; } }
  const code = text.match(/\b(MYR|GBP|USD|EUR|SGD|JPY|THB|AUD)\b/);
  if (code) currency = code[1];
  const merchant = lines.find((l) => /[A-Za-z]{3}/.test(l) && !/total|tax|gst|sst|vat|date|receipt|invoice|tel|www|service|change|cash|card/i.test(l)) || '';
  return {
    merchant,
    date: d.date || null,
    currency,
    subtotalCents: amountOn(/sub\s*-?\s*total/i),
    taxCents: amountOn(/\b(tax|gst|sst|vat)\b/i),
    serviceCents: amountOn(/service|\bsvc\b/i),
    totalCents: amountOn(/^(?!.*sub).*\btotal\b/i),
  };
}

// What is still owed from one person to another, in base cents (0 if nothing).
export function transferBetween(trip, from, to) {
  return settlePlan(ledger(trip)).find((t) => t.from === from && t.to === to)?.cents || 0;
}

// Records money actually paid. Partial amounts are allowed, up to what is owed.
export function recordReimbursement(trip, { from, to, cents, date, id }) {
  if (!(cents > 0) || from === to) return { ok: false, error: 'Enter an amount above zero.' };
  const max = transferBetween(trip, from, to);
  if (!max) return { ok: false, error: 'Nothing is owed between these two people.' };
  if (cents > max) return { ok: false, error: `Only ${fmt(max)} is owed. Enter up to that amount.` };
  trip.reimbursements = [...(trip.reimbursements || []), { id: id || uid(), from, to, cents, date }];
  return { ok: true };
}

// Line items from a text receipt: "Pad thai 12.50" per line. Totals and tax lines are skipped.
const NOT_ITEM = /total|sub-?total|tax|gst|sst|vat|service|\bsvc\b|change|cash|visa|master|card|rounding|discount|tel|date|receipt|invoice|thank|amount due|balance/i;
export function parseReceiptItems(text = '') {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^(.*?[A-Za-z].*?)\s+(?:RM\s*|[£$€]\s*)?(\d{1,6}[.,]\d{2})$/);
    if (!m || NOT_ITEM.test(line)) continue;
    const cents = toCents(m[2].replace(',', '.'));
    if (cents > 0) out.push({ name: m[1].replace(/\s+/g, ' ').trim(), cents });
  }
  return out;
}
