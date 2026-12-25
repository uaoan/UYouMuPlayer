// 媒体层：真实剧集 MP4 下载 →（受保护流用内容密钥解密）→ ffmpeg 转码为 H.264/AAC 明文 MP4 → 磁盘缓存 → 支持 Range 输出。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createRequire } from 'node:module';
import { CACHE_DIR, resolvePlayback, peekPlayback } from './sdk.mjs';

const require = createRequire(import.meta.url);
let FFMPEG = process.env.YOUMU_FFMPEG_PATH || (() => { try { return require('@ffmpeg-installer/ffmpeg').path; } catch { return ''; } })();
if (!FFMPEG) { try { const cand = path.resolve(__dirname, '..', 'runtime', 'ffmpeg', 'ffmpeg.exe'); if (fs.existsSync(cand)) FFMPEG = cand; } catch {} }
const MEDIA_DIR = path.join(CACHE_DIR, 'media');
const RAW_DIR = path.join(CACHE_DIR, 'raw');
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(RAW_DIR, { recursive: true });

const DEF_ORDER = ['360p', '480p', '540p', '720p', '1080p', '1440p', '2160p'];
const defRank = (d) => { const i = DEF_ORDER.indexOf(String(d || '').toLowerCase()); return i < 0 ? 3 : i; };

/** 按清晰度挑流：优先精确，其次不高于请求的最高档，最后最低档 */
export function pickStream(streams, want) {
  const list = (streams || []).filter((s) => s && s.url && !s.hls && !s.dash);
  if (!list.length) return (streams || [])[0] || null;
  const w = String(want || '720p').toLowerCase();
  const exact = list.find((s) => String(s.definition).toLowerCase() === w);
  if (exact) return exact;
  const wr = defRank(w);
  const lower = list.filter((s) => defRank(s.definition) <= wr).sort((a, b) => defRank(b.definition) - defRank(a.definition));
  if (lower.length) return lower[0];
  return list.sort((a, b) => defRank(a.definition) - defRank(b.definition))[0];
}

const jobs = new Map(); // `${episodeId}|${def}` -> job

function safeName(s) { return String(s).replace(/[^a-zA-Z0-9_-]/g, '_'); }
function finalPathFor(episodeId, def) { return path.join(MEDIA_DIR, `${safeName(episodeId)}_${safeName(def)}.mp4`); }
function tmpPathFor(episodeId, def) { return path.join(MEDIA_DIR, `${safeName(episodeId)}_${safeName(def)}.${process.pid}.part.mp4`); }
function rawPathFor(episodeId, def) { return path.join(RAW_DIR, `${safeName(episodeId)}_${safeName(def)}.raw.mp4`); }

async function existsSize(p) { try { const st = await fsp.stat(p); return st.size; } catch { return 0; } }

async function downloadTo(urls, dest, onProgress, durationSec) {
  let lastErr = null;
  for (const url of urls) {
    if (!url) continue;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 90e3);
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36' } });
      if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
      const total = Number(res.headers.get('content-length')) || 0;
      let got = 0; let lastTick = 0;
      const rs = Readable.fromWeb(res.body);
      rs.on('data', (chunk) => {
        got += chunk.length;
        const now = Date.now();
        if (now - lastTick > 300) {
          lastTick = now;
          const p = total ? got / total : 0;
          onProgress(Math.min(0.22, 0.02 + p * 0.2));
        }
      });
      await pipeline(rs, fs.createWriteStream(dest));
      clearTimeout(timer);
      const size = await existsSize(dest);
      if (size < 10e3) throw new Error('下载内容为空');
      onProgress(0.22);
      return size;
    } catch (e) { lastErr = e; console.warn('[media] 下载失败，尝试备用地址:', e && e.message); }
  }
  throw lastErr || new Error('无可用播放地址');
}

