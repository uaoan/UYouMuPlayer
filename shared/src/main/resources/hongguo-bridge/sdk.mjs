// 数据层：封装官方 openhongguo（WASM）SDK，带内存 + 磁盘缓存、并发去重、失败兜底。
import { createClient } from 'openhongguo';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_DIR = __dirname;
export const CACHE_DIR = process.env.YOUMU_CACHE_DIR ? path.resolve(process.env.YOUMU_CACHE_DIR) : path.join(__dirname, 'cache');
const API_CACHE_DIR = path.join(CACHE_DIR, 'api');
await fs.mkdir(API_CACHE_DIR, { recursive: true });

let clientPromise = null;
export function getClient() {
  if (!clientPromise) {
    clientPromise = createClient({ profile: path.join(SERVER_DIR, 'profile.json'), timeoutMs: 15000, retryAttempts: 1 }).then((c) => {
      console.log('[sdk] 匿名设备已就绪');
      return c;
    }).catch((e) => { clientPromise = null; throw e; });
  }
  return clientPromise;
}

const mem = new Map();      // key -> { at, data }
const inflight = new Map(); // key -> Promise
const TTL = {
  discover: 5 * 60e3,
  search: 10 * 60e3,
  suggest: 10 * 60e3,
  hotSearch: 10 * 60e3,
  series: 30 * 60e3,
  episodes: 30 * 60e3,
  seasons: 60 * 60e3,
  recommend: 30 * 60e3,
  rank: 3 * 60e3,
  filterPanel: 60 * 60e3,
  filter: 10 * 60e3,
  updates: 10 * 60e3,
  danmaku: 30 * 60e3,
  playback: 0,
};
const DISK_TTL = {
  discover: 30 * 60e3,
  search: 30 * 60e3,
  hotSearch: 30 * 60e3,
  series: 6 * 3600e3,
  episodes: 6 * 3600e3,
  seasons: 12 * 3600e3,
  recommend: 6 * 3600e3,
  rank: 10 * 60e3,
  filterPanel: 12 * 3600e3,
  filter: 30 * 60e3,
  updates: 20 * 60e3,
};
const cacheFile = (key) => path.join(API_CACHE_DIR, crypto.createHash('sha1').update(key).digest('hex') + '.json');

async function diskGet(key, ttl) {
  if (!ttl) return null;
  try {
    const st = await fs.stat(cacheFile(key));
    if (Date.now() - st.mtimeMs > ttl) return null;
    return JSON.parse(await fs.readFile(cacheFile(key), 'utf8'));
  } catch { return null; }
}
async function diskGetStale(key, maxAgeMs) {
  try {
    const st = await fs.stat(cacheFile(key));
    if (Date.now() - st.mtimeMs > maxAgeMs) return null;
    return JSON.parse(await fs.readFile(cacheFile(key), 'utf8'));
  } catch { return null; }
}
async function diskSet(key, data) {
  try { await fs.writeFile(cacheFile(key), JSON.stringify(data)); } catch {}
}

/** 带缓存的 SDK 调用：key 形如 discover:推荐:''，fn(client) 返回数据 */
export async function cached(kind, key, fn, opts = {}) {
  const full = kind + ':' + key;
  const ttl = opts.ttl != null ? opts.ttl : (TTL[kind] || 60e3);
  const hit = mem.get(full);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  if (!opts.noDisk) {
    const d = await diskGet(full, opts.diskTtl != null ? opts.diskTtl : DISK_TTL[kind]);
    if (d != null) { mem.set(full, { at: Date.now(), data: d }); return d; }
    // Stale-while-revalidate: serve last good disk cache immediately on app restart and refresh in background.
    if (opts.allowStale !== false) {
      const stale = await diskGetStale(full, opts.staleMaxMs != null ? opts.staleMaxMs : 7 * 24 * 3600e3);
      if (stale != null) {
        mem.set(full, { at: Date.now(), data: stale });
        if (!inflight.has(full)) {
          const bg = (async () => {
            try {
              const client = await getClient();
              const data = await fn(client);
              mem.set(full, { at: Date.now(), data });
              await diskSet(full, data);
            } catch {} finally { inflight.delete(full); }
          })();
          inflight.set(full, bg);
        }
        return stale;
      }
    }
  }
  if (inflight.has(full)) return inflight.get(full);
  const p = (async () => {
    const client = await getClient();
    const data = await fn(client);
    mem.set(full, { at: Date.now(), data });
    if (!opts.noDisk) await diskSet(full, data);
    return data;
  })().finally(() => inflight.delete(full));
  inflight.set(full, p);
  return p;
}
export function peekCache(kind, key, maxAgeMs) {
  const full = kind + ':' + key;
  const hit = mem.get(full);
  if (hit && (!maxAgeMs || Date.now() - hit.at < maxAgeMs)) return hit.data;
  return null;
}

