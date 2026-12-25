/* ============================================================
 * 红果短剧 × 优幕（UYouMuPlayer）API-1 视频源插件  main.js
 * ------------------------------------------------------------
 * 定位：把红果短剧项目的全部内容能力封装成优幕视频源插件；
 *       不包含任何播放器 / UI 代码，播放与弹幕渲染全部交给优幕。
 *
 * 数据来源：本机红果桥接服务（server/server.mjs，默认 http://127.0.0.1:8765）
 *   - 健康检查    GET /api/health
 *   - 首页/频道   GET /api/home?channel=&cursor=
 *   - 筛选面板    GET /api/filter/panel
 *   - 筛选        GET /api/filter?sel=<json>&cursor=
 *   - 榜单        GET /api/rank?content=&board=&cursor=
 *   - 上新日历    GET /api/updates?date=&cursor=
 *   - 搜索        GET /api/search?q=&cursor=&pageSize=
 *   - 详情        GET /api/series/:id  +  GET /api/episodes?series=
 *   - 取流        GET /api/playback?ep=&def=  /  GET /api/prepare?ep=&def=
 *   - 播放流      GET /api/media?ep=&def=（桥接服务解密+转码后的 H.264/AAC MP4，交给优幕播放器）
 *   - 弹幕        GET /api/danmaku?series=&episode=&startMs=|&cursor=
 *   - 封面        GET /api/img?u=<原封面>（HEIC → JPEG 代理）
 *
 * 协议：优幕 API-1（宿主 shim 提供 host.fetch / host.loadState / host.saveState / host.log 等）
 * 导出：categories / catalogPage / search / detail / resolveMedia / coverAddress / probe
 *       + 弹幕 capability：danmakuIds / danmaku
 * 兼容：运行在 Rhino(ES6) / QuickJS 中，全文使用 ES5 语法，不依赖浏览器 API。
 * 文档：同目录 对接文档.md、对接说明.md
 * ============================================================ */

var EXCLUSIVE_CODE = 'UYouMu-YOU-MU-HG-V1';
var __hgBridgeInfoCache = null;
function bridgeInfo() {
  if (__hgBridgeInfoCache) return __hgBridgeInfoCache;
  if (typeof host === 'undefined' || typeof host.youmuBridgeInfo !== 'function') {
    throw new Error('红果短剧为优幕专属插件，只能在优幕软件（UYouMuPlayer）中使用');
  }
  var info = null;
  try { info = host.youmuBridgeInfo(); } catch (e) { throw new Error('红果桥接服务未就绪：' + ((e && e.message) || e)); }
  if (!info || info.host !== 'UYouMuPlayer' || info.exclusive !== EXCLUSIVE_CODE || !info.baseUrl) {
    throw new Error('宿主环境校验失败：本插件仅限优幕（UYouMuPlayer）专属运行');
  }
  __hgBridgeInfoCache = info;
  return info;
}
// 非优幕宿主直接拒绝加载执行
bridgeInfo();
var PAGE_SIZE = 20;
var DANMAKU_MAX_PAGES = 24;

/* ---------------- 基础工具 ---------------- */
function bridgeBase() {
  return String(bridgeInfo().baseUrl || '').replace(/\/+$/, '');
}
function mediaToken() {
  try { return String(bridgeInfo().mediaKey || ''); } catch (e) { return ''; }
}

function qs(params) {
  var parts = [];
  if (!params) return '';
  for (var k in params) {
    if (!Object.prototype.hasOwnProperty.call(params, k)) continue;
    var v = params[k];
    if (v === undefined || v === null || v === '') continue;
    parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
  }
  return parts.length ? '?' + parts.join('&') : '';
}

function friendlyError(e) {
  var msg = String((e && e.message) || e || '未知错误');
  if (/请求失败|Failed|timed out|timeout|Connect|refused|ECONN|Network|network/i.test(msg)) {
    return new Error('正在连接红果本地桥接服务（' + bridgeBase() + '），如首次启动请稍候数秒重试：' + msg);
  }
  return new Error('红果接口错误：' + msg);
}

