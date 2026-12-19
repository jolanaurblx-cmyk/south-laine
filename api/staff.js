// Staff tools. GET /api/staff?a=bootstrap returns everything this staff member may see.
// POST /api/staff?a=<action> performs one action after checking the member's position.

import { json, query, readBody, handler, checkOrigin, HttpError, str, oneOf, int } from '../lib/http.js';
import { list, get, insert, update, remove, setting, setSetting, audit } from '../lib/db.js';
import { requireUser } from '../lib/session.js';
import { may, isStaffRank, POSITIONS, RANKS } from '../lib/ranks.js';
import { caps, enrolledCounts, seatsOpen, raiseAlert, renumberWaitlist, enrollFromApp, shuffle } from '../lib/enroll.js';
import { groupRoles, groupId, effectiveRank, ownerIds } from '../lib/roblox.js';
import { loadSample, removeSample, sampleCount } from '../lib/sample.js';
import { notifyApplicant, notifyMany, announceEnrollment, siteOf } from '../lib/notify.js';

const CATS = ['School Events', 'Athletics', 'Administrative', 'Terms & Grading', 'Holidays & Breaks', 'District', 'Staff Schedule', 'note'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function need(me, tool) {
  if (!may(me, tool)) throw new HttpError(403, 'Your position does not have access to this tool.');
}

export default handler(async (req, res) => {
  const { a } = query(req);
  const me = await requireUser(req);
  if (!isStaffRank(me.rank)) throw new HttpError(403, 'Staff only.');
  const who = me.display_name || me.global_name || me.username;

  if (req.method === 'GET' && a === 'bootstrap') {
    const out = { tools: Object.fromEntries(['announce', 'events', 'positions', 'enroll', 'apps', 'staff', 'log', 'roles'].map(t => [t, may(me, t)])) };
    if (may(me, 'enroll')) {
      [out.enroll, out.lotteries, out.alerts, out.students] = await Promise.all([
        list('enroll_apps', { order: 'created_at.desc' }), list('lotteries', { order: 'created_at.desc' }),
        list('alerts', { where: { done: false } }), list('students', { order: 'enrolled_at.desc' }),
      ]);
      out.enrollOpen = await setting('enroll_open', true);
      out.enrollChannel = await setting('enroll_channel', '');
      out.enrollNotes = (await list('reports_sent', { order: 'created_at.desc', limit: 300 })).filter(x => String(x.title).startsWith('Enrollment')).slice(0, 60);
    }
    if (may(me, 'apps')) out.apps = await list('job_apps', { order: 'created_at.desc' });
    if (may(me, 'log')) out.log = await list('audit_log', { order: 'created_at.desc', limit: 200 });
    if (may(me, 'roles')) {
      out.groupMap = await setting('group_rank_map', {});
      out.groupId = groupId();
      out.robloxConfigured = !!process.env.ROBLOX_CLIENT_ID;
      try { out.groupRoles = await groupRoles(); } catch { out.groupRoles = null; }
      out.sampleCount = await sampleCount();
      const key = (process.env.SIS_GAME_KEY || '').trim();
      out.game = {
        configured: key.length >= 24, keyTooShort: !!key && key.length < 24,
        lastSeen: await setting('game_last_seen', null), testMode: await setting('game_test_mode', false),
        activity: (await list('audit_log', { order: 'created_at.desc', limit: 300 })).filter(l => /in the game|in-game/i.test(l.action)).slice(0, 20),
      };
    }
    return json(res, 200, out);
  }

  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  checkOrigin(req);
  const b = await readBody(req);
  const done = (extra = {}) => json(res, 200, { ok: true, ...extra });

  switch (a) {
    /* ---- Announcements ---- */
    case 'news.add': {
      need(me, 'announce');
      const title = str(b.title, { min: 3, max: 120, field: 'Title' });
      await insert('announcements', { title, body: str(b.body, { min: 3, max: 2000, field: 'Message' }), author: who });
      await audit(who, `posted the announcement "${title}"`);
      return done();
    }
    case 'news.del': {
      need(me, 'announce');
      const n = await get('announcements', { id: b.id });
      await remove('announcements', { id: b.id });
      await audit(who, `deleted the announcement "${n?.title || b.id}"`);
      return done();
    }

    /* ---- Calendar ---- */
    case 'event.add': {
      need(me, 'events');
      const start = str(b.start_date, { min: 10, max: 10, field: 'Start date' });
      const end = str(b.end_date, { max: 10 });
      if (!DATE.test(start) || (end && !DATE.test(end))) throw new HttpError(400, 'Dates are not valid.');
      if (end && end < start) throw new HttpError(400, 'The end date is before the start date.');
      const title = str(b.title, { min: 2, max: 80, field: 'Title' });
      await insert('events', {
        start_date: start, end_date: end && end !== start ? end : null, title, category: oneOf(b.category, CATS, 'Category'),
        time: str(b.time, { max: 30 }), place: str(b.place, { max: 60 }), description: str(b.description, { max: 300 }), created_by: who,
      });
      await audit(who, `added "${title}" to the calendar`);
      return done();
    }
    case 'event.del': {
      need(me, 'events');
      const ev = await get('events', { id: b.id });
      await remove('events', { id: b.id });
      await audit(who, `removed "${ev?.title || b.id}" from the calendar`);
      return done();
    }

    /* ---- Open positions ---- */
    case 'pos.set': {
      need(me, 'positions');
      const open = await setting('open_positions', {});
      const ids = b.id === '*' ? Object.keys(POSITIONS) : [oneOf(b.id, Object.keys(POSITIONS), 'Position')];
      for (const id of ids) open[id] = !!b.open;
      await setSetting('open_positions', open);
      await audit(who, b.id === '*' ? `marked all positions ${b.open ? 'open' : 'closed'}` : `marked ${POSITIONS[b.id].n} as ${b.open ? 'open' : 'closed'}`);
      return done();
    }

    /* ---- Enrollment ---- */
    case 'cap.set': {
      need(me, 'enroll');
      const grade = int(b.grade, { min: 6, max: 7, field: 'Grade' });
      const n = int(b.cap, { min: 0, max: 500, field: 'Cap' });
      const enrolled = (await enrolledCounts())[grade];
      if (n < enrolled) throw new HttpError(400, `The cap can't be below the ${enrolled} students already enrolled.`);
      await setSetting('enroll_caps', { ...(await caps()), [grade]: n });
      await audit(who, `set the ${grade}th grade enrollment cap to ${n}`);
      if ((await seatsOpen(grade)) === 0 && (await list('enroll_apps', { where: { grade, status: 'Lottery pool' } })).length) await raiseAlert(grade);
      return done();
    }
    case 'enroll.decide': {
      need(me, 'enroll');
      const app = await get('enroll_apps', { id: b.id });
      if (!app || !['Pending', 'Waitlisted'].includes(app.status)) throw new HttpError(400, 'This form can no longer be changed.');
      if (b.decision === 'Accepted') {
        if ((await seatsOpen(app.grade)) === 0) throw new HttpError(400, 'This grade is full. Raise the cap or use the lottery.');
        if (await get('students', { roblox_user: app.roblox_user })) throw new HttpError(409, `${app.roblox_user} is already enrolled.`);
        await enrollFromApp(app);
        await update('enroll_apps', { id: app.id }, { status: 'Accepted', waitlist: null, decided_by: who });
        await audit(who, `accepted ${app.roblox_user} (${app.character}) into ${app.grade}th grade`);
        b.sent = await notifyApplicant(app.status === 'Waitlisted' ? 'accepted-waitlist' : 'accepted', app, { note: str(b.note || '', { max: 400, field: 'Note' }), site: siteOf(req), by: who });
        if ((await seatsOpen(app.grade)) === 0 && (await list('enroll_apps', { where: { grade: app.grade, status: 'Lottery pool' } })).length) await raiseAlert(app.grade);
      } else {
        await update('enroll_apps', { id: app.id }, { status: 'Declined', waitlist: null, decided_by: who });
        await audit(who, `declined ${app.roblox_user}'s enrollment form`);
        b.sent = await notifyApplicant('declined', app, { note: str(b.note || '', { max: 400, field: 'Note' }), site: siteOf(req), by: who });
      }
      await renumberWaitlist(app.grade);
      return done({ notice: b.sent?.status });
    }
    case 'lottery.run': {
      need(me, 'enroll');
      const grade = int(b.grade, { min: 6, max: 7, field: 'Grade' });
      const pool = await list('enroll_apps', { where: { grade, status: 'Lottery pool' } });
      if (!pool.length) throw new HttpError(400, 'The lottery pool is empty.');
      const n = Math.min(pool.length, int(b.seats, { min: 1, max: 500, field: 'Seats' }));
      const open = await seatsOpen(grade);
      if (n > open) {
        const c = await caps();
        await setSetting('enroll_caps', { ...c, [grade]: (await enrolledCounts())[grade] + n });
      }
      const order = shuffle(pool);
      const prevWL = await list('enroll_apps', { where: { grade, status: 'Waitlisted' }, order: 'waitlist.asc' });
      let wl = prevWL.length;
      const notices = [];
      for (let i = 0; i < order.length; i++) {
        const app = order[i];
        if (i < n) {
          if (!(await get('students', { roblox_user: app.roblox_user }))) await enrollFromApp(app);
          await update('enroll_apps', { id: app.id }, { status: 'Accepted', via_lottery: true, decided_by: `${who} (lottery)` });
          notices.push(['accepted-lottery', app]);
        } else {
          await update('enroll_apps', { id: app.id }, { status: 'Waitlisted', waitlist: ++wl });
          notices.push(['waitlisted', { ...app, waitlist: wl }]);
        }
      }
      const sent = await notifyMany(notices, { site: siteOf(req), by: who });
      b.delivered = sent.filter(x => x.ok).length; b.total = sent.length;
      await insert('lotteries', { grade, seats: n, drawn: order.map(x => `${x.character} (${x.roblox_user})`), run_by: who });
      await update('alerts', { grade, done: false }, { done: true });
      await audit(who, `ran the ${grade}th grade enrollment lottery: ${n} accepted, ${order.length - n} waitlisted${n > open ? ' (cap raised to fit)' : ''}`);
      return done({ notice: `${b.delivered} of ${b.total} Discord messages delivered` });
    }
    case 'enroll.toggle': {
      need(me, 'enroll');
      const open = !!b.open;
      if (open === (await setting('enroll_open', true))) return done({ notice: `Enrollment is already ${open ? 'open' : 'closed'}.` });
      await setSetting('enroll_open', open);
      await audit(who, `${open ? 'opened' : 'closed'} enrollment`);
      const message = str(b.message || '', { max: 1500, field: 'Message' });
      const notes = [];
      if (b.news) {
        await insert('announcements', { title: `Enrollment is ${open ? 'Open' : 'Closed'}`, body: message || (open ? 'Enrollment for 6th and 7th grade is now open. Fill out the enrollment form under Admissions. If a grade is full, new forms enter a random lottery.' : 'Enrollment is now closed. Thank you to everyone who applied! Forms already submitted will still be reviewed.'), author: who });
        notes.push('posted on the News page');
      }
      if (b.discord) {
        const r = await announceEnrollment(open, { channel: await setting('enroll_channel', ''), message, site: siteOf(req) });
        notes.push(r.ok ? 'posted in Discord' : r.status);
        await insert('reports_sent', { title: `Enrollment · ${open ? 'Opened' : 'Closed'} announcement`, recipient: 'Discord channel', status: r.status, sent_by: who });
      }
      return done({ notice: `Enrollment ${open ? 'opened' : 'closed'}${notes.length ? ' · ' + notes.join(' · ') : ''}` });
    }
    case 'enroll.channel': {
      need(me, 'enroll');
      const ch = str(b.channel || '', { max: 20, field: 'Channel ID' });
      if (ch && !/^\d{15,20}$/.test(ch)) throw new HttpError(400, 'A Discord channel ID is 15 to 20 digits. In Discord, turn on Developer Mode, then right-click the channel and choose Copy Channel ID.');
      await setSetting('enroll_channel', ch);
      await audit(who, ch ? 'set the enrollment announcement channel' : 'removed the enrollment announcement channel');
      return done();
    }
    case 'alert.dismiss': {
      need(me, 'enroll');
      await update('alerts', { id: b.id }, { done: true });
      return done();
    }

    /* ---- Job applications ---- */
    case 'job.decide': {
      need(me, 'apps');
      const app = await get('job_apps', { id: b.id });
      if (!app || app.status !== 'Pending') throw new HttpError(400, 'This application was already decided.');
      const decision = oneOf(b.decision, ['Accepted', 'Denied'], 'Decision');
      await update('job_apps', { id: app.id }, { status: decision, feedback: str(b.feedback, { max: 1000 }) || null, decided_by: who });
      await audit(who, `${decision.toLowerCase()} ${app.rp_name}'s application for ${app.position}`);
      return done();
    }

    /* ---- Owner: Discord role → position map ---- */
    /* ---- Game connection (Owner only) ---- */
    case 'game.test': {
      if (me.rank !== 'owner') throw new HttpError(403, 'Only an Owner can change the game connection.');
      await setSetting('game_test_mode', !!b.on);
      await audit(who, `${b.on ? 'turned on' : 'turned off'} game testing mode (check-ins outside class periods)`);
      return done();
    }
    /* ---- Sample caseload (Owner only) ---- */
    case 'sample.load': {
      if (me.rank !== 'owner') throw new HttpError(403, 'Only an Owner can load sample data.');
      const r = await loadSample();
      if (!r.added) return done({ message: 'The sample students are already loaded.' });
      await audit(who, `loaded the sample caseload (${r.added} fictional students)`);
      return done({ message: `Loaded ${r.added} fictional students.` });
    }
    case 'sample.clear': {
      if (me.rank !== 'owner') throw new HttpError(403, 'Only an Owner can remove sample data.');
      const r = await removeSample();
      await audit(who, `removed the sample caseload (${r.removed} students)`);
      return done({ message: r.removed ? `Removed ${r.removed} sample students and their records.` : 'Removed the sample applications.' });
    }
    case 'roles.set': {
      need(me, 'roles');
      const gm = {};
      for (const [rk, pos] of Object.entries(b.groupMap || {})) {
        const n = int(rk, { min: 1, max: 255, field: 'Group rank' });
        gm[n] = oneOf(pos, Object.keys(RANKS).filter(r => r !== 'visitor'), 'Position');
      }
      await setSetting('group_rank_map', gm);
      // Update everyone's position now, from the group rank saved at their last sign-in.
      let changed = 0;
      for (const u of await list('users')) {
        if (String(u.id).startsWith('dev-')) continue;
        const { rank } = await effectiveRank({ groupRank: u.roblox_user_id ? u.group_rank || 0 : 0, isOwner: ownerIds('OWNER_DISCORD_IDS').includes(String(u.id)), robloxId: u.roblox_user_id });
        const next = rank === 'visitor' && u.rank === 'student' ? 'student' : rank;
        if (next !== u.rank) { await update('users', { id: u.id }, { rank: next, roblox_rank: rank }); changed++; }
      }
      await audit(who, `updated the Roblox group rank table (${changed} position${changed === 1 ? '' : 's'} changed)`);
      return done({ message: `Saved. ${changed} position${changed === 1 ? '' : 's'} updated.` });
    }
  }
  throw new HttpError(404, 'Unknown action');
});
