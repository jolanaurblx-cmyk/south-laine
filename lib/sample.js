// Fictional sample caseload for trying out the SIS Portal.
// Every sample student and applicant has a Roblox username starting with "sample_",
// so removeSample() can find and delete all of it without touching real records.

import { list, insert, insertMany, remove, setting } from './db.js';
import { defaultSchedule, COURSES } from './courses.js';
import { recalc } from './assignments.js';

export const PREFIX = 'sample_';
const BY = 'Sample data';
const TERM_DEFAULT = 'Term 1 · Winter 2026–27';
const FOUNDED = '2026-12-07';

// username, character, grade, elective, average, % absent, % tardy
const ROSTER = [
  ['sample_avareyes', 'Ava Reyes', 6, null, 94, 2, 3],
  ['sample_masonbrooks', 'Mason Brooks', 6, null, 68, 18, 8],
  ['sample_lilychen', 'Lily Chen', 6, null, 92, 0, 2],
  ['sample_elijahcarter', 'Elijah Carter', 6, null, 81, 4, 15],
  ['sample_harpernguyen', 'Harper Nguyen', 6, null, 88, 5, 4],
  ['sample_jaydenortiz', 'Jayden Ortiz', 6, null, 74, 8, 10],
  ['sample_mialawson', 'Mia Lawson', 6, null, 85, 3, 6],
  ['sample_calebfoster', 'Caleb Foster', 6, null, 71, 12, 5],
  ['sample_sophiapatel', 'Sophia Patel', 7, 'Concepts of Studio Building', 96, 0, 1],
  ['sample_noahwhitfield', 'Noah Whitfield', 7, null, 79, 6, 6],
  ['sample_chloedaniels', 'Chloe Daniels', 7, null, 85, 3, 5],
  ['sample_lucasmoreno', 'Lucas Moreno', 7, null, 63, 22, 12],
  ['sample_zoekim', 'Zoe Kim', 7, 'Concepts of Studio Building', 90, 2, 3],
  ['sample_owenhayes', 'Owen Hayes', 7, null, 77, 7, 9],
  ['sample_isabellaross', 'Isabella Ross', 7, null, 91, 1, 2],
  ['sample_ethanvance', 'Ethan Vance', 7, null, 82, 5, 7],
];

