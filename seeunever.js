import {
  passportStatus, dayWalkPlan, parseBackup, parseBackupV2, migrateV1,
  tripStatus, countdownText, daysUntil, totalSpent, packingProgress,
} from './logic.js';
import { loadState, saveState, clearAllState, saveFile, getFile, deleteFile } from './storage.js';
import { ICON, typeIcon, TYPE_CLASS, SLIDES_ART } from './icons.js';

const view = document.getElementById('view');
const sheet = document.getElementById('sheet');
const fab = document.getElementById('fab');
fab.innerHTML = ICON.plus;
const nav = document.getElementById('nav');
const TYPES = ['Flight', 'Hotel', 'Transport', 'Activity', 'Restaurant', 'Other'];
const ONBOARD_KEY = 'seeunever.onboarded';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayIso = () => new Date().toISOString().slice(0, 10);
const uid = () => Math.random().toString(36).slice(2, 10);
const money = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- State ----------
let state = { version: 2, activeTripId: null, trips: [] };

function initState() {
  const loaded = loadState();
  if (loaded?.state) {
    state = loaded.state;
  } else if (loaded?.legacyTrip) {
    // One-time move from the single-trip version. Nothing is lost.
    const trip = migrateV1(loaded.legacyTrip, uid());
    state = { version: 2, activeTripId: trip.id, trips: [trip] };
    persist();
  }
}

function persist() {
  if (!saveState(state)) toast("Couldn't save. Your phone may be full. Export a backup now.");
}

const cur = () => state.trips.find((t) => t.id === state.activeTripId) || state.trips[0] || null;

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

function groupByDay(items) {
  const days = {};
  items.forEach((it) => { (days[it.date || 'No date'] ||= []).push(it); });
  return days;
}

// ---------- Small UI helpers ----------
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 4000);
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

function statusPill(status) {
  const map = {
    upcoming: ['Upcoming', 'sky'],
    active: ['In progress', 'orange'],
    completed: ['Completed', 'navy'],
  };
  const [label, cls] = map[status];
  return `<span class="pill ${cls}">${label}</span>`;
}

// ---------- Cover photos (optional, stored on the device) ----------
function coverBlock(trip) {
  return trip.coverId ? `<div class="cover" data-cover="${trip.coverId}" role="img" aria-label="Cover photo for ${esc(trip.name)}"></div>` : '';
}

// Fills every cover element on the current view from the file store.
async function hydrateCovers() {
  const els = view.querySelectorAll('[data-cover]');
  for (const el of els) {
    const rec = await getFile(el.dataset.cover).catch(() => null);
    if (rec && el.isConnected) el.style.backgroundImage = `url("${URL.createObjectURL(rec.blob)}")`;
  }
}

// ---------- Views ----------
function renderHome() {
  const trip = cur();
  if (!trip) {
    view.innerHTML = emptyState(ICON.plane, 'Where are we <em class="c-coral">disappearing</em> to?',
      'Nothing planned yet.',
      `<a class="cta" href="#new">${btnIcon('plus')} Plan your escape</a>`);
    return;
  }
  const today = todayIso();
  const status = tripStatus(trip, today);
  const days = daysUntil(trip.startDate, trip.endDate) + 1;
  const upcoming = sortedItems(trip).filter((it) => !it.date || it.date >= today);
  const next = upcoming[0];
  const spent = totalSpent(trip.items);

  let recap = '';
  if (status === 'completed') {
    recap = `<section class="recap-card">
      <h2>Disappearance successfully completed</h2>
      <p class="muted">${plural(days, 'day')} away, ${plural(trip.items.length, 'receipt')}, ${money(spent)} spent.</p>
      ${trip.completedAt ? `<button class="ghost" data-act="reopen">Reopen this trip</button>` : ''}
    </section>`;
  } else if (!trip.completedAt) {
    recap = `<button class="ghost wide" data-act="mark-complete">Mark as completed</button>`;
  }

  view.innerHTML = `
    ${coverBlock(trip)}
    <p class="muted">${esc(trip.name)}</p>
    <h1 class="hero">Where are we <em class="c-coral">disappearing</em> to?</h1>
    <p class="countdown">${esc(countdownText(trip, today))}</p>
    <div class="stats">
      <div class="stat"><span class="ic">${ICON.calendar}</span><b>${days}</b><span>Days</span></div>
      <div class="stat"><span class="ic">${ICON.receipt}</span><b>${trip.items.length}</b><span>Receipts</span></div>
      <div class="stat"><span class="ic">${ICON.people}</span><b>${trip.travelers.length}</b><span>Accomplices</span></div>
    </div>
    <h2 class="section-title">Next up</h2>
    ${next ? `<article class="card booking">
      ${thumb(next.type)}
      <div class="grow">
        <h3>${esc(next.title)}</h3>
        <p class="muted">${esc(next.date || 'No date')} ${esc(next.time || '')}${next.place ? ' · ' + esc(next.place) : ''}</p>
      </div>
    </article>` : `<p class="muted">Nothing next. Enjoy the quiet.</p>`}
    <div class="quick">
      <button data-act="add-receipt">${btnIcon('receipt')} Add receipt</button>
      <button data-act="add-traveler">${btnIcon('people')} Add accomplice</button>
    </div>
    ${recap}`;
}

