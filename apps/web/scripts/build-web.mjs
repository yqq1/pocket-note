import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { build as viteBuild } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(WEB_ROOT, '../..');
const DIST_DIR = path.join(WEB_ROOT, 'dist');
const OTA_DIR = path.join(DIST_DIR, 'ota');

function formatStamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}`
  );
}

function readGitCommit() {
  try {
    const sha = execSync('git rev-parse --short HEAD', {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    if (!sha) return '';
    const dirty = execSync('git status --porcelain -- apps/web packages/shared', {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return '';
  }
}

// Standard IEEE 802.3 CRC32 table for ZIP archive headers
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date) {
  const year = Math.max(1980, date.getUTCFullYear());
  const dosTime =
    ((date.getUTCHours() & 0x1f) << 11) |
    ((date.getUTCMinutes() & 0x3f) << 5) |
    ((date.getUTCSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getUTCMonth() + 1) & 0x0f) << 5) |
    (date.getUTCDate() & 0x1f);
  return { dosTime, dosDate };
}

function createZipBuffer(entries, mtimeDate = new Date()) {
  const { dosTime, dosDate } = toDosDateTime(mtimeDate);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const checksum = crc32(raw);
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

async function collectFiles(dir, relPrefix = '') {
  const dirents = await fs.readdir(dir, { withFileTypes: true });
  dirents.sort((a, b) => a.name.localeCompare(b.name));
  const files = [];

  for (const dirent of dirents) {
    if (relPrefix === '' && dirent.name === 'ota') continue;
    const absPath = path.join(dir, dirent.name);
    const relPath = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;
    if (dirent.isDirectory()) {
      files.push(...(await collectFiles(absPath, relPath)));
    } else if (dirent.isFile()) {
      const data = await fs.readFile(absPath);
      files.push({ name: relPath, data });
    }
  }
  return files;
}

async function main() {
  const pkg = JSON.parse(
    await fs.readFile(path.join(WEB_ROOT, 'package.json'), 'utf8'),
  );
  const now = new Date();
  const builtAt = now.getTime();
  const baseVersion = pkg.version || '0.1.0';
  const version =
    process.env.VITE_BUNDLE_VERSION?.trim() ||
    `${baseVersion}-${formatStamp(now)}`;
  const commit = process.env.VITE_BUNDLE_COMMIT?.trim() || readGitCommit();

  process.env.VITE_BUNDLE_VERSION = version;
  process.env.VITE_BUNDLE_BUILT_AT = String(builtAt);
  process.env.VITE_BUNDLE_COMMIT = commit;

  await viteBuild({
    root: WEB_ROOT,
    configFile: path.join(WEB_ROOT, 'vite.config.ts'),
  });

  if (process.env.SKIP_OTA_BUNDLE === '1') {
    console.log(`[ota] skipped bundle packing (version=${version})`);
    return;
  }

  const entries = await collectFiles(DIST_DIR);
  const zipBuffer = createZipBuffer(entries, now);
  const sha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');

  await fs.mkdir(OTA_DIR, { recursive: true });
  await fs.writeFile(path.join(OTA_DIR, 'web-bundle.zip'), zipBuffer);
  await fs.writeFile(
    path.join(OTA_DIR, 'bundle-manifest.json'),
    JSON.stringify(
      {
        version,
        sha256,
        sizeBytes: zipBuffer.byteLength,
        builtAt,
        commit: commit || null,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );

  const kb = (zipBuffer.byteLength / 1024).toFixed(1);
  console.log(
    `[ota] packed dist/ota/web-bundle.zip (${kb} KB, ${entries.length} files, version=${version})`,
  );
}

main().catch((err) => {
  console.error('[build-web] failed:', err);
  process.exit(1);
});
