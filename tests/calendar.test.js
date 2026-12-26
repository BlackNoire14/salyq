import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { generateCalendar } from '../src/domain/calendar/calendar.js';
import { getHolidays, isBusinessDay, shiftToBusinessDay } from '../src/domain/calendar/holidays.js';
import { addDays, makeDate, toIso } from '../src/domain/calendar/dates.js';
import { amountsForCalendar } from '../src/domain/calendar/amounts.js';
import { toIcs } from '../src/domain/calendar/ics.js';

const find = (cal, form, kind, month) => cal.events.find((e) => e.form === form && e.kind === kind && e.originalDate.slice(5, 7) === month);

describe('Праздники и перенос сроков', () => {
  const h = getHolidays(2026);
  test('фиксированные праздники 2026', () => {
    for (const d of ['2026-01-01', '2026-03-23', '2026-12-16', '2026-05-27']) assert.ok(h.has(d), d);
  });
  test('перенос праздников с выходных (8 марта 2026 — воскресенье)', () => {
    assert.ok(h.has('2026-03-09'));
    assert.ok(h.has('2026-03-24') && h.has('2026-03-25')); // 21 и 22 марта — сб и вс
  });
  test('День Конституции: в 2026 году выходного нет, с 2027 года — 15 марта', () => {
    for (const d of ['2026-03-16', '2026-08-30', '2026-08-31']) assert.ok(!h.has(d), d);
    const h27 = getHolidays(2027);
    assert.equal(h27.get('2027-03-15').key, 'constitution');
    assert.ok(!h27.has('2027-08-30'));
  });
  test('переносы 2026 и 2027 совпадают с производственным календарём', () => {
    const moved = (year) => [...getHolidays(year)].filter(([, x]) => x.transfer).map(([d]) => d).sort();
    assert.deepEqual(moved(2026), ['2026-03-09', '2026-03-24', '2026-03-25', '2026-05-11', '2026-10-26']);
    assert.deepEqual(moved(2027), ['2027-01-04', '2027-03-24', '2027-05-03', '2027-05-10']);
  });
  test('247 рабочих дней в 2026 и 2027 годах', () => {
    for (const year of [2026, 2027]) {
      let n = 0;
      for (let d = makeDate(year, 1, 1); d.getUTCFullYear() === year; d = addDays(d, 1)) if (isBusinessDay(d)) n += 1;
      assert.equal(n, 247, String(year));
    }
  });
  test('Рождество и Курбан айт не переносятся', () => {
    // 7 января 2026 — среда, поэтому проверяем, что нет лишних переносов
    assert.ok(!h.has('2026-01-08'));
  });
  test('срок в субботу 15.08.2026 → понедельник 17.08', () => {
    assert.equal(toIso(shiftToBusinessDay('2026-08-15')), '2026-08-17');
  });
  test('срок в праздник 25.03.2026 → 26.03', () => {
    assert.equal(toIso(shiftToBusinessDay('2026-03-25')), '2026-03-26');
  });
  test('рабочий день не сдвигается', () => {
    assert.equal(toIso(shiftToBusinessDay('2026-08-25')), '2026-08-25');
  });
});

describe('Календарь: упрощённая декларация', () => {
  const cal = generateCalendar({ year: 2026, regime: 'simplified', hasEmployees: true });
  test('910.00 за I полугодие — 17.08.2026 (перенос с 15.08)', () => {
    const e = find(cal, '910.00', 'report', '08');
    assert.equal(e.date, '2026-08-17');
    assert.equal(e.shifted, true);
  });
  test('910.00 за II полугодие 2025 — 16.02.2026 (15.02 — воскресенье)', () => {
    assert.equal(find(cal, '910.00', 'report', '02').date, '2026-02-16');
  });
  test('уплата по 910 — 25 февраля и 25 августа', () => {
    assert.equal(find(cal, '910.00', 'payment', '02').date, '2026-02-25');
    assert.equal(find(cal, '910.00', 'payment', '08').date, '2026-08-25');
  });
  test('ежемесячные платежи за себя и за работников — 24 события', () => {
    assert.equal(cal.events.filter((e) => e.kind === 'payment' && !e.form).length, 24);
  });
  test('на упрощёнке нет формы 200 и НДС', () => {
    assert.ok(!cal.events.some((e) => e.form === '200.00' || e.form === '300.00'));
  });
  test('события отсортированы по дате и лежат в 2026 году', () => {
    const dates = cal.events.map((e) => e.date);
    assert.deepEqual(dates, [...dates].sort());
    assert.ok(dates.every((d) => d.startsWith('2026')));
  });
  test('идентификаторы событий уникальны', () => {
    assert.equal(new Set(cal.events.map((e) => e.id)).size, cal.events.length);
  });
});

