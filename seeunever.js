import {
  passportStatus, dayWalkPlan, walkMinutes, parseBackup, parseBackupV2, migrateV1, normalizeTrip as baseNormalize,
  tripStatus, countdownText, daysUntil, totalSpent, expensesTotal, spendByCategory, splitBalances, settle,
  readiness, packingProgress, PACK_CATEGORIES, EXPENSE_CATEGORIES, ME,
  remindersFor, todaysItems, parseBookingText, buildShareHtml,
} from './logic.js';
import { loadState, saveState, clearAllState, saveFile, getFile, deleteFile } from './storage.js';
import { ICON, typeIcon, TYPE_CLASS, SLIDES_ART } from './icons.js';
import {
  ME as LEDGER_ME, upgradeTrip, peopleOf, summary, buildExpense, findDuplicate, recordReimbursement,
  parseItemLines, parseSplitLines, parseReceiptText, parseReceiptItems, transferBetween, toCents, fmt, PAY_METHODS,
} from './ledger.js';

const view = document.getElementById('view');
const sheet = document.getElementById('sheet');
const fab = document.getElementById('fab');
fab.innerHTML = ICON.plus;
const nav = document.getElementById('nav');
const TYPES = ['Flight', 'Hotel', 'Transport', 'Activity', 'Restaurant', 'Other'];
const ONBOARD_KEY = 'seeunever.onboarded';
const TILE_TONES = ['t-sky', 't-sage', 't-peach', 't-lilac'];

const normalizeTrip = (t) => upgradeTrip(baseNormalize(t));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayIso = () => new Date().toISOString().slice(0, 10);
const uid = () => Math.random().toString(36).slice(2, 10);
const money = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const cents = (c) => (c / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Screen-level choices kept between renders (not saved).
const ui = { planFilter: 'All', tripQuery: '', searchQuery: '', searchKind: 'All' };

// ---------- State ----------
let state = { version: 3, activeTripId: null, trips: [] };

function initState() {
  const loaded = loadState();
  if (loaded?.state) {
    const wasVersion = loaded.state.version;
    state = loaded.state;
    state.trips = (state.trips || []).map(normalizeTrip);
    if (wasVersion !== 3) { state.version = 3; persist(); }
  } else if (loaded?.legacyTrip) {
    // One-time move from the single-trip version. Nothing is lost.
    const trip = normalizeTrip(migrateV1(loaded.legacyTrip, uid()));
    state = { version: 3, activeTripId: trip.id, trips: [trip] };
    persist();
  }
  state.version = 3;
}

function persist() {
  if (!saveState(state)) toast("Couldn't save. Your phone may be full. Export a backup now.");
}

const cur = () => state.trips.find((t) => t.id === state.activeTripId) || state.trips[0] || null;
const findItem = (trip, id) => trip?.items.find((x) => x.id === id);

function setCurrent(id) {
  state.activeTripId = id;
  persist();
}

function sortedItems(trip) {
  return [...trip.items].sort((a, b) => {
    const ka = `${a.date || '9999-99-99'} ${a.time || ''}`;
    const kb = `${b.date || '9999-99-99'} ${b.time || ''}`;
    return ka.localeCompare(kb);
  });
}

function groupBy(items, key) {
  const groups = {};
  items.forEach((it) => { (groups[it[key] || 'No date'] ||= []).push(it); });
  return groups;
}

const allSpent = (trip) => summary(trip).totalBase / 100;
const people = (trip) => [ME, ...trip.travelers.map((t) => t.id)];
const personName = (trip, id) => (id === ME ? 'You' : (trip.travelers.find((t) => t.id === id)?.name || 'Someone'));

function dayTitle(trip, iso) {
  if (iso === 'No date') return 'No date';
  const n = daysUntil(trip.startDate, iso) + 1;
  const weekday = new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return n >= 1 && iso <= trip.endDate ? `Day ${n} · ${weekday}` : weekday;
}

const toneFor = (id = '') => TILE_TONES[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % TILE_TONES.length];

// ---------- Small UI helpers ----------
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 3500);
}

function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-inner">${html}</div>`;
  sheet.hidden = false;
}
function closeSheet() { sheet.hidden = true; sheet.innerHTML = ''; }

const btnIcon = (name) => `<span class="ic">${ICON[name]}</span>`;

function emptyState(icon, title, body, action = '') {
  return `<div class="empty"><div class="empty-art">${icon}</div><h2>${title}</h2><p>${body}</p>${action}</div>`;
}

// Header for sub-screens: back arrow, centred title, optional action on the right.
function topbar(title, back = '#home', right = '') {
  return `<header class="topbar">
    <a class="round-btn" href="${back}" aria-label="Back">${ICON.back}</a>
    <span class="title">${esc(title)}</span>
    ${right || '<span style="width:44px" aria-hidden="true"></span>'}
  </header>`;
}

function renderNoTrip() {
  view.innerHTML = `<h1 class="large-title">Trips</h1>` + emptyState(ICON.plane, 'No trip yet',
    'Plan a trip first, then everything else has a home.',
    `<a class="cta wide" href="#new">${btnIcon('plus')} Plan your escape</a>`);
}

function statusPill(status) {
  const map = { upcoming: ['Upcoming', 'sky'], active: ['In progress', 'orange'], completed: ['Completed', 'navy'] };
  const [label, cls] = map[status];
  return `<span class="pill ${cls}">${label}</span>`;
}

const STATUS_LABEL = {
  ok: ['Good to go', 'sky'],
  warn: ['Renew soon', 'orange'],
  'expires-during-trip': ['Expires mid-trip', 'orange'],
  expired: ['Expired', 'orange'],
};

const ITEM_STATUS = {
  planned: { label: 'Planned', icon: '' },
  done: { label: 'Done', icon: ICON.check },
  skipped: { label: 'Skipped', icon: ICON.x },
};
const NEXT_STATUS = { planned: 'done', done: 'skipped', skipped: 'planned' };

// ---------- Cover photos (optional, stored on the device) ----------
// Fills every element with data-cover from the file store.
async function hydrateCovers() {
  const els = view.querySelectorAll('[data-cover]');
  for (const el of els) {
    const rec = await getFile(el.dataset.cover).catch(() => null);
    if (rec && el.isConnected) el.style.backgroundImage = `url("${URL.createObjectURL(rec.blob)}")`;
  }
}

const thumb = (type) => `<span class="thumb ${TYPE_CLASS[type] || 'other'}">${typeIcon(type)}</span>`;

// ---------- Home ----------
function renderHome() {
  const trip = cur();
  if (!trip) {
    view.innerHTML = `<div class="hero-card" style="margin-top:14px"><div class="hero-text"><h1>Where are we disappearing to?</h1><p>Plan your first escape.</p></div></div>
      <a class="cta wide" href="#new" style="margin-top:14px">${btnIcon('plus')} Plan your escape</a>`;
    return;
  }
  const today = todayIso();
  const status = tripStatus(trip, today);
  const days = daysUntil(trip.startDate, trip.endDate) + 1;
  const next = sortedItems(trip).find((it) => it.status !== 'done' && (!it.date || it.date >= today));
  const ready = readiness(trip, today);
  const spent = allSpent(trip);

  let bottom = '';
  if (status === 'completed') {
    const doneCount = trip.items.filter((i) => i.status === 'done').length;
    bottom = `<section class="recap-card">
      <h2>Disappearance successfully completed</h2>
      <p>${plural(days, 'day')} away · ${doneCount} of ${trip.items.length} done · ${cents(spent * 100)} spent</p>
      ${trip.completedAt ? `<button class="ghost" data-act="reopen">Reopen this trip</button>` : ''}
    </section>`;
  } else if (!trip.completedAt) {
    bottom = `<button class="ghost wide" style="margin-top:14px" data-act="mark-complete">Mark as completed</button>`;
  }

  const alerts = remindersFor(trip, Date.now(), today);
  maybeNotify(alerts);
  view.innerHTML = `
    <header class="topbar"><a class="round-btn" href="#trips" aria-label="All trips">${ICON.trips}</a>
      <span class="title">${esc(trip.name)}</span>
      <a class="round-btn" href="#search" aria-label="Search">${ICON.search}</a></header>

    ${todayBlock(trip, alerts, todaysItems(trip, today), status)}
    <div class="hero-card" ${trip.coverId ? `data-cover="${trip.coverId}"` : ''}>
      <div class="hero-text"><h1>${esc(trip.name)}</h1><p>${esc(countdownText(trip, today))}</p></div>
    </div>

    <div class="stats">
      <div class="stat"><b>${days}</b><span>Days</span></div>
      <div class="stat"><b>${trip.items.length}</b><span>Bookings</span></div>
      <div class="stat"><b>${trip.travelers.length}</b><span>Travellers</span></div>
    </div>

    <section class="block">
      <div class="section-head"><h2>Ready to go?</h2><span class="muted">${ready.percent}%</span></div>
      <div class="bar"><span style="width:${ready.percent}%"></span></div>
      <div class="group">
        ${ready.checks.map((c) => `<a class="li check-row ${c.done ? 'done' : ''}" href="${c.go}">
          <span class="status-btn ${c.done ? 'done' : ''}">${c.done ? ICON.check : ''}</span>
          <span class="grow">${c.label}</span>
          ${c.done ? '' : `<span class="ic">${ICON.arrow}</span>`}
        </a>`).join('')}
      </div>
    </section>

    <section class="block">
      <div class="section-head"><h2>Next up</h2></div>
      ${next ? `<a class="group li" href="#item/${next.id}">
        ${thumb(next.type)}
        <span class="grow"><b>${esc(next.title)}</b>
        <span class="muted">${esc(next.date || 'No date')}${next.time ? ' · ' + esc(next.time) : ''}</span></span>
        <span class="ic">${ICON.arrow}</span></a>`
        : `<p class="muted">Nothing next. Enjoy the quiet.</p>`}
    </section>

    <div class="quick">
      <button class="quick-btn" data-act="add-item"><span class="ic">${ICON.calendar}</span>Add to plan</button>
      <button class="quick-btn" data-act="add-expense"><span class="ic">${ICON.wallet}</span>Add expense</button>
      <button class="quick-btn" data-act="add-traveler"><span class="ic">${ICON.people}</span>Add traveller</button>
    </div>
    ${bottom}`;
}