/* ---------------- 映射工具 ---------------- */
const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
export function fmtCount(n) {
  n = Number(n) || 0;
  if (n >= 1e8) return (n / 1e8).toFixed(n >= 1e9 ? 1 : 2) + '亿';
  if (n >= 1e4) return (n / 1e4).toFixed(n >= 1e5 ? 0 : 1) + '万';
  return String(n);
}
export function kindForContentType(v) {
  if (v === 1004) return '漫剧';
  if (v === 5) return '电影';
  if (v === 6) return '电视剧';
  if (v === 1002 || v === 1001) return '短剧';
  return '短剧';
}
/** 把 SDK 的 Series / SeriesSummary / RankItem 统一映射成前端的 Drama DTO */
export function mapDrama(s) {
  if (!s) return null;
  const kind = kindForContentType(s.content_type || 0);
  const rows = Array.isArray(s.rows) ? s.rows : [];
  const infoTags = rows.filter((r) => r.kind === 3 || r.kind === 40).map((r) => r.text).filter(Boolean);
  const seasonRow = rows.find((r) => r.kind === 0 || r.kind === 43);
  const cat = (s.categories && s.categories[0]) || (s.category && s.category.trim()) || infoTags[0] || kind;
  const follow = Number(s.follow_count) || 0;
  const heat = Number(s.heat) || 0;
  return {
    id: String(s.id || s.series_id || ''),
    title: s.title || '',
    kind,
    category: cat,
    tags: [...new Set([cat, ...(s.categories || []), ...infoTags, ...((s.subtitles || []).filter((x) => x && !/热度|全\d+集|更新至|完结/.test(x)))])].slice(0, 6),
    episodes: Number(s.episode_count) || (Array.isArray(s.episodes) ? s.episodes.length : 0),
    description: s.description || '',
    cover: s.cover_url || '',
    badge: '',
    viewers: follow > 0 ? fmtCount(follow) : (heat > 0 ? '热度' + fmtCount(heat) : ''),
    rating: 0,
    heat,
    follow_count: follow,
    play_count: Number(s.play_count) || 0,
    is_multi_season: !!s.is_multi_season,
    season_index: Number(s.season_index) || 0,
    related_album_id: s.related_album_id || '',
    right_text: s.right_text || '',
    subtitles: s.subtitles || [],
    season_label: seasonRow ? seasonRow.text : '',
    content_type: Number(s.content_type) || 0,
    score_text: s.score || '',
  };
}
export function mapEpisode(e) {
  return { id: String(e.id), number: Number(e.number) || 0, title: e.title || `第${e.number}集`, playable: e.playable !== false };
}

/* ---------------- 业务接口 ---------------- */
export const CHANNELS = { '推荐': '', '漫剧': '漫剧', '短剧': '真人剧', '电影': '电影', '电视剧': '电视剧', '找剧': '找剧' };