function renderTrips() {
  const today = todayIso();
  const live = state.trips.filter((t) => tripStatus(t, today) !== 'completed');
  const past = state.trips.filter((t) => tripStatus(t, today) === 'completed');
  const card = (t) => `<article class="card trip-card" data-act="open-trip" data-id="${t.id}" tabindex="0">
      ${t.coverId ? `<span class="thumb cover-thumb" data-cover="${t.coverId}"></span>` : ''}
      <div class="grow">
        <h3>${esc(t.name)}</h3>
        <p class="muted">${esc(t.startDate)} to ${esc(t.endDate)}</p>
        <p class="muted">${esc(countdownText(t, today))}</p>
      </div>
      ${statusPill(tripStatus(t, today))}
    </article>`;
  view.innerHTML = `<h1 class="hero">My <em class="c-coral">trips</em></h1>
    <a class="cta" href="#new">${btnIcon('plus')} Plan your escape</a>
    <h2 class="section-title">Upcoming disappearances</h2>
    ${live.length ? live.map(card).join('') : `<p class="muted">No upcoming escapes. Time to plan one.</p>`}
    ${past.length ? `<h2 class="section-title">Past escapes</h2>${past.map(card).join('')}` : ''}`;
}

function renderNew() {
  view.innerHTML = `<h1 class="hero">Plan your <em class="c-coral">escape</em></h1>
    <p class="muted">Name it, pick the dates, and we'll handle the rest.</p>
    <form id="trip-form" class="form">
      <label class="field">Trip name<input name="name" required placeholder="Manchester, UK"></label>
      <label class="field">Leaving<input name="startDate" type="date" required></label>
      <label class="field">Back home<input name="endDate" type="date" required></label>
      <label class="field">Max walk between stops (metres)<input name="walkLimitMeters" type="number" min="50" step="50" value="400"></label>
      <label class="field"><span>Cover photo <span class="muted">(optional)</span></span><input name="cover" type="file" accept="image/*"></label>
      <button type="submit" class="cta wide">${btnIcon('plane')} Lock it in</button>
    </form>`;
}

function renderReceipts() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const items = sortedItems(trip);
  const days = groupByDay(items);
  view.innerHTML = `<h1 class="hero">Receipts of <em class="c-coral">bad financial decisions</em></h1>
    <p class="muted">${esc(trip.name)}</p>` +
    (items.length ? Object.keys(days).map((d) => `<section class="day">
      <h2 class="day-label">${esc(d)}</h2>` +
      days[d].map((it) => `<article class="card booking">
        ${thumb(it.type)}
        <div class="grow">
          <h3>${esc(it.title)}</h3>
          <p class="muted">${[it.time, it.place ? esc(it.place) : '', it.cost ? money(it.cost) : ''].filter(Boolean).map((x) => x).join(' · ')}</p>
          ${it.confirmation ? `<details><summary>Confirmation code</summary><p class="code">${esc(it.confirmation)}</p></details>` : ''}
          ${it.notes ? `<p>${esc(it.notes)}</p>` : ''}
          <div class="row actions">
            ${it.fileId ? `<button data-act="open-file" data-id="${it.id}">Open file</button>` : ''}
            <button data-act="edit-item" data-id="${it.id}">Edit</button>
            <button data-act="del-item" data-id="${it.id}" class="danger">Delete</button>
          </div>
        </div>
      </article>`).join('') + `</section>`).join('')
      : emptyState(ICON.receipt, 'Your wallet is safe. For now.', 'No receipts yet. Tap + to add a flight, hotel or ticket.'));
}