// ---------- Trips ----------
function renderTrips() {
  const today = todayIso();
  const q = ui.tripQuery.trim().toLowerCase();
  const matches = (t) => !q || t.name.toLowerCase().includes(q);
  const live = state.trips.filter((t) => tripStatus(t, today) !== 'completed' && matches(t));
  const past = state.trips.filter((t) => tripStatus(t, today) === 'completed' && matches(t));
  const tile = (t, i) => `<button class="tile ${t.coverId ? '' : toneFor(t.id)}" data-act="open-trip" data-id="${t.id}"
      ${t.coverId ? `data-cover="${t.coverId}"` : ''} aria-label="Open ${esc(t.name)}"><b>${esc(t.name)}</b></button>`;
  const row = (t) => `<button class="li trip-row" data-act="open-trip" data-id="${t.id}">
      ${t.coverId ? `<span class="thumb cover-thumb" data-cover="${t.coverId}"></span>` : `<span class="thumb other">${typeIcon('Other')}</span>`}
      <span class="grow"><b>${esc(t.name)}</b>
      <span class="muted">${esc(t.startDate)} to ${esc(t.endDate)}</span>
      <span class="muted">${esc(countdownText(t, today))}</span></span>
      ${statusPill(tripStatus(t, today))}
    </button>`;
  view.innerHTML = `<h1 class="large-title">My trips</h1>
    <label class="search">${ICON.search}<input id="trip-search" type="search" placeholder="Search trips" value="${esc(ui.tripQuery)}" aria-label="Search trips"></label>
    <a class="cta wide" href="#new">${btnIcon('plus')} Plan your escape</a>
    ${live.length ? `<section class="block"><div class="section-head"><h2>Upcoming disappearances</h2></div>
      <div class="tiles">${live.map(tile).join('')}</div></section>` : ''}
    ${past.length ? `<section class="block"><div class="section-head"><h2>Past escapes</h2></div><div class="group">${past.map(row).join('')}</div></section>` : ''}
    ${!live.length && !past.length ? `<p class="muted" style="margin-top:18px">No trips match that search.</p>` : ''}`;
}

function renderNew() {
  view.innerHTML = topbar('New trip', '#trips') + `<h1 class="large-title">Plan your escape</h1>
    <p class="lede">Name it, pick the dates, and we'll handle the rest.</p>
    <form id="trip-form" class="form">
      <label class="field">Trip name<input name="name" required placeholder="Manchester, UK"></label>
      <label class="field">Leaving<input name="startDate" type="date" required></label>
      <label class="field">Back home<input name="endDate" type="date" required></label>
      <label class="field">Max walk between stops (metres)<input name="walkLimitMeters" type="number" min="50" step="50" value="400"></label>
      <label class="field"><span>Cover photo <span class="muted">(optional)</span></span><input name="cover" type="file" accept="image/*"></label>
      <button type="submit" class="cta wide">${btnIcon('plane')} Lock it in</button>
    </form>`;
}

// ---------- Plan: itinerary (list) and walking ----------
function renderPlan(mode = 'list') {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const all = sortedItems(trip);
  const doneCount = trip.items.filter((i) => i.status === 'done').length;
  const dayKeys = Object.keys(groupBy(all, 'date'));
  const header = `<h1 class="large-title">Plan</h1>
    <p class="lede">${esc(trip.name)} · ${doneCount} of ${trip.items.length} done</p>
    <div class="seg" role="tablist">
      <a href="#plan" class="${mode === 'list' ? 'on' : ''}" role="tab">Itinerary</a>
      <a href="#plan/walk" class="${mode === 'walk' ? 'on' : ''}" role="tab">Walking</a>
    </div>`;

  if (mode === 'walk') {
    const byDay = groupBy(all, 'date');
    view.innerHTML = header + (dayKeys.length ? dayKeys.map((d) => {
      const items = byDay[d];
      const plan = dayWalkPlan(items, trip.walkLimitMeters);
      return `<section class="block"><div class="section-head"><h2>${esc(dayTitle(trip, d))}</h2>
        <span class="muted">${Math.round(plan.totalMeters)} m · ${Math.round(walkMinutes(plan.totalMeters))} min</span></div>
        <div class="group">${items.map((it, i) => {
          const walk = it.walkToNextMeters || 0;
          const flag = plan.overLimit.includes(i) ? '<span class="pill orange">Too far, take a taxi</span>'
            : plan.restAfter.includes(i) ? '<span class="pill sky">Rest stop suggested</span>' : '';
          return `<a class="li" href="#item/${it.id}">
            <span class="li-time">${esc(it.time || '—')}</span>
            <span class="grow"><b>${esc(it.title)}</b>
            <span class="muted">${walk ? `Walk ${Math.round(walkMinutes(walk))} min (${walk} m) to next stop` : 'No walk noted'}</span>
            ${flag ? `<span>${flag}</span>` : ''}</span></a>`;
        }).join('')}</div></section>`;
    }).join('') : emptyState(ICON.steps, 'No walks yet', 'Add a booking and how far it is to the next stop.'));
    return;
  }

  const filter = ui.planFilter;
  const shown = filter === 'All' ? all : all.filter((it) => it.type === filter);
  const byDay = groupBy(shown, 'date');
  const days = Object.keys(byDay);
  view.innerHTML = header +
    `<div class="chips" role="group" aria-label="Filter by type">
      ${['All', ...TYPES].map((t) => `<button class="chip ${filter === t ? 'on' : ''}" data-act="plan-filter" data-id="${t}">${t}</button>`).join('')}
    </div>` +
    (dayKeys.length ? `<div class="chips" aria-label="Days">${dayKeys.map((d, i) =>
      `<button class="chip" data-act="jump-day" data-id="day-${i}">${esc(d === 'No date' ? 'No date' : 'Day ' + (daysUntil(trip.startDate, d) + 1))}</button>`).join('')}</div>` : '') +
    (days.length ? days.map((d, di) => `<section class="block" id="day-${dayKeys.indexOf(d)}">
        <div class="section-head"><h2>${esc(dayTitle(trip, d))}</h2></div>
        <div class="group">` + byDay[d].map((it) => {
          const st = ITEM_STATUS[it.status] || ITEM_STATUS.planned;
          const sub = [it.place].filter(Boolean).map(esc).join(' · ');
          return `<div class="li-wrap ${it.status}">
            <div class="li">
              <button class="status-btn ${it.status}" data-act="cycle-status" data-id="${it.id}" aria-label="${st.label}. Tap to change">${st.icon}</button>
              <a class="li-main" href="#item/${it.id}">
                <span class="li-time">${esc(it.time || '—')}</span>
                <span class="grow"><b>${esc(it.title)}</b>${sub ? `<span class="muted">${sub}</span>` : ''}</span>
                ${thumb(it.type)}
              </a>
            </div></div>`;
        }).join('') + `</div></section>`).join('')
      : emptyState(ICON.calendar, filter === 'All' ? 'Nothing on the plan yet' : `No ${filter.toLowerCase()} bookings`,
        filter === 'All' ? 'Add a flight, a hotel or an activity. Tap + to start.' : 'Try another filter.'));
}

