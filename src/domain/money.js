/**
 * Денежные утилиты. Суммы налогов в РК исчисляются в целых тенге
 * (п. о округлении: менее 50 тиын отбрасываются, 50 и более — до тенге).
 */
export function roundTenge(value) {
  // Симметричное округление «half up»; 1e-9 устраняет ошибки вида 0.1 + 0.2
  const sign = value < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(value) + 1e-9);
}

export const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** Сумма в долях с округлением до тенге. */
export const pct = (base, rate) => roundTenge(base * rate);

export const sum = (values) => values.reduce((acc, v) => acc + v, 0);

export function formatKzt(value) {
  return `${new Intl.NumberFormat('ru-RU').format(Math.round(value))} ₸`;
}