function api(path, params, timeoutMs) {
  var url = bridgeBase() + path + qs(params);
  var res = null;
  try {
    res = host.fetch({
      url: url,
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      timeoutMs: timeoutMs || 15000
    });
  } catch (e) {
    throw friendlyError(e);
  }
  if (!res || typeof res.status !== 'number') throw new Error('红果桥接服务返回异常');
  if (res.status < 200 || res.status >= 300) {
    var detail = '';
    try {
      if (typeof res.body === 'string') {
        var errBody = JSON.parse(res.body);
        detail = (errBody && (errBody.error && (errBody.error.message || errBody.error) || errBody.error || errBody.message)) || '';
        if (typeof detail === 'object') detail = JSON.stringify(detail);
      }
    } catch (e2) { detail = String(res.body || '').slice(0, 160); }
    if (!detail && typeof res.body === 'string') detail = res.body.slice(0, 160);
    throw new Error('红果接口 HTTP ' + res.status + (detail ? '：' + detail : ''));
  }
  var data = null;
  try { data = JSON.parse(res.body); } catch (e3) { throw new Error('红果接口返回了无法解析的数据'); }
  if (data && data.error) {
    var m = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
    if (path !== '/api/danmaku' && path !== '/api/prepare') throw new Error('红果接口错误：' + m);
  }
  return data || {};
}

function absoluteUrl(pathOrUrl) {
  var u = String(pathOrUrl || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.indexOf('//') === 0) return 'https:' + u;
  if (u.charAt(0) === '/') return bridgeBase() + u;
  return bridgeBase() + '/' + u;
}

function stripSourcePrefix(id) {
  var s = String(id === undefined || id === null ? '' : id);
  if (s.indexOf(':') > 0) {
    var head = s.substring(0, s.indexOf(':'));
    if (head === 'hongguo' || head === 'hg') s = s.substring(s.indexOf(':') + 1);
  }
  return s;
}

function coverProxy(raw) {
  var u = String(raw || '').trim();
  if (!u) return '';
  if (u.indexOf(bridgeBase() + '/api/img') === 0) return u;
  return bridgeBase() + '/api/img' + qs({ u: u, k: mediaToken() });
}
function withMediaKey(u) {
  var s = String(u || '');
  if (!s || s.indexOf('k=') >= 0) return s;
  return s + (s.indexOf('?') >= 0 ? '&' : '?') + 'k=' + encodeURIComponent(mediaToken());
}

function trimText(s, max) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  if (max && s.length > max) s = s.slice(0, max - 1) + '…';
  return s;
}

/* ---------------- 数据映射 ---------------- */
function remarkOf(d) {
  if (d.right_text) return String(d.right_text);
  if (d.subtitles && d.subtitles.length) return String(d.subtitles[0]);
  if (d.episodes) return '全' + d.episodes + '集';
  if (d.episodeCount) return '全' + d.episodeCount + '集';
  return d.kind || d.category || '';
}

function mapCard(d) {
  if (!d || !d.id) return null;
  var id = String(d.id);
  return {
    id: id,
    sourceId: id,
    title: String(d.title || d.name || ''),
    cover: coverProxy(d.cover || d.coverUrl || d.poster || ''),
    coverReferer: '',
    remark: remarkOf(d),
    subtitle: String(d.kind || d.category || ''),
    tags: d.tags || [],
    onlineDate: '',
    score: d.score_text || d.rating || ''
  };
}

function mapList(list) {
  var out = [];
  if (!list) return out;
  for (var i = 0; i < list.length; i++) {
    var c = mapCard(list[i]);
    if (c) out.push(c);
  }
  return out;
}

