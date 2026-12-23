// Roblox game connection.
// Every request needs the header  Authorization: Bearer <SIS_GAME_KEY>.
// Only Roblox game servers hold the key (stored as a Roblox secret), and they send the
// player's real UserId, so players can't pretend to be someone else.
//
//   GET  /api/game?a=player&userId=123&username=Name   classes, grades, assignments, meetings, staff permissions
//   GET  /api/game?a=assignments&...                   same as player (kept for older scripts)
//   GET  /api/game?a=news                              latest announcements for the in-game news board
//   POST /api/game?a=checkin    { userId, username, course }                            classroom check-in
//   POST /api/game?a=referral   { staffUserId, studentUserId, studentUsername, action, reason }
//   POST /api/game?a=advising   { userId, username, topic, detail, preferredTime, place }

import { refType, checkAllowed, allowedTypes, setupHint } from '../lib/referrals.js';
import { notifyReferral } from '../lib/refNotify.js';
import { siteOf } from '../lib/notify.js';
import crypto from 'node:crypto';
import { json, query, readBody, handler, HttpError, str, oneOf } from '../lib/http.js';
import { list, get, insert, upsert, setting, setSetting, audit } from '../lib/db.js';
import { scheduleOf, COURSES } from '../lib/courses.js';
import { forStudent } from '../lib/assignments.js';
import { may, RANKS } from '../lib/ranks.js';
import { periodNow, centralNow, centralLabel } from '../lib/bell.js';
import { TOPICS, TIMES, PLACES } from '../lib/advising.js';
import { createEnrollment, DAYS, CLUBS, ELECTIVES, HEARD, OPEN_STATES, PROGRAM_OPTIONS } from '../lib/enrollForm.js';
import { caps, enrolledCounts } from '../lib/enroll.js';

const TERM_DEFAULT = 'Term 1 · Winter 2026–27';
const letter = n => (n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 70 ? 'C' : n >= 60 ? 'D' : 'F');
const fmtDue = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : 'No due date');
const num = n => (Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1));
const nameOf = u => u.display_name || u.global_name || u.username;
const isLeader = u => ['principal', 'district-exec', 'owner'].includes(u.rank);
const STATUS = { P: 'Present', T: 'Tardy', A: 'Absent' };

