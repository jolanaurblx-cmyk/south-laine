// /api/auth?a=login | me | logout, and the Discord return address /api/auth?code=…
// (plus a=dev for local testing only)

import { json, redirect, query, handler, HttpError } from '../lib/http.js';
import { startSession, endSession, currentUser, oauthState, checkState } from '../lib/session.js';
import { upsert, get, list, update, audit } from '../lib/db.js';
import { RANKS, isStaffRank } from '../lib/ranks.js';
import { groupRankOf, effectiveRank, ownerIds } from '../lib/roblox.js';
import { moveUser } from '../lib/merge.js';

const DISCORD = 'https://discord.com/api';

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, username: u.username, name: u.display_name || u.global_name || u.username,
    rank: u.rank, rankName: RANKS[u.rank]?.n || 'Visitor', staff: isStaffRank(u.rank),
    roblox_id: u.roblox_id || '', bio: u.bio || '', display_name: u.display_name || '',
    roblox_linked: !!u.roblox_user_id, discord_linked: !String(u.id).startsWith('rbx:') && !String(u.id).startsWith('dev-rbx'), roblox_username: u.roblox_username || '', group_rank: u.group_rank ?? null,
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
  return !!robloxId && !!(await get('students', { roblox_id: String(robloxId) }));
}

// Someone's portal position: from their Roblox group rank, or Student if they have a student record.
async function positionFor({ id, robloxId, groupRank }) {
  const { rank, robloxRank } = await effectiveRank({ groupRank, isOwner: ownerIds('OWNER_DISCORD_IDS').includes(String(id)), robloxId });
  const final = rank === 'visitor' && (await isStudent(id, robloxId)) ? 'student' : rank;
  return { rank: final, robloxRank };
}

function robloxAuthorize(res, redirectUri, prefix) {
  const params = new URLSearchParams({
    client_id: process.env.ROBLOX_CLIENT_ID, redirect_uri: process.env.ROBLOX_REDIRECT_URI || redirectUri,
    scope: 'openid profile', response_type: 'code', state: oauthState(res, prefix),
  });
  return redirect(res, `https://apis.roblox.com/oauth/v1/authorize?${params}`);
}

