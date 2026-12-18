// Assignments: shared helpers for the portal (api/school.js) and the Roblox game (api/game.js).

import { list, upsert } from './db.js';
import { scheduleOf } from './courses.js';

export const CATEGORIES = ['Classwork', 'Homework', 'Quiz', 'Test', 'Project'];
export const STATUSES = ['Graded', 'Late', 'Missing', 'Excused'];

// Points earned and possible. Missing counts as zero, Excused and ungraded don't count.
export function tally(asgs, scoreFor) {
  let earned = 0, possible = 0, counted = 0;
  for (const a of asgs) {
    const s = scoreFor(a.id);
    if (!s || s.status === 'Excused') continue;
    if (s.status === 'Missing') { possible += a.points; counted++; continue; }
    if (s.score === null || s.score === undefined || s.score === '') continue;
    earned += Number(s.score); possible += a.points; counted++;
  }
  return { earned, possible, counted, pct: possible ? Math.max(0, Math.min(100, Math.round((earned / possible) * 100))) : null };
}

// Recalculate the course grade for these students from their assignment scores.
// Students with nothing counted yet keep whatever grade they had.
export async function recalc(course, term, students, who) {
  const asgs = await list('assignments', { where: { course, term } });
  if (!asgs.length) return;
  const scores = await list('assignment_scores', { where: { assignment_id: asgs.map(a => a.id) } });
  for (const st of students) {
    const mine = new Map(scores.filter(s => String(s.student_id) === String(st.id)).map(s => [String(s.assignment_id), s]));
    const t = tally(asgs, id => mine.get(String(id)));
    if (t.pct === null) continue;
    const sched = scheduleOf(st);
    for (let i = 0; i < sched.length; i++) {
      if (sched[i] !== course) continue;
      await upsert('grades', { id: `${st.id}|${term}|${i + 1}`, student_id: st.id, term, period: i + 1, course, grade: t.pct, updated_by: who || 'Assignments' });
    }
  }
}

// Everything one student needs to see: their courses this term, assignments and their own scores.
export async function forStudent(st, term) {
  const courses = [...new Set(scheduleOf(st))];
  const asgs = (await list('assignments', { where: { term, course: courses }, order: 'due_date.asc' }));
  const scores = asgs.length ? await list('assignment_scores', { where: { student_id: st.id, assignment_id: asgs.map(a => a.id) } }) : [];
  return { assignments: asgs, scores };
}
