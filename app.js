import { passportStatus, dayWalkPlan, parseBackup } from './logic.js';
import { loadTrip, saveTrip, clearTrip, saveFile, getFile, deleteFile } from './storage.js';

const view = document.getElementById('view');
const sheet = document.getElementById('sheet');
const fab = document.getElementById('fab');
const TYPES = ['Flight', 'Hotel', 'Transport', 'Activity', 'Restaurant', 'Other'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayIso = () => new Date().toISOString().slice(0, 10);
const uid = () => Math.random().toString(36).slice(2, 10);
const daysBetween = (fromIso, toIso) =>
  Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / 86400000);

function sampleTrip() {
  return {
    name: 'Manchester, UK',
    startDate: '2027-04-03',
    endDate: '2027-04-10',
    walkLimitMeters: 400,
    travelers: [
      { id: uid(), name: 'Me', nationality: '', passportNo: '', passportExpiry: '' },
      { id: uid(), name: 'Mom', nationality: '', passportNo: '', passportExpiry: '' },
    ],
    items: [
      { id: uid(), type: 'Hotel', title: 'Hotel in Manchester city centre (sample)', date: '2027-04-03', time: '15:00', place: 'Manchester city centre', confirmation: '', notes: 'Sample item. Replace with your booking.', walkToNextMeters: 300 },
      { id: uid(), type: 'Activity', title: 'Lunch (sample)', date: '2027-04-04', time: '12:30', place: 'Near hotel', confirmation: '', notes: '', walkToNextMeters: 900 },
      { id: uid(), type: 'Activity', title: 'Museum visit (sample)', date: '2027-04-04', time: '14:30', place: 'Museum', confirmation: '', notes: 'Take a taxi from lunch.', walkToNextMeters: 0 },
    ],
  };
}

let trip = loadTrip();
if (!trip) {
  trip = sampleTrip();
  saveTrip(trip);
}

function persist() {
  if (!saveTrip(trip)) toast("Couldn't save. Your phone may be full. Export a backup now.");
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 4000);
}

const STATUS_LABEL = {
  ok: ['Good to go', 'good'],
  warn: ['Renew soon-ish', 'warn'],
  'expires-during-trip': ['Expires mid-escape', 'bad'],
  expired: ['Expired. Oops.', 'bad'],
};

// Countdown line for the trip header. Dates are ISO strings, so text comparison works.
function countdownLine(today) {
  if (!trip.startDate || !trip.endDate) return '';
  if (today < trip.startDate) {
    const n = daysBetween(today, trip.startDate);
    return `${n} ${n === 1 ? 'day' : 'days'} until nobody can reach me`;
  }
  if (today <= trip.endDate) return 'Disappearance in progress. Ignore your inbox. ✈️';
  return 'Disappearance successfully completed ✅';
}

function renderTimeline() {
  const items = [...trip.items].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  const days = {};
  items.forEach((it) => { (days[it.date || 'No date'] ||= []).push(it); });
  const dayKeys = Object.keys(days);
  if (!items.length) {
    view.innerHTML = `<h1 class="hero">Where are we <em class="c-coral">disappearing</em> to?</h1>
      <p class="muted">${esc(trip.name)}</p>
      <div class="empty"><h2>Nothing booked yet</h2><p>Suspiciously relaxing. Tap <b>+</b> to plan your escape.</p></div>`;
    return;
  }
  view.innerHTML = `<h1 class="hero">Where are we <em class="c-coral">disappearing</em> to?</h1>
    <p class="muted">${esc(trip.name)} · ${esc(trip.startDate)} to ${esc(trip.endDate)}</p>
    <p class="countdown">${esc(countdownLine(todayIso()))}</p>
    <div class="recap"><p class="recap-title">Damage so far</p><div class="stats">
      <div class="stat"><b>${dayKeys.length}</b><span>Days</span></div>
      <div class="stat"><b>${items.length}</b><span>Receipts</span></div>
      <div class="stat"><b>${trip.travelers.length}</b><span>Accomplices</span></div>
    </div></div>
    <h2 class="section-title">Upcoming disappearances</h2>` +
    dayKeys.map((d, di) => `<section class="day"><div class="day-tab"><span class="timeline-dot"></span>Day ${String(di + 1).padStart(2, '0')}<span class="chip">${esc(d)}</span></div>` +
      days[d].map((it) => `<article class="card">
        <div class="row"><span class="tag">${esc(it.type)}</span><span class="muted">${esc(it.time || '')}</span></div>
        <h3>${esc(it.title)}</h3>
        ${it.place ? `<p class="muted">${esc(it.place)}</p>` : ''}
        ${it.confirmation ? `<details><summary>Confirmation code</summary><p class="code">${esc(it.confirmation)}</p></details>` : ''}
        ${it.notes ? `<p>${esc(it.notes)}</p>` : ''}
        ${it.walkToNextMeters ? `<p class="muted">Walk to next: ${Math.round(it.walkToNextMeters)} m</p>` : ''}
        <div class="row actions">
          ${it.fileId ? `<button data-open="${it.id}">Open file</button>` : ''}
          <button data-edit="${it.id}">Edit</button>
          <button data-del="${it.id}" class="danger">Delete</button>
        </div>
      </article>`).join('') + `</section>`).join('');
}

