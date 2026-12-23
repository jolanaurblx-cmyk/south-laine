// "Now Hiring" posts for the #careers channel in the Laine ISD Discord, in South Laine branding.
// Sent by the Laine SIS bot when a position opens (if turned on) or when staff post the list.
import { siteBase } from './discord.js';
import { COLORS } from '../public/embed.js';
import { POSITIONS } from './ranks.js';

const API = 'https://discord.com/api/v10';

const TEAMS = [
  ['Executive Leadership', ['district-exec', 'principal', 'assoc-director']],
  ['Directional Team', ['dir-ops', 'dir-affairs', 'dir-life']],
  ['Coordination Team', ['coord-enroll', 'coord-activities', 'coord-support']],
  ['Academic Team', ['senior-advisor', 'advisor', 'instructor', 'substitute']],
  ['Institution Support Team', ['office-manager', 'nurse']],
];

// The embed and Apply button for a list of open position IDs.
// highlight: a position that just opened (the post leads with it).
export function careersMessage(openIds, { highlight = null, note = '' } = {}) {
  const site = siteBase(), emblem = `${site}/emblem.png`, apply = `${site}/#careers`;
  const open = openIds.filter(id => POSITIONS[id]);
  const fields = [];
  if (highlight && POSITIONS[highlight]) {
    fields.push({ name: '📌 Just Opened', value: `**${POSITIONS[highlight].n}**`, inline: false });
  }
  for (const [team, ids] of TEAMS) {
    const here = ids.filter(id => open.includes(id) && id !== highlight);
    if (here.length) fields.push({ name: team, value: here.map(id => `• ${POSITIONS[id].n}`).join('\n').slice(0, 1024), inline: false });
  }
  fields.push({ name: 'School Hours', value: 'To Be Decided', inline: true });
  fields.push({ name: 'Open Positions', value: String(open.length), inline: true });
  fields.push({ name: 'How to Apply', value: `Fill out the [staff application](${apply}) on our website. Sign in with your Roblox account, choose a position, and the hiring team will review it.`, inline: false });
  const title = highlight && POSITIONS[highlight] ? `Now Hiring: ${POSITIONS[highlight].n}` : 'Now Hiring at South Laine';
  const description = (note ? `${note}\n\n` : '') + 'Join the Mustangs! South Laine Middle School is looking for dedicated staff to help us inspire tomorrow\'s leaders. See the open positions below.';
  return {
    embeds: [{
      color: COLORS.sage,
      author: { name: 'South Laine Middle School · Laine ISD Careers', icon_url: emblem, url: site },
      title, url: apply, description: description.slice(0, 4000),
      thumbnail: { url: emblem },
      fields: fields.slice(0, 25),
      footer: { text: "Laine ISD · Inspiring Tomorrow's Leaders", icon_url: emblem },
      timestamp: new Date().toISOString(),
    }],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Apply Now', url: apply }] }],
    allowed_mentions: { parse: [] },
  };
}

export async function postCareers(channelId, openIds, opts = {}) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return { ok: false, status: 'Not posted: DISCORD_BOT_TOKEN is not set in Vercel' };
  if (!/^\d{15,20}$/.test(String(channelId || ''))) return { ok: false, status: 'Not posted: no #careers channel ID saved' };
  if (!openIds.filter(id => POSITIONS[id]).length) return { ok: false, status: 'Not posted: no positions are open' };
  const r = await fetch(`${API}/channels/${channelId}/messages`, {
    method: 'POST', headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(careersMessage(openIds, opts)),
  }).catch(() => null);
  if (r?.ok) return { ok: true, status: 'Posted in #careers' };
  if (r?.status === 403) return { ok: false, status: "Not posted: the bot can't send messages in that channel (give it View Channel, Send Messages and Embed Links)" };
  if (r?.status === 404) return { ok: false, status: 'Not posted: Discord could not find that channel' };
  return { ok: false, status: `Not posted: Discord answered ${r ? r.status : 'nothing'}` };
}
