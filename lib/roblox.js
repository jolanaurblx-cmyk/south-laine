// Roblox group lookups (public Roblox APIs, no key needed) and combined rank logic.

import { setting, setSetting, list, update, upsert, get, remove } from './db.js';
import { RANKS, POSITIONS, rankFromGroup, DEFAULT_GROUP_MAP } from './ranks.js';

export const groupId = () => String(process.env.ROBLOX_GROUP_ID || '599067331');

// The member's rank number in the group (0 if not in the group, null if Roblox couldn't be reached).
export async function groupRankOf(robloxUserId) {
  if (!robloxUserId) return 0;
  try {
    const r = await fetch(`https://groups.roblox.com/v2/users/${encodeURIComponent(robloxUserId)}/groups/roles`);
    if (!r.ok) return null;
    const { data = [] } = await r.json();
    const g = data.find(x => String(x.group?.id) === groupId());
    return g ? Number(g.role?.rank) || 0 : 0;
  } catch { return null; }
}

// Find a Roblox account by username (or a numeric user ID). Returns { id, name, displayName } or null.
export async function robloxUserLookup(input) {
  const q = String(input || '').trim().replace(/^@/, '');
  try {
    if (/^\d{1,15}$/.test(q)) {
      const r = await fetch(`https://users.roblox.com/v1/users/${q}`);
      if (!r.ok) return null;
      const u = await r.json();
      return u.id ? { id: String(u.id), name: u.name, displayName: u.displayName || u.name } : null;
    }
    const r = await fetch('https://users.roblox.com/v1/usernames/users', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernames: [q], excludeBannedUsers: true }),
    });
    if (!r.ok) return null;
    const u = ((await r.json()).data || [])[0];
    return u ? { id: String(u.id), name: u.name, displayName: u.displayName || u.name } : null;
  } catch { return null; }
}

// All roles in the group: [{ id, name, rank, memberCount }]
export async function groupRoles() {
  const r = await fetch(`https://groups.roblox.com/v1/groups/${groupId()}/roles`);
  if (!r.ok) throw new Error(`Roblox returned ${r.status}`);
  return (await r.json()).roles || [];
}

// The Roblox user ID of the group's owner (looked up from Roblox, kept for 10 minutes).
let ownerCache = { id: null, at: 0 };
export async function groupOwnerId() {
  if (ownerCache.id && Date.now() - ownerCache.at < 600000) return ownerCache.id;
  try {
    const r = await fetch(`https://groups.roblox.com/v1/groups/${groupId()}`);
    if (!r.ok) return ownerCache.id;
    const id = (await r.json()).owner?.userId;
    if (id) ownerCache = { id: String(id), at: Date.now() };
  } catch { /* keep the last known owner */ }
  return ownerCache.id;
}

// The group's roles, kept for 5 minutes (null if Roblox can't be reached and nothing is cached).
let rolesCache = { at: 0, roles: null };
export async function rolesNow(fresh = false) {
  if (!fresh && rolesCache.roles && Date.now() - rolesCache.at < 300000) return rolesCache.roles;
  try { rolesCache = { at: Date.now(), roles: await groupRoles() }; } catch { /* keep the last list */ }
  return rolesCache.roles;
}

// Suggest a position from a role's name (role names match the position names).
const norm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES = { executivedirector: 'principal', instructionalaide: 'substitute', substitute: 'substitute', campusnurse: 'nurse', '6thgradestudent': 'student-6', '7thgradestudent': 'student-7' };
export function positionFromRoleName(name) {
  const n = norm(name);
  if (ALIASES[n]) return ALIASES[n];
  const hit = Object.entries(POSITIONS).find(([, p]) => norm(p.n) === n);
  return hit ? hit[0] : null;
}

