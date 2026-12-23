/**
 * Проверка ИИН/БИН Республики Казахстан (12 цифр, контрольный разряд).
 * Алгоритм: сумма первых 11 цифр с весами 1..11 по модулю 11;
 * если результат 10 — повторный расчёт с весами 3..11,1,2; если снова 10 — номер недействителен.
 */
export function isValidIin(value) {
  if (!/^\d{12}$/.test(String(value))) return false;
  const d = String(value).split('').map(Number);
  const w1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const w2 = [3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2];
  let check = w1.reduce((s, w, i) => s + w * d[i], 0) % 11;
  if (check === 10) {
    check = w2.reduce((s, w, i) => s + w * d[i], 0) % 11;
    if (check === 10) return false;
  }
  return check === d[11];
}
