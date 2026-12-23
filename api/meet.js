// Scheduled meetings between staff and students, or among staff.
//   GET  /api/meet?a=list                        my meetings (+ the people I can invite, for staff)
//   POST /api/meet?a=add     { title, date, time, minutes, place, notes, people: [keys] }   staff only
//   POST /api/meet?a=edit    { id, ...same }                                                 organizer or leaders
//   POST /api/meet?a=cancel  { id }                                                          organizer or leaders
//   POST /api/meet?a=rsvp    { id, answer: 'Accepted' | 'Declined' }                         invitees
// People are 'u:<Discord ID>' for portal users and 's:<student id>' for students without a portal account.

import { json, query, readBody, handler, checkOrigin, HttpError, str, oneOf, int } from '../lib/http.js';
import { list, get, insert, update, remove, audit } from '../lib/db.js';
import { requireUser } from '../lib/session.js';
import { isStaffRank, RANKS } from '../lib/ranks.js';
import { sendDM } from '../lib/discord.js';
import { centralToUtc, centralLabel } from '../lib/bell.js';

const nameOf = u => u.display_name || u.global_name || u.username;
const isLeader = u => ['principal', 'district-exec', 'owner'].includes(u.rank);
const PLACES = ['In-game: Main Office', 'In-game: Advising Office', 'In-game: Classroom', 'In-game: Conference Room', 'Discord voice call', 'Other'];
const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;
const FOOT = '\n-# Laine SIS · Reply or RSVP in the SIS Portal under Meetings.';

async function setupGuard(fn) {
  try { return await fn(); } catch (e) {
    if (/appointment|PGRST205|42P01|does not exist|schema cache/i.test(String(e.message || e))) throw new HttpError(503, 'Meetings are not set up yet: run supabase/meetings.sql in the Supabase SQL Editor.');
    throw e;
  }
}

// Everyone who can be invited: portal users with a role, plus enrolled students without a portal account.
async function directory() {
  const [users, students] = await Promise.all([list('users'), list('students')]);
  const people = users.filter(u => u.rank && u.rank !== 'visitor').map(u => ({ key: `u:${u.id}`, name: nameOf(u), role: RANKS[u.rank]?.n || u.rank, staff: isStaffRank(u.rank), dm: u.id }));
  const withAccount = new Set(users.map(u => u.id));
  for (const s of students) {
    if (s.discord_id && withAccount.has(s.discord_id)) {
      const p = people.find(x => x.key === `u:${s.discord_id}`);
      if (p) { p.role = `Student · ${s.grade}th grade`; if (s.character) p.name = `${s.character} (${s.roblox_user})`; }
      continue;
    }
    people.push({ key: `s:${s.id}`, name: s.character ? `${s.character} (${s.roblox_user})` : s.roblox_user, role: `Student · ${s.grade}th grade`, staff: false, dm: s.discord_id || null });
  }
  return people.sort((a, b) => (b.staff - a.staff) || a.name.localeCompare(b.name));
}

async function myKeys(me) {
  const keys = [`u:${me.id}`];
  const st = await get('students', { discord_id: me.id });
  if (st) keys.push(`s:${st.id}`);
  return keys;
}

const invite = (m, who, kind) => {
  const when = centralLabel(m.starts_at);
  const head = { new: 'Meeting Invitation', moved: 'Meeting Rescheduled', cancelled: 'Meeting Cancelled' }[kind];
  return `## South Laine · ${head}\n**${m.title}**\n${kind === 'cancelled' ? `This meeting was cancelled by ${who}.` : `${who} ${kind === 'moved' ? 'changed the time or place of' : 'invited you to'} a meeting.`}\n\n**When:** ${when} (${m.minutes} minutes)\n**Where:** ${m.place}${m.notes && kind !== 'cancelled' ? `\n**Notes:** ${m.notes}` : ''}` + FOOT;
};