// ---------- Booking detail (full screen) ----------
function renderItem(id) {
  const trip = cur();
  const it = findItem(trip, id);
  if (!it) { location.hash = '#plan'; return; }
  const st = ITEM_STATUS[it.status] || ITEM_STATUS.planned;
  const next = NEXT_STATUS[it.status || 'planned'];
  const rows = [
    ['Date', it.date || '—'], ['Time', it.time || '—'], ['Place', it.place || '—'],
    ['Confirmation', it.confirmation || '—'], ['Cost', it.cost ? money(it.cost) : '—'],
    ['Walk to next stop', it.walkToNextMeters ? `${it.walkToNextMeters} m` : '—'],
  ];
  view.innerHTML = topbar('Booking', '#plan',
    `<button class="round-btn" data-act="edit-item" data-id="${it.id}" aria-label="Edit">${ICON.edit}</button>`) +
    `<div class="thumb detail-hero ${TYPE_CLASS[it.type] || 'other'}">${typeIcon(it.type)}</div>
    <h1 class="detail-title">${esc(it.title)}</h1>
    <div class="chips-inline">
      <span class="pill ${TYPE_CLASS[it.type] === 'sky' ? 'sky' : TYPE_CLASS[it.type] === 'orange' ? 'orange' : ''}">${esc(it.type || 'Other')}</span>
      <span class="pill">${st.label}</span>
      ${it.fileId ? `<button class="pill" data-act="open-file" data-id="${it.id}">Open attached file</button>` : ''}
    </div>
    <section class="group">${rows.map(([k, v]) => `<div class="kv"><span>${k}</span><span>${esc(v)}</span></div>`).join('')}
      ${it.notes ? `<div class="kv"><span>Notes</span><span>${esc(it.notes)}</span></div>` : ''}
    </section>
    ${it.place ? `<a class="ghost wide" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(it.place)}" target="_blank" rel="noopener">${btnIcon('external')} Open in Maps</a>` : ''}
    <div class="bottom-bar"><div class="row">
      <button class="cta" data-act="cycle-status" data-id="${it.id}">${next === 'done' ? 'Mark as done' : next === 'skipped' ? 'Mark as skipped' : 'Mark as planned'}</button>
      <button class="ghost danger" data-act="del-item" data-id="${it.id}">Delete</button>
    </div></div>`;
}

// ---------- Search ----------
function renderSearch() {
  const trip = cur();
  const q = ui.searchQuery.trim().toLowerCase();
  const kinds = ['All', 'Bookings', 'Expenses', 'People', 'Packing'];
  const hit = (...fields) => !q || fields.some((f) => String(f || '').toLowerCase().includes(q));
  const parts = [];
  if (trip && (ui.searchKind === 'All' || ui.searchKind === 'Bookings')) {
    sortedItems(trip).filter((it) => hit(it.title, it.place, it.confirmation, it.type)).forEach((it) =>
      parts.push(`<a class="li" href="#item/${it.id}">${thumb(it.type)}<span class="grow"><b>${esc(it.title)}</b>
        <span class="muted">${esc(it.date || 'No date')}${it.place ? ' · ' + esc(it.place) : ''}</span></span></a>`));
  }
  if (trip && (ui.searchKind === 'All' || ui.searchKind === 'Expenses')) {
    trip.expenses.filter((e) => hit(e.title, e.category)).forEach((e) =>
      parts.push(`<button class="li" data-act="edit-expense" data-id="${e.id}"><span class="thumb other">${typeIcon('Other')}</span>
        <span class="grow"><b>${esc(e.title)}</b><span class="muted">${esc(e.category)}</span></span><b>${money(e.amount)}</b></button>`));
  }
  if (trip && (ui.searchKind === 'All' || ui.searchKind === 'People')) {
    trip.travelers.filter((t) => hit(t.name, t.nationality)).forEach((t) =>
      parts.push(`<a class="li" href="#crew"><span class="thumb mint">${ICON.people}</span><span class="grow"><b>${esc(t.name)}</b>
        <span class="muted">${esc(t.nationality || 'Traveller')}</span></span></a>`));
  }
  if (trip && (ui.searchKind === 'All' || ui.searchKind === 'Packing')) {
    trip.packing.filter((p) => hit(p.text, p.category)).forEach((p) =>
      parts.push(`<a class="li" href="#packing"><span class="thumb lilac">${ICON.bag}</span><span class="grow"><b>${esc(p.text)}</b>
        <span class="muted">${esc(p.category)}${p.done ? ' · packed' : ''}</span></span></a>`));
  }
  const trips = state.trips.filter((t) => hit(t.name));
  view.innerHTML = topbar('Search', '#home') +
    `<label class="search" style="margin-top:12px">${ICON.search}<input id="global-search" type="search" placeholder="Bookings, expenses, people" value="${esc(ui.searchQuery)}" aria-label="Search" autofocus></label>
    <div class="chips">${kinds.map((k) => `<button class="chip ${ui.searchKind === k ? 'on' : ''}" data-act="search-kind" data-id="${k}">${k}</button>`).join('')}</div>` +
    (parts.length ? `<section class="block"><div class="group">${parts.join('')}</div></section>` : '') +
    (trips.length && (ui.searchKind === 'All') ? `<section class="block"><div class="section-head"><h2>Trips</h2></div>
      <div class="group">${trips.map((t) => `<button class="li" data-act="open-trip" data-id="${t.id}"><span class="grow"><b>${esc(t.name)}</b><span class="muted">${esc(t.startDate)} to ${esc(t.endDate)}</span></span></button>`).join('')}</div></section>` : '') +
    (!parts.length && !trips.length ? `<p class="muted" style="margin-top:18px">${q ? 'Nothing matches that.' : 'Start typing to search this trip.'}</p>` : '');
}

// ---------- Places (open in Maps) ----------
function renderPlaces() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const places = sortedItems(trip).filter((it) => it.place);
  view.innerHTML = topbar('Places', '#more') + `<h1 class="large-title">Places</h1>
    <p class="lede">Every place from your bookings. Tap one to open it in Maps.</p>` +
    (places.length ? `<div class="group">${places.map((it) => `<a class="li" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(it.place)}" target="_blank" rel="noopener">
      <span class="thumb sky">${ICON.pin}</span><span class="grow"><b>${esc(it.place)}</b><span class="muted">${esc(it.title)}${it.date ? ' · ' + esc(it.date) : ''}</span></span>
      <span class="ic" style="color:var(--muted)">${ICON.external}</span></a>`).join('')}</div>`
      : emptyState(ICON.pin, 'No places yet', 'Add a place to a booking and it shows up here.'));
}

// ---------- More ----------
function renderMore() {
  const trip = cur();
  const packing = trip ? packingProgress(trip.packing) : null;
  const row = (href, icon, label, sub) => `<a class="menu-row" href="${href}"><span class="ic">${icon}</span>
    <span class="grow"><b>${label}</b><span class="muted">${sub}</span></span><span class="ic">${ICON.arrow}</span></a>`;
  view.innerHTML = `<h1 class="large-title">More</h1>
    <section class="block"><div class="section-head"><h2>Trips</h2></div><div class="group">
      ${row('#trips', ICON.trips, 'My trips', 'Every escape you have planned')}
      ${row('#places', ICON.pin, 'Places', trip ? `${trip.items.filter((i) => i.place).length} saved` : 'Open places in Maps')}
    </div></section>
    <section class="block"><div class="section-head"><h2>This trip</h2></div><div class="group">
      ${row('#crew', ICON.people, 'Accomplices', trip ? plural(trip.travelers.length, 'person') + ', passports and emergency contacts' : 'Who is coming along')}
      ${row('#packing', ICON.bag, 'Things you better not forget', packing ? `${packing.done} of ${packing.total} packed` : 'Packing checklist')}
    </div></section>
    <section class="block"><div class="section-head"><h2>App</h2></div><div class="group">
      ${row('#essentials', ICON.wallet, 'Essentials', 'Local time, currency, emergency contacts, codes')}
      ${row('#share', ICON.share, 'Share itinerary', 'A read-only file for family')}
      ${row('#settings', ICON.gear, 'Control room', 'Trip settings, backups and reset')}
    </div></section>`;
}

function renderCrew() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  view.innerHTML = topbar('Accomplices', '#more') + `<h1 class="large-title">Accomplices</h1>
    <p class="lede">Who's coming along, and who to call if things go sideways.</p>` +
    (trip.travelers.length ? trip.travelers.map((t) => {
      const [label, cls] = t.passportExpiry
        ? STATUS_LABEL[passportStatus(t.passportExpiry, trip.endDate, todayIso())]
        : ['Passport date missing', 'orange'];
      return `<article class="card">
        <div class="row"><h3 class="grow">${esc(t.name)}</h3><span class="pill ${cls}">${label}</span></div>
        <p class="muted">${[t.nationality, t.passportNo ? 'Passport ' + t.passportNo : '', t.passportExpiry ? 'expires ' + t.passportExpiry : ''].filter(Boolean).map(esc).join(' · ') || 'No passport details yet'}</p>
        ${t.emergencyName || t.emergencyPhone ? `<p class="muted">Emergency: ${[t.emergencyName, t.emergencyPhone].filter(Boolean).map(esc).join(' · ')}</p>` : '<p class="muted">No emergency contact yet</p>'}
        <div class="row actions"><button data-act="edit-traveler" data-id="${t.id}">Edit</button>
        <button data-act="del-traveler" data-id="${t.id}" class="danger">Remove</button></div>
      </article>`;
    }).join('') : emptyState(ICON.people, 'Going solo?', 'Add the people coming along, and check their passports.'))
    + `<button class="ghost wide" data-act="add-traveler">${btnIcon('plus')} Add an accomplice</button>`;
}

function renderPacking() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const { done, total } = packingProgress(trip.packing);
  const groups = groupBy(trip.packing, 'category');
  view.innerHTML = topbar('Packing', '#more') + `<h1 class="large-title">Things you better not forget</h1>
    <p class="lede">${done} of ${total} packed</p>
    <form id="packing-form" class="form">
      <div class="row inline">
        <input name="text" required placeholder="Passport, obviously" aria-label="Item" style="min-height:48px;border:1px solid var(--line);border-radius:14px;padding:0 14px;background:var(--card)">
        <select name="category" aria-label="Category" style="min-height:48px;width:auto">${PACK_CATEGORIES.map((c) => `<option>${c}</option>`).join('')}</select>
        <button type="submit" class="primary">Add</button>
      </div>
    </form>` +
    (trip.packing.length ? Object.keys(groups).map((cat) => `<section class="block">
      <div class="section-head"><h2>${esc(cat)}</h2><span class="muted">${packingProgress(groups[cat]).done} of ${groups[cat].length}</span></div>
      <div class="group">` + groups[cat].map((p) => `<div class="li pack ${p.done ? 'done' : ''}">
          <button class="status-btn ${p.done ? 'done' : ''}" data-act="pack-toggle" data-id="${p.id}" aria-pressed="${p.done}" aria-label="Packed">${p.done ? ICON.check : ''}</button>
          <span class="grow">${esc(p.text)}</span>
          <button class="icon-btn" data-act="pack-del" data-id="${p.id}" aria-label="Remove">${ICON.trash}</button>
        </div>`).join('') + `</div></section>`).join('')
      : emptyState(ICON.bag, 'Empty bag', 'Add what you must not forget.'));
}

