// Enrollment seats, lottery pool and alerts (shared by submit.js and staff.js).

import { appPrograms, setStudentPrograms } from './programs.js';
import crypto from 'node:crypto';
import { list, insert, update, setting, audit } from './db.js';
import { defaultSchedule } from './courses.js';

export const DEFAULT_CAPS = { 6: 30, 7: 30 };

export async function caps() {
  return { ...DEFAULT_CAPS, ...(await setting('enroll_caps', {})) };
}
export async function enrolledCounts() {
  const students = await list('students');
  return { 6: students.filter(s => s.grade === 6).length, 7: students.filter(s => s.grade === 7).length };
}
export async function seatsOpen(grade) {
  const [c, e] = [await caps(), await enrolledCounts()];
  return Math.max(0, (c[grade] || 0) - (e[grade] || 0));
}

// One open alert per grade at a time.
export async function raiseAlert(grade) {
  const open = await list('alerts', { where: { grade, done: false } });
  if (!open.length) {
    await insert('alerts', { kind: 'lottery', grade, done: false });
    await audit('System', `${grade}th grade reached its enrollment cap. Enrollment team notified to run a lottery.`);
  }
}

export async function renumberWaitlist(grade) {
  const wl = (await list('enroll_apps', { where: { grade, status: 'Waitlisted' }, order: 'waitlist.asc' }));
  for (let i = 0; i < wl.length; i++) if (wl[i].waitlist !== i + 1) await update('enroll_apps', { id: wl[i].id }, { waitlist: i + 1 });
}

export async function enrollFromApp(app, programs) {
  const st = await insert('students', {
    roblox_user: app.roblox_user, roblox_id: app.roblox_id || null, discord_id: app.discord_id,
    discord_user: app.discord_user, character: app.character, grade: app.grade, enrolled_at: new Date().toISOString(),
    schedule: defaultSchedule(app.grade, app.elective),
  });
  // Place the student in the academic programs staff chose (or the ones they asked for).
  const progs = programs !== undefined ? programs : await appPrograms(app.id);
  if (st && progs?.length) await setStudentPrograms(st.id, progs);
  return st;
}

// Fisher–Yates with crypto randomness.
export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
