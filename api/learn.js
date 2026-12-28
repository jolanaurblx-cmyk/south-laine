// Laine Learn: South Laine's learning management system (Blackboard-style course sites).
//   GET  /api/learn?a=home                 courses, activity stream and calendar for the signed-in person
//   GET  /api/learn?a=course&c=<course>    one course: content, assignments, announcements, discussions, grades
//   GET  /api/learn?a=thread&id=<id>       one discussion with its replies
//   POST /api/learn?a=<action>             see the switch below
//
// Who can do what in a course:
//   teacher  the course's teacher or substitute (Courses tab), plus the Executive Director and Owners: can edit and grade
//   student  a student with the course on their schedule: sees visible content, submits work, posts in discussions
//   viewer   staff with access to student records and directors: can look at every course, can't change anything

import { studentProgramMap } from '../lib/programs.js';
import { json, query, readBody, handler, checkOrigin, HttpError, str, oneOf, int } from '../lib/http.js';
import { list, get, insert, update, upsert, remove, setting, setSetting, audit } from '../lib/db.js';
import { requireUser } from '../lib/session.js';
import { may, isStaffRank, hasFullAccess, RANKS } from '../lib/ranks.js';
import { COURSES, PERIODS, scheduleOf } from '../lib/courses.js';
import { CATEGORIES, STATUSES, recalc } from '../lib/assignments.js';
import { sendDM } from '../lib/discord.js';
import { siteOf } from '../lib/notify.js';

const TERM_DEFAULT = 'Term 1 · Winter 2026–27';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['folder', 'document', 'link'];
const nameOf = u => u.display_name || u.global_name || u.username;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const daysFrom = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// Short course codes shown on course cards, like Blackboard's course IDs.
const CODES = {
  'Foundations for Pre-Algebra': 'MATH-6', 'Pre-Algebra': 'MATH-7', 'Concepts of Studio Building': 'CSB-7H',
  'Social Studies': 'SOC-6', 'World History': 'HIST-7', 'Foundations for MS French': 'FREN-6',
  'English Language Arts (6th)': 'ELA-6', 'English Language Arts (7th)': 'ELA-7', 'Visual Art': 'ART-67',
  'Science (6th)': 'SCI-6', 'Earth and Space Science': 'ESS-7', Psychology: 'PSY-7',
  'MS French I': 'FREN-7', 'Introduction to Studio': 'STU-6', 'Physical Education': 'PE-67', 'Broadcast and Digital Media': 'MEDIA-67',
};
const codeOf = c => `SLMS-${CODES[c] || 'COURSE'}`;

function setupError() {
  const e = new HttpError(503, 'Laine Learn needs its database tables. Run supabase/learn.sql in the Supabase SQL Editor, then refresh.');
  e.setup = true;
  return e;
}
// Run a database read; a missing Laine Learn table becomes a clear setup message.
async function tables(fn) {
  try { return await fn(); } catch (e) {
    if (/lms_|relation|does not exist|schema cache/i.test(String(e.message || e))) throw setupError();
    throw e;
  }
}

// The student record for this account (website or in-game enrollment).
async function studentFor(me) {
  let st = await get('students', { discord_id: me.id });
  if (!st && me.roblox_user_id) st = await get('students', { roblox_id: String(me.roblox_user_id) });
  return st;
}

async function context(me) {
  const [t, s] = await Promise.all([setting('course_teachers', {}), setting('course_subs', {})]);
  const st = isStaffRank(me.rank) ? null : await studentFor(me);
  const teaches = Object.keys(COURSES).filter(c => t[c] === me.id || s[c] === me.id);
  const editAll = hasFullAccess(me.rank);
  const viewAll = editAll || may(me, 'records') || RANKS[me.rank]?.t === 'dir';
  return { t, s, st, teaches, editAll, viewAll };
}
function roleIn(ctx, course) {
  if (!COURSES[course]) return null;
  if (ctx.editAll || ctx.teaches.includes(course)) return 'teacher';
  if (ctx.st && scheduleOf(ctx.st).includes(course)) return 'student';
  if (ctx.viewAll) return 'viewer';
  return null;
}
function needRole(ctx, course, roles) {
  const r = roleIn(ctx, course);
  if (!r) throw new HttpError(403, "You aren't in this course.");
  if (!roles.includes(r)) throw new HttpError(403, r === 'viewer' ? 'You can look at this course but not change it.' : 'Only the course teacher can do that.');
  return r;
}
const myCourses = ctx => Object.keys(COURSES).filter(c => roleIn(ctx, c));
const rosterOf = (students, course) => students.filter(s => scheduleOf(s).includes(course));
const teacherNames = async ctx => {
  const users = await list('users');
  const n = id => { const u = users.find(x => x.id === id); return u ? nameOf(u) : null; };
  return c => ({ teacher: n(ctx.t[c]), sub: n(ctx.s[c]) });
};
const url = v => {
  const s = str(v, { min: 8, max: 500, field: 'Link' });
  if (!/^https?:\/\/[^\s]+$/i.test(s)) throw new HttpError(400, 'Links must start with https:// or http://');
  return s;
};

