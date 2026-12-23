'use strict';
/**
 * Точка входа Salyq.exe (Node.js Single Executable Application).
 *
 * Файлы сервиса (src/, public/) встроены в exe как ресурсы. При запуске они
 * распаковываются в %LOCALAPPDATA%\Salyq\app\<версия>, база данных и секрет
 * для токенов хранятся в %LOCALAPPDATA%\Salyq\data, поэтому данные пользователя
 * сохраняются между запусками и при обновлении exe.
 */
const sea = require('node:sea');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { exec } = require('node:child_process');
const { createRequire } = require('node:module');

// node:sqlite помечен как экспериментальный; предупреждение пользователю не нужно.
const emitWarning = process.emitWarning;
process.emitWarning = function (warning, ...args) {
  const type = typeof args[0] === 'string' ? args[0] : args[0] && args[0].type;
  if (type === 'ExperimentalWarning' || (warning && warning.name === 'ExperimentalWarning')) return;
  return emitWarning.call(process, warning, ...args);
};

const manifest = JSON.parse(sea.getAsset('manifest.json', 'utf8'));
const home = path.join(process.env.LOCALAPPDATA || require('node:os').homedir(), 'Salyq');
const appDir = path.join(home, 'app', manifest.version);
const dataDir = path.join(home, 'data');

function extract() {
  const marker = path.join(appDir, '.complete');
  if (fs.existsSync(marker)) return;
  for (const file of manifest.files) {
    const target = path.join(appDir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(sea.getAsset(file)));
  }
  fs.writeFileSync(marker, new Date().toISOString());
}

function secret() {
  const file = path.join(dataDir, 'jwt-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}

function isFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer().once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
}

async function pickPort() {
  const wanted = Number(process.env.PORT) || 3000;
  for (let port = wanted; port < wanted + 20; port++) if (await isFree(port)) return port;
  throw new Error(`Нет свободного порта в диапазоне ${wanted}–${wanted + 19}`);
}

async function main() {
  fs.mkdirSync(dataDir, { recursive: true });
  extract();
  const port = await pickPort();
  process.env.PORT = String(port);
  process.env.HOST = process.env.HOST || '127.0.0.1';
  process.env.DB_PATH = process.env.DB_PATH || path.join(dataDir, 'app.db');
  process.env.JWT_SECRET = process.env.JWT_SECRET || secret();

  console.log('Салық — расчёт налогов и налоговый календарь ИП Казахстана');
  console.log(`Версия ${manifest.version} · данные: ${dataDir}`);
  // server.js — ES-модуль без top-level await, Node 24 загружает его через require.
  createRequire(path.join(appDir, 'package.json'))(path.join(appDir, 'src', 'server.js'));

  const url = `http://localhost:${port}`;
  console.log(`Откройте в браузере: ${url}`);
  console.log('Чтобы остановить сервис, закройте это окно или нажмите Ctrl+C.');
  if (!process.env.SALYQ_NO_BROWSER) setTimeout(() => exec(`start "" "${url}"`), 600);
}

main().catch((err) => {
  console.error('Не удалось запустить сервис:', err.message);
  console.error('Нажмите Enter, чтобы закрыть окно.');
  process.stdin.resume();
  process.stdin.once('data', () => process.exit(1));
});
