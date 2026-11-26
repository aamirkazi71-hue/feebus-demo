// FeeBus static demo (GitHub Pages): stands in for the server so the app runs with no backend.
// All data stays in this browser (localStorage). Used only by the demo build, never in production.
(() => {
  window.FEEBUS_STATIC_DEMO = true;
  const KEY = 'feebus-demo-v1';
  const SESSION = 'feebus-demo-session';

  const pad = (n) => String(n).padStart(2, '0');
  const curMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); const t = y * 12 + mo - 1 + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };
  const monthsBetween = (a, b) => { const out = []; for (let m = a; m <= b && out.length < 600; m = addMonths(m, 1)) out.push(m); return out; };
  const round2 = (n) => Math.round(n * 100) / 100;
  const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  const METHODS = ['Cash', 'UPI', 'Bank', 'Cheque', 'Other'];
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

  const NAMES = ['Aarav Sharma', 'Ananya Iyer', 'Vivaan Patel', 'Diya Mehta', 'Arjun Nair', 'Saanvi Reddy', 'Reyansh Gupta', 'Myra Kapoor',
    'Kabir Singh', 'Ira Joshi', 'Ayaan Khan', 'Kiara Desai', 'Vihaan Rao', 'Aadhya Verma', 'Rohan Das', 'Meera Pillai', 'Ishaan Bose',
    'Zara Shaikh', 'Advait Kulkarni', 'Sara Thomas', 'Dhruv Malhotra', 'Anika Menon', 'Krish Agarwal', 'Navya Chawla'];
  const PARENTS = ['Rakesh', 'Priya', 'Sanjay', 'Neha', 'Vikram', 'Kavita', 'Amit', 'Pooja', 'Rahul', 'Sunita', 'Imran', 'Deepa'];
  const ROUTES = [['Route 1 · North', 1800], ['Route 2 · East', 1500], ['Route 3 · City', 2000]];

  function seed() {
    let s = 7;
    const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const cur = curMonth();
    const dayNow = new Date().getDate();
    const db = {
      version: 1, nextId: 1,
      org: {
        name: 'Green Valley Public School', currency: '₹', countryCode: '91', channel: 'whatsapp',
        reminderTemplate: 'Hello {parent}, this is a friendly reminder from {school}. The bus fee for {student} is pending: {amount} for {months}. Please pay at your earliest convenience. Thank you!',
        receiptTemplate: "Thank you, {parent}! We have received {amount} for {student}'s bus fee ({months}). – {school}",
      },
      students: [], payments: [],
    };
    NAMES.forEach((full, i) => {
      const [route, fee] = ROUTES[i % 3];
      const start = i % 9 === 4 ? addMonths(cur, -2) : addMonths(cur, -5);
      const id = db.nextId++;
      db.students.push({ id, name: full, className: `Class ${1 + ((i * 7) % 10)}${'ABC'[i % 3]}`, parent: `${PARENTS[i % 12]} ${full.split(' ')[1]}`,
        phone: `90000 ${String(10001 + i * 37).slice(-5)}`, route, fee, startMonth: start, lastReminded: null });
      const behind = i === 3 || i === 11 || i === 17;
      for (const m of monthsBetween(start, cur)) {
        let pay = m === cur ? rnd() < 0.55 : rnd() > 0.05;
        if (behind && m >= addMonths(cur, -2)) pay = false;
        let amount = fee;
        if (m === cur && i === 7) { pay = true; amount = fee / 2; }
        if (!pay) continue;
        let day = 2 + Math.floor(rnd() * 12);
        if (m === cur) day = Math.min(day, dayNow);
        const method = rnd() < 0.55 ? 'UPI' : rnd() < 0.7 ? 'Cash' : 'Bank';
        db.payments.push({ id: db.nextId++, studentId: id, month: m, amount, method, paidOn: `${m}-${pad(day)}`, note: '', batch: crypto.randomUUID() });
      }
    });
    return db;
  }

  let db;
  try { db = JSON.parse(store.get(KEY)); } catch { db = null; }
  if (!db || db.version !== 1) { db = seed(); store.set(KEY, JSON.stringify(db)); }
  const save = () => store.set(KEY, JSON.stringify(db));

  class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const fail = (status, msg) => { throw new Fail(status, msg); };

  const paidMap = () => {
    const map = new Map();
    for (const p of db.payments) {
      if (!map.has(p.studentId)) map.set(p.studentId, new Map());
      const m = map.get(p.studentId);
      m.set(p.month, (m.get(p.month) || 0) + p.amount);
    }
    return map;
  };
  const studentOut = (s, pm = new Map(), upto = curMonth()) => {
    const dueMonths = [];
    let outstanding = 0;
    if (s.startMonth <= upto) {
      for (const m of monthsBetween(s.startMonth, upto)) {
        const left = round2(s.fee - (pm.get(m) || 0));
        if (left > 0) { dueMonths.push({ month: m, amount: left }); outstanding += left; }
      }
    }
    return { ...s, dueMonths, outstanding: round2(outstanding) };
  };
  const findStudent = (id) => db.students.find((s) => s.id === Number(id)) || fail(404, 'Student not found.');
  const me = () => ({ user: { name: 'Demo Admin', loginId: 'demo' }, org: { ...db.org }, isDemo: true, mustChange: false });
  const loggedIn = () => store.get(SESSION) === '1';
  const sortByName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

  function parseStudent(b) {
    const name = String(b.name ?? '').trim().slice(0, 80);
    if (!name) fail(400, 'Student name is required.');
    const fee = Number(b.fee);
    if (!Number.isFinite(fee) || fee < 0 || fee > 10_000_000) fail(400, 'Monthly fee must be a valid amount.');
    const phone = String(b.phone ?? '').trim().slice(0, 20);
    if (phone && !/^\+?[\d\s()-]{6,20}$/.test(phone)) fail(400, 'Phone number looks wrong. Use digits only, e.g. 98765 43210.');
    return {
      name, className: String(b.className ?? '').trim().slice(0, 30), parent: String(b.parent ?? '').trim().slice(0, 80),
      phone, route: String(b.route ?? '').trim().slice(0, 40), fee: round2(fee),
      startMonth: MONTH_RE.test(b.startMonth || '') ? b.startMonth : curMonth(),
    };
  }

  const csv = (rows) => '﻿' + rows.map((r) => r.map((v) => {
    if (typeof v === 'number') return String(v);
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');

  function handle(method, path, query, body) {
    if (method === 'GET' && path === '/config') return { demo: true, signup: false, staticDemo: true };
    if (method === 'POST' && path === '/demo') { store.set(SESSION, '1'); return me(); }
    if (method === 'POST' && (path === '/logout' || path === '/logout-all')) { store.set(SESSION, '0'); return { ok: true }; }
    if (method === 'POST' && path === '/login') fail(400, 'This is a demo. Tap “Open the demo” instead.');
    if (!loggedIn()) fail(401, 'Please log in.');

    if (method === 'POST' && path === '/demo-reset') { db = seed(); save(); return { ok: true }; }
    if (method === 'GET' && path === '/me') return me();
    if (method === 'PUT' && path === '/password') fail(403, "The demo account's password can't be changed.");
    if (method === 'PUT' && path === '/settings') {
      const name = String(body.name ?? '').trim();
      if (!name) fail(400, 'Name is required.');
      db.org = {
        ...db.org, name: name.slice(0, 80), currency: String(body.currency || '₹').slice(0, 5),
        countryCode: String(body.countryCode ?? '').replace(/\D/g, '').slice(0, 4) || '91',
        channel: body.channel === 'sms' ? 'sms' : 'whatsapp',
        reminderTemplate: String(body.reminderTemplate || db.org.reminderTemplate).slice(0, 1000),
        receiptTemplate: String(body.receiptTemplate || db.org.receiptTemplate).slice(0, 1000),
      };
      save();
      return me();
    }
    if (method === 'GET' && path === '/overview') {
      const month = MONTH_RE.test(query.get('month') || '') ? query.get('month') : curMonth();
      const paid = paidMap();
      let expected = 0, collected = 0, paidCount = 0;
      const students = db.students.filter((s) => s.startMonth <= month).sort(sortByName).map((s) => {
        const pm = paid.get(s.id) || new Map();
        const monthPaid = round2(pm.get(month) || 0);
        const status = monthPaid >= s.fee ? 'paid' : monthPaid > 0 ? 'partial' : 'unpaid';
        expected += s.fee; collected += monthPaid;
        if (status === 'paid') paidCount++;
        return { ...studentOut(s, pm), monthPaid, status };
      });
      return { month, totals: { expected: round2(expected), collected: round2(collected), paidCount, pendingCount: students.length - paidCount }, students };
    }
    if (method === 'GET' && path === '/students') {
      const paid = paidMap();
      return { students: [...db.students].sort(sortByName).map((s) => studentOut(s, paid.get(s.id))) };
    }
    if (method === 'POST' && path === '/students') {
      const v = parseStudent(body);
      const s = { id: db.nextId++, ...v, lastReminded: null };
      db.students.push(s); save();
      return { id: s.id };
    }
    if (method === 'POST' && path === '/students/import') {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (!rows.length) fail(400, 'Nothing to import.');
      if (rows.length > 2000) fail(400, 'Please import at most 2,000 students at a time.');
      const parsed = rows.map((r, i) => { try { return parseStudent({ ...r, startMonth: body.startMonth }); } catch (e) { fail(400, `Row ${i + 1}: ${e.message}`); } });
      for (const v of parsed) db.students.push({ id: db.nextId++, ...v, lastReminded: null });
      save();
      return { count: parsed.length };
    }
    let m;
    if ((m = path.match(/^\/students\/(\d+)$/))) {
      const s = findStudent(m[1]);
      if (method === 'GET') {
        const cur = curMonth();
        const pm = new Map();
        for (const p of db.payments) if (p.studentId === s.id) pm.set(p.month, (pm.get(p.month) || 0) + p.amount);
        const last = [cur, s.startMonth, ...pm.keys()].sort().at(-1);
        const batches = new Map();
        for (const p of db.payments.filter((x) => x.studentId === s.id)) {
          if (!batches.has(p.batch)) batches.set(p.batch, { batch: p.batch, paidOn: p.paidOn, method: p.method, note: p.note, total: 0, months: [], id: p.id });
          const b = batches.get(p.batch);
          b.total = round2(b.total + p.amount); b.months.push(p.month); b.id = Math.max(b.id, p.id);
        }
        return {
          student: studentOut(s, pm),
          months: monthsBetween(s.startMonth, last).map((x) => ({ month: x, paid: round2(pm.get(x) || 0), future: x > cur })),
          payable: monthsBetween(s.startMonth, addMonths(cur > s.startMonth ? cur : s.startMonth, 3))
            .map((x) => ({ month: x, left: round2(s.fee - (pm.get(x) || 0)) })).filter((x) => x.left > 0),
          batches: [...batches.values()].map((b) => ({ ...b, months: b.months.sort() }))
            .sort((a, b) => (b.paidOn > a.paidOn ? 1 : b.paidOn < a.paidOn ? -1 : b.id - a.id)),
        };
      }
      if (method === 'PUT') { Object.assign(s, parseStudent(body)); save(); return { ok: true }; }
      if (method === 'DELETE') {
        db.students = db.students.filter((x) => x.id !== s.id);
        db.payments = db.payments.filter((p) => p.studentId !== s.id);
        save();
        return { ok: true };
      }
    }
    if (method === 'POST' && path === '/payments') {
      const s = findStudent(body.studentId);
      const months = [...new Set(Array.isArray(body.months) ? body.months : [])].sort();
      if (!months.length) fail(400, 'Choose at least one month.');
      const paidFor = (mo) => db.payments.filter((p) => p.studentId === s.id && p.month === mo).reduce((a, p) => a + p.amount, 0);
      const entries = months.map((mo) => {
        if (!MONTH_RE.test(mo) || mo < s.startMonth) fail(400, 'Invalid month.');
        if (months.length === 1 && body.amount !== undefined) {
          const a = Number(body.amount);
          if (!(a > 0) || a > 10_000_000) fail(400, 'Amount must be more than zero.');
          return { month: mo, amount: round2(a) };
        }
        const left = round2(s.fee - paidFor(mo));
        if (left <= 0) fail(400, `${mo} is already paid.`);
        return { month: mo, amount: left };
      });
      const batch = crypto.randomUUID();
      const method_ = METHODS.includes(body.method) ? body.method : 'Cash';
      const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(body.paidOn || '') ? body.paidOn : today();
      for (const e of entries) db.payments.push({ id: db.nextId++, studentId: s.id, ...e, method: method_, paidOn, note: String(body.note ?? '').slice(0, 200), batch });
      save();
      return { batch, total: round2(entries.reduce((a, e) => a + e.amount, 0)), months: entries.map((e) => e.month) };
    }
    if (method === 'DELETE' && (m = path.match(/^\/payments\/(.+)$/))) {
      const before = db.payments.length;
      db.payments = db.payments.filter((p) => p.batch !== decodeURIComponent(m[1]));
      if (before === db.payments.length) fail(404, 'Payment not found.');
      save();
      return { ok: true };
    }
    if (method === 'POST' && path === '/reminders') {
      const ids = new Set((body.studentIds || []).map(Number));
      const now = new Date().toISOString();
      for (const s of db.students) if (ids.has(s.id)) s.lastReminded = now;
      save();
      return { ok: true };
    }
    if (method === 'GET' && path === '/export/students.csv') {
      const paid = paidMap();
      return new Response(csv([['Name', 'Class', 'Parent', 'Phone', 'Route', 'Monthly fee', 'Fees from', 'Pending amount', 'Months pending'],
        ...db.students.sort(sortByName).map((s) => { const o = studentOut(s, paid.get(s.id)); return [o.name, o.className, o.parent, o.phone, o.route, o.fee, o.startMonth, o.outstanding, o.dueMonths.map((d) => d.month).join(' ')]; })]),
      { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="students-${today()}.csv"` } });
    }
    if (method === 'GET' && path === '/export/payments.csv') {
      const byId = new Map(db.students.map((s) => [s.id, s]));
      return new Response(csv([['Date paid', 'Student', 'Class', 'Route', 'For month', 'Amount', 'Method', 'Note'],
        ...[...db.payments].sort((a, b) => (b.paidOn > a.paidOn ? 1 : -1)).map((p) => { const s = byId.get(p.studentId) || {}; return [p.paidOn, s.name, s.className, s.route, p.month, p.amount, p.method, p.note]; })]),
      { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="payments-${today()}.csv"` } });
    }
    fail(404, 'Not found.');
  }

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const i = url.pathname.indexOf('/api/');
    if (url.origin !== location.origin || i < 0) return realFetch(input, init);
    const path = url.pathname.slice(i + 4);
    const method = (init.method || 'GET').toUpperCase();
    let body = {};
    try { body = init.body ? JSON.parse(init.body) : {}; } catch { body = {}; }
    await new Promise((r) => setTimeout(r, 60)); // feel like a real network call
    try {
      const out = handle(method, path, url.searchParams, body);
      if (out instanceof Response) return out;
      return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      return new Response(JSON.stringify({ error: e.message || 'Something went wrong.' }), { status: e.status || 500, headers: { 'Content-Type': 'application/json' } });
    }
  };
})();
