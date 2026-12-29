// One icon style: 24px grid, 2px rounded stroke, drawn in code (no emoji, no photos).
const svg = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const ICON = {
  plane: svg('<path d="M2.5 12.5l19-7-7 19-2.5-8-9.5-4z"/>'),
  home: svg('<path d="M3 11.5L12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  receipt: svg('<path d="M6 3h12v18l-2.5-1.7L13 21l-2.5-1.7L8 21l-2-1.7V3z"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  steps: svg('<circle cx="9" cy="4.5" r="1.5"/><path d="M7 21l2-6 3-3 2 3 3 2M10 12l-1-4 3-2"/>'),
  wallet: svg('<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H18v3"/><path d="M3 7.5V18a1.5 1.5 0 0 0 1.5 1.5H21V9H4.5"/><path d="M16 14h.01"/>'),
  more: svg('<path d="M5 12h.01M12 12h.01M19 12h.01"/>'),
  people: svg('<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5a3 3 0 0 1 0 6"/><path d="M18 20a6 6 0 0 0-3-5"/>'),
  bag: svg('<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  trips: svg('<path d="M3 6h18M3 12h18M3 18h12"/>'),
  calendar: svg('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  pin: svg('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  card: svg('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'),
  share: svg('<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  map: svg('<path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4z"/><path d="M9 4v13.5M15 6.5V20"/>'),
  external: svg('<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>'),
};

const TYPE_PATHS = {
  Flight: ICON.plane,
  Hotel: svg('<path d="M3 18V7M3 14h18v4M21 14v-3a2 2 0 0 0-2-2h-6v5"/>'),
  Transport: svg('<path d="M5 16V11l2-4h10l2 4v5M5 16h14M7 16v2M17 16v2"/>'),
  Activity: svg('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z"/>'),
  Restaurant: svg('<path d="M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 21V3c-2 1-3 3.5-3 6.5 0 1.5 1 2.5 3 2.5"/>'),
  Other: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>'),
};

export const typeIcon = (type) => TYPE_PATHS[type] || TYPE_PATHS.Other;

// Colour family per booking type, used for the thumbnail tile.
export const TYPE_CLASS = {
  Flight: 'sky', Hotel: 'orange', Transport: 'navy', Activity: 'mint', Restaurant: 'peach', Other: 'lilac',
};

// Onboarding art, drawn in code.
export const SLIDES_ART = [
  { cls: 'a', svg: ICON.plane, title: 'Plan your <em class="c-coral">escape</em>. See you never.', body: 'Bookings, passports and plans for everyone, all in one place.' },
  { cls: 'b', svg: ICON.receipt, title: 'Keep every <em class="c-sage">receipt</em>', body: "Type bookings in or attach a PDF or photo. We won't judge the spending." },
  { cls: 'c', svg: ICON.steps, title: 'Walk at <em class="c-lilac">your pace</em>', body: 'Walking distances and sit-down breaks for every day.' },
];
