// Academics and student records.
//   GET  /api/school?a=bootstrap&date=YYYY-MM-DD   staff: everything their position may see
//   GET  /api/school?a=me                          student: their own schedule, grades, attendance, meetings
//   POST /api/school?a=<action>                    see the switch below

import { studentProgramMap, setStudentPrograms, programNames } from '../lib/programs.js';
import { json, query, readBody, handler, checkOrigin, HttpError, str, oneOf, int } from '../lib/http.js';
import { list, get, insert, update, upsert, remove, setting, setSetting, audit } from '../lib/db.js';
import { requireUser } from '../lib/session.js';
import { may, isStaffRank } from '../lib/ranks.js';
import { COURSES, PERIODS, scheduleOf, defaultSchedule } from '../lib/courses.js';
import { sendDM } from '../lib/discord.js';
import { caps, enrolledCounts } from '../lib/enroll.js';
import { CATEGORIES, STATUSES, recalc, forStudent } from '../lib/assignments.js';
import { refType, checkAllowed, canAdmin, canGuidance, GUIDANCE_OUTCOMES, allowedTypes, setupHint } from '../lib/referrals.js';
import { notifyReferral, notifyResolved, sentLine, resolvedLine } from '../lib/refNotify.js';
import { siteOf } from '../lib/notify.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TERM_DEFAULT = 'Term 1 · Winter 2026–27';
import { TOPICS, TIMES, PLACES } from '../lib/advising.js';
import { CATEGORIES as PAY_CATS, KINDS as PAY_KINDS, paymentNotice, voidNotice, statement } from '../lib/bank.js';
const NURSE_ACTIONS = ['First aid, returned to class', "Rested in nurse's office", 'Sent home (left session)', 'Referred to Student Support'];

const nameOf = u => u.display_name || u.global_name || u.username;
const ACADEMIC = ['attendance', 'gradebook', 'refs', 'records', 'review', 'health', 'files', 'meetings', 'reports', 'courses', 'manage', 'banking'];
function need(me, tool) { if (!may(me, tool)) throw new HttpError(403, 'Your position does not have access to this tool.'); }
const isLeader = me => ['principal', 'district-exec', 'owner'].includes(me.rank);

async function studentById(id) {
  const st = await get('students', { id });
  if (!st) throw new HttpError(404, 'Student not found.');
  return st;
}
// Each course has a teacher and an optional substitute (any staff member).
async function coverage() {
  const [t, s] = await Promise.all([setting('course_teachers', {}), setting('course_subs', {})]);
  return { t, s };
}
const assignedTo = (cov, id) => Object.keys(COURSES).filter(c => cov.t[c] === id || cov.s[c] === id);
// The Principal and Owner work in any course, and the Director of Campus Operations can take
// attendance in any course. Everyone else only works in the courses they teach or substitute.
const anyCourse = (me, tool) => isLeader(me) || (tool === 'attendance' && me.rank === 'dir-ops');
async function needTeach(me, tool) {
  if (may(me, tool)) return;
  if (!assignedTo(await coverage(), me.id).length) throw new HttpError(403, 'Your position does not have access to this tool.');
}
async function checkCourse(me, tool, course) {
  if (anyCourse(me, tool)) return;
  const cov = await coverage();
  if (cov.t[course] !== me.id && cov.s[course] !== me.id) throw new HttpError(403, `You aren't assigned to teach or substitute ${course}. Ask the Executive Director or Director of Campus Operations to assign it in the Courses tab.`);
}

