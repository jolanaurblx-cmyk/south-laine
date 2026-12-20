// Local test server: serves public/ and runs the api/ functions, using a JSON file
// instead of Supabase and an optional pretend login. Run with:
//   LOCAL_DEV=1 DEV_LOGIN=1 SESSION_SECRET=any-long-random-text-for-testing-only node scripts/dev.js
// then open http://localhost:3000

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json' };
process.env.LOCAL_DEV ||= '1';
process.env.SESSION_SECRET ||= 'local-testing-only-secret-do-not-use-in-production';

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const m = url.pathname.match(/^\/api\/([a-z]+)$/);
  if (m) {
    const file = path.resolve('api', `${m[1]}.js`);
    if (!fs.existsSync(file)) { res.statusCode = 404; return res.end('Not found'); }
    const mod = await import(`file://${file}`);
    return mod.default(req, res);
  }
  let p = path.join(root, decodeURIComponent(url.pathname));
  if (!p.startsWith(root)) { res.statusCode = 403; return res.end(); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p) && fs.existsSync(p + '.html')) p += '.html'; // /learn → learn.html (vercel.json rewrite)
  if (!fs.existsSync(p)) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('content-type', types[path.extname(p)] || 'application/octet-stream');
  fs.createReadStream(p).pipe(res);
}).listen(process.env.PORT || 3000, () => console.log(`South Laine dev server on http://localhost:${process.env.PORT || 3000}`));
