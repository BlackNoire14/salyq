import { Router } from './http/router.js';
import { HttpError, readJson, sendJson, sendText, sendError, setSecurityHeaders } from './http/http.js';
import { serveStatic } from './http/static.js';
import { createRepositories } from './db/repositories.js';
import { hashPassword, verifyPassword, signToken, verifyToken } from './services/auth.js';
import { getParams, SUPPORTED_YEARS, DEFAULT_YEAR } from './domain/params/index.js';
import { calcRegime, compareRegimes, REGIMES } from './domain/calculators/regimes.js';
import { calcEmployeeMonthly } from './domain/calculators/payroll.js';
import { calcSelfContributionsMonthly } from './domain/calculators/selfContributions.js';
import { generateCalendar } from './domain/calendar/calendar.js';
import { listHolidays } from './domain/calendar/holidays.js';
import { toIcs } from './domain/calendar/ics.js';
import { isValidIin } from './domain/iin.js';
import { DomainError } from './domain/errors.js';
import { amountsForCalendar } from './domain/calendar/amounts.js';
import { createT, langFromRequest } from './i18n/index.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Простой ограничитель частоты запросов (на процесс) для эндпоинтов аутентификации. */
function createRateLimiter({ windowMs, max }) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= max;
  };
}

export { amountsForCalendar };

function validateBusiness(body, t) {
  const errors = [];
  const name = String(body.name ?? '').trim();
  if (name.length < 2 || name.length > 120) errors.push(t('v.length', { field: 'name', min: 2, max: 120 }));
  const iin = body.iin ? String(body.iin).trim() : null;
  if (iin && !isValidIin(iin)) errors.push(t('v.iin'));
  if (!REGIMES.includes(body.regime)) errors.push(t('v.oneOf', { field: 'regime', list: REGIMES.join(', ') }));
  const city = body.city ? String(body.city).trim().slice(0, 80) : null;
  if (errors.length) throw new HttpError(422, t('err.businessInvalid'), 'VALIDATION_ERROR', errors);
  const selfEmployed = body.regime === 'selfEmployed';
  return {
    name,
    iin,
    city,
    regime: body.regime,
    hasEmployees: selfEmployed ? false : Boolean(body.hasEmployees),
    vatPayer: body.regime === 'general' ? Boolean(body.vatPayer) : false,
  };
}

const parseId = (value, t) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, t('err.notFound'), 'NOT_FOUND');
  return id;
};

const boolQuery = (v) => v === 'true' || v === '1';