export async function discover(label, cursor) {
  const channel = CHANNELS[label] != null ? CHANNELS[label] : '';
  try {
    return await cached('discover', label + '|' + (cursor || ''), async (c) => {
      const page = await c.discover({ channel, cursor: cursor || undefined });
      const mapped = (page.items || []).map(mapDrama).filter((d) => d && d.id);
      // 频道上下文修正类型（discover 返回的条目常常不带 content_type）
      if (label === '漫剧' || label === '电影' || label === '短剧') {
        mapped.forEach((d) => {
          const want = label === '短剧' ? '短剧' : label;
          if (d.kind !== want) { if (!d.category || d.category === d.kind || d.category === '短剧') d.category = want; d.kind = want; }
        });
      }
      return { items: mapped, cursor: page.cursor || '', hasMore: !!page.has_more };
    });
  } catch (e) {
    console.warn('[discover] 失败', label, e && e.message);
    // 失败时优先回退到磁盘里的旧缓存（最多 7 天），没有旧缓存则把错误抛给前端重试
    const stale = await diskGet('discover:' + label + '|' + (cursor || ''), 7 * 24 * 3600e3);
    if (stale && stale.items && stale.items.length) return stale;
    throw e;
  }
}

export async function search(q, cursor, pageSize) {
  const key = q + '|' + (cursor || '') + '|' + (pageSize || 20);
  return cached('search', key, async (c) => {
    const page = await c.search(q, { cursor: cursor || undefined, pageSize: pageSize || 20 });
    const items = (page.items || []).filter((s) => s && s.id);
    // 搜索接口不带封面/类型，用批量详情补齐（每页返回的条目全部补齐，分块请求）
    let details = {};
    try {
      for (let i = 0; i < items.length; i += 10) {
        const chunk = items.slice(i, i + 10).map((s) => s.id);
        if (!chunk.length) continue;
        const batch = await c.getSeriesBatch(chunk);
        for (const d of batch || []) if (d && d.series) details[d.series.id] = d.series;
      }
    } catch (e) { console.warn('[search] 批量详情失败', e && e.message); }
    const dramas = items.map((s) => {
      const det = details[s.id] || {};
      const m = mapDrama({ ...s, ...det, episode_count: s.episode_count || det.episode_count });
      if (det.cover_url) m.cover = det.cover_url;
      return m;
    }).filter((d) => d.episodes > 0); // 过滤掉帖子 / UGC 视频
    const hasMore = !!page.has_more && page.cursor != null && String(page.cursor) !== '';
    return { items: dramas, cursor: page.cursor || '', hasMore };
  });
}

export async function suggest(q) {
  const data = await cached('suggest', q, async (c) => {
    const list = await c.suggest(q);
    return (list || []).map((s) => ({ text: s.text, keyword: s.keyword || '', kind: s.kind || 0 }));
  }, { noDisk: true, ttl: 5 * 60e3 });
  return { items: data };
}

export async function hotSearch() {
  return cached('hotSearch', 'all', async (c) => {
    const hs = await c.hotSearch();
    const boards = (hs.boards || []).map((b) => ({
      name: b.name,
      items: (b.items || []).map((it) => ({ word: it.title, heat: it.search_score || it.heat || '', seriesId: it.series_id || '', tag: it.tag || '', cover: it.cover_url || '' })),
      topics: (b.topics || []).map((t) => ({ word: t.title, heat: t.heat || '', query: t.query || t.title, seriesId: '' })),
    }));
    const guesses = (hs.guesses || []).map((it) => ({ word: it.title, heat: it.search_score || it.heat || '', seriesId: it.series_id || '', cover: it.cover_url || '' }));
    const hot = boards.find((b) => b.items.length) || boards[0] || { items: [] };
    return { guesses, boards, hotWords: hot.items };
  });
}

async function episodesFor(c, seriesId) {
  try {
    const p = await c.listEpisodes(seriesId, { pageSize: 100 });
    if (p && Array.isArray(p.items) && p.items.length) return p.items;
  } catch (e) { /* 部分多季剧 listEpisodes 解析失败，回退批量详情 */ }
  try {
    const batch = await c.getSeriesBatch([seriesId]);
    const eps = batch && batch[0] && batch[0].episodes;
    if (Array.isArray(eps)) return eps;
  } catch (e) { console.warn('[episodes] batch 失败', seriesId, e && e.message); }
  return [];
}

