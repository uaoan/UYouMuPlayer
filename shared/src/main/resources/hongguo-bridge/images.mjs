// 封面代理：真实封面是带签名的 CDN 地址，其中很多是 HEIC（浏览器不能直接解码）。
// 这里统一代理：HEIC → JPEG，其余格式原样透传；磁盘缓存，前端只需访问 /api/img?u=...
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { CACHE_DIR } from './sdk.mjs';

const require = createRequire(import.meta.url);
const convert = require('heic-convert');
const IMG_DIR = path.join(CACHE_DIR, 'img');
fs.mkdirSync(IMG_DIR, { recursive: true });

const ALLOW = ['fqnovelpic.com', 'byteimg.com', 'pstatp.com', 'bytecdn.cn', 'snssdk.com', 'douyinpic.com', 'ixigua.com', 'bytedance.com', 'novelpic.com', 'zjcdn.com', 'hdslb.com', 'bilibili.com'];
function allowed(u) {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? ALLOW.some((h) => x.hostname === h || x.hostname.endsWith('.' + h)) : false; } catch { return false; }
}
function isHeic(buf) {
  if (buf.length < 16) return false;
  const brand = buf.toString('latin1', 4, 8);
  if (brand !== 'ftyp') return false;
  const major = buf.toString('latin1', 8, 12);
  return /^(heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|msf1)$/.test(major);
}
const inflight = new Map();
const extOf = (ct) => ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : ct.includes('gif') ? 'gif' : ct.includes('avif') ? 'avif' : 'jpg';

async function fetchImage(url) {
  const key = crypto.createHash('sha1').update(url).digest('hex');
  // 命中任一已缓存扩展名
  for (const ext of ['jpg', 'png', 'webp', 'gif', 'avif']) {
    const p = path.join(IMG_DIR, key + '.' + ext);
    if (fs.existsSync(p)) return { file: p, ct: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext };
  }
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36', 'Accept': 'image/avif,image/webp,image/*,*/*;q=0.8' } });
    if (!res.ok) throw new Error('封面源返回 HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    let out = buf; let ct = (res.headers.get('content-type') || '').split(';')[0].trim();
    if (isHeic(buf) || ct === 'image/heic' || ct === 'image/heif') {
      try {
        out = Buffer.from(await convert({ buffer: buf, format: 'JPEG', quality: 0.85 }));
        ct = 'image/jpeg';
      } catch (e) {
        // 个别封面 HEIC 编码不受支持：返回 1x1 透明 WebP，前端会显示渐变占位
        console.warn('[img] HEIC 转换失败', e && e.message, url.slice(0, 80));
        out = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');
        ct = 'image/webp';
      }
    }
    if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(ct)) ct = 'image/jpeg';
    const ext = extOf(ct);
    const file = path.join(IMG_DIR, key + '.' + ext);
    await fsp.writeFile(file, out).catch(() => {});
    return { file, ct };
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

export async function serveImage(req, res, url) {
  if (!url || !allowed(url)) { res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end('bad image url'); return; }
  try {
    const { file, ct } = await fetchImage(url);
    const st = await fsp.stat(file);
    res.writeHead(200, { 'Content-Type': ct, 'Content-Length': st.size, 'Cache-Control': 'public, max-age=604800, immutable', 'Access-Control-Allow-Origin': '*' });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('image fetch failed: ' + ((e && e.message) || e));
  }
}