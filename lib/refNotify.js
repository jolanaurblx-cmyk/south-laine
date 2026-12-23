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

// Message everyone in the group who has Discord connected. Reports who got it, who didn't and why.
async function sendAll(group, make, by, who) {
  const self = !!by && group.some(u => u.id === by.id);
  const others = group.filter(u => u.id !== by?.id);
  const reach = others.filter(hasDiscord), noDiscord = others.filter(u => !hasDiscord(u)).map(nameOf);
  const sent = [], failed = [];
  for (let i = 0; i < reach.length; i += 4) {
    const batch = reach.slice(i, i + 4);
    const rs = await Promise.all(batch.map(u => sendDM(u.id, make(u), 'referral.txt').catch(() => ({ ok: false, status: 'Not sent: Discord did not answer' }))));
    rs.forEach((r, k) => (r.ok ? sent : failed).push(r.ok ? nameOf(batch[k]) : { name: nameOf(batch[k]), status: r.status }));
  }
  return { who, sent, failed, noDiscord, self };
}
const studentLine = st => `${st.character || st.roblox_user} (${st.roblox_user}, ${st.grade}th grade)`;

// Call after a referral is saved. row = the referral; st = the student; by = the filer's user record (or null).
export async function notifyReferral(row, st, by, site) {
  const t = refType(row.action);
  if (!t) return null;
  const portal = site ? `[SIS Portal](${site}/#portal) → Referrals` : 'the SIS Portal → Referrals';
  const users = (await list('users')).filter(u => !String(u.id).startsWith('dev-') || u.id === by?.id);
  const filer = by ? nameOf(by) : row.created_by || 'A staff member';
  const details = `**Student:** ${studentLine(st)}\n**Reason:** ${row.reason}\n**Filed by:** ${filer}\n**Source:** ${row.source || 'Portal'}`;

  if (t.office) {
    const admins = users.filter(u => canAdmin(u));
    return sendAll(admins, u => `## South Laine Middle School · Office Referral to Review\nHi ${nameOf(u)}! ${filer} sent an Office Referral that needs an administrator to decide the outcome.\n\n${details}\n\nReview it in ${portal}.${foot}`, by, 'administrator');
  }
  if (t.guidance) {
    let team = users.filter(u => COUNSELORS.includes(u.rank));
    if (!team.some(u => u.id !== by?.id)) team = users.filter(u => COUNSELORS.includes(u.rank) || ['principal', 'district-exec', 'assoc-director'].includes(u.rank));
    return sendAll(team, u => `## South Laine Middle School · Guidance Referral\nHi ${nameOf(u)}! ${filer} referred a student to the guidance team. Please check in with them.\n\n${details}\n\nRecord your follow-up in ${portal}.${foot}`, by, 'counselor');
  }
  if (HEADS_UP.includes(t.id)) {
    const [tch, sub] = await Promise.all([setting('course_teachers', {}), setting('course_subs', {})]);
    const courses = [...new Set(scheduleOf(st))];
    const ids = new Set(courses.flatMap(c => [tch[c], sub[c]]).filter(Boolean));
    const teachers = users.filter(u => ids.has(u.id));
    const theirs = u => courses.filter(c => tch[c] === u.id || sub[c] === u.id).join(', ');
    return sendAll(teachers, u => `## South Laine Middle School · ${t.n}\nHi ${nameOf(u)}! For your awareness: a student in your class received ${/^[AEIOU]/.test(t.n) ? 'an' : 'a'} **${t.n}**.\n\n${details}\n**Your class:** ${theirs(u)}\n\nSee the student's record in ${portal}.${foot}`, by, 'teacher');
  }
  return null;
}

// Call after an Office or Guidance Referral is resolved: tell the staff member who filed it.
export async function notifyResolved(ref, st, outcome, note, resolver, site) {
  const users = await list('users');
  const filer = users.find(u => u.id !== resolver?.id && (nameOf(u) === ref.created_by || u.username === ref.created_by));
  if (!filer) return null;
  if (!hasDiscord(filer)) return { filer: nameOf(filer), ok: false, status: "hasn't connected Discord" };
  const t = refType(ref.action);
  const shown = t?.guidance ? outcome : outcome === 'No further action' ? 'No further action' : refType(outcome)?.n || outcome;
  const r = await sendDM(filer.id, `## South Laine Middle School · ${ref.action} Resolved\nHi ${nameOf(filer)}! The ${t?.guidance ? 'guidance team followed up on' : 'office decided on'} the ${ref.action} you filed.\n\n**Student:** ${studentLine(st)}\n**Your reason:** ${ref.reason}\n**Outcome:** ${shown}${note ? `\n**Note:** ${note}` : ''}\n**Resolved by:** ${resolver ? nameOf(resolver) : 'Administration'} (${RANKS[resolver?.rank]?.n || 'staff'})${site ? `\n\nSee it in the [SIS Portal](${site}/#portal) → Referrals.` : ''}${foot}`, 'referral.txt').catch(() => ({ ok: false }));
  return { filer: nameOf(filer), ok: !!r.ok, status: r.status };
}

const list_ = a => (a.length <= 2 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const why = s => String(s || '').replace(/^Not (sent|delivered): /, '').replace(/\.$/, '');
// A plain-language summary of who was messaged on Discord, for the confirmation on screen.
export function sentLine(n) {
  if (!n) return '';
  const out = [];
  if (n.sent.length) out.push(`Discord message sent to ${list_(n.sent)}.`);
  if (n.failed.length) {
    const same = n.failed.every(f => f.status === n.failed[0].status);
    out.push(same ? `Couldn't message ${list_(n.failed.map(f => f.name))}: ${why(n.failed[0].status)}.` : n.failed.map(f => `Couldn't message ${f.name}: ${why(f.status)}.`).join(' '));
  }
  if (n.noDiscord.length) out.push(`${list_(n.noDiscord)} ${n.noDiscord.length === 1 ? "hasn't" : "haven't"} connected Discord, so ${n.noDiscord.length === 1 ? 'they' : 'they'} weren't messaged.`);
  if (!n.sent.length && !n.failed.length && !n.noDiscord.length) out.push(`There's no ${n.self ? 'other ' : ''}${n.who} to message on Discord.`);
  if (n.self) out.push(`You filed it, so you don't get a message yourself.`);
  return ' ' + out.join(' ');
}
export function resolvedLine(t) {
  if (!t) return '';
  return t.ok ? ` ${t.filer} was told on Discord.` : ` ${t.filer} wasn't told on Discord: ${why(t.status)}.`;
}
