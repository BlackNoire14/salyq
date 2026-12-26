import { api, auth } from '../api.js';
import { t, locale } from '../i18n.js';
import { esc, money, readForm, errorBox, toast, downloadBlob, REGIMES, regimeLabel, regimeShort } from '../ui.js';
import { getYear, yearButtons } from '../year.js';
import { renderCalendar } from '../components/calendarView.js';

function authForms(root, onDone) {
  root.innerHTML = `
    <div class="page-head">
      <h1>${esc(t('cab.title'))}</h1>
      <p>${esc(t('cab.lead'))}</p>
    </div>
    <div class="grid grid-2" style="max-width:860px">
      <form class="card form" id="loginForm" novalidate>
        <h2>${esc(t('cab.login'))}</h2>
        <div class="field"><label for="le">${esc(t('cab.email'))}</label><input type="email" id="le" name="email" autocomplete="email" required></div>
        <div class="field"><label for="lp">${esc(t('cab.password'))}</label><input type="password" id="lp" name="password" autocomplete="current-password" required></div>
        <div data-err></div>
        <button class="btn" type="submit">${esc(t('cab.signIn'))}</button>
      </form>
      <form class="card form" id="regForm" novalidate>
        <h2>${esc(t('cab.register'))}</h2>
        <div class="field"><label for="rn">${esc(t('cab.name'))}</label><input type="text" id="rn" name="name" autocomplete="name" required></div>
        <div class="field"><label for="re">${esc(t('cab.email'))}</label><input type="email" id="re" name="email" autocomplete="email" required></div>
        <div class="field"><label for="rp">${esc(t('cab.password'))}</label><input type="password" id="rp" name="password" autocomplete="new-password" minlength="8" required>
          <span class="hint">${esc(t('cab.passwordHint'))}</span></div>
        <div data-err></div>
        <button class="btn btn--gold" type="submit">${esc(t('cab.create'))}</button>
      </form>
    </div>`;

  const bind = (id, fn) => {
    const form = root.querySelector(id);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button');
      btn.disabled = true;
      form.querySelector('[data-err]').innerHTML = '';
      try {
        const { token, user } = await fn(readForm(form));
        auth.token = token;
        auth.user = user;
        window.dispatchEvent(new Event('auth:changed'));
        toast(t('cab.welcome', { name: user.name }));
        onDone();
      } catch (err) {
        form.querySelector('[data-err]').innerHTML = errorBox(err);
      } finally {
        btn.disabled = false;
      }
    });
  };
  bind('#loginForm', api.login);
  bind('#regForm', api.register);
}

function businessForm(b = {}) {
  return `
    <form class="form" id="bizForm" novalidate>
      <div class="field"><label for="bn">${esc(t('biz.name'))}</label><input type="text" id="bn" name="name" value="${esc(b.name ?? '')}" placeholder="${esc(t('biz.placeholder'))}" required></div>
      <div class="row-2">
        <div class="field"><label for="bi">${esc(t('biz.iin'))} <span class="muted">${esc(t('common.optionalShort'))}</span></label><input type="text" id="bi" name="iin" inputmode="numeric" maxlength="12" value="${esc(b.iin ?? '')}"></div>
        <div class="field"><label for="bc">${esc(t('biz.city'))}</label><input type="text" id="bc" name="city" value="${esc(b.city ?? '')}"></div>
      </div>
      <div class="field"><label for="br">${esc(t('biz.regime'))}</label>
        <select id="br" name="regime">${REGIMES.map((v) => `<option value="${v}" ${b.regime === v ? 'selected' : ''}>${esc(regimeLabel(v))}</option>`).join('')}</select>
      </div>
      <label class="check"><input type="checkbox" name="hasEmployees" ${b.hasEmployees ? 'checked' : ''}> ${esc(t('biz.hasEmployees'))}</label>
      <label class="check"><input type="checkbox" name="vatPayer" ${b.vatPayer ? 'checked' : ''}> ${esc(t('biz.vat'))}</label>
      <div data-err></div>
      <div class="row"><button class="btn" type="submit">${esc(b.id ? t('common.save') : t('common.add'))}</button>
        ${b.id ? `<button class="btn btn--ghost" type="button" data-cancel>${esc(t('common.cancel'))}</button>` : ''}</div>
    </form>`;
}