function renderTravelers() {
  view.innerHTML = `<h1 class="hero">Your <em class="c-sage">accomplices</em></h1>
    <p class="muted">Who's coming along for the chaos?</p>` + trip.travelers.map((t) => {
    const [label, cls] = t.passportExpiry
      ? STATUS_LABEL[passportStatus(t.passportExpiry, trip.endDate, todayIso())]
      : ['Passport? Unknown 🤷', 'warn'];
    return `<article class="card">
      <div class="row"><h3>${esc(t.name)}</h3><span class="pill ${cls}">${label}</span></div>
      <p class="muted">Nationality: ${esc(t.nationality || '-')} · Passport: ${esc(t.passportNo || '-')}</p>
      <p class="muted">Expiry: ${esc(t.passportExpiry || '-')}</p>
      <div class="row actions"><button data-tedit="${t.id}">Edit</button>
      <button data-tdel="${t.id}" class="danger">Remove</button></div>
    </article>`;
  }).join('') + `<button class="wide" data-tadd>+ Add an accomplice</button>`;
}

function renderDayPlan() {
  const byDay = {};
  [...trip.items].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
    .forEach((it) => { (byDay[it.date || 'No date'] ||= []).push(it); });
  const days = Object.keys(byDay);
  if (!days.length) {
    view.innerHTML = `<h1 class="hero">Walk-o-<em class="c-lilac">meter</em></h1><p class="muted">Add bookings and we'll count your steps. Sort of.</p>`;
    return;
  }
  view.innerHTML = `<h1 class="hero">Walk-o-<em class="c-lilac">meter</em></h1>
    <p class="muted">Max walk between stops: ${trip.walkLimitMeters} m.</p>` +
    days.map((d, di) => {
      const items = byDay[d];
      const plan = dayWalkPlan(items, trip.walkLimitMeters);
      return `<section class="day"><h2>Day ${String(di + 1).padStart(2, '0')} · ${esc(d)}</h2><p class="muted">Total walking: ${Math.round(plan.totalMeters)} m</p>` +
        items.map((it, i) => `<div class="stop">
          <span>${esc(it.time || '--:--')} · ${esc(it.title)}</span>
          ${plan.overLimit.includes(i) ? '<span class="pill bad">Too far, bestie</span>' : ''}
          ${plan.restAfter.includes(i) ? '<span class="pill warn">Sit-down break 🪑</span>' : ''}
        </div>`).join('') + `</section>`;
    }).join('');
}

function renderSettings() {
  view.innerHTML = `<h1 class="hero">Control <em class="c-coral">room</em></h1>
    <label class="field">Max walk between stops (metres)
      <input id="walk-limit" type="number" min="50" step="50" value="${trip.walkLimitMeters}"></label>
    <button id="save-settings" class="wide">Lock it in</button>
    <h2>Safety net</h2>
    <p class="muted">Your data lives on this phone only. Export a backup so one dropped phone doesn't ruin the trip.</p>
    <button id="export" class="wide">Export backup</button>
    <label class="field">Import a backup
      <input id="import" type="file" accept="application/json,.json"></label>
    <h2>Danger zone</h2>
    <button id="clear" class="wide danger">Wipe everything (dramatic)</button>`;
}

