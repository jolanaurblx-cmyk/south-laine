// Roblox game connection (read-only).
//   GET /api/game?a=assignments&userId=123&username=Name
//   Header: Authorization: Bearer <SIS_GAME_KEY>
// Only Roblox game servers that hold the key (stored as a Roblox secret) can call this.

import crypto from 'node:crypto';
import { json, query, handler, HttpError } from '../lib/http.js';
import { list, get, setting } from '../lib/db.js';
import { scheduleOf } from '../lib/courses.js';
import { forStudent } from '../lib/assignments.js';

const TERM_DEFAULT = 'Term 1 · Winter 2026–27';
const letter = n => (n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 70 ? 'C' : n >= 60 ? 'D' : 'F');
const fmtDue = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : 'No due date');
const num = n => (Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1));

function checkKey(req) {
  const key = (process.env.SIS_GAME_KEY || '').trim();
  if (key.length < 24) throw new HttpError(503, 'The game connection is not set up: add SIS_GAME_KEY (at least 24 characters) in Vercel.');
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const a = crypto.createHash('sha256').update(got).digest(), b = crypto.createHash('sha256').update(key).digest();
  if (!got || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Wrong game key.');
}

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

export default handler(async (req, res) => {
  if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed');
  checkKey(req);
  const { a, userId, username } = query(req);
  if (a !== 'assignments') throw new HttpError(400, 'Unknown request.');
  const uid = /^\d{1,20}$/.test(String(userId || '')) ? String(userId) : null;
  const uname = /^[A-Za-z0-9_]{3,20}$/.test(String(username || '')) ? String(username) : null;
  if (!uid && !uname) throw new HttpError(400, 'userId or username is required.');

  const st = await findStudent(uid, uname);
  if (!st) return json(res, 200, { ok: true, enrolled: false });

  const term = await setting('term', TERM_DEFAULT);
  const [grades, teachers, users, mine] = await Promise.all([
    list('grades', { where: { student_id: st.id, term } }), setting('course_teachers', {}), list('users'), forStudent(st, term),
  ]);
  const nameOf = id => { const u = users.find(x => x.id === id); return u ? u.display_name || u.global_name || u.username : 'To be assigned'; };
  const courses = scheduleOf(st).map((course, i) => {
    const g = grades.find(x => x.period === i + 1);
    return { period: i + 1, course, teacher: nameOf(teachers[course]), grade: g ? g.grade : null, letter: g ? letter(g.grade) : null };
  });
  const scoreOf = id => mine.scores.find(s => String(s.assignment_id) === String(id));
  const today = new Date().toISOString().slice(0, 10);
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
  json(res, 200, { ok: true, enrolled: true, term, student: { username: st.roblox_user, character: st.character || '', grade: st.grade }, courses, assignments });
});