export default handler(async (req, res) => {
  const { a, code, state, rank } = query(req);
  const redirectUri = process.env.DISCORD_REDIRECT_URI;

  // Sign in with Discord (optional), or connect Discord to a Roblox sign-in account (a=discord-link)
  if (a === 'login' || a === 'discord-link') {
    if (!process.env.DISCORD_CLIENT_ID) return redirect(res, '/?login=nodiscord#portal');
    let prefix = '';
    if (a === 'discord-link') {
      const u = await currentUser(req);
      if (!u) return redirect(res, '/#portal');
      prefix = 'dl.';
    }
    const params = new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code',
      scope: 'identify guilds.members.read', state: oauthState(res, prefix), prompt: 'none',
    });
    return redirect(res, `https://discord.com/oauth2/authorize?${params}`);
  }

  // Link a Roblox account to a Discord sign-in account
  if (a === 'roblox') {
    if (!(await currentUser(req))) return redirect(res, '/#portal');
    if (!process.env.ROBLOX_CLIENT_ID) return redirect(res, '/?login=noroblox#portal');
    return robloxAuthorize(res, redirectUri, 'r.');
  }

  // Sign in with Roblox (the main way to sign in)
  if (a === 'roblox-login') {
    if (!process.env.ROBLOX_CLIENT_ID) return redirect(res, '/?login=noroblox#portal');
    return robloxAuthorize(res, redirectUri, 'rl.');
  }

  // Roblox sends people back to /api/auth?code=...&state=rl.… after "Sign in with Roblox"
  if (code && String(state || '').startsWith('rl.')) {
    if (!checkState(req, state)) return redirect(res, '/#portal');
    const info = await robloxUser(code);
    if (!info) return redirect(res, '/?login=robloxfailed#portal');
    const sub = String(info.sub), rname = info.preferred_username || info.name || sub;
    const fresh = await groupRankOf(sub);
    const now = new Date().toISOString();

    // An account that already has this Roblox account (a Discord account that linked it, or an earlier Roblox sign-in)
    const linked = await get('users', { roblox_user_id: sub });
    const id = linked?.id || `rbx:${sub}`;
    const groupRank = fresh ?? linked?.group_rank ?? 0;
    const { rank: rk, robloxRank } = await positionFor({ id, robloxId: sub, groupRank });
    if (linked) {
      await update('users', { id }, { rank: rk, group_rank: groupRank, roblox_rank: robloxRank, roblox_username: rname, last_login: now });
      if (linked.rank !== rk) await audit('System', `${linked.username}'s position changed to ${RANKS[rk].n}`);
    } else {
      await upsert('users', {
        id, username: rname, global_name: info.nickname || info.name || rname, avatar: null, rank: rk,
        group_rank: groupRank, roblox_rank: robloxRank, roblox_user_id: sub, roblox_username: rname, roblox_id: sub, last_login: now,
      });
      await audit(rname, `signed in with Roblox for the first time as ${RANKS[rk].n}`);
    }
    startSession(res, id);
    return redirect(res, '/#portal');
  }

  // Roblox sends people back to /api/auth?code=...&state=r.… after "Link Roblox Account"
  if (code && String(state || '').startsWith('r.')) {
    const u = await currentUser(req);
    if (!u || !checkState(req, state)) return redirect(res, '/#portal');
    const info = await robloxUser(code);
    if (!info) return redirect(res, '/?login=robloxfailed#portal');
    const sub = String(info.sub);
    const taken = (await list('users', { where: { roblox_user_id: sub } })).find(x => x.id !== u.id);
    if (taken && !String(taken.id).startsWith('rbx:')) return redirect(res, '/?login=robloxtaken#portal');
    if (taken) {
      // A Roblox sign-in account for the same person: move it onto this Discord account.
      await moveUser(taken.id, u.id);
      await audit(u.username, `merged their Roblox sign-in account (${taken.roblox_username || taken.id}) into this account`);
    }
    const groupRank = (await groupRankOf(sub)) ?? u.group_rank ?? 0;
    const { rank: rk, robloxRank } = await positionFor({ id: u.id, robloxId: sub, groupRank });
    await update('users', { id: u.id }, {
      roblox_user_id: sub, roblox_username: info.preferred_username || info.name || null,
      roblox_id: u.roblox_id || sub, group_rank: groupRank, roblox_rank: robloxRank, rank: rk,
    });
    await audit(u.username, `linked Roblox account ${info.preferred_username || sub} (group rank ${groupRank})`);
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
    const member = memberRes.ok ? await memberRes.json() : {};
    const profile = { username: me.username, global_name: member.nick || me.global_name || me.username, avatar: me.avatar || null, last_login: new Date().toISOString() };
    const existing = await get('users', { id: me.id });

    // Connect Discord to a Roblox sign-in account: the account moves onto the Discord ID so the bot can message it.
    if (String(state).startsWith('dl.')) {
      const u = await currentUser(req);
      if (!u) return redirect(res, '/#portal');
      if (u.id === me.id) return redirect(res, '/?login=discordlinked#portal');
      if (!String(u.id).startsWith('rbx:')) return redirect(res, '/#portal');
      if (existing?.roblox_user_id && existing.roblox_user_id !== u.roblox_user_id) return redirect(res, '/?login=discordtaken#portal');
      await upsert('users', {
        id: me.id, ...profile, rank: u.rank, group_rank: u.group_rank ?? 0, roblox_rank: u.roblox_rank || null,
        roblox_user_id: u.roblox_user_id, roblox_username: u.roblox_username, roblox_id: existing?.roblox_id || u.roblox_id,
      });
      await moveUser(u.id, me.id);
      await audit(me.username, `connected Discord to their Roblox account (${u.roblox_username || u.id})`);
      startSession(res, me.id);
      return redirect(res, '/?login=discordlinked#portal');
    }

    // Sign in with Discord. Positions still come from the Roblox group, through the linked Roblox account.
    let groupRank = existing?.group_rank ?? 0;
    if (existing?.roblox_user_id) { const g = await groupRankOf(existing.roblox_user_id); if (g !== null) groupRank = g; }
    const { rank: rk, robloxRank } = await positionFor({ id: me.id, robloxId: existing?.roblox_user_id, groupRank: existing?.roblox_user_id ? groupRank : 0 });
    await upsert('users', { id: me.id, ...profile, rank: rk, group_rank: groupRank, roblox_rank: robloxRank });
    if (!existing) await audit(me.username, `signed in with Discord for the first time as ${RANKS[rk].n}`);
    else if (existing.rank !== rk) await audit('System', `${me.username}'s position changed to ${RANKS[rk].n}`);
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
