import { getParams } from '../params/index.js';
import { DomainError } from '../errors.js';
import { pct, roundTenge } from '../money.js';
import { calcSelfContributionsMonthly } from './selfContributions.js';
import { calcPayrollAnnual } from './payroll.js';
import { twoStepTax } from './progressive.js';
import { createT } from '../../i18n/index.js';

export const REGIMES = ['selfEmployed', 'simplified', 'general'];

/**
 * Нормализация и проверка входа. Все суммы — годовые, кроме salary и declaredIncome (месячные).
 */
export function normalizeInput(raw = {}, t = createT()) {
  const num = (v, def = 0) => (v === undefined || v === null || v === '' ? def : Number(v));
  const input = {
    year: raw.year === undefined || raw.year === null || raw.year === '' ? undefined : Number(raw.year),
    income: num(raw.income),
    expenses: num(raw.expenses),
    employees: num(raw.employees),
    salary: num(raw.salary),
    declaredIncome: raw.declaredIncome === undefined || raw.declaredIncome === '' ? undefined : num(raw.declaredIncome),
    simplifiedRate: raw.simplifiedRate === undefined || raw.simplifiedRate === '' ? undefined : num(raw.simplifiedRate),
    inputVat: num(raw.inputVat),
    vatVoluntary: Boolean(raw.vatVoluntary),
    applyDeduction: raw.applyDeduction === undefined ? true : Boolean(raw.applyDeduction),
  };
  const errors = [];
  for (const field of ['income', 'expenses', 'employees', 'salary', 'inputVat']) {
    if (!Number.isFinite(input[field]) || input[field] < 0) errors.push(t('v.nonNegative', { field }));
  }
  if (!Number.isInteger(input.employees)) errors.push(t('v.integer', { field: 'employees' }));
  if (input.employees > 0 && input.salary <= 0) errors.push(t('v.salaryRequired'));
  if (input.declaredIncome !== undefined && (!Number.isFinite(input.declaredIncome) || input.declaredIncome < 0)) {
    errors.push(t('v.nonNegative', { field: 'declaredIncome' }));
  }
  if (input.income > 1e13) errors.push(t('v.tooBig', { field: 'income' }));
  if (errors.length) throw new DomainError(t('err.validation'), 'VALIDATION_ERROR', errors);
  return input;
}

function buildResult({ regime, title, eligible, reasons, lines, income, notes = [] }) {
  const byCategory = (cat) => lines.filter((l) => l.category === cat).reduce((s, l) => s + l.amount, 0);
  const taxes = byCategory('tax');
  const contributions = byCategory('contribution');
  const payroll = byCategory('payroll');
  const total = taxes + contributions + payroll;
  return {
    regime,
    title,
    eligible,
    reasons,
    lines,
    totals: { taxes, contributions, payroll, total },
    effectiveRate: income > 0 ? Math.round((total / income) * 10000) / 100 : 0,
    notes,
  };
}

function selfContributionLines(p, declaredIncome, t) {
  const m = calcSelfContributionsMonthly(p, declaredIncome ?? p.mzp, { lang: t.lang });
  return Object.entries(m.items).map(([code, item]) => ({
    code: `self_${code}`,
    label: item.label,
    category: 'contribution',
    monthly: item.amount,
    amount: item.amount * 12,
  }));
}

function payrollLines(p, input, regime, t) {
  if (!input.employees) return { lines: [], annual: null };
  const a = calcPayrollAnnual(p, { ...input, regime });
  const m = a.perEmployeeMonthly;
  const k = input.employees * 12;
  const lines = [
    { code: 'emp_ipn', label: t('line.emp.ipn'), amount: m.withheld.ipn * k },
    { code: 'emp_opv', label: t('line.emp.opv'), amount: m.withheld.opv * k },
    { code: 'emp_vosms', label: t('line.emp.vosms'), amount: m.withheld.vosms * k },
    { code: 'emp_opvr', label: t('line.emp.opvr'), amount: m.employer.opvr * k },
    { code: 'emp_so', label: t('line.emp.so'), amount: m.employer.so * k },
    { code: 'emp_oosms', label: t('line.emp.oosms'), amount: m.employer.oosms * k },
  ];
  if (m.employer.socialTax > 0) {
    lines.push({
      code: 'emp_social_tax',
      label: t('line.emp.socialTax', { mrp: p.payroll.socialTax.mrpPerEmployee }),
      amount: m.employer.socialTax * k,
    });
  }
  return {
    lines: lines.map((l) => ({ ...l, category: 'payroll', monthly: l.amount / 12 })),
    annual: a,
  };
}

// СНР для самозанятых
export function calcSelfEmployed(raw, { lang } = {}) {
  const t = createT(lang);
  const input = normalizeInput(raw, t);
  const p = getParams(input.year);
  const r = p.regimes.selfEmployed;
  const limit = r.incomeLimitMrpYear * p.mrp;
  const reasons = [];
  if (input.income > limit) reasons.push(t('reason.limit', { mrp: r.incomeLimitMrpYear, amount: limit }));
  if (input.employees > 0) reasons.push(t('reason.noEmployees'));

  const split = Object.entries(r.split).map(([code, rate]) => ({
    code: `se_${code}`,
    label: t(`line.se.${code}`, { rate: rate * 100 }),
    category: 'contribution',
    amount: pct(input.income, rate),
  }));
  const lines = [
    { code: 'se_ipn', label: t('line.se.ipn', { rate: r.ipnRate * 100 }), category: 'tax', amount: pct(input.income, r.ipnRate) },
    ...split,
  ];
  for (const l of lines) l.monthly = roundTenge(l.amount / 12);

  return buildResult({
    regime: 'selfEmployed',
    title: t('regime.selfEmployed'),
    eligible: reasons.length === 0,
    reasons,
    lines,
    income: input.income,
    notes: [t('note.se.payment'), t('note.se.who')],
  });
}