async function notify(rows, m, who, kind) {
  for (let i = 0; i < rows.length; i += 4) {
    await Promise.all(rows.slice(i, i + 4).map(async p => {
      const r = p.dm ? await sendDM(p.dm, invite(m, who, kind), 'meeting.txt').catch(() => ({ status: 'Not sent: could not reach Discord' })) : { status: 'Not sent: no Discord account on file' };
      await update('appointment_people', { id: p.id }, { notice: r.status }).catch(() => {});
    }));
  }
}

function fields(b) {
  const title = str(b.title, { min: 2, max: 80, field: 'Title' });
  const date = str(b.date, { min: 10, max: 10, field: 'Date' }), time = str(b.time, { min: 5, max: 5, field: 'Time' });
  if (!DATE.test(date) || !TIME.test(time)) throw new HttpError(400, 'Pick a date and a time.');
  const starts_at = centralToUtc(date, time);
  if (Date.parse(starts_at) < Date.now() - 5 * 60 * 1000) throw new HttpError(400, 'That time has already passed.');
  return {
    title, starts_at, minutes: int(b.minutes, { min: 5, max: 240, field: 'Length' }),
    place: oneOf(b.place, PLACES, 'Place') === 'Other' ? str(b.placeOther, { min: 2, max: 80, field: 'Place' }) : b.place,
    notes: str(b.notes || '', { max: 500, field: 'Notes' }) || null,
  };
}

async function load(id) {
  const m = await get('appointments', { id });
  if (!m) throw new HttpError(404, 'Meeting not found.');
  return m;
}