function renderCrew() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  view.innerHTML = `<h1 class="hero">Your <em class="c-sage">accomplices</em></h1>
    <p class="muted">Who's coming along for the chaos?</p>` +
    (trip.travelers.length ? trip.travelers.map((t) => {
      const [label, cls] = t.passportExpiry
        ? STATUS_LABEL[passportStatus(t.passportExpiry, trip.endDate, todayIso())]
        : ['Passport date missing', 'orange'];
      return `<article class="card">
        <div class="row"><h3>${esc(t.name)}</h3><span class="pill ${cls}">${label}</span></div>
        <p class="muted">Nationality: ${esc(t.nationality || '-')} · Passport: ${esc(t.passportNo || '-')}</p>
        <p class="muted">Expiry: ${esc(t.passportExpiry || '-')}</p>
        <div class="row actions"><button data-act="edit-traveler" data-id="${t.id}">Edit</button>
        <button data-act="del-traveler" data-id="${t.id}" class="danger">Remove</button></div>
      </article>`;
    }).join('') : emptyState(ICON.people, 'Going solo?', 'Add the people coming along, and check their passports.'))
    + `<button class="ghost wide" data-act="add-traveler">${btnIcon('plus')} Add an accomplice</button>`;
}

const STATUS_LABEL = {
  ok: ['Good to go', 'sky'],
  warn: ['Renew soon-ish', 'orange'],
  'expires-during-trip': ['Expires mid-escape', 'orange'],
  expired: ['Expired. Oops.', 'orange'],
};

function renderSteps() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const byDay = groupByDay(sortedItems(trip));
  const days = Object.keys(byDay);
  view.innerHTML = `<h1 class="hero">Walk-o-<em class="c-lilac">meter</em></h1>
    <p class="muted">Max walk between stops: ${trip.walkLimitMeters} m.</p>` +
    (days.length ? days.map((d, di) => {
      const items = byDay[d];
      const plan = dayWalkPlan(items, trip.walkLimitMeters);
      return `<section class="day"><h2 class="day-label">Day ${String(di + 1).padStart(2, '0')} · ${esc(d)}</h2>
        <p class="muted">Total walking: ${Math.round(plan.totalMeters)} m</p>` +
        items.map((it, i) => `<div class="stop">
          <span>${esc(it.time || '--:--')} · ${esc(it.title)}</span>
          ${plan.overLimit.includes(i) ? '<span class="pill orange">Too far, bestie</span>' : ''}
          ${plan.restAfter.includes(i) ? '<span class="pill sky">Sit-down break</span>' : ''}
        </div>`).join('') + `</section>`;
    }).join('') : emptyState(ICON.steps, 'No steps yet', 'Add bookings to see walking totals per day.'));
}

function renderBudget() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const spent = totalSpent(trip.items);
  const budget = trip.budget;
  let verdict = 'Set a budget to see how much damage you can afford.';
  let pct = 0;
  if (budget) {
    pct = Math.min(100, Math.round((spent / budget) * 100));
    verdict = spent <= budget
      ? `${money(budget - spent)} left to spend.`
      : `Over by ${money(spent - budget)}.`;
  }
  view.innerHTML = `<h1 class="hero"><span class="ic">${ICON.wallet}</span> Damage <em class="c-coral">control</em></h1>
    <div class="stats single">
      <div class="stat big"><b>${money(spent)}</b><span>Spent so far</span></div>
    </div>
    <form id="budget-form" class="form">
      <label class="field">Budget for this trip<input name="budget" type="number" min="0" step="1" value="${budget ?? ''}" placeholder="e.g. 3000"></label>
      <button type="submit" class="ghost wide">Save budget</button>
    </form>
    ${budget ? `<div class="bar${spent > budget ? ' over' : ''}"><span style="width:${pct}%"></span></div><p class="muted">${verdict}</p>` : `<p class="muted">${verdict}</p>`}
    <h2 class="section-title">Where it went</h2>
    ${trip.items.filter((it) => it.cost).length ? sortedItems(trip).filter((it) => it.cost).map((it) => `<div class="stop">
      <span>${esc(it.title)}</span><span>${money(it.cost)}</span></div>`).join('')
      : `<p class="muted">No costs yet. Add a receipt with an amount.</p>`}`;
}