/* ---------------- 分页游标（按 源/分类/筛选/关键词 持久化） ---------------- */
function loadPaging() {
  try {
    var raw = host.loadState('paging') || '';
    if (raw) return JSON.parse(raw) || {};
  } catch (e) {}
  return {};
}
function savePaging(o) {
  try { host.saveState('paging', JSON.stringify(o || {})); } catch (e) {}
}
function stableKey(o) {
  if (!o) return '';
  var keys = [];
  for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k) && o[k] !== '' && o[k] !== undefined && o[k] !== null) keys.push(k);
  keys.sort();
  var parts = [];
  for (var i = 0; i < keys.length; i++) parts.push(keys[i] + '=' + o[keys[i]]);
  return parts.join('&');
}

function pagingEntry(paging, key) {
  var e = paging[key];
  if (!e) return null;
  if (typeof e === 'string') return { cursor: e, tail: [] };
  if (typeof e === 'object' && e.cursor) return { cursor: String(e.cursor), tail: e.tail || [] };
  return null;
}

function finishPaging(paging, key, page, raw) {
  var prev = pagingEntry(paging, key);
  var items = raw.items || [];
  if (page > 1 && prev && prev.tail && prev.tail.length) {
    // 服务端分页存在跨页重叠：过滤掉上一页已出现过的条目
    var seen = {};
    for (var i = 0; i < prev.tail.length; i++) seen[prev.tail[i]] = 1;
    var filtered = [];
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      var id = String((it && (it.sourceId || it.id)) || '');
      if (id && seen[id]) continue;
      filtered.push(it);
    }
    items = filtered;
  }
  var tail = [];
  if (page === 1) {
    for (var a = Math.max(0, items.length - 60); a < items.length; a++) {
      var aid = String((items[a] && (items[a].sourceId || items[a].id)) || '');
      if (aid) tail.push(aid);
    }
  } else {
    var merged = (prev && prev.tail ? prev.tail : []).concat(items.map(function (x) { return String((x && (x.sourceId || x.id)) || ''); }));
    var uniq = {}, clean = [];
    for (var b = 0; b < merged.length; b++) { if (merged[b] && !uniq[merged[b]]) { uniq[merged[b]] = 1; clean.push(merged[b]); } }
    tail = clean.slice(Math.max(0, clean.length - 60));
  }
  var hasMore = !!raw.hasMore && !!raw.cursor;
  if (hasMore) paging[key] = { cursor: String(raw.cursor), tail: tail };
  else delete paging[key];
  savePaging(paging);
  return { items: items, hasMore: hasMore };
}

/* ============================================================
 * 1) categories —— 首页分类 / 筛选面板
 * ============================================================ */
function buildFilterGroups() {
  var panel = null;
  try { panel = api('/api/filter/panel', {}, 8000); } catch (e) { panel = null; }
  var groups = [];
  if (panel && panel.rows) {
    for (var i = 0; i < panel.rows.length; i++) {
      var r = panel.rows[i];
      if (!r || !r.key || !r.options || !r.options.length) continue;
      var opts = [];
      for (var j = 0; j < r.options.length; j++) {
        var o = r.options[j];
        if (!o || o.value === undefined || o.value === null || o.value === '') continue;
        opts.push({ value: String(o.value), label: String(o.name || o.label || o.value) });
      }
      if (opts.length) groups.push({ key: String(r.key), name: String(r.name || r.key), options: opts });
    }
  }
  return groups;
}

function buildRankChildren() {
  var children = [];
  try {
    var data = api('/api/rank', {}, 8000);
    var contents = data.contents || [];
    for (var i = 0; i < contents.length; i++) {
      var c = contents[i];
      var boards = c.boards || [];
      for (var j = 0; j < boards.length; j++) {
        var b = boards[j];
        children.push({
          id: 'rank:' + String(c.id) + ':' + String(b.id),
          name: String(b.name || b.id),
          parentId: 'rank',
          group: String(c.name || c.id),
          content: String(c.id),
          board: String(b.id),
          boardName: String(b.name || b.id)
        });
      }
    }
  } catch (e) {}
  return children;
}

