import { clamp, pct } from '../money.js';
import { DomainError } from '../errors.js';
import { twoStepTax } from './progressive.js';
import { createT } from '../../i18n/index.js';

/**
 * Расчёт налогов и взносов с заработной платы одного работника за месяц.
 *
 * @param {object} p  налоговые параметры года
 * @param {object} input
 * @param {number} input.gross  начисленная зарплата за месяц, ₸
 * @param {boolean} [input.applyDeduction=true]  применять ли базовый вычет 30 МРП (по заявлению)
 * @param {'simplified'|'general'} [input.regime='general']  режим работодателя (влияет на соцналог)
 */
export function calcEmployeeMonthly(p, { gross, applyDeduction = true, regime = 'general' }, { lang } = {}) {
  if (!Number.isFinite(gross) || gross < 0) {
    throw new DomainError(createT(lang)('err.salary'), 'INVALID_SALARY');
  }
  const r = p.payroll;
  const mzp = p.mzp;
  const mrp = p.mrp;

  if (gross === 0) return emptyPayroll();

  // удержания с работника
  const opv = pct(Math.min(gross, r.opv.maxBaseMzp * mzp), r.opv.rate);
  const vosms = pct(Math.min(gross, r.vosms.maxBaseMzp * mzp), r.vosms.rate);
  const deduction = applyDeduction ? r.ipn.baseDeductionMrp * mrp : 0;
  const ipnBase = Math.max(gross - opv - vosms - deduction, 0);
  const monthlyThreshold = (r.ipn.highThresholdMrpYear * mrp) / 12;
  const ipn = twoStepTax(ipnBase, monthlyThreshold, r.ipn.rate, r.ipn.highRate);
  const net = gross - opv - vosms - ipn;

  // за счёт работодателя
  const opvr = pct(clamp(gross, r.opvr.minBaseMzp * mzp, r.opvr.maxBaseMzp * mzp), r.opvr.rate);
  const so = pct(clamp(gross - opv, r.so.minBaseMzp * mzp, r.so.maxBaseMzp * mzp), r.so.rate);
  const oosms = pct(Math.min(gross, r.oosms.maxBaseMzp * mzp), r.oosms.rate);
  const socialTaxApplies = !(regime === 'simplified' && p.regimes.simplified.socialTax === false);
  const socialTax = socialTaxApplies
    ? r.socialTax.mrpPerEmployee * mrp // ИП платит фиксированную сумму независимо от зарплаты
    : 0;

  const withheld = { opv, vosms, ipn, total: opv + vosms + ipn };
  const employer = { opvr, so, oosms, socialTax, total: opvr + so + oosms + socialTax };

  return {
    gross,
    net,
    deduction,
    ipnBase,
    withheld,
    employer,
    employerCost: gross + employer.total,
    totalToBudget: withheld.total + employer.total,
  };
}

function emptyPayroll() {
  return {
    gross: 0,
    net: 0,
    deduction: 0,
    ipnBase: 0,
    withheld: { opv: 0, vosms: 0, ipn: 0, total: 0 },
    employer: { opvr: 0, so: 0, oosms: 0, socialTax: 0, total: 0 },
    employerCost: 0,
    totalToBudget: 0,
  };
}

/**
 * Годовые суммы по фонду оплаты труда: employees × месячные суммы × 12.
 * Используется в сравнении режимов (все работники с одинаковой зарплатой).
 */
export function calcPayrollAnnual(p, { employees = 0, salary = 0, regime, applyDeduction = true }) {
  const one = calcEmployeeMonthly(p, { gross: salary, applyDeduction, regime });
  const k = employees * 12;
  return {
    employees,
    salary,
    perEmployeeMonthly: one,
    fot: salary * k,
    withheld: one.withheld.total * k,
    employer: one.employer.total * k,
    socialTax: one.employer.socialTax * k,
    ipn: one.withheld.ipn * k,
    employerCost: one.employerCost * k,
  };
}
