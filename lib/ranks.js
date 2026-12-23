// Staff positions and what each one can do in the portal .
// Keep this in sync with POS in public/index.html.

export const POSITIONS = {
  'district-exec': { n: 'District Executive', t: 'dir', lvl: 95 },
  principal: { n: 'Executive Director', t: 'dir', lvl: 90 },
  'assoc-director': { n: 'Associate Director', t: 'dir', lvl: 80 },
  'dir-ops': { n: 'Director of Campus Operations', t: 'dir', lvl: 70 },
  'dir-affairs': { n: 'Director of Institutional Affairs', t: 'dir', lvl: 70 },
  'dir-life': { n: 'Director of Campus Life', t: 'dir', lvl: 70 },
  'coord-enroll': { n: 'Coordinator of Enrollment and Onboarding', t: 'coord', lvl: 50 },
  'coord-activities': { n: 'Coordinator of Campus Activities', t: 'coord', lvl: 50 },
  'coord-support': { n: 'Coordinator of Student Support', t: 'coord', lvl: 50 },
  'senior-advisor': { n: 'Senior Academic Advisor', t: 'acad', lvl: 45 },
  advisor: { n: 'Academic Advisor', t: 'acad', lvl: 40 },
  instructor: { n: 'Instructor', t: 'acad', lvl: 30 },
  'office-manager': { n: 'Office Manager', t: 'sup', lvl: 28 },
  substitute: { n: 'Instructional Aide', t: 'acad', lvl: 25 }, // id kept from the old Substitute position
  nurse: { n: 'Campus Nurse', t: 'sup', lvl: 26 },
};

// The South Laine MS Roblox group's ranks → portal positions (used until the Owner saves their own table).
// Rank 1 (Member, Student, Community Member) has no position: students come from enrollment records.
export const DEFAULT_GROUP_MAP = {
  243: 'substitute', 244: 'office-manager', 245: 'instructor', 246: 'advisor', 247: 'senior-advisor',
  248: 'coord-support', 249: 'coord-activities', 250: 'coord-enroll', 251: 'dir-life', 252: 'dir-affairs',
  253: 'dir-ops', 254: 'assoc-director', 255: 'principal',
};

export const RANKS = {
  visitor: { n: 'Visitor', lvl: 0 },
  student: { n: 'Student', lvl: 1 },
  ...POSITIONS,
  // Group student roles: anyone with one is a Student in the portal.
  'student-6': { n: '6th Grade Student', lvl: 1, as: 'student' },
  'student-7': { n: '7th Grade Student', lvl: 1, as: 'student' },
  owner: { n: 'Owner / Developer', lvl: 100 },
};

export const isStaffRank = r => !!POSITIONS[r] || r === 'owner';

// The Executive Director can do everything the Owner can (they keep their own title).
export const hasFullAccess = r => r === 'owner' || r === 'principal' || r === 'district-exec';

// Portal tools → positions allowed (the owner can always use everything).
export const ACCESS = {
  announce: ['dir-affairs', 'dir-life', 'coord-activities', 'principal', 'assoc-director'],
  events: ['coord-activities', 'dir-life', 'principal', 'assoc-director'],
  positions: ['principal'],
  enroll: ['coord-enroll', 'dir-affairs', 'principal', 'assoc-director'],
  apps: ['coord-enroll', 'dir-affairs', 'principal', 'assoc-director'],
  staff: ['dir-affairs', 'office-manager', 'principal', 'assoc-director'],
  faculty: ['principal'],
  log: ['principal'],
  roles: [],
  // Academics and records
  attendance: ['instructor', 'substitute', 'dir-ops', 'principal', 'assoc-director'],
  gradebook: ['instructor', 'substitute', 'principal'],
  refs: ['instructor', 'coord-support', 'senior-advisor', 'advisor', 'dir-life', 'principal', 'assoc-director'],
  records: ['nurse', 'advisor', 'senior-advisor', 'coord-support', 'coord-enroll', 'office-manager', 'dir-ops', 'dir-life', 'principal', 'assoc-director'],
  review: ['principal'],
  health: ['nurse', 'coord-support', 'principal', 'assoc-director'],
  files: ['advisor', 'senior-advisor', 'principal', 'assoc-director', 'dir-ops', 'dir-affairs', 'dir-life'],
  meetings: ['advisor', 'senior-advisor', 'coord-support', 'principal'],
  reports: ['principal', 'assoc-director', 'dir-ops', 'dir-affairs', 'dir-life'],
  courses: ['principal', 'assoc-director', 'dir-ops'],
  manage: ['principal', 'assoc-director', 'dir-ops', 'dir-affairs', 'dir-life'],
  banking: ['principal', 'assoc-director', 'dir-ops', 'dir-affairs', 'dir-life'], // Robux payment notices // edit and remove students and terms
};

export function may(user, tool) {
  if (!user) return false;
  if (hasFullAccess(user.rank)) return true;
  return (ACCESS[tool] || []).includes(user.rank);
}

// Pick the highest position from a member's Roblox group rank number (1–255).
export function rankFromGroup(groupRank, groupMap) {
  let best = 'visitor';
  for (const [min, r] of Object.entries(groupMap || {})) {
    if (Number(groupRank) === Number(min) && RANKS[r] && RANKS[r].lvl > RANKS[best].lvl) best = r;
  }
  return best;
}

// How Discord and Roblox combine: 'discord' | 'roblox' | 'both' (both must agree; the lower one wins).
export function combineRanks(mode, discordRank, robloxRank) {
  if (mode === 'roblox') return robloxRank || 'visitor';
  if (mode === 'both') {
    const d = RANKS[discordRank] || RANKS.visitor, r = RANKS[robloxRank || 'visitor'] || RANKS.visitor;
    return d.lvl <= r.lvl ? discordRank : (robloxRank || 'visitor');
  }
  return discordRank;
}

// Pick the highest position from a member's Discord role IDs.
export function rankFromRoles(roleIds, roleMap) {
  let best = 'visitor';
  for (const id of roleIds || []) {
    const r = roleMap[id];
    if (r && RANKS[r] && RANKS[r].lvl > RANKS[best].lvl) best = r;
  }
  return best;
}
