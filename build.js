// concatenates src/*.js (sorted) + template into dist/index.html (and PWA assets into dist/)
// Blocks marked /*native{*/ … /*}native*/ are the iOS and visionOS paths. The web page leaves them out;
// ios/build-resources.sh concatenates the sources as they are.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { generateWebIcons } = require('./tools/generate-icons');
const root = __dirname, srcDir = path.join(root, 'src'), distDir = path.join(root, 'dist');
function stripNative(src) {
  const open = (src.match(/\/\*native\{\*\//g) || []).length;
  const close = (src.match(/\/\*\}native\*\//g) || []).length;
  if (open !== close) throw new Error('unbalanced /*native{*/ markers: ' + open + ' open, ' + close + ' close');
  const out = src.replace(/\/\*native\{\*\/[\s\S]*?\/\*\}native\*\//g, '');
  if (out.includes('/*native{*/') || out.includes('/*}native*/')) throw new Error('unbalanced /*native{*/ markers');
  return { out, n: open };
}
const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.js')).sort();
let js = '';
for (const f of files) js += '\n// ===== ' + f + ' =====\n' + fs.readFileSync(path.join(srcDir, f), 'utf8');
const stripped = stripNative(js);
js = stripped.out;
// (which build this is, for the store the second start reads back: 00e_cache.js. A hash of the whole script, so any change is a new key)
js = js.replace("'__BUILD_HASH__'", () => "'" + crypto.createHash('sha1').update(js).digest('hex').slice(0, 16) + "'");
const copiedAssets = [];
{
  const assetDir = path.join(distDir, 'assets');
  fs.mkdirSync(assetDir, { recursive: true });
  for (const file of ['tianji_vista.jpg', 'tianji_depth.jpg', 'redrock_vista.jpg']) {
    const src = path.join(root, 'data', file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(assetDir, file));
      copiedAssets.push('assets/' + file);
    }
  }
}
const iconFiles = generateWebIcons(path.join(distDir, 'icons'), { quiet: true });
let tpl = fs.readFileSync(path.join(root, 'template.html'), 'utf8');
// the three faces ride inside the page (the same subsets the 小红书 package carries, xhs/fonts/, made by tools/fetch-xhs-fonts.js), so the
// title is set in its own Song wherever Google Fonts cannot be reached. The template's loader sees #faces and fetches nothing
{
  const fd = path.join(root, 'xhs', 'fonts');
  const css = fs.readFileSync(path.join(fd, 'fonts.css'), 'utf8').replace(/\/\*[\s\S]*?\*\/\s*/g, '')
    .replace(/url\(\.\/([\w.-]+\.woff2)\)/g, (_, f) => 'url(data:font/woff2;base64,' + fs.readFileSync(path.join(fd, f)).toString('base64') + ')');
  if (!tpl.includes('<style>')) throw new Error('template.html: no <style> to put the faces before');
  tpl = tpl.replace('<style>', () => '<style id="faces">' + css.trim() + '</style>\n<style>');
}
const PWA_HEAD = [
  '<meta name="theme-color" content="#05080d">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '<meta name="apple-mobile-web-app-title" content="Cold Smoke">',
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="icon" href="icons/icon.svg" type="image/svg+xml">',
  '<link rel="icon" href="icons/icon-32.png" sizes="32x32" type="image/png">',
  '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">',
].join('\n');
function toDocument(raw) {
  const splitAt = raw.indexOf('<div id="app">');
  if (splitAt < 0) throw new Error('template.html: <div id="app"> not found');
  const head = raw.slice(0, splitAt).replace('<style id="faces">', () => PWA_HEAD + '\n<style id="faces">').trim();
  const body = raw.slice(splitAt).trim();
  return '<!doctype html>\n<html lang="zh-CN">\n<head>\n' + head + '\n</head>\n<body>\n' + body + '\n</body>\n</html>\n';
}
const out = tpl.replace('/*__JS__*/', () => js);
fs.mkdirSync(distDir, { recursive: true });
// the page the site serves (dist/index.html) carries the code without its comments and spaces: a phone reads 2.6 MB of script before the
// first line runs, and two fifths of it is the commentary. The names are left as they are (no renaming), so the code runs exactly as written.
// dist/dev.html keeps every comment, for reading and for the tools. (MIN=0: no squeezing; it needs esbuild, fetched by npx the first time)
let outMin = out;
if (process.env.MIN !== '0') {
  const tmp = path.join(distDir, '.squeeze.tmp.js');
  try {
    fs.writeFileSync(tmp, js);
    const min = require('child_process').execFileSync('npx', ['--yes', 'esbuild@0.24.2', tmp, '--minify-whitespace', '--minify-syntax', '--charset=utf8', '--legal-comments=none', '--log-level=warning'], { cwd: root, maxBuffer: 64 << 20 }).toString();
    outMin = tpl.replace('/*__JS__*/', () => min);
  } catch (e) {
    console.warn('esbuild not available, dist/index.html left unsqueezed:', e.message.split('\n')[0]);
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) { }
  }
}
const indexHtml = toDocument(outMin);
const devHtml = toDocument(out);
fs.writeFileSync(path.join(distDir, 'index.html'), indexHtml);
fs.writeFileSync(path.join(distDir, 'dev.html'), devHtml);
fs.writeFileSync(path.join(distDir, '.nojekyll'), '');

const manifest = JSON.stringify({
  id: './',
  name: '雪迹 Cold Smoke',
  short_name: 'Cold Smoke',
  description: 'An endless, chill downhill ski game. Every picture and sound is made by code.',
  start_url: './',
  scope: './',
  display: 'fullscreen',
  display_override: ['fullscreen', 'standalone'],
  orientation: 'landscape',
  background_color: '#05080d',
  theme_color: '#05080d',
  lang: 'zh-CN',
  dir: 'ltr',
  categories: ['games', 'sports'],
  icons: [
    { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2) + '\n';
fs.writeFileSync(path.join(distDir, 'manifest.webmanifest'), manifest);

const swHash = (() => {
  const h = crypto.createHash('sha1').update(indexHtml).update(manifest);
  for (const icon of iconFiles) h.update(icon.data);
  for (const rel of copiedAssets) h.update(fs.readFileSync(path.join(distDir, rel)));
  return h.digest('hex').slice(0, 16);
})();
const precacheUrls = [
  './manifest.webmanifest',
  ...iconFiles.map(i => './icons/' + i.name),
  ...copiedAssets.map(a => './' + a),
];
const sw = `const CACHE = 'cold-smoke-${swHash}';
const PRECACHE = ${JSON.stringify(precacheUrls, null, 2)};

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const res = await fetch('./', { cache: 'reload' });
    if (!res.ok) throw new Error('SW precache failed for ./: ' + res.status);
    const clean = res.redirected
      ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers })
      : res;
    await cache.put('./', clean);
    await Promise.all(PRECACHE.map(u => cache.add(new Request(u, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('cold-smoke-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  if (url.pathname === scopePath + 'sw.js') return;

  if (req.mode === 'navigate') {
    if (/(?:^|\\/)dev\\/?$/.test(url.pathname)) {
      event.respondWith(
        fetch(req).catch(async () => {
          const cache = await caches.open(CACHE);
          return (await cache.match('./')) || Response.error();
        })
      );
      return;
    }
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match('./');
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && res.ok && res.type === 'basic' && !res.redirected) {
          cache.put('./', res.clone()).catch(() => {});
        }
        return res;
      } catch (e) {
        return new Response('Offline', { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic' && !res.redirected) {
      cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  })());
});
`;
fs.writeFileSync(path.join(distDir, 'sw.js'), sw);

console.log('built', (indexHtml.length / 1024).toFixed(1) + ' KB (dev.html ' + (devHtml.length / 1024).toFixed(1) + ' KB)', files.length, 'files', 'left out', stripped.n, 'native blocks');