// Выбранный профиль сохраняется при смене года и языка
let selected = null;

async function dashboard(root) {
  root.innerHTML = `
    <div class="page-head row" style="justify-content:space-between">
      <div><h1>${esc(t('cab.dashboard'))}</h1><p class="muted" style="margin:0">${esc(auth.user.name)} · ${esc(auth.user.email)}</p></div>
      <button class="btn btn--ghost" id="logout">${esc(t('cab.logout'))}</button>
    </div>
    <div class="layout-side">
      <div>
        <section class="card">
          <div class="card__head"><h2>${esc(t('cab.myBiz'))}</h2></div>
          <ul class="list" id="bizList"></ul>
        </section>
        <section class="card" id="bizEditor">
          <h3>${esc(t('cab.newBiz'))}</h3>
          ${businessForm()}
        </section>
        <section class="card">
          <h3>${esc(t('cab.history'))}</h3>
          <ul class="list" id="history"></ul>
        </section>
      </div>
      <section class="card" id="bizCalendar"><div class="empty">${esc(t('cab.noBizCalendar'))}</div></section>
    </div>`;

  root.querySelector('#logout').addEventListener('click', () => {
    auth.token = null;
    auth.user = null;
    window.dispatchEvent(new Event('auth:changed'));
    authForms(root, () => dashboard(root));
  });

  let businesses = [];

  const bindBizForm = (container, existing) => {
    const form = container.querySelector('#bizForm');
    const syncFlags = () => {
      const se = form.regime.value === 'selfEmployed';
      form.hasEmployees.disabled = se;
      form.vatPayer.disabled = form.regime.value !== 'general';
      if (se) form.hasEmployees.checked = false;
      if (form.regime.value !== 'general') form.vatPayer.checked = false;
    };
    form.regime.addEventListener('change', syncFlags);
    syncFlags();
    form.querySelector('[data-cancel]')?.addEventListener('click', resetEditor);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = readForm(form);
      const payload = { name: d.name, iin: d.iin || null, city: d.city, regime: d.regime, hasEmployees: Boolean(d.hasEmployees), vatPayer: Boolean(d.vatPayer) };
      try {
        const saved = existing ? await api.updateBusiness(existing.id, payload) : await api.createBusiness(payload);
        toast(existing ? t('cab.updated') : t('cab.added'));
        selected = saved.id;
        resetEditor();
        await loadBusinesses();
      } catch (err) {
        form.querySelector('[data-err]').innerHTML = errorBox(err);
      }
    });
  };

  function resetEditor() {
    const ed = root.querySelector('#bizEditor');
    ed.innerHTML = `<h3>${esc(t('cab.newBiz'))}</h3>${businessForm()}`;
    bindBizForm(ed, null);
  }

  async function loadCalendar() {
    const box = root.querySelector('#bizCalendar');
    const b = businesses.find((x) => x.id === selected);
    if (!b) { box.innerHTML = `<div class="empty">${esc(t('cab.noBizCalendar'))}</div>`; return; }
    box.innerHTML = `<div class="empty">${esc(t('common.loading'))}</div>`;
    try {
      const cal = await api.businessCalendar(b.id, getYear());
      box.innerHTML = `
        <div class="card__head">
          <div><h2>${esc(b.name)}</h2><span class="badge">${esc(regimeLabel(b.regime))}</span>
            ${b.hasEmployees ? `<span class="badge">${esc(t('cab.withEmployees'))}</span>` : ''} ${b.vatPayer ? `<span class="badge">${esc(t('cab.vat'))}</span>` : ''}</div>
          <div class="row no-print" style="gap:8px">
            <div class="year-field" role="group" aria-label="${esc(t('year.label'))}">${yearButtons()}</div>
            <button class="btn btn--ghost btn--sm" id="bizIcs">${esc(t('calp.ics'))}</button>
          </div>
        </div>
        <div id="calBody"></div>`;
      renderCalendar(box.querySelector('#calBody'), cal, {
        editable: true,
        onToggle: async (eventId, done) => {
          try {
            await api.setEventDone(b.id, eventId, done);
            toast(done ? t('cab.markedDone') : t('cab.unmarked'));
            loadCalendar();
          } catch (err) { toast(err.message, { error: true }); }
        },
      });
      box.querySelector('#bizIcs').addEventListener('click', async () => {
        const res = await api.businessIcs(b.id, getYear());
        downloadBlob(await res.blob(), `tax-calendar-${cal.year}.ics`);
      });
    } catch (err) {
      box.innerHTML = errorBox(err);
    }
  }

  async function loadBusinesses() {
    const list = root.querySelector('#bizList');
    try {
      ({ items: businesses } = await api.businesses());
    } catch (err) {
      list.innerHTML = errorBox(err);
      return;
    }
    if (!businesses.some((b) => b.id === selected)) selected = businesses[0]?.id ?? null;
    list.innerHTML = businesses.length
      ? businesses.map((b) => `
        <li class="list-item ${b.id === selected ? 'selected' : ''}">
          <div><strong>${esc(b.name)}</strong><div class="small muted">${esc(regimeLabel(b.regime))}${b.city ? ` · ${esc(b.city)}` : ''}</div></div>
          <div class="row" style="gap:6px">
            <button class="btn btn--ghost btn--sm" data-open="${b.id}">${esc(t('cab.calendarBtn'))}</button>
            <button class="btn btn--ghost btn--sm" data-edit="${b.id}" aria-label="${esc(t('common.edit'))}">✎</button>
            <button class="btn btn--danger btn--sm" data-del="${b.id}" aria-label="${esc(t('common.delete'))}">✕</button>
          </div>
        </li>`).join('')
      : `<li class="empty">${esc(t('cab.noBiz'))}</li>`;
    list.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', () => { selected = Number(el.dataset.open); loadBusinesses(); }));
    list.querySelectorAll('[data-edit]').forEach((el) => el.addEventListener('click', () => {
      const b = businesses.find((x) => x.id === Number(el.dataset.edit));
      const ed = root.querySelector('#bizEditor');
      ed.innerHTML = `<h3>${esc(t('cab.editing'))}</h3>${businessForm(b)}`;
      bindBizForm(ed, b);
      ed.scrollIntoView({ behavior: 'smooth' });
    }));
    list.querySelectorAll('[data-del]').forEach((el) => el.addEventListener('click', async () => {
      const b = businesses.find((x) => x.id === Number(el.dataset.del));
      if (!confirm(t('cab.confirmDelete', { name: b.name }))) return;
      await api.deleteBusiness(b.id);
      toast(t('cab.deleted'));
      loadBusinesses();
    }));
    loadCalendar();
  }

  async function loadHistory() {
    const list = root.querySelector('#history');
    try {
      const { items } = await api.calculations();
      list.innerHTML = items.length
        ? items.map((c) => {
          let summary = '';
          if (c.kind === 'compare') {
            const best = c.result.results.find((r) => r.regime === c.result.recommended);
            summary = best ? esc(t('cab.best', { regime: regimeShort(best.regime), amount: money(best.burdenWithoutVat) })) : '';
          } else if (c.kind === 'payroll') {
            summary = esc(t('cab.payrollSummary', { net: money(c.result.net), budget: money(c.result.totalToBudget) }));
          }
          return `<li class="list-item"><div><strong>${esc(c.title)}</strong>
            <div class="small muted">${esc(new Date(`${c.createdAt.replace(' ', 'T')}Z`).toLocaleString(locale()))}</div>
            <div class="small">${summary}</div></div>
            <button class="btn btn--danger btn--sm" data-cdel="${c.id}" aria-label="${esc(t('common.delete'))}">✕</button></li>`;
        }).join('')
        : `<li class="empty">${esc(t('cab.historyEmpty'))}</li>`;
      list.querySelectorAll('[data-cdel]').forEach((el) => el.addEventListener('click', async () => {
        await api.deleteCalculation(el.dataset.cdel);
        loadHistory();
      }));
    } catch (err) {
      list.innerHTML = errorBox(err);
    }
  }

  bindBizForm(root.querySelector('#bizEditor'), null);
  await Promise.all([loadBusinesses(), loadHistory()]);
}

export async function renderCabinet(root) {
  if (!auth.token) return authForms(root, () => dashboard(root));
  try {
    if (!auth.user) ({ user: auth.user } = await api.me());
    await dashboard(root);
  } catch {
    authForms(root, () => dashboard(root));
  }
}
