// Staff tools. GET /api/staff?a=bootstrap returns everything this staff member may see.
// POST /api/staff?a=<action> performs one action after checking the member's position.

import { cleanPrograms, appPrograms, programNames } from '../lib/programs.js';
import { json, query, readBody, handler, checkOrigin, HttpError, str, oneOf, int } from '../lib/http.js';
import { list, get, insert, update, upsert, remove, setting, setSetting, audit } from '../lib/db.js';
import { requireUser } from '../lib/session.js';
import { may, isStaffRank, hasFullAccess, POSITIONS, RANKS } from '../lib/ranks.js';
import { caps, enrolledCounts, seatsOpen, raiseAlert, renumberWaitlist, enrollFromApp, shuffle } from '../lib/enroll.js';
import { groupRoles, groupId, groupRankOf, effectiveRank, ownerIds, robloxUserLookup, recomputeAll, groupMapNow, syncGroupRanks, autoSyncGroupRanks } from '../lib/roblox.js';
import { sendDM } from '../lib/discord.js';
import { CERTS } from '../lib/certs.js';
import { loadSample, removeSample, sampleCount } from '../lib/sample.js';
import { notifyApplicant, notifyMany, announceEnrollment, siteOf } from '../lib/notify.js';
import { postCareers } from '../lib/careers.js';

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
    // Keep positions in step with the Roblox group: re-check if the last re-check was over 10 minutes ago.
    const auto = await autoSyncGroupRanks().catch(() => null);
    const out = { tools: Object.fromEntries(['announce', 'events', 'positions', 'enroll', 'apps', 'staff', 'faculty', 'log', 'roles'].map(t => [t, may(me, t)])) };
    if (may(me, 'enroll')) {
      [out.enroll, out.lotteries, out.alerts, out.students] = await Promise.all([
        list('enroll_apps', { order: 'created_at.desc' }), list('lotteries', { order: 'created_at.desc' }),
        list('alerts', { where: { done: false } }), list('students', { order: 'enrolled_at.desc' }),
      ]);
      const ep = await setting('enroll_programs', {});
      out.enroll = out.enroll.map(x => ({ ...x, programs: ep[x.id] || [] }));
      out.enrollOpen = await setting('enroll_open', true);
      out.enrollChannel = await setting('enroll_channel', '');
      out.enrollNotes = (await list('reports_sent', { order: 'created_at.desc', limit: 300 })).filter(x => String(x.title).startsWith('Enrollment')).slice(0, 60);
    }
    if (may(me, 'positions')) { out.careersChannel = await setting('careers_channel', ''); out.careersAuto = await setting('careers_auto', true); }
    if (may(me, 'staff') || may(me, 'faculty')) out.faculty = await setting('faculty', {});
    if (may(me, 'apps')) out.apps = await list('job_apps', { order: 'created_at.desc' });
    if (may(me, 'log')) out.log = await list('audit_log', { order: 'created_at.desc', limit: 200 });
    if (may(me, 'roles')) {
      out.groupMap = await groupMapNow();
      out.cloudKey = !!process.env.ROBLOX_API_KEY;
      if (auto) out.groupListed = auto.listed;
      out.groupLastSync = await setting('group_last_sync', null);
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
    if (auto && (auto.changed || auto.added)) out.resync = true;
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

    /* ---- Staff certifications (shown in the Staff Directory) ---- */
    case 'certs.set': {
      need(me, 'staff');
      const id = str(b.id, { min: 1, max: 40, field: 'Staff member' });
      const u = await get('users', { id });
      if (!u || !isStaffRank(u.rank)) throw new HttpError(404, 'That staff member was not found.');
      const picked = [...new Set((Array.isArray(b.certs) ? b.certs : []).map(String))];
      for (const c of picked) if (!CERTS[c]) throw new HttpError(400, 'One of those certifications is not on the list.');
      const all = await setting('staff_certs', {});
      const before = all[id] || [];
      if (picked.length) all[id] = Object.keys(CERTS).filter(c => picked.includes(c)); else delete all[id];
      await setSetting('staff_certs', all);
      const name = u.display_name || u.global_name || u.username;
      const added = picked.filter(c => !before.includes(c)).map(c => CERTS[c]), removed = before.filter(c => !picked.includes(c)).map(c => CERTS[c] || c);
      await audit(who, `updated ${name}'s certifications${added.length ? ` (added: ${added.join(', ')})` : ''}${removed.length ? ` (removed: ${removed.join(', ')})` : ''}`);
      return done({ message: `Saved ${name}'s certifications.` });
    }

    /* ---- Faculty added by the Executive Director ---- */
    case 'faculty.add': {
      need(me, 'faculty');
      const allowed = Object.keys(POSITIONS);
      const position = oneOf(b.position, allowed, 'Position');
      const rb = await robloxUserLookup(str(b.user, { min: 1, max: 40, field: 'Roblox username' }));
      if (!rb) throw new HttpError(404, 'No Roblox account with that username was found. Check the spelling and try again.');
      // Owners can't be changed here, and only an Owner can change an Executive Director.
      const acct0 = await get('users', { roblox_user_id: rb.id });
      const now = await effectiveRank({ groupRank: (await groupRankOf(rb.id)) ?? acct0?.group_rank ?? 0, isOwner: ownerIds('OWNER_DISCORD_IDS').includes(String(acct0?.id)), robloxId: rb.id });
      if (now.rank === 'owner' || acct0?.rank === 'owner') throw new HttpError(400, `${rb.name} is an Owner, so their position can't be changed here.`);
      const faculty = await setting('faculty', {});
      faculty[rb.id] = { position, name: rb.name, added_by: who, at: new Date().toISOString() };
      await setSetting('faculty', faculty);
      // Their portal account: the one that already has this Roblox account, or a new one ready for their first Roblox sign-in.
      const acct = await get('users', { roblox_user_id: rb.id });
      if (acct) await update('users', { id: acct.id }, { rank: position, roblox_rank: 'faculty' });
      else await upsert('users', { id: `rbx:${rb.id}`, username: rb.name, global_name: rb.displayName, avatar: null, rank: position, group_rank: 0, roblox_rank: 'faculty', roblox_user_id: rb.id, roblox_username: rb.name, roblox_id: rb.id });
      const id = acct?.id || `rbx:${rb.id}`;
      await audit(who, `added ${rb.name} to the faculty as ${POSITIONS[position].n}`);
      let dm = '';
      if (/^\d{15,20}$/.test(id)) {
        const r = await sendDM(id, `## South Laine Middle School · Welcome to the Faculty\nHi ${rb.displayName}! ${who} added you to the South Laine faculty.\n\n**Position:** ${POSITIONS[position].n}\n**Sign in:** [SIS Portal](${siteOf(req)}/#portal) with your Roblox account\n-# Laine ISD · Inspiring Tomorrow's Leaders`, 'welcome.txt').catch(() => ({ status: 'Not sent' }));
        dm = ` Discord: ${r.status}.`;
      }
      return done({ message: `${rb.name} is now ${POSITIONS[position].n}.${acct ? '' : ' They get it when they sign in with Roblox.'}${dm}` });
    }
    case 'faculty.remove': {
      need(me, 'faculty');
      const rid = String(b.id || '');
      const faculty = await setting('faculty', {});
      const f = faculty[rid];
      if (!f) throw new HttpError(404, 'That person is not on the added faculty list.');
      delete faculty[rid];
      await setSetting('faculty', faculty);
      const acct = await get('users', { roblox_user_id: rid });
      if (acct) {
        if (String(acct.id).startsWith('rbx:') && !acct.last_login) await remove('users', { id: acct.id });
        else {
          const { rank, robloxRank } = await effectiveRank({ groupRank: acct.group_rank || 0, isOwner: ownerIds('OWNER_DISCORD_IDS').includes(String(acct.id)), robloxId: rid });
          await update('users', { id: acct.id }, { rank: rank === 'visitor' && (await get('students', { discord_id: acct.id })) ? 'student' : rank, roblox_rank: robloxRank });
        }
      }
      await audit(who, `removed ${f.name}'s added faculty position (${POSITIONS[f.position]?.n || f.position})`);
      return done({ message: `Removed. ${f.name}'s position now comes from their group rank.` });
    }

    /* ---- Open positions ---- */
    case 'pos.set': {
      need(me, 'positions');
      const open = await setting('open_positions', {});
      const was = { ...open };
      const ids = b.id === '*' ? Object.keys(POSITIONS) : [oneOf(b.id, Object.keys(POSITIONS), 'Position')];
      for (const id of ids) open[id] = !!b.open;
      const newly = ids.filter(id => b.open && !was[id]);
      await setSetting('open_positions', open);
      await audit(who, b.id === '*' ? `marked all positions ${b.open ? 'open' : 'closed'}` : `marked ${POSITIONS[b.id].n} as ${b.open ? 'open' : 'closed'}`);
      // Announce newly opened positions in #careers (one post, leading with the position if only one opened).
      const ch = await setting('careers_channel', '');
      if (newly.length && ch && await setting('careers_auto', true)) {
        const r = await postCareers(ch, Object.keys(open).filter(k => open[k]), { highlight: newly.length === 1 ? newly[0] : null });
        await insert('reports_sent', { title: `Careers · ${newly.length === 1 ? POSITIONS[newly[0]].n + ' opened' : 'Positions opened'}`, recipient: '#careers', status: r.status, sent_by: who });
        return done({ notice: `${newly.length === 1 ? POSITIONS[newly[0]].n + ' is' : 'Positions are'} now open · ${r.ok ? 'posted in #careers' : r.status}` });
      }
      return done();
    }
    case 'careers.set': {
      need(me, 'positions');
      const ch = str(b.channel || '', { max: 20, field: 'Channel ID' });
      if (ch && !/^\d{15,20}$/.test(ch)) throw new HttpError(400, 'A Discord channel ID is 15 to 20 digits. In Discord, turn on Developer Mode, then right-click #careers and choose Copy Channel ID.');
      await setSetting('careers_channel', ch);
      await setSetting('careers_auto', !!b.auto);
      await audit(who, ch ? 'updated the #careers announcement settings' : 'removed the #careers channel');
      return done({ notice: ch ? 'Careers channel saved.' : 'Careers channel removed.' });
    }
    case 'careers.post': {
      need(me, 'positions');
      const open = await setting('open_positions', {});
      const note = str(b.note || '', { max: 500, field: 'Note' });
      const r = await postCareers(await setting('careers_channel', ''), Object.keys(open).filter(k => open[k]), { note });
      await insert('reports_sent', { title: 'Careers · Open positions', recipient: '#careers', status: r.status, sent_by: who });
      if (!r.ok) throw new HttpError(400, r.status);
      return done({ notice: 'Open positions posted in #careers.' });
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
        const placed = Array.isArray(b.programs) ? cleanPrograms(b.programs) : await appPrograms(app.id);
        await enrollFromApp(app, placed);
        app.placed = placed;
        await update('enroll_apps', { id: app.id }, { status: 'Accepted', waitlist: null, decided_by: who });
        await audit(who, `accepted ${app.roblox_user} (${app.character}) into ${app.grade}th grade${placed.length ? ` (${programNames(placed).join(', ')})` : ''}`);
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
    // Send yourself a test message, to check that the Laine SIS bot can reach you.
    case 'dm.test': {
      if (!/^\d{15,20}$/.test(String(me.id))) throw new HttpError(400, "Your account isn't connected to Discord yet. Use Connect Discord on the Overview page, then try again.");
      const r = await sendDM(me.id, `## South Laine Middle School · Test Message\nHi ${who}! This is a test from the Laine SIS bot. You'll get referrals to review, grade notices and other school messages here.\n-# Laine SIS`, 'test.txt');
      return done({ message: r.ok ? 'Sent! Check your Discord direct messages.' : `${r.status}.`, delivered: r.ok });
    }
    case 'game.test': {
      if (!hasFullAccess(me.rank)) throw new HttpError(403, 'Only an Owner or the Executive Director can change the game connection.');
      await setSetting('game_test_mode', !!b.on);
      await audit(who, `${b.on ? 'turned on' : 'turned off'} game testing mode (check-ins outside class periods)`);
      return done();
    }
    /* ---- Sample caseload (Owner only) ---- */
    case 'sample.load': {
      if (!hasFullAccess(me.rank)) throw new HttpError(403, 'Only an Owner or the Executive Director can load sample data.');
      const r = await loadSample();
      if (!r.added) return done({ message: 'The sample students are already loaded.' });
      await audit(who, `loaded the sample caseload (${r.added} fictional students)`);
      return done({ message: `Loaded ${r.added} fictional students.` });
    }
    case 'sample.clear': {
      if (!hasFullAccess(me.rank)) throw new HttpError(403, 'Only an Owner or the Executive Director can remove sample data.');
      const r = await removeSample();
      await audit(who, `removed the sample caseload (${r.removed} students)`);
      return done({ message: r.removed ? `Removed ${r.removed} sample students and their records.` : 'Removed the sample applications.' });
    }
    case 'roles.sync': {
      need(me, 'roles');
      const r = await syncGroupRanks();
      await audit(who, `re-checked everyone's Roblox group rank (${r.checked} checked, ${r.changed} position${r.changed === 1 ? '' : 's'} changed, ${r.added} staff added)`);
      return done({ message: `Re-checked ${r.checked} ${r.checked === 1 ? 'person' : 'people'}. ${r.changed} position${r.changed === 1 ? '' : 's'} changed${r.added ? `, ${r.added} staff member${r.added === 1 ? '' : 's'} added` : ''}.${r.unreached ? ` Roblox didn't answer for ${r.unreached} check${r.unreached === 1 ? '' : 's'}; try again in a minute.` : ''}${r.listed ? '' : ' Staff who have never signed in can\'t be found until ROBLOX_API_KEY is added (see Group Ranks).'}` });
    }
    case 'roles.set': {
      need(me, 'roles');
      const gm = {};
      for (const [rk, pos] of Object.entries(b.groupMap || {})) {
        const n = int(rk, { min: 1, max: 255, field: 'Group rank' });
        gm[n] = oneOf(pos, Object.keys(RANKS).filter(r => r !== 'visitor' && r !== 'nurse' && (r !== 'owner' || me.rank === 'owner')), 'Position');
      }
      await setSetting('group_rank_map', gm);
      // Update everyone's position now, from the group rank saved at their last sign-in.
      await setSetting('group_map_version', 2);
      const changed = await recomputeAll();
      await audit(who, `updated the Roblox group rank table (${changed} position${changed === 1 ? '' : 's'} changed)`);
      return done({ message: `Saved. ${changed} position${changed === 1 ? '' : 's'} updated.` });
    }
  }
  throw new HttpError(404, 'Unknown action');
});
