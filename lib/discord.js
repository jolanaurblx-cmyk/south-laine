// Sends a direct message from the Laine SIS bot. Needs DISCORD_BOT_TOKEN in Vercel,
// and the bot must be in the Laine ISD server. Discord only delivers if the person
// shares a server with the bot and allows direct messages from server members.

import { toEmbed, compactEmbed } from '../public/embed.js';

const API = 'https://discord.com/api/v10';

// The site's public address, for the emblem and links inside embeds.
export function siteBase() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return 'https://south-laine.vercel.app';
}

export async function sendDM(userId, content, filename = 'report.txt') {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return { ok: false, status: 'Not sent: DISCORD_BOT_TOKEN is not set in Vercel' };
  if (!/^\d{15,20}$/.test(String(userId))) return { ok: false, status: 'Not sent: no Discord account on file' };
  const auth = { authorization: `Bot ${token}` };
  const ch = await fetch(`${API}/users/@me/channels`, {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ recipient_id: String(userId) }),
  });
  if (!ch.ok) return { ok: false, status: `Not sent: Discord error ${ch.status}` };
  const { id } = await ch.json();

  let r;
  const base = siteBase(), { embed, fits } = toEmbed(content, { base });
  if (fits) {
    r = await fetch(`${API}/channels/${id}/messages`, {
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ embeds: [embed], allowed_mentions: { parse: [] } }),
    });
  } else {
    // Too long for one embed: send a short embed plus the full report as a .txt file.
    const fd = new FormData();
    fd.append('payload_json', JSON.stringify({ embeds: [compactEmbed(content, { base })], attachments: [{ id: 0, filename }], allowed_mentions: { parse: [] } }));
    fd.append('files[0]', new Blob([content], { type: 'text/plain' }), filename);
    r = await fetch(`${API}/channels/${id}/messages`, { method: 'POST', headers: auth, body: fd });
  }
  if (r.status === 429) {
    const wait = Math.min(5, Number((await r.clone().json().catch(() => ({}))).retry_after) || 1);
    await new Promise(ok => setTimeout(ok, wait * 1000));
    return sendDM(userId, content, filename);
  }
  if (r.ok) return { ok: true, status: 'Delivered' };
  const err = await r.json().catch(() => ({}));
  if (err.code === 50007) return { ok: false, status: 'Not delivered: this person has direct messages turned off or left the server' };
  return { ok: false, status: `Not sent: Discord error ${r.status}${err.message ? ` (${err.message})` : ''}` };
}

// Posts a message in a server channel. The bot needs View Channel and Send Messages there.
export async function sendChannel(channelId, content) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return { ok: false, status: 'Not posted: DISCORD_BOT_TOKEN is not set in Vercel' };
  if (!/^\d{15,20}$/.test(String(channelId || ''))) return { ok: false, status: 'Not posted: no Discord channel ID saved' };
  const r = await fetch(`${API}/channels/${channelId}/messages`, {
    method: 'POST', headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ embeds: [toEmbed(content, { base: siteBase() }).embed], allowed_mentions: { parse: [] } }),
  });
  if (r.ok) return { ok: true, status: 'Posted' };
  const err = await r.json().catch(() => ({}));
  if (err.code === 50001 || err.code === 50013) return { ok: false, status: 'Not posted: the bot is missing permission to send messages in that channel' };
  if (err.code === 10003) return { ok: false, status: 'Not posted: that channel ID was not found' };
  return { ok: false, status: `Not posted: Discord error ${r.status}${err.message ? ` (${err.message})` : ''}` };
}
