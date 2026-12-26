import { DomainError } from '../errors.js';
import { getParams, findParams } from '../params/index.js';
import { makeDate, toIso } from './dates.js';
import { shiftToBusinessDay, listHolidays } from './holidays.js';
import { createT } from '../../i18n/index.js';

const ROMAN = ['I', 'II', 'III', 'IV'];

/** Предыдущий месяц относительно (year, month), month 1..12. */
function prevMonth(year, month) {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

/**
 * key — неизменный идентификатор типа события. Он входит в id, поэтому отметки «выполнено»
 * сохраняются при смене языка интерфейса.
 */
function event({ key, year, month, day, kind, form = null, title, description, period, amountHint = null, items = [] }) {
  const original = makeDate(year, month, day);
  const due = shiftToBusinessDay(original);
  const date = toIso(due);
  const originalDate = toIso(original);
  return {
    id: `${kind}-${form ?? 'pay'}-${originalDate}-${key}`,
    key,
    date,
    originalDate,
    shifted: date !== originalDate,
    kind, // 'report' — сдача отчётности, 'payment' — уплата
    form,
    title,
    description,
    period,
    amountHint,
    items,
  };
}

export function normalizeProfile(raw = {}, t = createT()) {
  const profile = {
    year: raw.year === undefined || raw.year === '' ? undefined : Number(raw.year),
    regime: raw.regime ?? 'simplified',
    hasEmployees: raw.hasEmployees === true || raw.hasEmployees === 'true' || Number(raw.employees) > 0,
    vatPayer: raw.vatPayer === true || raw.vatPayer === 'true',
  };
  if (!['selfEmployed', 'simplified', 'general'].includes(profile.regime)) {
    throw new DomainError(t('err.unknownRegime', { regime: profile.regime }), 'UNKNOWN_REGIME');
  }
  if (profile.regime === 'selfEmployed') {
    profile.hasEmployees = false;
    profile.vatPayer = false;
  }
  if (profile.regime === 'simplified') profile.vatPayer = false;
  return profile;
}

/**
 * Генерирует налоговый календарь ИП на год: все сроки сдачи отчётности и уплаты,
 * которые наступают в указанном году, с переносом на рабочий день.
 *
 * @param {object} raw  { year, regime: 'selfEmployed'|'simplified'|'general', hasEmployees, vatPayer }
 * @param {object} [amounts]  ориентировочные суммы из расчёта (например, monthlySelf, halfYearIpn)
 * @param {object} [options]  { lang } — язык названий и описаний
 */
export function generateCalendar(raw, amounts = {}, { lang } = {}) {
  const t = createT(lang);
  const profile = normalizeProfile(raw, t);
  const p = getParams(profile.year);
  const Y = p.year;
  const months = t('months');
  const events = [];
  const abbr = (codes) => codes.map((c) => t(`abbr.${c}`));
  const pctOf = (rate) => Math.round(rate * 1e6) / 1e4;
  // Платёж считается по ставкам того года, за который он вносится, а не года уплаты
  const amountsOf = (year) => (year === Y ? amounts : amounts.prev ?? {});
  /** Описание со ставками периода; для лет без параметров ставки не указываются. */
  const describe = (year, period, build) => {
    const params = findParams(year);
    return params ? build(params) : t('ev.oldRates', { period, year: String(year) });
  };

  // Ежемесячные платежи (до 25 числа следующего месяца)
  for (let month = 1; month <= 12; month++) {
    const prev = prevMonth(Y, month);
    const period = t('period.month', { month: months[prev.month - 1], year: String(prev.year) });

    if (profile.regime === 'selfEmployed') {
      if (!findParams(prev.year)) continue; // режим действует с 01.01.2026, за декабрь 2025 платежа нет
      const rate = pctOf(p.regimes.selfEmployed.rate);
      events.push(event({
        key: 'se', year: Y, month, day: 25, kind: 'payment',
        title: t('ev.se.title', { rate }),
        description: t('ev.se.desc', { rate, period }),
        period,
        amountHint: amountsOf(prev.year).monthlySelfEmployed ?? null,
      }));
      continue;
    }

    events.push(event({
      key: 'self', year: Y, month, day: 25, kind: 'payment',
      title: t('ev.self.title'),
      description: describe(prev.year, period, ({ selfContributions: c }) => t('ev.self.desc', {
        opv: pctOf(c.opv.rate), opvr: pctOf(c.opvr.rate), so: pctOf(c.so.rate), period,
      })),
      period,
      amountHint: amountsOf(prev.year).monthlySelf ?? null,
      items: abbr(['opv', 'opvr', 'so', 'vosms']),
    }));

    if (profile.regime === 'general') {
      const mrp = p.regimes.general.selfSocialTaxMrpMonth;
      events.push(event({
        key: 'selfTax', year: Y, month, day: 25, kind: 'payment',
        title: t('ev.selfTax.title'),
        description: t('ev.selfTax.desc', { mrp, period }),
        period,
        amountHint: mrp * p.mrp,
      }));
    }

    if (profile.hasEmployees) {
      const codes = ['ipn', 'opv', 'vosms', 'opvr', 'so', 'oosms'];
      if (profile.regime === 'general') codes.push('socialTax');
      const items = abbr(codes);
      events.push(event({
        key: 'payroll', year: Y, month, day: 25, kind: 'payment',
        title: t('ev.payroll.title'),
        description: t('ev.payroll.desc', { period, items: items.join(', ') }),
        period,
        amountHint: amountsOf(prev.year).monthlyPayroll ?? null,
        items,
      }));
    }
  }

  // Упрощённая декларация 910.00 (полугодие)
  if (profile.regime === 'simplified') {
    const halves = [
      { month: 2, n: 2, year: Y - 1 },
      { month: 8, n: 1, year: Y },
    ];
    for (const h of halves) {
      const period = t('period.half', { roman: ROMAN[h.n - 1], n: h.n, year: String(h.year) });
      events.push(event({
        key: '910', year: Y, month: h.month, day: 15, kind: 'report', form: '910.00',
        title: t('ev.910.title'),
        description: t('ev.910.desc', { period }) + (profile.hasEmployees ? t('ev.910.employees') : ''),
        period,
      }));
      events.push(event({
        key: '910pay', year: Y, month: h.month, day: 25, kind: 'payment', form: '910.00',
        title: t('ev.910pay.title'),
        description: describe(h.year, period, (q) => t('ev.910pay.desc', { period, rate: pctOf(q.regimes.simplified.rate) })),
        period,
        amountHint: amountsOf(h.year).halfYearIpn ?? null,
      }));
    }
  }

  // Общеустановленный режим
  if (profile.regime === 'general') {
    const period = t('period.year', { year: String(Y - 1) });
    events.push(event({
      key: '220', year: Y, month: 3, day: 31, kind: 'report', form: '220.00',
      title: t('ev.220.title'),
      description: t('ev.220.desc', { period }),
      period,
    }));
    events.push(event({
      key: '220pay', year: Y, month: 4, day: 10, kind: 'payment', form: '220.00',
      title: t('ev.220pay.title'),
      description: describe(Y - 1, period, ({ regimes: { general: g } }) => t('ev.220pay.desc', {
        period, rate: pctOf(g.ipnRate), high: pctOf(g.ipnHighRate), mrp: g.ipnHighThresholdMrpYear,
      })),
      period,
      amountHint: amountsOf(Y - 1).annualIpn ?? null,
    }));
  }

  // Квартальная отчётность
  const quarters = [
    { month: 2, n: 4, year: Y - 1 },
    { month: 5, n: 1, year: Y },
    { month: 8, n: 2, year: Y },
    { month: 11, n: 3, year: Y },
  ].map((q) => ({ ...q, period: t('period.quarter', { roman: ROMAN[q.n - 1], n: q.n, year: String(q.year) }) }));

  if (profile.regime === 'general' && profile.hasEmployees) {
    for (const q of quarters) {
      events.push(event({
        key: '200', year: Y, month: q.month, day: 15, kind: 'report', form: '200.00',
        title: t('ev.200.title'),
        description: t('ev.200.desc', { period: q.period }),
        period: q.period,
      }));
    }
  }

  if (profile.vatPayer) {
    for (const q of quarters) {
      events.push(event({
        key: '300', year: Y, month: q.month, day: 15, kind: 'report', form: '300.00',
        title: t('ev.300.title'),
        description: t('ev.300.desc', { period: q.period }),
        period: q.period,
      }));
      events.push(event({
        key: 'vatpay', year: Y, month: q.month, day: 25, kind: 'payment', form: '300.00',
        title: t('ev.vatpay.title'),
        description: describe(q.year, q.period, ({ vat }) => t('ev.vatpay.desc', { rate: pctOf(vat.rate), period: q.period })),
        period: q.period,
        amountHint: amountsOf(q.year).quarterVat ?? null,
      }));
    }
  }

  // Порядок не зависит от языка: по дате, затем отчёты раньше платежей, затем по типу события
  events.sort((a, b) => a.date.localeCompare(b.date) || b.kind.localeCompare(a.kind) || a.key.localeCompare(b.key));

  return {
    year: Y,
    lang: t.lang,
    profile: { ...profile, year: Y },
    events,
    holidays: listHolidays(Y, t.lang),
    stats: {
      total: events.length,
      reports: events.filter((e) => e.kind === 'report').length,
      payments: events.filter((e) => e.kind === 'payment').length,
      shifted: events.filter((e) => e.shifted).length,
    },
  };
}

/** Ближайшие события от даты (включительно). */
export function upcomingEvents(calendar, fromIso, limit = 5) {
  return calendar.events.filter((e) => e.date >= fromIso).slice(0, limit);
}
