// Database access. On Vercel this talks to Supabase through its REST API using the
// service role key (server only). With no SUPABASE_URL set (local dev), it uses a
// JSON file in .data/ so you can try everything without a database.

import fs from 'node:fs';
import path from 'node:path';

const URL_ = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
const KEY = (process.env.SUPABASE_SERVICE_KEY || '').trim();
const useSupabase = !!(URL_ && KEY);
if (!useSupabase && process.env.VERCEL) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in Vercel → Settings → Environment Variables.');
}

/* ---------------- Supabase (PostgREST) ---------------- */
async function rest(method, pathAndQuery, body, prefer) {
  let r;
  try {
    r = await fetch(`${URL_}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: KEY,
      // Legacy service_role keys are JWTs (eyJ…) and go in Authorization too; new sb_secret_ keys don't.
      ...(KEY.startsWith('eyJ') ? { authorization: `Bearer ${KEY}` } : {}),
      'content-type': 'application/json',
      ...(prefer ? { prefer } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw setupError(404, '');
  }
  if (!r.ok) {
    const detail = await r.text();
    console.error(`Supabase ${method} ${pathAndQuery}: ${r.status} ${detail}`);
    throw setupError(r.status, detail);
  }
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}
// Turn common setup mistakes into plain-English messages (no secrets included).
function setupError(status, detail) {
  let info = '';
  try { const j = JSON.parse(detail); info = [j.code, j.message || j.msg || j.error].filter(Boolean).join(': '); } catch { info = String(detail || '').slice(0, 160); }
  let msg = `The database returned an error (${status}${info ? ` · ${info}` : ''}).`;
  if (/42501|permission denied/i.test(detail))
    msg = `The server isn't allowed to use the tables yet (${info}). In Supabase, open SQL Editor → New query, paste the "Permissions" block from the end of supabase/schema.sql, and click Run.`;
  else if (/Invalid API key|No API key|apikey/i.test(detail) || status === 401)
    msg = `Supabase rejected the key (${status}${info ? ` · ${info}` : ''}). In Vercel, SUPABASE_SERVICE_KEY must be the SECRET key (sb_secret_…) or the legacy service_role key, not the publishable/anon key. Redeploy after changing it.`;
  else if (/PGRST205|42P01|does not exist|Could not find the table/i.test(detail))
    msg = 'The database tables are missing. In Supabase, open SQL Editor → New query, paste all of supabase/schema.sql, and click Run.';
  else if (status === 404)
    msg = 'Supabase could not be found at SUPABASE_URL. It should look like https://abcdefgh.supabase.co with nothing after .co. Redeploy after changing it.';
  const e = new Error(msg);
  e.status = 503;
  e.setup = true;
  return e;
}
const enc = encodeURIComponent;
function filterQS(where = {}) {
  return Object.entries(where).map(([k, v]) =>
    v === null ? `${k}=is.null` : Array.isArray(v) ? `${k}=in.(${v.map(x => enc(`"${String(x).replace(/["\\]/g, '\\$&')}"`)).join(',')})` : `${k}=eq.${enc(v)}`).join('&');
}

/* ---------------- Local JSON store ---------------- */
const FILE = path.join(process.cwd(), '.data', 'dev.json');
function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { _seq: 1 }; }
}
function save(db) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(db, null, 1));
}
function match(row, where = {}) {
  return Object.entries(where).every(([k, v]) =>
    v === null ? row[k] == null : Array.isArray(v) ? v.map(String).includes(String(row[k])) : String(row[k]) === String(v));
}
function sortRows(rows, order) {
  if (!order) return rows;
  const [col, dir] = order.split('.');
  return [...rows].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
}

/* ---------------- Public API ---------------- */
// list('events', { where: {category:'Athletics'}, order: 'start_date.asc', limit: 50 })
export async function list(table, { where, order, limit } = {}) {
  if (useSupabase) {
    const qs = ['select=*', filterQS(where), order ? `order=${order}` : '', limit ? `limit=${limit}` : ''].filter(Boolean).join('&');
    return rest('GET', `${table}?${qs}`);
  }
  const db = load();
  let rows = (db[table] || []).filter(r => match(r, where));
  rows = sortRows(rows, order);
  return limit ? rows.slice(0, limit) : rows;
}

export async function get(table, where) {
  return (await list(table, { where, limit: 1 }))[0] || null;
}

export async function insert(table, row) {
  if (useSupabase) return (await rest('POST', table, row, 'return=representation'))[0];
  const db = load();
  const full = { created_at: new Date().toISOString(), ...row };
  if (full.id === undefined) full.id = db._seq++;
  (db[table] ||= []).push(full);
  save(db);
  return full;
}

// Insert or replace by primary key `id`.
// Insert many rows at once (all rows must have the same columns).
export async function insertMany(table, rows) {
  if (!rows.length) return;
  if (useSupabase) {
    for (let i = 0; i < rows.length; i += 500) await rest('POST', table, rows.slice(i, i + 500), 'return=minimal');
    return;
  }
  const db = load();
  const now = new Date().toISOString();
  for (const row of rows) {
    const full = { created_at: now, ...row };
    if (full.id === undefined) full.id = db._seq++;
    (db[table] ||= []).push(full);
  }
  save(db);
}

export async function upsert(table, row) {
  if (useSupabase) return (await rest('POST', table, row, 'return=representation,resolution=merge-duplicates'))[0];
  const db = load();
  const rows = (db[table] ||= []);
  const i = rows.findIndex(r => String(r.id) === String(row.id));
  if (i >= 0) rows[i] = { ...rows[i], ...row }; else rows.push({ created_at: new Date().toISOString(), ...row });
  save(db);
  return i >= 0 ? rows[i] : rows[rows.length - 1];
}

export async function update(table, where, patch) {
  if (useSupabase) return rest('PATCH', `${table}?${filterQS(where)}`, patch, 'return=representation');
  const db = load();
  const out = [];
  for (const r of db[table] || []) if (match(r, where)) { Object.assign(r, patch); out.push(r); }
  save(db);
  return out;
}

export async function remove(table, where) {
  if (useSupabase) return rest('DELETE', `${table}?${filterQS(where)}`);
  const db = load();
  db[table] = (db[table] || []).filter(r => !match(r, where));
  save(db);
}

// Settings are rows in the `settings` table: { id: 'enroll_caps', value: {...} }
export async function setting(id, fallback) {
  const row = await get('settings', { id });
  return row ? row.value : fallback;
}
export async function setSetting(id, value) {
  return upsert('settings', { id, value });
}

export async function audit(actor, action) {
  await insert('audit_log', { actor, action });
}

export const usingSupabase = useSupabase;
