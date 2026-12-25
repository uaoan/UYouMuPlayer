// 优幕（UYouMuPlayer）专属红果本地桥接服务：仅提供带鉴权的 /api/* 接口，不托管任何网页。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import * as SDK from './sdk.mjs';
const withTimeout = (p, ms, label = 'upstream') => new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error(label + ' timeout ' + ms + 'ms')), ms); Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); }); });
const mapUpdToDrama = (it) => ({ id: String(it.id || ''), title: it.title || '', cover: it.cover || '', episodeCount: it.episodeCount || 0, kind: (it.categories && it.categories[0]) || '最近更新', right_text: it.note || '', subtitles: it.publishAt ? [String(it.publishAt).slice(0, 16)] : [] });
const resilientHome = async (channel, cursor) => {
  const label = String(channel || '推荐');
  const sel = label === '短剧' ? { genre: ['short_play'] } : label === '漫剧' ? { genre: ['comic_series'] } : {};
  const okNonEmpty = (r) => !!(r && Array.isArray(r.items) && r.items.length);
  let hedgeTimer = null;
  const never = new Promise(() => {});
  const discoverJob = withTimeout(SDK.discover(label, cursor || ''), 17000, 'discover ' + label)
    .then((r) => (okNonEmpty(r) ? r : null))
    .catch(() => null);
  const filterJob = new Promise((resolve) => {
    hedgeTimer = setTimeout(() => {
      withTimeout(SDK.filter(sel, cursor || ''), 10000, 'filter fallback')
        .then((fr) => resolve({ items: fr.items || [], cursor: fr.cursor || '', hasMore: !!fr.hasMore }))
        .catch(() => resolve(null));
    }, 6500);
  });
  const winner = await Promise.race([
    discoverJob.then((r) => (okNonEmpty(r) ? r : never)),
    filterJob.then((r) => (okNonEmpty(r) ? r : never)),
    new Promise((res) => setTimeout(() => res(null), 17000))
  ]);
  clearTimeout(hedgeTimer);
  return winner || { items: [], cursor: '', hasMore: false };
};
import { prepare, jobStatus, serveFile, pickStream, mediaInfo } from './media.mjs';
import { serveImage } from './images.mjs';

const PORT = parseInt(process.env.PORT || '8765', 10) || 8765;
const HOST = process.env.YOUMU_BIND_HOST || '127.0.0.1';
const CTRL_KEY = String(process.env.YOUMU_BRIDGE_KEY || '');
const MEDIA_KEY = String(process.env.YOUMU_MEDIA_KEY || CTRL_KEY);
const VERSION = 'youmu-hg-1.1.0';
const startedAt = Date.now();

