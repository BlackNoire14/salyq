/** Клиент REST API. Токен хранится в localStorage, язык ответа передаётся в Accept-Language. */
import { getLang, t } from './i18n.js';

const TOKEN_KEY = 'salyq.token';

export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  set token(v) { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); },
  user: null,
};

export class ApiError extends Error {
  constructor(status, payload) {
    super(payload?.error?.message ?? `${t('common.error')} ${status}`);
    this.status = status;
    this.code = payload?.error?.code;
    this.details = payload?.error?.details;
  }
}

async function request(method, url, body, { raw = false } = {}) {
  const headers = { 'Accept-Language': getLang() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
  let res;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    // fetch падает только при сетевой ошибке: сервер не запущен или нет связи.
    throw new ApiError(0, { error: {
      code: 'NETWORK_ERROR',
      message: t('err.network'),
    } });
  }
  if (res.status === 401 && auth.token) {
    auth.token = null;
    auth.user = null;
    window.dispatchEvent(new Event('auth:changed'));
  }
  if (!res.ok) {
    let payload = null;
    try { payload = await res.json(); } catch { /* пустое тело */ }
    throw new ApiError(res.status, payload);
  }
  if (raw) return res;
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  params: (year) => request('GET', `/api/params${year ? `?year=${year}` : ''}`),
  compare: (input) => request('POST', '/api/calc/compare', input),
  payroll: (input) => request('POST', '/api/calc/payroll', input),
  calendar: (profile) => request('POST', '/api/calendar', profile),
  calendarIcsUrl: (profile) => `/api/calendar.ics?${new URLSearchParams({
    ...(profile.year ? { year: String(profile.year) } : {}),
    regime: profile.regime,
    hasEmployees: String(Boolean(profile.hasEmployees)),
    vatPayer: String(Boolean(profile.vatPayer)),
    lang: getLang(),
  })}`,

  register: (data) => request('POST', '/api/auth/register', data),
  login: (data) => request('POST', '/api/auth/login', data),
  me: () => request('GET', '/api/auth/me'),

  businesses: () => request('GET', '/api/businesses'),
  createBusiness: (b) => request('POST', '/api/businesses', b),
  updateBusiness: (id, b) => request('PUT', `/api/businesses/${id}`, b),
  deleteBusiness: (id) => request('DELETE', `/api/businesses/${id}`),
  businessCalendar: (id, year) => request('GET', `/api/businesses/${id}/calendar${year ? `?year=${year}` : ''}`),
  businessIcs: (id, year) => request('GET', `/api/businesses/${id}/calendar.ics${year ? `?year=${year}` : ''}`, undefined, { raw: true }),
  setEventDone: (id, eventId, done) => request('PUT', `/api/businesses/${id}/events/${encodeURIComponent(eventId)}`, { done }),

  calculations: () => request('GET', '/api/calculations'),
  saveCalculation: (data) => request('POST', '/api/calculations', data),
  deleteCalculation: (id) => request('DELETE', `/api/calculations/${id}`),
};
