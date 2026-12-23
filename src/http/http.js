import { DomainError } from '../domain/errors.js';

export class HttpError extends Error {
  constructor(status, message, code = 'HTTP_ERROR', details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
};

export function setSecurityHeaders(res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

export function sendText(res, status, text, contentType, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': contentType, ...extraHeaders });
  res.end(text);
}

export async function readJson(req, maxBytes) {
  const type = req.headers['content-type'] ?? '';
  if (!type.includes('application/json')) {
    throw new HttpError(415, 'Ожидается Content-Type: application/json', 'UNSUPPORTED_MEDIA_TYPE');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, 'Слишком большой запрос', 'PAYLOAD_TOO_LARGE');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object');
    }
    return parsed;
  } catch {
    throw new HttpError(400, 'Некорректный JSON', 'INVALID_JSON');
  }
}

/** Единый формат ошибок API: { error: { code, message, details? } } */
export function sendError(res, err, logger = console) {
  if (err instanceof HttpError) {
    return sendJson(res, err.status, { error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err instanceof DomainError) {
    const status = err.code === 'UNSUPPORTED_YEAR' || err.code === 'UNKNOWN_REGIME' || err.code === 'VALIDATION_ERROR' ? 422 : 400;
    return sendJson(res, status, { error: { code: err.code, message: err.message, details: err.details } });
  }
  logger.error(err);
  return sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера' } });
}