export default handler(async (req, res) => {
  const { a } = query(req);
  const me = await requireUser(req);
  const who = nameOf(me), staff = isStaffRank(me.rank);

  if (req.method === 'GET') {
    if (a !== 'list') throw new HttpError(400, 'Unknown request.');
    return setupGuard(async () => {
      const keys = await myKeys(me);
      const mineAsGuest = await list('appointment_people', { where: { person: keys } });
      const organized = await list('appointments', { where: { organizer_id: me.id } });
      const ids = [...new Set([...mineAsGuest.map(p => p.appointment_id), ...organized.map(m => m.id)])];
      const meetings = ids.length ? await list('appointments', { where: { id: ids }, order: 'starts_at.asc' }) : [];
      const people = meetings.length ? await list('appointment_people', { where: { appointment_id: meetings.map(m => m.id) } }) : [];
      return json(res, 200, {
        keys, canSchedule: staff, places: PLACES,
        meetings: meetings.map(m => ({ ...m, people: people.filter(p => String(p.appointment_id) === String(m.id)).map(p => ({ person: p.person, name: p.name, role: p.role, rsvp: p.rsvp, notice: p.notice })) })),
        directory: staff ? (await directory()).map(({ dm, ...p }) => ({ ...p, discord: !!dm })) : [],
      });
    });
  }

  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  checkOrigin(req);
  const b = await readBody(req);
  const done = (extra = {}) => json(res, 200, { ok: true, ...extra });

  return setupGuard(async () => {
    switch (a) {
      case 'add':
      case 'edit': {
        if (!staff) throw new HttpError(403, 'Only staff can schedule meetings. Students can request advising under Academic Advising.');
        const f = fields(b);
        const dir = await directory();
        const picked = [...new Set((Array.isArray(b.people) ? b.people : []).map(String))].filter(k => k !== `u:${me.id}`);
        if (!picked.length) throw new HttpError(400, 'Invite at least one person.');
        if (picked.length > 30) throw new HttpError(400, 'You can invite up to 30 people.');
        const people = picked.map(k => dir.find(p => p.key === k));
        if (people.some(p => !p)) throw new HttpError(400, 'Someone on the list could not be found.');
        if (a === 'add') {
          const m = await insert('appointments', { ...f, organizer_id: me.id, organizer_name: who });
          const rows = [];
          for (const p of people) {
            const row = { id: `${m.id}|${p.key}`, appointment_id: m.id, person: p.key, name: p.name, role: p.role, rsvp: 'Pending' };
            await insert('appointment_people', row);
            rows.push({ ...row, dm: p.dm });
          }
          await notify(rows, m, who, 'new');
          await audit(who, `scheduled "${f.title}" with ${people.length} ${people.length === 1 ? 'person' : 'people'}`);
          const sent = (await list('appointment_people', { where: { appointment_id: m.id } })).filter(r => r.notice === 'Delivered').length;
          return done({ notice: `Meeting scheduled · ${sent} of ${people.length} Discord invitations delivered` });
        }
        const m = await load(b.id);
        if (m.organizer_id !== me.id && !isLeader(me)) throw new HttpError(403, 'Only the person who scheduled this meeting can change it.');
        if (m.status === 'Cancelled') throw new HttpError(400, 'This meeting was cancelled.');
        await update('appointments', { id: m.id }, f);
        const existing = await list('appointment_people', { where: { appointment_id: m.id } });
        const keep = new Set(picked);
        for (const r of existing) if (!keep.has(r.person)) await remove('appointment_people', { id: r.id });
        const moved = f.starts_at !== new Date(m.starts_at).toISOString() || f.place !== m.place || f.minutes !== m.minutes;
        const toTell = [];
        for (const p of people) {
          const old = existing.find(r => r.person === p.key);
          if (!old) { const row = { id: `${m.id}|${p.key}`, appointment_id: m.id, person: p.key, name: p.name, role: p.role, rsvp: 'Pending' }; await insert('appointment_people', row); toTell.push({ ...row, dm: p.dm, kind: 'new' }); }
          else if (moved) { await update('appointment_people', { id: old.id }, { rsvp: 'Pending' }); toTell.push({ ...old, dm: p.dm, kind: 'moved' }); }
        }
        const nm = { ...m, ...f };
        await notify(toTell.filter(x => x.kind === 'new'), nm, who, 'new');
        await notify(toTell.filter(x => x.kind === 'moved'), nm, who, 'moved');
        await audit(who, `updated the meeting "${f.title}"`);
        return done({ notice: toTell.length ? `Meeting updated · ${toTell.length} ${toTell.length === 1 ? 'person' : 'people'} notified` : 'Meeting updated' });
      }
      case 'cancel': {
        const m = await load(b.id);
        if (m.organizer_id !== me.id && !isLeader(me)) throw new HttpError(403, 'Only the person who scheduled this meeting can cancel it.');
        if (m.status === 'Cancelled') return done({ notice: 'Already cancelled.' });
        await update('appointments', { id: m.id }, { status: 'Cancelled' });
        const dir = await directory();
        const rows = (await list('appointment_people', { where: { appointment_id: m.id } })).filter(r => r.rsvp !== 'Declined').map(r => ({ ...r, dm: dir.find(p => p.key === r.person)?.dm }));
        await notify(rows, m, who, 'cancelled');
        await audit(who, `cancelled the meeting "${m.title}"`);
        return done({ notice: `Meeting cancelled · ${rows.length} ${rows.length === 1 ? 'person' : 'people'} notified` });
      }
      case 'rsvp': {
        const m = await load(b.id);
        const answer = oneOf(b.answer, ['Accepted', 'Declined'], 'Answer');
        const keys = await myKeys(me);
        const row = (await list('appointment_people', { where: { appointment_id: m.id } })).find(r => keys.includes(r.person));
        if (!row) throw new HttpError(403, "You aren't invited to this meeting.");
        if (m.status === 'Cancelled') throw new HttpError(400, 'This meeting was cancelled.');
        await update('appointment_people', { id: row.id }, { rsvp: answer });
        if (answer === 'Declined') {
          const org = await get('users', { id: m.organizer_id });
          if (org) await sendDM(org.id, `## South Laine · Meeting Declined\n**${row.name}** can't make **${m.title}** (${centralLabel(m.starts_at)}).` + FOOT, 'meeting.txt').catch(() => {});
        }
        return done({ notice: answer === 'Accepted' ? "You're going." : 'Declined. The organizer was told.' });
      }
    }
    throw new HttpError(400, 'Unknown request.');
  });
});