function renderPacking() {
  const trip = cur();
  if (!trip) return renderNoTrip();
  const { done, total } = packingProgress(trip.packing);
  view.innerHTML = `<h1 class="hero">Things you better <em class="c-sky">not forget</em></h1>
    <p class="muted">${done} of ${total} packed</p>
    <form id="packing-form" class="row inline">
      <input name="text" required placeholder="Passport, obviously">
      <button type="submit" class="primary">Add</button>
    </form>` +
    (trip.packing.length ? trip.packing.map((p) => `<div class="pack ${p.done ? 'done' : ''}">
        <button class="check" data-act="pack-toggle" data-id="${p.id}" aria-pressed="${p.done}">${p.done ? ICON.check : ''}</button>
        <span class="grow">${esc(p.text)}</span>
        <button class="icon-btn" data-act="pack-del" data-id="${p.id}" aria-label="Remove">${ICON.trash}</button>
      </div>`).join('')
      : emptyState(ICON.bag, 'Empty bag', 'Add what you must not forget.'));
}

function renderMore() {
  const link = (href, icon, label, sub) => `<a class="menu-row" href="${href}">
    <span class="ic">${icon}</span><span class="grow"><b>${label}</b><span class="muted">${sub}</span></span>
    <span class="ic">${ICON.arrow}</span></a>`;
  view.innerHTML = `<h1 class="hero">More <em class="c-coral">stuff</em></h1>` +
    link('#trips', ICON.trips, 'My trips', 'Every escape you have planned') +
    link('#crew', ICON.people, 'Accomplices', 'Who is coming along') +
    link('#packing', ICON.bag, 'Things you better not forget', 'Packing checklist') +
    link('#settings', ICON.gear, 'Control room', 'Settings, backups and reset');
}

function renderSettings() {
  const trip = cur();
  const tripForm = trip ? `<h2>This trip</h2>
    <form id="settings-form" class="form">
      <label class="field">Trip name<input name="name" required value="${esc(trip.name)}"></label>
      <label class="field">Leaving<input name="startDate" type="date" required value="${esc(trip.startDate)}"></label>
      <label class="field">Back home<input name="endDate" type="date" required value="${esc(trip.endDate)}"></label>
      <label class="field">Max walk between stops (metres)<input name="walkLimitMeters" type="number" min="50" step="50" value="${trip.walkLimitMeters}"></label>
      <label class="field"><span>Cover photo <span class="muted">(optional)</span></span><input name="cover" type="file" accept="image/*"></label>
      ${trip.coverId ? `<label class="check"><input type="checkbox" name="removeCover"> Remove current cover photo</label>` : ''}
      <button type="submit" class="ghost wide">Lock it in</button>
    </form>
    <button class="ghost wide danger" data-act="delete-trip">Delete this trip</button>` : '';
  view.innerHTML = `<h1 class="hero">Control <em class="c-coral">room</em></h1>
    ${tripForm}
    <h2>Safety net</h2>
    <p class="muted">Your data lives on this phone only. Export a backup so one dropped phone doesn't ruin the trip.</p>
    <button class="ghost wide" data-act="export">Export backup</button>
    <label class="field">Import a backup
      <input id="import" type="file" accept="application/json,.json"></label>
    <h2>Danger zone</h2>
    <button class="ghost wide danger" data-act="wipe">Wipe everything (dramatic)</button>`;
}

function renderNoTrip() {
  view.innerHTML = emptyState(ICON.plane, 'No trip selected', 'Plan an escape or open one from My trips.',
    `<a class="cta" href="#new">${btnIcon('plus')} Plan your escape</a>`);
}

// ---------- Components ----------
function thumb(type) {
  return `<span class="thumb ${TYPE_CLASS[type] || 'other'}">${typeIcon(type)}</span>`;
}