export default handler(async (req, res) => {
  const { a, date } = query(req);
  const me = await requireUser(req);
  const who = nameOf(me);
  const term = await setting('term', TERM_DEFAULT);

  /* ---------------- Student view ---------------- */
  if (req.method === 'GET' && a === 'me') {
    let st = await get('students', { discord_id: me.id });
    // A student who enrolled in the Roblox game is connected to their portal account
    // once they link the same Roblox account (Overview → Link Roblox Account).
    if (!st && me.roblox_user_id) {
      const ingame = await get('students', { roblox_id: String(me.roblox_user_id) });
      if (ingame && String(ingame.discord_id || '').startsWith('rbx:')) {
        await update('students', { id: ingame.id }, { discord_id: me.id, discord_user: me.username });
        await audit(nameOf(me), `connected their portal account to ${ingame.roblox_user}'s student record (enrolled in the game)`);
        st = { ...ingame, discord_id: me.id, discord_user: me.username };
      }
    }
    if (!st) return json(res, 200, { student: null });
    const [grades, att, meetings, hist] = await Promise.all([
      list('grades', { where: { student_id: st.id, term } }), list('attendance', { where: { student_id: st.id } }),
      list('meetings', { where: { student_id: st.id }, order: 'created_at.desc' }), list('history', { where: { student_id: st.id } }),
    ]);
    const advisors = (await list('users')).filter(u => ['advisor', 'senior-advisor'].includes(u.rank)).map(nameOf);
    const teachers = await setting('course_teachers', {});
    const mine = await forStudent(st, term);
    const programs = (await studentProgramMap())[st.id] || [];
    return json(res, 200, { term, student: { ...st, schedule: scheduleOf(st), programs }, grades, attendance: att, meetings, history: hist, advisors, teachers, ...mine });
  }

  /* ---------------- Staff bootstrap ---------------- */
  if (req.method === 'GET' && a === 'bootstrap') {
    if (!isStaffRank(me.rank)) throw new HttpError(403, 'Staff only.');
    const tools = Object.fromEntries(ACADEMIC.map(t => [t, may(me, t)]));
    tools.suspend = isLeader(me);
    tools.refdel = isLeader(me) || me.rank === 'dir-life';
    tools.refadmin = canAdmin(me);
    tools.refguidance = canGuidance(me);
    tools.refTypes = allowedTypes(me);
    tools.healthwrite = ['coord-support', 'principal', 'district-exec', 'assoc-director', 'owner'].includes(me.rank);
    tools.termclose = isLeader(me);
    const cov = await coverage();
    const assigned = assignedTo(cov, me.id);
    if (assigned.length) tools.attendance = tools.gradebook = true;
    const out = { term, tools, myId: me.id };
    if (!Object.values(tools).some(Boolean)) return json(res, 200, out);
    out.teachers = cov.t;
    out.subs = cov.s;
    const students = await list('students', { order: 'roblox_user.asc' });
    const pmap = await studentProgramMap();
    out.students = students.map(s => ({ ...s, schedule: scheduleOf(s), programs: pmap[s.id] || [] }));
    tools.programs = may(me, 'records') || may(me, 'manage') || may(me, 'enroll');
    // Gradebook and attendance show only assigned courses, except for the Executive Director, Owner and Director of Campus Operations.
    const mine = isLeader(me) || me.rank === 'dir-ops' ? null : assigned;
    out.myCourses = mine;
    // People who see grades only because they teach get only their own courses' records.
    const broad = may(me, 'records') || may(me, 'files') || may(me, 'reports');
    const onlyMine = rows => (mine && !broad ? rows.filter(r => mine.includes(r.course)) : rows);
    if (tools.gradebook || tools.records || tools.files || tools.reports) out.grades = onlyMine(await list('grades', { where: { term } }));
    if (tools.attendance || tools.files || tools.reports) {
      const all = await list('attendance');
      out.attendance = onlyMine(all);
      out.attendanceDay = onlyMine(all.filter(r => !date || String(r.date).slice(0, 10) === date));
    }
    if (tools.refs || tools.files || tools.reports || tools.records) out.referrals = await list('referrals', { order: 'created_at.desc' });
    if (tools.records || tools.review || tools.files || tools.reports) out.reviews = await list('reviews', { order: 'created_at.desc' });
    if (tools.meetings || tools.files || tools.reports) out.meetings = await list('meetings', { order: 'created_at.desc' });
    if (tools.health) out.health = await list('health_visits', { order: 'created_at.desc' });
    if (tools.files || tools.reports || tools.records || tools.manage) out.history = await list('history');
    if (tools.reports) out.sent = await list('reports_sent', { order: 'created_at.desc', limit: 50 });
    if (tools.banking) {
      try { out.payments = await list('payments', { order: 'created_at.desc', limit: 1000 }); }
      catch { out.payments = []; out.bankingSetup = 'Run supabase/banking.sql in the Supabase SQL Editor to turn on Banking.'; }
      out.payees = (await list('users')).filter(u => u.rank && u.rank !== 'visitor').map(u => ({ id: u.id, name: nameOf(u), rank: u.rank, username: u.username }));
    }
    if (tools.gradebook) {
      const asgs = await list('assignments', { where: { term }, order: 'created_at.desc' });
      out.assignments = mine ? asgs.filter(x => mine.includes(x.course)) : asgs;
      out.ascores = out.assignments.length ? await list('assignment_scores', { where: { assignment_id: out.assignments.map(x => x.id) } }) : [];
    }
    if (tools.reports) {
      // School-wide figures for the hiring, enrollment, staffing and operations reports.
      const [jobs, apps, lots, users, open, c, e, sentAll] = await Promise.all([
        list('job_apps', { order: 'created_at.desc' }), list('enroll_apps', { order: 'created_at.desc' }),
        list('lotteries', { order: 'created_at.desc' }), list('users'), setting('open_positions', {}),
        caps(), enrolledCounts(), list('reports_sent', { order: 'created_at.desc', limit: 500 }),
      ]);
      if (!tools.health) out.healthSummary = (await list('health_visits')).map(h => ({ student_id: h.student_id, action: h.action, created_at: h.created_at }));
      out.ops = {
        jobs: jobs.map(j => ({ id: j.id, name: j.rp_name, roblox: j.roblox_user, position: j.position, status: j.status, availability: j.availability, dedication: j.dedication, decided_by: j.decided_by, created_at: j.created_at })),
        apps: apps.map(x => ({ id: x.id, roblox: x.roblox_user, character: x.character, grade: x.grade, status: x.status, waitlist: x.waitlist, via_lottery: x.via_lottery, created_at: x.created_at })),
        lotteries: lots.map(l => ({ grade: l.grade, seats: l.seats, drawn: (l.drawn || []).length, run_by: l.run_by, created_at: l.created_at })),
        staff: users.filter(u => isStaffRank(u.rank)).map(u => ({ id: u.id, name: nameOf(u), rank: u.rank, last_login: u.last_login, roblox: !!u.roblox_user_id })),
        open, caps: c, enrolled: e,
        sentAll: sentAll.map(x => ({ status: x.status, created_at: x.created_at })),
      };
    }
    return json(res, 200, out);
  }

  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  checkOrigin(req);
  const b = await readBody(req);
  const done = (extra = {}) => json(res, 200, { ok: true, ...extra });

  switch (a) {
    /* ---- Attendance ---- */
    case 'att.set': {
      await needTeach(me, 'attendance');
      const st = await studentById(b.student_id);
      const p = int(b.period, { min: 1, max: PERIODS, field: 'Period' });
      const course = scheduleOf(st)[p - 1];
      await checkCourse(me, 'attendance', course);
      const d = str(b.date, { min: 10, max: 10, field: 'Date' });
      if (!DATE.test(d)) throw new HttpError(400, 'Date is not valid.');
      const status = oneOf(b.status, ['P', 'T', 'A'], 'Status');
      await upsert('attendance', { id: `${st.id}|${d}|${p}`, student_id: st.id, date: d, period: p, course, status, term, marked_by: who });
      return done();
    }
    case 'att.all': {
      await needTeach(me, 'attendance');
      const p = int(b.period, { min: 1, max: PERIODS, field: 'Period' });
      const course = oneOf(b.course, Object.keys(COURSES), 'Course');
      await checkCourse(me, 'attendance', course);
      const d = str(b.date, { min: 10, max: 10, field: 'Date' });
      if (!DATE.test(d)) throw new HttpError(400, 'Date is not valid.');
      for (const st of await list('students')) {
        if (scheduleOf(st)[p - 1] !== course) continue;
        await upsert('attendance', { id: `${st.id}|${d}|${p}`, student_id: st.id, date: d, period: p, course, status: 'P', term, marked_by: who });
      }
      await audit(who, `marked everyone present in ${course} · P${p} on ${d}`);
      return done();
    }

    /* ---- Assignments ---- */
    case 'asg.add':
    case 'asg.edit': {
      await needTeach(me, 'gradebook');
      const fields = {
        title: str(b.title, { min: 2, max: 120, field: 'Title' }),
        category: oneOf(b.category, CATEGORIES, 'Category'),
        description: str(b.description || '', { max: 2000, field: 'Instructions' }) || null,
        due_date: b.due_date ? str(b.due_date, { min: 10, max: 10, field: 'Due date' }) : null,
        points: int(b.points, { min: 1, max: 1000, field: 'Points' }),
      };
      if (fields.due_date && !DATE.test(fields.due_date)) throw new HttpError(400, 'Due date is not valid.');
      if (a === 'asg.add') {
        const course = oneOf(b.course, Object.keys(COURSES), 'Course');
        await checkCourse(me, 'gradebook', course);
        await insert('assignments', { ...fields, course, term, created_by: who });
        await audit(who, `posted the assignment "${fields.title}" in ${course}`);
        return done();
      }
      const asg = await get('assignments', { id: b.id });
      if (!asg) throw new HttpError(404, 'Assignment not found.');
      await checkCourse(me, 'gradebook', asg.course);
      await update('assignments', { id: asg.id }, fields);
      if (fields.points !== asg.points) await recalc(asg.course, asg.term, (await list('students')).filter(s => scheduleOf(s).includes(asg.course)), who);
      await audit(who, `edited the assignment "${fields.title}" in ${asg.course}`);
      return done();
    }
    case 'asg.del': {
      await needTeach(me, 'gradebook');
      const asg = await get('assignments', { id: b.id });
      if (!asg) throw new HttpError(404, 'Assignment not found.');
      await checkCourse(me, 'gradebook', asg.course);
      await remove('assignment_scores', { assignment_id: asg.id });
      await remove('assignments', { id: asg.id });
      await recalc(asg.course, asg.term, (await list('students')).filter(s => scheduleOf(s).includes(asg.course)), who);
      await audit(who, `deleted the assignment "${asg.title}" in ${asg.course}`);
      return done();
    }
    case 'asg.scores': {
      await needTeach(me, 'gradebook');
      const asg = await get('assignments', { id: b.id });
      if (!asg) throw new HttpError(404, 'Assignment not found.');
      await checkCourse(me, 'gradebook', asg.course);
      const roster = (await list('students')).filter(s => scheduleOf(s).includes(asg.course));
      const rows = Array.isArray(b.scores) ? b.scores.slice(0, 200) : [];
      for (const r of rows) {
        const st = roster.find(s => String(s.id) === String(r.student_id));
        if (!st) throw new HttpError(400, `That student isn't in ${asg.course}.`);
        const status = oneOf(r.status || 'Graded', STATUSES, 'Status');
        let score = r.score === '' || r.score === null || r.score === undefined ? null : Number(r.score);
        if (score !== null && (!Number.isFinite(score) || score < 0 || score > asg.points * 2)) throw new HttpError(400, `Scores for "${asg.title}" must be between 0 and ${asg.points} (extra credit up to ${asg.points * 2}).`);
        if (status === 'Missing' || status === 'Excused') score = null;
        const feedback = str(r.feedback || '', { max: 500, field: 'Feedback' }) || null;
        await upsert('assignment_scores', { id: `${asg.id}|${st.id}`, assignment_id: asg.id, student_id: st.id, score, status, feedback, graded_by: who });
      }
      await recalc(asg.course, asg.term, roster, who);
      await audit(who, `scored "${asg.title}" in ${asg.course}`);
      return done();
    }

    /* ---- Grades ---- */
    case 'grade.set': {
      await needTeach(me, 'gradebook');
      const st = await studentById(b.student_id);
      const p = int(b.period, { min: 1, max: PERIODS, field: 'Period' });
      const course = scheduleOf(st)[p - 1];
      await checkCourse(me, 'gradebook', course);
      const g = int(b.grade, { min: 0, max: 100, field: 'Grade' });
      await upsert('grades', { id: `${st.id}|${term}|${p}`, student_id: st.id, term, period: p, course, grade: g, updated_by: who });
      await audit(who, `set ${st.roblox_user}'s ${course} grade to ${g}%`);
      return done();
    }

    /* ---- Academic programs (Honors, Special Education, Alternative Education) ---- */
    case 'stu.programs': {
      if (!(may(me, 'records') || may(me, 'manage') || may(me, 'enroll'))) throw new HttpError(403, 'Your position does not have access to this tool.');
      const st = await studentById(b.student_id);
      const before = (await studentProgramMap())[st.id] || [];
      const now = await setStudentPrograms(st.id, b.programs);
      const add = now.filter(p => !before.includes(p)), rem = before.filter(p => !now.includes(p));
      if (add.length || rem.length) await audit(who, `changed ${st.roblox_user}'s academic programs${add.length ? ` (added ${programNames(add).join(', ')})` : ''}${rem.length ? ` (removed ${programNames(rem).join(', ')})` : ''}`);
      return done({ message: now.length ? `${st.character || st.roblox_user}: ${programNames(now).join(', ')}.` : `${st.character || st.roblox_user} isn't in an academic program.` });
    }

    /* ---- Referrals ---- */
    case 'ref.add': {
      need(me, 'refs');
      const st = await studentById(b.student_id);
      const action = String(b.action || '');
      const why = checkAllowed(me, action);
      if (why) throw new HttpError(403, why);
      const row = { student_id: st.id, action, reason: str(b.reason, { min: 3, max: 300, field: 'Reason' }), source: 'Portal', created_by: who };
      if (refType(action).office || refType(action).guidance) row.status = 'Open';
      try { await insert('referrals', row); } catch (e) { const h = setupHint(e); if (h) throw new HttpError(503, h); throw e; }
      await audit(who, `filed ${/^[AEIOU]/i.test(refType(action).n) ? 'an' : 'a'} ${refType(action).n.toLowerCase()} for ${st.roblox_user}`);
      const sent = await notifyReferral(row, st, me, siteOf(req)).catch(() => null);
      return done({ message: (refType(action).office ? 'Office Referral sent to administration.' : refType(action).guidance ? 'Guidance Referral sent to the guidance team.' : `${refType(action).n} filed.`) + sentLine(sent) });
    }
    // An administrator decides what happens with an Office Referral.
    case 'ref.resolve': {
      need(me, 'refs');
      const r = await get('referrals', { id: b.id });
      if (!r || !['Office Referral', 'Guidance Referral'].includes(r.action)) throw new HttpError(404, 'That referral was not found.');
      if (r.status === 'Resolved') throw new HttpError(409, `That ${r.action} was already resolved.`);
      const outcome = String(b.outcome || '');
      if (r.action === 'Guidance Referral') {
        if (!canGuidance(me)) throw new HttpError(403, 'Only the guidance team (Student Support, academic advisors and leadership) follows up on Guidance Referrals.');
        if (!GUIDANCE_OUTCOMES.includes(outcome)) throw new HttpError(400, 'Choose what the guidance team did.');
        const gnote = str(b.note || '', { max: 300, field: 'Note' }) || null;
        const gst = await studentById(r.student_id);
        try { await update('referrals', { id: r.id }, { status: 'Resolved', outcome, resolution: gnote, resolved_by: who, resolved_at: new Date().toISOString() }); }
        catch (e) { const h = setupHint(e); if (h) throw new HttpError(503, h); throw e; }
        let extra = null;
        if (outcome === 'Referred to administration') {
          const orow = { student_id: gst.id, action: 'Office Referral', status: 'Open', reason: `From the guidance team: ${r.reason}${gnote ? ` (${gnote})` : ''}`.slice(0, 300), source: 'Guidance Referral', created_by: who };
          await insert('referrals', orow);
          extra = await notifyReferral(orow, gst, me, siteOf(req)).catch(() => null);
        }
        await audit(who, `followed up on a Guidance Referral for ${gst.roblox_user}: ${outcome.toLowerCase()}`);
        const told = await notifyResolved(r, gst, outcome, gnote, me, siteOf(req)).catch(() => null);
        return done({ message: `Resolved: ${outcome}.${resolvedLine(told)}${sentLine(extra)}` });
      }
      if (!canAdmin(me)) throw new HttpError(403, 'Only the administrative team resolves Office Referrals.');
      if (outcome !== 'No further action') {
        const why = checkAllowed(me, outcome);
        if (why) throw new HttpError(403, why);
        if (refType(outcome).office || refType(outcome).guidance) throw new HttpError(400, 'Choose what administration decided.');
      }
      const note = str(b.note || '', { max: 300, field: 'Note' }) || null;
      const st = await studentById(r.student_id);
      try {
        await update('referrals', { id: r.id }, { status: 'Resolved', outcome, resolution: note, resolved_by: who, resolved_at: new Date().toISOString() });
      } catch (e) { const h = setupHint(e); if (h) throw new HttpError(503, h); throw e; }
      let extra = null;
      if (outcome !== 'No further action') {
        const orow = { student_id: st.id, action: outcome, reason: `Outcome of an Office Referral from ${r.created_by || 'a teacher'}: ${r.reason}${note ? ` (${note})` : ''}`.slice(0, 300), source: 'Office Referral', created_by: who };
        await insert('referrals', orow);
        extra = await notifyReferral(orow, st, me, siteOf(req)).catch(() => null);
      }
      await audit(who, `resolved an Office Referral for ${st.roblox_user}: ${outcome === 'No further action' ? 'no further action' : refType(outcome).n}`);
      const told = await notifyResolved(r, st, outcome, note, me, siteOf(req)).catch(() => null);
      return done({ message: `Resolved: ${outcome === 'No further action' ? 'no further action' : refType(outcome).n}.${resolvedLine(told)}${sentLine(extra)}` });
    }
    case 'ref.del': {
      if (!(isLeader(me) || me.rank === 'dir-life')) throw new HttpError(403, 'Only the Executive Director or Director of Campus Life can remove referrals.');
      const r = await get('referrals', { id: b.id });
      await remove('referrals', { id: b.id });
      await audit(who, `removed a ${r?.action?.toLowerCase() || 'referral'}`);
      return done();
    }

    /* ---- Notes and schedule changes (reviewed by the Executive Director) ---- */
    case 'rv.add': {
      need(me, 'records');
      const st = await studentById(b.student_id);
      const kind = oneOf(b.kind, ['note', 'schedule'], 'Kind');
      const row = { kind, student_id: st.id, created_by: who, status: 'Pending' };
      if (kind === 'note') row.text = str(b.text, { min: 3, max: 1500, field: 'Note' });
      else {
        const p = int(b.period, { min: 1, max: PERIODS, field: 'Period' });
        const to = oneOf(b.to_course, Object.keys(COURSES), 'Course');
        if (!COURSES[to].g.includes(st.grade)) throw new HttpError(400, `${to} isn't offered for ${st.grade}th grade.`);
        const sched = scheduleOf(st);
        const at = sched.indexOf(to);
        if (at >= 0) throw new HttpError(400, `${st.roblox_user} already has ${to} in period ${at + 1}.`);
        if ((await list('reviews', { where: { student_id: st.id, kind: 'schedule', period: p, status: 'Pending' } })).length)
          throw new HttpError(409, `Period ${p} already has a change waiting for review.`);
        Object.assign(row, { period: p, from_course: sched[p - 1], to_course: to, reason: str(b.reason, { min: 3, max: 300, field: 'Reason' }) });
      }
      const created = await insert('reviews', row);
      if (isLeader(me)) await decideReview(created, 'Approved', 'Entered by the Executive Director', who);
      else await audit(who, `sent a ${kind === 'note' ? 'note' : 'schedule change'} for ${st.roblox_user} to the Executive Director`);
      return done({ autoApproved: isLeader(me) });
    }
    case 'rv.decide': {
      need(me, 'review');
      const r = await get('reviews', { id: b.id });
      if (!r || r.status !== 'Pending') throw new HttpError(400, 'This item was already decided.');
      if (r.kind === 'schedule' && b.decision === 'Approved') {
        const st = await studentById(r.student_id), at = scheduleOf(st).indexOf(r.to_course);
        if (at >= 0 && at !== r.period - 1) throw new HttpError(409, `${st.roblox_user} already has ${r.to_course} in period ${at + 1}. Deny this change, or change period ${at + 1} first.`);
      }
      await decideReview(r, oneOf(b.decision, ['Approved', 'Denied'], 'Decision'), str(b.comment, { max: 300 }), who);
      return done();
    }

    /* ---- Advising meetings ---- */
    case 'mtg.request': {
      const st = await get('students', { discord_id: me.id });
      if (!st) throw new HttpError(403, 'Only enrolled students can request advising meetings.');
      const open = (await list('meetings', { where: { student_id: st.id } })).filter(m => ['Requested', 'Scheduled'].includes(m.status));
      if (open.length) throw new HttpError(409, 'You already have an open request.');
      await insert('meetings', {
        student_id: st.id, topic: oneOf(b.topic, TOPICS, 'Topic'), detail: str(b.detail, { min: 3, max: 600, field: 'Details' }),
        preferred_time: oneOf(b.preferred_time, TIMES, 'Preferred time'), place: oneOf(b.place, PLACES, 'Place'),
        advisor_pref: str(b.advisor, { max: 60 }) || 'Any advisor', source: 'Website', status: 'Requested',
      });
      await audit(st.roblox_user, 'requested an advising meeting');
      return done();
    }
    case 'mtg.cancel': {
      const m = await get('meetings', { id: b.id });
      if (!m) throw new HttpError(404, 'Not found.');
      const st = await get('students', { id: m.student_id });
      const own = st && st.discord_id === me.id;
      if (!own) need(me, 'meetings');
      await update('meetings', { id: m.id }, { status: 'Cancelled', handled_by: own ? null : who });
      return done();
    }
    case 'mtg.schedule': {
      need(me, 'meetings');
      const m = await get('meetings', { id: b.id });
      if (!m || m.status !== 'Requested') throw new HttpError(400, 'This request can no longer be scheduled.');
      const when = str(b.when, { min: 16, max: 16, field: 'Date and time' });
      await update('meetings', { id: m.id }, { status: 'Scheduled', meet_at: when, meet_place: oneOf(b.where, PLACES.slice(0, 2), 'Place'), reply: str(b.reply, { max: 300 }) || null, handled_by: who });
      await audit(who, 'scheduled an advising meeting');
      return done();
    }
    case 'mtg.decline': {
      need(me, 'meetings');
      await update('meetings', { id: b.id, status: 'Requested' }, { status: 'Declined', reply: str(b.reply, { max: 300 }) || null, handled_by: who });
      return done();
    }
    case 'mtg.done': {
      need(me, 'meetings');
      const m = await get('meetings', { id: b.id });
      if (!m || m.status !== 'Scheduled') throw new HttpError(400, 'Only scheduled meetings can be completed.');
      await update('meetings', { id: m.id }, { status: 'Completed' });
      const summary = str(b.summary, { max: 1500 });
      if (summary) {
        const created = await insert('reviews', { kind: 'note', student_id: m.student_id, text: `Advising meeting: ${summary}`, created_by: who, status: 'Pending' });
        if (isLeader(me)) await decideReview(created, 'Approved', 'Entered by the Executive Director', who);
      }
      await audit(who, 'completed an advising meeting');
      return done();
    }

    /* ---- Nurse's office ---- */
    case 'health.add': {
      if (!['coord-support', 'principal', 'district-exec', 'assoc-director', 'owner'].includes(me.rank)) throw new HttpError(403, 'Only the Campus Nurse, Student Support and school leaders log visits.');
      const st = await studentById(b.student_id);
      await insert('health_visits', { student_id: st.id, concern: str(b.concern, { min: 3, max: 300, field: 'Concern' }), action: oneOf(b.action, NURSE_ACTIONS, 'Action'), created_by: who });
      await audit(who, `logged a nurse visit for ${st.roblox_user}`);
      return done();
    }

    /* ---- Files, courses and terms ---- */
    case 'file.open': {
      need(me, 'files');
      const st = await studentById(b.student_id);
      await audit(who, `opened ${st.roblox_user}'s student file`);
      return done();
    }
    case 'courses.set': {
      need(me, 'courses');
      const staff = (await list('users')).filter(u => isStaffRank(u.rank));
      const clean = m => {
        const out = {};
        for (const [c, uid] of Object.entries(m || {})) {
          oneOf(c, Object.keys(COURSES), 'Course');
          if (uid && !staff.some(u => u.id === uid)) throw new HttpError(400, 'Teachers and substitutes must be staff members who have signed in.');
          if (uid) out[c] = uid;
        }
        return out;
      };
      const map = clean(b.map), subs = clean(b.subs);
      for (const c of Object.keys(subs)) if (subs[c] === map[c]) delete subs[c];
      await setSetting('course_teachers', map);
      await setSetting('course_subs', subs);
      await audit(who, 'updated course teacher assignments');
      return done();
    }
    case 'term.close': {
      if (!isLeader(me)) throw new HttpError(403, 'Only the Executive Director can close a term.');
      const next = str(b.next, { min: 3, max: 60, field: 'New term name' });
      if (next === term) throw new HttpError(400, 'The new term needs a different name.');
      const [students, grades, att] = await Promise.all([list('students'), list('grades', { where: { term } }), list('attendance', { where: { term } })]);
      for (const st of students) {
        const sched = scheduleOf(st);
        const courses = sched.map((c, i) => ({ c, g: grades.find(g => g.student_id === st.id && g.period === i + 1)?.grade ?? 100, h: !!COURSES[c]?.h }));
        const mine = att.filter(r => r.student_id === st.id);
        await insert('history', { student_id: st.id, term, courses, att: { P: mine.filter(r => r.status === 'P').length, T: mine.filter(r => r.status === 'T').length, A: mine.filter(r => r.status === 'A').length } });
      }
      await setSetting('term', next);
      await audit(who, `closed ${term} and started ${next}`);
      return done();
    }

    /* ---- Students and terms (Directional Team) ---- */
    case 'stu.edit': {
      need(me, 'manage');
      const st = await studentById(b.id);
      const roblox_user = str(b.roblox_user, { min: 3, max: 20, field: 'Roblox username' });
      if (!/^[A-Za-z0-9_]+$/.test(roblox_user)) throw new HttpError(400, 'A Roblox username uses only letters, numbers and underscores.');
      const roblox_id = str(b.roblox_id || '', { max: 20, field: 'Roblox user ID' }) || null;
      if (roblox_id && !/^\d+$/.test(roblox_id)) throw new HttpError(400, 'A Roblox user ID is numbers only.');
      const character = str(b.character, { min: 1, max: 60, field: 'Character name' });
      const grade = Number(oneOf(Number(b.grade), [6, 7], 'Grade'));
      const all = await list('students');
      if (all.some(x => x.id !== st.id && String(x.roblox_user).toLowerCase() === roblox_user.toLowerCase())) throw new HttpError(400, `Another student already uses the Roblox username ${roblox_user}.`);
      if (roblox_id && all.some(x => x.id !== st.id && String(x.roblox_id) === roblox_id)) throw new HttpError(400, 'Another student already uses that Roblox user ID.');
      const patch = { roblox_user, roblox_id, character, grade };
      const changes = [];
      if (st.roblox_user !== roblox_user) changes.push(`username to ${roblox_user}`);
      if ((st.roblox_id || null) !== roblox_id) changes.push('Roblox user ID');
      if ((st.character || '') !== character) changes.push(`character name to ${character}`);
      if (st.grade !== grade) {
        // A new grade means a new set of classes; this term's grades start over.
        patch.schedule = defaultSchedule(grade);
        await remove('grades', { student_id: st.id, term });
        changes.push(`grade to ${grade}th (schedule reset)`);
      }
      await update('students', { id: st.id }, patch);
      if (changes.length) await audit(who, `changed ${st.roblox_user}'s ${changes.join(', ')}`);
      return done();
    }
    case 'stu.del': {
      need(me, 'manage');
      const st = await studentById(b.id);
      for (const t of ['grades', 'attendance', 'referrals', 'reviews', 'meetings', 'health_visits', 'history', 'assignment_scores']) {
        try { await remove(t, { student_id: st.id }); } catch (e) { if (t !== 'assignment_scores') throw e; } // assignments.sql may not be run yet
      }
      await remove('students', { id: st.id });
      await audit(who, `removed the student ${st.roblox_user} (${st.character || 'no character name'}) and all of their records`);
      return done();
    }
    case 'term.rename': {
      need(me, 'manage');
      const from = str(b.from, { min: 1, max: 60, field: 'Term' });
      const to = str(b.to, { min: 3, max: 60, field: 'New name' });
      if (from === to) return done();
      const hist = await list('history');
      if (to === term || hist.some(h => h.term === to)) throw new HttpError(400, `There is already a term called ${to}.`);
      if (from === term) {
        await setSetting('term', to);
        for (const t of ['grades', 'attendance']) await update(t, { term: from }, { term: to });
        try { await update('assignments', { term: from }, { term: to }); } catch {}
        // Grade rows are keyed student|term|period; rewrite their keys so later saves still match.
        for (const g of await list('grades', { where: { term: to } })) {
          const id = `${g.student_id}|${to}|${g.period}`;
          if (g.id !== id) { await remove('grades', { id: g.id }); await upsert('grades', { ...g, id }); }
        }
      } else {
        if (!hist.some(h => h.term === from)) throw new HttpError(404, 'Term not found.');
        await update('history', { term: from }, { term: to });
      }
      await audit(who, `renamed the term ${from} to ${to}`);
      return done();
    }
    case 'term.del': {
      need(me, 'manage');
      const name = str(b.term, { min: 1, max: 60, field: 'Term' });
      if (name === term) throw new HttpError(400, "You can't remove the current term. Close it first, or rename it.");
      const rows = (await list('history', { where: { term: name } })).filter(h => !h.transfer);
      if (!rows.length) throw new HttpError(404, 'Term not found.');
      for (const h of rows) await remove('history', { id: h.id });
      await audit(who, `removed the past term ${name} from ${rows.length} transcripts`);
      return done();
    }

    /* ---- Banking: Robux payment notices ---- */
    case 'pay.send': {
      need(me, 'banking');
      const ids = [...new Set(Array.isArray(b.recipients) ? b.recipients.map(String) : [])];
      if (!ids.length) throw new HttpError(400, 'Pick at least one person to pay.');
      if (ids.length > 50) throw new HttpError(400, 'You can pay up to 50 people at once.');
      const amount = int(b.amount, { min: 1, max: 10000000, field: 'Amount' });
      const category = oneOf(b.category, PAY_CATS, 'Category');
      const kind = oneOf(b.kind, PAY_KINDS, 'Payment type');
      const memo = str(b.memo || '', { max: 120, field: 'Memo' }) || null;
      const users = await list('users');
      const people = ids.map(id => users.find(u => u.id === id));
      if (people.some(u => !u || u.rank === 'visitor')) throw new HttpError(400, 'Payments can only go to people who have signed in to the portal.');
      let delivered = 0;
      const sendOne = async u => {
        const row = await insert('payments', { recipient_id: u.id, recipient_name: nameOf(u), recipient_rank: u.rank, amount, category, memo, kind, created_by: who });
        const r = await sendDM(u.id, paymentNotice(row, who), 'payment.txt').catch(() => ({ ok: false, status: 'Not sent: could not reach Discord' }));
        if (r.ok) delivered++;
        await update('payments', { id: row.id }, { notice: r.status });
      };
      for (let i = 0; i < people.length; i += 4) await Promise.all(people.slice(i, i + 4).map(sendOne));
      await audit(who, `recorded ${people.length === 1 ? 'a' : people.length} R$ ${amount.toLocaleString('en-US')} ${kind === 'Roleplay' ? 'roleplay ' : ''}${category.toLowerCase()} payment${people.length === 1 ? ` for ${nameOf(people[0])}` : 's'}`);
      return done({ notice: `${people.length} payment${people.length === 1 ? '' : 's'} recorded · ${delivered} of ${people.length} Discord notices delivered` });
    }
    case 'pay.void': {
      need(me, 'banking');
      const p = await get('payments', { id: b.id });
      if (!p) throw new HttpError(404, 'Payment not found.');
      if (p.status === 'Voided') return done({ notice: 'Already voided.' });
      await update('payments', { id: p.id }, { status: 'Voided', voided_by: who });
      const r = await sendDM(p.recipient_id, voidNotice(p, who), 'payment.txt').catch(() => ({ ok: false, status: 'Not sent' }));
      await audit(who, `voided a R$ ${p.amount.toLocaleString('en-US')} payment for ${p.recipient_name}`);
      return done({ notice: `Payment voided · Discord: ${r.status}` });
    }
    case 'pay.statement': {
      need(me, 'banking');
      const u = await get('users', { id: String(b.recipient_id || '') });
      if (!u) throw new HttpError(404, 'Person not found.');
      const rows = await list('payments', { where: { recipient_id: u.id }, order: 'created_at.desc' });
      const r = await sendDM(u.id, statement(nameOf(u), rows), 'statement.txt').catch(() => ({ ok: false, status: 'Not sent' }));
      await insert('reports_sent', { title: `Payment Statement · ${nameOf(u)}`, recipient: `${nameOf(u)} (@${u.username})`, status: r.status, sent_by: who });
      await audit(who, `sent a payment statement to ${nameOf(u)}`);
      return done({ notice: `Statement · Discord: ${r.status}` });
    }

    /* ---- Reports sent as Discord messages ---- */
    case 'report.send': {
      need(me, 'reports');
      const title = str(b.title, { min: 3, max: 120, field: 'Title' });
      const text = str(b.text, { min: 10, max: 20000, field: 'Report' });
      let discordId, label;
      if (b.to === 'student') {
        const st = await studentById(b.id);
        discordId = st.discord_id; label = `${st.roblox_user} (@${st.discord_user || 'unknown'})`;
      } else if (b.to === 'staff') {
        const u = await get('users', { id: b.id });
        if (!u || !isStaffRank(u.rank)) throw new HttpError(400, 'Pick a staff member.');
        discordId = u.id; label = `${nameOf(u)} (@${u.username})`;
      } else throw new HttpError(400, 'Pick who to send it to.');
      const r = await sendDM(discordId, text, `${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.txt`);
      await insert('reports_sent', { title, recipient: label, status: r.status, sent_by: who });
      await audit(who, `sent "${title}" to ${label} on Discord (${r.status})`);
      if (!r.ok) throw new HttpError(502, r.status);
      return done({ status: r.status });
    }
  }
  throw new HttpError(404, 'Unknown action');
});

async function decideReview(r, decision, comment, who) {
  await update('reviews', { id: r.id }, { status: decision, reviewer: who, comment: comment || null, decided_at: new Date().toISOString() });
  const st = await get('students', { id: r.student_id });
  if (decision === 'Approved' && r.kind === 'schedule' && st) {
    const sched = [...scheduleOf(st)];
    sched[r.period - 1] = r.to_course;
    await update('students', { id: st.id }, { schedule: sched });
    await remove('grades', { student_id: st.id, period: r.period });  // new class starts fresh
  }
  await audit(who, `${decision.toLowerCase()} ${r.created_by}'s ${r.kind === 'schedule' ? `schedule change for ${st?.roblox_user} (P${r.period} ${r.from_course} → ${r.to_course})` : `note on ${st?.roblox_user}`}`);
}
