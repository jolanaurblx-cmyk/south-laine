// Staff positions and what each one can do in the portal .
// Keep this in sync with POS in public/index.html.

export const POSITIONS = {
  principal: { n: 'Executive Director / Principal', t: 'dir', lvl: 90 },
  'dir-ops': { n: 'Director of Campus Operations', t: 'dir', lvl: 70 },
  'dir-affairs': { n: 'Director of Institutional Affairs', t: 'dir', lvl: 70 },
  'dir-life': { n: 'Director of Campus Life', t: 'dir', lvl: 70 },
  'coord-enroll': { n: 'Coordinator of Enrollment and Onboarding', t: 'coord', lvl: 50 },
  'coord-activities': { n: 'Coordinator of Campus Activities', t: 'coord', lvl: 50 },
  'coord-support': { n: 'Coordinator of Student Support', t: 'coord', lvl: 50 },
  'senior-advisor': { n: 'Senior Academic Advisor', t: 'acad', lvl: 45 },
  advisor: { n: 'Academic Advisor', t: 'acad', lvl: 40 },
  instructor: { n: 'Instructor', t: 'acad', lvl: 30 },
  substitute: { n: 'Substitute', t: 'acad', lvl: 25 },
  'office-manager': { n: 'Office Manager', t: 'sup', lvl: 30 },
  nurse: { n: 'Campus Nurse', t: 'sup', lvl: 30 },
};

export const RANKS = {
  visitor: { n: 'Visitor', lvl: 0 },
  student: { n: 'Student', lvl: 1 },
  ...POSITIONS,
  owner: { n: 'Owner / Developer', lvl: 100 },
};

export const isStaffRank = r => !!POSITIONS[r] || r === 'owner';

// Portal tools → positions allowed (the owner can always use everything).
export const ACCESS = {
  announce: ['dir-affairs', 'dir-life', 'coord-activities', 'principal'],
  events: ['coord-activities', 'dir-life', 'principal'],
  positions: ['principal'],
  enroll: ['coord-enroll', 'dir-affairs', 'principal'],
  apps: ['coord-enroll', 'dir-affairs', 'principal'],
  staff: ['dir-affairs', 'office-manager', 'principal'],
  faculty: ['principal'],
  log: ['principal'],
  roles: [],
  // Academics and records
  attendance: ['instructor', 'substitute', 'dir-ops', 'principal'],
  gradebook: ['instructor', 'substitute', 'principal'],
  refs: ['instructor', 'coord-support', 'senior-advisor', 'dir-life', 'principal'],
  records: ['advisor', 'senior-advisor', 'coord-support', 'coord-enroll', 'office-manager', 'dir-ops', 'dir-life', 'principal'],
  review: ['principal'],
  health: ['nurse', 'coord-support', 'principal'],
  files: ['advisor', 'senior-advisor', 'principal', 'dir-ops', 'dir-affairs', 'dir-life'],
  meetings: ['advisor', 'senior-advisor', 'coord-support', 'principal'],
  reports: ['principal', 'dir-ops', 'dir-affairs', 'dir-life'],
  courses: ['principal', 'dir-ops'],
  manage: ['principal', 'dir-ops', 'dir-affairs', 'dir-life'],
  banking: ['principal', 'dir-ops', 'dir-affairs', 'dir-life'], // Robux payment notices // edit and remove students and terms
};

export function may(user, tool) {
  if (!user) return false;
  if (user.rank === 'owner') return true;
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