function buildUpdateDates() {
  var dates = [];
  try {
    var data = api('/api/updates', {}, 12000);
    dates = data.dates || [];
  } catch (e) {}
  return dates;
}

exports.categories = function (force) {
  var cats = [];
  cats.push({ id: '', name: '首页' });
  cats.push({ id: 'recommend', name: '为你推荐' });
  cats.push({ id: 'updates', name: '最近更新' });
  cats.push({ id: 'drama', name: '短剧' });
  cats.push({ id: 'comic', name: '漫剧' });
  cats.push({ id: 'movie', name: '电影' });
  var rankKids = buildRankChildren();
  cats.push({ id: 'rank', name: '榜单' });
  for (var i = 0; i < rankKids.length; i++) {
    var rk = rankKids[i]; rk.name = (rk.boardName || rk.name); cats.push(rk);
  }
  var groups = buildFilterGroups();
  if (groups.length) cats.push({ id: 'filter', name: '筛选', filters: groups });
  return cats;
};

/* ============================================================
 * 2) catalogPage —— 首页综合 / 为你推荐 / 最近更新 / 榜单 / 筛选
 * ============================================================ */
exports.catalogPage = function (page, category, filters) {
  page = Math.max(1, parseInt(page, 10) || 1);
  var cat = String(category || 'home');
  var flt = (filters && typeof filters === 'object') ? filters : {};
  var paging = loadPaging();
  var key = 'cat:' + cat + '|' + stableKey(flt);
  var cursor = '';
  if (page > 1) {
    var entry = pagingEntry(paging, key);
    cursor = entry ? entry.cursor : '';
    if (!cursor) return { items: [], hasMore: false };
  }
  if (cat === 'home') {
    var hb = api('/api/home-bundle', { cursor: cursor }, 24000);
    return finishPaging(paging, key, page, { items: mapList(hb.items), hasMore: !!hb.hasMore, cursor: hb.cursor || '' });
  }

  var res = null;
  if (cat === 'recommend') {
    res = api('/api/home', { channel: '推荐', cursor: cursor }, 20000);
  } else if (cat === 'comic') {
    res = api('/api/home', { channel: '漫剧', cursor: cursor }, 20000);
  } else if (cat === 'drama') {
    res = api('/api/home', { channel: '短剧', cursor: cursor }, 20000);
  } else if (cat === 'movie') {
    res = api('/api/home', { channel: '电影', cursor: cursor }, 20000);
  } else if (cat === 'rank' || cat.indexOf('rank:') === 0) {
    var content = '';
    var board = '';
    if (cat.indexOf('rank:') === 0) {
      var seg = cat.split(':');
      content = seg[1] || '';
      board = seg[2] || '';
    }
    res = api('/api/rank', { content: content, board: board, cursor: cursor }, 20000);
    var rankItems = [];
    var list = res.items || [];
    for (var r = 0; r < list.length; r++) {
      var it = list[r];
      if (!it || !it.seriesId) continue;
      var card = mapCard({
        id: it.seriesId,
        title: it.title,
        cover: it.cover,
        episodeCount: it.episodeCount,
        kind: (it.rank ? ('No.' + it.rank) : '')
      });
      if (card) {
        card.remark = it.episodeCount ? ('全' + it.episodeCount + '集') : (it.score || '');
        card.subtitle = (it.rank ? ('第 ' + it.rank + ' 名') : '') + (it.change && it.change.places ? ' · ' + (it.change.kind === 'up' ? '↑' : it.change.kind === 'down' ? '↓' : '') + it.change.places : '');
        rankItems.push(card);
      }
    }
    return finishPaging(paging, key, page, { items: rankItems, hasMore: !!res.hasMore, cursor: res.cursor || '' });
  } else if (cat === 'updates') {
    res = api('/api/updates', { date: flt.date || '', cursor: cursor }, 20000);
    var upItems = [];
    var ul = res.items || [];
    for (var u = 0; u < ul.length; u++) {
      var x = ul[u];
      if (!x || !x.id) continue;
      var uc = mapCard({
        id: x.id,
        title: x.title,
        cover: x.cover,
        episodeCount: x.episodeCount,
        kind: (x.categories && x.categories.length ? x.categories[0] : '')
      });
      if (uc) {
        uc.remark = x.note || (x.episodeCount ? ('全' + x.episodeCount + '集') : '上新');
        uc.subtitle = x.online ? '已上线' : trimText(x.publishAt || '', 16);
        upItems.push(uc);
      }
    }
    return finishPaging(paging, key, page, { items: upItems, hasMore: !!res.hasMore, cursor: res.cursor || '' });
  } else if (cat === 'filter') {
    var sel = {};
    for (var fk in flt) {
      if (!Object.prototype.hasOwnProperty.call(flt, fk)) continue;
      var fv = flt[fk];
      if (fv === undefined || fv === null || fv === '') continue;
      if (Object.prototype.toString.call(fv) === '[object Array]') {
        if (fv.length) sel[fk] = fv.map(String);
      } else {
        sel[fk] = [String(fv)];
      }
    }
    res = api('/api/filter', { sel: JSON.stringify(sel), cursor: cursor }, 25000);
    return finishPaging(paging, key, page, { items: mapList(res.items), hasMore: !!res.hasMore, cursor: res.cursor || '' });
  } else {
    res = api('/api/home', { channel: '推荐', cursor: cursor }, 20000);
  }

  return finishPaging(paging, key, page, {
    items: mapList(res.items),
    hasMore: !!res.hasMore,
    cursor: res.cursor || ''
  });
};

