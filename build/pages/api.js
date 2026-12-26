/**
 * Клиент API для статической версии (GitHub Pages): сервера нет, поэтому расчёты
 * выполняются в браузере теми же модулями src/domain, а кабинет хранится в localStorage
 * этого устройства. Интерфейс совпадает с public/js/api.js.
 */
import { getLang, t } from './i18n.js';
import { getParams, SUPPORTED_YEARS, DEFAULT_YEAR } from '../lib/domain/params/index.js';
import { calcRegime, compareRegimes, REGIMES } from '../lib/domain/calculators/regimes.js';
import { calcEmployeeMonthly } from '../lib/domain/calculators/payroll.js';
import { generateCalendar } from '../lib/domain/calendar/calendar.js';
import { amountsForCalendar } from '../lib/domain/calendar/amounts.js';
import { toIcs } from '../lib/domain/calendar/ics.js';
import { isValidIin } from '../lib/domain/iin.js';
import { createT } from '../lib/i18n/index.js';

const TOKEN_KEY = 'salyq.token';
const DB_KEY = 'salyq.local.v1';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

const fail = (status, code, message, details) => { throw new ApiError(status, { error: { code, message, details } }); };
const st = () => createT(getLang());
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

/** Выполняет обработчик асинхронно и приводит DomainError к ApiError, как это делал сервер. */
async function run(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err?.name === 'DomainError') fail(422, err.code, err.message, err.details);
    throw err;
  }
}

// локальное хранилище
const load = () => {
  try { return JSON.parse(localStorage.getItem(DB_KEY)) ?? null; } catch { return null; }
};
const empty = () => ({ users: [], businesses: [], calculations: [], done: {}, seq: 1 });
const db = () => load() ?? empty();
const save = (d) => localStorage.setItem(DB_KEY, JSON.stringify(d));
const nextId = (d) => d.seq++;

async function hash(password, salt) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

function currentUser(d = db()) {
  const token = auth.token;
  const user = token && d.users.find((u) => u.token === token);
  if (!user) {
    if (token) {
      auth.token = null;
      auth.user = null;
      window.dispatchEvent(new Event('auth:changed'));
    }
    fail(401, 'UNAUTHORIZED', st()('err.unauthorized'));
  }
  return user;
}
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.createdAt });

function getBusiness(d, user, id) {
  const b = d.businesses.find((x) => x.userId === user.id && x.id === Number(id));
  if (!b) fail(404, 'NOT_FOUND', st()('err.businessNotFound'));
  return b;
}
const businessOut = ({ userId, ...b }) => b;

function validateBusiness(body) {
  const tt = st();
  const errors = [];
  const name = String(body.name ?? '').trim();
  if (name.length < 2 || name.length > 120) errors.push(tt('v.length', { field: 'name', min: 2, max: 120 }));
  const iin = body.iin ? String(body.iin).trim() : null;
  if (iin && !isValidIin(iin)) errors.push(tt('v.iin'));
  if (!REGIMES.includes(body.regime)) errors.push(tt('v.oneOf', { field: 'regime', list: REGIMES.join(', ') }));
  const city = body.city ? String(body.city).trim().slice(0, 80) : null;
  if (errors.length) fail(422, 'VALIDATION_ERROR', tt('err.businessInvalid'), errors);
  return {
    name, iin, city,
    regime: body.regime,
    hasEmployees: body.regime === 'selfEmployed' ? false : Boolean(body.hasEmployees),
    vatPayer: body.regime === 'general' ? Boolean(body.vatPayer) : false,
  };
}

function businessCalendar(d, b, year) {
  const lang = getLang();
  const profile = { year, regime: b.regime, hasEmployees: b.hasEmployees, vatPayer: b.vatPayer };
  const cal = generateCalendar(profile, amountsForCalendar(profile, lang), { lang });
  const done = new Set(d.done[b.id] ?? []);
  cal.events = cal.events.map((e) => ({ ...e, done: done.has(e.id) }));
  return cal;
}

const icsResponse = (cal) => new Response(new Blob([toIcs(cal)], { type: 'text/calendar;charset=utf-8' }));

function payrollCalc(input) {
  const p = getParams(input.year || DEFAULT_YEAR);
  const regime = input.regime === 'simplified' ? 'simplified' : 'general';
  const applyDeduction = input.applyDeduction === undefined ? true : Boolean(input.applyDeduction);
  return { year: p.year, regime, ...calcEmployeeMonthly(p, { gross: Number(input.gross), applyDeduction, regime }, { lang: getLang() }) };
}