export async function episodes(seriesId) {
  return cached('episodes', seriesId, async (c) => {
    const list = await episodesFor(c, seriesId);
    return { episodes: list.map(mapEpisode) };
  });
}

export async function series(id) {
  const core = await cached('series', id, async (c) => {
    const s = await c.getSeries(id);
    const drama = mapDrama(s);
    // 多季：读取合集列出各季
    let seasons = null;
    if (s.is_multi_season && s.related_album_id) {
      try {
        const album = await c.seasons(id);
        const list = (album && album.seasons) || [];
        if (list.length > 1) {
          seasons = list.map((x, i) => ({
            id: String(x.series_id), name: x.title || `第${x.index || i + 1}季`, count: Number(x.episode_count) || 0,
            index: Number(x.index) || i + 1, cover: x.cover_url || '',
          }));
        }
      } catch (e) { console.warn('[series] seasons 失败', id, e && e.message); }
    }
    if (seasons && seasons.length) {
      drama.seasons = seasons;
      drama.seasonCount = seasons.length;
      drama.totalEpisodes = seasons.reduce((a, b) => a + (b.count || 0), 0);
    } else {
      drama.seasons = null;
      drama.seasonCount = 1;
      drama.totalEpisodes = drama.episodes;
    }
    const eps = await episodesFor(c, id);
    return { drama, seasons: seasons || null, episodes: eps.map(mapEpisode) };
  }, { ttl: 30 * 60e3, diskTtl: 6 * 3600e3 });
  // 相关推荐单独缓存：失败时不污染剧集主缓存，并优先回退旧缓存
  let related = [];
  try {
    related = await cached('recommend', id, async (c) => {
      const rec = await c.seriesRecommend(id);
      return (rec && rec.items || []).map(mapDrama).filter((d) => d && d.id && d.id !== id).slice(0, 12);
    }, { ttl: 30 * 60e3, diskTtl: 6 * 3600e3 });
  } catch (e) {
    console.warn('[series] recommend 失败', id, e && e.message);
    related = (await diskGet('recommend:' + id, 7 * 24 * 3600e3)) || [];
  }
  return { ...core, related };
}