/* ============================================================
 * 3) search —— 搜索（/api/search，真实红果搜索）
 * ============================================================ */
exports.search = function (page, query) {
  page = Math.max(1, parseInt(page, 10) || 1);
  var q = String(query || '').trim();
  if (!q) return { items: [], hasMore: false };
  var paging = loadPaging();
  var key = 'search:' + q;
  var cursor = '';
  if (page > 1) {
    var sq = pagingEntry(paging, key);
    cursor = sq ? sq.cursor : '';
    if (!cursor) return { items: [], hasMore: false };
  }
  var res = api('/api/search', { q: q, cursor: cursor, pageSize: PAGE_SIZE }, 20000);
  return finishPaging(paging, key, page, {
    items: mapList(res.items),
    hasMore: !!res.hasMore,
    cursor: res.cursor || ''
  });
};

/* ============================================================
 * 4) detail —— 剧集详情 + 分集章节 + 分季
 * ============================================================ */
exports.detail = function (sourceId) {
  var sid = stripSourcePrefix(sourceId);
  if (!sid) throw new Error('缺少剧集 ID');
  var seriesRes = api('/api/series/' + encodeURIComponent(sid), {}, 20000);
  var d = seriesRes.drama || {};
  var eps = seriesRes.episodes || [];
  if (!eps.length) {
    var epRes = api('/api/episodes', { series: sid }, 20000);
    eps = epRes.episodes || [];
  }
  var chapters = [];
  for (var i = 0; i < eps.length; i++) {
    var ep = eps[i];
    if (!ep || !ep.id) continue;
    var number = parseInt(ep.number, 10) || (i + 1);
    chapters.push({
      id: String(ep.id),
      title: String(ep.title || ('第' + number + '集')),
      currentEpisode: number,
      index: i,
      playable: ep.playable !== false
    });
  }
  if (!chapters.length && d.id) throw new Error('该剧暂无可播放剧集');

  var tags = d.tags || [];
  var heatText = '';
  if (d.heat) {
    heatText = Number(d.heat) >= 10000 ? (Math.round(Number(d.heat) / 1000) / 10) + '万' : String(d.heat);
  }
  var seasons = [];
  if (d.seasons && d.seasons.length) {
    for (var s = 0; s < d.seasons.length; s++) {
      var se = d.seasons[s] || {};
      seasons.push({
        id: String(se.id || ''),
        name: String(se.name || ('第' + (se.index || (s + 1)) + '季')),
        count: Number(se.count) || 0,
        index: Number(se.index) || (s + 1),
        cover: coverProxy(se.cover || '')
      });
    }
  }
  function mapEpList(list) {
    var out = [];
    list = list || [];
    for (var j = 0; j < list.length; j++) {
      var ep = list[j];
      out.push({
        id: String(ep.id),
        title: ep.title || ('第' + (ep.number || (j + 1)) + '集'),
        currentEpisode: Number(ep.number) || (j + 1),
        index: j,
        playable: ep.playable !== false
      });
    }
    return out;
  }
  var bundle = null;
  try { bundle = api('/api/seasons-bundle', { series: sid }, 35000); } catch (e) { bundle = null; }
  var summaryList = [];
  var seasonGroups = [];
  var reserveCards = [];
  var seenIds = {};
  function pushSeasonMeta(meta, rawEps) {
    var seId = String(meta.id || '');
    if (!seId || seenIds[seId]) return;
    seenIds[seId] = true;
    var idx = Number(meta.index) || (summaryList.length + 1);
    var seTitle = meta.title || meta.name || (d.title || '');
    var cnt = Number(meta.count) || (rawEps ? rawEps.length : 0);
    var isReserve = meta.isReserve !== undefined ? !!meta.isReserve : cnt <= 0;
    var chList = rawEps ? mapEpList(rawEps) : (seId === sid ? chapters : []);
    if (chList.length) cnt = chList.length;
    var cov = coverProxy(meta.cover || d.cover || '');
    var isCur = seId === sid || !!meta.current;
    summaryList.push({
      id: seId, name: meta.name || ('第' + idx + '季'), title: seTitle, index: idx, count: cnt,
      cover: cov, isReserve: isReserve, playable: !isReserve, followCount: Number(meta.followCount) || 0, current: isCur
    });
    if (!isReserve) {
      var gd = {
        id: 'hongguo:' + seId, sourceId: seId, title: seTitle, cover: cov,
        remark: cnt > 0 ? ('全' + cnt + '集') : (d.remark || ''),
        totalEpisode: cnt, channelName: '红果短剧', kind: d.kind || '短剧', category: d.category || ''
      };
      seasonGroups.push({
        source: 'hongguo', sourceId: seId, name: meta.name || ('第' + idx + '季'), seasonIndex: idx,
        drama: gd, chapters: chList, isReserve: false
      });
    } else {
      seasonGroups.push({
        source: 'hongguo', sourceId: seId, name: meta.name || ('第' + idx + '季'), seasonIndex: idx,
        drama: { id: 'hongguo:' + seId, sourceId: seId, title: seTitle, cover: cov, remark: '预约', channelName: '红果短剧' },
        chapters: [], isReserve: true
      });
      reserveCards.push({
        id: seId, title: seTitle, seasonName: meta.name || ('第' + idx + '季'), index: idx,
        cover: cov, count: 0, followCount: Number(meta.followCount) || 0,
        badge: '预约', note: Number(meta.followCount) > 0 ? (fmtCountLike(meta.followCount) + '人预约') : '即将上线 · 敬请期待'
      });
    }
  }
  function fmtCountLike(n) {
    n = Number(n) || 0;
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return String(n);
  }
  if (bundle && Array.isArray(bundle.seasons) && bundle.seasons.length) {
    for (var i = 0; i < bundle.seasons.length; i++) {
      var bs = bundle.seasons[i];
      var rEps = (bundle.episodesMap && bundle.episodesMap[bs.id]) || (bs.id === sid ? res.episodes : null);
      pushSeasonMeta(bs, rEps);
    }
    if (Array.isArray(bundle.reserveItems) && bundle.reserveItems.length) {
      // Prefer server precomputed notes
      reserveCards = [];
      for (var ri = 0; ri < bundle.reserveItems.length; ri++) {
        var rr = bundle.reserveItems[ri];
        reserveCards.push({
          id: String(rr.id), title: rr.title || ('第' + rr.index + '季'), seasonName: rr.seasonName || ('第' + rr.index + '季'),
          index: rr.index || (ri + 1), cover: coverProxy(rr.cover || ''), count: 0,
          followCount: rr.followCount || 0, badge: '预约', note: rr.note || '即将上线 · 敬请期待'
        });
      }
    }
  } else {
    var rawS = Array.isArray(d.seasons) ? d.seasons : [];
    for (var k = 0; k < rawS.length; k++) {
      var xs = rawS[k];
      pushSeasonMeta({
        id: xs.id, index: xs.index, name: xs.name || ('第' + (xs.index || (k + 1)) + '季'),
        title: xs.name || d.title, cover: xs.cover, count: xs.count || 0, isReserve: (xs.count || 0) <= 0
      }, String(xs.id) === sid ? res.episodes : null);
    }
    if (!summaryList.length) {
      pushSeasonMeta({ id: sid, index: 1, name: '第1季', title: d.title, cover: d.cover, count: chapters.length, isReserve: chapters.length === 0 }, res.episodes);
    }
  }
  var summaryOnly = summaryList.map(function (s) {
    return { id: s.id, name: s.name, title: s.title, index: s.index, count: s.count, cover: s.cover, isReserve: s.isReserve, playable: s.playable, followCount: s.followCount, current: s.current };
  });
  for (var gi = 0; gi < seasonGroups.length; gi++) seasonGroups[gi].drama.seasons = summaryOnly;
  var drama = {
    id: 'hongguo:' + sid,
    sourceId: sid,
    title: d.title || '',
    cover: coverProxy(d.cover || ''),
    remark: d.right_text || ('全' + (d.episodes || chapters.length || 0) + '集'),
    desc: d.description || '',
    totalEpisode: Number(d.episodes) || chapters.length || 0,
    seasons: summaryOnly,
    albumId: (bundle && bundle.albumId) || d.related_album_id || '',
    seasonCount: summaryOnly.length || 1
  };
  return { drama: drama, chapters: chapters, seasons: summaryOnly, seasonGroups: seasonGroups, reserveCards: reserveCards };
};