const json = (res, code, data, extra) => {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }, extra || {}));
  res.end(body);
};
const qs = (u) => u.searchParams;
const parseSel = (raw) => { try { const o = JSON.parse(raw || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const withKey = (rel) => { if (!rel || !MEDIA_KEY) return rel; return rel + (rel.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(MEDIA_KEY); };

async function handleApi(req, res, u) {
  const p = u.pathname;
  if (p === '/api/health') {
    return json(res, 200, { ok: true, app: 'UYouMuPlayer-Hongguo-Bridge', exclusive: 'UYouMu-YOU-MU-HG-V1', version: VERSION, uptime: Math.round((Date.now() - startedAt) / 1000), node: process.version, platform: os.platform(), media: { files: mediaInfo().files } });
  }
  if (p === '/api/seasons-bundle') {
    const sid = qs(u).get('series') || '';
    return json(res, 200, await SDK.seasonsBundle(sid));
  }
  if (p === '/api/home') {
    const channel = qs(u).get('channel') || '推荐';
    const cursor = qs(u).get('cursor') || '';
    return json(res, 200, await resilientHome(channel, cursor));
  }
  if (p === '/api/home-bundle') {
    const cursor = qs(u).get('cursor') || '';
    const [recRes, upRes, rkRes] = await Promise.allSettled([
      resilientHome('推荐', cursor),
      withTimeout(SDK.updates('', cursor), 10000, 'updates'),
      cursor ? Promise.resolve({ items: [] }) : withTimeout(SDK.rank('', '', ''), 9000, 'rank')
    ]);
    const rec = recRes.status === 'fulfilled' ? recRes.value : { items: [], hasMore: false, cursor: '' };
    const up = upRes.status === 'fulfilled' ? upRes.value : { items: [] };
    const rk = rkRes.status === 'fulfilled' ? rkRes.value : { items: [] };
    const recItems = (rec.items || []).map((d) => Object.assign({ right_text: d.right_text || '为你推荐' }, d));
    const upDramas = (up.items || []).map(mapUpdToDrama).filter((d) => d.id);
    const rkDramas = (rk.items || []).filter((it) => it.seriesId).map((it) => ({ id: String(it.seriesId), title: it.title || '', cover: it.cover || '', episodeCount: it.episodeCount || 0, kind: '热播榜', right_text: it.rank ? ('热播第' + it.rank + '名') : '热播榜' }));
    const seq = recItems.slice(0, 16).concat(upDramas.slice(0, 24)).concat(rkDramas.slice(0, 12)).concat(recItems.slice(16));
    const seen = new Set(), items = [];
    for (const d of seq) { if (!d || !d.id || seen.has(d.id)) continue; seen.add(d.id); items.push(d); }
    return json(res, 200, { items, recommend: recItems, updates: upDramas, rank: rkDramas, cursor: rec.cursor || '', hasMore: !!rec.hasMore });
  }
  if (p === '/api/search') {
    const q = (qs(u).get('q') || '').trim();
    if (!q) return json(res, 200, { items: [], cursor: '', hasMore: false });
    const pageSize = parseInt(qs(u).get('pageSize') || '20', 10) || 20;
    return json(res, 200, await SDK.search(q, qs(u).get('cursor') || '', pageSize));
  }
  if (p === '/api/suggest') {
    const q = (qs(u).get('q') || '').trim();
    if (!q) return json(res, 200, { items: [] });
    return json(res, 200, await SDK.suggest(q));
  }
  if (p === '/api/hot-search') return json(res, 200, await SDK.hotSearch());
  if (p.startsWith('/api/series/')) {
    const id = decodeURIComponent(p.slice('/api/series/'.length));
    return json(res, 200, await SDK.series(id));
  }
  if (p === '/api/episodes') return json(res, 200, await SDK.episodes(qs(u).get('series') || ''));
  if (p === '/api/danmaku') {
    const s = qs(u).get('series') || ''; const ep = qs(u).get('episode') || '';
    const startMs = parseInt(qs(u).get('startMs') || '0', 10) || 0;
    if (!s || !ep) return json(res, 200, { items: [], hasMore: false, cursor: '', total: 0 });
    try { return json(res, 200, await SDK.danmaku(s, ep, startMs)); } catch (e) { return json(res, 200, { items: [], hasMore: false, cursor: '', total: 0, error: e && e.message }); }
  }
  if (p === '/api/rank') return json(res, 200, await SDK.rank(qs(u).get('content') || '', qs(u).get('board') || '', qs(u).get('cursor') || ''));
  if (p === '/api/updates') return json(res, 200, await SDK.updates(qs(u).get('date') || '', qs(u).get('cursor') || ''));
  if (p === '/api/filter/panel') return json(res, 200, await SDK.filterPanel(qs(u).get('genre') || ''));
  if (p === '/api/filter') return json(res, 200, await SDK.filter(parseSel(qs(u).get('sel')), qs(u).get('cursor') || ''));
  if (p === '/api/playback') {
    const ep = qs(u).get('ep') || '';
    const def = qs(u).get('def') || '720p';
    if (!ep) return json(res, 400, { error: 'missing ep' });
    const pb = await SDK.resolvePlayback(ep);
    const stream = pickStream(pb.streams, def);
    const qualities = pb.streams.map((s) => ({ definition: s.definition, width: s.width, height: s.height, size: s.size, codec: s.codec }));
    const useDef = stream ? stream.definition : def;
    return json(res, 200, {
      episodeId: ep, duration: pb.duration, protected: pb.protected, qualities,
      def: useDef,
      mediaUrl: withKey('/api/media?ep=' + encodeURIComponent(ep) + '&def=' + encodeURIComponent(useDef)),
      prepareUrl: '/api/prepare?ep=' + encodeURIComponent(ep) + '&def=' + encodeURIComponent(useDef),
    });
  }
  if (p === '/api/prepare') {
    const ep = qs(u).get('ep') || ''; const def = qs(u).get('def') || '720p';
    if (!ep) return json(res, 400, { error: 'missing ep' });
    let st = jobStatus(ep, def);
    if (st.state === 'idle') { prepare(ep, def); st = jobStatus(ep, def); }
    return json(res, 200, st);
  }
  if (p === '/api/media') {
    const ep = qs(u).get('ep') || ''; const def = qs(u).get('def') || '720p';
    if (!ep) { res.writeHead(400); res.end('missing ep'); return; }
    let job = prepare(ep, def);
    if (job.state !== 'ready' && job.state !== 'error') {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        req.on('close', finish); res.on('close', finish);
        const iv = setInterval(() => { if (job.state === 'ready' || job.state === 'error') { clearInterval(iv); finish(); } }, 250);
      });
    }
    if (job.state === 'error') { json(res, 502, { error: job.error || '转码失败' }); return; }
    if (job.state !== 'ready' || !job.file || !fs.existsSync(job.file)) { res.writeHead(503); res.end('not ready'); return; }
    serveFile(req, res, job.file);
    return;
  }
  if (p === '/api/img') {
    await serveImage(req, res, qs(u).get('u') || '');
    return;
  }
  return json(res, 404, { error: 'unknown api', path: p });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Youmu-Key, Range', 'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS' }); res.end(); return; }
  if (!u.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('优幕专属红果接口服务（仅限优幕客户端调用）'); return; }
  // 优幕专属鉴权：控制接口校验 X-Youmu-Key；播放流/封面接口支持 ?k= 媒体令牌，方便外部播放器与图片标签直接加载。
  const isMedia = u.pathname === '/api/media' || u.pathname === '/api/img';
  const hk = String(req.headers['x-youmu-key'] || '');
  const qk = String(u.searchParams.get('k') || '');
  const authorized = CTRL_KEY && (hk === CTRL_KEY || (isMedia && MEDIA_KEY && (qk === MEDIA_KEY || hk === MEDIA_KEY)));
  if (!authorized) { json(res, 403, { error: { code: 'YMU_FORBIDDEN', message: '仅限优幕客户端鉴权调用' } }); return; }
  try {
    await handleApi(req, res, u);
  } catch (e) {
    const code = (e && e.code) || 'UNKNOWN';
    console.warn('[api] ' + u.pathname + ' failed: ' + code + ' ' + (e && e.message));
    if (!res.headersSent) json(res, 502, { error: { code, message: (e && e.message) || String(e), retryable: (e && e.retryable) || false } });
    else try { res.end(); } catch {}
  }
});

server.keepAliveTimeout = 120e3;
server.requestTimeout = 0;
server.headersTimeout = 120e3;
server.on('error', (e) => { console.error('[server] 启动失败', e && e.code, e && e.message); process.exit(1); });

server.listen(PORT, HOST, () => {
  console.log('[优幕专属红果桥接] 已启动 http://' + HOST + ':' + PORT + ' (鉴权已开启)');
  SDK.getClient().then(async () => { try { await SDK.discover('推荐', ''); console.log('[sdk] 红果推荐已预热'); } catch (e) { console.warn('[sdk] 预热失败', e && e.message); } }).catch((e) => console.warn('[sdk] 初始化失败', e && e.message));
});
process.on('uncaughtException', (e) => console.warn('[server] uncaughtException', e && e.stack || e));
process.on('unhandledRejection', (e) => console.warn('[server] unhandledRejection', (e && e.stack) || e));
