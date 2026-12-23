import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET обязателен в production');
  }
  // В разработке генерируем секрет на процесс: токены сбрасываются при перезапуске.
  return randomBytes(32).toString('hex');
}

export const config = Object.freeze({
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '127.0.0.1',
  dbPath: process.env.DB_PATH ?? path.join(root, 'data', 'app.db'),
  publicDir: path.join(root, 'public'),
  jwtSecret: readSecret(),
  jwtTtlSeconds: Number(process.env.JWT_TTL ?? 60 * 60 * 24 * 7),
  maxBodyBytes: 1024 * 1024,
});
