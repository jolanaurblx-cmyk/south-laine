// Signed-in people:
//   POST /api/submit?a=enroll   enrollment form
//   POST /api/submit?a=apply    employment application
//   POST /api/submit?a=profile  staff updates their own directory profile
//   GET  /api/submit?a=mine     my enrollment + job application status

import { json, query, readBody, handler, checkOrigin, HttpError, str, oneOf, int } from '../lib/http.js';
import { list, insert, update, setting, audit } from '../lib/db.js';
import { requireUser } from '../lib/session.js';
import { isStaffRank, POSITIONS } from '../lib/ranks.js';
import { seatsOpen, raiseAlert } from '../lib/enroll.js';
import { notifyApplicant, siteOf } from '../lib/notify.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const CLUBS = ['Student Council', 'Student Leaders', 'Languages Club', "Men's Basketball", "Women's Basketball", 'Soccer', 'Cheerleading', 'Dance', 'Theater Club'];
const ELECTIVES = { 'Visual Art': [6, 7], Psychology: [7], 'Concepts of Studio Building': [7] };
const HEARD = ['A friend', 'Roblox group', 'Discord server list', 'In-game advertisement', 'Other'];
const sentences = t => (String(t).match(/[^.!?]*[A-Za-z][^.!?]*[.!?]+/g) || []).length;
const OPEN_STATES = ['Pending', 'Lottery pool', 'Waitlisted'];

