import { api } from '../api.js';
import { t } from '../i18n.js';
import { esc, readForm, errorBox } from '../ui.js';
import { getYear, yearField } from '../year.js';
import { renderCalendar } from '../components/calendarView.js';

const STORAGE_KEY = 'salyq.calendar';

export function renderCalendarPage(root) {
  const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') ?? { regime: 'simplified', hasEmployees: false, vatPayer: false };
  const year = getYear();

  root.innerHTML = `
    <div class="page-head">
      <h1>${esc(t('calp.title', { year }))}</h1>
      <p>${esc(t('calp.lead'))}</p>
    </div>
    <div class="layout-side">
      <form class="card form sticky" id="calForm" novalidate>
        <h2>${esc(t('calp.profile'))}</h2>
        ${yearField()}
        <fieldset class="field">
          <span class="label">${esc(t('calp.regime'))}</span>
          <div class="segmented" style="grid-auto-flow:row">
            ${['selfEmployed', 'simplified', 'general']
              .map((v) => `<input type="radio" id="r-${v}" name="regime" value="${v}" ${s.regime === v ? 'checked' : ''}><label for="r-${v}">${esc(t(`calp.${v}`))}</label>`).join('')}
          </div>
        </fieldset>
        <label class="check"><input type="checkbox" name="hasEmployees" ${s.hasEmployees ? 'checked' : ''}> ${esc(t('calp.hasEmployees'))}</label>
        <label class="check"><input type="checkbox" name="vatPayer" ${s.vatPayer ? 'checked' : ''}> ${esc(t('calp.vatPayer'))}</label>
        <div class="field">
          <label for="income">${esc(t('calp.income'))} <span class="muted">${esc(t('common.optional'))}</span></label>
          <input type="number" id="income" name="income" min="0" step="1000" value="${s.income ?? ''}">
          <span class="hint">${esc(t('calp.incomeHint'))}</span>
        </div>
        <div class="row-2" id="empFields">
          <div class="field"><label for="employees">${esc(t('calp.employees'))}</label><input type="number" id="employees" name="employees" min="0" value="${s.employees ?? 1}"></div>
          <div class="field"><label for="salary">${esc(t('calp.salary'))}</label><input type="number" id="salary" name="salary" min="0" step="1000" value="${s.salary ?? 250000}"></div>
        </div>
        <div class="row no-print">
          <button class="btn" type="submit">${esc(t('calp.build'))}</button>
          <a class="btn btn--ghost" id="icsLink" href="#" download="tax-calendar-${year}.ics">${esc(t('calp.ics'))}</a>
          <button class="btn btn--ghost" type="button" id="printBtn">${esc(t('calp.print'))}</button>
        </div>
        <p class="small muted">${esc(t('calp.icsHint'))}</p>
      </form>
      <div class="card" id="calOut"><div class="empty">${esc(t('common.loading'))}</div></div>
    </div>`;

  const form = root.querySelector('#calForm');
  const out = root.querySelector('#calOut');

  const sync = () => {
    const d = readForm(form);
    const se = d.regime === 'selfEmployed';
    form.hasEmployees.disabled = se;
    form.vatPayer.disabled = d.regime !== 'general';
    if (se) form.hasEmployees.checked = false;
    if (d.regime !== 'general') form.vatPayer.checked = false;
    root.querySelector('#empFields').hidden = !form.hasEmployees.checked;
    return readForm(form);
  };

  const run = async () => {
    const d = sync();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
    const profile = {
      year,
      regime: d.regime,
      hasEmployees: Boolean(d.hasEmployees),
      vatPayer: Boolean(d.vatPayer),
      income: d.income,
      employees: d.hasEmployees ? d.employees ?? 0 : 0,
      salary: d.hasEmployees ? d.salary ?? 0 : 0,
    };
    root.querySelector('#icsLink').href = api.calendarIcsUrl(profile);
    try {
      const cal = await api.calendar(profile);
      renderCalendar(out, cal);
    } catch (err) {
      out.innerHTML = errorBox(err);
    }
  };

  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  form.addEventListener('change', run);
  root.querySelector('#printBtn').addEventListener('click', () => window.print());
  run();
}