describe('Календарь: ОУР с работниками и НДС', () => {
  const cal = generateCalendar({ year: 2026, regime: 'general', hasEmployees: true, vatPayer: true });
  test('220.00 — до 31 марта, уплата до 10 апреля', () => {
    assert.equal(find(cal, '220.00', 'report', '03').date, '2026-03-31');
    assert.equal(find(cal, '220.00', 'payment', '04').date, '2026-04-10');
  });
  test('200.00 и 300.00 — ежеквартально', () => {
    assert.equal(cal.events.filter((e) => e.form === '200.00').length, 4);
    assert.equal(cal.events.filter((e) => e.form === '300.00').length, 8);
    assert.equal(find(cal, '300.00', 'report', '11').date, '2026-11-16'); // 15.11 — воскресенье
  });
  test('соцналог ИП за себя ежемесячно', () => {
    assert.equal(cal.events.filter((e) => e.title === 'Социальный налог ИП за себя').length, 12);
  });
});

describe('Календарь: самозанятый', () => {
  const cal = generateCalendar({ year: 2026, regime: 'selfEmployed', hasEmployees: true, vatPayer: true });
  test('ежемесячные платежи с начала режима, флаги игнорируются', () => {
    assert.equal(cal.events.length, 11); // за декабрь 2025 платежа нет: режим введён с 2026 года
    assert.equal(generateCalendar({ year: 2027, regime: 'selfEmployed' }).events.length, 12);
    assert.equal(cal.profile.hasEmployees, false);
  });
  test('неизвестный режим → ошибка', () => {
    assert.throws(() => generateCalendar({ regime: 'patent' }), /Неизвестный режим/);
  });
});

describe('Календарь: стык 2026 и 2027 годов', () => {
  const profile = { year: 2027, regime: 'simplified', income: 12_000_000 };
  const cal = generateCalendar(profile, amountsForCalendar(profile));
  const self = (month) => cal.events.find((e) => e.key === 'self' && e.originalDate.slice(5, 7) === month);
  test('январский платёж за декабрь 2026 считается по ставкам 2026 года', () => {
    assert.equal(self('01').amountHint, 21675);
    assert.match(self('01').description, /ОПВР 3,5 %/);
    assert.equal(self('02').amountHint, 29150);
    assert.match(self('02').description, /ОПВР 4,5 %/);
  });
  test('за периоды 2025 года ставки и суммы не подставляются', () => {
    const old = { ...profile, year: 2026 };
    const e = generateCalendar(old, amountsForCalendar(old)).events.find((x) => x.key === '910pay');
    assert.equal(e.amountHint, null);
    assert.match(e.description, /2025/);
  });
  test('сроки 910.00 в 2027 году: 15.02 и 16.08 (15.08 — воскресенье)', () => {
    assert.deepEqual(cal.events.filter((e) => e.key === '910').map((e) => e.date), ['2027-02-15', '2027-08-16']);
  });
  test('уплата по 220.00 за 2026 год — 12.04.2027 (10.04 — суббота)', () => {
    assert.equal(generateCalendar({ year: 2027, regime: 'general' }).events.find((e) => e.key === '220pay').date, '2027-04-12');
  });
});

describe('Экспорт iCalendar', () => {
  const cal = generateCalendar({ year: 2026, regime: 'simplified' });
  const ics = toIcs(cal, { now: new Date('2026-01-01T00:00:00Z') });
  test('корректная структура', () => {
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.equal(ics.match(/BEGIN:VEVENT/g).length, cal.events.length);
    assert.match(ics, /DTSTART;VALUE=DATE:20260817/);
    assert.match(ics, /TRIGGER:-P3D/);
  });
  test('строки не длиннее 75 байт', () => {
    for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  });
  test('спецсимволы экранированы', () => {
    const unfolded = ics.replace(/\r\n /g, '');
    const descriptions = unfolded.split('\r\n').filter((l) => l.startsWith('DESCRIPTION:'));
    assert.ok(descriptions.length > 0);
    for (const d of descriptions) assert.ok(!/[^\\][,;]/.test(d.slice('DESCRIPTION:'.length)), d);
  });
});
