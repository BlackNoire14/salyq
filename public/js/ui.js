/** UI-утилиты: экранирование, форматирование, уведомления. */
import { t, locale } from './i18n.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const formatters = new Map();
function nf(fractionDigits = 0) {
  const key = `${locale()}:${fractionDigits}`;
  if (!formatters.has(key)) {
    formatters.set(key, new Intl.NumberFormat(locale(), { maximumFractionDigits: fractionDigits, minimumFractionDigits: 0 }));
  }
  return formatters.get(key);
}
export const money = (n) => `${nf().format(Math.round(Number(n) || 0))} ₸`;
export const num = (n) => nf().format(Math.round(Number(n) || 0));
export const decimal = (n, digits = 2) => nf(digits).format(Number(n) || 0);

export const monthName = (index) => t('months')[index];

export function humanDate(iso, withWeekday = false) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = t('weekdays')[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const date = t('dateFormat', { d, month: t('monthsGen')[m - 1] });
  return withWeekday ? `${date}, ${wd}` : date;
}

export const weekday = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return t('weekdays')[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function daysBetween(fromIso, toIso) {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

let toastTimer;
export function toast(message, { error = false } = {}) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.toggle('err', error);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

export function errorBox(err) {
  const details = Array.isArray(err?.details) && err.details.length
    ? `<ul>${err.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`
    : '';
  return `<div class="alert alert--err" role="alert">${esc(err?.message ?? t('common.error'))}${details}</div>`;
}

/** Читает значения формы: числа из type=number, булевы из checkbox. */
export function readForm(form) {
  const data = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') data[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) data[el.name] = el.value; }
    else if (el.type === 'number') data[el.name] = el.value === '' ? undefined : Number(el.value);
    else data[el.name] = el.value;
  }
  return data;
}

export function debounce(fn, ms = 300) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const REGIMES = ['selfEmployed', 'simplified', 'general'];
export const regimeLabel = (code) => t(`regime.${code}`);
export const regimeShort = (code) => t(`regimeShort.${code}`);
