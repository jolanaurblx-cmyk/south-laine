// Small helpers so the API works the same on Vercel and in the local dev server.

export function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(obj));
}

export function redirect(res, url) {
  res.statusCode = 302;
  res.setHeader('location', url);
  res.end();
}

export function query(req) {
  return Object.fromEntries(new URL(req.url, 'http://localhost').searchParams);
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 100_000) throw new HttpError(413, 'Request too large');
  }
  try { return data ? JSON.parse(data) : {}; } catch { return {}; }
}

export function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function setCookie(res, name, value, { maxAge, secure = true } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  const prev = res.getHeader('set-cookie');
  res.setHeader('set-cookie', [...(Array.isArray(prev) ? prev : prev ? [prev] : []), parts.join('; ')]);
}

// Blocks form posts from other websites (cookies are also SameSite=Lax).
export function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (new URL(origin).host !== host) throw new HttpError(403, 'Bad origin');
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Wrap a handler so thrown HttpErrors become JSON responses.
export function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof HttpError) return json(res, e.status, { error: e.message });
      if (e.setup) return json(res, e.status, { error: e.message });
      console.error(e);
      json(res, 500, { error: 'Something went wrong on the server.' });
    }
  };
}

// Input checks
export function str(v, { max = 200, min = 0, field = 'Field' } = {}) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) throw new HttpError(400, `${field} is required.`);
  if (s.length > max) throw new HttpError(400, `${field} is too long.`);
  return s;
}
export function oneOf(v, list, field = 'Field') {
  if (!list.includes(v)) throw new HttpError(400, `${field} is not valid.`);
  return v;
}
export function int(v, { min, max, field = 'Number' } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${field} is not valid.`);
  return n;
}
