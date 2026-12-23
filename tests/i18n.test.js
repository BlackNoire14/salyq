import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createT, normalizeLang, LANGS } from '../src/i18n/index.js';
import ru from '../src/i18n/ru.js';
import kk from '../src/i18n/kk.js';
import en from '../src/i18n/en.js';
import { compareRegimes } from '../src/domain/calculators/regimes.js';
import { generateCalendar } from '../src/domain/calendar/calendar.js';
import { listHolidays } from '../src/domain/calendar/holidays.js';
import { toIcs } from '../src/domain/calendar/ics.js';
import { openDatabase } from '../src/db/database.js';
import { createApp } from '../src/app.js';

describe('Каталоги переводов', () => {
  test('во всех языках одинаковый набор ключей', () => {
    const keys = Object.keys(ru).sort();
    assert.deepEqual(Object.keys(kk).sort(), keys);
    assert.deepEqual(Object.keys(en).sort(), keys);
  });
  test('подстановки совпадают по именам', () => {
    const vars = (s) => (typeof s === 'string' ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() : []);
    for (const key of Object.keys(ru)) {
      const expected = vars(ru[key]).filter((v) => v !== 'roman' && v !== 'n');
      for (const [name, dict] of [['kk', kk], ['en', en]]) {
        assert.deepEqual(vars(dict[key]).filter((v) => v !== 'roman' && v !== 'n'), expected, `${name}: ${key}`);
      }
    }
  });
  test('неизвестный язык заменяется русским', () => {
    assert.equal(normalizeLang('de'), 'ru');
    assert.equal(normalizeLang('kk-KZ'), 'kk');
    assert.equal(normalizeLang('EN'), 'en');
    assert.deepEqual(LANGS, ['ru', 'kk', 'en']);
  });
  test('числа форматируются по правилам языка', () => {
    assert.equal(createT('en')('reason.limit', { mrp: 3600, amount: 15570000 }), 'Income exceeds the annual limit of 3,600 MCI (15,570,000 ₸)');
    assert.match(createT('ru')('reason.limit', { mrp: 3600, amount: 15570000 }), /15\s570\s000/);
  });
});

describe('Расчёты на разных языках', () => {
  const input = { income: 12_000_000, employees: 1, salary: 250_000 };
  const byLang = Object.fromEntries(LANGS.map((l) => [l, compareRegimes(input, { lang: l })]));
  test('суммы не зависят от языка', () => {
    const totals = (r) => r.results.map((x) => x.totals.total);
    assert.deepEqual(totals(byLang.kk), totals(byLang.ru));
    assert.deepEqual(totals(byLang.en), totals(byLang.ru));
    assert.equal(byLang.en.recommended, byLang.ru.recommended);
  });
  test('названия и подписи переведены', () => {
    assert.match(byLang.en.results[2].title, /General regime/);
    assert.match(byLang.kk.results[1].title, /Оңайлатылған декларация/);
    assert.match(byLang.en.results[0].reasons.join(' '), /may not hire employees/);
    const ruLabels = new Set(byLang.ru.results.flatMap((r) => r.lines.map((l) => l.label)));
    for (const r of [...byLang.kk.results, ...byLang.en.results]) {
      for (const l of r.lines) assert.ok(!ruLabels.has(l.label), `не переведено: ${l.label}`);
    }
  });
});

describe('Календарь на разных языках', () => {
  const profile = { year: 2026, regime: 'general', hasEmployees: true, vatPayer: true };
  const ru2 = generateCalendar(profile);
  const kk2 = generateCalendar(profile, {}, { lang: 'kk' });
  const en2 = generateCalendar(profile, {}, { lang: 'en' });
  test('идентификаторы и даты событий совпадают — отметки «выполнено» не теряются', () => {
    assert.deepEqual(kk2.events.map((e) => e.id), ru2.events.map((e) => e.id));
    assert.deepEqual(en2.events.map((e) => e.date), ru2.events.map((e) => e.date));
  });
  test('заголовки и периоды переведены', () => {
    const vat = (cal) => cal.events.find((e) => e.key === '300' && e.originalDate === '2026-05-15');
    assert.equal(vat(en2).title, 'File VAT declaration 300.00');
    assert.equal(vat(en2).period, 'Q1 2026');
    assert.equal(vat(kk2).period, '2026 жылғы I тоқсан');
    assert.equal(vat(ru2).period, 'I квартал 2026');
  });
  test('праздники и переносы переведены', () => {
    const h = listHolidays(2026, 'en');
    assert.equal(h.find((x) => x.date === '2026-12-16').name, 'Independence Day');
    assert.equal(h.find((x) => x.date === '2026-03-09').name, 'Day off moved: International Women’s Day');
    assert.equal(listHolidays(2026, 'kk').find((x) => x.date === '2026-03-21').name, 'Наурыз мейрамы');
  });
  test('.ics на казахском', () => {
    const ics = toIcs(kk2, { now: new Date('2026-01-01T00:00:00Z') }).replace(/\r\n /g, '');
    assert.match(ics, /X-WR-CALNAME:2026 жылғы салық күнтізбесі/);
    assert.match(ics, /SUMMARY:\[Есеп\]/);
  });
});

describe('Язык в API', () => {
  let server;
  let base;
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  before(async () => {
    const config = { env: 'test', jwtSecret: 's', jwtTtlSeconds: 3600, maxBodyBytes: 1 << 20, publicDir: path.join(root, 'public') };
    server = http.createServer(createApp({ db: openDatabase(':memory:'), config, logger: { log() {}, error() {} } }));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((r) => server.close(r)));

  test('заголовок Accept-Language выбирает язык ответа', async () => {
    const res = await fetch(`${base}/api/calc/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': 'en' },
      body: JSON.stringify({ income: 5_000_000 }),
    });
    const data = await res.json();
    assert.match(data.explanation, /Lowest burden/);
  });
  test('параметр ?lang= важнее заголовка', async () => {
    const res = await fetch(`${base}/api/holidays?year=2026&lang=kk`, { headers: { 'Accept-Language': 'en' } });
    const data = await res.json();
    assert.equal(data.holidays.find((h) => h.date === '2026-12-16').name, 'Тәуелсіздік күні');
  });
  test('ошибки тоже переводятся', async () => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': 'kk' },
      body: JSON.stringify({ email: 'nobody@example.kz', password: 'wrong-password' }),
    });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.message, 'Email немесе құпиясөз қате');
  });
});