export const api = {
  params: (year) => run(() => ({ supportedYears: SUPPORTED_YEARS, params: getParams(year ?? DEFAULT_YEAR) })),
  compare: (input) => run(() => compareRegimes(input, { lang: getLang() })),
  payroll: (input) => run(() => payrollCalc(input)),
  calendar: (profile) => run(() => {
    const lang = getLang();
    return generateCalendar(profile, amountsForCalendar({ ...profile, regime: profile.regime ?? 'simplified' }, lang), { lang });
  }),
  calendarIcsUrl: (profile) => {
    try {
      const cal = generateCalendar({ year: profile.year, regime: profile.regime, hasEmployees: Boolean(profile.hasEmployees), vatPayer: Boolean(profile.vatPayer) }, {}, { lang: getLang() });
      return `data:text/calendar;charset=utf-8,${encodeURIComponent(toIcs(cal))}`;
    } catch {
      return '#';
    }
  },

  register: (data) => run(async () => {
    const tt = st();
    const email = String(data.email ?? '').trim().toLowerCase();
    const name = String(data.name ?? '').trim();
    const password = String(data.password ?? '');
    const errors = [];
    if (!EMAIL_RE.test(email) || email.length > 254) errors.push(tt('v.email'));
    if (name.length < 2 || name.length > 80) errors.push(tt('v.length', { field: 'name', min: 2, max: 80 }));
    if (password.length < 8 || password.length > 128) errors.push(tt('v.length', { field: 'password', min: 8, max: 128 }));
    if (errors.length) fail(422, 'VALIDATION_ERROR', tt('err.form'), errors);
    const d = db();
    if (d.users.some((u) => u.email === email)) fail(409, 'EMAIL_TAKEN', tt('err.emailTaken'));
    const salt = randomHex();
    const user = { id: nextId(d), email, name, salt, passwordHash: await hash(password, salt), token: randomHex(), createdAt: now() };
    d.users.push(user);
    save(d);
    return { token: user.token, user: publicUser(user) };
  }),
  login: (data) => run(async () => {
    const d = db();
    const email = String(data.email ?? '').trim().toLowerCase();
    const user = d.users.find((u) => u.email === email);
    if (!user || (await hash(String(data.password ?? ''), user.salt)) !== user.passwordHash) {
      fail(401, 'INVALID_CREDENTIALS', st()('err.credentials'));
    }
    user.token = randomHex();
    save(d);
    return { token: user.token, user: publicUser(user) };
  }),
  me: () => run(() => ({ user: publicUser(currentUser()) })),

  businesses: () => run(() => {
    const d = db();
    const u = currentUser(d);
    return { items: d.businesses.filter((b) => b.userId === u.id).map(businessOut) };
  }),
  createBusiness: (body) => run(() => {
    const d = db();
    const u = currentUser(d);
    const b = { id: nextId(d), userId: u.id, ...validateBusiness(body), createdAt: now(), updatedAt: now() };
    d.businesses.push(b);
    save(d);
    return businessOut(b);
  }),
  updateBusiness: (id, body) => run(() => {
    const d = db();
    const b = getBusiness(d, currentUser(d), id);
    Object.assign(b, validateBusiness(body), { updatedAt: now() });
    save(d);
    return businessOut(b);
  }),
  deleteBusiness: (id) => run(() => {
    const d = db();
    const b = getBusiness(d, currentUser(d), id);
    d.businesses = d.businesses.filter((x) => x !== b);
    delete d.done[b.id];
    save(d);
    return null;
  }),
  businessCalendar: (id, year) => run(() => {
    const d = db();
    const b = getBusiness(d, currentUser(d), id);
    return { business: businessOut(b), ...businessCalendar(d, b, year) };
  }),
  businessIcs: (id, year) => run(() => {
    const d = db();
    return icsResponse(businessCalendar(d, getBusiness(d, currentUser(d), id), year));
  }),
  setEventDone: (id, eventId, done) => run(() => {
    const d = db();
    const b = getBusiness(d, currentUser(d), id);
    const set = new Set(d.done[b.id] ?? []);
    if (done) set.add(String(eventId)); else set.delete(String(eventId));
    d.done[b.id] = [...set];
    save(d);
    return { eventId, done: Boolean(done) };
  }),

  calculations: () => run(() => {
    const d = db();
    const u = currentUser(d);
    return { items: d.calculations.filter((c) => c.userId === u.id).sort((a, b) => b.id - a.id).slice(0, 50).map(({ userId, ...c }) => c) };
  }),
  saveCalculation: ({ kind = 'compare', title, input = {}, businessId }) => run(() => {
    const d = db();
    const u = currentUser(d);
    const tt = st();
    if (!['compare', 'regime', 'payroll'].includes(kind)) fail(422, 'VALIDATION_ERROR', 'kind: compare | regime | payroll');
    let result;
    const opts = { lang: getLang() };
    if (kind === 'compare') result = compareRegimes(input, opts);
    else if (kind === 'regime') result = calcRegime(input.regime, input, opts);
    else result = payrollCalc({ ...input, applyDeduction: input.applyDeduction !== false });
    const fallback = tt('calc.defaultTitle');
    const c = {
      id: nextId(d), userId: u.id, businessId: businessId ?? null, kind,
      title: String(title ?? fallback).trim().slice(0, 120) || fallback,
      input, result, createdAt: now(),
    };
    d.calculations.push(c);
    save(d);
    const { userId, ...out } = c;
    return out;
  }),
  deleteCalculation: (id) => run(() => {
    const d = db();
    const u = currentUser(d);
    const before = d.calculations.length;
    d.calculations = d.calculations.filter((c) => !(c.userId === u.id && c.id === Number(id)));
    if (d.calculations.length === before) fail(404, 'NOT_FOUND', st()('err.notFound'));
    save(d);
    return null;
  }),
};
