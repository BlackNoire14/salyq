import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { getParams } from '../src/domain/params/index.js';
import { calcEmployeeMonthly } from '../src/domain/calculators/payroll.js';
import { calcSelfContributionsMonthly } from '../src/domain/calculators/selfContributions.js';
import { calcSelfEmployed, calcSimplified, calcGeneral, compareRegimes, normalizeInput } from '../src/domain/calculators/regimes.js';
import { twoStepTax } from '../src/domain/calculators/progressive.js';
import { roundTenge } from '../src/domain/money.js';
import { isValidIin } from '../src/domain/iin.js';
import { DomainError } from '../src/domain/errors.js';

const p = getParams(2026);
const total = (res, code) => res.lines.find((l) => l.code === code)?.amount;

describe('Параметры 2026', () => {
  test('МРП и МЗП по закону о бюджете', () => {
    assert.equal(p.mrp, 4325);
    assert.equal(p.mzp, 85000);
  });
  test('неподдерживаемый год → DomainError', () => {
    assert.throws(() => getParams(1999), DomainError);
  });
});

describe('Округление и прогрессия', () => {
  test('округление до тенге', () => {
    assert.equal(roundTenge(10.5), 11);
    assert.equal(roundTenge(10.49), 10);
    assert.equal(roundTenge(0.1 + 0.2), 0);
    assert.equal(roundTenge(-10.5), -11);
  });
  test('15 % применяется только к превышению', () => {
    assert.equal(twoStepTax(100, 1000, 0.1, 0.15), 10);
    assert.equal(twoStepTax(1500, 1000, 0.1, 0.15), 175);
    assert.equal(twoStepTax(0, 1000, 0.1, 0.15), 0);
  });
});

describe('Взносы ИП за себя', () => {
  test('минимальные платежи при доходе 1 МЗП', () => {
    const r = calcSelfContributionsMonthly(p, 85000);
    assert.equal(r.items.opv.amount, 8500);
    assert.equal(r.items.opvr.amount, 2975);
    assert.equal(r.items.so.amount, 4250);
    assert.equal(r.items.vosms.amount, 5950);
    assert.equal(r.total, 21675);
  });
  test('доход ниже МЗП поднимается до минимума', () => {
    assert.equal(calcSelfContributionsMonthly(p, 10000).total, 21675);
  });
  test('максимумы: ОПВ 50 МЗП, СО 7 МЗП', () => {
    const r = calcSelfContributionsMonthly(p, 100_000_000);
    assert.equal(r.items.opv.amount, 425000);
    assert.equal(r.items.opvr.amount, 148750);
    assert.equal(r.items.so.amount, 29750);
  });
});

describe('Зарплата работника', () => {
  test('300 000 ₸ на ОУР с вычетом', () => {
    const r = calcEmployeeMonthly(p, { gross: 300000, regime: 'general' });
    assert.equal(r.withheld.opv, 30000);
    assert.equal(r.withheld.vosms, 6000);
    assert.equal(r.deduction, 129750);
    assert.equal(r.ipnBase, 134250);
    assert.equal(r.withheld.ipn, 13425);
    assert.equal(r.net, 250575);
    assert.equal(r.employer.opvr, 10500);
    assert.equal(r.employer.so, 13500); // 5 % от (300 000 − 30 000)
    assert.equal(r.employer.oosms, 9000);
    assert.equal(r.employer.socialTax, 4325); // ИП на ОУР: 1 МРП за работника
  });
  test('на упрощёнке социальный налог не платится', () => {
    const r = calcEmployeeMonthly(p, { gross: 300000, regime: 'simplified' });
    assert.equal(r.employer.socialTax, 0);
  });
  test('без вычета ИПН больше', () => {
    const a = calcEmployeeMonthly(p, { gross: 300000, applyDeduction: false });
    assert.equal(a.withheld.ipn, 26400);
  });
  test('нулевая зарплата → все нули', () => {
    const r = calcEmployeeMonthly(p, { gross: 0 });
    assert.equal(r.totalToBudget, 0);
  });
  test('отрицательная зарплата → ошибка', () => {
    assert.throws(() => calcEmployeeMonthly(p, { gross: -1 }), DomainError);
  });
  test('высокая зарплата: потолки ОПВ и ВОСМС, ставка 15 %', () => {
    const r = calcEmployeeMonthly(p, { gross: 10_000_000 });
    assert.equal(r.withheld.opv, 425000);
    assert.equal(r.withheld.vosms, 34000);
    assert.ok(r.withheld.ipn > (10_000_000 - 425000 - 34000 - 129750) * 0.1);
  });
});

