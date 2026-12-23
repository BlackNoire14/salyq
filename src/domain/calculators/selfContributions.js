import { clamp, pct } from '../money.js';
import { createT } from '../../i18n/index.js';

/**
 * Обязательные социальные платежи ИП «за себя» за один месяц.
 * ИП сам определяет облагаемый доход (declaredIncome) в пределах установленных минимума и максимума.
 *
 * @param {object} p  налоговые параметры года
 * @param {number} declaredIncome  заявленный ежемесячный доход для исчисления взносов, ₸
 * @param {object} [options]  { lang } — язык подписей
 */
export function calcSelfContributionsMonthly(p, declaredIncome = p.mzp, { lang } = {}) {
  const t = createT(lang);
  const c = p.selfContributions;
  const base = (rule) => clamp(declaredIncome, rule.minBaseMzp * p.mzp, rule.maxBaseMzp * p.mzp);

  const opvBase = base(c.opv);
  const opvrBase = base(c.opvr);
  const soBase = base(c.so);
  const vosmsBase = c.vosms.baseMzp * p.mzp;

  const result = {
    opv: { label: t('line.self.opv', { rate: c.opv.rate * 100 }), base: opvBase, amount: pct(opvBase, c.opv.rate) },
    opvr: { label: t('line.self.opvr', { rate: c.opvr.rate * 100 }), base: opvrBase, amount: pct(opvrBase, c.opvr.rate) },
    so: { label: t('line.self.so', { rate: c.so.rate * 100 }), base: soBase, amount: pct(soBase, c.so.rate) },
    vosms: {
      label: t('line.self.vosms', { rate: c.vosms.rate * 100, base: c.vosms.baseMzp }),
      base: vosmsBase,
      amount: pct(vosmsBase, c.vosms.rate),
    },
  };
  const total = Object.values(result).reduce((s, x) => s + x.amount, 0);
  return { items: result, total };
}
