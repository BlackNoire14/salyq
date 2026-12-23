/**
 * Сборка dist/Salyq.exe — одного исполняемого файла с Node.js и всеми файлами сервиса.
 * Запуск: npm run build:exe  (нужны Node.js 22+ и доступ к npm для postject).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const work = path.join(dist, '.sea');
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

const list = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
  const rel = path.posix.join(dir, e.name);
  return e.isDirectory() ? list(rel) : [rel];
});
const files = [...list('src'), ...list('public'), 'package.json'];

const hash = crypto.createHash('sha256');
for (const f of files) hash.update(f).update(fs.readFileSync(path.join(root, f)));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = `${pkg.version}-${hash.digest('hex').slice(0, 8)}`;

const manifestPath = path.join(work, 'manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify({ version, files }));

const assets = { 'manifest.json': manifestPath };
for (const f of files) assets[f] = path.join(root, f);

const blob = path.join(work, 'salyq.blob');
fs.writeFileSync(path.join(work, 'sea-config.json'), JSON.stringify({
  main: path.join(root, 'build', 'launcher.cjs'),
  output: blob,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
  assets,
}, null, 2));

console.log(`Файлов: ${files.length}, версия ${version}`);
execFileSync(process.execPath, ['--experimental-sea-config', path.join(work, 'sea-config.json')], { stdio: 'inherit' });

const exe = path.join(dist, process.platform === 'win32' ? 'Salyq.exe' : 'salyq');
fs.copyFileSync(process.execPath, exe);
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
execFileSync(npx, ['--yes', 'postject@1.0.0-alpha.6', exe, 'NODE_SEA_BLOB', blob,
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit', shell: process.platform === 'win32' });
fs.rmSync(work, { recursive: true, force: true });
console.log(`Готово: ${exe} (${(fs.statSync(exe).size / 1048576).toFixed(1)} МБ)`);
