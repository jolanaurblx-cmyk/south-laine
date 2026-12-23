// GET /api/public — everything the public pages need, plus the signed-in user.

import { groupMapNow, takeRankMapChanged, syncGroupRanks } from '../lib/roblox.js';
import { CERTS } from '../lib/certs.js';
import { json, handler, query } from '../lib/http.js';
import { list, setting } from '../lib/db.js';
import { currentUser } from '../lib/session.js';
import { publicUser } from './auth.js';
import { isStaffRank, POSITIONS } from '../lib/ranks.js';
import { caps, enrolledCounts } from '../lib/enroll.js';

export default handler(async (req, res) => {
  const q = query(req);
  if (q.a === 'headshots') {
    // Roblox doesn't allow browsers on other sites to ask for avatars, so the server asks.
    const ids = String(q.ids || '').split(',').filter(x => /^\d{1,20}$/.test(x)).slice(0, 100);
    if (!ids.length) return json(res, 200, { data: [] });
    const r = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids.join(',')}&size=150x150&format=Png&isCircular=false`);
    res.setHeader('cache-control', 'public, max-age=3600');
    return json(res, 200, r.ok ? await r.json() : { data: [] });
  }
  // If the group's ranks were renumbered, re-read everyone's rank from Roblox before answering.
  await groupMapNow();
  if (takeRankMapChanged()) await syncGroupRanks().catch(() => null);
  const me = await currentUser(req);
  const staffViewer = me && isStaffRank(me.rank);
  const [news, events, users, open, c, e, term, enrollOpen, pool, groupMap, certs] = await Promise.all([
    list('announcements', { order: 'created_at.desc', limit: 30 }),
    list('events', { order: 'start_date.asc' }),
    list('users'),
    setting('open_positions', {}),
    caps(), enrolledCounts(),
    setting('term', 'Term 1 · Winter 2026–27'),
    setting('enroll_open', true),
    list('enroll_apps', { where: { status: 'Lottery pool' } }),
    groupMapNow(),
    setting('staff_certs', {}),
  ]);
  json(res, 200, {
    user: publicUser(me),
    news: news.map(n => ({ id: n.id, title: n.title, body: n.body, created_at: n.created_at })),
    events: events.filter(ev => staffViewer || ev.category !== 'Staff Schedule'),
    // Owners appear in the directory under their Roblox group role (e.g. Executive Director), if it has a position.
    staff: users.filter(u => POSITIONS[u.rank] || u.rank === 'owner').map(u => ({
      id: u.id, name: u.display_name || u.global_name || u.username, disc: u.username,
      rank: u.rank === 'owner' ? (POSITIONS[groupMap[u.group_rank]] ? groupMap[u.group_rank] : 'owner') : u.rank, owner: u.rank === 'owner' || undefined, certs: (certs[u.id] || []).filter(c => CERTS[c]), bio: u.bio || '', rid: u.roblox_id || '',
      ...(staffViewer ? { dc: !String(u.id).startsWith('rbx:'), seen: !!u.last_login } : {}),
    })),
    open, caps: c, enrolled: e, term, enrollOpen, robloxLogin: !!process.env.ROBLOX_CLIENT_ID,
    pool: { 6: pool.filter(x => x.grade === 6).length, 7: pool.filter(x => x.grade === 7).length },
  });
});
