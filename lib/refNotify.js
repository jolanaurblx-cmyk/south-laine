// Discord messages about referrals, from the Laine SIS bot.
//   Office Referral filed     → administrators review it
//   Guidance Referral filed   → counselors (Student Support and academic advisors) follow up
//   Serious administrative    → the student's teachers and substitutes get a heads-up
//   Office/Guidance resolved  → the staff member who filed it hears the outcome
// Only people with a Discord account connected get messages. Nobody is messaged about a referral they filed themselves.

import { list, setting } from './db.js';
import { sendDM } from './discord.js';
import { scheduleOf } from './courses.js';
import { refType, canAdmin } from './referrals.js';
import { RANKS } from './ranks.js';

const COUNSELORS = ['coord-support', 'advisor', 'senior-advisor'];
const HEADS_UP = ['Behavior Contract', 'Removal from Activities', 'In-School Suspension', 'Suspension'];
const nameOf = u => u.display_name || u.global_name || u.username;
const hasDiscord = u => /^\d{15,20}$/.test(String(u.id));
const foot = '\n-# Laine SIS · Referrals';

async function sendAll(users, make) {
  let sent = 0;
  for (let i = 0; i < users.length; i += 4) {
    const rs = await Promise.all(users.slice(i, i + 4).map(u => sendDM(u.id, make(u), 'referral.txt').catch(() => ({ ok: false }))));
    sent += rs.filter(r => r.ok).length;
  }
  return { sent, tried: users.length };
}
const studentLine = st => `${st.character || st.roblox_user} (${st.roblox_user}, ${st.grade}th grade)`;

// Call after a referral is saved. row = the referral; st = the student; by = the filer's user record (or null).
export async function notifyReferral(row, st, by, site) {
  const t = refType(row.action);
  if (!t) return null;
  const portal = site ? `[SIS Portal](${site}/#portal) → Referrals` : 'the SIS Portal → Referrals';
  const users = (await list('users')).filter(u => hasDiscord(u) && u.id !== by?.id);
  const filer = by ? nameOf(by) : row.created_by || 'A staff member';
  const details = `**Student:** ${studentLine(st)}\n**Reason:** ${row.reason}\n**Filed by:** ${filer}\n**Source:** ${row.source || 'Portal'}`;

  if (t.office) {
    const admins = users.filter(u => canAdmin(u));
    const r = await sendAll(admins, u => `## South Laine Middle School · Office Referral to Review\nHi ${nameOf(u)}! ${filer} sent an Office Referral that needs an administrator to decide the outcome.\n\n${details}\n\nReview it in ${portal}.${foot}`);
    return { ...r, who: 'administrator' };
  }
  if (t.guidance) {
    let team = users.filter(u => COUNSELORS.includes(u.rank));
    if (!team.length) team = users.filter(u => ['principal', 'assoc-director'].includes(u.rank));
    const r = await sendAll(team, u => `## South Laine Middle School · Guidance Referral\nHi ${nameOf(u)}! ${filer} referred a student to the guidance team. Please check in with them.\n\n${details}\n\nRecord your follow-up in ${portal}.${foot}`);
    return { ...r, who: 'counselor' };
  }
  if (HEADS_UP.includes(t.id)) {
    const [tch, sub] = await Promise.all([setting('course_teachers', {}), setting('course_subs', {})]);
    const courses = [...new Set(scheduleOf(st))];
    const ids = new Set(courses.flatMap(c => [tch[c], sub[c]]).filter(Boolean));
    const teachers = users.filter(u => ids.has(u.id));
    const theirs = u => courses.filter(c => tch[c] === u.id || sub[c] === u.id).join(', ');
    const r = await sendAll(teachers, u => `## South Laine Middle School · ${t.n}\nHi ${nameOf(u)}! For your awareness: a student in your class received ${/^[AEIOU]/.test(t.n) ? 'an' : 'a'} **${t.n}**.\n\n${details}\n**Your class:** ${theirs(u)}\n\nSee the student's record in ${portal}.${foot}`);
    return { ...r, who: 'teacher' };
  }
  return null;
}

// Call after an Office or Guidance Referral is resolved: tell the staff member who filed it.
export async function notifyResolved(ref, st, outcome, note, resolver, site) {
  const users = await list('users');
  const filer = users.find(u => hasDiscord(u) && u.id !== resolver?.id && (nameOf(u) === ref.created_by || u.username === ref.created_by));
  if (!filer) return null;
  const t = refType(ref.action);
  const shown = t?.guidance ? outcome : outcome === 'No further action' ? 'No further action' : refType(outcome)?.n || outcome;
  const r = await sendDM(filer.id, `## South Laine Middle School · ${ref.action} Resolved\nHi ${nameOf(filer)}! The ${t?.guidance ? 'guidance team followed up on' : 'office decided on'} the ${ref.action} you filed.\n\n**Student:** ${studentLine(st)}\n**Your reason:** ${ref.reason}\n**Outcome:** ${shown}${note ? `\n**Note:** ${note}` : ''}\n**Resolved by:** ${resolver ? nameOf(resolver) : 'Administration'} (${RANKS[resolver?.rank]?.n || 'staff'})${site ? `\n\nSee it in the [SIS Portal](${site}/#portal) → Referrals.` : ''}${foot}`, 'referral.txt').catch(() => ({ ok: false }));
  return { sent: r.ok ? 1 : 0, tried: 1 };
}

export const sentLine = n => (!n || !n.tried ? '' : ` Discord: notified ${n.sent} of ${n.tried} ${n.who || 'staff member'}${n.tried === 1 ? '' : 's'}.`);
