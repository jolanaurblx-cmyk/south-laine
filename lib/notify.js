// Enrollment notifications sent as Discord DMs from the Laine SIS bot.
// Every message is recorded in reports_sent (shown in Enrollment → Notifications and in Reports).

import { insert } from './db.js';
import { sendDM, sendChannel } from './discord.js';
import { groupId } from './roblox.js';
import { programNames, appPrograms } from './programs.js';

const HEAD = t => `## South Laine Middle School · ${t}\n`;
const HOURS = 'Monday through Thursday, 4:00–5:40 PM Central';
const FOOT = '\n-# Laine ISD · Inspiring Tomorrow\'s Leaders. Questions? Open a ticket in the Laine ISD Discord.';

export function siteOf(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return host ? `https://${host}` : '';
}

export function enrollMessage(kind, app, { note = '', site = '', programs = [] } = {}) {
  const name = app.character || app.roblox_user, g = `${app.grade}th grade`;
  const noteLine = note ? `\n**Note from the enrollment office:** ${note}\n` : '';
  const portal = site ? `[the SIS Portal](${site}/#portal)` : 'the SIS Portal';
  const learn = site ? `[Laine Learn](${site}/learn)` : 'Laine Learn';
  const progs = programNames(programs);
  const progLine = progs.length ? `**Academic program${progs.length > 1 ? 's' : ''}:** ${progs.join(', ')}\n` : '';
  switch (kind) {
    case 'received':
      return HEAD('Enrollment Form Received') + `Hi ${name}! We received your enrollment form for **${g}**.${progs.length ? ` You asked about the **${progs.join(', ')}** program${progs.length > 1 ? 's' : ''}.` : ''} The enrollment office will review it, and you'll get a message here when there's a decision.\n\nYou can check your status anytime under **My Applications** in ${portal}.` + FOOT;
    case 'lottery':
      return HEAD('Enrollment Lottery') + `Hi ${name}! **${g} is full right now**, so your enrollment form has entered the **enrollment lottery**. When the lottery is run, seats are drawn at random. Everyone not drawn goes on a numbered waitlist.\n\nWe'll message you here with your result.` + FOOT;
    case 'accepted':
    case 'accepted-lottery':
    case 'accepted-waitlist':
      return HEAD('Welcome to South Laine!') + `Congratulations, ${name}! 🎉 You've been **accepted into ${g}**${kind === 'accepted-lottery' ? ' through the enrollment lottery' : kind === 'accepted-waitlist' ? ' from the waitlist' : ''}.\n${progLine}${noteLine}
**Next steps**
- Join the [South Laine MS Roblox group](https://www.roblox.com/communities/${groupId()})
- Sign in to ${portal} with your Roblox account (${app.roblox_user}) to see your schedule, grades and attendance. Connecting Discord is optional.
- Find your classes, assignments and grades in ${learn}.
- Classes meet ${HOURS}. Try to attend at least two sessions each week.` + FOOT;
    case 'declined':
      return HEAD('Enrollment Decision') + `Hi ${name}, thank you for applying to South Laine Middle School. We're unable to offer you a seat in **${g}** at this time.\n${noteLine}\nYou're welcome to apply again when enrollment opens in the future.` + FOOT;
    case 'waitlisted':
      return HEAD('Enrollment Waitlist') + `Hi ${name}, the **${g}** enrollment lottery has been drawn. You weren't selected this time, but you're **#${app.waitlist} on the waitlist**.\n\nIf a seat opens up, the enrollment office may offer it to you, and we'll message you here.` + FOOT;
    default:
      throw new Error('Unknown enrollment message');
  }
}

const LABEL = { received: 'Form received', lottery: 'Lottery pool', accepted: 'Accepted', 'accepted-lottery': 'Accepted (lottery)', 'accepted-waitlist': 'Accepted (waitlist)', declined: 'Declined', waitlisted: 'Waitlisted' };

export async function notifyApplicant(kind, app, { note, site, by } = {}) {
  let r;
  // The programs: what the student was placed in (app.placed, set on acceptance), otherwise what they asked for.
  const programs = app.placed || app.programs || (await appPrograms(app.id).catch(() => []));
  try { r = await sendDM(app.discord_id, enrollMessage(kind, app, { note, site, programs }), 'enrollment.txt'); }
  catch { r = { ok: false, status: 'Not sent: could not reach Discord' }; }
  try {
    await insert('reports_sent', { title: `Enrollment · ${LABEL[kind]} · ${app.character || app.roblox_user}`, recipient: `${app.roblox_user} (@${app.discord_user || 'unknown'})`, status: r.status, sent_by: by || 'Laine SIS' });
  } catch {}
  return r;
}

// Send to many applicants a few at a time, so a big lottery doesn't hit Discord all at once.
export async function notifyMany(items, opts) {
  const out = [];
  for (let i = 0; i < items.length; i += 4) out.push(...(await Promise.all(items.slice(i, i + 4).map(([kind, app]) => notifyApplicant(kind, app, opts)))));
  return out;
}

export async function announceEnrollment(open, { channel, message, site }) {
  const text = `## South Laine Middle School · Enrollment is ${open ? 'Open' : 'Closed'}\n${message || (open
    ? `Enrollment for 6th and 7th grade is **now open**! Fill out the ${site ? `[enrollment form](${site}/#enroll)` : 'enrollment form on our website'}. If a grade is full, new forms enter a random lottery.`
    : 'Enrollment is **now closed**. Thank you to everyone who applied! Forms already submitted will still be reviewed. Watch this channel for the next enrollment period.')}`;
  return sendChannel(channel, text);
}
