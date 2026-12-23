// Referral types for teachers and administrators.
// Keep in sync with REFTYPES in public/index.html and the Roblox scripts (they get the list from api/game.js).
//   level teacher: anyone whose position can file referrals
//   level admin:   the administrative team (see canAdmin)
//   exec:          the Executive Director (and Owners) only
// "Office Referral" sends the student to administration and stays Open until an administrator resolves it.

export const REF_TYPES = [
  { id: 'Warning', n: 'Verbal Warning', level: 'teacher', sev: 1, d: 'A first, informal correction in class.' },
  { id: 'Student Conference', n: 'Student Conference', level: 'teacher', sev: 1, d: 'A one-on-one talk with the student about expectations.' },
  { id: 'Guardian Contact', n: 'Guardian Contact', level: 'teacher', sev: 1, d: "The teacher contacts the student's guardian about the behavior." },
  { id: 'Seat Change', n: 'Seat Change', level: 'teacher', sev: 1, d: 'The student is moved to a different seat.' },
  { id: 'Loss of Privilege', n: 'Loss of Privilege', level: 'teacher', sev: 2, d: 'A class privilege is taken away for a time.' },
  { id: 'Detention', n: 'Detention', level: 'teacher', sev: 2, d: 'Served in the main office after dismissal.' },
  { id: 'Office Referral', n: 'Office Referral', level: 'teacher', sev: 2, office: true, d: 'Sends the student to administration. Stays open until an administrator decides the outcome.' },
  { id: 'Guidance Referral', n: 'Guidance Referral', level: 'support', sev: 0, guidance: true, d: 'Refers the student to the guidance team (counseling and academic advising). Not a discipline referral.' },
  { id: 'Administrative Warning', n: 'Administrative Warning', level: 'admin', sev: 2, d: 'A formal warning from administration.' },
  { id: 'Restorative Conference', n: 'Restorative Conference', level: 'admin', sev: 2, d: 'A guided meeting to repair harm with the people affected.' },
  { id: 'Behavior Contract', n: 'Behavior Contract', level: 'admin', sev: 3, d: 'A written agreement with clear goals and consequences.' },
  { id: 'Removal from Activities', n: 'Removal from Activities', level: 'admin', sev: 3, d: 'Removed from clubs, sports or events for a time.' },
  { id: 'In-School Suspension', n: 'In-School Suspension', level: 'admin', sev: 4, d: 'Spends class time in a supervised room instead of class.' },
  { id: 'Suspension', n: 'Out-of-School Suspension', level: 'admin', exec: true, sev: 5, d: 'May not attend sessions for a set time. Executive Director only.' },
];
export const REF_IDS = REF_TYPES.map(t => t.id);
export const refType = id => REF_TYPES.find(t => t.id === id);

const ADMIN = ['principal', 'district-exec', 'owner', 'assoc-director', 'dir-ops', 'dir-affairs', 'dir-life', 'coord-support'];
export const canAdmin = u => ADMIN.includes(u?.rank);
export const canExec = u => ['principal', 'district-exec', 'owner'].includes(u?.rank);
// The guidance team follows up on Guidance Referrals.
const GUIDANCE = ['coord-support', 'senior-advisor', 'advisor', 'principal', 'district-exec', 'assoc-director', 'owner'];
export const canGuidance = u => GUIDANCE.includes(u?.rank);
export const GUIDANCE_OUTCOMES = ['Met with student', 'Check-ins scheduled', 'Guardian contacted', 'Referred to administration', 'No further action'];

// The referral types this person may file.
export function allowedTypes(u) {
  return REF_TYPES.filter(t => t.level === 'teacher' || t.level === 'support' || (canAdmin(u) && (!t.exec || canExec(u)))).map(t => t.id);
}
export function checkAllowed(u, id) {
  const t = refType(id);
  if (!t) return 'Choose a referral type from the list.';
  if (t.exec && !canExec(u)) return 'Only the Executive Director can give out-of-school suspensions.';
  if (t.level === 'admin' && !canAdmin(u)) return `${t.n} is an administrative referral. File an Office Referral and administration will decide the outcome.`;
  return null;
}
// A database that hasn't run referrals.sql only accepts the original three types.
export function setupHint(e) {
  return /referrals_action_check|violates check constraint|column .*(status|outcome|resolved)/i.test(String(e?.message || e))
    ? 'The new referral types need a quick database update. Run supabase/referrals.sql in the Supabase SQL Editor, then try again.' : null;
}