function renderSettings() {
  const trip = cur();
  const tripForm = trip ? `<h2 style="margin:18px 2px 6px">This trip</h2>
    <form id="settings-form" class="form">
      <label class="field">Trip name<input name="name" required value="${esc(trip.name)}"></label>
      <label class="field">Leaving<input name="startDate" type="date" required value="${esc(trip.startDate)}"></label>
      <label class="field">Back home<input name="endDate" type="date" required value="${esc(trip.endDate)}"></label>
      <label class="field">Money currency (code)<input name="baseCurrency" value="${esc(trip.baseCurrency)}" placeholder="MYR" ${trip.expenses.length ? 'disabled' : ''}></label>
      <label class="field">Max walk between stops (metres)<input name="walkLimitMeters" type="number" min="50" step="50" value="${trip.walkLimitMeters}"></label>
      <label class="field"><span>Cover photo <span class="muted">(optional)</span></span><input name="cover" type="file" accept="image/*"></label>
      ${trip.coverId ? `<label class="check"><input type="checkbox" name="removeCover"> Remove current cover photo</label>` : ''}
      <button type="submit" class="ghost wide">Lock it in</button>
    </form>
    <button class="ghost wide danger" style="margin-top:10px" data-act="delete-trip">Delete this trip</button>` : '';
  view.innerHTML = topbar('Control room', '#more') + `<h1 class="large-title">Control room</h1>
    ${tripForm}
    <h2 style="margin:22px 2px 6px">Appearance</h2>
    <div class="seg seg3" role="group" aria-label="Appearance">${['system', 'light', 'dark'].map((m) => `<button data-act="theme" data-id="${m}" class="${(localStorage.getItem(THEME_KEY) || 'system') === m ? 'on' : ''}" aria-pressed="${(localStorage.getItem(THEME_KEY) || 'system') === m}">${{ system: 'Auto', light: 'Light', dark: 'Dark' }[m]}</button>`).join('')}</div>
    <h2 style="margin:22px 2px 6px">Safety net</h2>
    <p class="muted">Your data lives on this phone only. Export a backup so one dropped phone doesn't ruin the trip. Photos and attached files are not in the backup.</p>
    <button class="ghost wide" data-act="enable-alerts">Turn on phone alerts</button>
    <button class="ghost wide" data-act="export">Export backup</button>
    <label class="field">Import a backup
      <input id="import" type="file" accept="application/json,.json"></label>
    <h2 style="margin:22px 2px 6px">Danger zone</h2>
    <button class="ghost wide danger" data-act="wipe">Wipe everything</button>`;
}

