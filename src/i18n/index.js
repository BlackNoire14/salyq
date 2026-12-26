import ru from './ru.js';
import kk from './kk.js';
import en from './en.js';

export const LANGS = ['ru', 'kk', 'en'];
export const DEFAULT_LANG = 'ru';

const CATALOGS = { ru, kk, en };
const LOCALES = { ru: 'ru-RU', kk: 'ru-RU', en: 'en-US' }; // в части браузеров нет данных kk-KZ, а запись чисел у kk и ru одинаковая

export function normalizeLang(value) {
  const code = String(value ?? '').trim().slice(0, 2).toLowerCase();
  return LANGS.includes(code) ? code : DEFAULT_LANG;
}

/** Язык запроса: параметр ?lang= важнее заголовка Accept-Language. */
export function langFromRequest(req, query) {
  const fromQuery = query?.get?.('lang');
  if (fromQuery) return normalizeLang(fromQuery);
  const header = String(req?.headers?.['accept-language'] ?? '');
  return normalizeLang(header.split(',')[0]);
}

const cache = new Map();

/**
 * Возвращает функцию перевода t(key, vars). Числа в подстановках форматируются
 * по правилам языка (разделители разрядов и дробной части).
 */
export function createT(lang) {
  const code = normalizeLang(lang);
  if (cache.has(code)) return cache.get(code);
  const dict = CATALOGS[code];
  const nf = new Intl.NumberFormat(LOCALES[code], { maximumFractionDigits: 2 });
  const format = (v) => (typeof v === 'number' ? nf.format(v) : String(v ?? ''));
  const t = (key, vars = {}) => {
    const template = dict[key] ?? CATALOGS[DEFAULT_LANG][key];
    if (template === undefined) return key;
    if (Array.isArray(template)) return template;
    return template.replace(/\{(\w+)\}/g, (_, name) => format(vars[name]));
  };
  t.lang = code;
  t.num = format;
  cache.set(code, t);
  return t;
}