export default handler(async (req, res) => {
  const { a, c, id } = query(req);
  const me = await requireUser(req);
  const who = nameOf(me);
  const term = await setting('term', TERM_DEFAULT);
  const ctx = await context(me);

  /* ---------------- Home: courses, activity stream, calendar ---------------- */
  if (req.method === 'GET' && a === 'home') {
    const courses = myCourses(ctx);
    const tn = await teacherNames(ctx);
    const out = {
      term, today: today(),
      me: { id: me.id, name: who, rank: me.rank, rankName: RANKS[me.rank]?.n || 'Visitor', student: ctx.st ? { id: ctx.st.id, name: ctx.st.character || ctx.st.roblox_user, grade: ctx.st.grade } : null, canEditAll: ctx.editAll },
      courses: courses.map(cn => ({ course: cn, code: codeOf(cn), role: roleIn(ctx, cn), honors: !!COURSES[cn].h, grades: COURSES[cn].g, ...tn(cn) })),
    };
    if (!courses.length) return json(res, 200, { ...out, activity: [], calendar: [] });
    const [asgs, anns, items, events] = await tables(() => Promise.all([
      list('assignments', { where: { term, course: courses } }),
      list('lms_announcements', { where: { term, course: courses }, order: 'created_at.desc', limit: 60 }),
      list('lms_items', { where: { course: courses }, order: 'created_at.desc', limit: 80 }),
      list('events', { order: 'start_date.asc' }).catch(() => []),
    ]));
    const hiddenAsg = new Set(items.filter(i => i.kind === 'assignment' && !i.visible).map(i => String(i.assignment_id)));
    const seeAsg = x => roleIn(ctx, x.course) !== 'student' || !hiddenAsg.has(String(x.id));
    const visAsg = asgs.filter(seeAsg);
    let mySubs = [], myScores = [], toGrade = [];
    if (ctx.st && visAsg.length) {
      [mySubs, myScores] = await Promise.all([
        list('lms_submissions', { where: { student_id: ctx.st.id, assignment_id: visAsg.map(x => x.id) } }),
        list('assignment_scores', { where: { student_id: ctx.st.id, assignment_id: visAsg.map(x => x.id) } }),
      ]);
    }
    const teachCourses = courses.filter(cn => roleIn(ctx, cn) === 'teacher');
    const teachAsg = visAsg.filter(x => teachCourses.includes(x.course));
    if (teachAsg.length) toGrade = (await list('lms_submissions', { where: { assignment_id: teachAsg.map(x => x.id), status: 'Submitted' } }));
    const t0 = today(), recent = daysFrom(t0, -14), soon = daysFrom(t0, 14);
    const act = [];
    for (const n of anns) if (String(n.created_at).slice(0, 10) >= recent) act.push({ type: 'announcement', course: n.course, title: n.title, body: n.body, at: n.created_at, by: n.created_by });
    for (const i of items) if (i.kind !== 'folder' && i.kind !== 'assignment' && String(i.created_at).slice(0, 10) >= recent && (i.visible || roleIn(ctx, i.course) !== 'student')) act.push({ type: 'content', course: i.course, title: i.title, kind: i.kind, id: i.id, at: i.created_at });
    for (const x of visAsg) {
      if (x.due_date && x.due_date >= t0 && x.due_date <= soon) {
        const sub = mySubs.find(s => String(s.assignment_id) === String(x.id));
        act.push({ type: 'due', course: x.course, title: x.title, id: x.id, due: x.due_date, at: `${x.due_date}T23:59:00`, submitted: sub ? sub.status : null });
      }
    }
    for (const sc of myScores) {
      const x = visAsg.find(y => String(y.id) === String(sc.assignment_id));
      if (x && String(sc.created_at).slice(0, 10) >= recent) act.push({ type: 'graded', course: x.course, title: x.title, id: x.id, score: sc.score, points: x.points, status: sc.status, at: sc.created_at });
    }
    for (const cn of teachCourses) {
      const n = toGrade.filter(s => teachAsg.some(x => String(x.id) === String(s.assignment_id) && x.course === cn)).length;
      if (n) act.push({ type: 'needs-grading', course: cn, count: n, at: new Date().toISOString() });
    }
    act.sort((p, q) => String(q.at).localeCompare(String(p.at)));
    out.activity = act.slice(0, 40);
    out.calendar = [
      ...visAsg.filter(x => x.due_date).map(x => ({ date: x.due_date, title: x.title, course: x.course, kind: 'due', id: x.id, points: x.points, submitted: mySubs.find(s => String(s.assignment_id) === String(x.id))?.status || null })),
      ...events.filter(ev => ev.category !== 'Staff Schedule' || isStaffRank(me.rank)).map(ev => ({ date: String(ev.start_date).slice(0, 10), end: ev.end_date ? String(ev.end_date).slice(0, 10) : null, title: ev.title, kind: 'event', category: ev.category, time: ev.time, place: ev.place })),
    ].sort((p, q) => p.date.localeCompare(q.date));
    out.needsGrading = toGrade.length;
    if (ctx.st) {
      const g = await list('grades', { where: { student_id: ctx.st.id, term } });
      out.grades = courses.map(cn => {
        const mine = visAsg.filter(x => x.course === cn);
        const graded = myScores.filter(s => mine.some(x => String(x.id) === String(s.assignment_id)));
        const row = g.find(r => r.course === cn);
        return { course: cn, grade: row ? row.grade : null, graded: graded.length, total: mine.length };
      });
    }
    return json(res, 200, out);
  }

  /* ---------------- One course ---------------- */
  if (req.method === 'GET' && a === 'course') {
    const course = String(c || '');
    const role = needRole(ctx, course, ['teacher', 'student', 'viewer']);
    const tn = (await teacherNames(ctx))(course);
    const [items, asgs, anns, threads] = await tables(() => Promise.all([
      list('lms_items', { where: { course }, order: 'position.asc' }),
      list('assignments', { where: { course, term }, order: 'due_date.asc' }),
      list('lms_announcements', { where: { course, term }, order: 'created_at.desc' }),
      list('lms_threads', { where: { course, term }, order: 'created_at.desc' }),
    ]));
    const posts = threads.length ? await list('lms_posts', { where: { thread_id: threads.map(t => t.id) } }) : [];
    const isStudent = role === 'student';
    // Students don't see hidden items, or anything inside a hidden folder.
    let shown = items;
    if (isStudent) {
      const byId = new Map(items.map(i => [String(i.id), i]));
      const hidden = i => { for (let x = i; x; x = x.parent_id ? byId.get(String(x.parent_id)) : null) if (!x.visible) return true; return false; };
      shown = items.filter(i => !hidden(i));
    }
    const hiddenAsg = new Set(items.filter(i => i.kind === 'assignment' && !shown.includes(i)).map(i => String(i.assignment_id)));
    const visAsg = isStudent ? asgs.filter(x => !hiddenAsg.has(String(x.id))) : asgs;
    const out = {
      course, code: codeOf(course), role, term, today: today(), honors: !!COURSES[course].h, grades: COURSES[course].g, ...tn,
      items: shown, assignments: visAsg, announcements: anns,
      threads: threads.map(t => ({ ...t, replies: posts.filter(p => String(p.thread_id) === String(t.id)).length, lastAt: posts.filter(p => String(p.thread_id) === String(t.id)).map(p => p.created_at).sort().pop() || t.created_at })),
    };
    const ids = visAsg.map(x => x.id);
    if (isStudent) {
      const [subs, scores, g] = await Promise.all([
        ids.length ? list('lms_submissions', { where: { student_id: ctx.st.id, assignment_id: ids } }) : [],
        ids.length ? list('assignment_scores', { where: { student_id: ctx.st.id, assignment_id: ids } }) : [],
        list('grades', { where: { student_id: ctx.st.id, term, course } }),
      ]);
      out.mySubmissions = subs; out.myScores = scores; out.myGrade = g[0]?.grade ?? null;
      out.myAttendance = (await list('attendance', { where: { student_id: ctx.st.id, course } })).filter(r => !r.term || r.term === term).map(r => ({ date: String(r.date).slice(0, 10), status: r.status }));
      out.me = { studentId: ctx.st.id, name: ctx.st.character || ctx.st.roblox_user, programs: (await studentProgramMap())[ctx.st.id] || [] };
    } else {
      const roster = rosterOf(await list('students', { order: 'roblox_user.asc' }), course);
      const [subs, scores, g] = await Promise.all([
        ids.length ? list('lms_submissions', { where: { assignment_id: ids } }) : [],
        ids.length ? list('assignment_scores', { where: { assignment_id: ids } }) : [],
        list('grades', { where: { term, course } }),
      ]);
      const pmap = await studentProgramMap();
      out.roster = roster.map(s => ({ id: s.id, name: s.character || s.roblox_user, roblox: s.roblox_user, grade: s.grade, discord: /^\d{15,20}$/.test(String(s.discord_id || '')), programs: pmap[s.id] || [] }));
      out.submissions = subs.filter(s => roster.some(r => String(r.id) === String(s.student_id)));
      out.scores = scores;
      out.courseGrades = g.filter(r => roster.some(s => String(s.id) === String(r.student_id))).map(r => ({ student_id: r.student_id, grade: r.grade }));
      out.attendance = (await list('attendance', { where: { course } })).filter(r => (!r.term || r.term === term) && roster.some(s => String(s.id) === String(r.student_id))).map(r => ({ student_id: r.student_id, date: String(r.date).slice(0, 10), status: r.status, by: r.marked_by }));
      out.seating = (await setting('seating', {}))[course] || null;
    }
    return json(res, 200, out);
  }

  /* ---------------- One discussion ---------------- */
  if (req.method === 'GET' && a === 'thread') {
    const t = await tables(() => get('lms_threads', { id }));
    if (!t) throw new HttpError(404, 'That discussion was not found.');
    const role = needRole(ctx, t.course, ['teacher', 'student', 'viewer']);
    const posts = await list('lms_posts', { where: { thread_id: t.id }, order: 'created_at.asc' });
    return json(res, 200, { thread: t, posts, role, me: me.id });
  }

  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  checkOrigin(req);
  const b = await readBody(req);
  const done = (extra = {}) => json(res, 200, { ok: true, ...extra });
  const itemOf = async iid => { const it = await tables(() => get('lms_items', { id: iid })); if (!it) throw new HttpError(404, 'That item was not found.'); return it; };
  const asgOf = async aid => { const x = await get('assignments', { id: aid }); if (!x) throw new HttpError(404, 'That assignment was not found.'); return x; };
  const parentIn = async (course, pid) => {
    if (pid === null || pid === undefined || pid === '') return null;
    const p = await itemOf(pid);
    if (p.course !== course || p.kind !== 'folder') throw new HttpError(400, 'Choose a folder in this course.');
    return p.id;
  };
  const nextPos = async (course, pid) => {
    const sib = (await list('lms_items', { where: { course } })).filter(i => String(i.parent_id ?? '') === String(pid ?? ''));
    return sib.reduce((m, i) => Math.max(m, i.position || 0), 0) + 1;
  };

  switch (a) {
    /* ---- Content ---- */
    case 'item.add': {
      const course = oneOf(b.course, Object.keys(COURSES), 'Course');
      needRole(ctx, course, ['teacher']);
      const kind = oneOf(b.kind, KINDS, 'Type');
      const parent_id = await parentIn(course, b.parent_id);
      const row = {
        course, parent_id, kind, title: str(b.title, { min: 1, max: 140, field: 'Title' }),
        body: str(b.body || '', { max: kind === 'document' ? 20000 : 1000, field: kind === 'document' ? 'Text' : 'Description' }) || null,
        url: kind === 'link' ? url(b.url) : null, visible: b.visible !== false, position: await nextPos(course, parent_id), created_by: who,
      };
      const it = await tables(() => insert('lms_items', row));
      await audit(who, `added the ${kind} "${row.title}" to ${course} in Laine Learn`);
      return done({ id: it?.id });
    }
    case 'item.edit': {
      const it = await itemOf(b.id);
      needRole(ctx, it.course, ['teacher']);
      const patch = {};
      if (b.title !== undefined) patch.title = str(b.title, { min: 1, max: 140, field: 'Title' });
      if (b.body !== undefined && it.kind !== 'assignment') patch.body = str(b.body || '', { max: it.kind === 'document' ? 20000 : 1000, field: 'Text' }) || null;
      if (b.url !== undefined && it.kind === 'link') patch.url = url(b.url);
      if (b.visible !== undefined) patch.visible = !!b.visible;
      if (b.parent_id !== undefined) {
        const pid = await parentIn(it.course, b.parent_id);
        // A folder can't go inside itself or one of its own folders.
        for (let p = pid; p; p = (await get('lms_items', { id: p }))?.parent_id) if (String(p) === String(it.id)) throw new HttpError(400, "A folder can't go inside itself.");
        if (String(pid ?? '') !== String(it.parent_id ?? '')) { patch.parent_id = pid; patch.position = await nextPos(it.course, pid); }
      }
      if (it.kind === 'assignment' && it.assignment_id && patch.title) await update('assignments', { id: it.assignment_id }, { title: patch.title });
      await update('lms_items', { id: it.id }, patch);
      if (patch.visible !== undefined) await audit(who, `${patch.visible ? 'showed' : 'hid'} "${it.title}" in ${it.course}`);
      return done();
    }
    case 'item.move': {
      const it = await itemOf(b.id);
      needRole(ctx, it.course, ['teacher']);
      const sib = (await list('lms_items', { where: { course: it.course }, order: 'position.asc' })).filter(i => String(i.parent_id ?? '') === String(it.parent_id ?? ''));
      const i = sib.findIndex(x => String(x.id) === String(it.id)), j = i + (Number(b.dir) < 0 ? -1 : 1);
      if (j < 0 || j >= sib.length) return done();
      [sib[i], sib[j]] = [sib[j], sib[i]];
      for (let k = 0; k < sib.length; k++) if (sib[k].position !== k + 1) await update('lms_items', { id: sib[k].id }, { position: k + 1 });
      return done();
    }
    case 'item.del': {
      const it = await itemOf(b.id);
      needRole(ctx, it.course, ['teacher']);
      // Everything inside a folder goes too, including assignments and their grades.
      const all = await list('lms_items', { where: { course: it.course } });
      const gone = [it];
      for (let k = 0; k < gone.length; k++) gone.push(...all.filter(x => String(x.parent_id) === String(gone[k].id)));
      const asgIds = gone.filter(x => x.kind === 'assignment' && x.assignment_id).map(x => x.assignment_id);
      for (const x of gone.reverse()) await remove('lms_items', { id: x.id });
      for (const aid of asgIds) await deleteAssignment(aid, who);
      await audit(who, `deleted "${it.title}"${gone.length > 1 ? ` and ${gone.length - 1} item${gone.length > 2 ? 's' : ''} inside it` : ''} from ${it.course} in Laine Learn`);
      return done();
    }

    /* ---- Assignments (the same assignments as the SIS gradebook and the Roblox game) ---- */
    case 'asg.add':
    case 'asg.edit': {
      const fields = {
        title: str(b.title, { min: 2, max: 120, field: 'Title' }),
        category: oneOf(b.category || 'Classwork', CATEGORIES, 'Category'),
        description: str(b.description || '', { max: 5000, field: 'Instructions' }) || null,
        due_date: b.due_date ? str(b.due_date, { min: 10, max: 10, field: 'Due date' }) : null,
        points: int(b.points, { min: 1, max: 1000, field: 'Points' }),
      };
      if (fields.due_date && !DATE.test(fields.due_date)) throw new HttpError(400, 'Due date is not valid.');
      if (a === 'asg.add') {
        const course = oneOf(b.course, Object.keys(COURSES), 'Course');
        needRole(ctx, course, ['teacher']);
        const parent_id = await parentIn(course, b.parent_id);
        const x = await insert('assignments', { ...fields, course, term, created_by: who });
        const position = await nextPos(course, parent_id);
        await tables(() => insert('lms_items', { course, parent_id, kind: 'assignment', title: fields.title, assignment_id: x.id, visible: b.visible !== false, position, created_by: who }));
        await audit(who, `posted the assignment "${fields.title}" in ${course} (Laine Learn)`);
        return done({ id: x.id });
      }
      const x = await asgOf(b.id);
      needRole(ctx, x.course, ['teacher']);
      await update('assignments', { id: x.id }, fields);
      await update('lms_items', { assignment_id: x.id }, { title: fields.title }).catch(() => {});
      if (b.visible !== undefined) await update('lms_items', { assignment_id: x.id }, { visible: !!b.visible }).catch(() => {});
      if (fields.points !== x.points) await recalc(x.course, x.term, rosterOf(await list('students'), x.course), who);
      await audit(who, `edited the assignment "${fields.title}" in ${x.course} (Laine Learn)`);
      return done();
    }
    case 'asg.del': {
      const x = await asgOf(b.id);
      needRole(ctx, x.course, ['teacher']);
      await remove('lms_items', { assignment_id: x.id }).catch(() => {});
      await deleteAssignment(x.id, who);
      await audit(who, `deleted the assignment "${x.title}" in ${x.course} (Laine Learn)`);
      return done();
    }
    // Put an assignment made in the SIS gradebook into the course content.
    case 'asg.place': {
      const x = await asgOf(b.id);
      needRole(ctx, x.course, ['teacher']);
      if (await tables(() => get('lms_items', { assignment_id: x.id }))) return done();
      const parent_id = await parentIn(x.course, b.parent_id);
      await insert('lms_items', { course: x.course, parent_id, kind: 'assignment', title: x.title, assignment_id: x.id, visible: true, position: await nextPos(x.course, parent_id), created_by: who });
      return done();
    }

    /* ---- Submissions ---- */
    case 'sub.submit': {
      const x = await asgOf(b.assignment_id);
      needRole(ctx, x.course, ['student']);
      if (x.term !== term) throw new HttpError(400, 'That assignment is from an earlier term.');
      const it = await tables(() => get('lms_items', { assignment_id: x.id }));
      if (it && !it.visible) throw new HttpError(403, "That assignment isn't open yet.");
      const body = str(b.body || '', { max: 10000, field: 'Your answer' });
      const link = b.url ? url(b.url) : null;
      if (!body && !link) throw new HttpError(400, 'Type your answer or add a link before you submit.');
      const sid = `${x.id}|${ctx.st.id}`;
      const prev = await get('lms_submissions', { id: sid });
      if (prev?.status === 'Graded') throw new HttpError(400, 'This assignment has already been graded. Ask your teacher to return it if you need to submit again.');
      const late = !!(x.due_date && today() > x.due_date);
      await upsert('lms_submissions', { id: sid, assignment_id: x.id, student_id: ctx.st.id, body: body || null, url: link, status: 'Submitted', late, attempt: (prev?.attempt || 0) + 1, submitted_at: new Date().toISOString() });
      await audit(ctx.st.roblox_user, `submitted "${x.title}" in ${x.course}${late ? ' (late)' : ''}`);
      return done({ message: late ? 'Submitted. This assignment was due earlier, so it is marked late.' : 'Submitted. Your teacher will grade it.' });
    }
    case 'grade.set': {
      const x = await asgOf(b.assignment_id);
      needRole(ctx, x.course, ['teacher']);
      const roster = rosterOf(await list('students'), x.course);
      const st = roster.find(s => String(s.id) === String(b.student_id));
      if (!st) throw new HttpError(400, `That student isn't in ${x.course}.`);
      const status = oneOf(b.status || 'Graded', STATUSES, 'Status');
      let score = b.score === '' || b.score === null || b.score === undefined ? null : Number(b.score);
      if (score !== null && (!Number.isFinite(score) || score < 0 || score > x.points * 2)) throw new HttpError(400, `Scores must be between 0 and ${x.points} (extra credit up to ${x.points * 2}).`);
      if (status === 'Missing' || status === 'Excused') score = null;
      if (status === 'Graded' && score === null) throw new HttpError(400, 'Enter a score, or choose Missing or Excused.');
      const feedback = str(b.feedback || '', { max: 2000, field: 'Feedback' }) || null;
      await upsert('assignment_scores', { id: `${x.id}|${st.id}`, assignment_id: x.id, student_id: st.id, score, status, feedback, graded_by: who });
      const sid = `${x.id}|${st.id}`;
      if (await tables(() => get('lms_submissions', { id: sid }))) await update('lms_submissions', { id: sid }, { status: 'Graded' });
      await recalc(x.course, x.term, roster, who);
      await audit(who, `graded ${st.roblox_user}'s "${x.title}" in ${x.course} (Laine Learn)`);
      let dm = '';
      if (b.notify && /^\d{15,20}$/.test(String(st.discord_id || ''))) {
        const shown = status === 'Excused' ? 'Excused' : status === 'Missing' ? 'Missing (0 points)' : `${score} / ${x.points}${status === 'Late' ? ' (late)' : ''}`;
        const r = await sendDM(st.discord_id, `## South Laine Middle School · Grade Posted\nHi ${st.character || st.roblox_user}! ${who} graded your work in **${x.course}**.\n\n**Assignment:** ${x.title}\n**Score:** ${shown}${feedback ? `\n\n**Feedback**\n${feedback}` : ''}\n\nSee it in [Laine Learn](${siteOf(req)}/learn).\n-# Laine Learn · South Laine Middle School`, 'grade.txt').catch(() => ({ status: 'Not sent' }));
        dm = ` Discord: ${r.status}.`;
      }
      return done({ message: `Saved.${dm}` });
    }
    case 'sub.return': {
      const x = await asgOf(b.assignment_id);
      needRole(ctx, x.course, ['teacher']);
      const sid = `${x.id}|${b.student_id}`;
      const s = await tables(() => get('lms_submissions', { id: sid }));
      if (!s) throw new HttpError(404, "That student hasn't submitted this assignment.");
      await update('lms_submissions', { id: sid }, { status: 'Returned' });
      await audit(who, `returned "${x.title}" to a student in ${x.course} so they can resubmit`);
      return done({ message: 'Returned. The student can submit again.' });
    }

    /* ---- Attendance (the same records as the SIS Portal and the Roblox check-in) ---- */
    case 'att.save': {
      const course = oneOf(b.course, Object.keys(COURSES), 'Course');
      needRole(ctx, course, ['teacher']);
      const d = str(b.date, { min: 10, max: 10, field: 'Date' });
      if (!DATE.test(d)) throw new HttpError(400, 'Date is not valid.');
      if (d > today()) throw new HttpError(400, "You can't take attendance for a future date.");
      const roster = rosterOf(await list('students'), course);
      let n = 0;
      for (const r of (Array.isArray(b.records) ? b.records : []).slice(0, 200)) {
        const st = roster.find(x => String(x.id) === String(r.student_id));
        if (!st) throw new HttpError(400, `That student isn't in ${course}.`);
        const p = scheduleOf(st).indexOf(course) + 1;
        if (p < 1 || p > PERIODS) continue;
        const rid = `${st.id}|${d}|${p}`;
        if (!r.status) { await remove('attendance', { id: rid }); continue; }
        await upsert('attendance', { id: rid, student_id: st.id, date: d, period: p, course, status: oneOf(r.status, ['P', 'T', 'A'], 'Status'), term, marked_by: who });
        n++;
      }
      await audit(who, `took attendance in ${course} for ${d} (Laine Learn)`);
      return done({ message: `Attendance saved for ${n} student${n === 1 ? '' : 's'}.` });
    }

    /* ---- Seating chart ---- */
    case 'seat.save': {
      const course = oneOf(b.course, Object.keys(COURSES), 'Course');
      needRole(ctx, course, ['teacher']);
      const rows = int(b.rows, { min: 1, max: 10, field: 'Rows' }), cols = int(b.cols, { min: 1, max: 10, field: 'Seats per row' });
      const roster = rosterOf(await list('students'), course);
      const seats = {}, used = new Set();
      for (const [k, v] of Object.entries(b.seats || {})) {
        const m = /^(\d+)-(\d+)$/.exec(k);
        if (!m || +m[1] >= rows || +m[2] >= cols || v === null || v === '') continue;
        if (!roster.some(x => String(x.id) === String(v))) throw new HttpError(400, `That student isn't in ${course}.`);
        if (used.has(String(v))) throw new HttpError(400, 'A student can only have one seat.');
        used.add(String(v)); seats[k] = Number(v);
      }
      const all = await setting('seating', {});
      all[course] = { rows, cols, seats, front: b.front === 'bottom' ? 'bottom' : 'top', updated_by: who, updated_at: new Date().toISOString() };
      await setSetting('seating', all);
      await audit(who, `updated the seating chart for ${course}`);
      return done({ message: 'Seating chart saved.' });
    }

    /* ---- Course grade override ---- */
    case 'cgrade.set': {
      const course = oneOf(b.course, Object.keys(COURSES), 'Course');
      needRole(ctx, course, ['teacher']);
      const st = rosterOf(await list('students'), course).find(x => String(x.id) === String(b.student_id));
      if (!st) throw new HttpError(400, `That student isn't in ${course}.`);
      const g = int(b.grade, { min: 0, max: 100, field: 'Course grade' });
      const sched = scheduleOf(st);
      for (let i = 0; i < sched.length; i++) if (sched[i] === course) await upsert('grades', { id: `${st.id}|${term}|${i + 1}`, student_id: st.id, term, period: i + 1, course, grade: g, updated_by: who });
      await audit(who, `set ${st.roblox_user}'s ${course} grade to ${g}% (Laine Learn)`);
      return done({ message: `Course grade set to ${g}%. Grading an assignment recalculates it from scores.` });
    }

    /* ---- Announcements ---- */
    case 'ann.add': {
      const course = oneOf(b.course, Object.keys(COURSES), 'Course');
      needRole(ctx, course, ['teacher']);
      const row = { course, term, title: str(b.title, { min: 2, max: 140, field: 'Title' }), body: str(b.body, { min: 1, max: 4000, field: 'Message' }), created_by: who };
      await tables(() => insert('lms_announcements', row));
      await audit(who, `posted the announcement "${row.title}" in ${course} (Laine Learn)`);
      let sent = 0, tried = 0;
      if (b.notify) {
        const roster = rosterOf(await list('students'), course).filter(s => /^\d{15,20}$/.test(String(s.discord_id || '')));
        for (const s of roster.slice(0, 60)) {
          tried++;
          const r = await sendDM(s.discord_id, `## South Laine Middle School · ${row.title}\n${row.body}\n\n**Course:** ${course}\n**Posted by:** ${who}\n-# Laine Learn · South Laine Middle School`, 'announcement.txt').catch(() => ({ ok: false }));
          if (r.ok) sent++;
        }
      }
      return done({ message: b.notify ? `Posted. Sent on Discord to ${sent} of ${tried} student${tried === 1 ? '' : 's'} with Discord connected.` : 'Posted.' });
    }
    case 'ann.del': {
      const n = await tables(() => get('lms_announcements', { id: b.id }));
      if (!n) throw new HttpError(404, 'That announcement was not found.');
      needRole(ctx, n.course, ['teacher']);
      await remove('lms_announcements', { id: n.id });
      await audit(who, `deleted the announcement "${n.title}" in ${n.course} (Laine Learn)`);
      return done();
    }

    /* ---- Discussions ---- */
    case 'thr.add': {
      const course = oneOf(b.course, Object.keys(COURSES), 'Course');
      needRole(ctx, course, ['teacher', 'student']);
      const author = ctx.st && roleIn(ctx, course) === 'student' ? (ctx.st.character || ctx.st.roblox_user) : who;
      const t = await tables(() => insert('lms_threads', { course, term, title: str(b.title, { min: 2, max: 140, field: 'Title' }), body: str(b.body || '', { max: 4000, field: 'Message' }) || null, author_id: me.id, author_name: author }));
      await audit(author, `started the discussion "${t.title}" in ${course}`);
      return done({ id: t.id });
    }
    case 'thr.lock': {
      const t = await tables(() => get('lms_threads', { id: b.id }));
      if (!t) throw new HttpError(404, 'That discussion was not found.');
      needRole(ctx, t.course, ['teacher']);
      await update('lms_threads', { id: t.id }, { locked: !!b.locked });
      return done();
    }
    case 'thr.del': {
      const t = await tables(() => get('lms_threads', { id: b.id }));
      if (!t) throw new HttpError(404, 'That discussion was not found.');
      const role = needRole(ctx, t.course, ['teacher', 'student']);
      const replies = await list('lms_posts', { where: { thread_id: t.id } });
      if (role !== 'teacher' && (t.author_id !== me.id || replies.length)) throw new HttpError(403, 'You can delete your own discussion only before anyone replies.');
      await remove('lms_posts', { thread_id: t.id });
      await remove('lms_threads', { id: t.id });
      await audit(who, `deleted the discussion "${t.title}" in ${t.course}`);
      return done();
    }
    case 'post.add': {
      const t = await tables(() => get('lms_threads', { id: b.thread_id }));
      if (!t) throw new HttpError(404, 'That discussion was not found.');
      const role = needRole(ctx, t.course, ['teacher', 'student']);
      if (t.locked && role !== 'teacher') throw new HttpError(403, 'This discussion is closed.');
      const author = ctx.st && role === 'student' ? (ctx.st.character || ctx.st.roblox_user) : who;
      await insert('lms_posts', { thread_id: t.id, body: str(b.body, { min: 1, max: 4000, field: 'Reply' }), author_id: me.id, author_name: author });
      return done();
    }
    case 'post.del': {
      const p = await tables(() => get('lms_posts', { id: b.id }));
      if (!p) throw new HttpError(404, 'That reply was not found.');
      const t = await get('lms_threads', { id: p.thread_id });
      const role = needRole(ctx, t.course, ['teacher', 'student']);
      if (role !== 'teacher' && p.author_id !== me.id) throw new HttpError(403, 'You can only delete your own replies.');
      await remove('lms_posts', { id: p.id });
      return done();
    }
    default:
      throw new HttpError(400, 'Unknown action.');
  }
});

// Delete an assignment with its scores and submissions, and update course grades.
async function deleteAssignment(aid, who) {
  const x = await get('assignments', { id: aid });
  if (!x) return;
  await remove('lms_submissions', { assignment_id: x.id }).catch(() => {});
  await remove('assignment_scores', { assignment_id: x.id });
  await remove('assignments', { id: x.id });
  await recalc(x.course, x.term, rosterOf(await list('students'), x.course), who);
}