// ---------- Forms (sheets) ----------
function itemForm(it = {}) {
  return `<h2>${it.id ? 'Edit booking' : 'Add to the plan'}</h2>
  <form id="item-form" class="form">
    <label class="field">Type<select name="type">${TYPES.map((t) => `<option ${(it.type || 'Activity') === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="field">What is it<input name="title" required value="${esc(it.title)}" placeholder="Hotel in Manchester"></label>
    <label class="field">Date<input name="date" type="date" value="${esc(it.date)}"></label>
    <label class="field">Time<input name="time" type="time" value="${esc(it.time)}"></label>
    <label class="field">Place<input name="place" value="${esc(it.place)}"></label>
    <label class="field">Confirmation code<input name="confirmation" value="${esc(it.confirmation)}"></label>
    <label class="field">Cost<input name="cost" type="number" min="0" step="0.01" value="${it.cost ?? ''}"></label>
    <label class="field">Walk to the next stop (metres)<input name="walkToNextMeters" type="number" min="0" step="10" value="${it.walkToNextMeters ?? ''}"></label>
    <label class="field">Notes<textarea name="notes">${esc(it.notes)}</textarea></label>
    <label class="field">Attach and read a file (text, email, PDF)<input name="file" type="file" accept="application/pdf,text/*,.eml,.json,image/*"></label>
    <p class="muted" style="font-size:.86rem">Text and PDF files fill the empty fields for you. Photos are attached only; type those details in.</p>
    ${it.fileName ? `<p class="muted">Current file: ${esc(it.fileName)}</p>` : ''}
    <div class="row actions">
      <button type="button" class="ghost" data-cancel>Not yet</button>
      <button type="submit" class="primary">Lock it in</button>
    </div>
  </form>`;
}

function travelerForm(t = {}) {
  return `<h2>${t.id ? 'Edit accomplice' : 'Add an accomplice'}</h2>
  <form id="traveler-form" class="form">
    <label class="field">Name<input name="name" required value="${esc(t.name)}"></label>
    <label class="field">Nationality<input name="nationality" value="${esc(t.nationality)}"></label>
    <label class="field">Passport number<input name="passportNo" value="${esc(t.passportNo)}"></label>
    <label class="field">Passport expiry<input name="passportExpiry" type="date" value="${esc(t.passportExpiry)}"></label>
    <label class="field">Emergency contact name<input name="emergencyName" value="${esc(t.emergencyName)}"></label>
    <label class="field">Emergency contact phone<input name="emergencyPhone" type="tel" value="${esc(t.emergencyPhone)}"></label>
    <div class="row actions"><button type="button" class="ghost" data-cancel>Not yet</button><button type="submit" class="primary">Lock it in</button></div>
  </form>`;
}

// ---------- Routing and rendering ----------
const views = {
  home: renderHome, trips: renderTrips, new: renderNew, plan: (arg) => renderPlan(arg === 'walk' ? 'walk' : 'list'),
  item: renderItem, money: renderMoney, search: renderSearch, places: renderPlaces, more: renderMore,
  crew: renderCrew, packing: renderPacking, settings: renderSettings, essentials: renderEssentials, share: renderShare,
};
const NAV_FOR = {
  home: 'home', trips: 'trips', new: 'trips', plan: 'plan', item: 'plan', money: 'money',
  search: 'home', places: 'more', more: 'more', crew: 'more', packing: 'more', settings: 'more', essentials: 'more', share: 'more',
};
const FAB_FOR = { plan: 'add-item', money: 'add-expense', crew: 'add-traveler' };

function route() {
  const [name = 'home', arg] = (location.hash || '#home').slice(1).split('/');
  const key = views[name] ? name : 'home';
  views[key](decodeURIComponent(arg || ''));
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.view === NAV_FOR[key]));
  document.body.classList.toggle('has-bottombar', key === 'item');
  fab.hidden = !FAB_FOR[key];
  fab.dataset.act = FAB_FOR[key] || '';
  window.scrollTo(0, 0);
  hydrateCovers();
}

// ---------- Events ----------
fab.addEventListener('click', () => {
  const act = fab.dataset.act;
  if (act === 'add-traveler') openSheet(travelerForm());
  else if (act === 'add-expense') openSheet(expenseForm(cur()));
  else openSheet(itemForm());
});

sheet.addEventListener('click', (e) => {
  if (e.target.matches('[data-cancel]') || e.target === sheet) closeSheet();
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'trip-search') {
    ui.tripQuery = e.target.value;
    renderTrips();
    const box = document.getElementById('trip-search');
    box.focus(); box.setSelectionRange(box.value.length, box.value.length);
  } else if (e.target.id === 'global-search') {
    ui.searchQuery = e.target.value;
    renderSearch();
    const box = document.getElementById('global-search');
    box.focus(); box.setSelectionRange(box.value.length, box.value.length);
  }
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || sheet.contains(el)) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const trip = cur();

  if (act === 'open-trip') {
    setCurrent(id); location.hash = '#home';
  } else if (act === 'plan-filter') {
    ui.planFilter = id; route();
  } else if (act === 'jump-day') {
    document.getElementById(el.dataset.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (act === 'search-kind') {
    ui.searchKind = id; renderSearch();
  } else if (act === 'add-item') {
    if (!trip) return toast('Plan a trip first.');
    openSheet(itemForm());
  } else if (act === 'add-expense') {
    if (!trip) return toast('Plan a trip first.');
    openSheet(expenseForm(trip));
  } else if (act === 'add-traveler') {
    if (!trip) return toast('Plan a trip first.');
    openSheet(travelerForm());
  } else if (act === 'edit-item') {
    const it = findItem(trip, id);
    if (!it) return;
    openSheet(itemForm(it));
    sheet.querySelector('form').dataset.id = id;
  } else if (act === 'cycle-status') {
    const it = findItem(trip, id);
    it.status = NEXT_STATUS[it.status || 'planned'];
    persist(); route();
  } else if (act === 'del-item') {
    if (!confirm('Delete this booking? No take-backs.')) return;
    const it = findItem(trip, id);
    if (it?.fileId) await deleteFile(it.fileId).catch(() => {});
    trip.items = trip.items.filter((x) => x.id !== id);
    persist(); location.hash = '#plan'; route(); toast('Booking deleted.');
  } else if (act === 'open-file') {
    const it = findItem(trip, id);
    const rec = await getFile(it.fileId).catch(() => null);
    if (!rec) return toast('That file went missing. Re-attach it.');
    window.open(URL.createObjectURL(rec.blob), '_blank');
  } else if (act === 'mark-paid') {
    openSheet(paymentForm(trip, el.dataset.from, el.dataset.to));
  } else if (act === 'del-reimb') {
    trip.reimbursements = trip.reimbursements.filter((x) => x.id !== id);
    persist(); route(); toast('Payment removed.');
  } else if (act === 'edit-expense') {
    openSheet(expenseForm(trip, trip.expenses.find((x) => x.id === id)));
    sheet.querySelector('form').dataset.id = id;
  } else if (act === 'edit-traveler') {
    const t = trip.travelers.find((x) => x.id === id);
    openSheet(travelerForm(t));
    sheet.querySelector('form').dataset.id = id;
  } else if (act === 'del-traveler') {
    const inMoney = trip.expenses.some((x) => [...x.payments, ...x.shares].some((p) => p.person === id))
      || trip.reimbursements.some((r) => r.from === id || r.to === id);
    if (inMoney) return toast('This person has expenses or payments. Edit those first.');
    if (!confirm('Remove this accomplice?')) return;
    trip.travelers = trip.travelers.filter((x) => x.id !== id);
    persist(); route();
  } else if (act === 'pack-toggle') {
    const p = trip.packing.find((x) => x.id === id);
    p.done = !p.done; persist(); route();
  } else if (act === 'pack-del') {
    trip.packing = trip.packing.filter((x) => x.id !== id);
    persist(); route();
  } else if (act === 'mark-complete') {
    trip.completedAt = todayIso(); persist(); route(); toast('Disappearance successfully completed.');
  } else if (act === 'reopen') {
    trip.completedAt = null; persist(); route();
  } else if (act === 'delete-trip') {
    if (!confirm(`Delete "${trip.name}" and all its bookings and expenses? No take-backs.`)) return;
    if (trip.coverId) await deleteFile(trip.coverId).catch(() => {});
    state.trips = state.trips.filter((t) => t.id !== trip.id);
    state.activeTripId = state.trips[0]?.id || null;
    persist(); location.hash = '#home'; route();
  } else if (act === 'export') {
    const blob = new Blob([JSON.stringify({ version: 3, trips: state.trips }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `seeunever-backup-${todayIso()}.json`;
    a.click();
  } else if (act === 'wipe') {
    if (!confirm('Wipe every trip on this phone? This cannot be undone.')) return;
    clearAllState();
    state = { version: 3, activeTripId: null, trips: [] };
    location.hash = '#home'; route(); toast('Fresh start. Nothing planned yet.');
  }
});

document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (!['trip-form', 'settings-form', 'budget-form', 'packing-form', 'item-form', 'expense-form', 'traveler-form', 'essentials-form', 'share-form', 'payment-form'].includes(f.id)) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f).entries());

  if (f.id === 'trip-form') {
    if (!data.startDate || !data.endDate || data.endDate < data.startDate) {
      return toast('Check the dates. Back home must be on or after leaving.');
    }
    const trip = normalizeTrip({
      id: uid(), name: data.name, startDate: data.startDate, endDate: data.endDate,
      walkLimitMeters: Number(data.walkLimitMeters) || 400,
    });
    const cover = f.querySelector('input[name=cover]').files[0];
    if (cover) {
      trip.coverId = trip.id + '-cover';
      try { await saveFile(trip.coverId, cover, cover.name); } catch { trip.coverId = null; toast('Could not store the cover photo.'); }
    }
    state.trips.push(trip); state.activeTripId = trip.id; persist();
    location.hash = '#home'; route(); toast('Escape planned. Now add the plan.');
    return;
  }
  if (f.id === 'settings-form') {
    const trip = cur();
    if (data.endDate < data.startDate) return toast('Back home must be on or after leaving.');
    Object.assign(trip, {
      name: data.name, startDate: data.startDate, endDate: data.endDate,
      walkLimitMeters: Math.max(50, Number(data.walkLimitMeters) || 400),
    });
    if (data.baseCurrency) {
      const code = data.baseCurrency.trim().toUpperCase();
      if (code && code !== trip.baseCurrency) {
        if (trip.expenses.length) toast('The money currency is locked once there are expenses.');
        else trip.baseCurrency = code;
      }
    }
    const cover = f.querySelector('input[name=cover]').files[0];
    if (data.removeCover && trip.coverId) {
      await deleteFile(trip.coverId).catch(() => {});
      trip.coverId = null;
    }
    if (cover) {
      trip.coverId = trip.id + '-cover';
      try { await saveFile(trip.coverId, cover, cover.name); } catch { toast('Could not store the cover photo.'); }
    }
    persist(); route(); toast('Saved.');
    return;
  }
  if (f.id === 'budget-form') {
    const trip = cur();
    const v = data.budget === '' ? null : Number(data.budget);
    trip.budget = v !== null && Number.isFinite(v) && v >= 0 ? v : null;
    persist(); route(); toast('Budget saved.');
    return;
  }
  if (f.id === 'packing-form') {
    const trip = cur();
    trip.packing.push({ id: uid(), text: data.text.trim(), done: false, category: data.category || 'Other' });
    persist(); route();
    return;
  }
  if (f.id === 'expense-form') { await saveExpenseForm(f); return; }
  if (f.id === 'traveler-form') {
    const trip = cur();
    const t = {
      id: f.dataset.id || uid(), name: data.name, nationality: data.nationality, passportNo: data.passportNo,
      passportExpiry: data.passportExpiry, emergencyName: data.emergencyName || '', emergencyPhone: data.emergencyPhone || '',
    };
    const i = trip.travelers.findIndex((x) => x.id === t.id);
    if (i >= 0) trip.travelers[i] = t; else trip.travelers.push(t);
    persist(); closeSheet(); route();
    return;
  }
  if (f.id === 'payment-form') {
    const r = recordReimbursement(cur(), { from: f.dataset.from, to: f.dataset.to, cents: toCents(data.amount || '') ?? 0, date: data.date });
    if (!r.ok) return toast(r.error);
    persist(); closeSheet(); route(); toast('Payment recorded.');
    return;
  }
  if (f.id === 'essentials-form') {
    cur().essentials = { timezone: data.timezone.trim(), home: data.home.trim().toUpperCase(), currency: data.currency.trim().toUpperCase(), rate: Number(data.rate) || 0 };
    persist(); route(); toast('Essentials saved.');
    return;
  }
  if (f.id === 'share-form') {
    const trip = cur();
    const url = URL.createObjectURL(new Blob([buildShareHtml(trip, { includeCosts: !!data.costs })], { type: 'text/html' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${trip.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-itinerary.html`;
    a.click();
    toast('Itinerary file created. Send it to family.');
    return;
  }
  // Booking form
  const trip = cur();
  const file = f.querySelector('input[name=file]').files[0];
  const old = findItem(trip, f.dataset.id);
  const item = {
    id: f.dataset.id || uid(), type: data.type, title: data.title, date: data.date, time: data.time,
    place: data.place, confirmation: data.confirmation, notes: data.notes,
    status: old?.status || 'planned',
    cost: data.cost === '' ? 0 : Number(data.cost),
    walkToNextMeters: data.walkToNextMeters === '' ? 0 : Number(data.walkToNextMeters),
    fileId: old?.fileId || null, fileName: old?.fileName || null,
  };
  if (file) {
    item.fileId = item.id + '-file';
    item.fileName = file.name;
    try { await saveFile(item.fileId, file, file.name); } catch { toast('Could not store the file on this phone.'); }
  }
  const i = trip.items.findIndex((x) => x.id === item.id);
  if (i >= 0) trip.items[i] = item; else trip.items.push(item);
  persist(); closeSheet(); route();
});

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'import') return;
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const v2 = parseBackupV2(text);
  if (v2.ok) {
    if (!confirm('Replace all trips on this phone with this backup?')) return;
    const trips = v2.data.trips.map(normalizeTrip);
    state = { version: 3, activeTripId: trips[0]?.id || null, trips };
    persist(); location.hash = '#home'; route(); return toast('Backup imported.');
  }
  const v1 = parseBackup(text);
  if (!v1.ok) return toast(v2.error || v1.error);
  if (!confirm('Add this single trip from an older backup?')) return;
  const trip = normalizeTrip(migrateV1(v1.data.trip, uid()));
  state.trips.push(trip); state.activeTripId = trip.id;
  persist(); route(); toast('Backup imported.');
});

// ---------- Onboarding ----------
function showOnboarding() {
  if (localStorage.getItem(ONBOARD_KEY)) return;
  let i = 0;
  const el = document.createElement('div');
  el.className = 'onb';
  document.body.appendChild(el);
  const finish = () => { localStorage.setItem(ONBOARD_KEY, '1'); el.remove(); };
  const draw = () => {
    const s = SLIDES_ART[i];
    const last = i === SLIDES_ART.length - 1;
    el.innerHTML = `<div class="onb-top">${last ? '' : '<button data-skip>Skip</button>'}</div>
      <div class="onb-art"><div class="onb-card ${s.cls}">${s.svg}</div></div>
      <div class="onb-text"><h1>${s.title}</h1><p>${s.body}</p></div>
      <div class="onb-foot"><div class="dots">${SLIDES_ART.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
        ${last ? '<button class="cta" data-next>Let\'s disappear</button>' : '<button class="round-btn sage" data-next aria-label="Next">' + ICON.arrow + '</button>'}
      </div>`;
  };
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-skip]')) return finish();
    if (e.target.closest('[data-next]')) {
      if (i === SLIDES_ART.length - 1) return finish();
      i++; draw();
    }
  });
  draw();
}

