import params2026 from './2026.js';
import params2027 from './2027.js';
import { DomainError } from '../errors.js';

const registry = new Map([[2026, params2026], [2027, params2027]]);

export const SUPPORTED_YEARS = [...registry.keys()].sort();
export const DEFAULT_YEAR = SUPPORTED_YEARS[SUPPORTED_YEARS.length - 1];

/** Параметры года или null, если год не поддерживается (например, период до 2026 года). */
export const findParams = (year) => registry.get(Number(year)) ?? null;

/** Возвращает налоговые параметры за год или бросает DomainError. */
export function getParams(year = DEFAULT_YEAR) {
  const y = Number(year);
  const params = registry.get(y);
  if (!params) {
    throw new DomainError(
      `Параметры за ${year} год не поддерживаются. Доступны: ${SUPPORTED_YEARS.join(', ')}`,
      'UNSUPPORTED_YEAR',
    );
  }
  return params;
}