function checkKey(req) {
  const key = (process.env.SIS_GAME_KEY || '').trim();
  if (key.length < 24) throw new HttpError(503, 'The game connection is not set up: add SIS_GAME_KEY (at least 24 characters) in Vercel.');
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const a = crypto.createHash('sha256').update(got).digest(), b = crypto.createHash('sha256').update(key).digest();
  if (!got || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Wrong game key.');
}

// Remember when the game last connected (at most every 5 minutes) for the Game Connection page.
async function touch(req) {
  try {
    const last = await setting('game_last_seen', null);
    if (last && Date.now() - Date.parse(last.at) < 5 * 60 * 1000) return;
    const place = String(req.headers['roblox-id'] || '').replace(/\D/g, '').slice(0, 20) || null;
    await setSetting('game_last_seen', { at: new Date().toISOString(), place });
  } catch {}
}

const idOf = v => (/^\d{1,20}$/.test(String(v ?? '')) ? String(v) : null);
const userOf = v => (/^[A-Za-z0-9_]{3,20}$/.test(String(v ?? '')) ? String(v) : null);

// Find the student for a Roblox player: by Roblox ID, by a linked portal account, then by username.
async function findStudent(userId, username) {
  if (userId) {
    const st = await get('students', { roblox_id: userId });
    if (st) return st;
    const u = await get('users', { roblox_user_id: userId });
    if (u) { const s2 = await get('students', { discord_id: u.id }); if (s2) return s2; }
  }
  if (username) {
    const lower = username.toLowerCase();
    return (await list('students')).find(s => String(s.roblox_user).toLowerCase() === lower) || null;
  }
  return null;
}
// Staff are only recognized through a Roblox account they linked with Roblox sign-in in the portal.
const findStaff = async userId => (userId ? get('users', { roblox_user_id: userId }) : null);

async function playerData(uid, uname) {
  const staffUser = await findStaff(uid);
  const staff = staffUser && staffUser.rank !== 'visitor' && staffUser.rank !== 'student' ? {
    name: nameOf(staffUser), position: RANKS[staffUser.rank]?.n || staffUser.rank,
    canRefer: may(staffUser, 'refs'), canSuspend: isLeader(staffUser), refTypes: may(staffUser, 'refs') ? allowedTypes(staffUser).map(id => ({ id, n: refType(id).n })) : [],
  } : null;
  const st = await findStudent(uid, uname);
  if (!st) return { ok: true, enrolled: false, staff, enroll: await enrollInfo(uid, uname) };

  const term = await setting('term', TERM_DEFAULT);
  const [grades, teachers, users, mine, meetings] = await Promise.all([
    list('grades', { where: { student_id: st.id, term } }), setting('course_teachers', {}), list('users'), forStudent(st, term),
    list('meetings', { where: { student_id: st.id }, order: 'created_at.desc' }),
  ]);
  const teacherName = id => { const u = users.find(x => x.id === id); return u ? nameOf(u) : 'To be assigned'; };
  const courses = scheduleOf(st).map((course, i) => {
    const g = grades.find(x => x.period === i + 1);
    return { period: i + 1, course, teacher: teacherName(teachers[course]), grade: g ? g.grade : null, letter: g ? letter(g.grade) : null };
  });
  const scoreOf = id => mine.scores.find(s => String(s.assignment_id) === String(id));
  const today = centralNow().date;
  const assignments = mine.assignments.map(x => {
    const s = scoreOf(x.id);
    const graded = s && s.score !== null && s.score !== undefined && (s.status === 'Graded' || s.status === 'Late');
    const status = s?.status === 'Missing' ? 'Missing' : s?.status === 'Excused' ? 'Excused' : graded ? (s.status === 'Late' ? 'Late' : 'Graded')
      : x.due_date && String(x.due_date).slice(0, 10) < today ? 'Past due' : 'Not graded yet';
    return {
      course: x.course, title: x.title, category: x.category, instructions: x.description || '', due: fmtDue(x.due_date), dueDate: x.due_date ? String(x.due_date).slice(0, 10) : null,
      points: x.points, score: graded ? Number(s.score) : null, status,
      result: graded ? `${num(s.score)}/${x.points} (${Math.round((Number(s.score) / x.points) * 100)}%)` : status === 'Missing' ? `0/${x.points}` : '',
      feedback: s?.feedback || '',
    };
  }).sort((p, q) => {
    const open = r => (r.status === 'Not graded yet' || r.status === 'Past due' ? 0 : 1);
    return open(p) - open(q) || String(p.dueDate || '9999').localeCompare(String(q.dueDate || '9999'));
  });
  const openMeetings = meetings.filter(m => ['Requested', 'Scheduled'].includes(m.status)).map(m => ({
    topic: m.topic, status: m.status, when: m.meet_at ? String(m.meet_at).replace('T', ' ') : '', where: m.meet_place || '', with: m.handled_by || '', message: m.reply || '',
  }));
  // Meetings staff scheduled with this student (meetings.sql may not be run yet).
  try {
    const keys = [`s:${st.id}`, ...(st.discord_id ? [`u:${st.discord_id}`] : [])];
    const rows = await list('appointment_people', { where: { person: keys } });
    const appts = rows.length ? await list('appointments', { where: { id: rows.map(r => r.appointment_id) }, order: 'starts_at.asc' }) : [];
    for (const m of appts) {
      if (m.status === 'Cancelled' || Date.parse(m.starts_at) + m.minutes * 60000 < Date.now()) continue;
      openMeetings.push({ topic: m.title, status: 'Scheduled', when: centralLabel(m.starts_at), where: m.place, with: m.organizer_name || '', message: m.notes || '' });
    }
  } catch {}
  return {
    ok: true, enrolled: true, term, staff,
    student: { username: st.roblox_user, character: st.character || '', grade: st.grade },
    courses, assignments, meetings: openMeetings,
    todo: assignments.filter(a => a.status === 'Not graded yet' || a.status === 'Past due').length,
  };
}

// Enrollment status and form choices for a player who isn't a student yet.
async function enrollInfo(uid, uname) {
  const [open, c, e, apps] = await Promise.all([setting('enroll_open', true), caps(), enrolledCounts(), list('enroll_apps', { order: 'created_at.desc' })]);
  const lower = String(uname || '').toLowerCase();
  const app = apps.find(x => (uid && String(x.roblox_id) === uid) || String(x.roblox_user).toLowerCase() === lower);
  return {
    open: !!open,
    seats: { 6: Math.max(0, (c[6] || 0) - (e[6] || 0)), 7: Math.max(0, (c[7] || 0) - (e[7] || 0)) },
    application: app ? { status: app.status, grade: app.grade, character: app.character, waitlist: app.waitlist, canReapply: !OPEN_STATES.includes(app.status) && app.status !== 'Accepted' } : null,
    options: { days: DAYS, clubs: CLUBS, heard: HEARD, electives: Object.entries(ELECTIVES).map(([name, grades]) => ({ name, grades })), programs: PROGRAM_OPTIONS.map(p => p.n) },
  };
}

export default handler(async (req, res) => {
  checkKey(req);
  await touch(req);
  const q = query(req);
  const a = q.a;

  if (req.method === 'GET') {
    if (a === 'player' || a === 'assignments') {
      const uid = idOf(q.userId), uname = userOf(q.username);
      if (!uid && !uname) throw new HttpError(400, 'userId or username is required.');
      return json(res, 200, await playerData(uid, uname));
    }
    if (a === 'news') {
      const news = await list('announcements', { order: 'created_at.desc', limit: 5 });
      return json(res, 200, { ok: true, news: news.map(n => ({ title: n.title, body: String(n.body || '').slice(0, 300), date: new Date(n.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }) })) });
    }
    throw new HttpError(400, 'Unknown request.');
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  const b = await readBody(req);
  const ok = (message, extra = {}) => json(res, 200, { ok: true, message, ...extra });
  const no = message => json(res, 200, { ok: false, message });

  switch (a) {
    /* ---- Classroom check-in ---- */
    case 'checkin': {
      const uid = idOf(b.userId), uname = userOf(b.username);
      const course = oneOf(b.course, Object.keys(COURSES), 'Course');
      const st = await findStudent(uid, uname);
      if (!st) return no("You aren't enrolled at South Laine yet. Apply on the website under Admissions.");
      const sched = scheduleOf(st);
      const testMode = await setting('game_test_mode', false);
      let period, status, date;
      if (testMode) {
        const i = sched.indexOf(course);
        if (i < 0) return no(`${course} isn't on your schedule.`);
        period = i + 1; status = 'P'; date = centralNow().date;
      } else {
        const now = periodNow();
        if (!now.period) return no(now.reason);
        if (sched[now.period - 1] !== course) return no(`This is ${course}. Right now (Period ${now.period}) you have ${sched[now.period - 1]}.`);
        period = now.period; status = now.status; date = now.date;
      }
      const id = `${st.id}|${date}|${period}`;
      const prev = await get('attendance', { id });
      if (prev && (prev.status === 'P' || prev.status === 'T')) return ok(`You're already checked in to ${course} (${STATUS[prev.status]}).`, { status: prev.status });
      const term = await setting('term', TERM_DEFAULT);
      await upsert('attendance', { id, student_id: st.id, date, period, course, status, term, marked_by: 'In-game check-in' });
      return ok(status === 'P' ? `Checked in to ${course}. You're on time!` : `Checked in to ${course}. You're marked Tardy.`, { status, period, testMode: !!testMode });
    }

    /* ---- Referrals from staff in the game ---- */
    case 'referral': {
      const staffUser = await findStaff(idOf(b.staffUserId));
      if (!staffUser) return no('Link your Roblox account in the SIS Portal (Overview → Link Roblox Account) to file referrals in the game.');
      if (!may(staffUser, 'refs')) return no("Your position can't file referrals.");
      const action = String(b.action || '');
      const why = checkAllowed(staffUser, action);
      if (why) return no(why);
      const reason = str(b.reason, { min: 3, max: 300, field: 'Reason' });
      const st = await findStudent(idOf(b.studentUserId), userOf(b.studentUsername));
      if (!st) return no("That player isn't an enrolled student.");
      if (staffUser.roblox_user_id && st.roblox_id && String(st.roblox_id) === String(staffUser.roblox_user_id)) return no("You can't file a referral for yourself.");
      const who = nameOf(staffUser);
      const row = { student_id: st.id, action, reason, source: 'In-game', created_by: who };
      if (refType(action).office || refType(action).guidance) row.status = 'Open';
      try { await insert('referrals', row); } catch (e) { const h = setupHint(e); if (h) return no(h); throw e; }
      await audit(who, `filed ${/^[AEIOU]/i.test(refType(action).n) ? 'an' : 'a'} ${refType(action).n.toLowerCase()} for ${st.roblox_user} in the game`);
      await notifyReferral(row, st, staffUser, siteOf(req)).catch(() => null);
      return ok(refType(action).office ? `Office Referral sent to administration for ${st.character || st.roblox_user}.` : refType(action).guidance ? `Guidance Referral sent to the guidance team for ${st.character || st.roblox_user}.` : `${refType(action).n} filed for ${st.character || st.roblox_user}.`);
    }

    /* ---- Enrollment form from the game ---- */
    case 'enroll': {
      const uid = idOf(b.userId), uname = userOf(b.username);
      if (!uid || !uname) throw new HttpError(400, 'userId and username are required.');
      if (Array.isArray(b.programs)) b.programs = b.programs.map(n => PROGRAM_OPTIONS.find(p => p.n === n || p.id === n)?.id).filter(Boolean);
      const row = await createEnrollment(b, { discord_id: `rbx:${uid}`, discord_user: 'Applied in Roblox', roblox_user: uname, roblox_id: uid, actor: uname }, {});
      return ok(row.status === 'Lottery pool'
        ? `Form received! ${row.grade}th grade is full, so your form entered the enrollment lottery. Check back here for your result.`
        : `Form received! The enrollment office will review it soon. Check back here for your status.`, { status: row.status });
    }

    /* ---- Advising meeting requests from the in-game kiosk ---- */
    case 'advising': {
      const st = await findStudent(idOf(b.userId), userOf(b.username));
      if (!st) return no('Only enrolled students can request advising meetings.');
      const open = (await list('meetings', { where: { student_id: st.id } })).filter(m => ['Requested', 'Scheduled'].includes(m.status));
      if (open.length) return no(open[0].status === 'Scheduled' ? 'You already have a meeting scheduled. Check your SIS panel for the time.' : 'You already have an open request. An advisor will schedule it soon.');
      await insert('meetings', {
        student_id: st.id, topic: oneOf(b.topic, TOPICS, 'Topic'), detail: str(b.detail, { min: 3, max: 600, field: 'Details' }),
        preferred_time: oneOf(b.preferredTime, TIMES, 'Preferred time'), place: oneOf(b.place, PLACES, 'Place'),
        advisor_pref: 'Any advisor', source: 'In-game', status: 'Requested',
      });
      await audit(st.roblox_user, 'requested an advising meeting from the in-game kiosk');
      return ok("Request sent! An advisor will schedule a time. You'll see it in your SIS panel.");
    }
  }
  throw new HttpError(400, 'Unknown request.');
});