function runFfmpeg({
  input, output, key, durationSec, onProgress, copyOnly }) {
  if (!FFMPEG) { try { const cand = path.resolve(__dirname, '..', 'runtime', 'ffmpeg', 'ffmpeg.exe'); if (fs.existsSync(cand)) FFMPEG = cand; } catch {} }
  if (!FFMPEG) throw new Error('未找到 ffmpeg 转码组件，请稍后重试（组件正在后台准备）');
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
    if (key) args.push('-decryption_key', key);
    args.push('-i', input);
    if (copyOnly) {
      args.push('-c', 'copy');
    } else {
      args.push(
        '-map', '0:v:0?', '-map', '0:a:0?',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p',
        '-vf', "scale='trunc(min(1280,iw)/2)*2':-2",
        '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
        '-profile:v', 'high', '-level', '4.1'
      );
    }
    args.push('-movflags', '+faststart', '-progress', 'pipe:1', output);
    const ff = spawn(FFMPEG, args, { windowsHide: true });
    let errBuf = '';
    let progBuf = '';
    ff.stdout.on('data', (d) => {
      progBuf += d.toString();
      let idx;
      while ((idx = progBuf.indexOf('\n')) >= 0) {
        const line = progBuf.slice(0, idx).trim(); progBuf = progBuf.slice(idx + 1);
        if (line.startsWith('out_time_ms=') || line.startsWith('out_time_us=')) {
          const us = Number(line.split('=')[1]);
          if (durationSec > 0 && isFinite(us)) {
            const ratio = Math.min(1, Math.max(0, us / 1e6 / durationSec));
            onProgress(0.22 + ratio * 0.76);
          }
        }
      }
    });
    ff.stderr.on('data', (d) => { errBuf += d.toString(); if (errBuf.length > 4000) errBuf = errBuf.slice(-4000); });
    ff.on('error', (e) => reject(new Error('ffmpeg 启动失败：' + e.message)));
    ff.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error('ffmpeg 退出码 ' + code + '：' + errBuf.trim().split('\n').slice(-2).join(' ')));
    });
  });
}

/** 准备一集可播放的明文 MP4；返回 job（含 canonicalDef / file / state / progress） */
export function prepare(episodeId, wantDef) {
  const reqDef = String(wantDef || '720p').toLowerCase();
  const probeKey = `${episodeId}|${reqDef}`;
  // 已存在完全匹配的缓存
  let job = jobs.get(probeKey);
  if (job) return job;

  // 已知缓存文件（按实际清晰度）直接命中
  for (const d of [reqDef, ...DEF_ORDER]) {
    const p = finalPathFor(episodeId, d);
    try { if (fs.existsSync(p) && fs.statSync(p).size > 10e3) { job = { episodeId, requestedDef: reqDef, def: d, file: p, state: 'ready', progress: 1 }; jobs.set(probeKey, job); return job; } } catch {}
  }

  job = { episodeId, requestedDef: reqDef, def: null, file: null, state: 'running', progress: 0.01, error: null };
  jobs.set(probeKey, job);
  jobs.set(`${episodeId}|any-${Date.now()}`, job); // 防止同集同清晰度重复触发（按下面 canonical 键再登记）
  runJob(job, reqDef).catch((e) => { job.state = 'error'; job.error = (e && e.message) || String(e); console.warn('[media] 准备失败', episodeId, job.error); });
  return job;
}

