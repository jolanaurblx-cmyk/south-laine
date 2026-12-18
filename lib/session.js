// Signed session cookie: holds only the Discord user id and an expiry.
// The user's position is always re-read from the database on each request.

import crypto from 'node:crypto';
import { cookies, setCookie, HttpError } from './http.js';
import { get } from './db.js';

const NAME = 'sl_session';
const WEEK = 7 * 24 * 3600;
const secure = () => !process.env.LOCAL_DEV;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set to a random string of at least 32 characters.');
  return s;
}
const b64 = b => Buffer.from(b).toString('base64url');
const sign = data => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function startSession(res, userId) {
  const payload = b64(JSON.stringify({ id: String(userId), exp: Date.now() + WEEK * 1000 }));
  setCookie(res, NAME, `${payload}.${sign(payload)}`, { maxAge: WEEK, secure: secure() });
}

export function endSession(res) {
  setCookie(res, NAME, '', { maxAge: 0, secure: secure() });
}

function readSession(req) {
  const raw = cookies(req)[NAME];
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch { return null; }
}

// Returns the signed-in user row or null.
export async function currentUser(req) {
  const s = readSession(req);
  if (!s) return null;
  return get('users', { id: s.id });
}

export async function requireUser(req) {
  const u = await currentUser(req);
  if (!u) throw new HttpError(401, 'Please sign in with Discord.');
  return u;
}

// Short-lived signed value for the OAuth "state" check.
export function oauthState(res, prefix = '') {
  const v = prefix + crypto.randomBytes(16).toString('base64url');
  setCookie(res, 'sl_state', v, { maxAge: 600, secure: secure() });
  return v;
}
export function checkState(req, value) {
  const v = cookies(req).sl_state;
  return !!v && !!value && v === value;
}