describe('Режимы', () => {
  test('самозанятый: 4 % от дохода, ИПН 0', () => {
    const r = calcSelfEmployed({ year: 2026, income: 6_000_000 });
    assert.equal(r.eligible, true);
    assert.equal(r.totals.total, 240000);
    assert.equal(total(r, 'se_ipn'), 0);
  });
  test('самозанятый: превышение лимита 3 600 МРП', () => {
    const r = calcSelfEmployed({ year: 2026, income: 3600 * 4325 + 1 });
    assert.equal(r.eligible, false);
    assert.match(r.reasons[0], /лимит/);
  });
  test('самозанятый: работники запрещены', () => {
    assert.equal(calcSelfEmployed({ year: 2026, income: 1e6, employees: 1, salary: 100000 }).eligible, false);
  });
  test('упрощёнка: 4 % ИПН + взносы за себя', () => {
    const r = calcSimplified({ year: 2026, income: 10_000_000 });
    assert.equal(total(r, 'simp_ipn'), 400000);
    assert.equal(r.totals.contributions, 21675 * 12);
    assert.equal(r.lines.find((l) => l.code === 'simp_ipn').halfYear, 200000);
  });
  test('упрощёнка: ставка маслихата 2 %', () => {
    assert.equal(total(calcSimplified({ year: 2026, income: 10_000_000, simplifiedRate: 0.02 }), 'simp_ipn'), 200000);
  });
  test('упрощёнка: ставка вне диапазона → ошибка', () => {
    assert.throws(() => calcSimplified({ year: 2026, income: 1, simplifiedRate: 0.1 }), DomainError);
  });
  test('упрощёнка: лимит 600 000 МРП', () => {
    assert.equal(calcSimplified({ year: 2026, income: 600000 * 4325 + 1 }).eligible, false);
  });
  test('ОУР: ИПН с дохода за вычетом расходов и ОПВ', () => {
    const r = calcGeneral({ year: 2026, income: 20_000_000, expenses: 8_000_000 });
    const taxable = 20_000_000 - 8_000_000 - 8500 * 12;
    assert.equal(total(r, 'gen_ipn'), Math.round(taxable * 0.1));
    assert.equal(total(r, 'gen_self_social_tax'), 2 * 4325 * 12);
    assert.equal(r.vatPayer, false);
  });
  test('ОУР: НДС при превышении порога 10 000 МРП', () => {
    const r = calcGeneral({ year: 2026, income: 50_000_000, inputVat: 1_000_000 });
    assert.equal(r.vatPayer, true);
    assert.equal(total(r, 'gen_vat'), 50_000_000 * 0.16 - 1_000_000);
  });
  test('ОУР: расходы больше дохода → ИПН 0', () => {
    assert.equal(total(calcGeneral({ year: 2026, income: 1_000_000, expenses: 5_000_000 }), 'gen_ipn'), 0);
  });
  test('сравнение: малый доход без работников → самозанятый', () => {
    const c = compareRegimes({ year: 2026, income: 3_000_000 });
    assert.equal(c.recommended, 'selfEmployed');
  });
  test('сравнение: с работниками самозанятый недоступен', () => {
    const c = compareRegimes({ year: 2026, income: 30_000_000, employees: 3, salary: 200000, expenses: 1_000_000 });
    assert.notEqual(c.recommended, 'selfEmployed');
    assert.equal(c.results.find((r) => r.regime === 'selfEmployed').eligible, false);
  });
  test('сравнение: высокая маржа расходов → ОУР выгоднее', () => {
    const c = compareRegimes({ year: 2026, income: 40_000_000, expenses: 38_000_000 });
    assert.equal(c.recommended, 'general');
  });
  test('валидация входа', () => {
    assert.throws(() => normalizeInput({ year: 2026, income: -5 }), (e) => e.code === 'VALIDATION_ERROR');
    assert.throws(() => normalizeInput({ year: 2026, employees: 1.5, salary: 1 }), DomainError);
    assert.throws(() => normalizeInput({ year: 2026, employees: 2 }), /Некорректные/);
  });
});

describe('ИИН', () => {
  test('корректный ИИН', () => {
    // 11 цифр с весами 1..11: контрольная сумма
    const base = '90010130000';
    const sum = base.split('').reduce((s, d, i) => s + Number(d) * (i + 1), 0) % 11;
    assert.ok(sum !== 10);
    assert.equal(isValidIin(base + sum), true);
    assert.equal(isValidIin(base + ((sum + 1) % 10)), false);
  });
  test('неверный формат', () => {
    assert.equal(isValidIin('123'), false);
    assert.equal(isValidIin('abcdefghijkl'), false);
  });
});

describe('Параметры 2027', () => {
  const p27 = getParams(2027);
  test('МРП 4 693, МЗП 110 000, ОПВР 4,5 %', () => {
    assert.equal(p27.mrp, 4693);
    assert.equal(p27.mzp, 110000);
    assert.equal(p27.selfContributions.opvr.rate, 0.045);
    assert.equal(p27.payroll.opvr.rate, 0.045);
  });
  test('соцналог ИП за работника — 1 МРП независимо от зарплаты', () => {
    assert.equal(calcEmployeeMonthly(p27, { gross: 300000 }).employer.socialTax, 4693);
    assert.equal(calcEmployeeMonthly(p27, { gross: 900000 }).employer.socialTax, 4693);
  });
  test('год по умолчанию — 2027', () => {
    assert.equal(getParams().year, 2027);
  });
  test('взносы ИП за себя с 1 МЗП — 29 150 ₸/мес', () => {
    const r = calcSelfContributionsMonthly(p27, 110000);
    assert.equal(r.total, 11000 + 4950 + 5500 + 7700);
  });
  test('базовый вычет 30 МРП = 140 790 ₸, порог 15 % = 39 890 500 ₸', () => {
    assert.equal(p27.payroll.ipn.baseDeductionMrp * p27.mrp, 140790);
    assert.equal(p27.payroll.ipn.highThresholdMrpYear * p27.mrp, 39890500);
  });
  test('упрощёнка 2027: лимит 600 000 МРП', () => {
    assert.equal(calcSimplified({ year: 2027, income: 600000 * 4693 }).eligible, true);
    assert.equal(calcSimplified({ year: 2027, income: 600000 * 4693 + 1 }).eligible, false);
  });
});
