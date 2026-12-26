/**
 * Выбранный налоговый год: общий для всех экранов, хранится в localStorage.
 * Список лет и параметры приходят из API, поэтому новый год добавляется только в src/domain/params.
 */
import { api } from './api.js';
import { t } from './i18n.js';

const STORAGE_KEY = 'salyq.year';
let years = [2026, 2027];
let current = Number(localStorage.getItem(STORAGE_KEY));
const cache = new Map();

if (!years.includes(current)) current = years.at(-1);

export const getYear = () => current;
/** Параметры выбранного (или указанного) года; null, если загрузить их не удалось. */
export const yearParams = (year = current) => cache.get(year) ?? null;
/** Минимальные зарплаты всех лет: по ним видно, что пользователь не менял значение по умолчанию. */
export const knownMzp = () => [...cache.values()].map((p) => p.mzp);

export async function loadYears() {
  const { supportedYears } = await api.params();
  years = supportedYears;
  if (!years.includes(current)) current = years.at(-1);
  const all = await Promise.all(years.map((y) => api.params(y)));
  all.forEach(({ params }) => cache.set(params.year, params));
}

export function setYear(value) {
  const year = Number(value);
  if (!years.includes(year) || year === current) return;
  current = year;
  localStorage.setItem(STORAGE_KEY, String(year));
  window.dispatchEvent(new Event('year:changed'));
}

export const yearButtons = () => years
  .map((y) => `<button type="button" data-year="${y}" class="${y === current ? 'active' : ''}" aria-pressed="${y === current}">${y}</button>`)
  .join('');

/** Переключатель года внутри формы или карточки. */
export const yearField = () => `
  <div class="field">
    <span class="label">${t('year.label')}</span>
    <div class="year-field" role="group" aria-label="${t('year.label')}">${yearButtons()}</div>
  </div>`;

// Один обработчик на все переключатели: и в шапке, и в формах
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-year]');
  if (btn) setYear(btn.dataset.year);
});