// ---------- Phase 2: during the trip ----------
function localTimeText(tz) {
  if (!tz) return 'Set a time zone in Essentials';
  try {
    return new Date().toLocaleTimeString(undefined, { timeZone: tz, hour: '2-digit', minute: '2-digit' }) + ' · ' + tz;
  } catch { return 'Check the time zone name'; }
}

function todayBlock(trip, alerts, todays, status) {
  const alertHtml = alerts.length ? `<section class="block"><div class="section-head"><h2>Heads up</h2></div><div class="group">${alerts.map((a) =>
    `<div class="li"><span class="status-btn ${a.level === 'now' ? 'skipped' : ''}" aria-hidden="true">!</span><span class="grow">${esc(a.text)}</span></div>`).join('')}</div></section>` : '';
  if (status !== 'active') return alertHtml;
  const e = trip.essentials || {};
  return `${alertHtml}<section class="block"><div class="section-head"><h2>Today</h2><span class="muted">${esc(localTimeText(e.timezone))}</span></div>
    <div class="group">${todays.length ? todays.map((it) => `<a class="li" href="#item/${it.id}"><span class="li-time">${esc(it.time || '—')}</span>
      <span class="grow"><b>${esc(it.title)}</b><span class="muted">${esc(it.place || '')}</span></span><span class="ic">${ICON.arrow}</span></a>`).join('')
      : '<div class="li muted">Nothing booked today. Enjoy it.</div>'}</div>
    <div class="quick" style="margin-top:10px">
      <a class="quick-btn" href="#essentials"><span class="ic">${ICON.wallet}</span>Essentials</a>
      <a class="quick-btn" href="#places"><span class="ic">${ICON.map}</span>Places</a>
      <a class="quick-btn" href="#crew"><span class="ic">${ICON.people}</span>Emergency</a></div></section>`;
}

// Alerts go to the phone only if the user turned them on; each one fires once per day.
function maybeNotify(alerts) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const key = `seeunever.notified.${todayIso()}`;
  const seen = JSON.parse(sessionStorage.getItem(key) || '[]');
  alerts.filter((a) => a.level === 'now' && !seen.includes(a.id)).forEach((a) => {
    seen.push(a.id);
    try { new Notification('SeeUNever', { body: a.text }); } catch { /* blocked by the browser */ }
  });
  sessionStorage.setItem(key, JSON.stringify(seen));
}

function renderEssentials() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const e = trip.essentials || {};
  const contacts = trip.travelers.filter((t) => t.emergencyName || t.emergencyPhone);
  const refs = trip.items.filter((i) => i.confirmation);
  view.innerHTML = topbar('Essentials', '#more') + `<h1 class="large-title">Essentials</h1>
    <p class="lede">Kept on this phone, so it works with no signal.</p>
    <section class="card"><span class="muted">Local time</span>
      <p style="font-size:1.6rem;font-weight:700;margin:4px 0 0">${esc(localTimeText(e.timezone))}</p></section>
    <section class="block"><div class="section-head"><h2>Currency</h2></div><div class="card">
      ${e.currency && e.rate ? `<p class="muted">1 ${esc(e.currency)} = ${esc(e.rate)} ${esc(e.home)}</p>
      <label class="field">Amount in ${esc(e.currency)}<input id="conv-in" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <p style="font-size:1.4rem;font-weight:700;margin:0" id="conv-out">—</p>`
        : '<p class="muted">Add a rate below to convert.</p>'}
    </div></section>
    <section class="block"><div class="section-head"><h2>Emergency contacts</h2></div>
      ${contacts.length ? `<div class="group">${contacts.map((t) => `<a class="li" href="tel:${esc(t.emergencyPhone).replace(/\s/g, '')}">
        <span class="grow"><b>${esc(t.name)}</b><span class="muted">${esc(t.emergencyName || 'Contact')}</span></span><b>${esc(t.emergencyPhone || '')}</b></a>`).join('')}</div>`
        : '<p class="muted">Add emergency contacts under Accomplices.</p>'}</section>
    <section class="block"><div class="section-head"><h2>Booking references</h2></div>
      ${refs.length ? `<div class="group">${refs.map((i) => `<div class="kv"><span>${esc(i.title)}</span><span class="code">${esc(i.confirmation)}</span></div>`).join('')}</div>`
        : '<p class="muted">Confirmation codes you add to bookings appear here.</p>'}</section>
    <h2 style="margin:22px 2px 6px">Settings</h2>
    <form id="essentials-form" class="form">
      <label class="field">Destination time zone<input name="timezone" value="${esc(e.timezone)}" placeholder="Europe/London"></label>
      <label class="field">Home currency code<input name="home" value="${esc(e.home)}" placeholder="MYR"></label>
      <label class="field">Local currency code<input name="currency" value="${esc(e.currency)}" placeholder="GBP"></label>
      <label class="field">Rate: home currency for 1 local unit<input name="rate" type="number" min="0" step="0.0001" value="${esc(e.rate)}"></label>
      <button type="submit" class="ghost wide">Save essentials</button>
    </form>`;
}

function renderShare() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  view.innerHTML = topbar('Share itinerary', '#more') + `<h1 class="large-title">Share itinerary</h1>
    <p class="lede">Makes one HTML file for ${esc(trip.name)}. Anyone can open it in a browser: no login, no app, no editing.</p>
    <section class="card"><p class="muted">Never included: passport numbers, emergency contacts, confirmation codes.</p></section>
    <form id="share-form" class="form">
      <label class="check"><input type="checkbox" name="costs"> Include costs</label>
      <button type="submit" class="cta wide">${btnIcon('share')} Create file</button>
    </form>`;
}

// Fills empty booking fields from an uploaded file. The user still checks and saves.
function pdfText(buf) {
  const s = new TextDecoder('latin1').decode(buf);
  const out = [];
  const re = /\(((?:\\.|[^\\)])*)\)\s*Tj/g;
  let m;
  while ((m = re.exec(s))) out.push(m[1].replace(/\\(.)/g, '$1'));
  return out.join(' ');
}
const BOOKING_KEYS = ['type', 'title', 'date', 'time', 'place', 'confirmation', 'cost'];
document.addEventListener('change', async (e) => {
  const input = e.target;
  if (input.name !== 'file' || input.form?.id !== 'item-form' || !input.files[0]) return;
  const file = input.files[0];
  let text = '';
  try { text = /\.pdf$/i.test(file.name) ? pdfText(await file.arrayBuffer()) : await file.text(); } catch { text = ''; }
  const draft = parseBookingText(text);
  const found = BOOKING_KEYS.filter((k) => draft[k] !== undefined && draft[k] !== '');
  if (!found.length) return toast('No details found in that file. Type them in; the file is still attached.');
  BOOKING_KEYS.forEach((k) => {
    const el = input.form.elements[k];
    if (!el || draft[k] === undefined) return;
    const empty = !el.value || (k === 'type' && el.value === 'Activity');
    if (empty) el.value = draft[k];
  });
  toast(`Read ${found.length} detail${found.length === 1 ? '' : 's'} from the file. Check them, then Lock it in.`);
});

document.addEventListener('input', (e) => {
  if (e.target.id !== 'conv-in') return;
  const ess = cur()?.essentials || {};
  const out = document.getElementById('conv-out');
  if (out) out.textContent = e.target.value === '' ? '—' : `${money(Number(e.target.value) * Number(ess.rate || 0))} ${ess.home || ''}`;
});

document.addEventListener('click', async (e) => {
  if (!e.target.closest('[data-act="enable-alerts"]')) return;
  if (!('Notification' in window)) return toast('This browser cannot show alerts. The Today list still works.');
  const result = await Notification.requestPermission();
  toast(result === 'granted' ? 'Alerts on. You get a nudge when something starts soon.' : 'Alerts off. The Today list still works.');
  route();
});

// ---------- Appearance (light, dark or automatic) ----------
const THEME_KEY = 'seeunever.theme';
function applyTheme() {
  const pref = localStorage.getItem(THEME_KEY) || 'system';
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act="theme"]');
  if (!btn) return;
  localStorage.setItem(THEME_KEY, btn.dataset.id);
  applyTheme();
  route();
});