// СНР на основе упрощённой декларации (910)
export function calcSimplified(raw, { lang } = {}) {
  const t = createT(lang);
  const input = normalizeInput(raw, t);
  const p = getParams(input.year);
  const r = p.regimes.simplified;
  const rate = input.simplifiedRate ?? r.rate;
  if (rate < r.rateMin || rate > r.rateMax) {
    throw new DomainError(t('err.simpRate', { min: r.rateMin * 100, max: r.rateMax * 100 }), 'VALIDATION_ERROR');
  }
  const limit = r.incomeLimitMrpYear * p.mrp;
  const reasons = [];
  if (input.income > limit) reasons.push(t('reason.limit', { mrp: r.incomeLimitMrpYear, amount: limit }));

  const ipn = {
    code: 'simp_ipn',
    label: t('line.simp.ipn', { rate: rate * 100 }),
    category: 'tax',
    amount: pct(input.income, rate),
    halfYear: pct(input.income / 2, rate),
  };
  ipn.monthly = roundTenge(ipn.amount / 12);
  const payroll = payrollLines(p, input, 'simplified', t);

  return buildResult({
    regime: 'simplified',
    title: t('regime.simplified'),
    eligible: reasons.length === 0,
    reasons,
    lines: [ipn, ...selfContributionLines(p, input.declaredIncome, t), ...payroll.lines],
    income: input.income,
    notes: [t('note.simp.period'), t('note.simp.noVat'), t('note.simp.expenses')],
  });
}

// Общеустановленный режим (ОУР)
export function calcGeneral(raw, { lang } = {}) {
  const t = createT(lang);
  const input = normalizeInput(raw, t);
  const p = getParams(input.year);
  const r = p.regimes.general;
  const selfLines = selfContributionLines(p, input.declaredIncome, t);
  const payroll = payrollLines(p, input, 'general', t);

  const selfOpv = selfLines.find((l) => l.code === 'self_opv').amount;
  const employerPayroll = payroll.annual ? payroll.annual.fot + payroll.annual.employer : 0;
  const taxable = Math.max(input.income - input.expenses - employerPayroll - selfOpv, 0);
  const threshold = r.ipnHighThresholdMrpYear * p.mrp;
  const ipnAmount = twoStepTax(taxable, threshold, r.ipnRate, r.ipnHighRate);

  const lines = [
    {
      code: 'gen_ipn',
      label: t('line.gen.ipn', { rate: r.ipnRate * 100, high: r.ipnHighRate * 100, mrp: r.ipnHighThresholdMrpYear }),
      category: 'tax',
      amount: ipnAmount,
      base: taxable,
    },
    {
      code: 'gen_self_social_tax',
      label: t('line.gen.selfSocialTax', { mrp: r.selfSocialTaxMrpMonth }),
      category: 'tax',
      amount: r.selfSocialTaxMrpMonth * p.mrp * 12,
    },
  ];

  // НДС
  const vatThreshold = p.vat.registrationThresholdMrp * p.mrp;
  const vatPayer = input.vatVoluntary || input.income > vatThreshold;
  const notes = [t('note.gen.base'), t('note.gen.deadlines')];
  if (vatPayer) {
    const outputVat = pct(input.income, p.vat.rate);
    lines.push({
      code: 'gen_vat',
      label: t('line.gen.vat', { rate: p.vat.rate * 100, credit: input.inputVat }),
      category: 'tax',
      amount: Math.max(outputVat - input.inputVat, 0),
    });
    notes.push(input.income > vatThreshold
      ? t('note.gen.vatRequired', { mrp: p.vat.registrationThresholdMrp, amount: vatThreshold })
      : t('note.gen.vatVoluntary'));
    notes.push(t('note.gen.vatNet'));
  }

  const all = [...lines, ...selfLines, ...payroll.lines];
  for (const l of all) if (l.monthly === undefined) l.monthly = roundTenge(l.amount / 12);

  return {
    ...buildResult({ regime: 'general', title: t('regime.general'), eligible: true, reasons: [], lines: all, income: input.income, notes }),
    vatPayer,
  };
}

const CALCULATORS = { selfEmployed: calcSelfEmployed, simplified: calcSimplified, general: calcGeneral };

export function calcRegime(regime, raw, options = {}) {
  const fn = CALCULATORS[regime];
  if (!fn) throw new DomainError(createT(options.lang)('err.unknownRegime', { regime }), 'UNKNOWN_REGIME');
  return fn(raw, options);
}

/**
 * Сравнение режимов. НДС исключается из сравнения нагрузки,
 * так как он перекладывается на покупателя и не является расходом ИП.
 */
export function compareRegimes(raw, options = {}) {
  const t = createT(options.lang);
  const results = REGIMES.map((regime) => calcRegime(regime, raw, options));
  const burden = (res) => res.totals.total - (res.lines.find((l) => l.code === 'gen_vat')?.amount ?? 0);
  const eligible = results.filter((r) => r.eligible);
  const best = eligible.reduce((a, b) => (burden(b) < burden(a) ? b : a), eligible[0]);
  return {
    results: results.map((r) => ({ ...r, burdenWithoutVat: burden(r) })),
    recommended: best?.regime ?? null,
    explanation: best ? t('compare.best', { title: best.title, amount: burden(best) }) : t('compare.none'),
  };
}
