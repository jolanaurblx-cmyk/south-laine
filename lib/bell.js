// South Laine bell schedule (Central time), shared by the game connection.
// Matches the "Daily Schedule" on the website: Monday–Thursday, 4:00–5:40 PM.

export const PERIODS = [
  { p: 1, start: '16:05', end: '16:17' },
  { p: 2, start: '16:19', end: '16:31' },
  { p: 3, start: '16:33', end: '16:45' },
  { p: 4, start: '16:55', end: '17:07' },
  { p: 5, start: '17:09', end: '17:21' },
  { p: 6, start: '17:23', end: '17:35' },
];
export const EARLY_MIN = 3;  // check-in opens this many minutes before a period starts
export const GRACE_MIN = 2;  // after this many minutes past the start, a check-in is Tardy

const mins = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

// Current date, weekday and minute in Central time.
export function centralNow(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false,
  }).formatToParts(now).map(x => [x.type, x.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday, minute: (Number(parts.hour) % 24) * 60 + Number(parts.minute) };
}

// Which period a check-in right now counts for, and whether it is on time.
export function periodNow(now = new Date()) {
  const c = centralNow(now);
  if (!['Mon', 'Tue', 'Wed', 'Thu'].includes(c.weekday)) return { ...c, period: null, reason: 'There are no classes today. Classes meet Monday through Thursday.' };
  for (const x of PERIODS) {
    const s = mins(x.start), e = mins(x.end);
    if (c.minute >= s - EARLY_MIN && c.minute <= e) return { ...c, period: x.p, status: c.minute <= s + GRACE_MIN ? 'P' : 'T' };
  }
  return { ...c, period: null, reason: 'Check-in is only open during class periods (4:05–5:35 PM Central).' };
}

// A Central date (YYYY-MM-DD) and time (HH:MM) → UTC ISO string, with daylight saving handled.
export function centralToUtc(date, time) {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const asCentral = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return new Date(guess + (guess - asCentral)).toISOString();
}
export const centralLabel = iso => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' Central';