export async function seasonsBundle(seriesId) {
  seriesId = String(seriesId || '');
  if (!seriesId) throw new Error('缺少剧 ID');
  return cached('seasonBundle', seriesId, async (c) => {
    const s = await c.getSeries(seriesId);
    let album = null;
    if (s.related_album_id) {
      album = await c.getAlbum(s.related_album_id).catch(() => null);
      if (!album || !Array.isArray(album.seasons) || !album.seasons.length) {
        album = await c.seasons(seriesId).catch(() => album);
      }
    }
    if (!album || !Array.isArray(album.seasons) || !album.seasons.length) {
      album = await c.seasons(seriesId).catch(() => null);
    }
    const rawList = (album && Array.isArray(album.seasons)) ? album.seasons.slice() : [];
    const singleCur = () => {
      const cnt = Number(s.episode_count) || 0;
      const idx = Number(s.season_index) || 1;
      return {
        seasons: [{ id: seriesId, index: idx, name: '第' + idx + '季', title: s.title || '', cover: s.cover_url || '', count: cnt, followCount: Number(s.follow_count) || 0, isReserve: cnt <= 0, current: true }],
        reserveItems: cnt <= 0 ? [{ id: seriesId, title: s.title || '', cover: s.cover_url || '', index: idx, seasonName: '第' + idx + '季', followCount: Number(s.follow_count) || 0, badge: '预约', note: (Number(s.follow_count) || 0) > 0 ? fmtCount(s.follow_count) + '人预约' : '即将上线 · 敬请期待' }] : [],
        episodesMap: {}
      };
    };
    if (!rawList.length) {
      const out = singleCur();
      return { seriesId, albumId: s.related_album_id || '', seasons: out.seasons, reserveItems: out.reserveItems, episodesMap: out.episodesMap };
    }
    rawList.sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0));
    const ids = rawList.map((x) => String(x.series_id || x.id || '')).filter(Boolean);
    const detailMap = {}, epsRawMap = {};
    for (let i = 0; i < ids.length; i += 10) {
      try {
        const batch = await c.getSeriesBatch(ids.slice(i, i + 10));
        for (const b of batch || []) {
          if (b && b.series && b.series.id) {
            detailMap[String(b.series.id)] = b.series;
            if (Array.isArray(b.episodes) && b.episodes.length) epsRawMap[String(b.series.id)] = b.episodes;
          }
        }
      } catch (e) { console.warn('[seasonBundle] batch 失败', e && e.message); }
    }
    const seasons = [];
    for (let i = 0; i < rawList.length; i++) {
      const x = rawList[i];
      const id = String(x.series_id || x.id || '');
      if (!id) continue;
      const det = detailMap[id] || {};
      const index = Number(x.index) || i + 1;
      const cnt = Number(det.episode_count != null ? det.episode_count : x.episode_count) || 0;
      const subText = ((det.subtitles || []).join(' ') + ' ' + (det.right_text || '') + ' ' + (x.title || ''));
      const isReserve = cnt <= 0 || /预约|待播|未上线/.test(subText);
      seasons.push({
        id, index, name: '第' + index + '季', title: det.title || x.title || '',
        cover: det.cover_url || x.cover_url || '',
        count: isReserve ? 0 : cnt,
        followCount: Number(det.follow_count) || 0,
        isReserve: isReserve, current: id === seriesId
      });
    }
    if (!seasons.some((z) => z.id === seriesId)) {
      const cnt = Number(s.episode_count) || 0;
      seasons.push({ id: seriesId, index: Number(s.season_index) || 1, name: '第' + (Number(s.season_index) || 1) + '季', title: s.title || '', cover: s.cover_url || '', count: cnt, followCount: Number(s.follow_count) || 0, isReserve: cnt <= 0, current: true });
      seasons.sort((a, b) => a.index - b.index);
    }
    const playable = seasons.filter((z) => !z.isReserve).slice(0, 30);
    let cursor = 0;
    async function worker() {
      while (cursor < playable.length) {
        const se = playable[cursor++];
        let list = epsRawMap[se.id] || null;
        if (!list || !list.length) list = await episodesFor(c, se.id);
        if (list && list.length) { se.count = list.length; se.episodes = list.map(mapEpisode); }
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    const episodesMap = {};
    const reserveItems = [];
    for (const se of seasons) {
      if (se.episodes) { episodesMap[se.id] = se.episodes; delete se.episodes; }
      if (se.isReserve) {
        reserveItems.push({
          id: se.id, title: se.title, cover: se.cover, index: se.index, seasonName: se.name,
          followCount: se.followCount, badge: '预约',
          note: se.followCount > 0 ? (fmtCount(se.followCount) + '人预约') : '即将上线 · 敬请期待'
        });
      }
    }
    return { seriesId, albumId: (album && album.id) || s.related_album_id || '', seasons, reserveItems, episodesMap };
  }, { ttl: 15 * 60e3, diskTtl: 3 * 3600e3 });
}

export async function danmaku(seriesId, episodeId, startMs) {
  const key = seriesId + '|' + episodeId + '|' + (startMs || 0);
  return cached('danmaku', key, async (c) => {
    const page = await c.listDanmaku(seriesId, episodeId, { startMs: startMs || 0, pageSize: 90 });
    const items = (page.items || []).map((d) => ({ t: (Number(d.offset_ms) || 0) / 1000, text: d.text || '', likes: d.likes || 0 }));
    return { items, hasMore: !!page.has_more, cursor: page.cursor || '', startMs: page.start_ms || 0, endMs: page.end_ms || 0, total: page.total || 0 };
  }, { ttl: 10 * 60e3, diskTtl: 3600e3 });
}

