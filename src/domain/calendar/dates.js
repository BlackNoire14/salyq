/** Работа с датами в формате ISO 'YYYY-MM-DD' без привязки к часовому поясу (в UTC). */

export function toIso(date) {
  return date.toISOString().slice(0, 10);
}

export function makeDate(year, month, day) {
  // month: 1..12; Date.UTC корректно переносит переполнение (например, 32 января → 1 февраля)
  return new Date(Date.UTC(year, month - 1, day));
}

export function parseIso(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return makeDate(y, m, d);
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

export function isWeekend(date) {
  const wd = date.getUTCDay();
  return wd === 0 || wd === 6;
}

export function lastDayOfMonth(year, month) {
  return makeDate(year, month + 1, 0).getUTCDate();
}