async function runJob(job, reqDef) {
  const { episodeId } = job;
  // 复用同集正在进行的其它清晰度任务（避免额度浪费）
  for (const [k, j] of jobs) {
    if (k !== `${episodeId}|${reqDef}` && j.episodeId === episodeId && j.state === 'running' && j._reqDef === reqDef) return;
  }
  job._reqDef = reqDef;
  const pb = peekPlayback(episodeId) || await resolvePlayback(episodeId);
  const stream = pickStream(pb.streams, reqDef);
  if (!stream) throw new Error('没有可用的视频流');
  const def = String(stream.definition || reqDef).toLowerCase();
  job.def = def;
  const canonicalKey = `${episodeId}|${def}`;
  jobs.set(canonicalKey, job);
  const finalPath = finalPathFor(episodeId, def);
  const existed = await existsSize(finalPath);
  if (existed > 10e3) { job.file = finalPath; job.state = 'ready'; job.progress = 1; return; }

  const needKey = !!stream.protected;
  if (needKey && !pb.key) throw new Error('内容密钥不可用：' + (pb.keyError && pb.keyError.message || '未知原因'));

  const raw = rawPathFor(episodeId, def);
  const tmp = tmpPathFor(episodeId, def);
  try {
    const t0 = Date.now();
    const size = await downloadTo([stream.url, stream.backupUrl], raw, (p) => { job.progress = Math.max(job.progress, p); }, pb.duration);
    console.log(`[media] 下载完成 ${episodeId} ${def} ${(size / 1048576).toFixed(1)}MB 耗时${Date.now() - t0}ms`);
    const mobileCopy = process.env.YOUMU_MOBILE_COPY === '1';
    const onProg = (p) => { job.progress = Math.max(job.progress, p); };
    try {
      await runFfmpeg({ input: raw, output: tmp, key: needKey ? pb.key : null, durationSec: pb.duration || 120, onProgress: onProg, copyOnly: mobileCopy });
    } catch (e) {
      if (!mobileCopy) throw e;
      console.warn('[media] 直拷转封装失败，回退完整转码:', e && e.message);
      job.progress = Math.max(job.progress, 0.24);
      await runFfmpeg({ input: raw, output: tmp, key: needKey ? pb.key : null, durationSec: pb.duration || 120, onProgress: onProg, copyOnly: false });
    }
    const outSize = await existsSize(tmp);
    if (outSize < 10e3) throw new Error('转码输出为空');
    await fsp.rename(tmp, finalPath).catch(async () => { await fsp.copyFile(tmp, finalPath); await fsp.unlink(tmp).catch(() => {}); });
    job.file = finalPath; job.state = 'ready'; job.progress = 1;
    console.log(`[media] 转码完成 ${episodeId} ${def} ${(outSize / 1048576).toFixed(1)}MB 总耗时${Date.now() - t0}ms`);
  } finally {
    fsp.unlink(raw).catch(() => {});
    fsp.unlink(tmp).catch(() => {});
  }
}

export function jobStatus(episodeId, wantDef) {
  const def = String(wantDef || '720p').toLowerCase();
  let job = jobs.get(`${episodeId}|${def}`);
  if (!job) {
    // 查任意已就绪缓存
    for (const d of [def, ...DEF_ORDER]) {
      const p = finalPathFor(episodeId, d);
      try { if (fs.existsSync(p)) return { state: 'ready', progress: 1, def: d }; } catch {}
    }
    return { state: 'idle', progress: 0 };
  }
  return { state: job.state, progress: Math.round(Math.min(1, job.progress) * 100) / 100, def: job.def || def, error: job.error || undefined };
}

/** 带 Range 输出明文 MP4 */
export function serveFile(req, res, file) {
  const st = fs.statSync(file);
  const total = st.size;
  const range = req.headers.range;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Cache-Control', 'private, max-age=1800');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let end = m && m[2] ? parseInt(m[2], 10) : total - 1;
    if (!m || (m[1] === '' && m[2] !== '')) { // suffix range
      const suffix = parseInt(m ? m[2] : '0', 10) || 0;
      start = Math.max(0, total - suffix); end = total - 1;
    }
    if (isNaN(start) || start < 0) start = 0;
    if (isNaN(end) || end >= total) end = total - 1;
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${total}` }); res.end(); return; }
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') { res.end(); return; }
    const s = fs.createReadStream(file, { start, end });
    s.on('error', () => res.destroy());
    s.pipe(res);
  } else {
    res.writeHead(200, { 'Content-Length': total });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }
}

export function mediaInfo() {
  let files = 0, bytes = 0;
  try { for (const f of fs.readdirSync(MEDIA_DIR)) { files++; try { bytes += fs.statSync(path.join(MEDIA_DIR, f)).size; } catch {} } } catch {}
  return { files, bytes, ffmpeg: FFMPEG };
}