import { api, auth } from '../api.js';
import { t } from '../i18n.js';
import { esc, money, decimal, readForm, debounce, errorBox, toast, num } from '../ui.js';
import { getYear, yearField, yearParams } from '../year.js';

const STORAGE_KEY = 'salyq.payroll';

export function renderPayroll(root) {
  const year = getYear();
  const p = yearParams();
  const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') ?? { gross: 300000, regime: 'general', applyDeduction: true };
  root.innerHTML = `
    <div class="page-head">
      <h1>${esc(t('pay.title'))}</h1>
      <p>${esc(t('pay.lead', { year }))}</p>
    </div>
    <div class="layout-side">
      <form class="card form sticky" id="payForm" novalidate>
        <h2>${esc(t('pay.params'))}</h2>
        ${yearField()}
        <div class="field">
          <label for="gross">${esc(t('pay.gross'))}</label>
          <input type="number" id="gross" name="gross" min="0" step="1000" value="${s.gross ?? ''}">
        </div>
        <fieldset class="field">
          <span class="label">${esc(t('pay.employerRegime'))}</span>
          <div class="segmented">
            <input type="radio" id="rg" name="regime" value="general" ${s.regime === 'simplified' ? '' : 'checked'}><label for="rg">${esc(t('pay.general'))}</label>
            <input type="radio" id="rs" name="regime" value="simplified" ${s.regime === 'simplified' ? 'checked' : ''}><label for="rs">${esc(t('pay.simplified'))}</label>
          </div>
          <span class="hint">${esc(t('pay.regimeHint'))}</span>
        </fieldset>
        <label class="check"><input type="checkbox" name="applyDeduction" ${s.applyDeduction === false ? '' : 'checked'}> ${esc(t('pay.deduction'))}</label>
        <div class="row">
          <button class="btn" type="submit">${esc(t('common.calculate'))}</button>
          <button class="btn btn--ghost" type="button" id="saveBtn">${esc(t('common.save'))}</button>
        </div>
      </form>
      <div id="out"></div>
    </div>`;

  const form = root.querySelector('#payForm');
  const out = root.querySelector('#out');
  let last = null;

  const run = async () => {
    const d = readForm(form);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
    const input = { year, gross: d.gross ?? 0, regime: d.regime, applyDeduction: d.applyDeduction };
    try {
      const r = await api.payroll(input);
      last = input;
      const share = r.gross ? decimal((r.totalToBudget / r.gross) * 100, 1) : '0';
      out.innerHTML = `
        <section class="grid grid-3">
          <div class="card stat"><div class="stat__label">${esc(t('pay.net'))}</div><div class="big-net num">${money(r.net)}</div></div>
          <div class="card stat"><div class="stat__label">${esc(t('pay.employerCost'))}</div><div class="stat__value num">${money(r.employerCost)}</div></div>
          <div class="card stat"><div class="stat__label">${esc(t('pay.toBudget'))}</div><div class="stat__value num">${money(r.totalToBudget)}</div>
            <div class="small muted">${esc(t('pay.ofGross', { value: share }))}</div></div>
        </section>
        <section class="grid grid-2" style="margin-top:18px">
          <div class="card">
            <h3>${esc(t('pay.withheldTitle'))}</h3>
            <dl class="kv">
              <dt>${esc(t('pay.accrued'))}</dt><dd>${money(r.gross)}</dd>
              <dt>${esc(t('pay.opv'))}</dt><dd>− ${money(r.withheld.opv)}</dd>
              <dt>${esc(t('pay.vosms'))}</dt><dd>− ${money(r.withheld.vosms)}</dd>
              <dt>${esc(t('pay.deductionRow'))}</dt><dd class="muted">${money(r.deduction)}</dd>
              <dt>${esc(t('pay.ipnBase'))}</dt><dd>${money(r.ipnBase)}</dd>
              <dt>${esc(t('pay.ipn'))}</dt><dd>− ${money(r.withheld.ipn)}</dd>
              <dt class="total">${esc(t('pay.payout'))}</dt><dd class="total">${money(r.net)}</dd>
            </dl>
          </div>
          <div class="card">
            <h3>${esc(t('pay.employerTitle'))}</h3>
            <dl class="kv">
              <dt>${esc(t('pay.opvr', { rate: decimal((p?.payroll.opvr.rate ?? 0) * 100) }))}</dt><dd>${money(r.employer.opvr)}</dd>
              <dt>${esc(t('pay.so'))}</dt><dd>${money(r.employer.so)}</dd>
              <dt>${esc(t('pay.oosms'))}</dt><dd>${money(r.employer.oosms)}</dd>
              <dt>${esc(t('pay.socialTax', { mrp: p?.payroll.socialTax.mrpPerEmployee ?? 1 }))}</dt><dd>${r.regime === 'simplified' ? `<span class="muted">${esc(t('pay.notPaid'))}</span>` : money(r.employer.socialTax)}</dd>
              <dt class="total">${esc(t('pay.employerTotal'))}</dt><dd class="total">${money(r.employer.total)}</dd>
            </dl>
          </div>
        </section>
        <p class="alert alert--info" style="margin-top:18px">${esc(t('pay.note'))}</p>`;
    } catch (err) {
      out.innerHTML = errorBox(err);
    }
  };

  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  form.addEventListener('input', debounce(run, 300));
  form.addEventListener('change', debounce(run, 50));
  root.querySelector('#saveBtn').addEventListener('click', async () => {
    if (!auth.token) { toast(t('common.signInToSave')); location.hash = '#/cabinet'; return; }
    try {
      await api.saveCalculation({ kind: 'payroll', title: `${t('pay.saveTitle', { gross: num(last?.gross ?? 0) })} · ${year}`, input: last });
      toast(t('common.saved'));
    } catch (err) { toast(err.message, { error: true }); }
  });
  run();
}