// Small seeded random generator, so the sample data is the same every time.
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Monday–Thursday session dates from Founders Day up to (not including) today.
function sessionDates() {
  const out = [];
  const end = new Date().toISOString().slice(0, 10);
  for (let d = new Date(FOUNDED + 'T12:00:00Z'); d.toISOString().slice(0, 10) < end; d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 4) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
const at = (date, hm) => `${date}T${hm}:00Z`; // times are in UTC; 22:00Z is 4:00 PM Central
const day = n => sessionDates()[Math.min(n, Math.max(0, sessionDates().length - 1))] || FOUNDED;

export async function sampleCount() {
  return (await list('students')).filter(s => String(s.roblox_user).startsWith(PREFIX)).length;
}

export async function loadSample() {
  const existing = new Set((await list('students')).map(s => s.roblox_user));
  const term = await setting('term', TERM_DEFAULT);
  const rand = rng(42);
  const ids = {};
  let added = 0;
  const grades = [], attendance = [];
  const dates = sessionDates();

  for (const [user, character, grade, elective, avg, pa, pt] of ROSTER) {
    if (existing.has(user)) continue;
    const schedule = defaultSchedule(grade, elective);
    const st = await insert('students', {
      roblox_user: user, discord_user: BY, character, grade, schedule, enrolled_at: at(FOUNDED, '22:00'),
    });
    ids[user] = st.id;
    added++;
    schedule.forEach((course, i) => {
      const g = Math.max(40, Math.min(100, avg + Math.floor(rand() * 17) - 8));
      grades.push({ id: `${st.id}|${term}|${i + 1}`, student_id: st.id, term, period: i + 1, course, grade: g, updated_by: BY });
    });
    for (const date of dates) {
      schedule.forEach((course, i) => {
        const roll = rand() * 100;
        const status = roll < pa ? 'A' : roll < pa + pt ? 'T' : 'P';
        attendance.push({ id: `${st.id}|${date}|${i + 1}`, student_id: st.id, date, period: i + 1, course, status, term, marked_by: BY });
      });
    }
  }
  if (!added) return { added: 0 };
  await insertMany('grades', grades);
  await insertMany('attendance', attendance);

  // Two scored assignments and one open assignment in every course.
  const newStudents = (await list('students')).filter(s => ids[s.roblox_user]);
  const avgOf = Object.fromEntries(ROSTER.map(r => [r[0], r[4]]));
  const plan = [
    ['Unit 1 Classwork', 'Classwork', 20, day(1), 'Complete the Unit 1 practice in class and turn it in to your teacher before you leave.'],
    ['Quiz 1', 'Quiz', 50, day(5), 'Short quiz on Unit 1. Bring your notebook tool.'],
    ['Unit 2 Project', 'Project', 100, '2026-12-22', 'Work with a partner on the Unit 2 project. Your teacher will explain the details in class.'],
  ];
  for (const course of Object.keys(COURSES)) {
    const roster = newStudents.filter(st => (st.schedule || []).includes(course));
    if (!roster.length) continue;
    const scores = [];
    for (const [i, [title, category, points, due, description]] of plan.entries()) {
      const asg = await insert('assignments', { course, term, title, category, points, due_date: due, description, created_by: BY });
      if (i === 2) continue; // not graded yet
      for (const st of roster) {
        const roll = rand();
        const status = roll < 0.05 ? 'Missing' : roll < 0.08 ? 'Excused' : roll < 0.14 ? 'Late' : 'Graded';
        const pct = Math.max(30, Math.min(100, avgOf[st.roblox_user] + Math.floor(rand() * 17) - 8));
        scores.push({ id: `${asg.id}|${st.id}`, assignment_id: asg.id, student_id: st.id, score: status === 'Missing' || status === 'Excused' ? null : Math.round((pct / 100) * points * 2) / 2,
          status, feedback: status === 'Late' ? 'Turned in late.' : pct >= 95 ? 'Excellent work!' : pct < 65 ? 'Come see me to go over this.' : null, graded_by: BY });
      }
    }
    await insertMany('assignment_scores', scores);
    await recalc(course, term, roster, BY);
  }

  const sid = u => ids[u];
  const has = (...us) => us.every(u => ids[u]);

  const referrals = [
    ['sample_jaydenortiz', 'Warning', 'Talking over the instructor during the Social Studies lesson.', day(1), '22:30'],
    ['sample_jaydenortiz', 'Detention', 'Repeated disruption after a warning; left assigned seat twice.', day(5), '22:40'],
    ['sample_owenhayes', 'Detention', 'Spamming chat during Psychology after being asked to stop.', day(3), '23:05'],
    ['sample_masonbrooks', 'Warning', 'Did not bring required materials (notebook tool) three sessions in a row.', day(6), '22:15'],
    ['sample_lucasmoreno', 'Warning', 'Left Pre-Algebra early without a pass.', day(4), '23:20'],
    ['sample_lucasmoreno', 'Detention', 'Skipped two class periods and was found in the commons.', day(7), '22:50'],
    ['sample_calebfoster', 'Warning', 'Using an unapproved avatar accessory that blocked other students\u2019 view.', day(2), '22:25'],
  ].filter(([u]) => has(u)).map(([u, action, reason, d, t]) => ({ student_id: sid(u), action, reason, source: 'Portal', created_by: BY, created_at: at(d, t) }));
  await insertMany('referrals', referrals);

  const notes = [
    ['sample_lucasmoreno', 'Failing two core classes and missing many sessions. Recommend a weekly check-in with an advisor and a parent/guardian-style RP contact.', day(6)],
    ['sample_sophiapatel', 'Consistently top of class; recommend for the Honor Roll and a student leadership role.', day(7)],
    ['sample_masonbrooks', 'Attendance has dropped in the last week. Advisor reached out on Discord; waiting to hear back.', day(7)],
  ].filter(([u]) => has(u)).map(([u, text, d]) => ({ kind: 'note', student_id: sid(u), text, created_by: BY, status: 'Pending', created_at: at(d, '23:00') }));
  await insertMany('reviews', notes);
  if (has('sample_noahwhitfield')) {
    await insertMany('reviews', [{ kind: 'schedule', student_id: sid('sample_noahwhitfield'), period: 5, from_course: 'Visual Art', to_course: 'Concepts of Studio Building', reason: 'Student asked to switch electives; strong interest in building.', created_by: BY, status: 'Pending', created_at: at(day(5), '23:10') }]);
  }

  const meetings = [
    ['sample_lucasmoreno', 'Grades or progress check', 'I am behind in Pre-Algebra and World History and want to know how to catch up.', 'Tuesday, before session', 'Either', 'Requested', null, null, null, day(7)],
    ['sample_mialawson', 'Academic concern', 'I keep losing my notes in Science. Can someone help me set up a system?', 'Any time', 'Discord voice call', 'Requested', null, null, null, day(6)],
    ['sample_chloedaniels', 'Course selection or schedule change', 'New transfer student, want to check my classes line up with what I took before.', 'After any session', 'In-game advising office', 'Scheduled', '2026-12-21T17:45', 'In-game advising office', 'See you in the advising office after Monday\u2019s session.', day(4)],
    ['sample_avareyes', 'Planning for next year', 'What do I need to do to take honors classes in 7th grade?', 'Any time', 'Discord voice call', 'Completed', `${day(3)}T17:45`, 'Discord voice call', 'Talked through 7th grade options; Concepts of Studio Building is a good fit.', day(1)],
  ].filter(([u]) => has(u)).map(([u, topic, detail, preferred_time, place, status, meet_at, meet_place, reply, d]) => ({
    student_id: sid(u), topic, detail, preferred_time, place, advisor_pref: 'Any advisor', source: 'Website', status,
    meet_at, meet_place, handled_by: status === 'Requested' ? null : BY, reply, created_at: at(d, '21:30'),
  }));
  await insertMany('meetings', meetings);

  const visits = [
    ['sample_harpernguyen', 'Headache during Science.', "Rested in nurse's office", day(2)],
    ['sample_elijahcarter', 'Scraped knee on the stairs between classes.', 'First aid, returned to class', day(5)],
    ['sample_masonbrooks', 'Felt dizzy and left early.', 'Sent home (left session)', day(6)],
    ['sample_zoekim', 'Stomach ache after lunch.', "Rested in nurse's office", day(7)],
  ].filter(([u]) => has(u)).map(([u, concern, action, d]) => ({ student_id: sid(u), concern, action, created_by: BY, created_at: at(d, '22:50') }));
  await insertMany('health_visits', visits);

  if (has('sample_chloedaniels')) {
    await insertMany('history', [{
      student_id: sid('sample_chloedaniels'), term: 'Transfer credit · Ridgecrest Middle (Roblox), 6th grade', transfer: true,
      courses: [['Foundations for Pre-Algebra', 84], ['English Language Arts (6th)', 90], ['Science (6th)', 82], ['Social Studies', 88], ['Foundations for MS French', 79], ['Visual Art', 95]].map(([c, g]) => ({ c, g, h: false })),
      att: { P: 52, T: 3, A: 2 },
    }]);
  }

  // Applicants for the hiring and enrollment reports (only added with the first load).
  const jobs = (await list('job_apps')).some(j => String(j.roblox_user).startsWith(PREFIX)) ? [] : [
    ['Nova Reed', 'sample_novareed', 'Coordinator of Student Support', 'Pending', 7, 10, day(6)],
    ['Marcus Hale', 'sample_marcushale', 'Instructor', 'Pending', 8, 9, day(7)],
    ['Priya Shah', 'sample_priyashah', 'Academic Advisor', 'Pending', 6, 8, day(5)],
    ['Daniel Brooks', 'sample_danielbrooks', 'Instructor', 'Accepted', 9, 9, day(1)],
    ['Grace Ortega', 'sample_graceortega', 'Campus Nurse', 'Accepted', 7, 8, day(2)],
    ['Leo Park', 'sample_leopark', 'Office Manager', 'Denied', 3, 6, day(3)],
    ['Ruby Allen', 'sample_rubyallen', 'Coordinator of Campus Activities', 'Pending', 8, 10, day(7)],
  ].map(([rp_name, roblox_user, position, status, availability, dedication, d]) => ({
    discord_id: 'sample', discord_user: BY, rp_name, roblox_user, position, status, availability, dedication,
    experience: 'Sample application for testing the portal.', feedback: status === 'Denied' ? 'Not enough availability during session hours.' : status === 'Accepted' ? 'Welcome to the team!' : null,
    decided_by: status === 'Pending' ? null : BY, created_at: at(d, '20:00'),
  }));
  await insertMany('job_apps', jobs);

  const apps = (await list('enroll_apps')).some(j => String(j.roblox_user).startsWith(PREFIX)) ? [] : [
    ['sample_aidenmurphy', 'Aiden Murphy', 6, 'Pending', null, day(7)],
    ['sample_ellawright', 'Ella Wright', 7, 'Pending', null, day(7)],
    ['sample_jamesliu', 'James Liu', 7, 'Waitlisted', 1, day(4)],
  ].map(([roblox_user, character, grade, status, waitlist, d]) => ({
    discord_id: 'sample', discord_user: BY, roblox_user, character, grade, status, waitlist, background: 'Sample application for testing the portal.', created_at: at(d, '19:00'),
  }));
  await insertMany('enroll_apps', apps);

  return { added };
}

export async function removeSample() {
  const students = (await list('students')).filter(s => String(s.roblox_user).startsWith(PREFIX));
  const ids = students.map(s => s.id);
  if (ids.length) {
    for (const t of ['grades', 'attendance', 'referrals', 'reviews', 'meetings', 'health_visits', 'history', 'assignment_scores']) {
      for (let i = 0; i < ids.length; i += 100) await remove(t, { student_id: ids.slice(i, i + 100) });
    }
    await remove('students', { id: ids });
  }
  const asgs = (await list('assignments')).filter(a => a.created_by === BY);
  for (let i = 0; i < asgs.length; i += 100) {
    await remove('assignment_scores', { assignment_id: asgs.slice(i, i + 100).map(a => a.id) });
    await remove('assignments', { id: asgs.slice(i, i + 100).map(a => a.id) });
  }
  await remove('job_apps', { discord_id: 'sample' });
  await remove('enroll_apps', { discord_id: 'sample' });
  return { removed: ids.length };
}
