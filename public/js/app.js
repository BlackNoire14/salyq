import { auth, api } from './api.js';
import { t, getLang, setLang, LANGS } from './i18n.js';
import { getYear, loadYears, yearButtons, yearParams } from './year.js';
import { money } from './ui.js';
import { renderHome } from './views/home.js';
import { renderCalc } from './views/calc.js';
import { renderPayroll } from './views/payroll.js';
import { renderCalendarPage } from './views/calendar.js';
import { renderCabinet } from './views/cabinet.js';

const routes = {
  '': renderHome,
  calc: renderCalc,
  payroll: renderPayroll,
  calendar: renderCalendarPage,
  cabinet: renderCabinet,
};

const currentRoute = () => location.hash.replace(/^#\/?/, '').split('?')[0];

function navigate({ keepScroll = false } = {}) {
  const route = currentRoute();
  const view = routes[route] ?? renderHome;
  const root = document.getElementById('app');
  document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
  document.title = t(`title.${routes[route] ? route || 'home' : 'home'}`);
  document.getElementById('nav').classList.remove('open');
  const scroll = window.scrollY;
  root.innerHTML = '';
  view(root);
  if (keepScroll) window.scrollTo(0, scroll);
  else {
    window.scrollTo(0, 0);
    root.focus({ preventScroll: true });
  }
}

function updateNav() {
  document.getElementById('navCabinet').textContent = auth.token
    ? `${t('nav.cabinet')}${auth.user ? ` · ${auth.user.name}` : ''}`
    : t('nav.signIn');
}

/** Тексты из index.html: шапка, подвал, подписи для экранных дикторов. */
function applyStaticTexts() {
  document.documentElement.lang = getLang();
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  document.querySelector('meta[name="description"]').setAttribute('content', t('meta.description'));
  document.querySelectorAll('#langSwitch button').forEach((b) => {
    const active = b.dataset.lang === getLang();
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  applyYear();
  updateNav();
}

/** Переключатель года в шапке и строка с показателями года в подвале. */
function applyYear() {
  document.querySelectorAll('[data-year-switch]').forEach((el) => { el.innerHTML = yearButtons(); });
  const p = yearParams();
  document.getElementById('footerLaw').textContent = p ? t('footer.law', { year: getYear(), mrp: money(p.mrp), mzp: money(p.mzp) }) : '';
}

function buildLangSwitch() {
  const box = document.getElementById('langSwitch');
  box.innerHTML = LANGS.map((l) => `<button type="button" data-lang="${l.code}" lang="${l.code}" title="${l.name}">${l.label}</button>`).join('');
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lang]');
    if (btn) setLang(btn.dataset.lang);
  });
}

window.addEventListener('hashchange', () => navigate());
window.addEventListener('auth:changed', updateNav);
window.addEventListener('lang:changed', () => {
  applyStaticTexts();
  navigate({ keepScroll: true });
});
window.addEventListener('year:changed', () => {
  applyYear();
  navigate({ keepScroll: true });
});
document.getElementById('navToggle').addEventListener('click', (e) => {
  const nav = document.getElementById('nav');
  nav.classList.toggle('open');
  e.currentTarget.setAttribute('aria-expanded', String(nav.classList.contains('open')));
});

buildLangSwitch();
// Без параметров года экраны всё равно открываются и сами покажут ошибку связи
await loadYears().catch(() => {});
applyStaticTexts();
if (auth.token) {
  api.me().then(({ user }) => { auth.user = user; updateNav(); }).catch(() => updateNav());
}
navigate();
