import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
// usage: node extract-tgz.mjs <input.tgz> <entrySuffix> <outputFile>
const [, , inFile, wantSuffix, outFile] = process.argv;
const buf = zlib.gunzipSync(fs.readFileSync(inFile));
let off = 0, found = false;
while (off + 512 <= buf.length) {
  const hdr = buf.subarray(off, off + 512);
  if (hdr.every((b) => b === 0)) break;
  const name = hdr.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
  const prefix = hdr.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
  const fullName = prefix ? prefix + '/' + name : name;
  const size = parseInt(hdr.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim() || '0', 8) || 0;
  const type = hdr[156];
  if (fullName.endsWith(wantSuffix) && (type === 0 || type === 48)) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, buf.subarray(off + 512, off + 512 + size));
    found = true;
    break;
  }
  off += 512 + Math.ceil(size / 512) * 512;
}
if (!found) { console.error('entry not found: ' + wantSuffix); process.exit(3); }