// ---------- Money (ledger-based) ----------
function renderMoney() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const s = summary(trip);
  const base = s.baseCurrency;
  const spent = s.totalBase / 100;
  const budget = trip.budget;
  const left = budget !== null && budget !== undefined ? budget - spent : null;
  const pct = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
  const verdict = left === null ? 'Set a budget to see what is left.'
    : left >= 0 ? `${money(left)} ${base} left.` : `Over by ${money(-left)} ${base}.`;
  const who = (id) => personName(trip, id);
  const recorded = [...(trip.reimbursements || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const byDate = groupBy([...trip.expenses].sort((a, b) => (b.date || '').localeCompare(a.date || '')), 'date');
  const maxCat = s.byCategory[0]?.total || 1;
  const booked = totalSpent(trip.items);
  const payerLabel = (e) => (e.payments.length === 1 ? who(e.payments[0].person) : 'split payment');

  view.innerHTML = `<h1 class="large-title">Money</h1>
    <section class="card">
      <span class="muted">Spent so far, in ${esc(base)}</span>
      <p style="font-size:2.2rem;font-weight:700;margin:2px 0 8px;font-variant-numeric:tabular-nums">${fmt(s.totalBase)}</p>
      ${budget ? `<div class="bar ${left < 0 ? 'over' : ''}"><span style="width:${pct}%"></span></div>` : ''}
      <p class="muted">${verdict}</p>
      ${booked ? `<p class="muted" style="font-size:.86rem">Booking costs (${money(booked)}) are planned figures and are not added here, so nothing is counted twice.</p>` : ''}
      <form id="budget-form" class="form" style="margin-top:6px">
        <label class="field">Budget in ${esc(base)}<input name="budget" type="number" min="0" step="1" value="${budget ?? ''}" placeholder="e.g. 3000"></label>
        <button type="submit" class="ghost wide">Save budget</button>
      </form>
    </section>

    <section class="block"><div class="section-head"><h2>Who owes whom</h2></div>
      ${s.transfers.length ? `<div class="group">${s.transfers.map((t) => `<div class="li">
          <span class="grow"><b>${esc(who(t.from))} pays ${esc(who(t.to))}</b><span class="muted">Not paid yet</span></span>
          <b>${esc(base)} ${fmt(t.cents)}</b>
          <button class="ghost" style="min-height:36px;padding:0 12px" data-act="mark-paid" data-from="${t.from}" data-to="${t.to}" data-cents="${t.cents}">Mark paid</button>
        </div>`).join('')}</div>`
        : trip.expenses.length ? '<p class="muted">Everyone is square.</p>' : '<p class="muted">Add an expense and balances appear here.</p>'}
      ${recorded.length ? `<p class="day-label">Payments recorded</p><div class="group">${recorded.map((r) => `<div class="li">
          <span class="grow"><span>${esc(who(r.from))} paid ${esc(who(r.to))}</span><span class="muted">${esc(r.date)}</span></span>
          <b>${esc(base)} ${fmt(r.cents)}</b>
          <button class="icon-btn danger" data-act="del-reimb" data-id="${r.id}" aria-label="Undo this payment">${ICON.trash}</button>
        </div>`).join('')}</div>` : ''}
    </section>

    <section class="block"><div class="section-head"><h2>Travellers</h2><span class="muted">${esc(base)}</span></div>
      <div class="group">${s.rows.map((r) => `<div class="li">
        <span class="grow"><b>${esc(who(r.person))}</b><span class="muted">Paid ${fmt(r.paid)} · Share ${fmt(r.owed)}</span></span>
        <span class="pill ${r.status === 'settled' ? 'navy' : 'orange'}">${r.status}</span>
        <b style="min-width:70px;text-align:right;font-variant-numeric:tabular-nums">${r.net > 0 ? '+' : ''}${fmt(r.net)}</b>
      </div>`).join('')}</div>
    </section>

    ${s.byCategory.length ? `<section class="block"><div class="section-head"><h2>Where it went</h2></div>
      <div class="group">${s.byCategory.map((c) => `<div class="li"><span class="grow"><span>${esc(c.label)}</span>
        <span class="bar" style="margin:6px 0 0;height:6px"><span style="width:${Math.round((c.total / maxCat) * 100)}%;background:var(--orange)"></span></span></span>
        <b>${fmt(c.total)}</b></div>`).join('')}</div></section>` : ''}

    ${s.byCurrency.length > 1 ? `<section class="block"><div class="section-head"><h2>By currency</h2><span class="muted">as paid</span></div>
      <div class="group">${s.byCurrency.map((c) => `<div class="li"><span class="grow">${esc(c.currency)}</span><b>${fmt(c.total)}</b></div>`).join('')}</div></section>` : ''}

    <section class="block"><div class="section-head"><h2>Expenses</h2></div>
      ${trip.expenses.length === 0 ? '<p class="muted">No expenses yet. Tap + to add one.</p>' :
        Object.keys(byDate).map((d) => `<p class="day-label">${esc(d)}</p><div class="group">` +
          byDate[d].map((e) => `<button class="li" data-act="edit-expense" data-id="${e.id}">
            <span class="grow"><b>${esc(e.title)}</b><span class="muted">${esc(e.category)} · paid by ${esc(payerLabel(e))}${e.mode !== 'equal' ? ' · ' + esc(e.mode) : ''}</span></span>
            <span style="text-align:right"><b style="font-variant-numeric:tabular-nums">${esc(e.currency)} ${fmt(e.amountCents)}</b>
            ${e.currency !== base ? `<span class="muted" style="display:block;font-size:.84rem">${esc(base)} ${fmt(e.baseCents)}</span>` : ''}</span></button>`).join('') + `</div>`).join('')}
    </section>`;
}

function expenseForm(trip, e = {}) {
  const base = trip.baseCurrency || 'MYR';
  const ppl = peopleOf(trip);
  const isEdit = !!e.id;
  const mode = e.mode || 'equal';
  const curCode = e.currency || base;
  const selected = e.shares && mode === 'equal' ? e.shares.map((s) => s.person) : ppl;
  const payer = e.payments && e.payments.length ? e.payments[0].person : ME;
  const multiPay = e.payments && e.payments.length > 1;
  const lastRate = [...trip.expenses].reverse().find((x) => x.currency === curCode && x.rate && x.rate !== 1)?.rate
    ?? (trip.essentials?.currency === curCode ? trip.essentials.rate : '');
  const itemsText = (e.items || []).map((it) => `${it.name} ${fmt(it.cents)}${it.people && it.people.length ? ': ' + it.people.map((p) => personName(trip, p)).join(', ') : ''}`).join('\n');
  const customText = mode === 'custom' && e.shares ? e.shares.map((s) => `${personName(trip, s.person)} ${fmt(s.cents)}`).join('\n') : '';
  const paymentsText = multiPay ? e.payments.map((p) => `${personName(trip, p.person)} ${fmt(p.cents)}`).join('\n') : '';
  const cats = ['Food', 'Transport', 'Stay', 'Shopping', 'Activities', 'Fees', 'Other'];
  return `<h2>${isEdit ? 'Edit expense' : 'Add an expense'}</h2>
  <form id="expense-form" class="form" data-id="${esc(e.id || '')}">
    <datalist id="cur-list">${['MYR', 'GBP', 'USD', 'EUR', 'SGD', 'JPY', 'THB', 'AUD'].map((c) => `<option value="${c}">`).join('')}</datalist>
    <label class="field">What for<input name="title" required value="${esc(e.title)}" placeholder="Dinner by the river"></label>
    <label class="field">Merchant (optional)<input name="merchant" value="${esc(e.merchant)}" placeholder="River Cafe"></label>
    <label class="field">Amount paid<input name="amount" type="number" min="0" step="0.01" inputmode="decimal" required value="${e.amountCents != null ? fmt(e.amountCents) : ''}"></label>
    <label class="field">Currency paid in<input name="currency" value="${esc(curCode)}" list="cur-list" autocapitalize="characters"></label>
    <label class="field" id="rate-field" ${curCode === base ? 'hidden' : ''}>Rate: ${esc(base)} for 1 unit of the currency paid in
      <input name="rate" type="number" min="0" step="0.0001" inputmode="decimal" value="${e.currency && e.currency !== base ? e.rate : lastRate}"></label>
    <label class="field">Date<input name="date" type="date" required value="${esc(e.date || todayIso())}"></label>
    <div class="row inline">
      <label class="field grow">Category<select name="category">${cats.map((c) => `<option ${(e.category || 'Food') === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="field grow">Paid by<select name="paymentMethod">${PAY_METHODS.map((m) => `<option ${(e.paymentMethod || 'Card') === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
    </div>
    <label class="field">Paid by (who covered it)<select name="paidBy">${ppl.map((p) => `<option value="${p}" ${payer === p ? 'selected' : ''}>${esc(personName(trip, p))}</option>`).join('')}</select></label>
    <label class="field">Split the payment (optional, lines like "Ali 60")<textarea name="payments" placeholder="Ali 60&#10;Mum 30">${esc(paymentsText)}</textarea></label>

    <fieldset class="field"><legend>Who is it for</legend>
      <label class="check"><input type="radio" name="mode" value="equal" ${mode === 'equal' ? 'checked' : ''}> Split equally between</label>
      <div style="margin:0 0 6px 30px;display:grid;gap:2px">${ppl.map((p) => `<label class="check"><input type="checkbox" name="sel" value="${p}" ${selected.includes(p) ? 'checked' : ''}> ${esc(personName(trip, p))}</label>`).join('')}</div>
      <label class="check"><input type="radio" name="mode" value="items" ${mode === 'items' ? 'checked' : ''}> Items on the bill</label>
      <textarea name="items" placeholder="Pad thai 12.50: Ali&#10;Soup 8.00: Mum, me&#10;Tea 4.00">${esc(itemsText)}</textarea>
      <div class="row inline" style="margin-top:6px">
        <label class="field grow">Tax<input name="tax" type="number" min="0" step="0.01" inputmode="decimal" value="${e.tax ? fmt(e.tax) : ''}"></label>
        <label class="field grow">Service charge<input name="serviceCharge" type="number" min="0" step="0.01" inputmode="decimal" value="${e.serviceCharge ? fmt(e.serviceCharge) : ''}"></label>
      </div>
      <label class="check"><input type="radio" name="mode" value="custom" ${mode === 'custom' ? 'checked' : ''}> Custom amounts or percentages</label>
      <select name="customKind"><option value="amount">Amounts (must add up to the total)</option><option value="percent">Percentages (must add up to 100)</option></select>
      <textarea name="custom" placeholder="Ali 30&#10;Mum 20">${esc(customText)}</textarea>
    </fieldset>

    <label class="field">Notes<textarea name="notes">${esc(e.notes)}</textarea></label>
    <label class="field">Receipt (photo, PDF or text)<input name="file" type="file" accept="application/pdf,text/*,image/*"></label>
    <button type="button" class="ghost wide" data-act="ocr-receipt" style="margin-bottom:8px">Read photo text</button>
    ${e.attachmentName ? `<p class="muted">Attached: ${esc(e.attachmentName)}</p>` : ''}
    <p class="muted" style="font-size:.86rem">Text and PDF receipts fill in blank fields, including line items. Photos are kept; "Read photo text" needs an internet connection the first time, and the free reader is then kept by the browser. Check every field before saving.</p>
    <div class="row actions">
      ${isEdit ? `<button type="button" class="ghost danger" data-act="del-expense" data-id="${e.id}">Delete</button>` : ''}
      <button type="button" class="ghost" data-cancel>Not yet</button>
      <button type="submit" class="primary">Lock it in</button>
    </div>
  </form>`;
}

async function saveExpenseForm(f) {
  const trip = cur();
  const fd = new FormData(f);
  const amountCents = toCents(fd.get('amount') || '');
  if (amountCents === null) return toast('Enter the amount.');
  let items = [];
  let custom = [];
  let customKind = fd.get('customKind') || 'amount';
  const mode = fd.get('mode') || 'equal';
  if (mode === 'items') {
    const r = parseItemLines(fd.get('items'), trip);
    if (r.error) return toast(r.error);
    items = r.items;
  }
  if (mode === 'custom') {
    const r = parseSplitLines(fd.get('custom'), trip);
    if (r.error) return toast(r.error);
    custom = r.rows;
    customKind = r.kind;
  }
  let payments = null;
  if ((fd.get('payments') || '').trim()) {
    const r = parseSplitLines(fd.get('payments'), trip);
    if (r.error) return toast(r.error);
    if (r.kind === 'percent') return toast('Split payments use amounts, not percentages.');
    payments = r.rows.map((x) => ({ person: x.person, cents: x.value }));
  }
  const id = f.dataset.id || `x${uid()}`;
  const old = f.dataset.id ? trip.expenses.find((x) => x.id === f.dataset.id) : null;
  const file = f.elements.file.files[0];
  const cand = {
    id, title: fd.get('title'), merchant: fd.get('merchant'), date: fd.get('date'), category: fd.get('category'),
    paymentMethod: fd.get('paymentMethod'), notes: fd.get('notes'), amountCents,
    currency: String(fd.get('currency') || trip.baseCurrency || 'MYR').trim().toUpperCase(),
    rate: Number(fd.get('rate')), paidBy: fd.get('paidBy'), payments, mode,
    selected: fd.getAll('sel'), items, custom, customKind,
    tax: toCents(fd.get('tax') || '') ?? 0, serviceCharge: toCents(fd.get('serviceCharge') || '') ?? 0,
    attachmentId: old?.attachmentId ?? null, attachmentName: old?.attachmentName ?? null,
  };
  if (file) { cand.attachmentId = `${id}-receipt`; cand.attachmentName = file.name; }
  const built = buildExpense(cand, trip);
  if (!built.ok) return toast(built.error);
  const dup = findDuplicate(trip, built.expense);
  if (dup && !confirm(`This looks like a repeat of "${dup.title}" on ${dup.date} for the same amount. Save it anyway?`)) return;
  if (file) {
    try { await saveFile(cand.attachmentId, file, file.name); } catch { built.expense.attachmentId = null; toast('Could not keep the receipt on this phone.'); }
  }
  const i = trip.expenses.findIndex((x) => x.id === built.expense.id);
  if (i >= 0) trip.expenses[i] = built.expense; else trip.expenses.push(built.expense);
  persist(); closeSheet(); route(); toast('Expense saved.');
}

// Fills blank expense fields from receipt text. The user checks everything before saving.
function fillReceipt(form, text) {
  const r = parseReceiptText(text);
  const items = parseReceiptItems(text);
  const setIfBlank = (name, value) => {
    const el = form.elements[name];
    if (el && value !== null && value !== undefined && value !== '' && !el.value) el.value = value;
  };
  setIfBlank('title', r.merchant);
  setIfBlank('merchant', r.merchant);
  setIfBlank('date', r.date);
  setIfBlank('amount', r.totalCents !== null ? fmt(r.totalCents) : null);
  setIfBlank('tax', r.taxCents !== null ? fmt(r.taxCents) : null);
  setIfBlank('serviceCharge', r.serviceCents !== null ? fmt(r.serviceCents) : null);
  if (r.currency) {
    const cur = form.elements.currency;
    if (cur && (cur.value === '' || cur.value === cur.defaultValue)) {
      cur.value = r.currency;
      cur.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  const ta = form.elements.items;
  if (items.length && ta && !ta.value.trim()) {
    ta.value = items.map((it) => `${it.name} ${fmt(it.cents)}`).join('\n');
    const modeItems = form.querySelector('input[name=mode][value=items]');
    if (modeItems) modeItems.checked = true;
  }
  if (!items.length && r.totalCents === null && !r.merchant) {
    return toast('Could not read that receipt. Type the details in; the file is still attached.');
  }
  toast(items.length
    ? `Read ${items.length} items. Check names, amounts and who each one is for.`
    : 'Read the receipt. Check the amount and currency before saving.');
}

document.addEventListener('change', async (e) => {
  const input = e.target;
  if (input.name !== 'file' || input.form?.id !== 'expense-form' || !input.files[0]) return;
  const file = input.files[0];
  if (/^image\//.test(file.type) || /\.(jpe?g|png|heic|webp)$/i.test(file.name)) {
    return toast('Photo attached. Tap "Read photo text" to read it, or type the details in.');
  }
  let text = '';
  try { text = /\.pdf$/i.test(file.name) ? pdfText(await file.arrayBuffer()) : await file.text(); } catch { text = ''; }
  fillReceipt(input.form, text);
});

// Photo reading is optional. A free OCR reader loads from the internet the first time, then the browser keeps it.
let ocrLoading = null;
function loadOcr() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!ocrLoading) {
    ocrLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      s.onload = () => resolve(window.Tesseract);
      s.onerror = () => { ocrLoading = null; reject(new Error('offline')); };
      document.head.appendChild(s);
    });
  }
  return ocrLoading;
}
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act="ocr-receipt"]');
  if (!btn) return;
  const form = btn.closest('form');
  const file = form?.elements.file?.files[0];
  if (!file) return toast('Attach a photo first.');
  btn.disabled = true;
  btn.textContent = 'Reading photo…';
  try {
    const T = await loadOcr();
    const { data } = await T.recognize(file, 'eng');
    fillReceipt(form, data.text || '');
  } catch {
    toast('Could not read the photo. Check the connection (needed the first time) or type the details in.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Read photo text';
  }
});