export async function rank(content, board, cursor) {
  const key = (content || '') + '|' + (board || '') + '|' + (cursor || '');
  return cached('rank', key, async (c) => {
    const r = await c.shortRank({ content: content || undefined, board: board || undefined, cursor: cursor || undefined });
    return {
      content: r.content || '', board: r.board || '',
      contents: (r.contents || []).map((x) => ({ id: x.id, name: x.name, boards: (x.boards || []).map((b) => ({ id: b.id, name: b.name, selected: !!b.selected })) })),
      items: (r.items || []).map((it) => ({
        rank: it.position || it.rank || 0, seriesId: it.series_id || '', title: it.title || '', cover: it.cover_url || '',
        score: it.score || '', episodeCount: it.episode_count || 0, actor: it.actor || '', promoted: !!it.promoted,
        change: it.change ? { kind: it.change.kind, places: it.change.places || 0 } : null,
      })),
      hasMore: !!r.has_more, cursor: r.cursor || '',
    };
  });
}

export async function filterPanel(genre) {
  return cached('filterPanel', genre || '', async (c) => {
    const rows = await c.shortFilterPanel(genre || undefined);
    return { rows: (rows || []).map((r) => ({ key: r.key, name: r.name, options: (r.options || []).map((o) => ({ name: o.name, value: o.value })) })) };
  });
}

export async function filter(selections, cursor) {
  const selStr = JSON.stringify(selections || {});
  return cached('filter', selStr + '|' + (cursor || ''), async (c) => {
    const r = await c.shortFilter({ selections: selections || {}, cursor: cursor || undefined });
    return { items: (r.items || []).map(mapDrama).filter((d) => d && d.id), hasMore: !!r.has_more, cursor: r.cursor || '' };
  });
}

export async function updates(date, cursor) {
  const key = (date || '') + '|' + (cursor || '');
  return cached('updates', key, async (c) => {
    const p = await c.newReleases({ date: date || undefined, cursor: cursor || undefined });
    return {
      date: p.date || '', dates: p.dates || [],
      items: (p.items || []).map((it) => ({
        id: String(it.series_id), title: it.title || '', description: it.description || '', cover: it.cover_url || '',
        episodeCount: it.episode_count || 0, online: !!it.online, publishAt: it.publish_at || '', heat: it.heat || '', note: it.note || '', categories: it.categories || [],
      })),
      hasMore: !!p.has_more, cursor: p.cursor || '',
    };
  });
}

/* ---------------- 播放地址解析（带短期缓存，省匿名额度） ---------------- */
const playbackCache = new Map(); // episodeId -> { at, data }
export function peekPlayback(episodeId) {
  const e = playbackCache.get(episodeId);
  if (!e) return null;
  if (e.data.expiresAt && e.data.expiresAt - Math.floor(Date.now() / 1000) < 20) return null;
  // 缓存的 URL 一般几小时有效，这里保守 8 分钟
  if (Date.now() - e.at > 8 * 60e3) return null;
  return e.data;
}
export async function resolvePlayback(episodeId) {
  const hit = peekPlayback(episodeId);
  if (hit) return hit;
  const client = await getClient();
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await client.resolvePlayback(episodeId);
      if (r && r.playback && Array.isArray(r.playback.streams) && r.playback.streams.some((s) => s && s.url)) {
        const data = {
          episodeId, protected: !!r.playback.protected, duration: Number(r.playback.duration_seconds) || 0,
          expiresAt: Number(r.playback.expires_at) || 0, key: (r.contentKey && r.contentKey.key) || '',
          keyError: r.contentKeyError || null,
          streams: r.playback.streams.filter((s) => s && s.url).map((s) => ({
            definition: s.definition || '360p', quality: s.quality || '', codec: s.codec || '', width: s.width || 0, height: s.height || 0,
            size: s.size || 0, url: s.url, backupUrl: s.backup_url || '', hls: !!s.hls, dash: !!s.dash, protected: !!s.protected, encryption: s.encryption || '',
          })),
        };
        playbackCache.set(episodeId, { at: Date.now(), data });
        return data;
      }
      lastErr = new Error('播放地址为空');
    } catch (e) { lastErr = e; }
    await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
  }
  throw lastErr || new Error('resolvePlayback failed');
}