export default handler(async (req, res) => {
  const { a } = query(req);
  const me = await requireUser(req);

  if (req.method === 'GET' && a === 'mine') {
    let payments = [];
    try { payments = await list('payments', { where: { recipient_id: me.id }, order: 'created_at.desc' }); } catch {} // banking.sql may not be run yet

    const [en, jobs] = await Promise.all([
      list('enroll_apps', { where: { discord_id: me.id }, order: 'created_at.desc' }),
      list('job_apps', { where: { discord_id: me.id }, order: 'created_at.desc' }),
    ]);
    return json(res, 200, {
      payments: payments.map(p => ({ amount: p.amount, category: p.category, memo: p.memo, kind: p.kind, status: p.status, by: p.created_by, created_at: p.created_at })),
      enroll: en.map(x => ({ id: x.id, character: x.character, grade: x.grade, status: x.status, waitlist: x.waitlist, created_at: x.created_at })),
      jobs: jobs.map(x => ({ id: x.id, position: x.position, status: x.status, feedback: x.feedback, created_at: x.created_at })),
    });
  }

  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  checkOrigin(req);
  const b = await readBody(req);

  if (a === 'enroll') {
    if (!(await setting('enroll_open', true))) throw new HttpError(403, 'Enrollment is closed right now. Watch the News page and the Laine ISD Discord for the next enrollment period.');
    const grade = int(b.grade, { min: 6, max: 7, field: 'Grade' });
    const elective = oneOf(b.elective, Object.keys(ELECTIVES), 'Elective');
    if (!ELECTIVES[elective].includes(grade)) throw new HttpError(400, `${elective} is for 7th grade only.`);
    const sessions = (Array.isArray(b.sessions) ? b.sessions : []).filter(d => DAYS.includes(d));
    if (sessions.length < 2) throw new HttpError(400, 'Pick at least two sessions.');
    if (!(b.agree1 && b.agree2 && b.agree3)) throw new HttpError(400, 'Please accept all three agreements.');
    const roblox_user = str(b.roblox_user, { min: 3, max: 20, field: 'Roblox username' });
    const roblox_id = str(b.roblox_id, { max: 20 });
    if (roblox_id && !/^\d+$/.test(roblox_id)) throw new HttpError(400, 'A Roblox user ID is numbers only.');
    const mine = await list('enroll_apps', { where: { discord_id: me.id } });
    if (mine.some(x => OPEN_STATES.includes(x.status) || x.status === 'Accepted'))
      throw new HttpError(409, 'You already have an enrollment form in review or are already enrolled.');
    const full = (await seatsOpen(grade)) === 0;
    const row = await insert('enroll_apps', {
      discord_id: me.id, discord_user: me.username, roblox_user, roblox_id: roblox_id || null,
      character: str(b.character, { min: 3, max: 40, field: 'Character name' }), grade, elective,
      clubs: (Array.isArray(b.clubs) ? b.clubs : []).filter(c => CLUBS.includes(c)), sessions,
      background: str(b.background, { min: 10, max: 400, field: 'Character background' }),
      heard: oneOf(b.heard, HEARD, 'How you heard about us'),
      status: full ? 'Lottery pool' : 'Pending', waitlist: null,
    });
    if (full) await raiseAlert(grade);
    await audit(me.username, `submitted an enrollment form for ${grade}th grade (${row.status})`);
    await notifyApplicant(full ? 'lottery' : 'received', row, { site: siteOf(req) });
    return json(res, 200, { ok: true, status: row.status, grade, character: row.character });
  }

  if (a === 'apply') {
    const open = await setting('open_positions', {});
    const posId = Object.keys(POSITIONS).find(k => POSITIONS[k].n === b.position);
    if (!posId || !open[posId]) throw new HttpError(400, 'That position is not open right now.');
    if (b.age15 !== 'Yes') throw new HttpError(400, 'Applicants must be at least 15 years old.');
    if (b.ack1 !== 'Yes' || b.ack2 !== 'Yes') throw new HttpError(400, 'You need to answer Yes to both statements.');
    for (const [k, label] of [['experience', 'Experience'], ['apart', 'What sets you apart'], ['strengths', 'Strengths and weaknesses']])
      if (sentences(b[k]) < 3) throw new HttpError(400, `${label}: please write at least three sentences.`);
    const rp = str(b.rp_name, { min: 3, max: 40, field: 'Preferred name' });
    if (rp.split(/\s+/).length < 2) throw new HttpError(400, 'Please give a first and last name.');
    const pending = await list('job_apps', { where: { discord_id: me.id, status: 'Pending' } });
    if (pending.length) throw new HttpError(409, 'You already have an application waiting for review. Please wait for feedback first.');
    const roblox_id = str(b.roblox_id, { max: 20 });
    if (roblox_id && !/^\d+$/.test(roblox_id)) throw new HttpError(400, 'A Roblox user ID is numbers only.');
    const did = str(b.discord_given_id, { min: 15, max: 20, field: 'Discord ID' });
    if (!/^\d+$/.test(did)) throw new HttpError(400, 'Your Discord ID is a 15 to 20 digit number.');
    await insert('job_apps', {
      discord_id: me.id, discord_user: me.username, discord_given_id: did, rp_name: rp,
      roblox_user: str(b.roblox_user, { min: 3, max: 20, field: 'Roblox username' }), roblox_id: roblox_id || null,
      gender: str(b.gender, { min: 1, max: 40, field: 'Gender' }), age15: 'Yes',
      timezone: str(b.timezone, { min: 2, max: 40, field: 'Time zone' }),
      start_date: str(b.start_date, { min: 10, max: 10, field: 'Start date' }), position: b.position,
      experience: str(b.experience, { max: 3000 }), apart: str(b.apart, { max: 3000 }),
      availability: int(b.availability, { min: 1, max: 10, field: 'Availability' }),
      dedication: int(b.dedication, { min: 1, max: 10, field: 'Dedication' }),
      strengths: str(b.strengths, { max: 3000 }), hr_questions: str(b.hr_questions, { min: 1, max: 500, field: 'Questions for HR' }),
      status: 'Pending', feedback: null,
    });
    await audit(me.username, `applied for ${b.position}`);
    return json(res, 200, { ok: true });
  }

  if (a === 'profile') {
    if (!isStaffRank(me.rank)) throw new HttpError(403, 'Only staff have directory profiles.');
    const rid = str(b.roblox_id, { max: 20 });
    if (rid && !/^\d+$/.test(rid)) throw new HttpError(400, 'A Roblox user ID is numbers only.');
    await update('users', { id: me.id }, {
      roblox_id: rid || null, bio: str(b.bio, { max: 500, field: 'Bio' }),
      display_name: str(b.display_name, { max: 40, field: 'Directory name' }) || null,
    });
    return json(res, 200, { ok: true });
  }

  throw new HttpError(404, 'Not found');
});