/* ============================================================
 * 5) resolveMedia —— 真实片源取流（交给优幕自带播放器播放）
 *    返回 { url, type, mimeType, duration, definition, qualities, headers, referer }
 * ============================================================ */
function normalizeDef(def) {
  var s = String(def || '').toLowerCase();
  if (!s) return '720p';
  if (s === '2k') return '1440p';
  if (s === '4k') return '2160p';
  if (/^\d+$/.test(s)) return s + 'p';
  if (s.charAt(s.length - 1) !== 'p') s += 'p';
  return s;
}

exports.resolveMedia = function (task) {
  task = task || {};
  var chapter = task.chapter || {};
  var epId = stripSourcePrefix(chapter.id || chapter.episodeId || task.episodeId || '');
  if (!epId) throw new Error('缺少播放分集 ID');
  var wantDef = normalizeDef(task.definition || task.quality || '720p');
  var pb = api('/api/playback', { ep: epId, def: wantDef }, 20000);
  if (!pb || !pb.mediaUrl) throw new Error('红果没有返回可用的播放地址');
  var def = pb.def || wantDef;
  // 提前触发准备（下载真实片源 + 解密 + 转码），让 /api/media 首次请求更快返回
  try { api('/api/prepare', { ep: epId, def: def }, 8000); } catch (e) {}
  var mediaUrl = withMediaKey(absoluteUrl(pb.mediaUrl));
  return {
    url: mediaUrl,
    type: 'mp4',
    mimeType: 'video/mp4',
    hls: false,
    duration: (Number(pb.duration) || 0) * 1000,
    definition: def,
    qualities: (pb.qualities || []).map(function (q) {
      return { definition: String(q.definition || ''), width: q.width || 0, height: q.height || 0, size: q.size || 0, codec: q.codec || '' };
    }),
    headers: {},
    referer: ''
  };
};

