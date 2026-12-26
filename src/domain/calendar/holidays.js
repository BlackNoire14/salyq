import { makeDate, toIso, addDays, isWeekend, parseIso } from './dates.js';
import { createT } from '../../i18n/index.js';

/**
 * Праздничные дни РК (Трудовой кодекс РК, ст. 84; Закон «О праздниках в РК»).
 * transferable: если праздник выпадает на выходной, выходным становится следующий рабочий день.
 * Религиозные праздники (Рождество, Курбан айт) не переносятся.
 * from/until: годы действия даты. Закон от 11.06.2026 № 306-VIII (в силе с 01.07.2026) перенёс
 * День Конституции с 30 августа на 15 марта, поэтому в 2026 году этого выходного нет вовсе.
 */
const FIXED_HOLIDAYS = [
  { md: '01-01', key: 'newYear', transferable: true },
  { md: '01-02', key: 'newYear', transferable: true },
  { md: '01-07', key: 'christmas', transferable: false },
  { md: '03-08', key: 'womensDay', transferable: true },
  { md: '03-15', key: 'constitution', transferable: true, from: 2027 },
  { md: '03-21', key: 'nauryz', transferable: true },
  { md: '03-22', key: 'nauryz', transferable: true },
  { md: '03-23', key: 'nauryz', transferable: true },
  { md: '05-01', key: 'unity', transferable: true },
  { md: '05-07', key: 'defender', transferable: true },
  { md: '05-09', key: 'victory', transferable: true },
  { md: '07-06', key: 'capital', transferable: true },
  { md: '08-30', key: 'constitution', transferable: true, until: 2025 },
  { md: '10-25', key: 'republic', transferable: true },
  { md: '12-16', key: 'independence', transferable: true },
];

/** Первый день Курбан айта (устанавливается ежегодно ДУМК; даты — ориентировочные). */
const KURBAN_AIT = {
  2025: '2025-06-06',
  2026: '2026-05-27',
  2027: '2027-05-16',
  2028: '2028-05-05',
};

const inForce = (h, year) => year >= (h.from ?? -Infinity) && year <= (h.until ?? Infinity);

const cache = new Map();

/**
 * Возвращает Map<isoDate, { key, transfer }> нерабочих праздничных дней (включая перенесённые) за год.
 * Отдельные переносы, устанавливаемые постановлениями Правительства, не учитываются.
 */
export function getHolidays(year) {
  if (cache.has(year)) return cache.get(year);
  const days = new Map();
  const fixed = FIXED_HOLIDAYS.filter((h) => inForce(h, year));
  for (const h of fixed) {
    const [m, d] = h.md.split('-').map(Number);
    days.set(toIso(makeDate(year, m, d)), { key: h.key, transfer: false });
  }
  if (KURBAN_AIT[year]) days.set(KURBAN_AIT[year], { key: 'kurban', transfer: false });

  // Переносы праздников, выпавших на выходные
  for (const h of fixed.filter((x) => x.transferable)) {
    const [m, d] = h.md.split('-').map(Number);
    const date = makeDate(year, m, d);
    if (!isWeekend(date)) continue;
    let next = addDays(date, 1);
    while (isWeekend(next) || days.has(toIso(next))) next = addDays(next, 1);
    days.set(toIso(next), { key: h.key, transfer: true });
  }
  cache.set(year, days);
  return days;
}

/** Список праздников года с названиями на нужном языке. */
export function listHolidays(year, lang) {
  const t = createT(lang);
  return [...getHolidays(year)]
    .map(([date, h]) => {
      const name = t(`hol.${h.key}`);
      return { date, name: h.transfer ? t('hol.transfer', { name }) : name };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function isHoliday(date) {
  return getHolidays(date.getUTCFullYear()).has(toIso(date));
}

export function isBusinessDay(date) {
  return !isWeekend(date) && !isHoliday(date);
}

/**
 * Если срок приходится на выходной или праздничный день, он переносится
 * на следующий за ним рабочий день (общее правило исчисления сроков НК РК).
 */
export function shiftToBusinessDay(dateOrIso) {
  let date = typeof dateOrIso === 'string' ? parseIso(dateOrIso) : dateOrIso;
  while (!isBusinessDay(date)) date = addDays(date, 1);
  return date;
}
