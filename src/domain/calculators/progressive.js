import { roundTenge } from '../money.js';

/**
 * Прогрессивный налог с двумя ступенями: baseRate до порога, highRate — с превышения.
 * Повышенная ставка применяется только к сумме сверх порога.
 */
export function twoStepTax(taxable, threshold, baseRate, highRate) {
  if (taxable <= 0) return 0;
  const low = Math.min(taxable, threshold);
  const high = Math.max(taxable - threshold, 0);
  return roundTenge(low * baseRate + high * highRate);
}
