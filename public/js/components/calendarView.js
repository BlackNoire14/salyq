import { t, locale, getLang } from '../i18n.js';
import { esc, money, humanDate, weekday, todayIso, daysBetween, monthName } from '../ui.js';

/** Короткие названия дней недели, начиная с понедельника. */
const weekdaysFromMonday = () => {
  const w = t('weekdays');
  return [...w.slice(1), w[0]];
};

// В части браузеров нет казахской локали Intl, поэтому для kk дата собирается из словаря.
const fullDate = (iso) => (getLang() === 'kk'
  ? `${iso.slice(0, 4)} ж. ${humanDate(iso, true)}`
  : new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale(), {
    weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }));

function nextDeadline(cal) {
  const today = todayIso();
  const next = cal.events.find((e) => e.date >= today && !e.done);
  if (!next) return `<p class="alert alert--info">${esc(t('cv.allPast', { year: cal.year }))}</p>`;
  const days = daysBetween(today, next.date);
  const sameDay = cal.events.filter((e) => e.date === next.date && !e.done);
  return `
    <div class="next-deadline">
      <div class="next-deadline__days">${days}<small>${esc(t('cv.days', { n: days }))}</small></div>
      <div>
        <div class="small muted">${esc(t('cv.next', { date: fullDate(next.date) }))}</div>
        <div><strong>${sameDay.map((e) => esc(e.title)).join(' · ')}</strong></div>
      </div>
    </div>`;
}

function monthGrid(year, month, eventsByDate, holidays, today) {
  const first = new Date(Date.UTC(year, month, 1));
  const offset = (first.getUTCDay() + 6) % 7; // понедельник — первый день
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  let cells = weekdaysFromMonday().map((d) => `<div class="dow">${esc(d)}</div>`).join('');
  cells += '<div></div>'.repeat(offset);
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const wd = (offset + d - 1) % 7;
    const evs = eventsByDate.get(iso) ?? [];
    const cls = ['day'];
    if (wd >= 5) cls.push('day--off');
    if (holidays.has(iso)) cls.push('day--holiday');
    if (iso === today) cls.push('day--today');
    let title = holidays.get(iso) ?? '';
    if (evs.length) {
      const kinds = new Set(evs.map((e) => e.kind));
      cls.push('day--event', kinds.size > 1 ? 'day--both' : `day--${[...kinds][0]}`);
      if (evs.every((e) => e.done)) cls.push('day--done');
      title = evs.map((e) => e.title).join('\n');
    }
    cells += `<div class="${cls.join(' ')}" ${evs.length ? `data-jump="${iso}" role="button" tabindex="0"` : ''} title="${esc(title)}">${d}</div>`;
  }
  return `<div class="month"><h3>${esc(monthName(month))}</h3><div class="month__grid">${cells}</div></div>`;
}

function timeline(cal, { editable }) {
  let html = '';
  let lastMonth = -1;
  for (const e of cal.events) {
    const m = Number(e.date.slice(5, 7)) - 1;
    if (m !== lastMonth) {
      html += `<div class="month-sep">${esc(monthName(m))} ${e.date.slice(0, 4)}</div>`;
      lastMonth = m;
    }
    const shifted = e.shifted ? ` · ${esc(t('cv.shiftedFrom', { date: humanDate(e.originalDate) }))}` : '';
    html += `
      <div class="tl-item ${e.done ? 'tl-item--done' : ''}" id="ev-${esc(e.id)}" data-date="${esc(e.date)}">
        <div class="tl-date">${esc(humanDate(e.date))}
          <small>${esc(weekday(e.date))}${shifted}</small>
        </div>
        <div>
          <div class="tl-title">${esc(e.title)}</div>
          <div class="tl-desc">${esc(e.description)}</div>
        </div>
        <div class="tl-side">
          <span class="badge badge--${e.kind}">${esc(e.kind === 'report' ? t('cv.report') : t('cv.payment'))}${e.form ? ` · ${esc(e.form)}` : ''}</span>
          ${e.amountHint ? `<span class="num small">≈ ${money(e.amountHint)}</span>` : ''}
          ${editable ? `<label class="check small"><input type="checkbox" data-event="${esc(e.id)}" ${e.done ? 'checked' : ''}> ${esc(t('cv.markDone'))}</label>` : ''}
        </div>
      </div>`;
  }
  return `<div class="timeline">${html}</div>`;
}

/**
 * Рендерит календарь (сводка, сетка месяцев, список) в контейнер.
 * @param {HTMLElement} root
 * @param {object} cal  ответ API календаря
 * @param {object} opts { editable, onToggle(eventId, done) }
 */
export function renderCalendar(root, cal, { editable = false, onToggle } = {}) {
  const today = todayIso();
  const byDate = new Map();
  for (const e of cal.events) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  const holidays = new Map(cal.holidays.map((h) => [h.date, h.name]));
  const done = cal.events.filter((e) => e.done).length;

  root.innerHTML = `
    ${nextDeadline(cal)}
    <div class="row" style="margin:16px 0 10px;gap:8px">
      <span class="badge">${esc(t('cv.events', { n: cal.stats.total }))}</span>
      <span class="badge badge--report">${esc(t('cv.reports', { n: cal.stats.reports }))}</span>
      <span class="badge badge--payment">${esc(t('cv.payments', { n: cal.stats.payments }))}</span>
      <span class="badge badge--warn">${esc(t('cv.shifted', { n: cal.stats.shifted }))}</span>
      ${editable ? `<span class="badge badge--ok">${esc(t('cv.done', { done, total: cal.stats.total }))}</span>` : ''}
    </div>
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected="true" data-tab="list">${esc(t('cv.tabList'))}</button>
      <button role="tab" aria-selected="false" data-tab="grid">${esc(t('cv.tabGrid'))}</button>
    </div>
    <div data-panel="list">${timeline(cal, { editable })}</div>
    <div data-panel="grid" hidden>
      <div class="legend" style="margin-bottom:12px">
        <span><i class="lg-report"></i>${esc(t('cv.legendReport'))}</span>
        <span><i class="lg-payment"></i>${esc(t('cv.legendPayment'))}</span>
        <span><i class="lg-holiday"></i>${esc(t('cv.legendHoliday'))}</span>
      </div>
      <div class="months">${Array.from({ length: 12 }, (_, m) => monthGrid(cal.year, m, byDate, holidays, today)).join('')}</div>
    </div>`;

  const switchTab = (name) => {
    root.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    root.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  };
  root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  const jump = (iso) => {
    switchTab('list');
    const target = root.querySelector(`.tl-item[data-date="${iso}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  root.querySelectorAll('[data-jump]').forEach((el) => {
    el.addEventListener('click', () => jump(el.dataset.jump));
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); jump(el.dataset.jump); } });
  });

  if (editable && onToggle) {
    root.querySelectorAll('input[data-event]').forEach((cb) => {
      cb.addEventListener('change', () => onToggle(cb.dataset.event, cb.checked));
    });
  }
}