/* ============================================================
 * 6) coverAddress —— 封面走红果桥接服务代理（HEIC → JPEG，可带鉴权）
 * ============================================================ */
exports.coverAddress = function (drama, sourceId) {
  var raw = '';
  if (drama && typeof drama === 'object') raw = drama.cover || drama.coverUrl || drama.poster || drama.pic || '';
  else raw = drama || '';
  raw = String(raw || '');
  if (!raw) return '';
  // 已经是本机代理地址则直接返回
  if (raw.indexOf(bridgeBase() + '/api/img') === 0) return raw;
  return coverProxy(raw);
};

/* ============================================================
 * 7) 弹幕 capability —— 真实红果弹幕，由优幕弹幕引擎渲染
 *    danmakuIds(task) -> { series, video }
 *    danmaku(series, video, startMs, durationMs) -> [{ t, text, mode, color }]
 * ============================================================ */
exports.danmakuIds = function (task) {
  task = task || {};
  var chapter = task.chapter || {};
  var video = stripSourcePrefix(chapter.id || chapter.episodeId || '');
  if (!video) return null;
  var series = '';
  var rawDrama = String(task.dramaId || '');
  if (rawDrama.indexOf(':') > 0) series = stripSourcePrefix(rawDrama);
  else if (rawDrama) series = rawDrama;
  if (!series) series = String(chapter.seriesId || task.seriesId || '');
  if (!series) {
    // 没有剧集 ID 时，尝试从任务携带的详情里反查所属剧集
    try {
      var detailTask = task.detail || null;
      if (detailTask && detailTask.seriesId) series = String(detailTask.seriesId);
    } catch (e) {}
  }
  if (!series) return null;
  return { series: series, video: video };
};