// Positions are tied to Roblox role IDs (group_role_map), which never change, so renumbering
// the group's ranks (for example after an ownership transfer) doesn't break anything.
// Returns the rank number → position table for the group's current numbering.
export async function groupMapNow(fresh = false) {
  const roles = await rolesNow(fresh);
  let roleMap = await setting('group_role_map', null);
  if (!roleMap && roles) {
    // First run: match roles to positions by the rank table saved before, then by name.
    const old = await setting('group_rank_map', DEFAULT_GROUP_MAP);
    roleMap = {};
    for (const r of roles.filter(r => r.rank > 0)) {
      const pos = positionFromRoleName(r.name) || (RANKS[old[r.rank]] && roles.filter(x => x.rank === r.rank).length === 1 ? old[r.rank] : null);
      if (pos) roleMap[r.id] = pos;
    }
    await setSetting('group_role_map', roleMap);
    await setSetting('group_last_sync', ''); // re-check everyone's rank on the next portal visit
  }
  if (roles && roleMap && Number(await setting('group_role_map_v', 1)) < 2) {
    // One time: match roles to the newly added positions (Campus Nurse, District Executive, grade-level students) by name.
    let added = false;
    for (const r of roles.filter(r => r.rank > 0 && !roleMap[r.id])) {
      const pos = positionFromRoleName(r.name);
      if (pos && ['nurse', 'district-exec', 'student-6', 'student-7'].includes(pos)) { roleMap[r.id] = pos; added = true; }
    }
    if (added) { await setSetting('group_role_map', roleMap); await setSetting('group_last_sync', ''); }
    await setSetting('group_role_map_v', 2);
  }
  if (roles && roleMap) {
    const byRank = {};
    // A rank shared with the group's base role (everyone who joins) can't tell members apart, so it gets no position
    // unless the base role itself has one.
    const baseRanks = new Set(roles.filter(r => r.isBase && !roleMap[r.id]).map(r => r.rank));
    for (const r of roles.filter(r => r.rank > 0 && !baseRanks.has(r.rank))) {
      const pos = roleMap[r.id];
      if (pos && RANKS[pos] && (!byRank[r.rank] || RANKS[pos].lvl > RANKS[byRank[r.rank]].lvl)) byRank[r.rank] = pos;
    }
    const saved = await setting('group_rank_map', null);
    if (JSON.stringify(saved) !== JSON.stringify(byRank)) { await setSetting('group_rank_map', byRank); rankMapChanged = true; }
    return byRank;
  }
  return setting('group_rank_map', DEFAULT_GROUP_MAP);
}
let rankMapChanged = false;
// True once after the group's numbering changed, so positions can be recomputed.
export function takeRankMapChanged() { const x = rankMapChanged; rankMapChanged = false; return x; }

// Save the Group Ranks page (rank number → position) as role ID → position.
export async function saveGroupMap(rankToPos) {
  const roles = await rolesNow(true);
  if (!roles) throw new Error("Couldn't reach Roblox to read the group's roles. Try again in a minute.");
  const roleMap = {};
  for (const r of roles.filter(r => r.rank > 0)) { const pos = rankToPos[r.rank]; if (pos) roleMap[r.id] = pos; }
  await setSetting('group_role_map', roleMap);
  return groupMapNow();
}

// Work out someone's portal position. Positions come from the Roblox group rank,
// through the group rank table (Roblox Group Ranks page). Owners: the group's owner,
// plus anyone named by ID in Vercel (OWNER_DISCORD_IDS, OWNER_ROBLOX_IDS).
export function ownerIds(name) {
  return (process.env[name] || '').split(',').map(x => x.trim()).filter(Boolean);
}
export async function effectiveRank({ groupRank, isOwner, robloxId }) {
  if (isOwner || (robloxId && ownerIds('OWNER_ROBLOX_IDS').includes(String(robloxId)))) return { rank: 'owner', robloxRank: 'owner' };
  if (robloxId && groupRank && String(await groupOwnerId()) === String(robloxId)) return { rank: 'owner', robloxRank: 'owner' };
  const groupMap = await groupMapNow();
  let robloxRank = groupRank ? rankFromGroup(groupRank, groupMap) : 'visitor';
  if (RANKS[robloxRank]?.as) robloxRank = RANKS[robloxRank].as;
  if (robloxRank === 'owner') return { rank: 'owner', robloxRank };
  // Faculty added by the Executive Director keep that position, whatever their group rank.
  const faculty = robloxId ? await setting('faculty', {}) : {};
  const f = robloxId && faculty[String(robloxId)];
  if (f && RANKS[f.position]) return { rank: f.position, robloxRank };
  return { rank: RANKS[robloxRank] ? robloxRank : 'visitor', robloxRank };
}

// Update everyone's stored position from the group rank saved at their last sign-in.
// Students without a staff position stay Students. Returns how many changed.
export async function recomputeAll() {
  let changed = 0;
  for (const u of await list('users')) {
    if (String(u.id).startsWith('dev-')) continue;
    const { rank, robloxRank } = await effectiveRank({ groupRank: u.roblox_user_id ? u.group_rank || 0 : 0, isOwner: ownerIds('OWNER_DISCORD_IDS').includes(String(u.id)), robloxId: u.roblox_user_id });
    let next = rank;
    if (next === 'visitor' && (u.rank === 'student' || (await get('students', { discord_id: u.id })))) next = 'student';
    if (next === 'visitor' && String(u.id).startsWith('rbx:') && !u.last_login && u.rank !== 'visitor') { await remove('users', { id: u.id }); changed++; continue; }
    if (next !== u.rank) { await update('users', { id: u.id }, { rank: next, roblox_rank: robloxRank }); changed++; }
  }
  return changed;
}

