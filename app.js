// FeeBus web app. Plain JavaScript, no build step.
const APP = 'FeeBus';
const METHODS = ['Cash', 'UPI', 'Bank', 'Cheque'];

const state = {
  me: null,        // null = not checked yet, false = logged out, object = logged in
  config: null,
  month: thisMonth(),
  homeFilter: 'pending',
  q: '',
  route: '',
};

/* ================= helpers ================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function pad(n) { return String(n).padStart(2, '0'); }
const main = () => $('#main');

function thisMonth() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
function today() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function addMonths(m, n) {
  const [y, mo] = m.split('-').map(Number);
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}
function monthLabel(m, short = false) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleString('en', short ? { month: 'short' } : { month: 'long', year: 'numeric' });
}
function monthShort(m) {
  return m.slice(0, 4) === thisMonth().slice(0, 4) ? monthLabel(m, true) : `${monthLabel(m, true)} '${m.slice(2, 4)}`;
}
/** "November 2026", or "Sep, Oct & Nov 2026" */
function monthsText(list) {
  const sorted = [...list].sort();
  if (!sorted.length) return '';
  if (sorted.length === 1) return monthLabel(sorted[0]);
  const oneYear = new Set(sorted.map((m) => m.slice(0, 4))).size === 1;
  const parts = sorted.map((m) => (oneYear ? monthLabel(m, true) : `${monthLabel(m, true)} '${m.slice(2, 4)}`));
  const joined = `${parts.slice(0, -1).join(', ')} & ${parts.at(-1)}`;
  return oneYear ? `${joined} ${sorted[0].slice(0, 4)}` : joined;
}
function dateLabel(d) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function ago(ts) {
  if (!ts) return '';
  const d = new Date(ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z');
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return dateLabel(d.toISOString().slice(0, 10));
}
function money(n) {
  const cur = state.me?.org?.currency ?? '₹';
  return cur + (Math.round(n * 100) / 100).toLocaleString(cur === '₹' ? 'en-IN' : undefined, { maximumFractionDigits: 2 });
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function avatar(name, size = '') {
  const parts = String(name).trim().split(/\s+/);
  const ini = ((parts[0]?.[0] || '') + (parts.length > 1 ? parts.at(-1)[0] : '')).toUpperCase();
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="av a${h % 6} ${size}" aria-hidden="true">${esc(ini)}</span>`;
}

const ICONS = {
  home: '<path d="M3 11 12 3.5 21 11"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M21.5 20c0-2.8-1.6-4.9-4-5.7"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  check: '<path d="M5 12.5 10 17.5 19.5 7"/>',
  msg: '<path d="M20.5 11.6a8.4 8.4 0 0 1-12.3 7.4L3.5 20.5l1.6-4.5A8.4 8.4 0 1 1 20.5 11.6z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="M15 5.5 8.5 12l6.5 6.5"/>',
  right: '<path d="m9 5.5 6.5 6.5L9 18.5"/>',
  phone: '<path d="M5 4h3.5l2 5-2.3 1.4a11 11 0 0 0 5.4 5.4L15 13.5l5 2V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  edit: '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9.5 8h5M9.5 12h5"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  phoneApp: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18h2"/>',
};
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
const LOGO = `<svg class="logo" viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="120" fill="#FFC531"/><rect x="116" y="120" width="280" height="240" rx="40" fill="#1E2A5A"/><rect x="146" y="152" width="100" height="96" rx="16" fill="#CFE3FF"/><rect x="266" y="152" width="100" height="96" rx="16" fill="#CFE3FF"/><circle cx="170" cy="306" r="18" fill="#FFC531"/><circle cx="342" cy="306" r="18" fill="#FFC531"/><rect x="146" y="340" width="60" height="56" rx="16" fill="#1E2A5A"/><rect x="306" y="340" width="60" height="56" rx="16" fill="#1E2A5A"/></svg>`;

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

/* ================= API ================= */
async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body || {});
  }
  let res;
  try { res = await fetch('/api' + path, opts); }
  catch { throw new Error("Can't reach the server. Check your internet connection."); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    state.me = false;
    if (!location.hash.match(/^#\/(login|signup)/)) go('#/login');
    throw new Error(data.error || 'Please log in.');
  }
  if (res.status === 403 && data.code === 'must_change') {
    if (state.me) state.me.mustChange = true;
    render();
    throw new Error(data.error);
  }
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

/* ================= messages (WhatsApp / SMS) ================= */
function fill(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
function messageLink(phone, text) {
  let d = String(phone).replace(/\D/g, '');
  const cc = state.me.org.countryCode || '';
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = cc + d.slice(1);
  else if (d.length <= 10 && !String(phone).trim().startsWith('+')) d = cc + d;
  if (state.me.org.channel === 'sms') return `sms:+${d}?body=${encodeURIComponent(text)}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
function openMessage(phone, text) {
  const link = messageLink(phone, text);
  if (link.startsWith('sms:')) location.href = link;
  else window.open(link, '_blank', 'noopener');
}
const channelName = () => (state.me.org.channel === 'sms' ? 'SMS' : 'WhatsApp');

/** What a student owes right now (falls back to one month if nothing is overdue yet). */
function owed(s, month) {
  if (s.dueMonths?.length) return { months: s.dueMonths.map((d) => d.month), amount: s.outstanding };
  if (month) return { months: [month], amount: Math.max(0, s.fee - (s.monthPaid || 0)) };
  return { months: [], amount: 0 };
}
function sendReminder(s, month) {
  if (!s.phone) { toast('Add a parent phone number for this student first.'); return false; }
  const { months, amount } = owed(s, month);
  const text = fill(state.me.org.reminderTemplate, {
    parent: s.parent || 'Parent', student: s.name, school: state.me.org.name, amount: money(amount), months: monthsText(months),
  });
  openMessage(s.phone, text);
  s.lastReminded = new Date().toISOString();
  api('/reminders', { method: 'POST', body: { studentIds: [s.id] } }).catch(() => {});
  return true;
}
function sendReceipt(s, total, months) {
  if (!s.phone) { toast('No phone number saved for this student.'); return; }
  openMessage(s.phone, fill(state.me.org.receiptTemplate, {
    parent: s.parent || 'Parent', student: s.name, school: state.me.org.name, amount: money(total), months: monthsText(months),
  }));
}

/* ================= router ================= */
const ROUTES = [
  [/^#\/login$/, viewLogin, false],
  [/^#\/signup$/, viewSignup, false],
  [/^#\/$/, viewHome, true],
  [/^#\/students$/, viewStudents, true],
  [/^#\/students\/(\d+)$/, viewStudent, true],
  [/^#\/settings$/, viewSettings, true],
];
function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}
async function render() {
  closeSheet();
  const hash = location.hash || '#/';
  try {
    if (!state.config) state.config = await api('/config').catch(() => ({ demo: false }));
    if (state.me === null) {
      const res = await fetch('/api/me', { credentials: 'same-origin' }).catch(() => null);
      state.me = res?.ok ? await res.json() : false;
    }
    const r = ROUTES.find(([re]) => re.test(hash));
    if (!r) return go('#/');
    const [re, view, needsAuth] = r;
    if (needsAuth && !state.me) return go('#/login');
    if (!needsAuth && state.me) return go('#/');
    if (hash === '#/signup' && !state.config.signup) return go('#/login');
    if (state.me?.mustChange) return viewSetPassword();
    document.title = APP;
    window.scrollTo(0, 0);
    await view(...hash.match(re).slice(1));
    window.scrollTo(0, 0);
  } catch (err) {
    const target = main() || $('#app');
    target.innerHTML = `<div class="empty"><h3>Couldn't load this page</h3><p>${esc(err.message)}</p><div class="btns"><button class="btn primary" id="retry">Try again</button></div></div>`;
    $('#retry').onclick = render;
  }
}
window.addEventListener('hashchange', render);

function shell(active) {
  const nav = [['#/', 'home', 'Home'], ['#/students', 'users', 'Students'], ['#/settings', 'settings', 'Settings']];
  $('#app').innerHTML = `
    <header class="topbar"><div class="topbar-inner">
      <a class="brand" href="#/">${LOGO}<span>${esc(state.me.org.name)}</span></a>
      <nav class="topnav" aria-label="Main">${nav.map(([h, , l]) => `<a href="${h}" class="${active === h ? 'on' : ''}">${l}</a>`).join('')}</nav>
    </div></header>
    <main class="page" id="main"><div class="loading"></div></main>
    <nav class="bottomnav" aria-label="Main">${nav.map(([h, i, l]) => `<a href="${h}" class="${active === h ? 'on' : ''}">${icon(i)}<span>${l}</span></a>`).join('')}</nav>`;
}

/* ================= sheet (popup) ================= */
function openSheet(html) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="sheet-backdrop"></div><div class="sheet" role="dialog" aria-modal="true"><button class="icon-btn sheet-close" aria-label="Close">${icon('x')}</button><div class="sheet-body">${html}</div></div>`;
  root.classList.add('open');
  document.body.classList.add('no-scroll');
  $('.sheet-backdrop', root).onclick = closeSheet;
  $('.sheet-close', root).onclick = closeSheet;
  return $('.sheet-body', root);
}
function closeSheet() {
  const root = $('#sheet-root');
  if (!root.classList.contains('open')) return;
  root.classList.remove('open');
  root.innerHTML = '';
  document.body.classList.remove('no-scroll');
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

/** Runs an async form action with a busy button and an inline error message. */
function handleForm(form, action) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    const err = $('.form-error', form);
    btn.disabled = true;
    if (err) err.hidden = true;
    try {
      await action(Object.fromEntries(new FormData(form)));
    } catch (ex) {
      if (err) { err.textContent = ex.message; err.hidden = false; } else toast(ex.message);
    } finally {
      btn.disabled = false;
    }
  });
}
function passwordToggles(root) {
  $$('.pw button', root).forEach((b) => {
    b.onclick = () => {
      const input = b.previousElementSibling;
      input.type = input.type === 'password' ? 'text' : 'password';
      b.textContent = input.type === 'password' ? 'Show' : 'Hide';
    };
  });
}
function monthOptions(selected) {
  const cur = thisMonth();
  const list = [];
  for (let i = -24; i <= 3; i++) list.push(addMonths(cur, i));
  if (selected && !list.includes(selected)) list.unshift(selected);
  return list.reverse().map((m) => `<option value="${m}" ${m === selected ? 'selected' : ''}>${monthLabel(m)}</option>`).join('');
}

/* ================= login & sign up ================= */
function viewLogin() {
  if (state.config.staticDemo) {
    $('#app').innerHTML = `
    <div class="auth"><div class="auth-card">
      <div class="auth-head">${LOGO}<h1>${APP}</h1><p>School bus fees, sorted.</p></div>
      <div class="card stack">
        <p class="m0">Try FeeBus with a sample school of 24 students. Record payments, send WhatsApp reminders and import your own Excel, CSV or PDF list.</p>
        <p class="muted m0">This demo runs entirely in your browser. Nothing you enter is sent anywhere.</p>
        <button class="btn primary block" id="demo-btn">Open the demo</button>
      </div>
    </div></div>`;
    $('#demo-btn').onclick = async () => { state.me = await api('/demo', { method: 'POST' }); go('#/'); };
    return;
  }
  $('#app').innerHTML = `
  <div class="auth"><div class="auth-card">
    <div class="auth-head">${LOGO}<h1>${APP}</h1><p>School bus fees, sorted.</p></div>
    <form class="card form" id="login-form" novalidate>
      <label class="field"><span>Login ID</span><input name="loginId" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label class="field"><span>Password</span><div class="pw"><input name="password" type="password" autocomplete="current-password" required><button type="button">Show</button></div></label>
      <p class="form-error" hidden></p>
      <button class="btn primary block" type="submit">Log in</button>
    </form>
    ${state.config.signup
      ? '<p class="auth-alt">New here? <a href="#/signup">Create an account</a></p>'
      : '<p class="auth-alt">Forgot your password? Contact FeeBus support.</p>'}
    ${state.config.demo ? `<div class="divider">or</div><button class="btn ghost block" id="demo-btn">Try the demo</button>` : ''}
  </div></div>`;
  passwordToggles($('#app'));
  handleForm($('#login-form'), async (v) => {
    if (!v.loginId || !v.password) throw new Error('Enter your login ID and password.');
    state.me = await api('/login', { method: 'POST', body: v });
    go('#/');
  });
  const demo = $('#demo-btn');
  if (demo) demo.onclick = async () => {
    demo.disabled = true;
    try { state.me = await api('/demo', { method: 'POST' }); go('#/'); }
    catch (e) { toast(e.message); demo.disabled = false; }
  };
}

function viewSignup() {
  $('#app').innerHTML = `
  <div class="auth"><div class="auth-card">
    <div class="auth-head">${LOGO}<h1>Create your account</h1><p>For schools and school bus services.</p></div>
    <form class="card form" id="signup-form" novalidate>
      <label class="field"><span>School or bus service name</span><input name="orgName" maxlength="80" required placeholder="e.g. Green Valley School"></label>
      <label class="field"><span>Your name</span><input name="name" maxlength="60" autocomplete="name" required></label>
      <label class="field"><span>Choose a login ID</span><input name="loginId" maxlength="40" autocomplete="username" autocapitalize="none" spellcheck="false" required placeholder="e.g. greenvalley"><small class="hint">Letters and numbers, no spaces. You'll use this to log in.</small></label>
      <label class="field"><span>Password</span><div class="pw"><input name="password" type="password" autocomplete="new-password" minlength="8" required><button type="button">Show</button></div><small class="hint">At least 8 characters. Avoid easy ones like “12345678”.</small></label>
      <p class="form-error" hidden></p>
      <button class="btn primary block" type="submit">Create account</button>
    </form>
    <p class="auth-alt">Already have an account? <a href="#/login">Log in</a></p>
  </div></div>`;
  passwordToggles($('#app'));
  handleForm($('#signup-form'), async (v) => {
    state.me = await api('/signup', { method: 'POST', body: v });
    toast('Welcome! Add your first student to get started.');
    go('#/students');
  });
}

/* ================= first login: choose your own password ================= */
function viewSetPassword() {
  $('#app').innerHTML = `
  <div class="auth"><div class="auth-card">
    <div class="auth-head">${LOGO}<h1>Choose your password</h1><p>Welcome, ${esc(state.me.user.name)}! For your security, replace the temporary password you were given.</p></div>
    <form class="card form" id="setpw-form" novalidate>
      <label class="field"><span>Temporary password</span><div class="pw"><input name="current" type="password" autocomplete="current-password" required><button type="button">Show</button></div></label>
      <label class="field"><span>New password</span><div class="pw"><input name="next" type="password" autocomplete="new-password" minlength="8" required><button type="button">Show</button></div><small class="hint">At least 8 characters. Only you should know it.</small></label>
      <p class="form-error" hidden></p>
      <button class="btn primary block" type="submit">Save and continue</button>
    </form>
    <p class="auth-alt"><a href="#" id="setpw-logout">Log out</a></p>
  </div></div>`;
  passwordToggles($('#app'));
  handleForm($('#setpw-form'), async (v) => {
    state.me = await api('/password', { method: 'PUT', body: v });
    toast('Password saved');
    go('#/');
  });
  $('#setpw-logout').onclick = async (e) => {
    e.preventDefault();
    await api('/logout', { method: 'POST' }).catch(() => {});
    state.me = false;
    go('#/login');
  };
}

/* ================= home ================= */
async function viewHome() {
  shell('#/');
  const data = await api(`/overview?month=${state.month}`);
  drawHome(data);
}

function drawHome(data) {
  const { totals: t, students } = data;
  const pct = t.expected ? Math.min(100, Math.round((t.collected / t.expected) * 100)) : 0;
  const pending = students.filter((s) => s.status !== 'paid');
  const paid = students.filter((s) => s.status === 'paid');
  const lists = { pending, paid, all: students };
  const list = lists[state.homeFilter];
  const isCurrent = state.month === thisMonth();

  main().innerHTML = `
    <div class="month-switch">
      <button class="icon-btn" data-act="prev" aria-label="Previous month">${icon('left')}</button>
      <h1>${monthLabel(state.month)}${isCurrent ? '' : `<button class="btn small soft this-month" data-act="now">This month</button>`}</h1>
      <button class="icon-btn" data-act="next" aria-label="Next month">${icon('right')}</button>
    </div>
    <section class="card summary">
      <div class="label">Collected</div>
      <div class="big">${money(t.collected)} <span class="of">of ${money(t.expected)}</span></div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span data-pct="${pct}"></span></div>
      <div class="sum-stats"><span><i class="dot green"></i><b>${t.paidCount}</b> paid</span><span><i class="dot amber"></i><b>${t.pendingCount}</b> pending</span></div>
    </section>
    ${students.length ? `
      <div class="toolbar">
        <div class="seg" role="tablist">
          ${['pending', 'paid', 'all'].map((f) => `<button role="tab" aria-selected="${state.homeFilter === f}" data-filter="${f}" class="${state.homeFilter === f ? 'on' : ''}">${f[0].toUpperCase() + f.slice(1)} <span class="count">${lists[f].length}</span></button>`).join('')}
        </div>
        ${state.homeFilter === 'pending' && pending.length ? `<button class="btn small soft" data-act="remind-all">${icon('msg')} Remind all</button>` : ''}
      </div>
      ${list.length ? `<ul class="list">${list.map(homeRow).join('')}</ul>` : emptyFilter(state.homeFilter)}
    ` : `
      <div class="card empty">
        <div class="empty-icon">${icon('users')}</div>
        <h3>${state.month < thisMonth() ? 'No students this month' : 'Add your students'}</h3>
        <p>Once your students are added, you'll see here who has paid and who hasn't.</p>
        <div class="btns"><a class="btn primary" href="#/students">${icon('plus')} Add students</a></div>
      </div>`}
  `;

  // Set via script (not inline style) so the strict Content-Security-Policy can stay on.
  $$('.bar [data-pct]').forEach((el) => { el.style.width = `${el.dataset.pct}%`; });
  const byId = new Map(students.map((s) => [String(s.id), s]));
  main().onclick = (e) => {
    const el = e.target.closest('[data-act],[data-filter]');
    if (!el) return;
    if (el.dataset.filter) { state.homeFilter = el.dataset.filter; drawHome(data); return; }
    const s = byId.get(el.closest('[data-id]')?.dataset.id);
    switch (el.dataset.act) {
      case 'prev': state.month = addMonths(state.month, -1); viewHome(); break;
      case 'next': state.month = addMonths(state.month, 1); viewHome(); break;
      case 'now': state.month = thisMonth(); viewHome(); break;
      case 'remind':
        if (sendReminder(s, state.month)) drawHome(data);
        break;
      case 'pay': openPayment(s.id, state.month, viewHome); break;
      case 'remind-all': openRemindAll(pending, () => drawHome(data)); break;
    }
  };
}

function homeRow(s) {
  let status;
  if (s.status === 'paid') status = '';
  else {
    const left = s.fee - s.monthPaid;
    const parts = [s.status === 'partial' ? `<b class="amber">${money(left)} left</b>` : `<b class="red">${money(left)} due</b>`];
    if (s.dueMonths.length > 1) parts.push(`${s.dueMonths.length} months unpaid`);
    if (s.lastReminded) parts.push(`reminded ${ago(s.lastReminded)}`);
    status = `<div class="row-status">${parts.join(' · ')}</div>`;
  }
  return `<li class="row" data-id="${s.id}">
    <a class="row-link" href="#/students/${s.id}">
      ${avatar(s.name)}
      <div class="row-main">
        <div class="row-title">${esc(s.name)}</div>
        <div class="row-sub">${esc([s.className, s.route].filter(Boolean).join(' · ') || s.parent || '')}</div>
        ${status}
      </div>
    </a>
    ${s.status === 'paid'
      ? `<span class="pill green">${icon('check')} Paid</span>`
      : `<div class="row-actions">
          <button class="icon-btn remind" data-act="remind" title="Send reminder" aria-label="Send reminder to ${esc(s.name)}'s parent">${icon('msg')}</button>
          <button class="btn small primary" data-act="pay">Paid</button>
        </div>`}
  </li>`;
}

function emptyFilter(filter) {
  const msg = {
    pending: ['Everyone has paid!', 'All fees for this month are collected.'],
    paid: ['No payments yet', 'Tap “Paid” next to a student when they pay.'],
    all: ['No students', ''],
  }[filter];
  return `<div class="card empty small"><div class="empty-icon">${icon('check')}</div><h3>${msg[0]}</h3><p>${msg[1]}</p></div>`;
}

/* ================= reminders ================= */
function openRemindAll(list, after) {
  const body = openSheet(`
    <h2>Send reminders</h2>
    <p class="muted">Tap <b>Send</b> for each parent. ${channelName()} opens with the message ready, so you just press send.</p>
    <ul class="list">${list.map((s) => {
      const { amount } = owed(s, state.month);
      return `<li class="row" data-id="${s.id}">
        ${avatar(s.name)}
        <div class="row-main">
          <div class="row-title">${esc(s.name)}</div>
          <div class="row-sub">${money(amount)} · ${s.lastReminded ? `reminded ${ago(s.lastReminded)}` : 'not reminded yet'}</div>
        </div>
        ${s.phone ? `<button class="btn small primary" data-send>Send</button>` : `<span class="pill amber">No phone</span>`}
      </li>`;
    }).join('')}</ul>`);
  const byId = new Map(list.map((s) => [String(s.id), s]));
  body.onclick = (e) => {
    const btn = e.target.closest('[data-send]');
    if (!btn) return;
    const s = byId.get(btn.closest('[data-id]').dataset.id);
    if (sendReminder(s, state.month)) {
      btn.className = 'btn small success';
      btn.innerHTML = `${icon('check')} Sent`;
      $('.row-sub', btn.closest('.row')).textContent = `${money(owed(s, state.month).amount)} · reminded today`;
      after?.();
    }
  };
}

/* ================= record payment ================= */
async function openPayment(studentId, preferMonth, after) {
  const d = await api(`/students/${studentId}`);
  const s = d.student;
  const options = d.payable;
  if (!options.length) {
    toast(s.fee > 0 ? 'All fees are paid, including the next 3 months.' : 'This student has no monthly fee set.');
    return;
  }
  const cur = thisMonth();
  const first = options.find((o) => o.month === preferMonth) || options[0];
  const selected = new Set([first.month]);
  let typedAmount = null;

  const body = openSheet(`
    <h2>Record payment</h2>
    <p class="muted">${esc(s.name)} · ${money(s.fee)} a month</p>
    <form class="form" id="pay-form" novalidate>
      <div class="field"><span>Paying for <em>(tap to choose more than one month)</em></span>
        <div class="chips" id="pay-months">${options.map((o) => `<button type="button" class="chip" data-m="${o.month}">${monthShort(o.month)}<small>${o.month > cur ? 'advance' : money(o.left)}</small></button>`).join('')}</div>
      </div>
      <label class="field"><span>Amount</span><div class="prefix"><b>${esc(state.me.org.currency)}</b><input name="amount" inputmode="decimal" autocomplete="off"></div><small class="hint" id="amount-hint"></small></label>
      <div class="field"><span>Paid by</span><div class="seg full" id="pay-method">${METHODS.map((m, i) => `<button type="button" data-method="${m}" class="${i === 0 ? 'on' : ''}">${m}</button>`).join('')}</div></div>
      <div class="grid2">
        <label class="field"><span>Date</span><input type="date" name="paidOn" value="${today()}" max="${today()}"></label>
        <label class="field"><span>Note <em>(optional)</em></span><input name="note" maxlength="200" placeholder="Receipt no."></label>
      </div>
      <p class="form-error" hidden></p>
      <button class="btn primary block" type="submit" id="pay-submit">Save</button>
    </form>`);

  const amountInput = $('[name=amount]', body);
  let method = METHODS[0];
  const sync = () => {
    const sel = options.filter((o) => selected.has(o.month));
    const total = sel.reduce((a, o) => a + o.left, 0);
    $$('#pay-months .chip', body).forEach((c) => c.classList.toggle('on', selected.has(c.dataset.m)));
    if (sel.length === 1) {
      amountInput.disabled = false;
      amountInput.value = typedAmount ?? sel[0].left;
      $('#amount-hint', body).textContent = 'You can change this if they paid only part of the fee.';
    } else {
      amountInput.disabled = true;
      amountInput.value = total;
      $('#amount-hint', body).textContent = `${plural(sel.length, 'month')} × full fee`;
    }
    const shown = sel.length === 1 ? Number(amountInput.value) || 0 : total;
    $('#pay-submit', body).textContent = `Save ${money(shown)}`;
  };
  sync();

  $('#pay-months', body).onclick = (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const m = chip.dataset.m;
    if (selected.has(m)) { if (selected.size > 1) selected.delete(m); }
    else selected.add(m);
    typedAmount = null;
    sync();
  };
  amountInput.oninput = () => { typedAmount = amountInput.value; $('#pay-submit', body).textContent = `Save ${money(Number(amountInput.value) || 0)}`; };
  $('#pay-method', body).onclick = (e) => {
    const b = e.target.closest('[data-method]');
    if (!b) return;
    method = b.dataset.method;
    $$('#pay-method button', body).forEach((x) => x.classList.toggle('on', x === b));
  };

  handleForm($('#pay-form', body), async (v) => {
    const months = [...selected];
    const payload = { studentId: s.id, months, method, paidOn: v.paidOn, note: v.note };
    if (months.length === 1) {
      const a = Number(String(amountInput.value).replace(/,/g, ''));
      if (!(a > 0)) throw new Error('Enter the amount received.');
      payload.amount = a;
    }
    const r = await api('/payments', { method: 'POST', body: payload });
    after?.();
    const done = openSheet(`
      <div class="success">
        <div class="tick">${icon('check')}</div>
        <h2 class="no-pad">Payment saved</h2>
        <p>${money(r.total)} from ${esc(s.name)} for ${esc(monthsText(r.months))}</p>
        <div class="btn-row">
          ${s.phone ? `<button class="btn soft block" id="send-receipt">${icon('receipt')} Send receipt on ${channelName()}</button>` : ''}
          <button class="btn primary block" id="done">Done</button>
        </div>
      </div>`);
    $('#done', done).onclick = closeSheet;
    const rb = $('#send-receipt', done);
    if (rb) rb.onclick = () => { sendReceipt(s, r.total, r.months); closeSheet(); };
  });
}

/* ================= students ================= */
async function viewStudents() {
  shell('#/students');
  const { students } = await api('/students');
  const routes = [...new Set(students.map((s) => s.route).filter(Boolean))].sort();
  if (state.route && !routes.includes(state.route)) state.route = '';

  if (!students.length) {
    main().innerHTML = `
      <div class="page-head"><h1>Students</h1></div>
      <div class="card empty">
        <div class="empty-icon">${icon('users')}</div>
        <h3>No students yet</h3>
        <p>Add students one by one, or import your whole list from an Excel, CSV or PDF file.</p>
        <div class="btns">
          <button class="btn primary" data-act="add">${icon('plus')} Add student</button>
          <button class="btn ghost" data-act="import">${icon('upload')} Import list</button>
        </div>
      </div>`;
  } else {
    main().innerHTML = `
      <div class="page-head">
        <h1>Students<span class="count">${students.length}</span></h1>
        <div class="head-actions">
          <button class="btn ghost small" data-act="import" title="Import from Excel">${icon('upload')}<span>Import</span></button>
          <button class="btn primary small" data-act="add">${icon('plus')} Add</button>
        </div>
      </div>
      <div class="search">${icon('search')}<input type="search" id="q" placeholder="Search name, class, parent or phone" value="${esc(state.q)}" aria-label="Search students"></div>
      ${routes.length > 1 ? `<div class="chips scroll" id="routes">${['', ...routes].map((r) => `<button class="chip ${state.route === r ? 'on' : ''}" data-route="${esc(r)}">${esc(r || 'All routes')}</button>`).join('')}</div>` : ''}
      <ul class="list" id="student-list"></ul>
      <div id="no-match" hidden><p class="empty-inline spaced">No students match your search.</p></div>`;

    const draw = () => {
      const q = state.q.trim().toLowerCase();
      const shown = students.filter((s) =>
        (!state.route || s.route === state.route) &&
        (!q || [s.name, s.className, s.parent, s.phone, s.route].some((x) => String(x).toLowerCase().includes(q))));
      $('#student-list').innerHTML = shown.map(studentRow).join('');
      $('#student-list').hidden = !shown.length;
      $('#no-match').hidden = !!shown.length;
    };
    draw();
    $('#q').oninput = (e) => { state.q = e.target.value; draw(); };
    const routesEl = $('#routes');
    if (routesEl) routesEl.onclick = (e) => {
      const c = e.target.closest('[data-route]');
      if (!c) return;
      state.route = c.dataset.route;
      $$('#routes .chip').forEach((x) => x.classList.toggle('on', x === c));
      draw();
    };
  }

  main().addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'add') openStudentForm(null, routes, (id) => go(`#/students/${id}`));
    if (act === 'import') openImport(viewStudents, students);
  });
}

function studentRow(s) {
  return `<li class="row"><a class="row-link" href="#/students/${s.id}">
    ${avatar(s.name)}
    <div class="row-main">
      <div class="row-title">${esc(s.name)}</div>
      <div class="row-sub">${esc([s.className, s.route].filter(Boolean).join(' · ') || s.parent || '—')}</div>
    </div>
    <div class="row-end">${s.outstanding > 0
      ? `<div class="amt">${money(s.outstanding)}</div><small>${plural(s.dueMonths.length, 'month')} due</small>`
      : `<span class="pill green">${icon('check')} Clear</span>`}</div>
  </a></li>`;
}

function openStudentForm(s, routes, after) {
  const edit = !!s;
  const body = openSheet(`
    <h2>${edit ? 'Edit student' : 'Add student'}</h2>
    <p class="muted">${edit ? 'Changes are saved for all months.' : 'Only the name and monthly fee are required.'}</p>
    <form class="form" id="student-form" novalidate>
      <label class="field"><span>Student name</span><input name="name" maxlength="80" required autocomplete="off" value="${esc(s?.name)}"></label>
      <div class="grid2">
        <label class="field"><span>Class</span><input name="className" maxlength="30" placeholder="e.g. 5B" value="${esc(s?.className)}"></label>
        <label class="field"><span>Bus route</span><input name="route" maxlength="40" list="route-list" placeholder="e.g. Route 1" value="${esc(s?.route)}"></label>
      </div>
      <datalist id="route-list">${routes.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
      <label class="field"><span>Parent name</span><input name="parent" maxlength="80" value="${esc(s?.parent)}"></label>
      <label class="field"><span>Parent phone <em>(for ${channelName()} reminders)</em></span><input name="phone" type="tel" inputmode="tel" maxlength="20" placeholder="e.g. 98765 43210" value="${esc(s?.phone)}"></label>
      <div class="grid2">
        <label class="field"><span>Monthly fee</span><div class="prefix"><b>${esc(state.me.org.currency)}</b><input name="fee" inputmode="decimal" required value="${s ? s.fee : ''}"></div></label>
        <label class="field"><span>Fees start from</span><select name="startMonth">${monthOptions(s?.startMonth || thisMonth())}</select></label>
      </div>
      <p class="form-error" hidden></p>
      <button class="btn primary block" type="submit">${edit ? 'Save changes' : 'Add student'}</button>
      ${edit ? `<button type="button" class="btn danger-text block" id="del">${icon('trash')} Remove student</button>` : ''}
    </form>`);

  handleForm($('#student-form', body), async (v) => {
    if (!v.name.trim()) throw new Error('Enter the student’s name.');
    if (v.fee === '') throw new Error('Enter the monthly bus fee.');
    v.fee = Number(String(v.fee).replace(/,/g, ''));
    if (edit) {
      await api(`/students/${s.id}`, { method: 'PUT', body: v });
      closeSheet();
      toast('Saved');
      after?.(s.id);
    } else {
      const r = await api('/students', { method: 'POST', body: v });
      closeSheet();
      toast(`${v.name.trim()} added`);
      after?.(r.id);
    }
  });
  const del = $('#del', body);
  if (del) del.onclick = async () => {
    if (!confirm(`Remove ${s.name}? Their payment history will be deleted too. This can't be undone.`)) return;
    try {
      await api(`/students/${s.id}`, { method: 'DELETE' });
      closeSheet();
      toast(`${s.name} removed`);
      go('#/students');
    } catch (e) { toast(e.message); }
  };
}

function openImport(after, existing = []) {
  const body = openSheet(`
    <h2>Import students</h2>
    <p class="muted">Upload your student list and we'll pick out names, classes, parents, phone numbers, routes and fees.</p>
    <label class="drop" id="drop">
      <input type="file" id="import-file" accept=".xlsx,.xlsm,.csv,.tsv,.txt,.pdf,.xls,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
      <span class="drop-icon">${icon('upload')}</span>
      <b>Choose a file</b>
      <span class="muted">or drag it here</span>
      <small class="muted">Excel (.xlsx), CSV or PDF<br>Google Sheets: File → Download → Microsoft Excel</small>
    </label>
    <p class="muted center" id="import-status" hidden></p>
    <details class="paste">
      <summary>Or copy and paste from a spreadsheet</summary>
      <textarea rows="6" placeholder="Paste rows here (with the heading row if you have one)…" aria-label="Pasted rows"></textarea>
      <button class="btn ghost small" type="button" id="use-paste">Use these rows</button>
    </details>
    <p class="form-error" hidden></p>`);
  const fileInput = $('#import-file', body);
  const status = $('#import-status', body);
  const err = $('.form-error', body);
  const showError = (m) => { err.textContent = m; err.hidden = false; status.hidden = true; };

  async function useFile(file) {
    if (!file) return;
    err.hidden = true;
    status.hidden = false;
    status.textContent = `Reading ${file.name}…`;
    try {
      const { readFileTable } = await import('./import.js');
      const { sheets } = await readFileTable(file);
      reviewImport(sheets, file.name, after, existing);
    } catch (e) { showError(e.message || 'Could not read this file.'); }
  }
  fileInput.onchange = () => useFile(fileInput.files[0]);
  const drop = $('#drop', body);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); useFile(e.dataTransfer.files[0]); };
  $('#use-paste', body).onclick = async () => {
    const value = $('textarea', body).value;
    if (!value.trim()) return showError('Paste some rows first.');
    const { parseDelimited } = await import('./import.js');
    reviewImport([{ name: 'Pasted rows', rows: parseDelimited(value) }], 'your pasted rows', after, existing);
  };
}

async function reviewImport(sheets, source, after, existing) {
  const { analyse, buildStudents, FIELDS } = await import('./import.js');
  const usable = sheets.filter((s) => s.rows.length);
  if (!usable.length) { toast('No rows found in that file.'); return; }
  let sheet = usable.reduce((a, b) => (b.rows.length > a.rows.length ? b : a));
  let info, map;
  const known = new Set(existing.map((s) => `${s.name}|${s.className}`.toLowerCase()));

  const body = openSheet(`
    <h2>Check before importing</h2>
    <p class="muted">From <b>${esc(source)}</b>. If a column is wrong, pick the right one.</p>
    <div class="form" id="review">
      ${usable.length > 1 ? `<label class="field"><span>Sheet</span><select id="sheet">${usable.map((s, i) => `<option value="${i}" ${s === sheet ? 'selected' : ''}>${esc(s.name)} (${s.rows.length} rows)</option>`).join('')}</select></label>` : ''}
      <div class="map-grid" id="map"></div>
      <label class="field" id="default-fee-wrap"><span>Monthly fee for everyone <em>(no fee column found)</em></span><div class="prefix"><b>${esc(state.me.org.currency)}</b><input id="default-fee" inputmode="decimal" placeholder="e.g. 1500"></div></label>
      <label class="field"><span>Fees start from</span><select id="start">${monthOptions(thisMonth())}</select></label>
      <label class="check" id="dup-wrap" hidden><input type="checkbox" id="skip-dups" checked> <span id="dup-text"></span></label>
      <div class="preview" id="preview"></div>
      <p class="muted m0" id="summary"></p>
      <p class="form-error" hidden></p>
      <button class="btn primary block" type="button" id="do-import">Import</button>
      <button class="btn ghost block" type="button" id="other-file">Choose a different file</button>
    </div>`);

  function setup() {
    info = analyse(sheet.rows);
    map = { ...info.map };
    if (map.name === undefined && map.first !== undefined) map.name = -2; // first + last name columns combined
    const opts = (field) => {
      const cur = map[field] ?? -1;
      const combo = field === 'name' && info.map.first !== undefined
        ? `<option value="-2" ${cur === -2 ? 'selected' : ''}>First + last name columns</option>` : '';
      return `<option value="-1">— Not in this file —</option>${combo}${info.columns.map((c) =>
        `<option value="${c.index}" ${c.index === cur ? 'selected' : ''}>${esc(c.label)}${c.sample && !c.label.includes(':') ? ` (e.g. ${esc(c.sample.slice(0, 24))})` : ''}</option>`).join('')}`;
    };
    $('#map', body).innerHTML = FIELDS.map(([f, label]) =>
      `<label class="field"><span>${label}${f === 'name' ? ' <em>(needed)</em>' : ''}</span><select data-field="${f}">${opts(f)}</select></label>`).join('');
    refresh();
  }

  function current() {
    const m = { ...map };
    if (m.name === -2) delete m.name; else { delete m.first; delete m.last; }
    return buildStudents(sheet.rows, info.headerIdx, m, { defaultFee: $('#default-fee', body).value.replace(/,/g, '') });
  }

  function refresh() {
    const noFee = map.fee === undefined || map.fee < 0;
    $('#default-fee-wrap', body).hidden = !noFee;
    const { students, skipped, badPhones } = current();
    const dups = students.filter((s) => known.has(`${s.name}|${s.className}`.toLowerCase()));
    $('#dup-wrap', body).hidden = !dups.length;
    $('#dup-text', body).textContent = `Skip ${plural(dups.length, 'student')} already in your list`;
    const skipDups = dups.length && $('#skip-dups', body).checked;
    const final = skipDups ? students.filter((s) => !dups.includes(s)) : students;
    $('#preview', body).innerHTML = final.length ? `<table>
      <thead><tr><th>Name</th><th>Class</th><th>Phone</th><th>Fee</th></tr></thead>
      <tbody>${final.slice(0, 5).map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.className || '—')}</td><td>${esc(s.phone || '—')}</td><td>${s.fee ? money(s.fee) : '—'}</td></tr>`).join('')}</tbody>
      </table>${final.length > 5 ? `<p class="muted m0 more">…and ${final.length - 5} more</p>` : ''}` : '';
    const notes = [];
    if (map.name === undefined || map.name === -1) notes.push('Choose which column has the student names.');
    if (skipped) notes.push(`${plural(skipped, 'row')} skipped (no student name)`);
    if (badPhones) notes.push(`${plural(badPhones, 'phone number')} looked wrong and were left empty`);
    $('#summary', body).textContent = notes.join(' · ');
    const btn = $('#do-import', body);
    btn.disabled = !final.length || final.length > 2000;
    btn.textContent = final.length > 2000 ? 'Too many rows (max 2,000 at a time)' : final.length ? `Import ${plural(final.length, 'student')}` : 'Nothing to import';
    btn.onclick = async () => {
      const e = $('.form-error', body);
      e.hidden = true;
      if (final.some((s) => !s.fee) && !confirm('Some students have no monthly fee. Import them with a fee of 0? You can edit it later.')) return;
      btn.disabled = true;
      try {
        const r = await api('/students/import', { method: 'POST', body: { rows: final, startMonth: $('#start', body).value } });
        closeSheet();
        toast(`${plural(r.count, 'student')} imported`);
        after?.();
      } catch (ex) { e.textContent = ex.message; e.hidden = false; btn.disabled = false; }
    };
  }

  body.addEventListener('change', (e) => {
    if (e.target.matches('select[data-field]')) {
      const v = Number(e.target.value);
      if (v === -1) delete map[e.target.dataset.field]; else map[e.target.dataset.field] = v;
      refresh();
    } else if (e.target.id === 'sheet') { sheet = usable[Number(e.target.value)]; setup(); }
    else if (e.target.id === 'skip-dups') refresh();
  });
  $('#default-fee', body).oninput = refresh;
  $('#other-file', body).onclick = () => openImport(after, existing);
  setup();
}

/* ================= student detail ================= */
async function viewStudent(id) {
  shell('#/students');
  const d = await api(`/students/${id}`);
  const s = d.student;
  const cur = thisMonth();
  const reload = () => viewStudent(id);

  main().innerHTML = `
    <a class="back" href="#/students">${icon('left')} Students</a>
    <section class="card">
      <div class="profile-top">
        ${avatar(s.name, 'lg')}
        <div><h1>${esc(s.name)}</h1><div class="muted">${esc([s.className, s.route].filter(Boolean).join(' · ') || 'No class or route')}</div></div>
        <button class="icon-btn" data-act="edit" aria-label="Edit student" title="Edit">${icon('edit')}</button>
      </div>
      <dl class="facts">
        <div><dt>Parent</dt><dd>${esc(s.parent || '—')}</dd></div>
        <div><dt>Phone</dt><dd>${s.phone ? `<a href="tel:${esc(s.phone.replace(/[^\d+]/g, ''))}">${esc(s.phone)}</a>` : '—'}</dd></div>
        <div><dt>Monthly fee</dt><dd>${money(s.fee)}</dd></div>
        <div><dt>Fees from</dt><dd>${monthLabel(s.startMonth)}</dd></div>
      </dl>
    </section>
    <section class="card due ${s.outstanding > 0 ? 'is-due' : 'is-clear'}">
      <div>
        <div class="label">${s.outstanding > 0 ? 'Pending' : 'All clear'}</div>
        <div class="big">${s.outstanding > 0 ? money(s.outstanding) : 'No dues'}</div>
        <div class="muted">${s.outstanding > 0 ? esc(monthsText(s.dueMonths.map((x) => x.month))) : 'All fees paid up to this month'}${s.lastReminded ? ` · reminded ${ago(s.lastReminded)}` : ''}</div>
      </div>
      <div class="due-actions">
        ${s.outstanding > 0 ? `<button class="btn soft" data-act="remind">${icon('msg')} Remind</button>` : ''}
        <button class="btn primary" data-act="pay">Record payment</button>
      </div>
    </section>

    <h2 class="section-title">Months</h2>
    <div class="months">${d.months.map((m) => {
      const st = m.paid >= s.fee ? 'paid' : m.paid > 0 ? 'partial' : m.future ? 'future' : 'due';
      const sub = { paid: 'Paid', partial: `${money(s.fee - m.paid)} left`, future: 'Upcoming', due: 'Due' }[st];
      return `<button class="month ${st}" data-m="${m.month}" ${st === 'paid' ? 'disabled' : ''} aria-label="${monthLabel(m.month)}: ${sub}"><span>${monthShort(m.month)}</span><small>${sub}</small></button>`;
    }).join('')}</div>

    <h2 class="section-title">Payments</h2>
    ${d.batches.length ? `<ul class="list">${d.batches.map((b) => `
      <li class="row" data-batch="${esc(b.batch)}">
        <div class="row-main">
          <div class="row-title">${money(b.total)} <span class="muted normal">· ${esc(b.method)}</span></div>
          <div class="row-sub">${esc(monthsText(b.months))} · paid ${dateLabel(b.paidOn)}${b.note ? ` · ${esc(b.note)}` : ''}</div>
        </div>
        <div class="row-actions">
          ${s.phone ? `<button class="icon-btn" data-act="receipt" title="Send receipt" aria-label="Send receipt">${icon('receipt')}</button>` : ''}
          <button class="icon-btn danger" data-act="undo" title="Delete payment" aria-label="Delete payment">${icon('trash')}</button>
        </div>
      </li>`).join('')}</ul>` : '<p class="empty-inline">No payments recorded yet.</p>'}
  `;

  main().onclick = async (e) => {
    const month = e.target.closest('.month[data-m]');
    if (month && !month.disabled) return openPayment(s.id, month.dataset.m, reload);
    const act = e.target.closest('[data-act]')?.dataset.act;
    const batch = d.batches.find((b) => b.batch === e.target.closest('[data-batch]')?.dataset.batch);
    if (act === 'edit') {
      const { students } = await api('/students');
      openStudentForm(s, [...new Set(students.map((x) => x.route).filter(Boolean))].sort(), reload);
    }
    if (act === 'pay') openPayment(s.id, s.dueMonths[0]?.month || cur, reload);
    if (act === 'remind' && sendReminder(s)) setTimeout(reload, 400);
    if (act === 'receipt') sendReceipt(s, batch.total, batch.months);
    if (act === 'undo') {
      if (!confirm(`Delete this payment of ${money(batch.total)} (${monthsText(batch.months)})?`)) return;
      try { await api(`/payments/${encodeURIComponent(batch.batch)}`, { method: 'DELETE' }); toast('Payment deleted'); reload(); }
      catch (err) { toast(err.message); }
    }
  };
}

/* ================= settings ================= */
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });

function viewSettings() {
  shell('#/settings');
  const o = state.me.org;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const installed = matchMedia('(display-mode: standalone)').matches;

  main().innerHTML = `
    <div class="page-head"><h1>Settings</h1></div>

    <form class="card form" id="org-form" novalidate>
      <div><h2>Your school or bus service</h2><p class="muted m0">Shown in the app and in messages to parents.</p></div>
      <label class="field"><span>Name</span><input name="name" maxlength="80" required value="${esc(o.name)}"></label>
      <div class="grid2">
        <label class="field"><span>Currency symbol</span><input name="currency" maxlength="5" required value="${esc(o.currency)}"></label>
        <label class="field"><span>Phone country code</span><div class="prefix"><b>+</b><input name="countryCode" inputmode="numeric" maxlength="4" required value="${esc(o.countryCode)}"></div></label>
      </div>
      <div class="field"><span>Send reminders by</span>
        <div class="seg full" id="channel">${[['whatsapp', 'WhatsApp'], ['sms', 'SMS']].map(([v, l]) => `<button type="button" data-ch="${v}" class="${o.channel === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>
      <label class="field"><span>Reminder message</span><textarea name="reminderTemplate" rows="4" maxlength="1000">${esc(o.reminderTemplate)}</textarea></label>
      <label class="field"><span>Receipt message</span><textarea name="receiptTemplate" rows="3" maxlength="1000">${esc(o.receiptTemplate)}</textarea></label>
      <div class="field"><small class="hint">These words are filled in automatically:</small>
        <div class="tokens"><code>{parent}</code><code>{student}</code><code>{amount}</code><code>{months}</code><code>{school}</code></div></div>
      <p class="form-error" hidden></p>
      <button class="btn primary" type="submit">Save settings</button>
    </form>

    ${installed ? '' : `
    <section class="card">
      <h2>Get the app on your phone</h2>
      <p class="muted mb">${isIOS
        ? 'In Safari, tap the Share button, then “Add to Home Screen”.'
        : 'Install it on your phone or computer so it opens like a normal app.'}</p>
      ${isIOS ? '' : `<button class="btn ghost" id="install">${icon('phoneApp')} Install app</button>`}
    </section>`}

    <section class="card">
      <h2>Download records</h2>
      <p class="muted mb">Opens in Excel or Google Sheets.</p>
      <div class="btn-row">
        <button class="btn ghost" type="button" data-download="students.csv">${icon('download')} Students &amp; dues</button>
        <button class="btn ghost" type="button" data-download="payments.csv">${icon('download')} All payments</button>
      </div>
    </section>

    ${state.config.staticDemo ? `
    <section class="card">
      <h2>About this demo</h2>
      <p class="muted mb">Everything you do here is saved only in this browser. Nothing is sent anywhere.</p>
      <button class="btn ghost" type="button" id="reset-demo">Reset sample data</button>
    </section>` : ''}

    ${state.me.isDemo ? '' : `
    <form class="card form" id="pw-form" novalidate>
      <h2>Change password</h2>
      <label class="field"><span>Current password</span><div class="pw"><input name="current" type="password" autocomplete="current-password" required><button type="button">Show</button></div></label>
      <label class="field"><span>New password</span><div class="pw"><input name="next" type="password" autocomplete="new-password" minlength="8" required><button type="button">Show</button></div><small class="hint">At least 8 characters. Changing it logs out your other devices.</small></label>
      <p class="form-error" hidden></p>
      <button class="btn ghost" type="submit">Change password</button>
    </form>`}

    <section class="card">
      <p class="mb">Logged in as <b>${esc(state.me.user.name)}</b> <span class="muted">(${esc(state.me.user.loginId)})</span>${state.me.isDemo ? ' · <span class="muted">demo account</span>' : ''}</p>
      <div class="btn-row">
        <button class="btn ghost" id="logout">${icon('logout')} Log out</button>
        ${state.me.isDemo ? '' : `<button class="btn danger-text" id="logout-all">Log out on all devices</button>`}
      </div>
    </section>`;

  let channel = o.channel;
  $('#channel').onclick = (e) => {
    const b = e.target.closest('[data-ch]');
    if (!b) return;
    channel = b.dataset.ch;
    $$('#channel button').forEach((x) => x.classList.toggle('on', x === b));
  };
  handleForm($('#org-form'), async (v) => {
    state.me = await api('/settings', { method: 'PUT', body: { ...v, channel } });
    $('.brand span').textContent = state.me.org.name;
    toast('Settings saved');
  });
  const pw = $('#pw-form');
  if (pw) {
    passwordToggles(pw);
    handleForm(pw, async (v) => {
      await api('/password', { method: 'PUT', body: v });
      pw.reset();
      toast('Password changed');
    });
  }
  const install = $('#install');
  if (install) install.onclick = async () => {
    if (installPrompt) { installPrompt.prompt(); installPrompt = null; }
    else toast('Use your browser menu and choose “Install app” or “Add to Home screen”.');
  };
  $('#logout').onclick = async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    state.me = false;
    state.month = thisMonth();
    go('#/login');
  };
  $$('[data-download]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        const res = await fetch(`/api/export/${b.dataset.download}`, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('Download failed. Please try again.');
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement('a');
        a.href = url;
        a.download = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || b.dataset.download;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } catch (e) { toast(e.message); }
      finally { b.disabled = false; }
    };
  });
  const reset = $('#reset-demo');
  if (reset) reset.onclick = async () => {
    if (!confirm('Put the sample data back the way it started? Your changes in this demo will be cleared.')) return;
    await api('/demo-reset', { method: 'POST' });
    toast('Demo data reset');
    go('#/');
  };
  const all = $('#logout-all');
  if (all) all.onclick = async () => {
    if (!confirm('Log out everywhere? Every phone and computer using this account will need to log in again.')) return;
    await api('/logout-all', { method: 'POST' }).catch(() => {});
    state.me = false;
    go('#/login');
  };
}

/* ================= start ================= */
if ('serviceWorker' in navigator && !window.FEEBUS_STATIC_DEMO) navigator.serviceWorker.register('/sw.js').catch(() => {});
render();
