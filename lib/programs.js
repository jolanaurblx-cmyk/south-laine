// Academic programs at South Laine. Keep in sync with PROGRAMS in public/index.html and public/learn.html.
// Requested on the enrollment form (website and Roblox), placed when a student is accepted,
// and changed later in Student Records. Stored in settings, so no database changes are needed:
//   enroll_programs  { [enroll_apps id]: ['honors', ...] }   what the applicant asked for
//   student_programs { [students id]: ['honors', ...] }      what the student is placed in
import { setting, setSetting } from './db.js';

export const PROGRAMS = {
  honors: { n: 'Honors', d: 'Advanced coursework and a faster pace for students ready for a challenge. Honors classes count more toward a weighted GPA.' },
  sped: { n: 'Special Education', d: 'Individualized support and classroom accommodations, with a support plan that teachers follow.' },
  alted: { n: 'Alternative Education', d: 'A flexible program with smaller groups, extra structure and a personalized pace, for students who do better in a different setting.' },
};
export const cleanPrograms = v => [...new Set((Array.isArray(v) ? v : []).map(String).filter(p => PROGRAMS[p]))];
export const programNames = ids => cleanPrograms(ids).map(p => PROGRAMS[p].n);

export async function appPrograms(appId) { return (await setting('enroll_programs', {}))[appId] || []; }
export async function setAppPrograms(appId, ids) {
  const all = await setting('enroll_programs', {});
  const v = cleanPrograms(ids);
  if (v.length) all[appId] = v; else delete all[appId];
  await setSetting('enroll_programs', all);
}
export async function studentProgramMap() { return setting('student_programs', {}); }
export async function setStudentPrograms(studentId, ids) {
  const all = await setting('student_programs', {});
  const v = cleanPrograms(ids);
  if (v.length) all[studentId] = v; else delete all[studentId];
  await setSetting('student_programs', all);
  return v;
}
