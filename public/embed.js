// Turns a Laine SIS message (Discord markdown) into a Discord embed.
// Used by the server when the bot sends a message, and by the portal for its Discord preview,
// so the preview always matches what people receive.
//
// Message shape the converter understands:
//   ## South Laine Middle School · Title      -> author line + title
//   Plain paragraphs and "- " bullets         -> description (or a field, after the first field)
//   **Label:** value                          -> a field (short values sit side by side)
//   **Section**  (or **Section** · detail)    -> a full-width field holding the lines under it
//   ``` table ```                             -> a full-width field (split if long)
//   -# footer text                            -> footer

export const COLORS = { navy: 0x13233f, green: 0x157a4d, red: 0xb42318, amber: 0xb7791f, sage: 0x4f6f54 };
const LIMIT = { title: 256, desc: 4096, fields: 25, name: 256, value: 1024, footer: 2048, total: 6000 };
const BLANK = '\u200b';

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function colorFor(title) {
  const t = String(title);
  if (/declin|void|cancel|suspension|denied|removed|not selected/i.test(t)) return COLORS.red;
  if (/waitlist|lottery|warning|detention|moved|changed|reminder/i.test(t)) return COLORS.amber;
  if (/accepted|welcome|approved|received|is open|congrat/i.test(t)) return COLORS.green;
  if (/payment|statement|bank/i.test(t)) return COLORS.sage;
  return COLORS.navy;
}

// Split text into pieces of at most n characters, on line breaks where possible.
function chunks(text, n) {
  const out = []; let cur = '';
  for (const line of text.split('\n')) {
    const add = cur ? cur + '\n' + line : line;
    if (add.length <= n) { cur = add; continue; }
    if (cur) out.push(cur);
    cur = line;
    while (cur.length > n) { out.push(cur.slice(0, n)); cur = cur.slice(n); }
  }
  if (cur) out.push(cur);
  return out;
}

function parse(md) {
  const lines = String(md || '').replace(/\r/g, '').split('\n');
  let head = '', footer = []; const blocks = [];
  const isSpecial = l => /^##\s|^-#\s|^```/.test(l) || /^\*\*[^*]+\*\*(\s·.*)?$/.test(l) || /^\*\*[^*]{1,80}?:\*\*/.test(l);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^##\s+/.test(l) && !head) { head = l.replace(/^##\s+/, '').trim(); continue; }
    if (/^-#\s+/.test(l)) { footer.push(l.replace(/^-#\s+/, '').trim()); continue; }
    if (/^```/.test(l)) {
      const body = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      blocks.push({ type: 'code', text: body.join('\n') }); continue;
    }
    let m = l.match(/^\*\*([^*]{1,80}?):\*\*\s*(.*)$/);
    if (m) { blocks.push({ type: 'meta', name: m[1].trim(), value: m[2].trim() || BLANK }); continue; }
    m = l.match(/^\*\*([^*]+)\*\*(\s·.*)?$/);
    if (m) {
      const body = [];
      while (i + 1 < lines.length && lines[i + 1].trim() && !isSpecial(lines[i + 1])) body.push(lines[++i]);
      blocks.push({ type: 'section', name: (m[1] + (m[2] || '')).trim(), value: body.join('\n').trim() }); continue;
    }
    if (!l.trim()) { blocks.push({ type: 'gap' }); continue; }
    const last = blocks[blocks.length - 1];
    if (last && last.type === 'text') last.text += '\n' + l; else blocks.push({ type: 'text', text: l });
  }
  return { head, footer, blocks };
}

// Returns { embed, fits }. fits is false when the message is too big for one embed;
// the sender then uses compactEmbed() and attaches the full text as a file.
export function toEmbed(md, { base = 'https://south-laine.vercel.app', now = new Date() } = {}) {
  const { head, footer, blocks } = parse(md);
  const at = head.indexOf(' · ');
  const prefix = at > -1 ? head.slice(0, at).trim() : '';
  const title = at > -1 ? head.slice(at + 3).trim() : head || 'Laine SIS';
  const author = /^laine isd$/i.test(prefix) ? 'Laine ISD' : 'South Laine Middle School';
  const icon = `${base}/emblem.png`;

  const desc = [], fields = [];
  let started = false;
  const textField = text => chunks(text, LIMIT.value).forEach(v => fields.push({ name: BLANK, value: v, inline: false }));
  for (const b of blocks) {
    if (b.type === 'gap') continue;
    if (b.type === 'text' && !started) { desc.push(b.text.trim()); continue; }
    started = true;
    if (b.type === 'text') textField(b.text.trim());
    else if (b.type === 'meta') {
      const inline = b.value.length <= 48 && !b.value.includes('\n') && b.name.length <= 32;
      chunks(b.value, LIMIT.value).forEach((v, k) => fields.push({ name: k ? BLANK : cut(b.name, LIMIT.name), value: v, inline }));
    } else if (b.type === 'section') {
      const parts = b.value ? chunks(b.value, LIMIT.value) : [BLANK];
      parts.forEach((v, k) => fields.push({ name: k ? BLANK : cut(b.name, LIMIT.name), value: v, inline: false }));
    } else if (b.type === 'code') {
      const rows = b.text.split('\n'), header = rows[0];
      const room = LIMIT.value - 8 - header.length - 1;
      let cur = [];
      const flush = (first) => { if (cur.length) fields.push({ name: BLANK, value: '```\n' + (first ? '' : header + '\n') + cur.join('\n') + '\n```', inline: false }); cur = []; };
      let first = true;
      for (const r of rows) {
        if ([...cur, r].join('\n').length > room) { flush(first); first = false; }
        cur.push(r);
      }
      flush(first);
    }
  }

  const embed = {
    color: colorFor(title),
    author: { name: author, icon_url: icon, url: base },
    title: cut(title, LIMIT.title),
    url: `${base}/#portal`,
    thumbnail: { url: icon },
    footer: { text: cut(footer.join(' · ') || 'Laine SIS Portal', LIMIT.footer), icon_url: icon },
    timestamp: now.toISOString(),
  };
  const description = desc.join('\n\n');
  if (description) embed.description = description;
  if (fields.length) embed.fields = fields;

  const size = embed.title.length + (embed.description || '').length + author.length + embed.footer.text.length +
    fields.reduce((a, f) => a + f.name.length + f.value.length, 0);
  const fits = fields.length <= LIMIT.fields && (embed.description || '').length <= LIMIT.desc && size <= LIMIT.total;
  return { embed, fits };
}

// A short version of a long message: the heading, greeting and first few short fields.
export function compactEmbed(md, opts) {
  const { embed } = toEmbed(md, opts);
  const short = (embed.fields || []).filter(f => f.inline).slice(0, 9);
  short.push({ name: 'Full report', value: 'This report is too long for one Discord message, so the full report is attached as a text file.', inline: false });
  return { ...embed, description: embed.description ? cut(embed.description, 1500) : undefined, fields: short };
}
