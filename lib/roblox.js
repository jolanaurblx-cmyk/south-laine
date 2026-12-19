// Roblox group lookups (public Roblox APIs, no key needed) and combined rank logic.

import { setting } from './db.js';
import { RANKS, rankFromGroup } from './ranks.js';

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

// Work out someone's portal position. Positions come from the Roblox group rank:
// the Owner's group rank table (Discord Roles and Roblox Group page) matches each rank to a position.
// Rank 255 (the group owner) is the Owner unless the table says otherwise.
// Owners can also be named by ID in Vercel: OWNER_DISCORD_IDS and OWNER_ROBLOX_IDS.
export function ownerIds(name) {
  return (process.env[name] || '').split(',').map(x => x.trim()).filter(Boolean);
}
export async function effectiveRank({ groupRank, isOwner, robloxId }) {
  if (isOwner || (robloxId && ownerIds('OWNER_ROBLOX_IDS').includes(String(robloxId)))) return { rank: 'owner', robloxRank: 'owner' };
  const groupMap = await setting('group_rank_map', {});
  let robloxRank = groupRank ? rankFromGroup(groupRank, groupMap) : 'visitor';
  if (Number(groupRank) === 255 && !groupMap[255]) robloxRank = 'owner';
  if (robloxRank === 'owner') return { rank: 'owner', robloxRank };
  // Faculty added by the Executive Director keep that position, whatever their group rank.
  const faculty = robloxId ? await setting('faculty', {}) : {};
  const f = robloxId && faculty[String(robloxId)];
  if (f && RANKS[f.position]) return { rank: f.position, robloxRank };
  return { rank: RANKS[robloxRank] ? robloxRank : 'visitor', robloxRank };
}