exports.danmaku = function (series, video, startMs, durationMs) {
  var sid = stripSourcePrefix(series);
  var epId = stripSourcePrefix(video);
  if (!sid || !epId) return [];
  var all = [];
  var seen = {};
  var limit = Math.max(0, parseInt(durationMs, 10) || 0);
  var offset = Math.max(0, parseInt(startMs, 10) || 0);
  var cursor = '';
  var pages = 0;
  while (pages < DANMAKU_MAX_PAGES) {
    pages++;
    // openhongguo：第一页用 startMs，后续用上一页返回的 cursor（Cursor 与 StartMs 只能给一个）
    var query = { series: sid, episode: epId };
    if (cursor) query.cursor = cursor; else query.startMs = offset;
    var page = api('/api/danmaku', query, 15000);
    var items = (page && page.items) || [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.text) continue;
      var t = Number(it.t);
      if (!isFinite(t) || t < 0) continue;
      if (limit > 0 && t * 1000 > limit) continue;
      var key = Math.round(t * 100) + '|' + it.text;
      if (seen[key]) continue;
      seen[key] = 1;
      all.push({ t: t, text: String(it.text), mode: 1, color: 16777215 });
    }
    if (!page || !page.hasMore) break;
    var nextCursor = page.cursor || '';
    if (!nextCursor || nextCursor === cursor) break;
    if (limit > 0 && (Number(page.endMs) || 0) >= limit) break;
    cursor = nextCursor;
  }
  return all;
};

/* 供优幕「数据源检测」/ catalogState 可选能力使用 */
exports.probe = function () {
  var h = api('/api/health', {}, 4000);
  return { ok: !!h.ok, version: h.version || '' };
};