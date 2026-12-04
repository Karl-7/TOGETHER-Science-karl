#!/usr/bin/env node
// Usage: node scripts/check-deploy.mjs https://your-site.vercel.app
const base = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('usage: node scripts/check-deploy.mjs <https://site-url>');
  process.exit(2);
}

let failed = 0;
const ok = (m) => console.log(`ok    ${m}`);
const bad = (m) => { failed++; console.log(`FAIL  ${m}`); };
const get = (p) => fetch(base + p, { redirect: 'follow', headers: { 'cache-control': 'no-cache' } });

try {
  const res = await get('/');
  const html = await res.text();
  if (!res.ok || !/<div id=["']root["']/.test(html)) bad(`/ index.html (${res.status})`);
  else ok(`/ index.html (${res.status}, ${html.length} bytes)`);

  const m = html.match(/<script[^>]+src=["']([^"']*\/assets\/[^"']+\.js)["']/);
  if (!m) bad('no hashed JS bundle referenced in index.html');
  else {
    const js = await get(new URL(m[1], base + '/').pathname);
    const type = js.headers.get('content-type') ?? '';
    const body = await js.text();
    if (!js.ok || !/javascript/.test(type) || body.length < 1000) bad(`bundle ${m[1]} (${js.status}, ${type})`);
    else ok(`bundle ${m[1]} (${body.length} bytes)`);
    const hash = m[1].match(/-([A-Za-z0-9_-]{6,})\.js$/);
    console.log(`bundle hash: ${hash ? hash[1] : '(none)'}`);
  }

  const lib = await get('/library/index.json');
  try {
    const idx = await lib.json();
    const n = Array.isArray(idx) ? idx.length : Array.isArray(idx?.entries) ? idx.entries.length : Object.keys(idx).length;
    if (!lib.ok) throw new Error(String(lib.status));
    ok(`/library/index.json parses (${n} entries)`);
  } catch (e) {
    bad(`/library/index.json (${lib.status}): ${e.message}`);
  }

  const health = await get('/api/health');
  const ht = await health.text();
  if (!health.ok) bad(`/api/health (${health.status}) ${ht.slice(0, 80)}`);
  else ok(`/api/health (${health.status}) ${ht.slice(0, 80)}`);
} catch (e) {
  bad(`request failed: ${e.message}`);
}
process.exit(failed ? 1 : 0);