function paymentForm(trip, from, to) {
  const max = transferBetween(trip, from, to);
  const base = trip.baseCurrency || 'MYR';
  return `<h2>Record a payment</h2>
  <form id="payment-form" class="form" data-from="${from}" data-to="${to}">
    <p class="lede">${esc(personName(trip, from))} pays ${esc(personName(trip, to))}. Still owed: ${esc(base)} ${fmt(max)}.</p>
    <label class="field">Amount actually paid (${esc(base)})<input name="amount" type="number" min="0" step="0.01" max="${fmt(max)}" value="${fmt(max)}" required></label>
    <label class="field">Date paid<input name="date" type="date" value="${todayIso()}" required></label>
    <p class="muted" style="font-size:.86rem">Only record a payment once it has really happened. Partial amounts are fine.</p>
    <div class="row actions"><button type="button" class="ghost" data-cancel>Not yet</button><button type="submit" class="primary">Record payment</button></div>
  </form>`;
}

// Show the exchange-rate field only when the currency differs from the trip's currency.
document.addEventListener('input', (e) => {
  if (e.target.name !== 'currency' || e.target.form?.id !== 'expense-form') return;
  const trip = cur();
  const code = e.target.value.trim().toUpperCase();
  const field = document.getElementById('rate-field');
  if (!field || !trip) return;
  field.hidden = code === '' || code === (trip.baseCurrency || 'MYR');
});

document.addEventListener('click', (e) => {
  const del = e.target.closest('[data-act="del-expense"]');
  if (!del) return;
  const trip = cur();
  if (!confirm('Delete this expense? Balances update automatically.')) return;
  const old = trip.expenses.find((x) => x.id === del.dataset.id);
  if (old?.attachmentId) deleteFile(old.attachmentId).catch(() => {});
  trip.expenses = trip.expenses.filter((x) => x.id !== del.dataset.id);
  persist(); closeSheet(); route(); toast('Expense deleted.');
});

// ---------- Start ----------
const NAV_ITEMS = [
  ['home', 'Home', ICON.home], ['trips', 'Trips', ICON.trips], ['plan', 'Plan', ICON.calendar],
  ['money', 'Money', ICON.wallet], ['more', 'More', ICON.more],
];
const HREF = { home: '#home', trips: '#trips', plan: '#plan', money: '#money', more: '#more' };
nav.innerHTML = NAV_ITEMS.map(([key, label, icon]) =>
  `<a href="${HREF[key]}" data-view="${key}"><span class="ic">${icon}</span><span>${label}</span></a>`).join('');

applyTheme();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
initState();
window.addEventListener('hashchange', route);
route();
showOnboarding();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
