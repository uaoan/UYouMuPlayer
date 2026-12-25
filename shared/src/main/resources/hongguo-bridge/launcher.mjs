// 优幕托管启动器：接管控制台输出到磁盘日志，避免隐藏控制台缓冲占满，并导入专属桥接服务。
import fs from 'node:fs';
import path from 'node:path';
const logDir = process.env.YOUMU_LOG_DIR || process.cwd();
if (process.env.YOUMU_PID_FILE) { try { fs.writeFileSync(process.env.YOUMU_PID_FILE, String(process.pid)); } catch {} }
try { fs.mkdirSync(logDir, { recursive: true }); } catch {}
const out = fs.createWriteStream(path.join(logDir, 'bridge.out.log'), { flags: 'a' });
const err = fs.createWriteStream(path.join(logDir, 'bridge.err.log'), { flags: 'a' });
const fmt = (a) => a.map((x) => { if (typeof x === 'string') return x; try { return JSON.stringify(x); } catch { return String(x); } }).join(' ');
console.log = (...a) => { try { out.write(fmt(a) + '\n'); } catch {} };
console.error = (...a) => { try { err.write(fmt(a) + '\n'); } catch {} };
process.on('uncaughtException', (e) => { try { err.write('UNCAUGHT ' + (e && e.stack || e) + '\n'); } catch {} });
process.on('unhandledRejection', (e) => { try { err.write('UNHANDLED ' + ((e && e.stack) || e) + '\n'); } catch {} });
await import('./server.mjs');
