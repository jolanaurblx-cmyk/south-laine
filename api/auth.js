// /api/auth?a=login | me | logout, and the Discord return address /api/auth?code=…
// (plus a=dev for local testing only)

import { json, redirect, query, handler, HttpError } from '../lib/http.js';
import { startSession, endSession, currentUser, oauthState, checkState } from '../lib/session.js';
import { upsert, get, list, update, remove, setting, audit } from '../lib/db.js';
import { rankFromRoles, RANKS, isStaffRank } from '../lib/ranks.js';
import { groupRankOf, effectiveRank } from '../lib/roblox.js';

const DISCORD = 'https://discord.com/api';

async function roleMap() {
  let env = {};
  try { env = JSON.parse(process.env.ROLE_MAP || '{}'); } catch { /* ignore bad JSON */ }
  return { ...env, ...(await setting('role_map', {})) };
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, username: u.username, name: u.display_name || u.global_name || u.username,
    rank: u.rank, rankName: RANKS[u.rank]?.n || 'Visitor', staff: isStaffRank(u.rank),
    roblox_id: u.roblox_id || '', bio: u.bio || '', display_name: u.display_name || '',
    roblox_linked: !!u.roblox_user_id, roblox_username: u.roblox_username || '', group_rank: u.group_rank ?? null,
    discord_rank: u.discord_rank || null, roblox_rank: u.roblox_rank || null,
    avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` : '',
  };
}

// Exchange a Roblox OAuth code for the Roblox user's profile (sub = user ID).
async function robloxUser(code) {
  const tok = await fetch('https://apis.roblox.com/oauth/v1/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.ROBLOX_CLIENT_ID, client_secret: process.env.ROBLOX_CLIENT_SECRET, grant_type: 'authorization_code', code }),
  }).then(r => r.json()).catch(() => ({}));
  if (!tok.access_token) return null;
  const info = await fetch('https://apis.roblox.com/oauth/v1/userinfo', { headers: { authorization: `Bearer ${tok.access_token}` } }).then(r => r.json()).catch(() => ({}));
  return info.sub ? info : null;
}
// Is there a student record for this portal account or this Roblox account?
async function isStudent(userId, robloxId) {
  if (await get('students', { discord_id: userId })) return true;
  return !!(await get('students', { roblox_id: String(robloxId) }));
}

export default handler(async (req, res) => {
  const { a, code, state, rank } = query(req);
  const redirectUri = process.env.DISCORD_REDIRECT_URI;

  if (a === 'login') {
    const params = new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code',
      scope: 'identify guilds.members.read', state: oauthState(res), prompt: 'none',
    });
    return redirect(res, `https://discord.com/oauth2/authorize?${params}`);
  }

  // Link a Roblox account (must already be signed in with Discord)
  if (a === 'roblox') {
    const u = await currentUser(req);
    if (!u) return redirect(res, '/#portal');
    if (!process.env.ROBLOX_CLIENT_ID) return redirect(res, '/?login=noroblox#portal');
    const params = new URLSearchParams({
      client_id: process.env.ROBLOX_CLIENT_ID, redirect_uri: process.env.ROBLOX_REDIRECT_URI || redirectUri,
      scope: 'openid profile', response_type: 'code', state: oauthState(res, 'r.'),
    });
    return redirect(res, `https://apis.roblox.com/oauth/v1/authorize?${params}`);
  }

  // Sign in with Roblox (no Discord session needed)
  if (a === 'roblox-login') {
    if (!process.env.ROBLOX_CLIENT_ID) return redirect(res, '/?login=noroblox#portal');
    const params = new URLSearchParams({
      client_id: process.env.ROBLOX_CLIENT_ID, redirect_uri: process.env.ROBLOX_REDIRECT_URI || redirectUri,
      scope: 'openid profile', response_type: 'code', state: oauthState(res, 'rl.'),
    });
    return redirect(res, `https://apis.roblox.com/oauth/v1/authorize?${params}`);
  }

  // Roblox sends people back to /api/auth?code=...&state=rl.… after "Sign in with Roblox"
  if (code && String(state || '').startsWith('rl.')) {
    if (!checkState(req, state)) return redirect(res, '/#portal');
    const info = await robloxUser(code);
    if (!info) return redirect(res, '/?login=robloxfailed#portal');
    const sub = String(info.sub), rname = info.preferred_username || info.name || sub;
    const owners = (process.env.OWNER_DISCORD_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
    const groupRank = await groupRankOf(sub);

    // 1. A portal account that already linked this Roblox account: sign in as that account.
    const linked = await get('users', { roblox_user_id: sub });
    if (linked) {
      const g = groupRank ?? linked.group_rank ?? 0;
      const { rank, robloxRank } = await effectiveRank({ discordRank: linked.discord_rank || linked.rank, groupRank: g, isOwner: owners.includes(linked.id) });
      const finalRank = rank === 'visitor' && (await isStudent(linked.id, sub)) ? 'student' : rank;
      await update('users', { id: linked.id }, { rank: finalRank, group_rank: g, roblox_rank: robloxRank, roblox_username: rname, last_login: new Date().toISOString() });
      if (linked.rank !== finalRank) await audit('System', `${linked.username}'s position changed to ${RANKS[finalRank].n}`);
      startSession(res, linked.id);
      return redirect(res, '/#portal');
    }

    // 2. Not linked yet. Positions can only come from Roblox when the verification mode is "Roblox group only".
    const mode = await setting('verify_mode', 'discord');
    const id = `rbx:${sub}`;
    const { robloxRank } = await effectiveRank({ discordRank: 'visitor', groupRank: groupRank ?? 0, isOwner: false });
    let rank = mode === 'roblox' ? robloxRank : 'visitor';
    if (rank === 'visitor' && (await isStudent(id, sub))) rank = 'student';
    if (rank === 'visitor' && mode !== 'roblox') return redirect(res, '/?login=robloxnotlinked#portal');
    const existing = await get('users', { id });
    await upsert('users', {
      id, username: rname, global_name: info.nickname || info.name || rname, avatar: null, rank,
      discord_rank: existing?.discord_rank || 'visitor', group_rank: groupRank ?? 0, roblox_rank: robloxRank,
      roblox_user_id: sub, roblox_username: rname, roblox_id: existing?.roblox_id || sub, last_login: new Date().toISOString(),
    });
    if (!existing) await audit(rname, `signed in with Roblox for the first time as ${RANKS[rank].n}`);
    else if (existing.rank !== rank) await audit('System', `${rname}'s position changed to ${RANKS[rank].n}`);
    startSession(res, id);
    return redirect(res, '/#portal');
  }

  // Roblox sends people back to /api/auth?code=...&state=r.…
  if (code && String(state || '').startsWith('r.')) {
    const u = await currentUser(req);
    if (!u || !checkState(req, state)) return redirect(res, '/#portal');
    const info = await robloxUser(code);
    if (!info) return redirect(res, '/?login=robloxfailed#portal');
    const taken = (await list('users', { where: { roblox_user_id: String(info.sub) } })).find(x => x.id !== u.id);
    if (taken && !String(taken.id).startsWith('rbx:')) return redirect(res, '/?login=robloxtaken#portal');
    if (taken) {
      // A Roblox-only account for the same person: move it onto this Discord account.
      for (const st of await list('students', { where: { discord_id: taken.id } })) await update('students', { id: st.id }, { discord_id: u.id, discord_user: u.username });
      await remove('users', { id: taken.id });
      await audit(u.username, `merged their Roblox sign-in account (${taken.roblox_username || taken.id}) into this account`);
    }
    const groupRank = await groupRankOf(info.sub);
    const owners = (process.env.OWNER_DISCORD_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
    const { rank, robloxRank } = await effectiveRank({ discordRank: u.discord_rank || u.rank, groupRank: groupRank ?? u.group_rank, isOwner: owners.includes(u.id) });
    await update('users', { id: u.id }, {
      roblox_user_id: String(info.sub), roblox_username: info.preferred_username || info.name || null,
      roblox_id: u.roblox_id || String(info.sub), group_rank: groupRank ?? u.group_rank ?? 0, roblox_rank: robloxRank, rank,
    });
    await audit(u.username, `linked Roblox account ${info.preferred_username || info.sub} (group rank ${groupRank ?? 'unknown'})`);
    return redirect(res, '/?login=robloxlinked#portal');
  }

  // Discord sends people back to /api/auth?code=...&state=...
  if (a === 'callback' || (!a && code)) {
    if (!code || !checkState(req, state)) return redirect(res, '/#portal');
    const tok = await fetch(`${DISCORD}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID, client_secret: process.env.DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code', code, redirect_uri: redirectUri,
      }),
    }).then(r => r.json());
    if (!tok.access_token) return redirect(res, '/?login=failed#portal');
    const auth = { authorization: `Bearer ${tok.access_token}` };
    const me = await fetch(`${DISCORD}/users/@me`, { headers: auth }).then(r => r.json());
    const memberRes = await fetch(`${DISCORD}/users/@me/guilds/${process.env.DISCORD_GUILD_ID}/member`, { headers: auth });
    if (memberRes.status === 404) return redirect(res, '/?login=notmember#portal');
    const member = memberRes.ok ? await memberRes.json() : { roles: [] };

    const owners = (process.env.OWNER_DISCORD_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
    const discordRank = rankFromRoles(member.roles, await roleMap());
    const existing = await get('users', { id: me.id });
    // Re-check the Roblox group rank on every sign-in if a Roblox account is linked.
    let groupRank = existing?.group_rank ?? 0;
    if (existing?.roblox_user_id) { const g = await groupRankOf(existing.roblox_user_id); if (g !== null) groupRank = g; }
    const { rank: rankNow, robloxRank } = await effectiveRank({ discordRank, groupRank, isOwner: owners.includes(me.id) });
    await upsert('users', {
      id: me.id, username: me.username, global_name: member.nick || me.global_name || me.username,
      avatar: me.avatar || null, rank: rankNow, discord_rank: discordRank, group_rank: groupRank, roblox_rank: robloxRank,
      last_login: new Date().toISOString(),
    });
    if (!existing) await audit(me.username, `signed in for the first time as ${RANKS[rankNow].n}`);
    else if (existing.rank !== rankNow) await audit('System', `${me.username}'s position changed to ${RANKS[rankNow].n}`);
    startSession(res, me.id);
    return redirect(res, '/#portal');
  }

  if (a === 'me') return json(res, 200, { user: publicUser(await currentUser(req)) });

  if (a === 'logout') {
    endSession(res);
    return redirect(res, '/#home');
  }

  // Local testing only: /api/auth?a=dev&rank=principal
  if (a === 'dev') {
    if (!process.env.LOCAL_DEV || !process.env.DEV_LOGIN) throw new HttpError(404, 'Not found');
    if (!RANKS[rank]) throw new HttpError(400, 'Unknown rank');
    const id = `dev-${rank}`;
    await upsert('users', { id, username: `dev_${rank.replace(/-/g, '_')}`, global_name: `Dev ${RANKS[rank].n}`, rank, last_login: new Date().toISOString() });
    startSession(res, id);
    return redirect(res, '/#portal');
  }

  throw new HttpError(404, 'Not found');
});