function itemForm(item = {}) {
  return `<h2>${item.id ? 'Tweak this receipt' : 'Add a receipt'}</h2>
  <form id="item-form" class="form">
    <label class="field">Type<select name="type">${TYPES.map((t) => `<option ${item.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="field">Title<input name="title" required value="${esc(item.title)}"></label>
    <label class="field">Date<input name="date" type="date" value="${esc(item.date)}"></label>
    <label class="field">Time<input name="time" type="time" value="${esc(item.time)}"></label>
    <label class="field">Place<input name="place" value="${esc(item.place)}"></label>
    <label class="field">Cost<input name="cost" type="number" min="0" step="0.01" value="${item.cost ?? ''}"></label>
    <label class="field">Confirmation code<input name="confirmation" value="${esc(item.confirmation)}"></label>
    <label class="field">Notes<textarea name="notes">${esc(item.notes)}</textarea></label>
    <label class="field">Walk to next stop (metres, optional)<input name="walkToNextMeters" type="number" min="0" value="${esc(item.walkToNextMeters ?? '')}"></label>
    <label class="field">Attach receipt or ticket (PDF or photo)<input name="file" type="file" accept="application/pdf,image/*"></label>
    <div class="row actions"><button type="button" class="ghost" data-cancel>Not yet</button><button type="submit" class="primary">Lock it in</button></div>
  </form>`;
}

function travelerForm(t = {}) {
  return `<h2>${t.id ? 'Edit accomplice' : 'Add an accomplice'}</h2>
  <form id="traveler-form" class="form">
    <label class="field">Name<input name="name" required value="${esc(t.name)}"></label>
    <label class="field">Nationality<input name="nationality" value="${esc(t.nationality)}"></label>
    <label class="field">Passport number<input name="passportNo" value="${esc(t.passportNo)}"></label>
    <label class="field">Passport expiry<input name="passportExpiry" type="date" value="${esc(t.passportExpiry)}"></label>
    <div class="row actions"><button type="button" class="ghost" data-cancel>Not yet</button><button type="submit" class="primary">Lock it in</button></div>
  </form>`;
}

// ---------- Routing and rendering ----------
const views = {
  home: renderHome, trips: renderTrips, new: renderNew, receipts: renderReceipts,
  crew: renderCrew, steps: renderSteps, budget: renderBudget, packing: renderPacking,
  more: renderMore, settings: renderSettings,
};
const NAV_FOR = { home: 'home', receipts: 'receipts', steps: 'steps', budget: 'budget', more: 'more', trips: 'more', crew: 'more', packing: 'more', settings: 'more', new: 'home' };
const FAB_FOR = { receipts: 'add-receipt', crew: 'add-traveler' };

function route() {
  const name = (location.hash || '#home').slice(1);
  const key = views[name] ? name : 'home';
  views[key]();
  const navKey = NAV_FOR[key];
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.view === navKey));
  fab.hidden = !FAB_FOR[key];
  fab.dataset.act = FAB_FOR[key] || '';
  window.scrollTo(0, 0);
  hydrateCovers();
}

// ---------- Events ----------
fab.addEventListener('click', () => {
  if (fab.dataset.act === 'add-traveler') openSheet(travelerForm());
  else openSheet(itemForm());
});

sheet.addEventListener('click', (e) => {
  if (e.target.matches('[data-cancel]') || e.target === sheet) closeSheet();
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || sheet.contains(el)) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const trip = cur();

  if (act === 'open-trip') {
    setCurrent(id); location.hash = '#home';
  } else if (act === 'add-receipt') {
    openSheet(itemForm());
  } else if (act === 'add-traveler') {
    openSheet(travelerForm());
  } else if (act === 'edit-item') {
    openSheet(itemForm(trip.items.find((x) => x.id === id)));
    sheet.querySelector('form').dataset.id = id;
  } else if (act === 'del-item') {
    if (!confirm('Delete this receipt? No take-backs.')) return;
    const it = trip.items.find((x) => x.id === id);
    if (it?.fileId) await deleteFile(it.fileId).catch(() => {});
    trip.items = trip.items.filter((x) => x.id !== id);
    persist(); route();
  } else if (act === 'open-file') {
    const it = trip.items.find((x) => x.id === id);
    const rec = await getFile(it.fileId).catch(() => null);
    if (!rec) return toast('That file went missing. Re-attach it.');
    window.open(URL.createObjectURL(rec.blob), '_blank');
  } else if (act === 'edit-traveler') {
    const t = trip.travelers.find((x) => x.id === id);
    openSheet(travelerForm(t));
    sheet.querySelector('form').dataset.id = id;
  } else if (act === 'del-traveler') {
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
    if (!confirm(`Delete "${trip.name}" and all its receipts? No take-backs.`)) return;
    if (trip.coverId) await deleteFile(trip.coverId).catch(() => {});
    state.trips = state.trips.filter((t) => t.id !== trip.id);
    state.activeTripId = state.trips[0]?.id || null;
    persist(); location.hash = '#home'; route();
  } else if (act === 'export') {
    const blob = new Blob([JSON.stringify({ version: 2, trips: state.trips }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `seeunever-backup-${todayIso()}.json`;
    a.click();
  } else if (act === 'wipe') {
    if (!confirm('Wipe everything on this phone? Export a backup first.')) return;
    clearAllState(); state = { version: 2, activeTripId: null, trips: [] }; persist();
    location.hash = '#home'; route(); toast('Fresh start. Nothing planned yet.');
  }
});

document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (!['trip-form', 'settings-form', 'budget-form', 'packing-form', 'item-form', 'traveler-form'].includes(f.id)) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f).entries());

  if (f.id === 'trip-form') {
    if (!data.startDate || !data.endDate || data.endDate < data.startDate) {
      return toast('Check the dates. Back home must be on or after leaving.');
    }
    const trip = {
      id: uid(), name: data.name, startDate: data.startDate, endDate: data.endDate,
      walkLimitMeters: Number(data.walkLimitMeters) || 400, budget: null, completedAt: null,
      travelers: [], items: [], packing: [], coverId: null,
    };
    const cover = f.querySelector('input[name=cover]').files[0];
    if (cover) {
      trip.coverId = trip.id + '-cover';
      try { await saveFile(trip.coverId, cover, cover.name); } catch { trip.coverId = null; toast('Could not store the cover photo.'); }
    }
    state.trips.push(trip); state.activeTripId = trip.id; persist();
    location.hash = '#home'; route(); toast('Escape planned. Now add the receipts.');
    return;
  }
  if (f.id === 'settings-form') {
    const trip = cur();
    if (data.endDate < data.startDate) return toast('Back home must be on or after leaving.');
    Object.assign(trip, {
      name: data.name, startDate: data.startDate, endDate: data.endDate,
      walkLimitMeters: Math.max(50, Number(data.walkLimitMeters) || 400),
    });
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
    trip.packing.push({ id: uid(), text: data.text.trim(), done: false });
    persist(); route();
    return;
  }
  if (f.id === 'traveler-form') {
    const trip = cur();
    const t = { id: f.dataset.id || uid(), name: data.name, nationality: data.nationality, passportNo: data.passportNo, passportExpiry: data.passportExpiry };
    const i = trip.travelers.findIndex((x) => x.id === t.id);
    if (i >= 0) trip.travelers[i] = t; else trip.travelers.push(t);
    persist(); closeSheet(); route();
    return;
  }
  // Receipt (booking) form
  const trip = cur();
  const file = f.querySelector('input[name=file]').files[0];
  const item = {
    id: f.dataset.id || uid(), type: data.type, title: data.title, date: data.date, time: data.time,
    place: data.place, confirmation: data.confirmation, notes: data.notes,
    cost: data.cost === '' ? 0 : Number(data.cost),
    walkToNextMeters: data.walkToNextMeters === '' ? 0 : Number(data.walkToNextMeters),
  };
  const old = trip.items.find((x) => x.id === item.id);
  item.fileId = old?.fileId || null;
  item.fileName = old?.fileName || null;
  if (file) {
    item.fileId = item.id + '-file';
    item.fileName = file.name;
    try { await saveFile(item.fileId, file, file.name); } catch { toast('Could not store the file on this phone.'); }
  }
  const i = trip.items.findIndex((x) => x.id === item.id);
  if (i >= 0) trip.items[i] = item; else trip.items.push(item);
  persist(); closeSheet(); route();
});

// Packing add form and budget form are on-page, so keep their submit handler above.

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'import') return;
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const v2 = parseBackupV2(text);
  if (v2.ok) {
    if (!confirm('Replace all trips on this phone with this backup?')) return;
    state = { version: 2, activeTripId: v2.data.trips[0]?.id || null, trips: v2.data.trips };
    persist(); route(); return toast('Backup imported.');
  }
  const v1 = parseBackup(text);
  if (!v1.ok) return toast(v2.error || v1.error);
  if (!confirm('Add this single trip from an older backup?')) return;
  const trip = migrateV1(v1.data.trip, uid());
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
      <div class="onb-text"><h1 class="hero">${s.title}</h1><p>${s.body}</p></div>
      <div class="onb-foot"><div class="dots">${SLIDES_ART.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
        ${last ? '<button class="cta" data-next>Let\'s disappear</button>' : '<button class="round-btn" data-next aria-label="Next">' + ICON.arrow + '</button>'}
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

// ---------- Start ----------
const NAV_ITEMS = [
  ['home', 'Home', ICON.home], ['receipts', 'Receipts', ICON.receipt], ['steps', 'Steps', ICON.steps],
  ['budget', 'Budget', ICON.wallet], ['more', 'More', ICON.more],
];
const HREF = { home: '#home', receipts: '#receipts', steps: '#steps', budget: '#budget', more: '#more' };
nav.innerHTML = NAV_ITEMS.map(([key, label, icon]) =>
  `<a href="${HREF[key]}" data-view="${key}"><span class="ic">${icon}</span><span>${label}</span></a>`).join('');

initState();
window.addEventListener('hashchange', route);
route();
showOnboarding();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
