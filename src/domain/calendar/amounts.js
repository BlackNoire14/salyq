import { getParams, findParams } from '../params/index.js';
import { calcRegime } from '../calculators/regimes.js';
import { calcSelfContributionsMonthly } from '../calculators/selfContributions.js';

/**
 * Ориентировочные суммы для календаря на основе расчёта по режиму.
 * Если доход не указан — суммы не подставляются (кроме минимальных платежей за себя).
 * В поле prev — те же суммы по параметрам предыдущего года: в январе платят за декабрь,
 * в феврале — за II полугодие и IV квартал прошлого года.
 */
export function amountsForCalendar(profile, lang) {
  const { year } = getParams(profile.year);
  const amounts = amountsForYear({ ...profile, year }, lang);
  if (findParams(year - 1)) amounts.prev = amountsForYear({ ...profile, year: year - 1 }, lang);
  return amounts;
}

function amountsForYear(profile, lang) {
  const p = getParams(profile.year);
  const amounts = {};
  if (profile.regime !== 'selfEmployed') {
    amounts.monthlySelf = calcSelfContributionsMonthly(p, profile.declaredIncome ?? p.mzp).total;
  }
  if (profile.income === undefined || profile.income === null || profile.income === '') return amounts;

  const input = {
    year: profile.year,
    income: profile.income,
    expenses: profile.expenses ?? 0,
    employees: profile.hasEmployees ? Number(profile.employees ?? 0) : 0,
    salary: profile.salary ?? 0,
    declaredIncome: profile.declaredIncome,
    vatVoluntary: profile.vatPayer,
    inputVat: profile.inputVat ?? 0,
  };
  const res = calcRegime(profile.regime, input, { lang });
  const line = (code) => res.lines.find((l) => l.code === code);
  const payroll = res.lines.filter((l) => l.category === 'payroll').reduce((s, l) => s + l.amount, 0);
  if (payroll) amounts.monthlyPayroll = Math.round(payroll / 12);
  if (profile.regime === 'selfEmployed') amounts.monthlySelfEmployed = Math.round(res.totals.total / 12);
  if (line('simp_ipn')) amounts.halfYearIpn = line('simp_ipn').halfYear;
  if (line('gen_ipn')) amounts.annualIpn = line('gen_ipn').amount;
  if (line('gen_vat')) amounts.quarterVat = Math.round(line('gen_vat').amount / 4);
  return amounts;
}
