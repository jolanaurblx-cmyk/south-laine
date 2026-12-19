// Signed-in people:
//   POST /api/submit?a=enroll   enrollment form
//   POST /api/submit?a=apply    employment application
//   POST /api/submit?a=profile  staff updates their own directory profile
//   GET  /api/submit?a=mine     my enrollment + job application status

import { json, query, readBody, handler, checkOrigin, HttpError, str, oneOf, int } from '../lib/http.js';
import { list, insert, update, setting, audit } from '../lib/db.js';
import { requireUser } from '../lib/session.js';
import { isStaffRank, POSITIONS } from '../lib/ranks.js';
import { siteOf } from '../lib/notify.js';
import { createEnrollment } from '../lib/enrollForm.js';

const sentences = t => (String(t).match(/[^.!?]*[A-Za-z][^.!?]*[.!?]+/g) || []).length;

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
    const row = await createEnrollment(b, { discord_id: me.id, discord_user: me.username, roblox_user: b.roblox_user, roblox_id: str(b.roblox_id, { max: 20 }), actor: me.username }, { site: siteOf(req) });
    return json(res, 200, { ok: true, status: row.status, grade: row.grade, character: row.character });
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
