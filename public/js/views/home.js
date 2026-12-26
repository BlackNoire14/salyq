import { api } from '../api.js';
import { t } from '../i18n.js';
import { money, decimal, esc } from '../ui.js';
import { getYear } from '../year.js';

const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICONS = {
  scale: svg('<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0L5 7zM19 7l-3 7a3 3 0 0 0 6 0l-3-7z"/>'),
  users: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>'),
  calendar: svg('<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4M8 14h2M14 14h2M8 17.5h2"/>'),
};

const feature = (n, icon, href) => `
  <div class="card feature">
    <span class="feature__icon">${ICONS[icon]}</span>
    <h3>${esc(t(`home.f${n}.title`))}</h3>
    <p class="muted">${esc(t(`home.f${n}.text`))}</p>
    <a href="${href}">${esc(t(`home.f${n}.link`))}</a>
  </div>`;

export async function renderHome(root) {
  const year = getYear();
  const changes = t(`home.changes.${year}`);
  const half = Math.ceil(changes.length / 2);
  const list = (items) => `<ul class="notes">${items.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`;

  root.innerHTML = `
    <section class="hero">
      <div class="hero__eyebrow"><b>${year}</b>${esc(t('home.eyebrow'))}</div>
      <h1>${esc(t('home.title'))} <span>${esc(t('home.titleAccent'))}</span></h1>
      <p>${esc(t('home.lead'))}</p>
      <div class="actions">
        <a class="btn btn--gold" href="#/calc">${esc(t('home.ctaCalc'))}</a>
        <a class="btn btn--light" href="#/calendar">${esc(t('home.ctaCalendar'))}</a>
      </div>
    </section>

    <section class="grid grid-4" style="margin-top:24px" id="stats">
      ${['statMrp', 'statMzp', 'statVat', 'statSimp'].map((k) => `<div class="card stat"><div class="stat__label">${esc(t(`home.${k}`))}</div><div class="stat__value">…</div></div>`).join('')}
    </section>

    <section class="grid grid-3" style="margin-top:24px">
      ${feature(1, 'scale', '#/calc')}
      ${feature(2, 'users', '#/payroll')}
      ${feature(3, 'calendar', '#/calendar')}
    </section>

    <section class="card" style="margin-top:24px">
      <div class="card__head"><h2>${esc(t(`home.changes.${year}.title`))}</h2><span class="badge">${esc(t(`home.changes.${year}.badge`))}</span></div>
      <div class="grid grid-2">${list(changes.slice(0, half))}${list(changes.slice(half))}</div>
    </section>`;

  try {
    const { params: p } = await api.params(year);
    const values = [money(p.mrp), money(p.mzp), `${decimal(p.vat.rate * 100)} %`, `${decimal(p.regimes.simplified.rate * 100)} %`];
    root.querySelectorAll('#stats .stat__value').forEach((el, i) => { el.textContent = values[i]; });
    const hints = [
      t('home.forYear', { year: p.year }),
      t('home.forYear', { year: p.year }),
      t('home.vatHint', { value: decimal((p.vat.registrationThresholdMrp * p.mrp) / 1e6) }),
      t('home.simpHint', { value: decimal((p.regimes.simplified.incomeLimitMrpYear * p.mrp) / 1e9, 1) }),
    ];
    root.querySelectorAll('#stats .stat').forEach((el, i) => el.insertAdjacentHTML('beforeend', `<div class="small muted">${esc(hints[i])}</div>`));
  } catch { /* статистика не критична */ }
}
