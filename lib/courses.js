// Course catalog (keep in sync with CATALOG in public/index.html).

export const COURSES = {
  'Foundations for Pre-Algebra': { g: [6] },
  'Pre-Algebra': { g: [7] },
  'Concepts of Studio Building': { g: [7], h: true },
  'Social Studies': { g: [6] },
  'World History': { g: [7] },
  'Foundations for MS French': { g: [6] },
  'English Language Arts (6th)': { g: [6] },
  'English Language Arts (7th)': { g: [7] },
  'Visual Art': { g: [6, 7] },
  'Science (6th)': { g: [6] },
  'Earth and Space Science': { g: [7] },
  Psychology: { g: [7] },
};

export const PERIODS = 6;
export const SCHED6 = ['Foundations for Pre-Algebra', 'English Language Arts (6th)', 'Science (6th)', 'Social Studies', 'Foundations for MS French', 'Visual Art'];
export const SCHED7 = ['Pre-Algebra', 'English Language Arts (7th)', 'Earth and Space Science', 'World History', 'Visual Art', 'Psychology'];

export function defaultSchedule(grade, elective) {
  const s = [...(grade === 6 ? SCHED6 : SCHED7)];
  if (grade === 7 && elective && COURSES[elective] && !s.includes(elective)) s[4] = elective;
  return s;
}

export const scheduleOf = st => (Array.isArray(st.schedule) && st.schedule.length === PERIODS ? st.schedule : defaultSchedule(st.grade));
