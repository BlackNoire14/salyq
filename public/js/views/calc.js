import { api, auth } from '../api.js';
import { t } from '../i18n.js';
import { esc, money, num, decimal, readForm, debounce, errorBox, toast, regimeShort } from '../ui.js';
import { getYear, knownMzp, yearField, yearParams } from '../year.js';

const STORAGE_KEY = 'salyq.calc';

function regimeCard(r, recommended, income) {
  const best = r.regime === recommended;
  const totals = r.totals;
  const total = r.burdenWithoutVat || 1;
  const vat = r.lines.find((l) => l.code === 'gen_vat');
  const share = (v) => `${Math.max(0, (v / total) * 100).toFixed(1)}%`;
  const rate = income > 0 ? decimal((r.burdenWithoutVat / income) * 100) : '0';
  return `
    <article class="regime ${best ? 'regime--best' : ''} ${r.eligible ? '' : 'regime--off'}">
      ${best ? `<span class="regime__ribbon">${esc(t('calc.recommended'))}</span>` : ''}
      <div class="regime__title">${esc(r.title)}</div>
      <div class="regime__total">${money(r.burdenWithoutVat)}</div>
      <div class="regime__meta">${esc(t('calc.meta', { month: num(r.burdenWithoutVat / 12), rate }))}</div>
      <div class="bar" aria-hidden="true">
        <span class="b-tax" style="width:${share(totals.taxes - (vat?.amount ?? 0))}"></span>
        <span class="b-contrib" style="width:${share(totals.contributions)}"></span>
        <span class="b-payroll" style="width:${share(totals.payroll)}"></span>
      </div>
      ${r.eligible
        ? `<span class="badge badge--ok">${esc(t('calc.available'))}</span>`
        : `<span class="badge badge--err">${esc(t('calc.unavailable'))}</span><ul class="notes">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`}
      ${vat ? `<span class="badge badge--warn">${esc(t('calc.vatExtra', { amount: money(vat.amount) }))}</span>` : ''}
    </article>`;
}

