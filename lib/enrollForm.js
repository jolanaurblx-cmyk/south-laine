// The enrollment form, shared by the website (api/submit.js) and the Roblox game (api/game.js).
import { list, insert, setting, audit } from './db.js';
import { HttpError, str, int, oneOf } from './http.js';
import { seatsOpen, raiseAlert } from './enroll.js';
import { notifyApplicant } from './notify.js';
import { PROGRAMS, cleanPrograms, setAppPrograms } from './programs.js';

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const CLUBS = ['Student Council', 'Student Leaders', 'Languages Club', "Men's Basketball", "Women's Basketball", 'Soccer', 'Cheerleading', 'Dance', 'Theater Club'];
export const ELECTIVES = { 'Visual Art': [6, 7], Psychology: [7], 'Concepts of Studio Building': [7], 'MS French I': [7], 'Introduction to Studio': [6], 'Physical Education': [6, 7], 'Broadcast and Digital Media': [6, 7] };
export const HEARD = ['A friend', 'Roblox group', 'Discord server list', 'In-game advertisement', 'Other'];
export const OPEN_STATES = ['Pending', 'Lottery pool', 'Waitlisted'];
export const PROGRAM_OPTIONS = Object.entries(PROGRAMS).map(([id, p]) => ({ id, n: p.n, d: p.d }));

// who: { discord_id, discord_user, roblox_user, roblox_id, actor }
export async function createEnrollment(b, who, { site } = {}) {
  if (!(await setting('enroll_open', true))) throw new HttpError(403, 'Enrollment is closed right now. Watch the News page and the Laine ISD Discord for the next enrollment period.');
  const grade = int(b.grade, { min: 6, max: 7, field: 'Grade' });
  const elective = oneOf(b.elective, Object.keys(ELECTIVES), 'Elective');
  if (!ELECTIVES[elective].includes(grade)) throw new HttpError(400, `${elective} is for ${ELECTIVES[elective][0]}th grade only.`);
  const sessions = [...new Set((Array.isArray(b.sessions) ? b.sessions : []).filter(d => DAYS.includes(d)))];
  if (sessions.length < 2) throw new HttpError(400, 'Pick at least two sessions.');
  if (!(b.agree1 && b.agree2 && b.agree3)) throw new HttpError(400, 'Please accept all three agreements.');
  const roblox_user = str(who.roblox_user, { min: 3, max: 20, field: 'Roblox username' });
  const roblox_id = who.roblox_id ? String(who.roblox_id) : null;
  if (roblox_id && !/^\d+$/.test(roblox_id)) throw new HttpError(400, 'A Roblox user ID is numbers only.');

  // One open form per person: checked by Discord account and by Roblox account.
  const lower = roblox_user.toLowerCase();
  const [apps, students] = await Promise.all([list('enroll_apps'), list('students')]);
  const mine = apps.filter(x => x.discord_id === who.discord_id || (roblox_id && String(x.roblox_id) === roblox_id) || String(x.roblox_user).toLowerCase() === lower);
  if (mine.some(x => OPEN_STATES.includes(x.status) || x.status === 'Accepted') || students.some(s => (roblox_id && String(s.roblox_id) === roblox_id) || String(s.roblox_user).toLowerCase() === lower))
    throw new HttpError(409, 'You already have an enrollment form in review or are already enrolled.');

  const full = (await seatsOpen(grade)) === 0;
  const row = await insert('enroll_apps', {
    discord_id: who.discord_id, discord_user: who.discord_user, roblox_user, roblox_id,
    character: str(b.character, { min: 3, max: 40, field: 'Character name' }), grade, elective,
    clubs: [...new Set((Array.isArray(b.clubs) ? b.clubs : []).filter(c => CLUBS.includes(c)))], sessions,
    background: str(b.background, { min: 10, max: 400, field: 'Character background' }),
    heard: oneOf(b.heard, HEARD, 'How you heard about us'),
    status: full ? 'Lottery pool' : 'Pending', waitlist: null,
  });
  const programs = cleanPrograms(b.programs);
  if (programs.length) { await setAppPrograms(row.id, programs); row.programs = programs; }
  if (full) await raiseAlert(grade);
  await audit(who.actor, `submitted an enrollment form for ${grade}th grade (${row.status})${who.discord_id.startsWith('rbx:') ? ' in the game' : ''}`);
  await notifyApplicant(full ? 'lottery' : 'received', row, { site });
  return row;
}
