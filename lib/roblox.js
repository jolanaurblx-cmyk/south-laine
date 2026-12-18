// Roblox group lookups (public Roblox APIs, no key needed) and combined rank logic.

import { setting } from './db.js';
import { RANKS, rankFromGroup, combineRanks } from './ranks.js';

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

// All roles in the group: [{ id, name, rank, memberCount }]
export async function groupRoles() {
  const r = await fetch(`https://groups.roblox.com/v1/groups/${groupId()}/roles`);
  if (!r.ok) throw new Error(`Roblox returned ${r.status}`);
  return (await r.json()).roles || [];
}

// Work out someone's portal position from their Discord position and Roblox group rank.
export async function effectiveRank({ discordRank, groupRank, isOwner }) {
  if (isOwner) return { rank: 'owner', robloxRank: null };
  const [mode, groupMap] = await Promise.all([setting('verify_mode', 'discord'), setting('group_rank_map', {})]);
  const robloxRank = groupRank ? rankFromGroup(groupRank, groupMap) : 'visitor';
  const rank = combineRanks(mode, discordRank, robloxRank);
  return { rank: RANKS[rank] ? rank : 'visitor', robloxRank, mode };
}
