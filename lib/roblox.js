// Roblox group lookups (public Roblox APIs, no key needed) and combined rank logic.

import { setting, setSetting, list, update, get } from './db.js';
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

// The group rank table. The first time this version runs, it switches to the South Laine MS group's ranks.
export async function groupMapNow() {
  if (Number(await setting('group_map_version', 0)) < 2) {
    await setSetting('group_rank_map', DEFAULT_GROUP_MAP);
    await setSetting('group_map_version', 2);
    await recomputeAll();
  }
  return setting('group_rank_map', DEFAULT_GROUP_MAP);
}

// Work out someone's portal position. Positions come from the Roblox group rank,
// through the group rank table (Roblox Group Ranks page). Owners: the group's owner,
// plus anyone named by ID in Vercel (OWNER_DISCORD_IDS, OWNER_ROBLOX_IDS).
export function ownerIds(name) {
  return (process.env[name] || '').split(',').map(x => x.trim()).filter(Boolean);
}
export async function effectiveRank({ groupRank, isOwner, robloxId }) {
  if (isOwner || (robloxId && ownerIds('OWNER_ROBLOX_IDS').includes(String(robloxId)))) return { rank: 'owner', robloxRank: 'owner' };
  if (robloxId && Number(groupRank) === 255 && String(await groupOwnerId()) === String(robloxId)) return { rank: 'owner', robloxRank: 'owner' };
  const groupMap = await groupMapNow();
  const robloxRank = groupRank ? rankFromGroup(groupRank, groupMap) : 'visitor';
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
    if (next !== u.rank) { await update('users', { id: u.id }, { rank: next, roblox_rank: robloxRank }); changed++; }
  }
  return changed;
}
