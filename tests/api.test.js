import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db/database.js';
import { createApp } from '../src/app.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = {
  env: 'test',
  jwtSecret: 'test-secret',
  jwtTtlSeconds: 3600,
  maxBodyBytes: 1024 * 1024,
  publicDir: path.join(root, 'public'),
};

let server;
let base;
const silent = { log() {}, error() {} };

async function call(method, url, body, token) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const type = res.headers.get('content-type') ?? '';
  const data = res.status === 204 ? null : type.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data, headers: res.headers };
}

before(async () => {
  const db = openDatabase(':memory:');
  server = http.createServer(createApp({ db, config, logger: silent }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

describe('Публичное API', () => {
  test('health и заголовки безопасности', async () => {
    const r = await call('GET', '/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.data.status, 'ok');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(r.headers.get('content-security-policy'));
  });
  test('параметры года', async () => {
    const r = await call('GET', '/api/params?year=2026');
    assert.equal(r.data.params.mrp, 4325);
    assert.equal((await call('GET', '/api/params?year=2001')).status, 422);
  });
  test('сравнение режимов', async () => {
    const r = await call('POST', '/api/calc/compare', { income: 5_000_000 });
    assert.equal(r.status, 200);
    assert.equal(r.data.results.length, 3);
    assert.ok(r.data.recommended);
  });
  test('ошибка валидации → 422 с деталями', async () => {
    const r = await call('POST', '/api/calc/compare', { income: -1 });
    assert.equal(r.status, 422);
    assert.equal(r.data.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(r.data.error.details));
  });
  test('некорректный JSON → 400, без Content-Type → 415', async () => {
    const bad = await fetch(`${base}/api/calc/compare`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
    assert.equal(bad.status, 400);
    const noType = await fetch(`${base}/api/calc/compare`, { method: 'POST', body: '{}' });
    assert.equal(noType.status, 415);
  });
  test('режим по имени и неизвестный режим', async () => {
    assert.equal((await call('POST', '/api/calc/regime/simplified', { income: 1e6 })).status, 200);
    assert.equal((await call('POST', '/api/calc/regime/patent', { income: 1e6 })).status, 422);
  });
  test('зарплата', async () => {
    const r = await call('POST', '/api/calc/payroll', { year: 2026, gross: 300000 });
    assert.equal(r.data.net, 250575);
  });
  test('календарь с суммами', async () => {
    const r = await call('POST', '/api/calendar', { regime: 'simplified', income: 10_000_000 });
    assert.equal(r.status, 200);
    const pay = r.data.events.find((e) => e.form === '910.00' && e.kind === 'payment');
    assert.equal(pay.amountHint, 200000);
  });
  test('экспорт .ics', async () => {
    const r = await call('GET', '/api/calendar.ics?regime=general&hasEmployees=true');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/calendar/);
    assert.match(r.data, /BEGIN:VCALENDAR/);
  });
  test('404 и 405', async () => {
    assert.equal((await call('GET', '/api/nope')).status, 404);
    assert.equal((await call('DELETE', '/api/health')).status, 405);
  });
  test('статика и SPA-фолбэк', async () => {
    const r = await call('GET', '/');
    assert.equal(r.status, 200);
    assert.match(r.data, /<!DOCTYPE html>/);
    const t = await fetch(`${base}/..%2F..%2Fpackage.json`);
    assert.equal(t.status, 403); // защита от выхода за пределы public/
  });
});

describe('Кабинет', () => {
  let token;
  let bizId;

  test('регистрация и вход', async () => {
    const reg = await call('POST', '/api/auth/register', { email: 'ip@example.kz', name: 'Айгерим', password: 'secret123' });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.password_hash, undefined);
    const dup = await call('POST', '/api/auth/register', { email: 'IP@example.kz', name: 'Другой', password: 'secret123' });
    assert.equal(dup.status, 409);
    const bad = await call('POST', '/api/auth/login', { email: 'ip@example.kz', password: 'wrong-pass' });
    assert.equal(bad.status, 401);
    const ok = await call('POST', '/api/auth/login', { email: 'ip@example.kz', password: 'secret123' });
    assert.equal(ok.status, 200);
    token = ok.data.token;
  });

  test('защищённые маршруты без токена → 401', async () => {
    assert.equal((await call('GET', '/api/businesses')).status, 401);
    assert.equal((await call('GET', '/api/businesses', undefined, 'abc.def.ghi')).status, 401);
  });

  test('CRUD бизнеса с валидацией ИИН', async () => {
    const invalid = await call('POST', '/api/businesses', { name: 'ИП Тест', regime: 'simplified', iin: '123456789012' }, token);
    assert.equal(invalid.status, 422);
    const created = await call('POST', '/api/businesses', { name: 'ИП Тест', regime: 'simplified', hasEmployees: true, vatPayer: true }, token);
    assert.equal(created.status, 201);
    assert.equal(created.data.vatPayer, false); // на упрощёнке НДС не применяется
    bizId = created.data.id;
    const upd = await call('PUT', `/api/businesses/${bizId}`, { name: 'ИП Тест 2', regime: 'general', hasEmployees: true, vatPayer: true }, token);
    assert.equal(upd.data.vatPayer, true);
    const list = await call('GET', '/api/businesses', undefined, token);
    assert.equal(list.data.items.length, 1);
  });

  test('календарь бизнеса и отметки выполнения', async () => {
    const cal = await call('GET', `/api/businesses/${bizId}/calendar`, undefined, token);
    assert.equal(cal.status, 200);
    const ev = cal.data.events[0];
    assert.equal(ev.done, false);
    const set = await call('PUT', `/api/businesses/${bizId}/events/${encodeURIComponent(ev.id)}`, { done: true }, token);
    assert.equal(set.status, 200);
    const again = await call('GET', `/api/businesses/${bizId}/calendar`, undefined, token);
    assert.equal(again.data.events.find((e) => e.id === ev.id).done, true);
    const ics = await call('GET', `/api/businesses/${bizId}/calendar.ics`, undefined, token);
    assert.match(ics.data, /BEGIN:VEVENT/);
  });

  test('изоляция данных между пользователями', async () => {
    const other = await call('POST', '/api/auth/register', { email: 'other@example.kz', name: 'Ерлан', password: 'password1' });
    const r = await call('GET', `/api/businesses/${bizId}`, undefined, other.data.token);
    assert.equal(r.status, 404);
  });

  test('история расчётов пересчитывается на сервере', async () => {
    const saved = await call('POST', '/api/calculations', { kind: 'compare', title: 'Тест', input: { income: 5_000_000 }, result: { fake: true } }, token);
    assert.equal(saved.status, 201);
    assert.equal(saved.data.result.fake, undefined);
    assert.ok(saved.data.result.recommended);
    const list = await call('GET', '/api/calculations', undefined, token);
    assert.equal(list.data.items.length, 1);
    assert.equal((await call('DELETE', `/api/calculations/${saved.data.id}`, undefined, token)).status, 204);
  });

  test('удаление бизнеса', async () => {
    assert.equal((await call('DELETE', `/api/businesses/${bizId}`, undefined, token)).status, 204);
    assert.equal((await call('GET', `/api/businesses/${bizId}`, undefined, token)).status, 404);
  });
});
