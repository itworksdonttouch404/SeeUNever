// Storage: trip data in localStorage, uploaded files in IndexedDB. All on device.

const TRIP_KEY = 'tripPlanner.v1';
const DB_NAME = 'tripPlanner';
const FILE_STORE = 'files';

export function loadTrip() {
  try {
    const raw = localStorage.getItem(TRIP_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Returns true on success, false if the browser refused the write (e.g. storage full).
export function saveTrip(trip) {
  try {
    localStorage.setItem(TRIP_KEY, JSON.stringify(trip));
    return true;
  } catch {
    return false;
  }
}

export function clearTrip() {
  localStorage.removeItem(TRIP_KEY);
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(FILE_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveFile(id, blob, name) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILE_STORE, 'readwrite');
    tx.objectStore(FILE_STORE).put({ blob, name }, id);
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function getFile(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILE_STORE, 'readonly');
    const req = tx.objectStore(FILE_STORE).get(id);
    req.onsuccess = () => { db.close(); resolve(req.result || null); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function deleteFile(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILE_STORE, 'readwrite');
    tx.objectStore(FILE_STORE).delete(id);
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

// ---- Version 2: many trips in one saved state ----
const STATE_KEY = 'seeunever.v2';

// Returns { state } for v2 data, { legacyTrip } for old single-trip data, or null.
export function loadState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) return { state: JSON.parse(raw) };
    const old = localStorage.getItem(TRIP_KEY);
    if (old) return { legacyTrip: JSON.parse(old) };
  } catch {
    /* corrupted data: treat as empty */
  }
  return null;
}

export function saveState(state) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

// Wipes all trip data on this phone, including the old single-trip key.
export function clearAllState() {
  localStorage.removeItem(STATE_KEY);
  localStorage.removeItem(TRIP_KEY);
}