function detailsTable(r) {
  const groups = [
    ['tax', t('calc.groupTax')],
    ['contribution', t('calc.groupContrib')],
    ['payroll', t('calc.groupPayroll')],
  ];
  let rows = '';
  for (const [cat, label] of groups) {
    const lines = r.lines.filter((l) => l.category === cat);
    if (!lines.length) continue;
    rows += `<tr class="group"><td colspan="3">${esc(label)}</td></tr>`;
    rows += lines.map((l) => `
      <tr><td>${esc(l.label)}</td><td class="r num">${money(l.monthly ?? l.amount / 12)}</td><td class="r num">${money(l.amount)}</td></tr>`).join('');
  }
  return `
    <div class="table-wrap"><table>
      <thead><tr><th>${esc(t('calc.colPayment'))}</th><th class="r">${esc(t('calc.colMonth'))}</th><th class="r">${esc(t('calc.colYear'))}</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>${esc(t('calc.total'))}</td><td class="r num">${money(r.totals.total / 12)}</td><td class="r num">${money(r.totals.total)}</td></tr></tfoot>
    </table></div>
    ${r.notes?.length ? `<ul class="notes" style="margin-top:12px">${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`;
}

export function renderCalc(root) {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') ?? {
    income: 12000000, expenses: 3000000, employees: 0, salary: 250000, simplifiedRate: 4, inputVat: 0, vatVoluntary: false,
  };
  const year = getYear();
  const mzp = yearParams()?.mzp ?? 110000;
  // Значение по умолчанию (1 МЗП) следует за годом, введённое вручную не трогаем
  if (saved.declaredIncome === undefined || knownMzp().includes(saved.declaredIncome)) saved.declaredIncome = mzp;

  root.innerHTML = `
    <div class="page-head">
      <h1>${esc(t('calc.title'))}</h1>
      <p>${esc(t('calc.lead'))}</p>
    </div>
    <div class="layout-side">
      <form class="card form sticky" id="calcForm" novalidate>
        <h2>${esc(t('calc.inputs'))}</h2>
        ${yearField()}
        <div class="field">
          <label for="income">${esc(t('calc.income'))}</label>
          <input type="number" id="income" name="income" min="0" step="1000" inputmode="numeric" value="${saved.income ?? ''}">
          <span class="hint">${esc(t('calc.incomeHint'))}</span>
        </div>
        <div class="field">
          <label for="expenses">${esc(t('calc.expenses'))} <span class="muted">${esc(t('calc.expensesNote'))}</span></label>
          <input type="number" id="expenses" name="expenses" min="0" step="1000" value="${saved.expenses ?? 0}">
          <span class="hint">${esc(t('calc.expensesHint'))}</span>
        </div>
        <div class="row-2">
          <div class="field">
            <label for="employees">${esc(t('calc.employees'))}</label>
            <input type="number" id="employees" name="employees" min="0" step="1" value="${saved.employees ?? 0}">
          </div>
          <div class="field">
            <label for="salary">${esc(t('calc.salary'))}</label>
            <input type="number" id="salary" name="salary" min="0" step="1000" value="${saved.salary ?? 0}">
          </div>
        </div>
        <div class="field">
          <label for="declaredIncome">${esc(t('calc.declared'))}</label>
          <input type="number" id="declaredIncome" name="declaredIncome" min="0" step="1000" value="${saved.declaredIncome}">
          <span class="hint">${esc(t('calc.declaredHint', { mzp: money(mzp) }))}</span>
        </div>
        <div class="field">
          <label for="simplifiedRate">${esc(t('calc.simpRate'))}</label>
          <input type="number" id="simplifiedRate" name="simplifiedRate" min="2" max="6" step="0.5" value="${saved.simplifiedRate ?? 4}">
          <span class="hint">${esc(t('calc.simpRateHint'))}</span>
        </div>
        <div class="field">
          <label for="inputVat">${esc(t('calc.inputVat'))}</label>
          <input type="number" id="inputVat" name="inputVat" min="0" step="1000" value="${saved.inputVat ?? 0}">
        </div>
        <label class="check"><input type="checkbox" name="vatVoluntary" ${saved.vatVoluntary ? 'checked' : ''}> ${esc(t('calc.vatVoluntary'))}</label>
        <div class="row">
          <button class="btn" type="submit">${esc(t('common.calculate'))}</button>
          <button class="btn btn--ghost" type="button" id="saveBtn">${esc(t('calc.saveBtn'))}</button>
        </div>
      </form>

      <div>
        <div id="result"><div class="card empty">${esc(t('calc.empty'))}</div></div>
      </div>
    </div>`;

  const form = root.querySelector('#calcForm');
  const out = root.querySelector('#result');
  let last = null;
  let selectedRegime = null;

  const collect = () => {
    const d = readForm(form);
    return {
      year,
      income: d.income ?? 0,
      expenses: d.expenses ?? 0,
      employees: d.employees ?? 0,
      salary: d.employees ? d.salary ?? 0 : 0,
      declaredIncome: d.declaredIncome,
      simplifiedRate: d.simplifiedRate === undefined ? undefined : d.simplifiedRate / 100,
      inputVat: d.inputVat ?? 0,
      vatVoluntary: d.vatVoluntary,
    };
  };

  const run = async () => {
    const input = collect();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readForm(form) }));
    try {
      const res = await api.compare(input);
      last = { input, res };
      const best = res.results.find((r) => r.regime === res.recommended);
      const initial = selectedRegime ?? best?.regime ?? 'general';
      out.innerHTML = `
        <section class="card">
          <div class="card__head">
            <h2>${esc(t('calc.compareTitle', { year }))}</h2>
            <div class="legend"><span><i class="b-tax"></i>${esc(t('calc.legendTax'))}</span>
              <span><i class="b-contrib"></i>${esc(t('calc.legendContrib'))}</span><span><i class="b-payroll"></i>${esc(t('calc.legendPayroll'))}</span></div>
          </div>
          <div class="regimes">${res.results.map((r) => regimeCard(r, res.recommended, input.income)).join('')}</div>
          <p class="alert alert--info" style="margin-top:16px">${esc(res.explanation)}${input.employees ? esc(t('calc.withheldNote')) : ''}</p>
        </section>
        <section class="card">
          <div class="tabs" role="tablist">
            ${res.results.map((r) => `<button role="tab" data-r="${r.regime}" aria-selected="${r.regime === initial}">${esc(regimeShort(r.regime))}</button>`).join('')}
          </div>
          <div id="details"></div>
        </section>`;
      const showDetails = (regime) => {
        out.querySelectorAll('[data-r]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.r === regime)));
        out.querySelector('#details').innerHTML = detailsTable(res.results.find((r) => r.regime === regime));
      };
      out.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { selectedRegime = b.dataset.r; showDetails(selectedRegime); }));
      showDetails(initial);
    } catch (err) {
      out.innerHTML = errorBox(err);
    }
  };

  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  form.addEventListener('input', debounce(run, 400));

  root.querySelector('#saveBtn').addEventListener('click', async () => {
    if (!auth.token) {
      toast(t('common.signInToSave'));
      location.hash = '#/cabinet';
      return;
    }
    if (!last) await run();
    try {
      const title = `${t('calc.saveTitle', { income: num(last.input.income) })} · ${year}`;
      await api.saveCalculation({ kind: 'compare', title, input: last.input });
      toast(t('calc.savedToCabinet'));
    } catch (err) {
      toast(err.message, { error: true });
    }
  });

  run();
}