export function createApp({ db, config, logger = console }) {
  const repo = createRepositories(db);
  const router = new Router();
  const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });

  // middleware
  const requireAuth = (ctx) => {
    const header = ctx.req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const payload = verifyToken(token, config.jwtSecret);
    const user = payload && repo.users.findById(payload.sub);
    if (!user) throw new HttpError(401, ctx.t('err.unauthorized'), 'UNAUTHORIZED');
    ctx.user = user;
  };
  const body = async (ctx) => { ctx.body = await readJson(ctx.req, config.maxBodyBytes); };
  const limitAuth = (ctx) => {
    const ip = ctx.req.socket.remoteAddress ?? 'unknown';
    if (!authLimiter(ip)) throw new HttpError(429, ctx.t('err.rateLimited'), 'RATE_LIMITED');
  };
  const loadBusiness = (ctx) => {
    const b = repo.businesses.get(ctx.user.id, parseId(ctx.params.id, ctx.t));
    if (!b) throw new HttpError(404, ctx.t('err.businessNotFound'), 'NOT_FOUND');
    ctx.business = b;
  };

  // служебные
  router.get('/api/health', (ctx) => sendJson(ctx.res, 200, { status: 'ok', time: new Date().toISOString() }));

  router.get('/api/params', (ctx) => {
    const p = getParams(ctx.query.get('year') ?? DEFAULT_YEAR);
    sendJson(ctx.res, 200, { supportedYears: SUPPORTED_YEARS, params: p });
  });

  router.get('/api/holidays', (ctx) => {
    const year = getParams(ctx.query.get('year') ?? DEFAULT_YEAR).year;
    sendJson(ctx.res, 200, { year, holidays: listHolidays(year, ctx.lang) });
  });

  // калькуляторы
  router.post('/api/calc/compare', body, (ctx) => sendJson(ctx.res, 200, compareRegimes(ctx.body, { lang: ctx.lang })));

  router.post('/api/calc/regime/:regime', body, (ctx) => sendJson(ctx.res, 200, calcRegime(ctx.params.regime, ctx.body, { lang: ctx.lang })));

  router.post('/api/calc/payroll', body, (ctx) => {
    const p = getParams(ctx.body.year || DEFAULT_YEAR);
    const gross = Number(ctx.body.gross);
    const regime = ctx.body.regime === 'simplified' ? 'simplified' : 'general';
    const applyDeduction = ctx.body.applyDeduction === undefined ? true : Boolean(ctx.body.applyDeduction);
    sendJson(ctx.res, 200, { year: p.year, regime, ...calcEmployeeMonthly(p, { gross, applyDeduction, regime }, { lang: ctx.lang }) });
  });

  router.post('/api/calc/self-contributions', body, (ctx) => {
    const p = getParams(ctx.body.year || DEFAULT_YEAR);
    const declared = ctx.body.declaredIncome === undefined ? p.mzp : Number(ctx.body.declaredIncome);
    if (!Number.isFinite(declared) || declared < 0) throw new DomainError(ctx.t('v.nonNegative', { field: 'declaredIncome' }), 'VALIDATION_ERROR');
    sendJson(ctx.res, 200, { year: p.year, ...calcSelfContributionsMonthly(p, declared, { lang: ctx.lang }) });
  });

  // календарь (публичный)
  router.post('/api/calendar', body, (ctx) => {
    const cal = generateCalendar(ctx.body, amountsForCalendar({ ...ctx.body, regime: ctx.body.regime ?? 'simplified' }, ctx.lang), { lang: ctx.lang });
    sendJson(ctx.res, 200, cal);
  });

  router.get('/api/calendar.ics', (ctx) => {
    const q = ctx.query;
    const cal = generateCalendar({
      year: q.get('year') ?? undefined,
      regime: q.get('regime') ?? 'simplified',
      hasEmployees: boolQuery(q.get('hasEmployees')),
      vatPayer: boolQuery(q.get('vatPayer')),
    }, {}, { lang: ctx.lang });
    sendText(ctx.res, 200, toIcs(cal), 'text/calendar; charset=utf-8', {
      'Content-Disposition': `attachment; filename="tax-calendar-${cal.year}.ics"`,
    });
  });

  // аутентификация
  router.post('/api/auth/register', limitAuth, body, (ctx) => {
    const email = String(ctx.body.email ?? '').trim().toLowerCase();
    const name = String(ctx.body.name ?? '').trim();
    const password = String(ctx.body.password ?? '');
    const errors = [];
    if (!EMAIL_RE.test(email) || email.length > 254) errors.push(ctx.t('v.email'));
    if (name.length < 2 || name.length > 80) errors.push(ctx.t('v.length', { field: 'name', min: 2, max: 80 }));
    if (password.length < 8 || password.length > 128) errors.push(ctx.t('v.length', { field: 'password', min: 8, max: 128 }));
    if (errors.length) throw new HttpError(422, ctx.t('err.form'), 'VALIDATION_ERROR', errors);
    if (repo.users.findByEmail(email)) throw new HttpError(409, ctx.t('err.emailTaken'), 'EMAIL_TAKEN');
    const user = repo.users.create({ email, name, passwordHash: hashPassword(password) });
    const token = signToken({ sub: user.id }, config.jwtSecret, config.jwtTtlSeconds);
    sendJson(ctx.res, 201, { token, user });
  });

  router.post('/api/auth/login', limitAuth, body, (ctx) => {
    const email = String(ctx.body.email ?? '').trim().toLowerCase();
    const row = repo.users.findByEmail(email);
    // Одинаковый ответ для неизвестного email и неверного пароля
    if (!row || !verifyPassword(String(ctx.body.password ?? ''), row.password_hash)) {
      throw new HttpError(401, ctx.t('err.credentials'), 'INVALID_CREDENTIALS');
    }
    const user = repo.users.findById(row.id);
    const token = signToken({ sub: user.id }, config.jwtSecret, config.jwtTtlSeconds);
    sendJson(ctx.res, 200, { token, user });
  });

  router.get('/api/auth/me', requireAuth, (ctx) => sendJson(ctx.res, 200, { user: ctx.user }));

  // бизнесы (профили ИП)
  router.get('/api/businesses', requireAuth, (ctx) => sendJson(ctx.res, 200, { items: repo.businesses.list(ctx.user.id) }));

  router.post('/api/businesses', requireAuth, body, (ctx) => {
    const b = repo.businesses.create(ctx.user.id, validateBusiness(ctx.body, ctx.t));
    sendJson(ctx.res, 201, b);
  });

  router.get('/api/businesses/:id', requireAuth, loadBusiness, (ctx) => sendJson(ctx.res, 200, ctx.business));

  router.put('/api/businesses/:id', requireAuth, loadBusiness, body, (ctx) => {
    sendJson(ctx.res, 200, repo.businesses.update(ctx.user.id, ctx.business.id, validateBusiness(ctx.body, ctx.t)));
  });

  router.delete('/api/businesses/:id', requireAuth, loadBusiness, (ctx) => {
    repo.businesses.remove(ctx.user.id, ctx.business.id);
    ctx.res.writeHead(204).end();
  });

  const businessCalendar = (ctx) => {
    const b = ctx.business;
    const year = ctx.query.get('year') ?? undefined;
    const profile = { year, regime: b.regime, hasEmployees: b.hasEmployees, vatPayer: b.vatPayer };
    const cal = generateCalendar(profile, amountsForCalendar(profile, ctx.lang), { lang: ctx.lang });
    const done = repo.eventStatus.doneIds(b.id);
    cal.events = cal.events.map((e) => ({ ...e, done: done.has(e.id) }));
    return cal;
  };

  router.get('/api/businesses/:id/calendar', requireAuth, loadBusiness, (ctx) => {
    sendJson(ctx.res, 200, { business: ctx.business, ...businessCalendar(ctx) });
  });

  router.get('/api/businesses/:id/calendar.ics', requireAuth, loadBusiness, (ctx) => {
    const cal = businessCalendar(ctx);
    sendText(ctx.res, 200, toIcs(cal), 'text/calendar; charset=utf-8', {
      'Content-Disposition': `attachment; filename="tax-calendar-${ctx.business.id}-${cal.year}.ics"`,
    });
  });

  router.put('/api/businesses/:id/events/:eventId', requireAuth, loadBusiness, body, (ctx) => {
    const eventId = String(ctx.params.eventId);
    if (eventId.length > 200) throw new HttpError(422, ctx.t('err.eventId'), 'VALIDATION_ERROR');
    repo.eventStatus.set(ctx.business.id, eventId, Boolean(ctx.body.done));
    sendJson(ctx.res, 200, { eventId, done: Boolean(ctx.body.done) });
  });

  // история расчётов
  router.get('/api/calculations', requireAuth, (ctx) => sendJson(ctx.res, 200, { items: repo.calculations.list(ctx.user.id) }));

  router.post('/api/calculations', requireAuth, body, (ctx) => {
    const { kind = 'compare', title, input = {}, businessId } = ctx.body;
    if (!['compare', 'regime', 'payroll'].includes(kind)) throw new HttpError(422, 'kind: compare | regime | payroll', 'VALIDATION_ERROR');
    if (businessId !== undefined && businessId !== null && !repo.businesses.get(ctx.user.id, Number(businessId))) {
      throw new HttpError(422, ctx.t('v.businessMissing'), 'VALIDATION_ERROR');
    }
    // Результат пересчитывается на сервере — клиентским данным не доверяем
    let result;
    const opts = { lang: ctx.lang };
    if (kind === 'compare') result = compareRegimes(input, opts);
    else if (kind === 'regime') result = calcRegime(input.regime, input, opts);
    else result = calcEmployeeMonthly(getParams(input.year || DEFAULT_YEAR), { gross: Number(input.gross), applyDeduction: input.applyDeduction !== false, regime: input.regime }, opts);
    const fallback = ctx.t('calc.defaultTitle');
    const safeTitle = String(title ?? fallback).trim().slice(0, 120) || fallback;
    const saved = repo.calculations.create(ctx.user.id, { kind, title: safeTitle, input, result, businessId: businessId ?? null });
    sendJson(ctx.res, 201, saved);
  });

  router.delete('/api/calculations/:id', requireAuth, (ctx) => {
    if (!repo.calculations.remove(ctx.user.id, parseId(ctx.params.id, ctx.t))) throw new HttpError(404, ctx.t('err.notFound'), 'NOT_FOUND');
    ctx.res.writeHead(204).end();
  });

  // обработчик запросов
  return async function handle(req, res) {
    const started = Date.now();
    setSecurityHeaders(res);
    const url = new URL(req.url, 'http://localhost');
    const lang = langFromRequest(req, url.searchParams);
    const t = createT(lang);
    try {
      if (url.pathname.startsWith('/api/')) {
        const match = router.match(req.method, url.pathname);
        if (!match) throw new HttpError(404, t('err.route'), 'NOT_FOUND');
        if (match.methodNotAllowed) throw new HttpError(405, t('err.method'), 'METHOD_NOT_ALLOWED');
        const ctx = { req, res, params: match.params, query: url.searchParams, lang, t };
        for (const h of match.handlers) {
          await h(ctx);
          if (res.writableEnded) break;
        }
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        await serveStatic(req, res, url.pathname, config.publicDir);
      } else {
        throw new HttpError(405, t('err.method'), 'METHOD_NOT_ALLOWED');
      }
    } catch (err) {
      if (!res.headersSent) sendError(res, err, logger);
      else res.end();
    } finally {
      if (config.env !== 'test' && url.pathname.startsWith('/api/')) {
        logger.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`);
      }
    }
  };
}
