// Database access. On Vercel this talks to Supabase through its REST API using the
// service role key (server only). With no SUPABASE_URL set (local dev), it uses a
// JSON file in .data/ so you can try everything without a database.

import fs from 'node:fs';
import path from 'node:path';

const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_KEY;
const useSupabase = !!(URL_ && KEY);
if (!useSupabase && process.env.VERCEL) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in Vercel → Settings → Environment Variables.');
}

/* ---------------- Supabase (PostgREST) ---------------- */
async function rest(method, pathAndQuery, body, prefer) {
  const r = await fetch(`${URL_}/rest/v1/${pathAndQuery}`, {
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
  if (!r.ok) throw new Error(`Supabase ${method} ${pathAndQuery}: ${r.status} ${await r.text()}`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}
const enc = encodeURIComponent;
function filterQS(where = {}) {
  return Object.entries(where).map(([k, v]) =>
    v === null ? `${k}=is.null` : Array.isArray(v) ? `${k}=in.(${v.map(enc).join(',')})` : `${k}=eq.${enc(v)}`).join('&');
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