const views = { timeline: renderTimeline, travelers: renderTravelers, day: renderDayPlan, settings: renderSettings };

function route() {
  const name = (location.hash || '#timeline').slice(1);
  const fn = views[name] || renderTimeline;
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === name));
  fab.hidden = name === 'settings';
  fn();
  window.scrollTo(0, 0);
}

function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-inner">${html}</div>`;
  sheet.hidden = false;
}
function closeSheet() { sheet.hidden = true; sheet.innerHTML = ''; }

function itemForm(item = {}) {
  return `<h2>${item.id ? 'Tweak this escape' : 'Plan your escape'}</h2>
  <form id="item-form">
    <label class="field">Type<select name="type">${TYPES.map((t) => `<option ${item.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="field">Title<input name="title" required value="${esc(item.title)}"></label>
    <label class="field">Date<input name="date" type="date" value="${esc(item.date)}"></label>
    <label class="field">Time<input name="time" type="time" value="${esc(item.time)}"></label>
    <label class="field">Place<input name="place" value="${esc(item.place)}"></label>
    <label class="field">Confirmation code<input name="confirmation" value="${esc(item.confirmation)}"></label>
    <label class="field">Notes<textarea name="notes">${esc(item.notes)}</textarea></label>
    <label class="field">Walk to next stop (metres, optional)<input name="walkToNextMeters" type="number" min="0" value="${esc(item.walkToNextMeters ?? '')}"></label>
    <label class="field">Attach receipt or ticket (PDF or photo)<input name="file" type="file" accept="application/pdf,image/*"></label>
    <div class="row actions"><button type="button" data-cancel>Not yet</button><button type="submit" class="primary">Lock it in</button></div>
  </form>`;
}

function travelerForm(t = {}) {
  return `<h2>${t.id ? 'Edit accomplice' : 'Add an accomplice'}</h2>
  <form id="traveler-form">
    <label class="field">Name<input name="name" required value="${esc(t.name)}"></label>
    <label class="field">Nationality<input name="nationality" value="${esc(t.nationality)}"></label>
    <label class="field">Passport number<input name="passportNo" value="${esc(t.passportNo)}"></label>
    <label class="field">Passport expiry<input name="passportExpiry" type="date" value="${esc(t.passportExpiry)}"></label>
    <div class="row actions"><button type="button" data-cancel>Not yet</button><button type="submit" class="primary">Lock it in</button></div>
  </form>`;
}

fab.addEventListener('click', () => {
  const name = (location.hash || '#timeline').slice(1);
  if (name === 'travelers') openSheet(travelerForm());
  else openSheet(itemForm());
});

sheet.addEventListener('click', async (e) => {
  if (e.target.matches('[data-cancel]') || e.target === sheet) closeSheet();
});

sheet.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const data = Object.fromEntries(new FormData(f).entries());
  if (f.id === 'traveler-form') {
    const t = { id: f.dataset.id || uid(), name: data.name, nationality: data.nationality, passportNo: data.passportNo, passportExpiry: data.passportExpiry };
    const i = trip.travelers.findIndex((x) => x.id === t.id);
    if (i >= 0) trip.travelers[i] = t; else trip.travelers.push(t);
  } else {
    const file = f.querySelector('input[name=file]').files[0];
    const item = {
      id: f.dataset.id || uid(), type: data.type, title: data.title, date: data.date, time: data.time,
      place: data.place, confirmation: data.confirmation, notes: data.notes,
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
  }
  persist();
  closeSheet();
  route();
});

view.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.del) {
    if (!confirm('Delete this booking? No take-backs.')) return;
    const it = trip.items.find((x) => x.id === b.dataset.del);
    if (it?.fileId) await deleteFile(it.fileId).catch(() => {});
    trip.items = trip.items.filter((x) => x.id !== b.dataset.del);
    persist(); route();
  } else if (b.dataset.edit) {
    openSheet(itemForm(trip.items.find((x) => x.id === b.dataset.edit)));
    sheet.querySelector('form').dataset.id = b.dataset.edit;
  } else if (b.dataset.open) {
    const it = trip.items.find((x) => x.id === b.dataset.open);
    const rec = await getFile(it.fileId).catch(() => null);
    if (!rec) return toast('That file went missing. Re-attach it.');
    window.open(URL.createObjectURL(rec.blob), '_blank');
  } else if (b.dataset.tadd) {
    openSheet(travelerForm());
  } else if (b.dataset.tedit) {
    const t = trip.travelers.find((x) => x.id === b.dataset.tedit);
    openSheet(travelerForm(t));
    sheet.querySelector('form').dataset.id = t.id;
  } else if (b.dataset.tdel) {
    if (!confirm('Remove this accomplice?')) return;
    trip.travelers = trip.travelers.filter((x) => x.id !== b.dataset.tdel);
    persist(); route();
  }
});

view.addEventListener('click', (e) => {
  if (e.target.id === 'save-settings') {
    const v = Number(document.getElementById('walk-limit').value);
    if (!Number.isFinite(v) || v < 50) return toast('Enter at least 50 m. Be realistic.');
    trip.walkLimitMeters = v; persist(); toast('Saved. Look at you being organised.');
  } else if (e.target.id === 'export') {
    const blob = new Blob([JSON.stringify({ version: 1, trip }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `seeunever-backup-${todayIso()}.json`;
    a.click();
  } else if (e.target.id === 'clear') {
    if (!confirm('Wipe everything on this phone? Export a backup first.')) return;
    clearTrip(); trip = sampleTrip(); persist(); route(); toast('Fresh start. Sample trip restored.');
  }
});

view.addEventListener('change', async (e) => {
  if (e.target.id !== 'import') return;
  const file = e.target.files[0];
  if (!file) return;
  const r = parseBackup(await file.text());
  if (!r.ok) return toast(r.error);
  if (!confirm('Replace current trip data with this backup?')) return;
  trip = r.data.trip; persist(); route(); toast('Backup imported. Welcome back, planner.');
});

const SLIDES = [
  { cls: 'a', icon: '✈️', title: 'Plan your <em class="c-coral">escape</em>. See you never.', body: 'Bookings, passports and plans for everyone, all in one place.' },
  { cls: 'b', icon: '🧾', title: 'Keep every <em class="c-sage">receipt</em>', body: 'Type bookings in or attach a PDF or photo. We won\'t judge the spending.' },
  { cls: 'c', icon: '🚶', title: 'Walk at <em class="c-lilac">your pace</em>', body: 'Walking distances and sit-down breaks for every day. Knees approved.' },
];

function showOnboarding() {
  if (localStorage.getItem('tripPlanner.onboarded')) return;
  let i = 0;
  const el = document.createElement('div');
  el.className = 'onb';
  document.body.appendChild(el);
  const finish = () => { localStorage.setItem('tripPlanner.onboarded', '1'); el.remove(); };
  const draw = () => {
    const s = SLIDES[i];
    const last = i === SLIDES.length - 1;
    el.innerHTML = `<div class="onb-top">${last ? '' : '<button data-skip>Skip</button>'}</div>
      <div class="onb-art"><div class="onb-card ${s.cls}">${s.icon}</div></div>
      <div class="onb-text"><h1 class="hero">${s.title}</h1><p>${s.body}</p></div>
      <div class="onb-foot"><div class="dots">${SLIDES.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
        ${last ? '<button class="primary" data-next>Let\'s disappear</button>' : '<button class="round-btn" data-next aria-label="Next">→</button>'}
      </div>`;
  };
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-skip]')) return finish();
    if (e.target.closest('[data-next]')) {
      if (i === SLIDES.length - 1) return finish();
      i++;
      draw();
    }
  });
  draw();
}

window.addEventListener('hashchange', route);
route();
showOnboarding();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