// Everyone in the group with their rank, through Roblox Open Cloud (needs ROBLOX_API_KEY with group:read).
// Returns [{ userId, username, displayName, rank }], or null if there's no key or Roblox didn't answer.
async function cloudMembers(roles) {
  const key = process.env.ROBLOX_API_KEY;
  if (!key) return null;
  const rankOf = new Map(roles.map(r => [String(r.id), r.rank]));
  const out = []; let token = '';
  try {
    for (let page = 0; page < 50; page++) {
      const r = await fetch(`https://apis.roblox.com/cloud/v2/groups/${groupId()}/memberships?maxPageSize=100${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`, { headers: { 'x-api-key': key } });
      if (!r.ok) return null;
      const j = await r.json();
      for (const m of j.groupMemberships || []) {
        const userId = String(m.user || '').split('/').pop(), roleId = String(m.role || '').split('/').pop();
        if (userId) out.push({ userId, rank: rankOf.get(roleId) ?? 0 });
      }
      if (!j.nextPageToken) break;
      token = j.nextPageToken;
    }
  } catch { return null; }
  // Usernames, 100 at a time
  for (let i = 0; i < out.length; i += 100) {
    const batch = out.slice(i, i + 100);
    try {
      const r = await fetch('https://users.roblox.com/v1/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userIds: batch.map(x => Number(x.userId)), excludeBannedUsers: false }) });
      const names = new Map(((r.ok && (await r.json()).data) || []).map(u => [String(u.id), u]));
      for (const x of batch) { const u = names.get(x.userId); x.username = u?.name || x.userId; x.displayName = u?.displayName || x.username; }
    } catch { for (const x of batch) { x.username = x.displayName = x.userId; } }
  }
  return out;
}

// Members of one group role: [{ userId, username, displayName }] (null if Roblox didn't answer).
async function roleMembers(roleId) {
  const out = []; let cursor = '';
  try {
    for (let page = 0; page < 10; page++) {
      const r = await fetch(`https://groups.roblox.com/v1/groups/${groupId()}/roles/${roleId}/users?limit=100&sortOrder=Asc${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      if (!r.ok) return out.length ? out : null;
      const j = await r.json();
      out.push(...(j.data || []));
      if (!j.nextPageCursor) break;
      cursor = j.nextPageCursor;
    }
    return out;
  } catch { return out.length ? out : null; }
}

// Re-check everyone's group rank with Roblox right now and update their positions.
// Staff-rank members who have never signed in get a portal account, so they appear in staff lists.
export async function syncGroupRanks() {
  const map = await groupMapNow(true);
  const ownerId = await groupOwnerId();
  const users = (await list('users')).filter(u => !String(u.id).startsWith('dev-'));
  const byRoblox = new Map(users.filter(u => u.roblox_user_id).map(u => [String(u.roblox_user_id), u]));
  const seen = new Set();
  let added = 0, checked = 0, unreached = 0;
  let roles = [];
  roles = (await rolesNow(true)) || [];
  // 1. Everyone in a role that gives a position (or the owner's role).
  // Roblox only lists a group's members to apps with an Open Cloud key; without one, step 2 still checks everyone who has signed in.
  const staffRanks = new Set(roles.filter(r => r.rank > 0 && map[r.rank]).map(r => r.rank));
  let members = await cloudMembers(roles), listed = !!members;
  if (members) members = members.filter(m => staffRanks.has(m.rank));
  else {
    members = [];
    for (const role of roles.filter(r => staffRanks.has(r.rank))) {
      const got = await roleMembers(role.id);
      if (!got) continue;
      listed = true;
      members.push(...got.map(m => ({ userId: String(m.userId), username: m.username, displayName: m.displayName, rank: role.rank })));
    }
  }
  for (const m of members) {
    const rid = String(m.userId); seen.add(rid); checked++;
    const u = byRoblox.get(rid);
    if (u) { if (u.group_rank !== m.rank) await update('users', { id: u.id }, { group_rank: m.rank }); continue; }
    const { rank, robloxRank } = await effectiveRank({ groupRank: m.rank, isOwner: false, robloxId: rid });
    if (rank === 'visitor') continue;
    await upsert('users', { id: `rbx:${rid}`, username: m.username, global_name: m.displayName || m.username, avatar: null, rank, group_rank: m.rank, roblox_rank: robloxRank, roblox_user_id: rid, roblox_username: m.username, roblox_id: rid });
    added++;
  }
  // 2. Everyone else with a linked Roblox account (catches promotions, demotions and people who left), 5 at a time
  const rest = users.filter(u => u.roblox_user_id && !seen.has(String(u.roblox_user_id)));
  for (let i = 0; i < rest.length; i += 5) {
    await Promise.all(rest.slice(i, i + 5).map(async u => {
      const g = await groupRankOf(String(u.roblox_user_id)); checked++;
      if (g === null) { unreached++; return; }
      if (g !== u.group_rank) await update('users', { id: u.id }, { group_rank: g });
    }));
  }
  const changed = await recomputeAll();
  await setSetting('group_last_sync', new Date().toISOString());
  return { checked, added, changed, unreached, owner: ownerId, listed };
}

// Re-check ranks if the last re-check was more than 10 minutes ago (runs when staff open the portal).
let autoRunning = null;
export async function autoSyncGroupRanks() {
  const last = Date.parse(await setting('group_last_sync', '') || 0) || 0;
  if (Date.now() - last < 600000) return null;
  if (!autoRunning) autoRunning = syncGroupRanks().catch(() => null).finally(() => { autoRunning = null; });
  return autoRunning;
}
