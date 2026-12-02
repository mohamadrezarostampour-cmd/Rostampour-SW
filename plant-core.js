/* =========================================================================
   Plant engine — shared by Section 4 (Wastewater Treatment Plant) and
   Section 5 (Desalination Plant 1).
   Features: dashboard · daily data entry · analytics (daily / monthly / yearly
   with charts) · equipment register · periodic inspections · repairs & failures ·
   work orders (optional) · activity log · PDF / Word / Excel export · FA/EN · light/dark
   Storage: Firebase Firestore, collections prefixed per plant (sw_… / ds_…)
   ========================================================================= */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, enableNetwork } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyD3BGGIX2B104SdhML7eoxcvl3CjKGfXw4",
  authDomain: "rostampour-water-billing.firebaseapp.com",
  projectId: "rostampour-water-billing",
  storageBucket: "rostampour-water-billing.firebasestorage.app",
  messagingSenderId: "790326632020",
  appId: "1:790326632020:web:91cb2da018fc5e061717c1"
};
const ADMIN_EMAIL = "rostampour@rostampour-system.local";

/* ---------------- language / theme ---------------- */
const getLang = () => { try { return localStorage.getItem('rostampour-lang') || 'fa'; } catch (e) { return 'fa'; } };
const isFa = () => getLang() === 'fa';
const L = (fa, en) => isFa() ? fa : en;
const lab = (o) => isFa() ? o.fa : o.en;
const toFa = (v) => String(v).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const toEn = (v) => String(v).replace(/[۰-۹]/g, d => '0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(d)]).replace(/٫/g, '.').replace(/،/g, '');
const D = (v) => isFa() ? toFa(v) : String(v);
const num = (n, dec) => (n === null || n === undefined || n === '' || isNaN(Number(n))) ? '—' : D(Number(n).toLocaleString('en-US', { maximumFractionDigits: dec === undefined ? 2 : dec }));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MONTHS_FA = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const MONTHS_EN = ['Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar', 'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand'];
const mName = (m) => (isFa() ? MONTHS_FA : MONTHS_EN)[m - 1];

/* ---------------- Jalali calendar helpers (Intl persian) ---------------- */
const JFMT = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
function jParts(d) { const o = {}; JFMT.formatToParts(d).forEach(p => { if (p.type === 'year' || p.type === 'month' || p.type === 'day') o[p.type] = parseInt(p.value, 10); }); return o; }
const isoToJ = (iso) => jParts(new Date(iso + 'T00:00:00Z'));
function jToISO(jy, jm, jd) {
  let g = new Date(Date.UTC(jy + 621, jm - 1, jd));
  for (let i = 0; i < 8; i++) {
    const p = jParts(g);
    if (p.year === jy && p.month === jm && p.day === jd) return g.toISOString().slice(0, 10);
    g = new Date(g.getTime() + ((jy - p.year) * 365 + (jm - p.month) * 30 + (jd - p.day)) * 86400000);
  }
  for (let o = -5; o <= 5; o++) { const c = new Date(g.getTime() + o * 86400000), p = jParts(c); if (p.year === jy && p.month === jm && p.day === jd) return c.toISOString().slice(0, 10); }
  return g.toISOString().slice(0, 10);
}
function daysInJ(jy, jm) { for (let d = 31; d >= 28; d--) { const p = isoToJ(jToISO(jy, jm, d)); if (p.year === jy && p.month === jm && p.day === d) return d; } return 29; }
function todayISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const curJY = () => isoToJ(todayISO()).year;
const jStr = (iso) => { if (!iso) return '—'; const p = isoToJ(iso); return D(`${p.year}/${String(p.month).padStart(2, '0')}/${String(p.day).padStart(2, '0')}`); };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / 86400000);

/* ---------------- icons ---------------- */
const ICON = {
  dash: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  entry: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 13.5a7.4 7.4 0 000-3l1.7-1.3-1.5-2.6-2 .7a7.6 7.6 0 00-2.6-1.5L14.6 3h-3l-.4 2.3a7.6 7.6 0 00-2.6 1.5l-2-.7-1.5 2.6 1.7 1.3a7.4 7.4 0 000 3l-1.7 1.3 1.5 2.6 2-.7a7.6 7.6 0 002.6 1.5l.4 2.3h3l.4-2.3a7.6 7.6 0 002.6-1.5l2 .7 1.5-2.6-1.7-1.3z"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9.5h18M8 3v3M16 3v3"/>',
  wrench: '<path d="M14.7 6.3a3.5 3.5 0 01-4.4 4.4L4 17l3 3 6.3-6.3a3.5 3.5 0 014.4-4.4l-2.6 2.6-2-2 2.6-2.6z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5l3 2"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  doc: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>'
};
const svg = (k, s) => `<svg width="${s || 17}" height="${s || 17}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

/* =========================================================================
   startPlant(spec)
   ========================================================================= */
export function startPlant(spec) {
  const fbApp = initializeApp(firebaseConfig);
  const auth = getAuth(fbApp);
  let db;
  try { db = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }   // offline cache + queued writes
  catch (e) { db = getFirestore(fbApp); }
  const P = spec.prefix;
  const SP = window.SWRO_PFD, HL = window.SWRO_HEALTH;
  const COLS = ['daily', 'equipment', 'pm', 'cm', 'log'].concat(spec.workOrders ? ['wo'] : []).concat(spec.clientReport ? ['client'] : []);
  const S = { daily: [], equipment: [], pm: [], cm: [], wo: [], log: [], client: [], clientCfg: {}, clientNotes: {}, view: 'dashboard', ready: false, online: true, alerts: {} };
  const UI = { charts: {}, an: { scope: null, mode: 'monthly', jy: curJY(), jm: isoToJ(todayISO()).month }, search: {}, filters: {} };
  let unsubs = [];

  document.documentElement.style.setProperty('--mc', spec.color);
  const root = document.getElementById('root');

  /* ---------------- persistence ---------------- */
  const colRef = (n) => collection(db, P + n);
  /* ---- access level (the real enforcement is in the Firestore rules) ---- */
  const roleNow = () => (window.Role ? window.Role.forUser(auth.currentUser) : null);
  const isAdminR = () => roleNow() === 'admin';
  const canDailyR = () => { const r = roleNow(); return r === 'admin' || r === 'operator'; };
  const allowedView = (v) => { const r = roleNow(); if (r === 'admin') return true; if (r === 'operator') return ['dashboard', 'pfd', 'stage', 'health', 'entry', 'quick', 'client', 'equipment', 'pm', 'cm', 'wo', 'msearch', 'passport'].includes(v); if (r === 'viewer') return ['dashboard', 'pfd', 'stage', 'health', 'equipment', 'pm', 'cm', 'wo', 'msearch', 'passport'].includes(v); return false; };
  const guard = (n, kind) => {
    const r = roleNow();
    if (r === 'admin') return;
    if (r === 'operator' && (((n === 'daily' || n === 'client') && kind !== 'del') || (n === 'log' && kind === 'add'))) return;
    throw new Error('forbidden');
  };
  /* offline: Firestore applies the write locally at once and syncs later, but the promise only resolves on server
     acknowledgement — do not keep the UI waiting forever */
  const quick = (p) => Promise.race([p, new Promise((res) => setTimeout(res, navigator.onLine ? 4500 : 60))]);

  /* ---- offline queue: every write that the server has not acknowledged yet ---- */
  const PENDING = new Map();   // "col/id" -> { n, id, op, title, at, src:'w' (this session) | 's' (found in the local cache after a reload) }
  const COL_LABEL = { client: ['گزارش تحویلی کارفرما', 'Client report'], daily: ['ثبت روزانه', 'Daily entry'], equipment: ['تجهیز', 'Equipment'], pm: ['بازدید دوره‌ای', 'Inspection'], cm: ['تعمیر / خرابی', 'Repair'], wo: ['دستورکار', 'Work order'], log: ['لاگ فعالیت', 'Activity log'] };
  const OP_LABEL = { add: ['ثبت جدید', 'New'], set: ['ثبت', 'Save'], upd: ['ویرایش', 'Edit'], del: ['حذف', 'Delete'] };
  const recTitle = (n, d) => { d = d || {}; return String(d.title || d.issue || d.description || d.name || d.action || d.date || d.no || '').slice(0, 80); };
  let pendTimer = null;
  function pendUI() { clearTimeout(pendTimer); pendTimer = setTimeout(() => { setStatus(); postSync(); }, 40); }
  function track(n, id, op, data, p) {
    const k = n + '/' + id;
    PENDING.set(k, { n, id, op, title: recTitle(n, data), at: new Date().toISOString(), src: 'w' });
    pendUI();
    if (!navigator.onLine) setTimeout(() => toast(L('روی همین دستگاه ذخیره شد — با برقراری اینترنت خودکار ارسال می‌شود', 'Saved on this device — it will be sent automatically when you are back online')), 450);
    const fin = () => { PENDING.delete(k); pendUI(); };
    p.then(fin, (e) => { fin(); console.error('write failed', n, e); toast(L('ثبت نشد؛ دسترسی یا اتصال را بررسی کنید', 'Not saved — check access or connection')); });
    return p;
  }
  const fbAdd = (n, data) => { guard(n, 'add'); const d = JSON.parse(JSON.stringify(data)), ref = doc(colRef(n)); return quick(track(n, ref.id, 'add', d, setDoc(ref, d))); };
  const fbSet = (n, id, data) => { guard(n, 'set'); const d = JSON.parse(JSON.stringify(data)); return quick(track(n, id, 'set', d, setDoc(doc(db, P + n, id), d, { merge: true }))); };
  const fbUpd = (n, id, data) => { guard(n, 'upd'); const d = JSON.parse(JSON.stringify(data)); const cur = (S[n] || []).find(x => x.id === id); return quick(track(n, id, 'upd', Object.assign({}, cur, d), updateDoc(doc(db, P + n, id), d))); };
  const fbDel = (n, id) => { guard(n, 'del'); const cur = (S[n] || []).find(x => x.id === id); return quick(track(n, id, 'del', cur, deleteDoc(doc(db, P + n, id)))); };
  const postSync = () => { try { parent.postMessage({ rostampourSync: { src: spec.id, pending: PENDING.size > 0, count: PENDING.size } }, '*'); } catch (e) { } };
  let renderTimer = null;
  const scheduleRender = () => { clearTimeout(renderTimer); renderTimer = setTimeout(() => { if (S.ready) renderCurrent(); }, 80); };
  function attach() {
    unsubs.forEach(u => { try { u(); } catch (e) { } }); unsubs = [];
    COLS.forEach(n => {
      unsubs.push(onSnapshot(colRef(n), (snap) => {
        const arr = []; let ch = false;
        snap.forEach(d => {
          const rec = Object.assign({ id: d.id }, d.data()); arr.push(rec);
          const k = n + '/' + d.id, pw = !!(d.metadata && d.metadata.hasPendingWrites), e = PENDING.get(k);
          if (pw && !e) { PENDING.set(k, { n, id: d.id, op: 'upd', title: recTitle(n, rec), at: rec.createdAt || '', src: 's' }); ch = true; }
          else if (!pw && e && e.src === 's') { PENDING.delete(k); ch = true; }
        });
        if (ch) pendUI();
        S[n] = arr; S.online = true; setStatus(); scheduleRender();
      }, (err) => { console.error('snapshot', n, err); S.online = false; setStatus(); }));
    });
    if (spec.clientReport) unsubs.push(onSnapshot(doc(db, 'settings', 'clientNotes'), (s) => { S.clientNotes = s.exists() ? s.data() : {}; scheduleRender(); }, () => { }));
    if (spec.clientReport) unsubs.push(onSnapshot(doc(db, 'settings', 'clientReport'), (s) => { S.clientCfg = s.exists() ? s.data() : {}; scheduleRender(); }, () => { }));
    unsubs.push(onSnapshot(doc(db, 'settings', 'alerts'), (s) => { S.alerts = s.exists() ? s.data() : {}; scheduleRender(); }, () => { }));
  }
  function pendModal() {
    const fa = isFa(), rows = [...PENDING.values()].sort((a, b) => String(b.at).localeCompare(String(a.at)));
    modal(L('ثبت‌های در انتظار ارسال', 'Changes waiting to be sent'),
      `<div class="pend-note">${navigator.onLine ? L('اتصال اینترنت برقرار است؛ ثبت‌های زیر در حال ارسال به سرور هستند.', 'You are online — the changes below are being sent to the server.') : L('اینترنت (یا VPN) قطع است. ثبت‌های زیر روی همین دستگاه نگهداری می‌شوند و با برقراری اتصال خودکار ارسال می‌شوند.', 'You are offline (or the VPN is down). The changes below are kept on this device and will be sent automatically when the connection returns.')}</div>
      ${rows.length ? `<div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>${L('بخش', 'Section')}</th><th>${L('عملیات', 'Action')}</th><th>${L('شرح', 'Description')}</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc((COL_LABEL[r.n] || [r.n, r.n])[fa ? 0 : 1])}</td><td>${esc((OP_LABEL[r.op] || OP_LABEL.upd)[fa ? 0 : 1])}</td><td>${esc(r.title || '—')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty"><h4>${L('هیچ ثبتی در انتظار ارسال نیست ✓', 'Nothing is waiting ✓')}</h4></div>`}
      <div style="margin-top:12px"><button class="btn btn-sm" id="pendRetry">⟳ ${L('بررسی اتصال و ارسال مجدد', 'Check connection & retry')}</button></div>
      <p style="color:var(--text-muted);font-size:12px;margin-top:10px">${L('تا زمانی که این فهرست خالی نشده، حافظهٔ مرورگر (کش/اطلاعات سایت) را پاک نکنید.', 'Do not clear the browser data (cache / site data) until this list is empty.')}</p>`, null);
    const b = document.getElementById('pendRetry'); if (b) b.onclick = async () => { try { await enableNetwork(db); } catch (e) { } toast(navigator.onLine ? L('در حال ارسال…', 'Sending…') : L('هنوز آفلاین است', 'Still offline')); setTimeout(() => { setStatus(); }, 1500); };
  }
  window.addEventListener('online', () => { try { enableNetwork(db); } catch (e) { } setStatus(); });
  window.addEventListener('offline', () => setStatus());
  function setStatus() {
    const dot = document.getElementById('stDot'), tx = document.getElementById('stTxt');
    const n = PENDING.size, chip = document.getElementById('pendChip');
    if (chip) { chip.style.display = n ? '' : 'none'; chip.classList.toggle('off', !navigator.onLine); chip.textContent = '⏳ ' + D(n) + ' ' + L('ثبت در انتظار ارسال', 'waiting to be sent'); }
    if (!dot) return;
    dot.className = 'dot-live' + (S.online && !n && navigator.onLine ? '' : ' off');
    tx.textContent = !navigator.onLine ? (n ? L('آفلاین — ', 'Offline — ') + D(n) + L(' ثبت در صف ارسال', ' changes queued') : L('آفلاین — تغییرات در صف همگام‌سازی', 'Offline — changes are queued')) : n ? L('در حال همگام‌سازی… (', 'Syncing… (') + D(n) + L(' ثبت)', ' pending)') : S.online ? L('داده‌ها به‌صورت آنلاین ذخیره می‌شود', 'Data is stored online') : L('اتصال به حافظه آنلاین برقرار نیست', 'Online storage not reachable');
  }
  async function logAct(action, detail) { try { await fbAdd('log', { at: new Date().toISOString(), action, detail: detail || '', by: (window.Role && window.Role.user && window.Role.user()) || '' }); } catch (e) { } }

  /* ---------------- toast / modal ---------------- */
  function toast(msg) {
    let t = document.getElementById('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3200);
  }
  function modal(title, bodyHtml, onSave, opts) {
    const ov = document.getElementById('overlay'), m = ov.querySelector('.modal');
    m.innerHTML = `<div class="modal-head"><h3>${esc(title)}</h3><div class="close-x" id="mClose">✕</div></div>
      <div class="modal-body">${bodyHtml}</div>
      <div class="modal-foot">${onSave ? `<button class="btn btn-primary" id="mSave">${(opts && opts.saveLabel) || L('ذخیره', 'Save')}</button>` : ''}<button class="btn btn-ghost" id="mCancel">${onSave ? L('انصراف', 'Cancel') : L('بستن', 'Close')}</button></div>`;
    ov.classList.add('active');
    const close = () => ov.classList.remove('active');
    m.querySelector('#mClose').onclick = close; m.querySelector('#mCancel').onclick = close;
    if (onSave) m.querySelector('#mSave').onclick = async () => {
      const b = m.querySelector('#mSave'); b.disabled = true;
      try { const ok = await onSave(m); if (ok !== false) close(); } catch (e) { console.error(e); toast(L('خطا در ذخیره‌سازی؛ اتصال اینترنت را بررسی کنید', 'Save failed — check your connection')); }
      b.disabled = false;
    };
  }
  const confirmDel = (msg, fn) => modal(L('تأیید حذف', 'Confirm delete'), `<div style="font-size:14px;">${esc(msg)}</div>`, async () => { await fn(); }, { saveLabel: L('حذف', 'Delete') });

  /* ---------------- form helpers ---------------- */
  function dateField(id, label, iso, withFuture) {
    const p = isoToJ(iso || todayISO()), cy = curJY();
    const ys = []; for (let y = cy - 6; y <= cy + (withFuture ? 3 : 1); y++) ys.push(y);
    return `<div class="field"><label>${label}</label><div class="dateline" id="${id}">
      <select data-p="y">${ys.map(y => `<option value="${y}" ${y === p.year ? 'selected' : ''}>${D(y)}</option>`).join('')}</select>
      <select data-p="m">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === p.month ? 'selected' : ''}>${mName(i + 1)}</option>`).join('')}</select>
      <select data-p="d">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${i + 1 === p.day ? 'selected' : ''}>${D(i + 1)}</option>`).join('')}</select></div></div>`;
  }
  function dateVal(m, id) {
    const w = m.querySelector('#' + id); const y = +w.querySelector('[data-p=y]').value, mo = +w.querySelector('[data-p=m]').value;
    let d = +w.querySelector('[data-p=d]').value; d = Math.min(d, daysInJ(y, mo)); return jToISO(y, mo, d);
  }
  const fText = (id, label, v, ph) => `<div class="field"><label>${label}</label><input type="text" id="${id}" value="${esc(v || '')}" placeholder="${esc(ph || '')}"></div>`;
  const fNum = (id, label, v, extra) => `<div class="field"><label>${label}</label><input type="number" inputmode="decimal" step="any" id="${id}" value="${v == null ? '' : esc(v)}" ${extra || ''}></div>`;
  const fArea = (id, label, v) => `<div class="field"><label>${label}</label><textarea id="${id}">${esc(v || '')}</textarea></div>`;
  const fSel = (id, label, opts, v) => `<div class="field"><label>${label}</label><select id="${id}">${opts.map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(v) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select></div>`;
  const gv = (m, id) => (m.querySelector('#' + id) || {}).value || '';

  /* =====================================================================
     Layout
     ===================================================================== */
  const NAV = [
    ['dashboard', 'dash', ['داشبورد', 'Dashboard']],
    ['pfd', 'chart', ['نقشه‌های PFD', 'PFD diagrams']],
    ['entry', 'entry', ['سوابق و ویرایش روزانه', 'Daily records & edit']],
    ['quick', 'entry', ['ثبت پارامترهای ورودی', 'Input parameters entry']],
    ['rcenter', 'doc', ['مرکز گزارش‌ها', 'Report centre']],
    ['reports', 'chart', ['گزارش‌ها و آمار', 'Reports & statistics']],
    ['qreport', 'doc', ['گزارش جامع ۶ نقطه', 'Six-point full report']],
    ['health', 'chart', ['سلامت RO و کارتریج', 'RO & cartridge health']],
    ['limits', 'sliders', ['حدود مجاز پارامترها', 'Parameter limits']],
    ['equipment', 'gear', ['تجهیزات', 'Equipment']],
    ['pm', 'cal', ['بازدید دوره‌ای', 'Periodic inspections']],
    ['cm', 'wrench', ['تعمیرات و خرابی‌ها', 'Repairs & failures']],
    ['msearch', 'search', ['مرکز جستجو و کارنامه', 'Search centre & work record']]
  ];
  if (spec.clientReport) NAV.splice(2, 0, ['client', 'doc', ['گزارش تحویلی کارفرما', 'Client delivery report']]);
  if (spec.workOrders) NAV.push(['wo', 'list', ['دستورکار', 'Work orders']]);
  NAV.push(['log', 'clock', ['لاگ فعالیت', 'Activity log']]);

  let shownLang = getLang();
  function shell() {
    shownLang = getLang();
    const fa = isFa();
    document.documentElement.lang = fa ? 'fa' : 'en'; document.documentElement.dir = fa ? 'rtl' : 'ltr';
    document.title = lab(spec.title);
    root.innerHTML = `<div class="app">
      <aside class="sidebar" id="sidebar">
        <div class="brand"><div class="brand-logo wide"><img src="banner-logo.png" alt="Rostampour Engineering Co."></div>
          <div class="brand-name">${esc(lab(spec.title))}<small>${esc(lab(spec.subtitle))}</small></div></div>
        <nav class="nav">${NAV.filter(([id]) => allowedView(id) && !['entry', 'client'].includes(id) && !(isAdminR() && ['reports', 'qreport'].includes(id))).map(([id, ic, t]) => `<div class="nav-item ${S.view === id ? 'active' : ''}" data-view="${id}">${svg(ic)}<span>${esc(L(t[0], t[1]))}</span><span class="nav-count" id="cnt_${id}" style="display:none"></span></div>`).join('')}</nav>
        <div class="sidebar-foot"><span class="dot-live" id="stDot"></span><span id="stTxt"></span></div>
      </aside>
      <div class="scrim" id="scrim"></div>
      <div class="main">
        <div class="topbar"><div style="display:flex;align-items:center;gap:12px;"><button class="menu-btn" id="menuBtn">☰</button>
          <div><h1 id="pgTitle"></h1><div class="sub" id="pgSub"></div></div></div><div style="display:flex;gap:8px;align-items:center"><button class="btn btn-ghost" id="presBtn" type="button" title="تمام‌صفحه + افقی برای نمایش روی تلویزیون/مانیتور">🖥 <span class="pres-lbl"></span></button><button class="pend-chip" id="pendChip" type="button" style="display:none"></button></div></div>
        <div class="content" id="content"></div>
      </div></div>
      <div class="overlay" id="overlay"><div class="modal"></div></div><div class="toast" id="toast"></div>`;
    root.querySelectorAll('.nav-item').forEach(n => n.onclick = () => go(n.dataset.view));
    document.getElementById('menuBtn').onclick = () => { document.getElementById('sidebar').classList.add('open'); document.getElementById('scrim').classList.add('show'); };
    document.getElementById('scrim').onclick = closeSide;
    document.getElementById('pendChip').onclick = pendModal;
    presentInit();
    setStatus();
  }
  function closeSide() { document.getElementById('sidebar').classList.remove('open'); document.getElementById('scrim').classList.remove('show'); }
  /* one section for every parameter entry: tabs (entry form | daily records | client notes & works) */
  function entTabs() {
    const ct = document.getElementById('content'); if (!ct) return; let b = document.getElementById('entTabs');
    const tabs = [['quick', L('ورود پارامترها', 'Enter parameters')], ['entry', L('سوابق و ویرایش روزانه', 'Daily records & edit')], ['client', L('کارفرما: کارها و توضیحات', 'Client: works & notes')]].filter(([id]) => allowedView(id));
    if (!['quick', 'entry', 'client'].includes(S.view) || tabs.length < 2) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'entTabs'; b.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px'; ct.parentNode.insertBefore(b, ct); }
    b.innerHTML = tabs.map(([id, t]) => `<button class="btn btn-sm ${id === S.view ? 'btn-primary' : 'btn-ghost'}" data-et="${id}">${esc(t)}</button>`).join('');
    b.querySelectorAll('[data-et]').forEach(x => x.onclick = () => go(x.dataset.et));
  }
  function goQuick(keys) { go('quick'); setTimeout(() => { const el = keys && keys[0] ? document.querySelector(`[data-qp="${keys[0]}"]`) : null; if (el) { try { el.scrollIntoView({ block: 'center' }); el.focus(); } catch (e) { } } }, 60); }
  function go(v) { if (!allowedView(v)) { v = 'dashboard'; } S.view = v; closeSide(); root.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === (v === 'stage' ? 'pfd' : (isAdminR() && ['reports', 'qreport'].includes(v)) ? 'rcenter' : ['entry', 'client'].includes(v) ? 'quick' : v))); renderCurrent(); try { document.getElementById('content').scrollTop = 0; window.scrollTo(0, 0); } catch (e) { } }
  function setTitle(t, s) { document.getElementById('pgTitle').textContent = t; document.getElementById('pgSub').textContent = s || ''; }
  function destroyCharts() { Object.values(UI.charts).forEach(c => { try { c.destroy(); } catch (e) { } }); UI.charts = {}; }
  function lockUI(c) {   // remove management controls for non-admin users
    if (isAdminR()) return;
    c.querySelectorAll('.rk-exportbar').forEach(el => el.remove());
    if (S.view === 'entry') { c.querySelectorAll('[data-d]').forEach(el => el.remove()); return; }
    if (S.view === 'stage' || S.view === 'dashboard' || S.view === 'pfd' || S.view === 'client') return;
    c.querySelectorAll('#add, #lbl').forEach(el => el.remove());
    const hasActions = !!c.querySelector('.row-actions');
    c.querySelectorAll('.row-actions').forEach(el => { const td = el.closest('td'); (td || el).remove(); });
    if (hasActions) c.querySelectorAll('thead tr').forEach(tr => { const th = tr.lastElementChild; if (th && th.tagName === 'TH' && !th.textContent.trim()) th.remove(); });
  }
  function renderCurrent() {
    if (!allowedView(S.view)) S.view = 'dashboard';
    destroyCharts();
    const f = { dashboard: vDash, pfd: vPfd, stage: vStage, health: vHealth, qreport: vQReport, limits: vLimits, entry: vEntry, quick: vQuick, rcenter: vRCenter, client: vClient, reports: vReports, equipment: vEquip, pm: vPm, cm: vCm, wo: vWo, msearch: vMs, passport: vPassport, log: vLog }[S.view];
    if (!f) return;
    f(document.getElementById('content'));
    if (isAdminR() && ['reports', 'qreport'].includes(S.view)) { document.getElementById('content').insertAdjacentHTML('afterbegin', `<div style="margin-bottom:10px"><button class="btn btn-sm btn-ghost" id="rcBack">${isFa() ? '→' : '←'} ${L('بازگشت به مرکز گزارش‌ها', 'Back to report centre')}</button></div>`); document.getElementById('rcBack').onclick = () => go('rcenter'); }
    entTabs();
    if (S.view !== 'client') document.getElementById('content').dataset.view = S.view;
    lockUI(document.getElementById('content'));
    [['equipment', S.equipment.length], ['pm', S.pm.length], ['cm', S.cm.filter(c => c.status === 'open').length], ['wo', S.wo.filter(w => w.status !== 'done' && w.status !== 'cancelled').length]].forEach(([id, n]) => {
      const e = document.getElementById('cnt_' + id); if (e) { e.style.display = n ? '' : 'none'; e.textContent = D(n); }
    });
  }

  /* ---------------- chart helpers ---------------- */
  const dark = () => document.body.classList.contains('dark-theme');
  const axisC = () => dark() ? '#8db3c2' : '#52708a', gridC = () => dark() ? 'rgba(255,255,255,0.07)' : 'rgba(10,50,65,0.08)';
  const PAL = ['#1565c0', '#00a896', '#ff7a59', '#f5a524', '#7c5cff', '#1f9d76', '#d43439', '#00b8d9'];
  function chartCfg(type, labels, sets, o) {
    o = o || {};
    return { type, data: { labels, datasets: sets }, options: Object.assign({ responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { color: axisC(), font: { size: 11 } } } },
      scales: { x: { stacked: !!o.stacked, ticks: { color: axisC(), font: { size: 10 } }, grid: { display: false } }, y: { stacked: !!o.stacked, beginAtZero: o.zero !== false, ticks: { color: axisC() }, grid: { color: gridC() } } } }, o.options || {}) };
  }
  const line = (label, data, color, extra) => Object.assign({ label, data, borderColor: color, backgroundColor: color + '33', tension: .3, spanGaps: true, pointRadius: 2.5, borderWidth: 2 }, extra || {});
  const bar = (label, data, color) => ({ label, data, backgroundColor: color, borderRadius: 3 });
  function mkChart(id, cfg) {
    const cv = document.getElementById(id); if (!cv || typeof Chart === 'undefined') return;
    if (UI.charts[id]) UI.charts[id].destroy();
    UI.charts[id] = new Chart(cv.getContext('2d'), cfg);
  }
  async function ensureChart() { if (typeof Chart === 'undefined') { try { await RK.ensure.chart(); } catch (e) { } } }

  /* ---------------- param aggregation ---------------- */
  const ALLP = []; spec.groups.forEach(g => g.params.forEach(p => ALLP.push(p)));
  const PBY = {}; ALLP.forEach(p => PBY[p.key] = p);
  const dailyMap = () => { const m = {}; S.daily.forEach(r => m[r.date || r.id] = r); return m; };
  function aggregate(p, recs) {
    const vals = recs.map(r => (r.values || {})[p.key]).filter(v => v !== null && v !== undefined && v !== '' && !isNaN(Number(v))).map(Number);
    if (!vals.length) return null;
    const st = RK.stats(vals);
    return { n: vals.length, sum: st.sum, avg: st.avg, min: st.min, max: st.max, last: vals[vals.length - 1],
      v: p.agg === 'sum' ? st.sum : p.agg === 'last' ? vals[vals.length - 1] : st.avg };
  }
  function buckets(mode, jy, jm) {
    const out = [];
    if (mode === 'daily') { const n = daysInJ(jy, jm); for (let d = 1; d <= n; d++) { const iso = jToISO(jy, jm, d); out.push({ label: D(d), full: jStr(iso), from: iso, to: iso }); } }
    else if (mode === 'monthly') { for (let m = 1; m <= 12; m++) out.push({ label: mName(m), full: mName(m) + ' ' + D(jy), from: jToISO(jy, m, 1), to: jToISO(jy, m, daysInJ(jy, m)) }); }
    else { const ys = new Set([curJY()]); S.daily.forEach(r => ys.add(isoToJ(r.date || r.id).year)); [...ys].sort((a, b) => a - b).forEach(y => out.push({ label: D(y), full: D(y), from: jToISO(y, 1, 1), to: jToISO(y, 12, daysInJ(y, 12)) })); }
    return out;
  }
  const recsIn = (b) => S.daily.filter(r => { const d = r.date || r.id; return d >= b.from && d <= b.to; }).sort((a, c) => (a.date || a.id).localeCompare(c.date || c.id));
  const fmtP = (p, v) => v === null || v === undefined ? '—' : num(v, p.dec !== undefined ? p.dec : (p.unit === '' ? 2 : 1));
  const unitOf = (p) => p.unit || '';

  /* =====================================================================
     PFD SECTION (all process diagrams in one place)
     ===================================================================== */
  function vPfd(c) {
    setTitle(L('نقشه‌های PFD', 'PFD diagrams'), L('نمای کلی کارخانه، شبیه‌ساز، بازپخش زمانی، ریشه‌یابی و نقشهٔ هر مرحله', 'Plant overview, simulator, time replay, root-cause and every stage diagram'));
    const stg = SP.STAGE_ORDER || Object.keys(SP.STAGES || {});
    c.innerHTML = `<div class="card" style="padding:10px 12px;margin-bottom:12px"><div style="font-weight:800;font-size:13px;margin-bottom:8px">${L('نقشهٔ هر مرحله (PFD جزئی)', 'Stage diagrams (sub-PFD)')}</div><div style="display:flex;gap:6px;flex-wrap:wrap">${stg.map(k => `<button class="btn btn-sm btn-ghost" data-pst="${k}">${esc(isFa() ? SP.STAGES[k].fa : SP.STAGES[k].en)}</button>`).join('')}</div></div>
      <style>.replay{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;padding:8px 10px;border:1px solid var(--border);border-radius:10px;background:var(--panel-2)}.replay.past{border-color:#d6336c;background:rgba(214,51,108,.07)}.rp-t{font-weight:700;font-size:13px}.rp-d{font-size:12.5px;min-width:150px}
        .live-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:10px}.live-card{border:2px solid var(--border);border-radius:12px;padding:10px 12px;background:var(--panel-2)}.lc-h{display:flex;align-items:center;gap:7px;font-size:14px}.lc-dot{width:11px;height:11px;border-radius:50%}.lc-s{margin-inline-start:auto;font-size:11px;color:var(--text-muted)}.lc-n{font-size:11px;color:var(--text-dim);margin:2px 0 6px;min-height:28px}.lc-r{display:flex;align-items:center;gap:6px;padding:3px 0;border-top:1px dashed var(--border);cursor:pointer;font-size:12px}.lc-p{flex:1;color:var(--text-muted)}.lc-v{font-family:var(--mono);font-weight:800;min-width:48px;text-align:end}.lc-d{font-size:10.5px;color:var(--text-dim);margin-top:6px}
        .rc-item{border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:8px;background:var(--panel-2)}.rc-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.rc-l{margin:8px 0 0;padding-inline-start:22px;font-size:13px;line-height:1.8}.rc-l li.hot{font-weight:700}.rc-ev{font-size:12px;font-weight:500;color:var(--accent-2)}</style>
      <div class="card" style="padding:12px"><div id="simBar"></div><div id="pfdMount"></div><div id="replayBar"></div></div>
      <div id="simPanel"></div>
      <div id="boardPanel"></div>
      <div id="livePanel"></div>
      <div id="rootPanel"></div>
      <div id="healthMini"></div>`;
    c.querySelectorAll('[data-pst]').forEach(b => b.onclick = () => openStage(b.dataset.pst));
    drawReplay(); drawMainPfd(); drawLive(); drawRoot(); drawHealthMini();
  }

  /* =====================================================================
     DASHBOARD
     ===================================================================== */
  function vDash(c) {
    setTitle(lab(spec.title), lab(spec.subtitle));
    const dm = dailyMap(), dates = Object.keys(dm).sort(), last = dates[dates.length - 1];
    const today = todayISO(), rec = last ? dm[last] : null;
    const pmS = { overdue: 0, soon: 0, ok: 0 }; S.pm.forEach(p => pmS[pmStat(p).k]++);
    const openCm = S.cm.filter(x => x.status === 'open').length;
    const openWo = S.wo.filter(w => w.status !== 'done' && w.status !== 'cancelled').length;
    const kp = (label, val, sub, color) => `<div class="card kpi" style="--k:${color || 'var(--mc)'};margin:0;"><div class="kpi-label">${label}</div><div class="kpi-value">${val}</div><div class="kpi-sub">${sub || ''}</div></div>`;
    const todayDone = !!dm[today];
    c.innerHTML = `
      ${todayDone ? '' : `<div class="notice">⚠️ <div>${L('اطلاعات امروز هنوز ثبت نشده است.', "Today's data has not been entered yet.")} <a href="#" id="goEntry" style="color:var(--accent-2);font-weight:700;">${L('ثبت اطلاعات روز', 'Enter data')}</a></div></div>`}
      <div class="grid kpi-row">
        ${kp(L('آخرین ثبت اطلاعات', 'Last data entry'), last ? jStr(last) : '—', last ? (diffDays(today, last) === 0 ? L('امروز', 'today') : D(diffDays(today, last)) + ' ' + L('روز پیش', 'days ago')) : L('بدون ثبت', 'no data'), 'var(--accent-2)')}
        ${kp(L('تعداد تجهیزات', 'Equipment'), D(S.equipment.length), '', 'var(--violet)')}
        ${kp(L('بازدید معوق', 'Overdue inspections'), D(pmS.overdue), L('نزدیک موعد: ', 'Due soon: ') + D(pmS.soon), pmS.overdue ? 'var(--red)' : 'var(--green)')}
        ${kp(L('تعمیرات باز', 'Open repairs'), D(openCm), '', openCm ? 'var(--amber)' : 'var(--green)')}
        ${spec.workOrders ? kp(L('دستورکار باز', 'Open work orders'), D(openWo), '', openWo ? 'var(--coral)' : 'var(--green)') : ''}
      </div>
      <div class="card" id="valsCard">${valsHTML()}</div>
      <div class="charts-grid" id="dashCharts"></div>
      <div class="charts-grid">
        <div class="card" style="margin:0;"><div class="panel-title"><h3>${L('بازدیدهای نیازمند توجه', 'Inspections needing attention')}</h3></div><div class="alert-list">${(() => { const a = S.pm.map(p => ({ p, s: pmStat(p) })).filter(x => x.s.k !== 'ok').sort((x, y) => x.s.d - y.s.d).slice(0, 6); return a.length ? a.map(({ p, s }) => `<div class="alert-item"><span class="tag ${s.k === 'overdue' ? 'tag-red' : 'tag-amber'}">${s.k === 'overdue' ? L('معوق', 'Overdue') : L('نزدیک موعد', 'Due soon')}</span><b>${esc(eqName(p.equipmentId))}</b><span style="color:var(--text-muted)">${esc(p.title)}</span><span style="margin-inline-start:auto" class="cell-mono">${jStr(s.due)}</span></div>`).join('') : `<div class="empty" style="padding:14px"><h4>${L('همه بازدیدها به‌روز است', 'All inspections are up to date')}</h4></div>`; })()}</div></div>
        <div class="card" style="margin:0;"><div class="panel-title"><h3>${L('تعمیرات و خرابی‌های باز', 'Open repairs & failures')}</h3></div><div class="alert-list">${(() => { const a = S.cm.filter(x => x.status === 'open').sort((x, y) => y.date.localeCompare(x.date)).slice(0, 6); return a.length ? a.map(x => `<div class="alert-item"><span class="tag tag-amber">${L('باز', 'Open')}</span><b>${esc(eqName(x.equipmentId))}</b><span style="color:var(--text-muted)">${esc((x.issue || '').slice(0, 60))}</span><span style="margin-inline-start:auto" class="cell-mono">${jStr(x.date)}</span></div>`).join('') : `<div class="empty" style="padding:14px"><h4>${L('مورد بازی وجود ندارد', 'No open items')}</h4></div>`; })()}</div></div>
      </div>`;
    const ge = document.getElementById('goEntry'); if (ge) ge.onclick = (e) => { e.preventDefault(); go('quick'); };
    drawDashCharts();
  }
  async function drawDashCharts() {
    await ensureChart();
    const wrap = document.getElementById('dashCharts'); if (!wrap || S.view !== 'dashboard') return;
    const end = todayISO(), days = []; for (let i = 13; i >= 0; i--) days.push(addDays(end, -i));
    const dm = dailyMap();
    wrap.innerHTML = spec.dashCharts.map((c, i) => `<div class="chart-card"><div class="ct">${esc(lab(c.title))} — ${L('۱۴ روز اخیر', 'last 14 days')}</div><div class="chart-box" style="height:210px"><canvas id="dc_${i}"></canvas></div></div>`).join('');
    spec.dashCharts.forEach((c, i) => {
      const sets = c.series.map((k, j) => { const p = PBY[k]; const data = days.map(d => { const v = dm[d] && (dm[d].values || {})[k]; return (v === undefined || v === null || v === '') ? null : Number(v); }); return c.type === 'bar' ? bar(lab(p), data, PAL[j % PAL.length]) : line(lab(p), data, PAL[j % PAL.length]); });
      mkChart('dc_' + i, chartCfg(c.type || 'line', days.map(d => { const p = isoToJ(d); return D(p.month + '/' + p.day); }), sets));
    });
  }


  /* =====================================================================
     PFD — site dashboard + stage sub-PFD pages
     ===================================================================== */
  const limOf = (k) => ((((S.alerts || {}).limits || {})[spec.prefix.replace('_', '')]) || {})[k] || {};
  const outOf = (k, v) => { const l = limOf(k); return v != null && ((l.max != null && v > l.max) || (l.min != null && v < l.min)); };
  const stKeys = (id) => { const st = SP.STAGES[id], ks = []; (st.groups || []).forEach(gid => { const g = spec.groups.find(x => x.id === gid); if (g) g.params.forEach(p => ks.push(p.key)); }); (st.keys || []).forEach(k => { if (PBY[k] && !ks.includes(k)) ks.push(k); }); return ks; };
  function latestAt(k, asOf) {   // newest record (on or before asOf) that holds a value for k
    const rows = [...S.daily].sort((a, b) => (b.date || b.id).localeCompare(a.date || a.id));
    for (const r of rows) { const d = r.date || r.id; if (asOf && d > asOf) continue; const v = (r.values || {})[k]; if (v !== null && v !== undefined && v !== '' && !isNaN(Number(v))) return { v: Number(v), date: d }; }
    return null;
  }
  const latestOf = (k) => latestAt(k, null);
  function badStages(asOf) {
    const out = new Set(); SP.STAGE_ORDER.forEach(id => { if (stKeys(id).some(k => { const l = latestAt(k, asOf || null); return l && outOf(k, l.v); })) out.add(id); }); return out;
  }
  UI.sim = UI.sim || { on: false, off: new Set() };
  UI.back = UI.back || 0;                                   /* replay: days back from today (0 = live) */
  const asOfNow = () => UI.back > 0 ? addDays(todayISO(), -UI.back) : null;
  const vAt = (k) => { const l = latestAt(k, asOfNow()); return l ? l.v : null; };
  const simLatest = vAt;
  const plantCfg = () => SP.normCfg((S.alerts || {}).dsPlant);
  const hcfg = () => (S.alerts || {}).dsHealth || {};

  /* ---------- equipment health (open repair = red, overdue inspection = amber) ---------- */
  function pmStatAt(p, asOf) {
    if (!asOf) return pmStat(p);
    const hist = (Array.isArray(p.history) ? p.history : []).concat(p.lastDone ? [p.lastDone] : []).filter(d => d <= asOf).sort();
    if (!hist.length && (p.createdAt || asOf) > asOf) return null;
    const base = hist.length ? hist[hist.length - 1] : (p.createdAt || asOf), due = addDays(base, Number(p.freqDays) || 30), d = diffDays(due, asOf);
    return { k: d < 0 ? 'overdue' : d <= 7 ? 'soon' : 'ok', d, due };
  }
  const cmOpenAt = (x, asOf) => !asOf ? x.status === 'open' : ((x.date || '') <= asOf && (x.status === 'open' || (x.closedAt && x.closedAt > asOf)));
  function eqHealth(asOf) {
    const el = {}, stage = {}, rank = { bad: 2, warn: 1 };
    S.equipment.forEach(e => {
      const cms = S.cm.filter(x => x.equipmentId === e.id && cmOpenAt(x, asOf));
      const pms = S.pm.filter(p => p.equipmentId === e.id).map(p => ({ p, s: pmStatAt(p, asOf) })).filter(x => x.s && x.s.k === 'overdue');
      const k = cms.length ? 'bad' : pms.length ? 'warn' : null; if (!k) return;
      const info = SP.elInfo(e.pfdEl), st = e.stage || (info && info.stage);
      if (e.pfdEl && info) { const o = el[e.pfdEl] = el[e.pfdEl] || { k: 'warn', cm: 0, pm: 0 }; o.cm += cms.length; o.pm += pms.length; if (rank[k] > rank[o.k]) o.k = k; }
      if (st) { if (!stage[st] || rank[k] > rank[stage[st]]) stage[st] = k; }
    });
    return { el, stage };
  }

  /* ---------- live values of the six sampling points ---------- */
  const HEAD = { 1: ['rTds', 'TDS'], 2: ['fPh', 'pH'], 3: ['sOrp', 'ORP'], 4: ['cNtu', 'NTU'], 5: ['mTds', 'TDS'], 6: ['oCl', 'Cl'] };
  const pointKeys = (n) => { const g = spec.groups.find(x => x.id === SP.POINTS[n].group); return g ? g.params.map(p => p.key) : []; };
  function series7(k, endISO) {
    const dm = dailyMap(), out = [];
    for (let i = 6; i >= 0; i--) { const r = dm[addDays(endISO, -i)], v = r && r.values ? r.values[k] : null; out.push(v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v)); }
    return out;
  }
  function livePoints() {
    const asOf = asOfNow(), end = asOf || todayISO(), out = {};
    for (let n = 1; n <= 6; n++) {
      const items = pointKeys(n).map(k => { const l = latestAt(k, asOf), st = HL.status(l ? l.v : null, limOf(k)); return { k, l, st, ser: series7(k, end) }; });
      const status = HL.worst(items.map(i => i.st)), hk = HEAD[n][0], hp = PBY[hk], hi = items.find(i => i.k === hk);
      const sp = HL.spark(hi ? hi.ser : [], SP.BADGE[n][2] - 62, 12);
      const dts = items.map(i => i.l && i.l.date).filter(Boolean).sort(), dt = dts[dts.length - 1];
      out[n] = { n, items, status, spark: sp, date: dt || null,
        text: hi && hi.l ? HEAD[n][1] + ' ' + fmtP(hp, hi.l.v) : HEAD[n][1] + ' —',
        tip: (isFa() ? 'نقطه ' : 'Point ') + D(n) + ' — ' + (dt ? jStr(dt) : L('بدون ثبت', 'no data')) };
    }
    return out;
  }
  const SCOLR = { bad: '#d43439', warn: '#f5a524', ok: '#2fb36b', none: '#8a97a8' };
  const STXT = () => ({ bad: L('خارج از حد', 'out of limit'), warn: L('نزدیک حد', 'near limit'), ok: L('در حد مجاز', 'within limit'), none: L('حد تعریف نشده', 'no limit set') });
  function sparkSvg(ser, col, w, h) { const s = HL.spark(ser, w, h); return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="vertical-align:middle">${s.d ? `<path d="${s.d}" fill="none" stroke="${col}" stroke-width="1.5"/>${s.last ? `<circle cx="${s.last[0]}" cy="${s.last[1]}" r="2" fill="${col}"/>` : ''}` : ''}</svg>`; }
  function drawLive() {
    const el = document.getElementById('livePanel'); if (!el) return;
    const lv = livePoints(), tx = STXT();
    el.innerHTML = `<div class="card"><div class="panel-title"><div><h3>${L('مقادیر زنده نقاط نمونه‌برداری و روند ۷ روز', 'Live sampling-point values & 7-day trend')}</h3><div class="sub">${L('رنگ: سبز = در حد مجاز · زرد = نزدیک حد (۱۰٪ انتهای بازه) · قرمز = خارج از حد · خاکستری = حد تعریف نشده. مقادیر از ثبت روزانه اپراتور می‌آیند، نه سنسور.', 'Green = within limit · amber = within 10% of a limit · red = out of limit · grey = no limit set. Values come from the operator’s daily entry, not from sensors.')}</div></div></div>
      <div class="live-grid">${[1, 2, 3, 4, 5, 6].map(n => { const b = lv[n]; return `<div class="live-card" style="border-color:${SCOLR[b.status]}"><div class="lc-h"><span class="lc-dot" style="background:${SCOLR[b.status]}"></span><b>${L('نقطه ', 'Point ')}${D(n)}</b><span class="lc-s">${tx[b.status]}</span></div><div class="lc-n">${esc(SP.POINTS[n][isFa() ? 'fa' : 'en'])}</div>
        ${b.items.map(i => { const p = PBY[i.k]; return `<div class="lc-r" data-st="${SP.POINTS[n].stage}" data-f="p${n}"><span class="lc-p">${esc(lab(p))}</span><span class="lc-v" style="color:${SCOLR[i.st]}">${i.l ? fmtP(p, i.l.v) : '—'}</span>${sparkSvg(i.ser, SCOLR[i.st], 52, 16)}</div>`; }).join('')}
        <div class="lc-d">${b.date ? L('آخرین ثبت: ', 'Last entry: ') + jStr(b.date) : L('ثبت نشده', 'no data')}</div></div>`; }).join('')}</div></div>`;
    el.querySelectorAll('.lc-r').forEach(r => r.onclick = () => openStage(r.dataset.st, r.dataset.f));
  }

  /* ---------- root-cause panel ---------- */
  function drawRoot() {
    const el = document.getElementById('rootPanel'); if (!el) return;
    const asOf = asOfNow(), dm = dailyMap(), dates = Object.keys(dm).sort();
    const rejAt = (d) => { const r = dm[d] && dm[d].values; if (!r) return null; const c = Number(r.cTds), m = Number(r.mTds); return (c > 0 && r.mTds !== '' && r.mTds != null && !isNaN(m)) ? (c - m) / c * 100 : null; };
    const ctx = {
      keys: ALLP.map(p => p.key), v: vAt, lim: limOf, name: (k) => PBY[k] ? lab(PBY[k]) : k,
      prev: (k, n) => { const l = k === 'rej' ? { date: asOf || todayISO() } : latestAt(k, asOf); if (!l) return []; const o = []; for (let i = dates.length - 1; i >= 0 && o.length < n; i--) { const d = dates[i]; if (d >= l.date || (asOf && d > asOf)) continue; const x = k === 'rej' ? rejAt(d) : (dm[d].values || {})[k]; if (x !== null && x !== undefined && x !== '' && !isNaN(Number(x))) o.push(Number(x)); } return o; }
    };
    const raw = HL.rootCause(ctx), res = [];
    raw.forEach(r => { const sig = r.dir + '|' + r.causes.map(c => c.fa).join('|'), g = res.find(x => x.sig === sig); if (g) g.more.push(r); else res.push(Object.assign({ sig, more: [] }, r)); });
    if (!res.length) { el.innerHTML = ''; return; }
    const stOf = (k) => { for (const id of SP.STAGE_ORDER) if (stKeys(id).includes(k)) return id; return null; };
    el.innerHTML = `<div class="card"><div class="panel-title"><div><h3>🔎 ${L('ریشه‌یابی پارامترهای خارج از حد', 'Root-cause checklist for out-of-limit parameters')}${asOf ? ' — ' + jStr(asOf) : ''}</h3><div class="sub">${L('فهرست علت‌های محتمل برای بررسی در محل؛ قطعی نیست. موارد دارای «شاهد» با داده‌های ثبت‌شده شما تأیید شده‌اند و اول آمده‌اند.', 'Probable causes to check on site — not a diagnosis. Items with “evidence” are supported by your recorded data and come first.')}</div></div></div>
      <div class="alert-list">${res.map(r => { const p = PBY[r.key], sid = stOf(r.key); return `<div class="rc-item"><div class="rc-h"><span class="tag ${r.sev === 'crit' ? 'tag-red' : 'tag-amber'}">${r.sev === 'crit' ? L('بحرانی', 'Critical') : L('خارج از حد', 'Out of limit')}</span><b>${esc(lab(p))}</b><span class="cell-mono">${fmtP(p, r.v)} ${esc(unitOf(p))} ${r.dir === 'high' ? '▲' : '▼'} ${esc(limTxt(r.key))}</span>${r.more.map(q => `<span class="tag tag-amber">${esc(lab(PBY[q.key]))}: ${fmtP(PBY[q.key], q.v)}</span>`).join('')}${sid ? `<button class="btn btn-sm btn-ghost rc-go" data-st="${sid}" data-f="">${L('باز کردن مرحله', 'Open stage')}</button>` : ''}</div>
        <ol class="rc-l">${r.causes.map(c => `<li class="${c.hot ? 'hot' : ''}">${esc(L(c.fa, c.en))}${c.ev ? `<div class="rc-ev">📌 ${L('شاهد: ', 'Evidence: ')}${esc(D(L(c.ev.fa, c.ev.en)))}</div>` : ''}</li>`).join('')}</ol></div>`; }).join('')}</div></div>`;
    el.querySelectorAll('.rc-go').forEach(b => b.onclick = () => openStage(b.dataset.st, b.dataset.f));
  }

  /* ---------- cartridge / membrane summary on the dashboard ---------- */
  function healthData(endISO) { return HL.membrane({ dm: dailyMap(), end: endISO || todayISO(), cfg: hcfg(), lim: limOf, span: 60 }); }
  const lvTag = (l) => l === 'act' ? ['tag-red', L('اقدام لازم', 'Action needed')] : l === 'watch' ? ['tag-amber', L('تحت نظر', 'Watch')] : l === 'ok' ? ['tag-green', L('مطلوب', 'Good')] : ['tag-blue', L('داده کافی نیست', 'Not enough data')];
  function cipText(h) {
    const c = h.cip, nm = { sp: L('عبور نمک', 'salt passage'), npf: L('شار نرمال‌شده', 'normalised flow'), dp: L('ΔP غشاها', 'membrane ΔP') };
    if (c.kind === 'now') return L('همین حالا شست‌وشوی شیمیایی (CIP) توصیه می‌شود — شاخص: ', 'Chemical cleaning (CIP) is recommended now — indicator: ') + c.by.map(x => nm[x]).join('، ');
    if (c.kind === 'plan') return L('CIP پیشنهادی حدود ', 'Suggested CIP around ') + jStr(c.date) + L(' (حدود ', ' (about ') + D(c.days) + L(' روز دیگر، بر اساس روند ', ' days, from the trend of ') + nm[c.by] + ')';
    if (c.kind === 'watch') return L('فعلاً CIP لازم نیست؛ شاخص‌ها را زیر نظر داشته باشید.', 'No CIP needed yet; keep watching the indicators.');
    if (c.kind === 'ok') return L('عملکرد غشا نسبت به مبنا پایدار است؛ CIP لازم نیست.', 'Membrane performance is stable versus baseline; no CIP needed.');
    return L('برای این تحلیل، پارامترهای «عملکرد کارتریج و RO» (فشارها، دبی، دما) را چند روز ثبت کنید.', 'Record the “Cartridge & RO performance” parameters (pressures, flow, temperature) for a few days to enable this.');
  }
  function cartText(h) {
    const a = h.cartAdvice;
    if (a.kind === 'now') return L('اختلاف فشار کارتریج‌ها به آستانه رسیده؛ تعویض کارتریج‌ها توصیه می‌شود.', 'Cartridge ΔP reached the threshold — replace the cartridges.');
    if (a.kind === 'plan') return L('تعویض کارتریج‌ها حدود ', 'Cartridge replacement around ') + jStr(a.date) + L(' (حدود ', ' (about ') + D(a.days) + L(' روز دیگر)', ' days)');
    if (a.kind === 'watch') return L('ΔP کارتریج‌ها در حال افزایش است؛ زیر نظر بگیرید.', 'Cartridge ΔP is rising — watch it.');
    if (a.kind === 'ok') return L('اختلاف فشار کارتریج‌ها پایدار است.', 'Cartridge ΔP is stable.');
    return L('برای پیش‌بینی تعویض کارتریج، «ΔP کارتریج‌ها» را روزانه ثبت کنید.', 'Record cartridge ΔP daily to forecast replacement.');
  }
  function drawHealthMini() {
    const el = document.getElementById('healthMini'); if (!el) return;
    const h = healthData(asOfNow() || todayISO()), t1 = lvTag(h.cip.kind === 'now' ? 'act' : h.cip.kind === 'plan' || h.cip.kind === 'watch' ? 'watch' : h.cip.kind === 'ok' ? 'ok' : 'na'), t2 = lvTag(h.cart.level);
    el.innerHTML = `<div class="card"><div class="panel-title"><div><h3>${L('سلامت ممبران و کارتریج', 'Membrane & cartridge health')}</h3></div><button class="btn btn-sm btn-ghost" id="hmGo">${L('جزئیات و نمودارها', 'Details & charts')}</button></div>
      <div class="alert-list"><div class="alert-item"><span class="tag ${t1[0]}">${t1[1]}</span><b>${L('ممبران RO', 'RO membranes')}</b><span style="color:var(--text-muted)">${esc(cipText(h))}</span></div>
      <div class="alert-item"><span class="tag ${t2[0]}">${t2[1]}</span><b>${L('کارتریج‌ها', 'Cartridges')}</b><span style="color:var(--text-muted)">${esc(cartText(h))}</span></div></div></div>`;
    document.getElementById('hmGo').onclick = () => go('health');
  }

  /* ---------- time replay ---------- */
  function replayRange() { const ds = S.daily.map(r => r.date || r.id).sort(); if (!ds.length) return 0; return Math.min(365, Math.max(0, diffDays(todayISO(), ds[0]))); }
  function drawReplay() {
    const bar = document.getElementById('replayBar'); if (!bar) return;
    const N = replayRange(); if (N < 1) { bar.innerHTML = ''; return; }
    UI.back = Math.min(UI.back, N);
    bar.innerHTML = `<div class="replay"><span class="rp-t">⏪ ${L('بازپخش زمانی', 'Time replay')}</span><button class="btn btn-sm btn-ghost" id="rpPrev" title="${L('یک روز قبل', 'Previous day')}">◀</button><input type="range" id="rpSl" min="0" max="${N}" step="1" value="${N - UI.back}" style="flex:1;min-width:120px"><button class="btn btn-sm btn-ghost" id="rpNext" title="${L('یک روز بعد', 'Next day')}">▶</button><span class="rp-d" id="rpD"></span><button class="btn btn-sm btn-ghost" id="rpLive">↺ ${L('امروز', 'Today')}</button></div>`;
    const sl = document.getElementById('rpSl'), set = (back) => { UI.back = Math.max(0, Math.min(N, back)); sl.value = N - UI.back; refreshInsight(); };
    sl.oninput = () => set(N - Number(sl.value));
    document.getElementById('rpPrev').onclick = () => set(UI.back + 1);
    document.getElementById('rpNext').onclick = () => set(UI.back - 1);
    document.getElementById('rpLive').onclick = () => set(0);
    rpLabel();
  }
  function rpLabel() { const d = document.getElementById('rpD'), pm = document.getElementById('pfdMount'); if (d) d.innerHTML = UI.back ? `<b>${jStr(asOfNow())}</b> · ${D(UI.back)} ${L('روز پیش', 'days ago')}` : `<b>${L('وضعیت فعلی (زنده)', 'Current (live)')}</b>`; const w = document.getElementById('replayBar'); if (w) w.classList.toggle('past', !!UI.back); }
  function refreshInsight() { rpLabel(); drawMainPfd(); drawLive(); drawRoot(); drawHealthMini(); const v = document.getElementById('valsCard'); if (v) v.innerHTML = valsHTML(); }

  function valsHTML() {
    const dm = dailyMap(), asOf = asOfNow(), dates = Object.keys(dm).filter(d => !asOf || d <= asOf).sort(), last = dates[dates.length - 1], rec = last ? dm[last] : null;
    return `<div class="panel-title"><div><h3>${asOf ? L('مقادیر ثبت‌شده تا تاریخ انتخابی', 'Values recorded up to the chosen date') : L('آخرین مقادیر ثبت‌شده', 'Latest recorded values')}</h3><div class="sub">${last ? jStr(last) : ''}</div></div></div>
      ${rec ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr));">${spec.dashParams.map(k => { const p = PBY[k]; const v = (rec.values || {})[k]; return `<div style="border:1px solid var(--border);border-radius:10px;padding:9px 12px;background:var(--panel-2);"><div style="font-size:11px;color:var(--text-muted)">${esc(lab(p))}</div><div style="font-family:var(--mono);font-size:17px;font-weight:800;color:var(--accent-2)">${v == null || v === '' ? '—' : fmtP(p, Number(v))} <small style="font-size:10px;color:var(--text-dim);font-weight:500">${esc(unitOf(p))}</small></div></div>`; }).join('')}</div>` : `<div class="empty"><h4>${L('هنوز داده‌ای ثبت نشده است', 'No data recorded yet')}</h4></div>`}`;
  }


  /* =====================================================================
     v9 — live PFD board: equipment cards, RO trains, KPIs, stream table
     (everything is read from the daily records already entered; nothing is invented)
     ===================================================================== */
  function prevBefore(k, date) {
    const rows = [...S.daily].sort((a, b) => (b.date || b.id).localeCompare(a.date || a.id));
    for (const r of rows) { const d = r.date || r.id; if (d >= date) continue; const v = (r.values || {})[k]; if (v !== null && v !== undefined && v !== '' && !isNaN(Number(v))) return Number(v); }
    return null;
  }
  function pv(k) {            // { v, date, prev, ser, st, p }
    const asOf = asOfNow(), end = asOf || todayISO(), l = latestAt(k, asOf); if (!l) return null;
    return { k, v: l.v, date: l.date, prev: prevBefore(k, l.date), ser: series7(k, end), st: HL.status(l.v, limOf(k)), p: PBY[k] };
  }
  const nv = (k) => { const x = pv(k); return x ? x.v : null; };
  const avgOf = (arr) => { const a = arr.filter(x => x != null && isFinite(x)); return a.length ? a.reduce((p, c) => p + c, 0) / a.length : null; };
  const sumOf = (arr) => { const a = arr.filter(x => x != null && isFinite(x)); return a.length ? a.reduce((p, c) => p + c, 0) : null; };
  const f1 = (v, d) => v == null ? '—' : D(Number(v).toLocaleString('en-US', { maximumFractionDigits: d == null ? 1 : d }).replace(/,/g, isFa() ? '٬' : ','));
  const worstOf = (sts) => HL.worst(sts.filter(Boolean));
  const dlt = (x, d) => { if (!x || x.prev == null) return ''; const dv = x.v - x.prev; if (Math.abs(dv) < Math.pow(10, -(d == null ? 1 : d)) / 2) return '＝'; return (dv > 0 ? '▲ ' : '▼ ') + f1(Math.abs(dv), d == null ? 1 : d); };
  const V_PF = 0.88, V_VOLT = 400;                       /* assumptions for approximate motor power (shown to the user) */
  function boardData() {
    const B = { tr: {}, kpi: {} };
    const rec = [], rej = [], dp = [], pq = [], hpk = [];
    const cT = nv('cTds');
    for (let i = 1; i <= 5; i++) {
      const hpA = pv('hpA' + i), hpP = pv('hpP' + i), fP = pv('m' + i + 'FeedP') || null, cP = pv('m' + i + 'ConcP') || null, q = pv('m' + i + 'PermQ'), r = pv('m' + i + 'Rec'), tds = pv('m' + i + 'Tds');
      const rj = (cT > 0 && tds) ? (cT - tds.v) / cT * 100 : null;
      const dP = (fP && cP) ? fP.v - cP.v : null;
      const kw = hpA ? Math.sqrt(3) * V_VOLT * hpA.v * V_PF / 1000 : null;
      B.tr[i] = { hpA, hpP, fP, cP, q, r, tds, rj, dP, kw, st: worstOf([hpA && hpA.st, hpP && hpP.st, fP && fP.st, cP && cP.st, q && q.st, r && r.st, tds && tds.st]) };
      rec.push(r && r.v); rej.push(rj); dp.push(dP); pq.push(q && q.v); hpk.push(kw);
    }
    const fd = [1, 2].map(i => ({ a: pv('fdA' + i), p: pv('fdP' + i) }));
    const fdKw = sumOf(fd.map(x => x.a ? Math.sqrt(3) * V_VOLT * x.a.v * V_PF / 1000 : null));
    const Qp = sumOf(pq), recAvg = avgOf(rec) != null ? avgOf(rec) : nv('rec');
    const Qf = (Qp != null && recAvg > 0) ? Qp / (recAvg / 100) : null, Qb = (Qf != null && Qp != null) ? Qf - Qp : null;
    const mT = nv('mTds'), brineT = (Qf != null && Qb > 0 && cT != null && mT != null) ? (cT * Qf - mT * Qp) / Qb : null;
    const kwHP = sumOf(hpk);
    B.k = { Qp, Qf, Qb, recAvg, rejAvg: avgOf(rej) != null ? avgOf(rej) : (cT > 0 && mT != null ? (cT - mT) / cT * 100 : null), dpAvg: avgOf(dp), kwHP, fdKw, brineT,
      sec: (Qp > 0 && kwHP != null) ? (kwHP + (fdKw || 0)) / Qp : null,
      hpP: avgOf([1, 2, 3, 4, 5].map(i => nv('hpP' + i))), fdP: avgOf(fd.map(x => x.p && x.p.v)), concP: avgOf([1, 2, 3, 4, 5].map(i => nv('m' + i + 'ConcP'))), temp: nv('roTemp'), perm30: null };
    const end = asOfNow() || todayISO(), now = sumOf([1, 2, 3, 4, 5].map(i => nv('m' + i + 'PermQ')));
    const old = sumOf([1, 2, 3, 4, 5].map(i => { const l = latestAt('m' + i + 'PermQ', addDays(end, -30)); return l ? l.v : null; }));
    B.k.perm30 = (now != null && old > 0) ? (now - old) / old * 100 : null;
    B.fd = fd; return B;
  }
  /* strings for the pills drawn on the PFD */
  function pfdOverlay(B) {
    const tr = {}, hasTime = (x) => x ? ' — ' + jStr(x.date) : '';
    for (let i = 1; i <= 5; i++) {
      const t = B.tr[i], hp = (t.hpP || t.hpA) ? ((t.hpP ? f1(t.hpP.v, 0) + ' bar' : '') + (t.hpP && t.hpA ? ' · ' : '') + (t.hpA ? f1(t.hpA.v, 0) + ' A' : '')) : '';
      const ro = (t.fP || t.q || t.r) ? [t.fP ? f1(t.fP.v, 1) + ' bar' : null, t.q ? f1(t.q.v, 0) + ' m³/h' : null, t.r ? f1(t.r.v, 1) + '%' : null].filter(Boolean).join(' · ') : '';
      tr[i] = { hp: hp ? hp : '', ro, hpSt: worstOf([t.hpA && t.hpA.st, t.hpP && t.hpP.st]) || 'none', roSt: worstOf([t.fP && t.fP.st, t.q && t.q.st, t.r && t.r.st, t.tds && t.tds.st]) || 'none', tip: 'RO-70' + i + hasTime(t.q || t.r || t.fP) };
    }
    const tk = {}, raw = pv('tkRaw'), pr = pv('tkProd'), tt = pv('roTemp'), mT = pv('mTds'), oP = pv('oPh');
    if (raw || tt) tk.raw = { t: [raw ? f1(raw.v, 0) + ' m³' : null, tt ? f1(tt.v, 1) + ' °C' : null].filter(Boolean).join(' · '), st: worstOf([raw && raw.st, tt && tt.st]) || 'none', tip: 'T-301' };
    if (pr || oP) tk.prod = { t: [pr ? f1(pr.v, 0) + ' m³' : null, oP ? 'pH ' + f1(oP.v, 1) : null].filter(Boolean).join(' · '), st: worstOf([pr && pr.st, oP && oP.st]) || 'none', tip: 'T-901' };
    return { tr, tk };
  }
  const spk = (x, w, h) => { if (!x || !x.ser || x.ser.filter(v => v != null).length < 2) return ''; const sp = HL.spark(x.ser, w || 90, h || 16); return sp && sp.d ? `<svg width="${w || 90}" height="${h || 16}" viewBox="0 0 ${w || 90} ${h || 16}" style="display:block"><path d="${sp.d}" fill="none" stroke="var(--mc,#1565c0)" stroke-width="1.6"/></svg>` : ''; };
  function boardHTML(B) {
    const k = B.k, C = SCOLR;
    const row = (label, x, d, unit) => x ? `<div class="bd-r"><span>${esc(label)}</span><b dir="ltr">${f1(x.v, d)} ${unit || ''}</b><i class="${x.st}">${dlt(x, d)}</i></div>` : `<div class="bd-r"><span>${esc(label)}</span><b>—</b><i></i></div>`;
    const rowv = (label, v, d, unit) => `<div class="bd-r"><span>${esc(label)}</span><b dir="ltr">${v == null ? '—' : f1(v, d) + ' ' + (unit || '')}</b><i></i></div>`;
    const card = (tag, title, rows, xs, stage) => { const st = worstOf(xs.map(x => x && x.st)) || 'none', main = xs.find(x => x && x.ser && x.ser.filter(v => v != null).length > 1); return `<div class="bd-c hot" data-stage="${stage}" style="border-top:4px solid ${C[st] || C.none}"><div class="bd-h"><b>${esc(title)}</b><span>${esc(tag)}</span></div>${rows}${main ? `<div class="bd-s">${spk(main, 150, 18)}</div>` : ''}</div>`; };
    const cfg = plantCfg(), act = cfg.wells.filter(Boolean).length;
    const cards = [
      card('P-101', L('چاه‌ها', 'Wells'), rowv(L('چاه فعال', 'Active wells'), act, 0, '/ 11') + row(L('TDS آب خام', 'Raw TDS'), pv('rTds'), 0, 'ppm') + row('EC', pv('rEc'), 0, 'µS/cm'), [pv('rTds'), pv('rEc')], 'wells'),
      card('F-201…206', L('فیلترهای شنی', 'Sand filters'), row(L('NTU ورودی', 'NTU in'), pv('rNtu'), 2, 'NTU') + row(L('NTU خروجی', 'NTU out'), pv('fNtu'), 2, 'NTU') + row(L('سختی', 'Hardness'), pv('fTh'), 0, 'ppm'), [pv('rNtu'), pv('fNtu')], 'filt'),
      card('T-301', L('مخزن آب خام', 'Raw tank'), row(L('تراز', 'Level'), pv('tkRaw'), 0, 'm³') + row(L('دما', 'Temp'), pv('roTemp'), 1, '°C') + row('pH', pv('fPh'), 2, ''), [pv('tkRaw'), pv('roTemp'), pv('fPh')], 'rawtank'),
      card('P-401 A/B', L('پمپ‌های خوراک', 'Feed pumps'), row(L('جریان A', 'Current A'), pv('fdA1'), 0, 'A') + row(L('جریان B', 'Current B'), pv('fdA2'), 0, 'A') + row(L('فشار تخلیه', 'Discharge'), pv('fdP1') || pv('fdP2'), 2, 'bar'), [pv('fdA1'), pv('fdA2'), pv('fdP1'), pv('fdP2')], 'feedp'),
      card('TK-110…150', L('تزریق مواد', 'Chemical dosing'), row(L('ضدرسوب', 'Antiscalant'), pv('asDose'), 1, 'mg/L') + row('SMBS', pv('smbsDose'), 1, 'mg/L') + row(L('کلر اولیه', 'Chlorine'), pv('clDose'), 1, 'mg/L'), [pv('asDose'), pv('smbsDose'), pv('clDose')], 'acid'),
      card('CF-501…505', L('کارتریج فیلترها', 'Cartridge filters'), row('ΔP', pv('cartDp'), 2, 'bar') + row('SDI', pv('sdi'), 1, '') + row('NTU', pv('cNtu'), 2, 'NTU'), [pv('cartDp'), pv('sdi'), pv('cNtu')], 'cart'),
      card('T-901', L('مخزن آب تولیدی', 'Product tank'), row(L('تراز', 'Level'), pv('tkProd'), 0, 'm³') + row(L('تولید روزانه', 'Daily output'), pv('prod'), 0, 'm³') + row('pH', pv('oPh'), 2, ''), [pv('tkProd'), pv('prod'), pv('oPh')], 'prodtank'),
      card('P-1001…1003', L('خروجی کارخانه', 'Plant output'), row('TDS', pv('oTds'), 0, 'ppm') + row(L('کلر آزاد', 'Free Cl'), pv('oCl'), 2, 'ppm') + row('NTU', pv('oNtu'), 2, 'NTU'), [pv('oTds'), pv('oCl'), pv('oNtu')], 'dist')
    ].join('');
    const trs = [1, 2, 3, 4, 5].map(i => { const t = B.tr[i]; const c = (x, d) => x ? `<td dir="ltr" class="${x.st}">${f1(x.v, d)}</td>` : '<td>—</td>'; const cv = (v, d) => v == null ? '<td>—</td>' : `<td dir="ltr">${f1(v, d)}</td>`;
      return `<tr class="hot" data-stage="ro" data-focus="r${i}"><td><b>RO-70${i}</b><div style="font-size:10px;color:var(--text-dim)">P-60${i}</div></td><td style="border-inline-start:4px solid ${C[t.st] || C.none}"></td>${c(t.hpA, 0)}${c(t.hpP, 1)}${c(t.fP, 1)}${c(t.cP, 1)}${cv(t.dP, 1)}${c(t.q, 1)}${c(t.r, 1)}${c(t.tds, 0)}${cv(t.rj, 2)}</tr>`; }).join('');
    const kc = (lab, v, sub, st) => `<div class="bd-k" style="border-inline-start:5px solid ${C[st] || C.ok}"><span>${esc(lab)}</span><b dir="ltr">${v}</b><small>${esc(sub || '')}</small></div>`;
    const rl = limOf('rec'), kpis = [
      kc(L('ریکاوری کل', 'Total recovery'), k.recAvg == null ? '—' : f1(k.recAvg, 1) + ' %', L('طراحی ۴۰ تا ۴۵٪', 'design 40–45 %'), HL.status(k.recAvg, rl) === 'none' ? 'ok' : HL.status(k.recAvg, rl)),
      kc(L('دفع نمک', 'Salt rejection'), k.rejAvg == null ? '—' : f1(k.rejAvg, 2) + ' %', L('TDS نقطه ۴ ← ۵', 'TDS point 4 → 5'), 'ok'),
      kc(L('دبی پرمیت (مجموع)', 'Permeate flow (total)'), k.Qp == null ? '—' : f1(k.Qp, 0) + ' m³/h', k.perm30 == null ? L('روند ۳۰ روز: داده کافی نیست', '30-day trend: not enough data') : L('نسبت به ۳۰ روز پیش ', 'vs 30 days ago ') + (k.perm30 > 0 ? '▲ ' : '▼ ') + f1(Math.abs(k.perm30), 1) + '%', k.perm30 != null && k.perm30 < -5 ? 'warn' : 'ok'),
      kc(L('ΔP غشاها (متوسط)', 'Membrane ΔP (avg)'), k.dpAvg == null ? '—' : f1(k.dpAvg, 2) + ' bar', L('فشار خوراک − کنسانتره', 'feed − concentrate'), k.dpAvg != null && k.dpAvg > 3 ? 'warn' : 'ok'),
      kc(L('مصرف انرژی ویژه (تقریبی)', 'Specific energy (approx.)'), k.sec == null ? '—' : f1(k.sec, 2) + ' kWh/m³', L('از جریان موتور، ۴۰۰ ولت، cosφ=۰٫۸۸؛ بدون کسر پلتون', 'from motor current, 400 V, pf 0.88; Pelton not deducted'), 'ok'),
      kc(L('فشار پمپ فشار قوی (متوسط)', 'HP discharge (avg)'), k.hpP == null ? '—' : f1(k.hpP, 1) + ' bar', k.concP == null ? '' : L('کنسانتره ', 'concentrate ') + f1(k.concP, 1) + ' bar', 'ok')].join('');
    const sr = (no, fa, en, q, p, t, tem, x) => `<tr><td><span class="bd-sn">${no}</span></td><td>${esc(isFa() ? fa : en)}</td><td dir="ltr">${q == null ? '—' : (q.est ? '≈ ' : '') + f1(q.v, 0)}</td><td dir="ltr">${p == null ? '—' : f1(p, 1)}</td><td dir="ltr" class="${x ? x.st : ''}">${t == null ? '—' : f1(t, 0)}</td><td dir="ltr">${tem == null ? '—' : f1(tem, 1)}</td><td dir="ltr">${x ? dlt(x, 0) : ''}</td></tr>`;
    const est = (v) => v == null ? null : { v, est: true };
    const T0 = k.temp, streams = [
      sr('1', 'آب خام چاه‌ها (نقطه ۱)', 'Raw well water (point 1)', null, null, nv('rTds'), T0, pv('rTds')),
      sr('2', 'پس از فیلتراسیون و اسید (نقطه ۲)', 'After filtration & acid (point 2)', null, null, nv('fTds'), T0, pv('fTds')),
      sr('3', 'پس از SMBS (نقطه ۳)', 'After SMBS (point 3)', null, k.fdP, nv('sTds'), T0, pv('sTds')),
      sr('4', 'خوراک RO پس از کارتریج (نقطه ۴)', 'RO feed after cartridges (point 4)', est(k.Qf), k.fdP != null && nv('cartDp') != null ? k.fdP - nv('cartDp') : k.fdP, nv('cTds'), T0, pv('cTds')),
      sr('HP', 'خروجی پمپ‌های فشار قوی', 'HP pump discharge', est(k.Qf), k.hpP, nv('cTds'), T0, null),
      sr('5', 'پرمیت کل (نقطه ۵)', 'Total permeate (point 5)', k.Qp == null ? null : { v: k.Qp }, null, nv('mTds'), T0, pv('mTds')),
      sr('B', 'برین (کنسانتره)', 'Brine (concentrate)', est(k.Qb), k.concP, k.brineT, T0, null),
      sr('6', 'خروجی کارخانه (نقطه ۶)', 'Plant output (point 6)', pv('prod') ? est(pv('prod').v / 24) : null, null, nv('oTds'), null, pv('oTds'))].join('');
    const H = (a, b) => `<th>${esc(isFa() ? a : b)}</th>`;
    return `<style>.bd-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:10px}.bd-c{background:var(--panel-2);border:1px solid var(--border);border-radius:12px;padding:9px 12px;cursor:pointer}.bd-h{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px}.bd-h b{font-size:13.5px}.bd-h span{font-size:10.5px;color:var(--text-dim);direction:ltr}
      .bd-r{display:flex;align-items:center;gap:8px;font-size:12px;line-height:1.75}.bd-r span{color:var(--text-muted);flex:1}.bd-r b{font-weight:700}.bd-r i{font-style:normal;font-size:10.5px;min-width:46px;text-align:end;color:var(--text-dim)}.bd-r i.bad{color:#d43439}.bd-r i.warn{color:#c47a00}.bd-s{margin-top:3px}
      .bd-tb{width:100%;border-collapse:collapse;font-size:12.5px}.bd-tb th{font-size:11px;color:var(--text-muted);font-weight:700;padding:6px 7px;text-align:center;border-bottom:2px solid var(--border);white-space:nowrap}.bd-tb td{padding:6px 7px;text-align:center;border-bottom:1px solid var(--border)}.bd-tb td:first-child{text-align:start}.bd-tb td.bad{color:#d43439;font-weight:700}.bd-tb td.warn{color:#c47a00;font-weight:700}.bd-tb tr.hot{cursor:pointer}
      .bd-kg{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}.bd-k{background:var(--panel-2);border:1px solid var(--border);border-radius:11px;padding:9px 12px;display:flex;flex-direction:column;gap:2px}.bd-k span{font-size:11.5px;color:var(--text-muted)}.bd-k b{font-size:19px}.bd-k small{font-size:10.5px;color:var(--text-dim)}.bd-sn{display:inline-block;min-width:26px;padding:1px 6px;border:1.5px solid var(--text);border-radius:8px;font-size:11px;font-weight:700;direction:ltr}.bd-w{overflow:auto}</style>
      <div class="card" style="padding:12px;margin-top:12px"><div style="font-weight:800;font-size:14px;margin-bottom:8px">${L('شاخص‌های محاسبه‌ای RO', 'Calculated RO indicators')}</div><div class="bd-kg">${kpis}</div></div>
      <div class="card" style="padding:12px;margin-top:12px"><div style="font-weight:800;font-size:14px;margin-bottom:8px">${L('وضعیت زندهٔ تجهیزات — آخرین ثبت‌ها', 'Live equipment status — latest records')}</div><div class="bd-g">${cards}</div></div>
      <div class="card" style="padding:12px;margin-top:12px"><div style="font-weight:800;font-size:14px;margin-bottom:8px">${L('خط‌های RO و پمپ‌های فشار قوی', 'RO trains & HP pumps')}</div><div class="bd-w"><table class="bd-tb"><thead><tr>${H('خط', 'Train')}<th></th>${H('جریان پمپ (A)', 'Pump A')}${H('فشار پمپ (bar)', 'Pump bar')}${H('فشار خوراک RO', 'RO feed bar')}${H('فشار کنسانتره', 'Conc. bar')}${H('ΔP غشا', 'ΔP')}${H('دبی پرمیت m³/h', 'Permeate m³/h')}${H('ریکاوری %', 'Rec. %')}${H('TDS پرمیت', 'Perm. TDS')}${H('دفع نمک %', 'Rejection %')}</tr></thead><tbody>${trs}</tbody></table></div></div>
      <div class="card" style="padding:12px;margin-top:12px"><div style="font-weight:800;font-size:14px;margin-bottom:2px">${L('جدول جریان‌ها (Stream Table)', 'Stream table')}</div><div style="font-size:11px;color:var(--text-dim);margin-bottom:8px">${L('مقادیر ثبت‌شده؛ ردیف‌های دارای ≈ از موازنهٔ جرم و ریکاوری محاسبه شده‌اند (دبی خوراک = دبی پرمیت ÷ ریکاوری). دبی خروجی کارخانه = تولید روزانه ÷ ۲۴.', 'Recorded values; rows marked ≈ come from mass balance (feed = permeate ÷ recovery). Plant output flow = daily production ÷ 24.')}</div><div class="bd-w"><table class="bd-tb"><thead><tr>${H('جریان', 'No.')}${H('شرح', 'Description')}${H('دبی m³/h', 'Flow m³/h')}${H('فشار bar', 'Pressure bar')}${H('TDS ppm', 'TDS ppm')}${H('دما °C', 'Temp °C')}${H('تغییر نسبت به ثبت قبلی', 'Change vs previous')}</tr></thead><tbody>${streams}</tbody></table></div></div>`;
  }
  function drawBoard() {
    const el = document.getElementById('boardPanel'); if (!el) return;
    try { const B = boardData(); el.innerHTML = boardHTML(B); el.querySelectorAll('[data-stage]').forEach(x => x.onclick = () => openStage(x.dataset.stage, x.dataset.focus || '')); } catch (e) { console.warn('board', e); el.innerHTML = ''; }
  }

  function drawMainPfd() {
    const m = document.getElementById('pfdMount'); if (!m) return;
    const asOf = asOfNow(), v = {}; ['tkRaw', 'tkProd', 'rec'].forEach(k => { const l = latestAt(k, asOf); if (l) v[k] = l.v; });
    const sim = UI.sim, eh = eqHealth(asOf), lv = livePoints(), live = {}, ov = (() => { try { return pfdOverlay(boardData()); } catch (e) { console.warn('overlay', e); return {}; } })(); for (let n = 1; n <= 6; n++) live[n] = { status: lv[n].status, text: D(lv[n].text), spark: lv[n].spark, tip: lv[n].tip };
    SP.renderMain(m, { fa: isFa(), cfg: plantCfg(), openValve: (id) => specModal(window.SWRO_SPEC && SWRO_SPEC.forValve(id)), openPipe: (k) => specModal(window.SWRO_SPEC && SWRO_SPEC.forPipe(k)), bad: badStages(asOf), v, sim, live, tr: ov.tr, tk: ov.tk, eq: eh.el, eqStage: eh.stage, open: (id, f) => openStage(id, f), openEl,
      toggle: (id) => { if (sim.off.has(id)) sim.off.delete(id); else sim.off.add(id); drawMainPfd(); },
      hint: () => toast(L('برای باز/بسته کردن شیرها و خارج‌کردن تجهیز، «حالت شبیه‌سازی» را روشن کنید', 'Turn on simulation mode to open / close valves and take equipment out of service')) });
    drawSim(); drawBoard();
  }
  function drawSim() {
    const bar = document.getElementById('simBar'), pn = document.getElementById('simPanel'); if (!bar) return;
    const sim = UI.sim;
    bar.innerHTML = `<div class="toolbar" style="margin:0 0 10px"><button class="btn ${sim.on ? 'btn-primary' : 'btn-ghost'}" id="simTg">${sim.on ? '⏻ ' + L('حالت شبیه‌سازی روشن است', 'Simulation mode ON') : '⏻ ' + L('شبیه‌سازی خروج از مدار', 'Out-of-service simulation')}</button>
      ${isAdminR() ? `<button class="btn btn-ghost" id="cfgBtn">⚙ ${L('تنظیمات کارخانه (چاه‌ها، آهک، CO₂)', 'Plant settings (wells, lime, CO₂)')}</button>` : ''}
      ${sim.off.size ? `<button class="btn btn-ghost" id="simRs">↺ ${L('همه را در مدار بگذار', 'Put everything back in service')}</button>` : ''}
      <span style="font-size:12px;color:var(--text-muted)">${sim.on ? L('روی شیر (دو مثلث سبز/قرمز) یا هر تجهیز بزنید تا از مدار خارج/وارد شود. فقط شبیه‌سازی است و روی کارخانه یا داده‌ها اثری ندارد.', 'Tap a valve (green / red bow-tie) or any unit to take it out / put it in. Simulation only — nothing is sent to the plant or saved.') : L('شیرهای قطع و وصل روی PFD رسم شده‌اند؛ برای دیدن اثر بستن شیر یا خروج تجهیز بر پارامترهای بعدی، این حالت را روشن کنید.', 'Isolation valves are drawn on the PFD; switch this mode on to see how closing a valve or removing a unit affects downstream parameters.')}</span></div>`;
    const cb = document.getElementById('cfgBtn'); if (cb) cb.onclick = plantSettings;
    document.getElementById('simTg').onclick = () => { sim.on = !sim.on; drawMainPfd(); };
    const rs = document.getElementById('simRs'); if (rs) rs.onclick = () => { sim.off.clear(); drawMainPfd(); };
    if (sim.on || sim.off.size) {
      const res = SP.simulate(sim.off, simLatest, plantCfg());
      pn.innerHTML = SP.simPanel(res, { fa: isFa(), name: (k) => PBY[k] ? lab(PBY[k]) : k, valOf: simLatest, prodBase: simLatest('prod') });
    } else pn.innerHTML = '';
  }
  /* ---------- presentation mode: full screen + landscape + screen kept on (TV / monitor via cast, HDMI/USB-C, DeX) ----------
     Browsers require a user tap for full screen / orientation lock, so this is one button, not automatic. */
  let wakeLock = null;
  const isPres = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function presLabel() { const b = document.querySelector('#presBtn .pres-lbl'); if (b) b.textContent = isPres() ? L('خروج از نمایش', 'Exit display') : L('حالت نمایش', 'Display mode'); document.body.classList.toggle('present', isPres()); }
  async function presToggle() {
    try {
      if (isPres()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); try { screen.orientation.unlock(); } catch (e) {} if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } return; }
      const el = document.documentElement; await (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      try { await screen.orientation.lock('landscape'); } catch (e) { /* desktop / unsupported: ignore */ }
      try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
    } catch (e) { toast(L('مرورگر تمام‌صفحه را اجازه نداد. از منوی مرورگر «Add to Home screen / نصب برنامه» را بزنید.', 'Full screen was blocked by the browser.')); }
    presLabel();
  }
  function presentInit() {
    const b = document.getElementById('presBtn'); if (!b) return; b.onclick = presToggle; presLabel();
    if (!window.__presBound) { window.__presBound = 1; ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, presLabel)); document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && isPres() && !wakeLock) { try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {} } }); }
  }
  /* ---------- specification modal (equipment / valve / pipe) from the contractor catalog ---------- */
  const specRows = (rows) => `<table style="width:100%;border-collapse:collapse;font-size:13px">${rows.map(r => `<tr><td style="padding:6px 8px;border-bottom:1px solid var(--border);color:var(--text-muted);width:38%;vertical-align:top">${esc(isFa() ? r[0] : r[1])}</td><td style="padding:6px 8px;border-bottom:1px solid var(--border);font-weight:600;direction:ltr;text-align:${isFa() ? 'right' : 'left'};unicode-bidi:plaintext">${esc(r[2])}</td></tr>`).join('')}</table>`;
  function specModal(sp, extraHtml) {
    if (!sp) { toast(L('مشخصاتی برای این بخش ثبت نشده است', 'No specification recorded for this part')); return; }
    const html = (extraHtml || '') + specRows(sp.rows) + (sp.note ? `<div class="notice" style="margin:10px 0 0">ℹ️ <div>${esc(isFa() ? sp.note[0] : sp.note[1])}</div></div>` : '') +
      `<div style="font-size:11px;color:var(--text-dim);margin-top:8px">${L('منبع: پیوست ۱ پیمانکار — ', 'Source: contractor Appendix 1 — ')}${esc(sp.src || '')}${L(' · هر مقدار «در سند ذکر نشده» یعنی پیمانکار آن را ننوشته است.', ' · “Not stated in the document” = the contractor did not give it.')}</div>`;
    modal(isFa() ? sp.fa : sp.en, html, null);
  }
  function plantSettings() {
    if (!isAdminR()) return; const c = plantCfg();
    const chk = (id, label, on) => `<label style="display:flex;align-items:center;gap:8px;padding:5px 0;font-size:14px;cursor:pointer"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
    const html = `<div class="notice" style="margin:0 0 10px">ℹ️ <div>${L('واحدهای غیرفعال روی PFD کم‌رنگ می‌شوند و در شبیه‌ساز حساب نمی‌شوند. هر زمان خواستید همین‌جا فعالشان کنید.', 'Inactive units are greyed on the PFD and ignored by the simulator. Activate them here whenever needed.')}</div></div>
      <b>${L('چاه‌ها', 'Wells')}</b><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:2px 10px">${c.wells.map((on, i) => chk('pc_w' + (i + 1), L('چاه ', 'Well ') + D(i + 1), on)).join('')}</div>
      <b style="display:block;margin-top:10px">${L('تزریق‌های رزرو کنار مخزن آب تولیدی', 'Reserve dosing beside the product tank')}</b>${chk('pc_lime', L('تزریق پودر آهک', 'Lime-powder dosing'), c.lime)}${chk('pc_co2', L('مخزن CO₂', 'CO₂ tank'), c.co2)}`;
    modal(L('تنظیمات کارخانه', 'Plant settings'), html, async (m) => {
      const out = { wells: c.wells.map((_, i) => !!m.querySelector('#pc_w' + (i + 1)).checked), lime: !!m.querySelector('#pc_lime').checked, co2: !!m.querySelector('#pc_co2').checked };
      await quick(setDoc(doc(db, 'settings', 'alerts'), { dsPlant: out, updatedAt: new Date().toISOString() }, { merge: true }));
      S.alerts = Object.assign({}, S.alerts, { dsPlant: out });
      logAct(L('تنظیمات کارخانه', 'Plant settings'), out.wells.filter(Boolean).length + ' wells'); toast(L('ذخیره شد', 'Saved')); renderCurrent();
    });
  }
  /* ---------- click on a unit of the PFD: status + quick actions ---------- */
  function openEl(elId, stage, focus) {
    const info = SP.elInfo(elId); if (!info) { openStage(stage, focus); return; }
    const asOf = null, eqs = S.equipment.filter(e => e.pfdEl === elId), adm = isAdminR();
    const eqLine = (e) => {
      const cms = S.cm.filter(x => x.equipmentId === e.id && cmOpenAt(x, asOf)), pms = S.pm.filter(p => p.equipmentId === e.id).map(p => ({ p, s: pmStat(p) })).filter(x => x.s.k !== 'ok');
      return `<div class="alert-item" style="align-items:flex-start;flex-wrap:wrap"><span class="tag tag-blue">${esc(catLab(e.category))}</span><b>${esc(e.name)}</b>${cms.map(x => `<span class="tag tag-amber">${L('تعمیر باز: ', 'Open repair: ')}${esc((x.issue || '').slice(0, 40))}</span>`).join('')}${pms.map(({ p, s }) => `<span class="tag ${s.k === 'overdue' ? 'tag-red' : 'tag-amber'}">${s.k === 'overdue' ? L('بازدید معوق: ', 'Overdue: ') : L('نزدیک موعد: ', 'Due soon: ')}${esc(p.title)}</span>`).join('')}${!cms.length && !pms.length ? `<span class="tag tag-green">${L('بدون مورد باز', 'nothing open')}</span>` : ''}</div>`;
    };
    const spc = window.SWRO_SPEC && SWRO_SPEC.forElement(elId), cfgp = plantCfg(), wm = /^well(\d+)$/.exec(elId), inact = (wm && !cfgp.wells[+wm[1] - 1]) || (elId === 'limep' && !cfgp.lime) || (elId === 'co2' && !cfgp.co2);
    const html = (inact ? `<div class="notice" style="margin:0 0 8px">⏸ <div>${L('این واحد فعلاً غیرفعال/رزرو است.', 'This unit is currently inactive / reserve.')}${adm ? L(' از «تنظیمات کارخانه» فعالش کنید.', ' Activate it in Plant settings.') : ''}</div></div>` : '') + `<div style="font-size:13px;color:var(--text-muted);margin-bottom:8px">${esc(L('مرحله: ', 'Stage: ') + (isFa() ? SP.STAGES[info.stage].fa : SP.STAGES[info.stage].en))}</div>
      ${eqs.length ? `<div class="alert-list">${eqs.map(eqLine).join('')}</div>` : `<div class="notice" style="margin:0">ℹ️ <div>${L('هنوز تجهیزی به این واحد وصل نشده است. در صفحه «تجهیزات» گزینه «واحد روی PFD» را انتخاب کنید تا وضعیت سلامت آن روی PFD دیده شود.', 'No equipment is linked to this unit yet. Pick “PFD unit” in the equipment form so its health shows on the PFD.')}</div></div>`}
      ${eqs.length > 1 ? `<div style="margin-top:10px">${fSel('o_eq', L('تجهیز مورد نظر', 'Equipment'), eqs.map(e => ({ v: e.id, l: e.name })), eqs[0].id)}</div>` : ''}
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px"><button class="btn btn-primary" id="oStage">${L('باز کردن مرحله و پارامترها', 'Open stage & parameters')}</button>
      ${adm ? (eqs.length ? `<button class="btn btn-ghost" id="oCm">🔧 ${L('ثبت خرابی / تعمیر', 'Log failure / repair')}</button><button class="btn btn-ghost" id="oWo">📋 ${L('صدور دستورکار', 'New work order')}</button>` : `<button class="btn btn-ghost" id="oAdd">＋ ${L('افزودن تجهیز برای این واحد', 'Add equipment for this unit')}</button>`) : `<span style="font-size:12px;color:var(--text-dim);align-self:center">${L('ثبت خرابی و دستورکار فقط برای مدیر فعال است.', 'Failures and work orders can be created by the administrator only.')}</span>`}</div>`;
    modal(isFa() ? info.fa : info.en, html + (spc ? `<div style="margin-top:14px;font-weight:700;font-size:13px">${L('مشخصات فنی (سند پیمانکار)', 'Technical data (contractor document)')}</div>` + specRows(spc.rows) + (spc.note ? `<div class="notice" style="margin:10px 0 0">ℹ️ <div>${esc(isFa() ? spc.note[0] : spc.note[1])}</div></div>` : '') + `<div style="font-size:11px;color:var(--text-dim);margin-top:6px">${L('منبع: پیوست ۱ — ', 'Source: Appendix 1 — ')}${esc(spc.src || '')}</div>` : ''), null);
    const m = document.querySelector('.modal'), pick = () => (m.querySelector('#o_eq') ? m.querySelector('#o_eq').value : (eqs[0] && eqs[0].id));
    m.querySelector('#oStage').onclick = () => { document.getElementById('overlay').classList.remove('active'); openStage(stage, focus); };
    const bc = m.querySelector('#oCm'); if (bc) bc.onclick = () => cmForm(null, { equipmentId: pick(), issue: (isFa() ? info.fa : info.en) + ': ' });
    const bw = m.querySelector('#oWo'); if (bw) bw.onclick = () => woForm(null, { equipmentId: pick(), type: 'corrective', description: (isFa() ? info.fa : info.en) + ': ' });
    const ba = m.querySelector('#oAdd'); if (ba) ba.onclick = () => equipForm(null, { stage: info.stage, pfdEl: elId, name: isFa() ? info.fa : info.en });
  }

  /* =====================================================================
     RO MEMBRANE & CARTRIDGE HEALTH page
     ===================================================================== */
  function healthSettings() {
    const c = hcfg(), th = Object.assign({}, HL.TH_DEF, c.th || {});
    const sel = (id, v) => fSel('hs_' + id, L('تاریخ ', 'Date ') + '', [{ v: 'keep', l: v ? L('بدون تغییر (', 'Keep (') + jStr(v) + ')' : L('تعریف نشده', 'Not set') }, { v: 'set', l: L('ثبت / تغییر با تاریخ زیر', 'Set to the date below') }, { v: 'clear', l: L('پاک کردن', 'Clear') }], 'keep');
    const html = `<div class="notice" style="margin:0 0 10px">ℹ️ <div>${L('«تاریخ مبنا» روزی است که ممبران تمیز/نو یا بعد از CIP بوده؛ شاخص‌ها نسبت به ۵ ثبت اول بعد از آن تاریخ سنجیده می‌شوند. اگر تعریف نشود، ۵ ثبت اول تاریخچه مبنا می‌شود.', 'The baseline date is a day when the membranes were clean (new or just after CIP); indicators are compared with the first 5 entries after it. If unset, the first 5 entries in history are used.')}</div></div>
      <b>${L('تاریخ مبنا', 'Baseline date')}</b>${sel('base', c.baselineDate)}<b>${L('آخرین CIP', 'Last CIP')}</b>${sel('cip', c.lastCip)}<b>${L('آخرین تعویض کارتریج', 'Last cartridge change')}</b>${sel('cart', c.lastCart)}
      ${dateField('hs_date', L('تاریخ برای گزینه‌های «ثبت / تغییر» (شمسی)', 'Date for the “Set” choices (Jalali)'), todayISO())}
      <div class="notice" style="margin:10px 0">⚠️ <div>${L('آستانه‌های زیر پیش‌فرضِ راهنمای عمومی سازندگان غشا هستند (نه حد مجاز کارخانه‌ی شما). با دستورالعمل سازنده‌ی ممبران خود هماهنگ کنید.', 'Thresholds below are general membrane-manufacturer guidance defaults, not your plant limits. Align them with your membrane manufacturer’s manual.')}</div></div>
      <div class="field-row">${fNum('hs_thsp', L('افزایش عبور نمک (٪)', 'Salt passage rise (%)'), th.sp)}${fNum('hs_thnpf', L('افت شار نرمال‌شده (٪)', 'Normalised flow loss (%)'), th.npf)}</div>
      <div class="field-row">${fNum('hs_thdp', L('افزایش ΔP غشاها (٪)', 'Membrane ΔP rise (%)'), th.dp)}${fNum('hs_thcart', L('افزایش ΔP کارتریج (bar)', 'Cartridge ΔP rise (bar)'), th.cart)}</div>`;
    modal(L('تنظیمات سلامت RO و کارتریج', 'RO & cartridge health settings'), html, async (m) => {
      if (!isAdminR()) throw new Error('forbidden');
      const n = (id) => Number(toEn(gv(m, 'hs_th' + id)).trim()), thv = { sp: n('sp'), npf: n('npf'), dp: n('dp'), cart: n('cart') };
      if (Object.values(thv).some(x => !isFinite(x) || x <= 0)) { toast(L('آستانه‌ها باید عدد مثبت باشند', 'Thresholds must be positive numbers')); return false; }
      const dt = dateVal(m, 'hs_date'), out = { baselineDate: c.baselineDate || null, lastCip: c.lastCip || null, lastCart: c.lastCart || null, th: thv };
      [['base', 'baselineDate'], ['cip', 'lastCip'], ['cart', 'lastCart']].forEach(([id, f]) => { const a = gv(m, 'hs_' + id); if (a === 'set') out[f] = dt; else if (a === 'clear') out[f] = null; });
      await quick(setDoc(doc(db, 'settings', 'alerts'), { dsHealth: out, updatedAt: new Date().toISOString() }, { merge: true }));
      S.alerts = Object.assign({}, S.alerts, { dsHealth: out });
      logAct(L('تنظیمات سلامت RO و کارتریج', 'RO & cartridge health settings'), ''); toast(L('ذخیره شد', 'Saved')); renderCurrent();
    });
  }
  function vHealth(c) {
    setTitle(L('سلامت RO و کارتریج', 'RO & cartridge health'), L('روند عملکرد، هشدار زودهنگام، زمان‌بندی CIP و پیش‌بینی تعویض کارتریج', 'Performance trends, early warning, CIP timing and cartridge replacement forecast'));
    const h = healthData(todayISO()), cf = hcfg(), adm = isAdminR();
    const fp = (x, d) => x == null ? '—' : num(x, d == null ? 1 : d);
    const card = (title, r, unit, extra) => { const t = lvTag(r.level); return `<div class="card" style="margin:0"><div class="panel-title"><h3>${title}</h3><span class="tag ${t[0]}">${t[1]}</span></div>
      ${r.level === 'na' ? `<div style="font-size:12px;color:var(--text-muted)">${L('برای محاسبه لازم است: ', 'Needed: ')}${r.missing.length ? r.missing.map(k => esc(lab(PBY[k]))).join('، ') : L('حداقل ۲ ثبت برای مبنا و ثبت جدید', 'at least 2 entries for the baseline plus recent data')}</div>`
        : `<div class="pgrid"><div class="pcard" style="cursor:default"><div class="pn">${L('اکنون', 'Now')}</div><div class="pv">${fp(r.now, 2)} <small>${unit}</small></div></div><div class="pcard" style="cursor:default"><div class="pn">${L('مبنا', 'Baseline')}</div><div class="pv">${fp(r.base, 2)} <small>${unit}</small></div><div class="pm">${r.baseFrom ? jStr(r.baseFrom) : ''}</div></div></div>
        <div style="font-size:12px;margin-top:8px">${extra}</div><div class="bar-track"><i style="width:${Math.min(100, r.progress)}%;background:${r.level === 'act' ? '#d43439' : r.level === 'watch' ? '#f5a524' : '#2fb36b'}"></i></div>
        <div style="font-size:11px;color:var(--text-dim)">${L('پیشرفت تا آستانه: ', 'Progress to threshold: ')}${D(Math.round(r.progress))}٪${r.daysTo != null ? ' · ' + L('رسیدن به آستانه حدود ', 'threshold in about ') + D(Math.ceil(r.daysTo)) + L(' روز دیگر', ' days') : ''}</div>`}</div>`; };
    c.innerHTML = `<style>.bar-track{height:8px;border-radius:6px;background:var(--panel-2);border:1px solid var(--border);margin-top:8px;overflow:hidden}.bar-track i{display:block;height:100%}</style>
      <div class="toolbar">${adm ? `<button class="btn btn-primary" id="hsSet">⚙ ${L('تنظیمات: تاریخ مبنا، CIP، تعویض کارتریج، آستانه‌ها', 'Settings: baseline, CIP, cartridge change, thresholds')}</button>` : ''}<button class="btn btn-ghost" id="hsEntry">＋ ${L('ثبت پارامترهای عملکرد', 'Enter performance parameters')}</button></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
        <div class="card" style="margin:0"><div class="panel-title"><h3>${L('توصیه ممبران RO (CIP)', 'RO membranes (CIP advice)')}</h3></div><div style="font-size:14px;font-weight:600">${esc(cipText(h))}</div><div style="font-size:12px;color:var(--text-muted);margin-top:8px">${cf.lastCip ? L('آخرین CIP: ', 'Last CIP: ') + jStr(cf.lastCip) + ' (' + D(h.sinceCip) + L(' روز پیش)', ' days ago)') : L('تاریخ آخرین CIP ثبت نشده است.', 'Last CIP date not recorded.')}</div></div>
        <div class="card" style="margin:0"><div class="panel-title"><h3>${L('توصیه کارتریج‌ها', 'Cartridge advice')}</h3></div><div style="font-size:14px;font-weight:600">${esc(cartText(h))}</div><div style="font-size:12px;color:var(--text-muted);margin-top:8px">${cf.lastCart ? L('آخرین تعویض: ', 'Last change: ') + jStr(cf.lastCart) + ' (' + D(h.sinceCart) + L(' روز پیش)', ' days ago)') : L('تاریخ آخرین تعویض ثبت نشده است.', 'Last change date not recorded.')}</div></div></div>
      <div style="height:12px"></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
        ${card(L('عبور نمک (٪ = ۱۰۰ − درصد حذف)', 'Salt passage (% = 100 − rejection)'), h.sp, '%', L('تغییر نسبت به مبنا: ', 'Change vs baseline: ') + (h.sp.change == null ? '—' : D((h.sp.change >= 0 ? '+' : '') + h.sp.change.toFixed(1)) + '٪') + ' · ' + L('آستانه: ', 'threshold: ') + D(h.th.sp) + '٪')}
        ${card(L('شار نرمال‌شده پرمیت (تقریبی)', 'Normalised permeate flow (approx.)'), h.npf, L('واحد نسبی', 'rel. units'), L('افت نسبت به مبنا: ', 'Loss vs baseline: ') + (h.npf.change == null ? '—' : D(h.npf.change.toFixed(1)) + '٪') + ' · ' + L('آستانه: ', 'threshold: ') + D(h.th.npf) + '٪')}
        ${card(L('اختلاف فشار غشاها (فشار خوراک − کنسانتره)', 'Membrane ΔP (feed − concentrate pressure)'), h.dp, 'bar', L('افزایش نسبت به مبنا: ', 'Rise vs baseline: ') + (h.dp.change == null ? '—' : D((h.dp.change >= 0 ? '+' : '') + h.dp.change.toFixed(1)) + '٪') + ' · ' + L('آستانه: ', 'threshold: ') + D(h.th.dp) + '٪')}
        ${card(L('اختلاف فشار کارتریج‌ها', 'Cartridge ΔP'), h.cart, 'bar', L('افزایش نسبت به حالت تمیز: ', 'Rise vs clean value: ') + (h.cart.change == null ? '—' : D(h.cart.change.toFixed(2)) + ' bar') + ' · ' + (h.cart.target != null ? L('آستانه تعویض: ', 'replace at: ') + D((h.cart.target).toFixed(2)) + ' bar ' + (h.cart.byLimit ? L('(حد مجاز شما)', '(your limit)') : L('(پیش‌فرض: مبنا + ', '(default: base + ') + D(h.th.cart) + ' bar)') : ''))}
      </div>
      <div class="charts-grid" style="margin-top:12px">${[['hc_rej', L('درصد حذف نمک (TDS نقطه ۴ ← ۵)', 'Salt rejection (TDS point 4 → 5)')], ['hc_rec', L('ریکاوری (٪)', 'Recovery (%)')], ['hc_npf', L('شار نرمال‌شده (٪ مبنا = ۱۰۰)', 'Normalised flow (% of baseline = 100)')], ['hc_dpm', L('ΔP غشاها (bar)', 'Membrane ΔP (bar)')], ['hc_cdp', L('ΔP کارتریج‌ها (bar)', 'Cartridge ΔP (bar)')]].map(([id, t]) => `<div class="chart-card"><div class="ct">${t} — ${L('۶۰ روز اخیر', 'last 60 days')}</div><div class="chart-box" style="height:210px"><canvas id="${id}"></canvas></div></div>`).join('')}</div>
      <div class="card"><div class="panel-title"><h3>${L('روش محاسبه و محدودیت‌ها', 'Method & limitations')}</h3></div><div style="font-size:12.5px;line-height:1.9;color:var(--text-muted)">
        ${L('• همه‌ی اعداد از ثبت روزانه‌ی اپراتور می‌آیند (حسگر زنده وجود ندارد). هر شاخص به‌صورت میانگین ۳ ثبت اخیر در ۷ روز گذشته با «مبنا» (۵ ثبت اول بعد از تاریخ مبنا) مقایسه می‌شود.', '• All numbers come from the operator’s daily entries (no live sensors). Each indicator is the mean of the last 3 entries within 7 days compared with the baseline (first 5 entries after the baseline date).')}<br>
        ${L('• عبور نمک = ۱۰۰ − درصد حذف؛ شار نرمال‌شده = دبی پرمیت ÷ ضریب دما ÷ فشار محرک خالص (فشار خوراک − نصف افت فشار − فشار اسمزی تقریبی ۰٫۰۰۰۷ bar به‌ازای هر ppm TDS) نسبت به مبنا. چون فشار اسمزی تقریبی است، فقط «روند» معتبر است نه عدد مطلق.', '• Salt passage = 100 − rejection; normalised flow = permeate flow ÷ temperature factor ÷ net driving pressure (feed − ½ΔP − approx. osmotic pressure 0.0007 bar per ppm TDS) relative to baseline. Osmotic pressure is approximate, so only the trend is meaningful.')}<br>
        ${L('• فشارها و دبی باید همیشه از همان خط شاخص RO و در همان ساعت روز ثبت شوند.', '• Record pressures and flow always from the same reference RO train at the same time of day.')}<br>
        ${L('• پیش‌بینی روز باقی‌مانده با رگرسیون خطی ۲۱ روز اخیر است (حداقل ۵ ثبت)؛ نوسان داده‌ها آن را نامطمئن می‌کند. تصمیم نهایی CIP/تعویض با شماست.', '• Days remaining use a linear fit of the last 21 days (min. 5 entries); noisy data makes it unreliable. The final CIP / replacement decision is yours.')}</div></div>`;
    const hs = document.getElementById('hsSet'); if (hs) hs.onclick = healthSettings;
    document.getElementById('hsEntry').onclick = () => { const g = spec.groups.find(x => x.id === 'perf'); goQuick(g ? g.params.map(p => p.key) : null); };
    drawHealthCharts(h);
  }
  async function drawHealthCharts(h) {
    await ensureChart(); if (S.view !== 'health' || !document.getElementById('hc_rej')) return;
    const lb = h.days.map(d => { const q = isoToJ(d); return D(q.month + '/' + q.day); }), cf = (id, label, data, col, extra, o) => mkChart(id, chartCfg('line', lb, [line(label, data, col)].concat(extra || []), o || { zero: false }));
    const flat = (v, label, col) => ({ label, data: h.days.map(() => v), borderColor: col, borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5 });
    cf('hc_rej', L('درصد حذف نمک', 'Salt rejection'), h.series.rej, PAL[0]);
    cf('hc_rec', L('ریکاوری', 'Recovery'), h.series.rec, PAL[4]);
    cf('hc_npf', L('شار نرمال‌شده', 'Normalised flow'), h.series.npf, PAL[1], h.npf.base != null ? [flat(100 - h.th.npf, L('آستانه CIP', 'CIP threshold'), '#d43439')] : []);
    cf('hc_dpm', L('ΔP غشاها', 'Membrane ΔP'), h.series.dpm, PAL[2], h.dp.base != null ? [flat(h.dp.base * (1 + h.th.dp / 100), L('آستانه CIP', 'CIP threshold'), '#d43439')] : []);
    cf('hc_cdp', L('ΔP کارتریج‌ها', 'Cartridge ΔP'), h.series.cdp, PAL[3], h.cart.target != null ? [flat(h.cart.target, L('آستانه تعویض', 'Replace at'), '#d43439')] : []);
  }
  function openStage(id, focus) { UI.stageId = id; UI.stageFocus = focus || ''; UI.stageKey = null; go('stage'); }
  function limTxt(k) { const l = limOf(k); if (l.min == null && l.max == null) return L('حد مجاز تعریف نشده', 'no limit set'); return L('حد مجاز: ', 'Limit: ') + (l.min != null ? D(l.min) : '…') + ' – ' + (l.max != null ? D(l.max) : '…'); }
  function vStage(c) {
    const id = UI.stageId; if (!id || !SP.STAGES[id]) { go('pfd'); return; }
    const st = SP.STAGES[id], keys = stKeys(id), fa = isFa();
    setTitle(fa ? st.fa : st.en, L('PFD زیرشاخه و پارامترهای این مرحله', 'Sub-PFD and parameters of this stage'));
    const eqs = S.equipment.filter(e => e.stage === id);
    const card = (k) => {
      const p = PBY[k], l = latestOf(k), bad = l && outOf(k, l.v);
      return `<div class="pcard ${bad ? 'bad' : ''} ${UI.stageKey === k ? 'sel' : ''}" data-k="${k}"><div class="pn">${esc(lab(p))}</div>
        <div class="pv">${l ? fmtP(p, l.v) : '—'} <small>${esc(unitOf(p))}</small></div>
        <div class="pm">${l ? jStr(l.date) : L('ثبت نشده', 'no data')}${bad ? ' · <b style="color:var(--red)">' + L('خارج از حد', 'out of limit') + '</b>' : ''}</div>
        <div class="pl">${esc(limTxt(k))}</div>${p.note ? `<div class="pnote">${esc(p.note)}</div>` : ''}</div>`;
    };
    const blocks = (st.groups || []).map(gid => { const g = spec.groups.find(x => x.id === gid); if (!g) return ''; const rejHtml = (g.derived || []).map(d => { const base = {}; ALLP.forEach(p => { const l = latestOf(p.key); base[p.key] = l ? l.v : null; }); const val = d.fn(base); return val == null || !isFinite(val) ? '' : `<div class="pcard"><div class="pn">${esc(lab(d))}</div><div class="pv">${num(val, d.dec)} <small>${esc(d.unit || '')}</small></div><div class="pm">${L('محاسبه از آخرین مقادیر', 'from latest values')}</div></div>`; }).join('');
      return `<div class="card"><div class="panel-title"><h3>${esc(lab(g))}</h3></div><div class="pgrid">${g.params.map(p => card(p.key)).join('')}${rejHtml}</div></div>`; }).join('');
    const extra = (st.keys || []).filter(k => PBY[k]);
    c.innerHTML = `<style>
      .pgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:10px}
      .pcard{border:1px solid var(--border);border-radius:10px;padding:9px 12px;background:var(--panel-2);cursor:pointer}
      .pcard.sel{border-color:var(--mc);box-shadow:0 0 0 2px var(--mc) inset}.pcard.bad{border-color:#d43439;background:rgba(212,52,57,.08)}
      .pn{font-size:12px;color:var(--text-muted)}.pv{font-family:var(--mono);font-size:20px;font-weight:800;color:var(--accent-2)}.pv small{font-size:11px;color:var(--text-dim);font-weight:500}
      .pm{font-size:11px;color:var(--text-dim)}.pl{font-size:11px;color:var(--text-muted);margin-top:3px}.pnote{font-size:11px;color:var(--text-dim);margin-top:3px;font-style:italic}
    </style>
      <div class="toolbar"><button class="btn btn-ghost" id="stBack">${fa ? '→' : '←'} ${L('PFD کارخانه', 'Plant PFD')}</button>
        ${canDailyR() && keys.length ? `<button class="btn btn-primary" id="stEntry">＋ ${L('ثبت پارامترهای این مرحله', 'Enter this stage')}</button>` : ''}
        ${isAdminR() && keys.length ? `<button class="btn btn-ghost" id="stLim">⚙ ${L('تعیین حدود مجاز', 'Set limits')}</button>` : ''}
        <div style="flex:1"></div></div>
      <div id="stDiag"></div>
      ${st.note ? `<div class="notice" style="margin-top:12px">ℹ️ <div>${esc(L(st.note[0], st.note[1]))}</div></div>` : ''}
      ${st.info ? `<div class="card" style="margin-top:12px"><div class="panel-title"><h3>${L('مشخصات ثابت مرحله', 'Fixed stage data')}</h3></div><div class="pgrid">${st.info.map(i => `<div class="pcard" style="cursor:default"><div class="pn">${esc(L(i[0], i[1]))}</div><div class="pv" style="font-size:16px;font-family:inherit">${esc(L(i[2], i[3]))}</div></div>`).join('')}</div></div>` : ''}
      <div style="height:12px"></div>${blocks}
      ${extra.length ? `<div class="card"><div class="panel-title"><h3>${L('پارامترهای مرتبط', 'Related parameters')}</h3></div><div class="pgrid">${extra.map(card).join('')}</div></div>` : ''}
      ${keys.length ? `<div class="chart-card"><div class="ct" id="stCt"></div><div class="chart-box" style="height:250px"><canvas id="stc"></canvas></div></div>` : `<div class="card"><div class="empty"><h4>${L('برای این مرحله پارامتر روزانه‌ای تعریف نشده است', 'No daily parameter is defined for this stage')}</h4></div></div>`}
      <div class="card"><div class="panel-title"><h3>${L('تجهیزات این مرحله', 'Equipment of this stage')}</h3></div>${eqs.length ? `<div class="alert-list">${eqs.map(e => { const o = S.cm.filter(x => x.equipmentId === e.id && x.status === 'open').length; return `<div class="alert-item"><span class="tag tag-blue">${esc(catLab(e.category))}</span><b>${esc(e.name)}</b><span style="color:var(--text-muted)">${esc(e.location || '')}</span>${o ? `<span class="tag tag-amber" style="margin-inline-start:auto">${L('تعمیر باز: ', 'Open repairs: ')}${D(o)}</span>` : ''}</div>`; }).join('')}</div>` : `<div class="empty" style="padding:14px"><h4>${L('تجهیزی به این مرحله وصل نشده', 'No equipment linked to this stage')}</h4><div style="font-size:12px;color:var(--text-muted)">${L('در صفحه «تجهیزات»، هنگام افزودن/ویرایش تجهیز، گزینه «مرحله در PFD» را انتخاب کنید.', 'In “Equipment”, pick “PFD stage” when adding / editing equipment.')}</div></div>`}</div>`;
    SP.renderStage(document.getElementById('stDiag'), id, { fa, focus: UI.stageFocus, off: UI.sim.off, cfg: plantCfg() });
    document.getElementById('stBack').onclick = () => go('pfd');
    const be = document.getElementById('stEntry'); if (be) be.onclick = () => goQuick(stKeys(id));
    const bl = document.getElementById('stLim'); if (bl) bl.onclick = () => stageLimits(id);
    c.querySelectorAll('.pcard[data-k]').forEach(el => el.onclick = () => { UI.stageKey = el.dataset.k; c.querySelectorAll('.pcard').forEach(x => x.classList.toggle('sel', x.dataset.k === UI.stageKey)); drawStageChart(keys); });
    drawStageChart(keys);
  }
  async function drawStageChart(keys) {
    if (!keys.length) return; await ensureChart();
    if (S.view !== 'stage' || !document.getElementById('stc')) return;
    const k = keys.includes(UI.stageKey) ? UI.stageKey : keys[0], p = PBY[k];
    const end = todayISO(), days = []; for (let i = 29; i >= 0; i--) days.push(addDays(end, -i));
    const dm = dailyMap(), l = limOf(k);
    const data = days.map(d => { const v = dm[d] && (dm[d].values || {})[k]; return (v === undefined || v === null || v === '') ? null : Number(v); });
    const sets = [line(lab(p) + (p.unit ? ` (${p.unit})` : ''), data, PAL[0])];
    if (l.max != null) sets.push({ label: L('حد بالا', 'Max'), data: days.map(() => l.max), borderColor: '#d43439', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5 });
    if (l.min != null) sets.push({ label: L('حد پایین', 'Min'), data: days.map(() => l.min), borderColor: '#f5a524', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5 });
    document.getElementById('stCt').textContent = lab(p) + ' — ' + L('۳۰ روز اخیر (برای تغییر، روی پارامتر بالا بزنید)', 'last 30 days (tap a parameter above to change)');
    mkChart('stc', chartCfg('line', days.map(d => { const q = isoToJ(d); return D(q.month + '/' + q.day); }), sets, { zero: false }));
  }
  function stageEntry(id) {
    const st = SP.STAGES[id], keys = stKeys(id);
    const fill = (m) => { const d = dateVal(m, 'f_date'), ex = S.daily.find(r => (r.date || r.id) === d); keys.forEach(k => { const el = m.querySelector('#f_' + k); if (el) el.value = ex && ex.values && ex.values[k] != null ? ex.values[k] : ''; }); m.querySelector('#dayHint').style.display = ex ? '' : 'none'; };
    const html = dateField('f_date', L('تاریخ (شمسی)', 'Date (Jalali)'), todayISO()) + `<div id="dayHint" class="notice" style="display:none;margin:0;">ℹ️ ${L('برای این تاریخ قبلاً اطلاعات ثبت شده؛ ذخیره، مقادیر این مرحله را ویرایش می‌کند.', 'A record already exists for this date; saving updates these values.')}</div>` +
      `<div class="fgroup"><div class="field-row">${keys.map(k => { const p = PBY[k]; return fNum('f_' + k, `${esc(lab(p))}${p.unit ? `<span class="u">(${esc(p.unit)})</span>` : ''}`, '', `${p.min !== undefined ? `min="${p.min}"` : ''} ${p.max !== undefined ? `max="${p.max}"` : ''}`); }).join('')}</div></div>`;
    modal(L('ثبت پارامترهای ', 'Enter ') + (isFa() ? st.fa : st.en), html, async (m) => {
      const date = dateVal(m, 'f_date'), vals = {}; let bad = null;
      keys.forEach(k => { const p = PBY[k], raw = toEn(gv(m, 'f_' + k)).trim(); if (raw === '') return; const n = Number(raw); if (isNaN(n) || (p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max)) { bad = lab(p); return; } vals[k] = n; });
      if (bad) { toast(L('مقدار نامعتبر: ', 'Invalid value: ') + bad); return false; }
      if (!Object.keys(vals).length) { toast(L('حداقل یک مقدار وارد کنید', 'Enter at least one value')); return false; }
      const old = S.daily.find(r => (r.date || r.id) === date);
      const merged = Object.assign({}, old && old.values ? old.values : {}, vals);
      await fbSet('daily', date, { date, values: merged, updatedAt: new Date().toISOString() });
      logAct(L('ثبت پارامترهای مرحله: ', 'Stage entry: ') + (isFa() ? st.fa : st.en), jStr(date));
      const out = keys.filter(k => k in vals && outOf(k, vals[k])).map(k => lab(PBY[k]));
      toast(out.length ? L('ذخیره شد — ⚠ خارج از حد مجاز: ', 'Saved — ⚠ outside limit: ') + out.join('، ') : L('ذخیره شد', 'Saved'));
    });
    document.querySelectorAll('#f_date select').forEach(sel => sel.addEventListener('change', () => fill(document.querySelector('.modal')))); fill(document.querySelector('.modal'));
  }
  function stageLimits(id) {
    const st = SP.STAGES[id], keys = stKeys(id);
    const html = `<div class="notice" style="margin:0 0 10px">ℹ️ <div>${L('حداقل و حداکثر مجاز هر پارامتر را بنویسید؛ خالی بگذارید یعنی بدون حد. اگر مقدار ثبت‌شده خارج از حد باشد، در PFD قرمز می‌شود و در هشدارها می‌آید.', 'Enter the allowed min / max of each parameter; empty means no limit. Out-of-limit values turn red in the PFD and raise alerts.')}</div></div>
      <div class="table-wrap"><table><thead><tr><th>${L('پارامتر', 'Parameter')}</th><th style="width:100px">${L('حداقل', 'Min')}</th><th style="width:100px">${L('حداکثر', 'Max')}</th></tr></thead><tbody>${keys.map(k => { const p = PBY[k], l = limOf(k); return `<tr><td>${esc(lab(p))} <span style="color:var(--text-dim)">${esc(unitOf(p))}</span></td><td><input type="number" step="any" id="lmin_${k}" value="${l.min != null ? l.min : ''}" style="width:90px"></td><td><input type="number" step="any" id="lmax_${k}" value="${l.max != null ? l.max : ''}" style="width:90px"></td></tr>`; }).join('')}</tbody></table></div>`;
    modal(L('تعیین حدود مجاز — ', 'Set limits — ') + (isFa() ? st.fa : st.en), html, async (m) => {
      const o = {};
      for (const k of keys) {
        const a = toEn(gv(m, 'lmin_' + k)).trim(), b = toEn(gv(m, 'lmax_' + k)).trim();
        const mn = a === '' ? null : Number(a), mx = b === '' ? null : Number(b);
        if ((mn !== null && isNaN(mn)) || (mx !== null && isNaN(mx)) || (mn !== null && mx !== null && mn > mx)) { toast(L('حد نامعتبر: ', 'Invalid limit: ') + lab(PBY[k])); return false; }
        o[k] = { min: mn, max: mx };
      }
      if (!isAdminR()) throw new Error('forbidden');
      const key = spec.prefix.replace('_', '');
      await quick(setDoc(doc(db, 'settings', 'alerts'), { limits: { [key]: o }, updatedAt: new Date().toISOString() }, { merge: true }));
      S.alerts = Object.assign({}, S.alerts, { limits: Object.assign({}, (S.alerts || {}).limits, { [key]: Object.assign({}, ((S.alerts || {}).limits || {})[key], o) }) });
      logAct(L('تعیین حدود مجاز: ', 'Limits set: ') + (isFa() ? st.fa : st.en), '');
      toast(L('حدود ذخیره شد', 'Limits saved')); renderCurrent();
    });
  }


  /* =====================================================================
     PARAMETER LIMITS (all parameters, set manually by the admin)
     ===================================================================== */
  function vLimits(c) {
    setTitle(L('حدود مجاز پارامترها', 'Parameter limits'), L('حداقل و حداکثر مجاز هر پارامتر را خودتان تعیین کنید؛ خالی = بدون حد', 'Set the allowed min / max of each parameter yourself; empty = no limit'));
    c.innerHTML = `<div class="notice">ℹ️ <div>${L('پس از تعریف حد، هر مقدار ثبت‌شده‌ای که خارج از آن باشد: هنگام ثبت هشدار می‌دهد، مرحله مربوط را در PFD قرمز می‌کند و در مرکز هشدارها می‌آید. حدود از پیش پر نشده‌اند.', 'Once a limit is set, an out-of-range value warns on entry, turns the stage red in the PFD and appears in the alert centre. Nothing is pre-filled.')}</div></div>
      <div class="toolbar"><button class="btn btn-primary" id="limSave">💾 ${L('ذخیره همه حدود', 'Save all limits')}</button><button class="btn btn-ghost" id="limClr">${L('پاک‌کردن همه', 'Clear all')}</button></div>
      ${spec.groups.map(g => `<div class="card"><div class="panel-title"><h3>${esc(lab(g))}</h3></div><div class="table-wrap"><table><thead><tr><th>${L('پارامتر', 'Parameter')}</th><th>${L('واحد', 'Unit')}</th><th style="width:110px">${L('حداقل', 'Min')}</th><th style="width:110px">${L('حداکثر', 'Max')}</th></tr></thead><tbody>${g.params.map(p => { const l = limOf(p.key); return `<tr><td class="cell-strong">${esc(lab(p))}</td><td>${esc(unitOf(p))}</td><td><input type="number" step="any" class="lim" data-k="${p.key}" data-w="min" value="${l.min != null ? l.min : ''}" style="width:96px"></td><td><input type="number" step="any" class="lim" data-k="${p.key}" data-w="max" value="${l.max != null ? l.max : ''}" style="width:96px"></td></tr>`; }).join('')}</tbody></table></div></div>`).join('')}`;
    document.getElementById('limClr').onclick = () => c.querySelectorAll('input.lim').forEach(i => i.value = '');
    document.getElementById('limSave').onclick = async () => {
      const o = {}; let bad = null;
      c.querySelectorAll('input.lim').forEach(i => { const raw = toEn(i.value).trim(); const k = i.dataset.k; o[k] = o[k] || { min: null, max: null }; if (raw === '') return; const n = Number(raw); if (isNaN(n)) { bad = lab(PBY[k]); return; } o[k][i.dataset.w] = n; });
      Object.keys(o).forEach(k => { if (o[k].min != null && o[k].max != null && o[k].min > o[k].max) bad = lab(PBY[k]); });
      if (bad) { toast(L('حد نامعتبر: ', 'Invalid limit: ') + bad); return; }
      try {
        if (!isAdminR()) throw new Error('forbidden');
        const key = spec.prefix.replace('_', '');
        await quick(setDoc(doc(db, 'settings', 'alerts'), { limits: { [key]: o }, updatedAt: new Date().toISOString() }, { merge: true }));
        S.alerts = Object.assign({}, S.alerts, { limits: Object.assign({}, (S.alerts || {}).limits, { [key]: o }) });
        logAct(L('تعیین حدود مجاز پارامترها', 'Parameter limits set'), '');
        toast(L('حدود ذخیره شد', 'Limits saved'));
      } catch (e) { console.error(e); toast(L('ذخیره نشد؛ اتصال یا سطح دسترسی را بررسی کنید', 'Not saved — check connection / access')); }
    };
  }

  /* =====================================================================
     SIX-POINT FULL REPORT (archive / presentation)
     ===================================================================== */
  const QPOINTS = [1, 2, 3, 4, 5, 6];
  const QBASE = [['Ph', 'pH', ''], ['Ec', 'EC', 'µS/cm'], ['Orp', 'ORP', 'mV'], ['Tds', 'TDS', 'ppm'], ['Th', 'TH', 'ppm'], ['Ntu', 'NTU', 'NTU'], ['Cl', L('کلر آزاد', 'Free chlorine'), 'ppm'], ['Tss', 'TSS', 'ppm']];
  const QPRE = { 1: 'r', 2: 'f', 3: 's', 4: 'c', 5: 'm', 6: 'o' };
  function qRange() {
    const q = UI.qr = UI.qr || { mode: 'month', jy: curJY(), jm: isoToJ(todayISO()).month, jd: isoToJ(todayISO()).day };
    if (q.mode === 'day') { const iso = jToISO(q.jy, q.jm, Math.min(q.jd, daysInJ(q.jy, q.jm))); return { from: iso, to: iso, label: jStr(iso) }; }
    if (q.mode === 'month') return { from: jToISO(q.jy, q.jm, 1), to: jToISO(q.jy, q.jm, daysInJ(q.jy, q.jm)), label: mName(q.jm) + ' ' + D(q.jy) };
    return { from: jToISO(q.jy, 1, 1), to: jToISO(q.jy, 12, daysInJ(q.jy, 12)), label: L('سال ', 'Year ') + D(q.jy) };
  }
  function qData(rg) {
    const recs = S.daily.filter(r => { const d = r.date || r.id; return d >= rg.from && d <= rg.to; }).sort((a, b) => (a.date || a.id).localeCompare(b.date || b.id));
    const agg = (k) => aggregate(PBY[k], recs);
    const out = (k) => { let n = 0; recs.forEach(r => { const v = (r.values || {})[k]; if (v != null && v !== '' && outOf(k, Number(v))) n++; }); return n; };
    const pointTables = QPOINTS.map(pt => {
      const g = spec.groups.find(x => x.id === SP.POINTS[pt].group);
      const rows = g.params.map(p => { const a = agg(p.key), l = limOf(p.key);
        return [lab(p), unitOf(p) || '—', l.min != null ? num(l.min, 2) : '—', l.max != null ? num(l.max, 2) : '—', a ? fmtP(p, a.last) : '—', a ? fmtP(p, a.avg) : '—', a ? fmtP(p, a.min) : '—', a ? fmtP(p, a.max) : '—', a ? D(a.n) : '—', a ? D(out(p.key)) : '—']; });
      const rej = (g.derived || []).map(d => { const base = {}; ALLP.forEach(p => { const a = agg(p.key); base[p.key] = a ? a.avg : null; }); const v = d.fn(base); return [lab(d), d.unit || '', '—', '—', '—', v == null || !isFinite(v) ? '—' : num(v, d.dec), '—', '—', '—', '—']; });
      return { pt, title: L('نقطه ', 'Point ') + D(pt) + ' — ' + SP.POINTS[pt][isFa() ? 'fa' : 'en'], rows: rows.concat(rej) };
    });
    const mHead = [L('پارامتر', 'Parameter'), ...QPOINTS.map(pt => L('نقطه ', 'Pt ') + D(pt))];
    const mRows = QBASE.map(([suf, name, u]) => [name + (u ? ` (${u})` : ''), ...QPOINTS.map(pt => { const k = QPRE[pt] + suf; if (!PBY[k]) return '—'; const a = agg(k); return a ? fmtP(PBY[k], a.avg) : '—'; })]);
    const kp = ['prod', 'tkRaw', 'tkProd', 'rec', 'acid', 'smbs', 'cl', 'outage'].map(k => { const p = PBY[k], a = agg(k); return { label: lab(p) + (p.agg === 'sum' ? ' — ' + L('مجموع', 'total') : ' — ' + L('میانگین', 'average')), value: a ? fmtP(p, p.agg === 'sum' ? a.sum : a.avg) : '—', unit: unitOf(p) }; });
    return { recs, pointTables, mHead, mRows, kp, outTotal: Object.keys(PBY).reduce((s2, k) => s2 + (limOf(k).min != null || limOf(k).max != null ? out(k) : 0), 0) };
  }
  const qHead = () => [L('پارامتر', 'Parameter'), L('واحد', 'Unit'), L('حد پایین', 'Min limit'), L('حد بالا', 'Max limit'), L('آخرین', 'Last'), L('میانگین', 'Average'), L('کمینه', 'Min'), L('بیشینه', 'Max'), L('تعداد ثبت', 'Records'), L('خارج از حد', 'Out of limit')];
  async function qBuildRep() {
      const rg2 = qRange(), dd2 = qData(rg2); let img = null;
      try { const v = {}; ['tkRaw', 'tkProd', 'rec'].forEach(k => { const l = latestOf(k); if (l) v[k] = l.v; }); img = await SP.snapshot(isFa(), v, plantCfg()); } catch (e) { console.warn('pfd snapshot', e); }
      const secs = [];
      if (img) secs.push({ title: L('نقشه فرآیندی (PFD) و نقاط نمونه‌برداری ◆۱ تا ◆۶', 'Process flow diagram and sampling points 1–6'), chart: img });
      secs.push({ title: L('محل نقاط نمونه‌برداری', 'Sampling point locations'), table: { head: [L('نقطه', 'Point'), L('محل', 'Location')], rows: QPOINTS.map(pt => [D(pt), SP.POINTS[pt][isFa() ? 'fa' : 'en']]) } });
      secs.push({ title: L('خلاصه تولید، تراز مخازن و مصرف مواد شیمیایی', 'Production, tank levels & chemicals summary'), kpis: dd2.kp });
      secs.push({ title: L('مقایسه میانگین پارامترها در ۶ نقطه', 'Average of each parameter across the six points'), table: { head: dd2.mHead, rows: dd2.mRows } });
      dd2.pointTables.forEach(t => secs.push({ title: t.title, table: { head: qHead(), rows: t.rows } }));
      return { title: lab(spec.title) + ' — ' + L('گزارش جامع ۶ نقطه نمونه‌برداری', 'six-point full report'), subtitle: rg2.label,
        meta: [[L('بازه گزارش', 'Period'), rg2.label], [L('روزهای دارای ثبت', 'Days with data'), D(dd2.recs.length)], [L('مقادیر خارج از حد', 'Out-of-limit values'), D(dd2.outTotal)]], sections: secs };
  }
  function vQReport(c) {
    setTitle(L('گزارش جامع ۶ نقطه نمونه‌برداری', 'Six-point full report'), L('همه پارامترهای ۶ مرحله در یک گزارش برای بایگانی و ارائه', 'All parameters of the six points in one report for archive & presentation'));
    const q = UI.qr = UI.qr || { mode: 'month', jy: curJY(), jm: isoToJ(todayISO()).month, jd: isoToJ(todayISO()).day };
    const rg = qRange(), d = qData(rg), cy = curJY();
    const sel = (id, opts, v) => `<select id="${id}">${opts.map(o => `<option value="${o[0]}" ${String(o[0]) === String(v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
    c.innerHTML = `<div class="toolbar">
        ${sel('qMode', [['day', L('روزانه', 'Daily')], ['month', L('ماهانه', 'Monthly')], ['year', L('سالانه', 'Yearly')]], q.mode)}
        ${sel('qY', Array.from({ length: 8 }, (_, i) => [cy - 6 + i, D(cy - 6 + i)]), q.jy)}
        ${q.mode !== 'year' ? sel('qM', Array.from({ length: 12 }, (_, i) => [i + 1, mName(i + 1)]), q.jm) : ''}
        ${q.mode === 'day' ? sel('qD', Array.from({ length: daysInJ(q.jy, q.jm) }, (_, i) => [i + 1, D(i + 1)]), q.jd) : ''}
        <div style="flex:1"></div><div id="qExp">${RK.exportBarHTML()}</div></div>
      <div class="notice" style="margin-top:0">ℹ️ <div>${L('بازه گزارش: ', 'Report period: ')}<b>${esc(rg.label)}</b> — ${L('روزهای دارای ثبت: ', 'days with data: ')}<b>${D(d.recs.length)}</b>${d.outTotal ? ` — <b style="color:var(--red)">${L('موارد خارج از حد: ', 'out-of-limit values: ')}${D(d.outTotal)}</b>` : ''}. ${L('فایل شامل نقشه PFD، جدول هر ۶ نقطه، جدول مقایسه‌ای نقاط و خلاصه تولید و مواد شیمیایی است.', 'The file contains the PFD, a table per point, a point-by-point comparison and production / chemicals summary.')}</div></div>
      <div class="card"><div class="panel-title"><h3>${L('مقایسه میانگین پارامترها در ۶ نقطه', 'Average of each parameter across the six points')}</h3></div><div class="table-wrap"><table><thead><tr>${d.mHead.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${d.mRows.map(r => `<tr>${r.map((x, i) => `<td class="${i ? 'cell-mono' : 'cell-strong'}">${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>
      ${d.pointTables.map(t => `<div class="card"><div class="panel-title"><h3>${esc(t.title)}</h3></div><div class="table-wrap"><table><thead><tr>${qHead().map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map((x, i) => `<td class="${i ? 'cell-mono' : 'cell-strong'}">${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`).join('')}`;
    const rr = () => vQReport(c);
    c.querySelector('#qMode').onchange = (e) => { q.mode = e.target.value; rr(); };
    c.querySelector('#qY').onchange = (e) => { q.jy = +e.target.value; rr(); };
    const m = c.querySelector('#qM'); if (m) m.onchange = (e) => { q.jm = +e.target.value; rr(); };
    const dd = c.querySelector('#qD'); if (dd) dd.onchange = (e) => { q.jd = +e.target.value; rr(); };
    RK.bindExport(document.getElementById('qExp'), qBuildRep, () => spec.id + '-six-point-' + qRange().from, toast);
  }


  /* =====================================================================
     ALL-IN-ONE PARAMETER ENTRY  (ورود یکجای پارامترها)
     one form for every parameter of the plant; on save the program writes each value to the section that reads it:
     daily record (sampling points, chemicals, production, RO health, per-RO …) and the client delivery record.
     ===================================================================== */
  const clMapped = () => clParams().filter(p => p.on !== false && p.src && PBY[p.src]);
  const clOnly = () => clParams().filter(p => p.on !== false && !(p.src && PBY[p.src]));
  function qkDraft(iso) {
    const r = S.daily.find(x => (x.date || x.id) === iso), cr = clRec(iso) || {}, v = {}, cv = {};
    ALLP.forEach(p => { const x = r && r.values ? r.values[p.key] : null; v[p.key] = x == null ? '' : String(x); });
    clOnly().forEach(p => { const x = (cr.v || {})[p.id]; cv[p.id] = x == null ? '' : String(x); });
    return { date: iso, v, cv, reason: cr.outageReason || '', rnote: cr.outageNote || '', dirty: false };
  }
  function vQuick(c) {
    setTitle(L('ثبت پارامترهای ورودی', 'Input parameters entry'), L('همه پارامترها را یک‌جا وارد کنید؛ برنامه خودش در هر بخش (روزانه، نمونه‌برداری، سلامت RO، گزارش کارفرما) ثبت می‌کند', 'Enter every parameter here; the program records each one in every section'));
    const U = UI.qk = UI.qk || {}; if (!U.d || !U.d.dirty) U.d = qkDraft(U.d ? U.d.date : todayISO());
    const d = U.d, exists = S.daily.find(r => (r.date || r.id) === d.date) || clRec(d.date);
    const reasons = [['', L('— بدون خاموشی / نامشخص —', '— none / unspecified —')]].concat(Object.keys(CLX().REASON).map(k => [k, L(CLX().REASON[k][0], CLX().REASON[k][1])]));
    const inp = (attr, key, label, val, lim) => `<div class="field"><label>${esc(label)}</label><input type="number" inputmode="decimal" step="any" ${attr}="${esc(key)}" value="${esc(val)}" ${lim || ''}></div>`;
    const grpH = (g) => `<div class="card" style="padding:14px 16px;margin-bottom:12px"><div class="fg-title" style="font-weight:800;margin-bottom:8px">${esc(lab(g))}</div><div class="field-row">${g.params.map(p =>
      inp('data-qp', p.key, lab(p) + (p.unit ? ' (' + p.unit + ')' : ''), d.v[p.key], `${p.min !== undefined ? `min="${p.min}"` : ''} ${p.max !== undefined ? `max="${p.max}"` : ''}`)).join('')}</div></div>`;
    const only = clOnly(), mapped = clMapped();
    c.dataset.view = 'quick';
    c.innerHTML = `
      <div class="card" style="padding:14px 16px;margin-bottom:12px">${dateField('q_date', L('تاریخ (شمسی)', 'Date (Jalali)'), d.date)}
        <div class="notice" id="qkHint" style="margin:0 0 8px;display:${exists && !d.dirty ? '' : 'none'}">ℹ️ <div>${L('برای این تاریخ قبلاً اطلاعات ثبت شده؛ مقادیر در فرم آمده‌اند و ذخیره، آن‌ها را ویرایش می‌کند.', 'Data already exists for this date; it is loaded below and saving updates it.')}</div></div>
        <div class="toolbar" style="margin:0"><button class="btn btn-sm" id="qkCopy">⇩ ${L('پر کردن خالی‌ها از آخرین روز ثبت‌شده', 'Fill empty fields from the latest recorded day')}</button><button class="btn btn-sm btn-ghost" id="qkClear">✕ ${L('پاک کردن فرم', 'Clear form')}</button></div></div>
      ${spec.groups.map(grpH).join('')}
      <div class="card" style="padding:14px 16px;margin-bottom:12px"><div class="fg-title" style="font-weight:800;margin-bottom:8px">${L('فقط برای گزارش تحویلی کارفرما', 'Client delivery report only')}</div>
        <div class="field-row">${only.map(p => inp('data-qc', p.id, clName(p) + (p.unit ? ' (' + p.unit + ')' : ''), d.cv[p.id], `${p.min !== undefined ? `min="${p.min}"` : ''} ${p.max !== undefined ? `max="${p.max}"` : ''}`)).join('')}
          <div class="field"><label>${L('علت خاموشی', 'Shutdown reason')}</label><select data-qf="reason">${reasons.map(r => `<option value="${esc(r[0])}" ${r[0] === d.reason ? 'selected' : ''}>${esc(r[1])}</option>`).join('')}</select></div>
          <div class="field"><label>${L('توضیح خاموشی (اختیاری)', 'Shutdown note (optional)')}</label><input type="text" data-qf="rnote" value="${esc(d.rnote)}"></div></div>
        <div style="font-size:12px;color:var(--text-muted);line-height:1.9;margin-top:6px">${L('این پارامترهای گزارش کارفرما از همان مقادیر بالا خودکار پر می‌شوند: ', 'These client-report parameters are filled automatically from the values above: ')}<b>${mapped.map(p => esc(clName(p))).join('، ')}</b></div></div>
      <div class="toolbar"><button class="btn btn-primary" id="qkSave">💾 ${L('ذخیره در همه بخش‌ها', 'Save to all sections')}</button><span id="qkStat" style="font-size:12px;color:var(--text-muted)"></span></div>`;
    const dirty = () => { d.dirty = true; };
    const paint = () => { let n = 0; c.querySelectorAll('[data-qp]').forEach(i => { const p = PBY[i.dataset.qp], v = i.value === '' ? null : Number(toEn(i.value)), l = limOf(p.key); const bad = v != null && (isNaN(v) || (p.min !== undefined && v < p.min) || (p.max !== undefined && v > p.max)), out = v != null && !bad && ((l.max != null && v > l.max) || (l.min != null && v < l.min)); i.style.borderColor = bad ? '#dc2626' : out ? '#d97706' : ''; i.style.background = bad ? 'rgba(220,38,38,.08)' : out ? 'rgba(217,119,6,.10)' : ''; if (v != null) n++; });
      document.getElementById('qkStat').textContent = L('مقادیر وارد‌شده: ', 'Values entered: ') + D(n) + L(' — قرمز = نامعتبر، نارنجی = خارج از حد مجاز', ' — red = invalid, orange = outside limit'); };
    c.querySelectorAll('[data-qp]').forEach(i => i.oninput = () => { d.v[i.dataset.qp] = i.value; dirty(); paint(); });
    c.querySelectorAll('[data-qc]').forEach(i => i.oninput = () => { d.cv[i.dataset.qc] = i.value; dirty(); });
    c.querySelectorAll('[data-qf]').forEach(i => i.oninput = i.onchange = () => { d[i.dataset.qf] = i.value; dirty(); });
    c.querySelectorAll('#q_date select').forEach(sl => sl.onchange = () => {
      const iso = dateVal(c, 'q_date'); if (iso === d.date) return;
      const go2 = () => { U.d = qkDraft(iso); vQuick(c); };
      if (d.dirty) modal(L('تغییرات ذخیره‌نشده', 'Unsaved changes'), `<div style="font-size:14px">${L('با رفتن به تاریخ دیگر، تغییرات ذخیره‌نشدهٔ این روز دور ریخته می‌شود.', 'Moving to another date discards the unsaved changes of this day.')}</div>`, async () => { go2(); }); else go2();
    });
    document.getElementById('qkClear').onclick = () => { const dt = d.date; U.d = qkDraft('0000-00-00'); U.d.date = dt; vQuick(c); };
    document.getElementById('qkCopy').onclick = () => {
      const prev = [...S.daily].filter(r => (r.date || r.id) < d.date).sort((a, b) => (b.date || b.id).localeCompare(a.date || a.id))[0];
      if (!prev || !prev.values) { toast(L('روز قبلی برای کپی پیدا نشد', 'No earlier day found')); return; }
      let n = 0; ALLP.forEach(p => { const x = prev.values[p.key]; if (x != null && x !== '' && (d.v[p.key] === '' || d.v[p.key] == null)) { d.v[p.key] = String(x); n++; } });
      if (n) { dirty(); vQuick(c); } toast(n ? L('مقادیر پر شد: ', 'Filled: ') + D(n) + L(' (از ', ' (from ') + jStr(prev.date || prev.id) + ')' : L('مقدار خالی برای پر کردن نبود', 'No empty field to fill'));
    };
    document.getElementById('qkSave').onclick = async () => {
      const values = {}; let bad = null;
      ALLP.forEach(p => {
        const raw = toEn(String(d.v[p.key] == null ? '' : d.v[p.key])).trim(); if (raw === '') { values[p.key] = null; return; }
        const n = Number(raw); if (isNaN(n)) { bad = lab(p); return; }
        if ((p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max)) { bad = lab(p) + ` (${p.min !== undefined ? p.min : ''}–${p.max !== undefined ? p.max : ''})`; return; }
        values[p.key] = n;
      });
      const cvals = {}; clOnly().forEach(p => {
        const raw = toEn(String(d.cv[p.id] == null ? '' : d.cv[p.id])).trim(); if (raw === '') { cvals[p.id] = null; return; }
        const n = Number(raw); if (isNaN(n) || (p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max)) { bad = clName(p); return; } cvals[p.id] = n;
      });
      if (bad) { toast(L('مقدار نامعتبر: ', 'Invalid value: ') + bad); return; }
      const anyD = Object.values(values).some(v => v !== null), anyC = Object.values(cvals).some(v => v !== null) || d.reason || String(d.rnote).trim();
      if (!anyD && !anyC) { toast(L('حداقل یک مقدار وارد کنید', 'Enter at least one value')); return; }
      try {
        const old = S.daily.find(r => (r.date || r.id) === d.date), oldVals = (old && old.values) || {};
        const merged = Object.assign({}, oldVals); ALLP.forEach(p => { merged[p.key] = values[p.key] !== null ? values[p.key] : (d.v[p.key] === '' ? null : oldVals[p.key]); });
        if (anyD) { await fbSet('daily', d.date, { date: d.date, values: merged, updatedAt: new Date().toISOString() }); logAct(old ? L('ویرایش اطلاعات روزانه (ورود یکجا)', 'Updated daily data (all-in-one)') : L('ثبت اطلاعات روزانه (ورود یکجا)', 'Entered daily data (all-in-one)'), jStr(d.date)); }
        /* client record: mapped parameters follow the daily value; a client value typed by hand that differs is kept */
        const ex = clRec(d.date), cv = Object.assign({}, (ex && ex.v) || {}); let kept = 0;
        clMapped().forEach(p => {
          const nv = merged[p.src]; if (nv == null) return; const ev = cv[p.id], pv = oldVals[p.src];
          if (ev == null || ev === '' || (pv != null && Number(ev) === Number(pv)) || Number(ev) === Number(nv)) cv[p.id] = nv; else kept++;
        });
        clOnly().forEach(p => { if (cvals[p.id] !== null) cv[p.id] = cvals[p.id]; else if (d.cv[p.id] === '') cv[p.id] = null; });
        const hasC = Object.values(cv).some(v => v != null && v !== '') || d.reason || String(d.rnote).trim();
        if (hasC) await fbSet('client', d.date, { date: d.date, v: cv, outageReason: d.reason || (ex && ex.outageReason) || '', outageNote: String(d.rnote || '').trim() || (ex && ex.outageNote) || '', works: (ex && ex.works) || [], note: (ex && ex.note) || '', by: (window.Role && window.Role.user && window.Role.user()) || '', updatedAt: new Date().toISOString() });
        const out = ALLP.filter(p => { const l = limOf(p.key), v = merged[p.key]; return l && v != null && ((l.max != null && v > l.max) || (l.min != null && v < l.min)); }).map(p => lab(p));
        d.dirty = false; U.d = qkDraft(d.date);
        toast(L('ذخیره شد: ثبت روزانه، نقاط نمونه‌برداری، سلامت RO و گزارش‌ها', 'Saved: daily data, sampling points, RO health and reports') + (hasC ? L(' + گزارش کارفرما', ' + client report') : '') + (kept ? L(' — ' + D(kept) + ' مقدار دستیِ گزارش کارفرما که فرق داشت تغییر نکرد', ' — ' + kept + ' hand-typed client value(s) kept') : '') + (out.length ? L(' — ⚠ خارج از حد: ', ' — ⚠ outside limit: ') + out.join('، ') : ''));
        vQuick(c);
      } catch (e) { console.error(e); }
    };
    paint();
  }

  /* =====================================================================
     REPORT CENTRE  (مرکز گزارش‌ها) — every report in one place: pick → print / PDF / Word / Excel, or a bundle
     ===================================================================== */
  function rcRange(k) {
    const R = UI.rc, jy = R.jy, jm = R.jm, jd = Math.min(R.jd, daysInJ(jy, jm));
    if (k === 'daily') { const iso = jToISO(jy, jm, jd); return { kind: k, from: iso, to: iso, label: jStr(iso), jy, jm, jd, days: [iso] }; }
    if (k === 'monthly') { const n = daysInJ(jy, jm), from = jToISO(jy, jm, 1), days = []; for (let i = 0; i < n; i++) days.push(addDays(from, i)); return { kind: k, from, to: days[n - 1], label: mName(jm) + ' ' + D(jy), jy, jm, jd: 0, days }; }
    const from = jToISO(jy, 1, 1), to = jToISO(jy, 12, daysInJ(jy, 12)); return { kind: k, from, to, label: L('سال ', 'Year ') + D(jy), jy, jm: 0, jd: 0, days: [] };
  }
  const rcKey = (rg) => rg.kind === 'daily' ? rg.from : rg.kind === 'monthly' ? rg.jy + '-' + String(rg.jm).padStart(2, '0') : String(rg.jy);
  const rcList = (title, head, rows, extra) => ({ title: lab(spec.title) + ' — ' + title, subtitle: '', meta: [[L('تعداد', 'Count'), D(rows.length)]].concat(extra || []), sections: [{ title, table: { head, rows } }] });
  const RC = () => [
    { id: 'client', ic: '📝', admin: true, own: true, fa: 'گزارش تحویلی به کارفرما', en: 'Client delivery report', kinds: ['daily', 'monthly', 'yearly'],
      d: ['تولید و خروجی کارخانه + کارهای انجام‌شده (بدون لوگو، «تهیه کننده» بالای گزارش). همیشه فایل جدا می‌شود.', 'Plant output & work done (no logo). Always a separate file.'], view: 'client',
      build: async (rg) => { const key = rg.kind === 'daily' ? 'daily-' + rg.from : rg.kind === 'monthly' ? 'monthly-' + rg.jy + '-' + String(rg.jm).padStart(2, '0') : 'yearly-' + rg.jy;
        const r = await CLX().build(rg.kind, rg, { params: clActive(), days: S.client || [], remarks: (S.clientNotes || {})[key] || '' }, clH()); r.withLogo = false; return r; }, name: (rg) => 'Client-Report-' + { daily: 'Daily', monthly: 'Monthly', yearly: 'Yearly' }[rg.kind] + '-' + rcKey(rg) },
    { id: 'full', ic: '🗂', fa: 'گزارش جامع یکپارچه', en: 'Comprehensive integrated report', kinds: ['daily', 'monthly'], d: ['همه ثبت‌ها، تعمیرات، بازدیدها و دستورکارها در بازه.', 'Every record, repair, inspection and work order in the period.'], build: (rg) => buildFull(rg), name: (rg) => spec.id + '-full-' + rcKey(rg) },
    { id: 'six', ic: '🧪', fa: 'گزارش جامع ۶ نقطه نمونه‌برداری', en: 'Six-point sampling report', kinds: ['daily', 'monthly', 'yearly'], d: ['PFD و مقایسه پارامترها در نقاط ۱ تا ۶ با حدود مجاز.', 'PFD and parameter comparison at points 1–6 with limits.'], view: 'qreport',
      build: async (rg) => { UI.qr = { mode: { daily: 'day', monthly: 'month', yearly: 'year' }[rg.kind], jy: rg.jy, jm: rg.jm || 1, jd: rg.jd || 1 }; return qBuildRep(); }, name: (rg) => spec.id + '-six-point-' + rcKey(rg) },
    { id: 'stats', ic: '📈', fa: 'آمار و نمودار همه بخش‌ها', en: 'Statistics & charts (all sections)', kinds: ['daily', 'monthly', 'yearly'], d: ['روند و میانگین همه گروه پارامترها و تعمیرات با نمودار. (روزانه = روزهای ماه، ماهانه = ماه‌های سال)', 'Trends and averages of all groups with charts.'], view: 'reports',
      build: async (rg) => { const A = UI.an, sv = { scope: A.scope, mode: A.mode, jy: A.jy, jm: A.jm }; Object.assign(A, { scope: 'all', mode: rg.kind, jy: rg.jy, jm: rg.jm || sv.jm }); try { await ensureChart(); return await getReport(); } finally { Object.assign(A, sv); } }, name: (rg) => spec.id + '-statistics-' + rg.kind + '-' + rcKey(rg) },
    { id: 'equip', ic: '⚙', fa: 'فهرست تجهیزات', en: 'Equipment register', np: true, d: ['همه تجهیزات با سریال، محل و تاریخ نصب.', 'All equipment with serial, location and install date.'],
      build: async () => rcList(L('فهرست تجهیزات', 'Equipment register'), [L('دسته', 'Category'), L('نام', 'Name'), L('سریال / پلاک', 'Serial'), L('محل نصب', 'Location'), L('تاریخ نصب', 'Install date')], [...S.equipment].sort((a, b) => a.name.localeCompare(b.name)).map(e => [catLab(e.category), e.name, e.serial || '—', e.location || '—', e.installDate ? jStr(e.installDate) : '—'])), name: () => spec.id + '-equipment' },
    { id: 'pm', ic: '📅', fa: 'بازدیدهای دوره‌ای', en: 'Periodic inspections', np: true, d: ['وضعیت، تناوب، آخرین انجام و موعد بعدی همه بازدیدها.', 'Status, interval, last done and next due.'],
      build: async () => { const stL = (k) => k === 'overdue' ? L('معوق', 'Overdue') : k === 'soon' ? L('نزدیک موعد', 'Due soon') : L('به‌روز', 'On time'); const rows = S.pm.map(p => ({ p, s: pmStat(p) })).sort((a, b) => a.s.d - b.s.d);
        return rcList(L('بازدیدهای دوره‌ای', 'Periodic inspections'), [L('وضعیت', 'Status'), L('تجهیز', 'Equipment'), L('بازدید', 'Inspection'), L('تناوب', 'Interval'), L('آخرین انجام', 'Last done'), L('موعد بعدی', 'Next due')], rows.map(({ p, s }) => [stL(s.k), eqName(p.equipmentId), p.title, freqL(p.freqDays), p.lastDone ? jStr(p.lastDone) : '—', jStr(s.due)])); }, name: () => spec.id + '-inspections' },
    { id: 'cm', ic: '🔧', fa: 'تعمیرات و خرابی‌ها', en: 'Repairs & failures', np: true, d: ['همه رکوردهای تعمیر با اقدام، تکنسین و متریال.', 'All repair records with action, technician, materials.'],
      build: async () => rcList(L('تعمیرات و خرابی‌ها', 'Repairs & failures'), [L('وضعیت', 'Status'), L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('شرح', 'Issue'), L('اقدام', 'Action'), L('تکنسین', 'Technician'), L('متریال', 'Materials')], [...S.cm].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(x => [x.status === 'open' ? L('باز', 'Open') : L('بسته‌شده', 'Closed'), jStr(x.date), eqName(x.equipmentId), x.issue || '', x.action || '', x.technician || '—', x.materials || '—'])), name: () => spec.id + '-repairs' },
    ...(spec.workOrders ? [{ id: 'wo', ic: '📋', fa: 'دستورکارها', en: 'Work orders', np: true, d: ['همه دستورکارها با وضعیت، مسئول و ساعت کار.', 'All work orders with status, assignee and hours.'],
      build: async () => rcList(L('دستورکارها', 'Work orders'), [L('شماره', 'No.'), L('وضعیت', 'Status'), L('اولویت', 'Priority'), L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('نوع', 'Type'), L('شرح', 'Description'), L('مسئول', 'Assignee'), L('مهلت', 'Due'), L('ساعت', 'Hours')], [...S.wo].sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.no).localeCompare(String(a.no))).map(w => [w.no || '—', woStatL(w.status), woPrioL(w.priority), jStr(w.date), eqName(w.equipmentId), woTypeL(w.type), w.description || '', w.doneBy || w.assignee || '—', w.dueDate ? jStr(w.dueDate) : '—', w.hours == null ? '—' : num(w.hours, 1)])), name: () => spec.id + '-work-orders' }] : []),
    { id: 'log', ic: '🕘', admin: true, fa: 'لاگ فعالیت کاربران', en: 'Activity log', np: true, d: ['۴۰۰ فعالیت آخر.', 'Latest 400 actions.'],
      build: async () => rcList(L('لاگ فعالیت', 'Activity log'), [L('تاریخ و ساعت', 'Date & time'), L('عملیات', 'Action'), L('جزئیات', 'Details')], [...S.log].sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 400).map(r => [jStr((r.at || '').slice(0, 10)) + ' ' + D((r.at || '').slice(11, 16)), r.action, r.detail || ''])), name: () => spec.id + '-activity-log' }
  ].filter(r => !r.admin || isAdminR());
  async function rcPrintPdf(rep, name) {
    const old = RK.download; let blob = null; RK.download = (b) => { blob = b; };
    try { await RK.pdf(rep, name); } finally { RK.download = old; }
    if (!blob) return; const url = URL.createObjectURL(blob), w = window.open(url, '_blank'); if (!w) RK.download(blob, name + '.pdf');
  }
  async function rcRun(ids, fmt) {
    const R = UI.rc, all = RC(), items = ids.map(i => all.find(x => x.id === i)).filter(Boolean); if (!items.length) { toast(L('گزارشی انتخاب نشده است', 'No report selected')); return; }
    const skipped = [], jobs = [];
    items.forEach(it => { const k = it.np ? 'daily' : (it.kinds.includes(R.kind) ? R.kind : null); if (!k) { skipped.push(L(it.fa, it.en)); return; } jobs.push({ it, rg: it.np ? null : rcRange(k) }); });
    if (!jobs.length) { toast(L('این نوع بازه برای گزارش‌های انتخاب‌شده پشتیبانی نمی‌شود', 'This period type is not supported by the selected reports')); return; }
    const built = []; for (const j of jobs) built.push({ j, rep: await j.it.build(j.rg), name: j.it.name(j.rg) });
    const bundle = R.merge ? built.filter(b => !b.j.it.own) : [], single = built.filter(b => !bundle.includes(b)), out = [];
    if (bundle.length > 1) {
      const rg = rcRange(R.kind), sections = []; bundle.forEach(b => { sections.push({ title: '■ ' + b.rep.title, note: b.rep.subtitle || '' }); (b.rep.sections || []).forEach(x => sections.push(x)); });
      out.push({ rep: { title: lab(spec.title) + ' — ' + L('بسته گزارش', 'Report bundle'), subtitle: rg.label, meta: [[L('گزارش‌ها', 'Reports'), bundle.map(b => b.rep.title.split(' — ').pop()).join('، ')]], sections }, name: spec.id + '-bundle-' + rcKey(rg) });
    } else bundle.forEach(b => single.push(b));
    single.forEach(b => out.push({ rep: b.rep, name: b.name }));
    for (const o of out) { if (fmt === 'print') await rcPrintPdf(o.rep, o.name); else if (fmt === 'pdf') await RK.pdf(o.rep, o.name); else if (fmt === 'word') await RK.word(o.rep, o.name); else await RK.excel(o.rep, o.name); await new Promise(r => setTimeout(r, 350)); }
    toast(L('آماده شد: ', 'Ready: ') + D(out.length) + L(' فایل', ' file(s)') + (skipped.length ? L(' — برای این بازه پشتیبانی نشد: ', ' — not available for this period: ') + skipped.join('، ') : ''));
  }
  function vRCenter(c) {
    setTitle(L('مرکز گزارش‌ها', 'Report centre'), L('همه گزارش‌ها کنار هم: انتخاب کنید و چاپ یا دانلود بگیرید', 'All reports side by side: pick, then print or download'));
    const t = isoToJ(todayISO()), R = UI.rc = UI.rc || { kind: 'monthly', jy: t.year, jm: t.month, jd: t.day, sel: [], merge: true };
    const list = RC(), cy = curJY(), st = 'padding:8px 10px;border-radius:9px;border:1px solid var(--border-strong,#c5d3dc);background:var(--panel-2,#eef5f7);color:var(--text,#0f2438);font-family:inherit;font-size:13px;';
    const sup = (it) => it.np ? true : it.kinds.includes(R.kind);
    const fmtBtns = (id) => [['print', '🖨'], ['pdf', '📄 PDF'], ['word', '📝 Word'], ['excel', '📊 Excel']].map(([k, l]) => `<button class="btn btn-sm ${k === 'pdf' ? 'btn-primary' : ''}" data-rcx="${id}|${k}" title="${k === 'print' ? esc(L('چاپ / مشاهده', 'Print / view')) : ''}">${l}</button>`).join('');
    c.dataset.view = 'rcenter';
    c.innerHTML = `<div class="card" style="padding:14px 16px;margin-bottom:12px"><div class="panel-title"><h3>${L('بازهٔ گزارش', 'Report period')}</h3></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <select id="rc_k" style="${st}">${[['daily', L('روزانه', 'Daily')], ['monthly', L('ماهانه', 'Monthly')], ['yearly', L('سالانه', 'Yearly')]].map(([k, l]) => `<option value="${k}" ${R.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <select id="rc_y" style="${st}">${Array.from({ length: 8 }, (_, i) => cy - 6 + i).map(y => `<option value="${y}" ${y === R.jy ? 'selected' : ''}>${D(y)}</option>`).join('')}</select>
          <select id="rc_m" style="${st};${R.kind === 'yearly' ? 'display:none' : ''}">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === R.jm ? 'selected' : ''}>${mName(i + 1)}</option>`).join('')}</select>
          <select id="rc_d" style="${st};${R.kind === 'daily' ? '' : 'display:none'}">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${i + 1 === R.jd ? 'selected' : ''}>${D(i + 1)}</option>`).join('')}</select></div></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px">${list.map(it => { const ok = sup(it), on = R.sel.includes(it.id) && ok;
        return `<div class="card" style="padding:12px 14px;margin:0;${ok ? '' : 'opacity:.55'}"><label style="display:flex;gap:8px;align-items:flex-start;cursor:${ok ? 'pointer' : 'not-allowed'}"><input type="checkbox" data-rcs="${it.id}" ${on ? 'checked' : ''} ${ok ? '' : 'disabled'} style="margin-top:4px"><div><div style="font-weight:800;font-size:14px">${it.ic} ${esc(L(it.fa, it.en))}</div><div style="font-size:12px;color:var(--text-muted);margin-top:2px;line-height:1.8">${esc(L(it.d[0], it.d[1]))}${it.np ? ' ' + esc(L('(کل اطلاعات؛ بدون بازه)', '(all data; no period)')) : ''}${ok ? '' : ' — ' + esc(L('برای این بازه موجود نیست', 'not available for this period'))}</div></div></label>
          <div class="toolbar" style="margin:10px 0 0;gap:6px;flex-wrap:wrap">${ok ? fmtBtns(it.id) : ''}${it.view ? `<button class="btn btn-sm btn-ghost" data-rcv="${it.view}">${it.id === 'client' ? L('ثبت و مدیریت', 'Entry & settings') : L('مشاهده', 'View')}</button>` : ''}</div></div>`; }).join('')}</div>
      <div class="card" style="padding:12px 16px;margin-top:14px;position:sticky;bottom:8px;border-inline-start:4px solid var(--mc,#1565c0)"><div style="font-weight:800;margin-bottom:6px">📦 ${L('بستهٔ گزارش', 'Report bundle')} <span class="u" id="rcCnt"></span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn btn-sm btn-ghost" id="rcAll">${L('انتخاب همه', 'Select all')}</button><button class="btn btn-sm btn-ghost" id="rcNone">${L('پاک کردن انتخاب', 'Clear')}</button>
          <label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" id="rcMerge" ${R.merge ? 'checked' : ''}> ${L('ادغام در یک فایل (گزارش کارفرما همیشه جداست)', 'Merge into one file (client report is always separate)')}</label>
          <div style="flex:1"></div>${[['print', '🖨 ' + L('چاپ', 'Print')], ['pdf', '📄 PDF'], ['word', '📝 Word'], ['excel', '📊 Excel']].map(([k, l]) => `<button class="btn ${k === 'pdf' ? 'btn-primary' : ''}" data-rcb="${k}">${l}</button>`).join('')}</div></div>`;
    const cnt = () => { document.getElementById('rcCnt').textContent = '(' + D(R.sel.filter(i => list.some(x => x.id === i && sup(x))).length) + L(' گزارش انتخاب‌شده', ' selected') + ')'; }; cnt();
    const re = () => vRCenter(c);
    [['rc_k', v => { R.kind = v; }], ['rc_y', v => { R.jy = +v; }], ['rc_m', v => { R.jm = +v; }], ['rc_d', v => { R.jd = +v; }]].forEach(([id, f]) => document.getElementById(id).onchange = (e) => { f(e.target.value); re(); });
    c.querySelectorAll('[data-rcs]').forEach(b => b.onchange = () => { R.sel = R.sel.filter(x => x !== b.dataset.rcs); if (b.checked) R.sel.push(b.dataset.rcs); cnt(); });
    document.getElementById('rcAll').onclick = () => { R.sel = list.filter(sup).map(x => x.id); re(); };
    document.getElementById('rcNone').onclick = () => { R.sel = []; re(); };
    document.getElementById('rcMerge').onchange = (e) => { R.merge = e.target.checked; };
    const busy = async (btn, fn) => { const old = btn.textContent; btn.disabled = true; btn.textContent = '…'; try { await fn(); } catch (e) { console.error(e); toast(L('خطا در ساخت گزارش — اتصال اینترنت را بررسی کنید', 'Report failed — check your connection')); } btn.disabled = false; btn.textContent = old; };
    c.querySelectorAll('[data-rcx]').forEach(b => b.onclick = () => busy(b, () => { const [id, k] = b.dataset.rcx.split('|'); return rcRun([id], k); }));
    c.querySelectorAll('[data-rcb]').forEach(b => b.onclick = () => busy(b, () => rcRun(R.sel.filter(i => list.some(x => x.id === i && sup(x))), b.dataset.rcb)));
    c.querySelectorAll('[data-rcv]').forEach(b => b.onclick = () => go(b.dataset.rcv));
  }

  /* =====================================================================
     DAILY ENTRY
     ===================================================================== */
  function vEntry(c) {
    setTitle(L('ثبت و ویرایش اطلاعات روزانه', 'Daily data entry'), L('یک رکورد برای هر روز؛ ثبت مجدد همان تاریخ، رکورد را ویرایش می‌کند', 'One record per day; saving the same date again updates that record'));
    const gsel = UI.filters.entryGroup || spec.groups[0].id;
    const g = spec.groups.find(x => x.id === gsel) || spec.groups[0];
    const rows = [...S.daily].sort((a, b) => (b.date || b.id).localeCompare(a.date || a.id));
    c.innerHTML = `
      <div class="toolbar"><button class="btn btn-primary" id="addDay">＋ ${L('ثبت اطلاعات روز', 'Enter day data')}</button>
        <div class="seg" id="entG">${spec.groups.map(x => `<button class="btn btn-sm ${x.id === g.id ? 'btn-primary' : 'btn-ghost'}" data-g="${x.id}">${esc(lab(x))}</button>`).join('')}</div>
        <div style="flex:1"></div><div id="entExp">${RK.exportBarHTML()}</div></div>
      <div class="card" style="padding:0;"><div class="table-wrap" style="max-height:62vh;overflow:auto;border:none;"><table>
        <thead><tr><th>${L('تاریخ', 'Date')}</th>${g.params.map(p => `<th>${esc(lab(p))} ${p.unit ? `<span style="font-weight:400">(${esc(p.unit)})</span>` : ''}</th>`).join('')}<th></th></tr></thead>
        <tbody>${rows.length ? rows.map(r => `<tr><td class="cell-strong cell-mono">${jStr(r.date || r.id)}</td>${g.params.map(p => { const v = (r.values || {})[p.key]; return `<td class="cell-mono">${v === null || v === undefined || v === '' ? '—' : fmtP(p, Number(v))}</td>`; }).join('')}
          <td><div class="row-actions"><span class="icon-sm" data-e="${r.id}" title="${L('ویرایش', 'Edit')}">✎</span><span class="icon-sm" data-d="${r.id}" title="${L('حذف', 'Delete')}">🗑</span></div></td></tr>`).join('') : `<tr><td colspan="${g.params.length + 2}"><div class="empty"><h4>${L('رکوردی ثبت نشده است', 'No records yet')}</h4></div></td></tr>`}</tbody></table></div></div>`;
    document.getElementById('addDay').onclick = () => go('quick');
    c.querySelectorAll('#entG [data-g]').forEach(b => b.onclick = () => { UI.filters.entryGroup = b.dataset.g; vEntry(c); });
    c.querySelectorAll('[data-e]').forEach(b => b.onclick = () => dayForm(S.daily.find(r => r.id === b.dataset.e)));
    c.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const r = S.daily.find(x => x.id === b.dataset.d); confirmDel(L('رکورد روز ', 'Delete record of ') + jStr(r.date || r.id) + L(' حذف شود؟', '?'), async () => { await fbDel('daily', r.id); logAct(L('حذف اطلاعات روزانه', 'Deleted daily data'), jStr(r.date || r.id)); toast(L('حذف شد', 'Deleted')); }); });
    RK.bindExport(document.getElementById('entExp'), async () => ({ title: lab(spec.title) + ' — ' + L('اطلاعات روزانه', 'Daily data'), subtitle: lab(g), meta: [[L('تعداد رکورد', 'Records'), D(rows.length)]],
      sections: [{ title: lab(g), table: { head: [L('تاریخ', 'Date'), ...g.params.map(p => lab(p) + (p.unit ? ` (${p.unit})` : ''))], rows: rows.map(r => [jStr(r.date || r.id), ...g.params.map(p => { const v = (r.values || {})[p.key]; return v === null || v === undefined || v === '' ? '—' : fmtP(p, Number(v)); })]) } }] }),
      () => spec.id + '-daily-' + g.id, toast);
  }
  function dayForm(existing) {
    const iso = existing ? (existing.date || existing.id) : todayISO();
    const html = dateField('f_date', L('تاریخ (شمسی)', 'Date (Jalali)'), iso) +
      `<div id="dayHint" class="notice" style="display:none;margin:0;">ℹ️ ${L('برای این تاریخ قبلاً اطلاعات ثبت شده؛ ذخیره، آن را ویرایش می‌کند.', 'A record already exists for this date; saving will update it.')}</div>` +
      spec.groups.map(g => `<div class="fgroup"><div class="fg-title">${esc(lab(g))}</div><div class="field-row">${g.params.map(p => {
        const v = existing && existing.values ? existing.values[p.key] : '';
        return fNum('f_' + p.key, `${esc(lab(p))}${p.unit ? `<span class="u">(${esc(p.unit)})</span>` : ''}`, v === undefined || v === null ? '' : v, `${p.min !== undefined ? `min="${p.min}"` : ''} ${p.max !== undefined ? `max="${p.max}"` : ''}`);
      }).join('')}</div></div>`).join('');
    modal(existing ? L('ویرایش اطلاعات روز', 'Edit day data') : L('ثبت اطلاعات روز', 'Enter day data'), html, async (m) => {
      const date = dateVal(m, 'f_date'); const values = {}; let bad = null;
      ALLP.forEach(p => {
        const raw = toEn(gv(m, 'f_' + p.key)).trim();
        if (raw === '') { values[p.key] = null; return; }
        const n = Number(raw); if (isNaN(n)) { bad = lab(p); return; }
        if ((p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max)) { bad = lab(p) + ` (${p.min !== undefined ? p.min : ''}–${p.max !== undefined ? p.max : ''})`; return; }
        values[p.key] = n;
      });
      if (bad) { toast(L('مقدار نامعتبر: ', 'Invalid value: ') + bad); return false; }
      if (Object.values(values).every(v => v === null)) { toast(L('حداقل یک مقدار وارد کنید', 'Enter at least one value')); return false; }
      const old = S.daily.find(r => (r.date || r.id) === date);
      const merged = Object.assign({}, old && old.values ? old.values : {}, existing || !old ? values : values);
      await fbSet('daily', date, { date, values: merged, updatedAt: new Date().toISOString() });
      logAct(old ? L('ویرایش اطلاعات روزانه', 'Updated daily data') : L('ثبت اطلاعات روزانه', 'Entered daily data'), jStr(date));
      const lim = ((S.alerts && S.alerts.limits) || {})[spec.prefix.replace('_', '')] || {};
      const out = ALLP.filter(p => { const l = lim[p.key], v = merged[p.key]; return l && v != null && ((l.max != null && v > l.max) || (l.min != null && v < l.min)); }).map(p => lab(p));
      toast(out.length ? L('ذخیره شد — ⚠ خارج از حد مجاز: ', 'Saved — ⚠ outside limit: ') + out.join('، ') : L('ذخیره شد', 'Saved'));
    });
    const chk = () => { const m = document.querySelector('.modal'); if (!m || !m.querySelector('#f_date')) return; const d = dateVal(m, 'f_date'); const ex = S.daily.find(r => (r.date || r.id) === d); m.querySelector('#dayHint').style.display = (ex && !existing) ? '' : 'none'; if (ex && !existing) { ALLP.forEach(p => { const el = m.querySelector('#f_' + p.key); if (el && el.value === '' && ex.values && ex.values[p.key] != null) el.value = ex.values[p.key]; }); } };
    document.querySelectorAll('#f_date select').forEach(s => s.addEventListener('change', chk)); chk();
  }

  /* =====================================================================
     CLIENT DELIVERY REPORT  (گزارش تحویلی به کارفرما)
     daily entry of the plant output / production figures + manual list of the work done;
     exports (PDF / Word / Excel) daily · monthly · yearly — plain, no logo
     ===================================================================== */
  const CLX = () => window.SWRO_CLIENT;
  const clParams = () => CLX().merge(((S.clientCfg || {}).params) || []);
  const clActive = () => clParams().filter(p => p.on !== false);
  const clName = (p) => isFa() ? p.fa : (p.en || p.fa);
  const clRec = (iso) => (S.client || []).find(r => (r.date || r.id) === iso);
  function clDraftFor(iso) {
    const r = clRec(iso) || {}, v = {};
    Object.keys(r.v || {}).forEach(k => { v[k] = r.v[k] == null ? '' : String(r.v[k]); });
    return { date: iso, v, reason: r.outageReason || '', rnote: r.outageNote || '', works: (r.works || []).slice(), note: r.note || '', dirty: false };
  }
  function clH() {
    return { fa: isFa(), L, D, num, jStr, mName, isoToJ, jToISO, daysInJ, plant: lab(spec.title),
      chart: async (cfg) => { try { return await RK.chartImage(cfg, 900, 320); } catch (e) { return ''; } },
      barCfg: (labels, label, data, color) => chartCfg('bar', labels, [bar(label, data, color)]),
      lineCfg: (labels, label, data, color) => chartCfg('line', labels, [line(label, data, color)], { zero: false }) };
  }
  function vClient(c) {
    const a = document.activeElement;
    if (c.dataset.view === 'client' && UI.cl && ((UI.cl.draft && UI.cl.draft.dirty) || (UI.cl.exp && UI.cl.exp.rd)) && a && c.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;   // do not disturb typing
    clRender(c);
  }
  function clRender(c) {
    setTitle(L('گزارش تحویلی به کارفرما', 'Client delivery report'), L('ثبت روزانهٔ تولید و خروجی کارخانه و دریافت گزارش روزانه، ماهانه و سالانه', 'Daily record of plant output & production, with daily / monthly / yearly reports'));
    const t = isoToJ(todayISO()), U = UI.cl = UI.cl || { exp: { kind: 'monthly', jy: t.year, jm: t.month, jd: t.day } };
    if (!U.draft || !U.draft.dirty) U.draft = clDraftFor(U.draft ? U.draft.date : todayISO());
    const d = U.draft, ps = clActive(), all = clParams(), admin = isAdminR(), ex = U.exp;
    const rkey = () => ex.kind === 'daily' ? 'daily-' + jToISO(ex.jy, ex.jm, Math.min(ex.jd, daysInJ(ex.jy, ex.jm))) : ex.kind === 'monthly' ? 'monthly-' + ex.jy + '-' + String(ex.jm).padStart(2, '0') : 'yearly-' + ex.jy;
    if (ex.rk !== rkey()) { ex.rk = rkey(); ex.rd = false; ex.rt = (S.clientNotes || {})[ex.rk] || ''; } else if (!ex.rd) ex.rt = (S.clientNotes || {})[ex.rk] || '';
    if (ex.logo === undefined) ex.logo = false;
    const existing = clRec(d.date);
    const reasons = [['', L('— بدون خاموشی / نامشخص —', '— none / unspecified —')]].concat(Object.keys(CLX().REASON).map(k => [k, L(CLX().REASON[k][0], CLX().REASON[k][1])]));
    const worksHTML = d.works.map((w, i) => `<div class="cl-work"><span class="cl-wn">${D(i + 1)}</span><input type="text" data-w="${i}" value="${esc(w)}" placeholder="${esc(L('شرح کار انجام‌شده…', 'Work description…'))}"><span class="icon-sm" data-wd="${i}" title="${L('حذف', 'Delete')}">🗑</span></div>`).join('');
    const rows = [...(S.client || [])].sort((x, y) => (y.date || y.id).localeCompare(x.date || x.id)).slice(0, 31);
    const prodP = ps.find(p => p.id === 'prod');
    const st = 'padding:8px 10px;border-radius:9px;border:1px solid var(--border-strong,#c5d3dc);background:var(--panel-2,#eef5f7);color:var(--text,#0f2438);font-family:inherit;font-size:13px;';
    const years = []; for (let y = t.year - 6; y <= t.year + 1; y++) years.push(y);
    c.dataset.view = 'client';
    c.innerHTML = `
      <div class="card" style="padding:16px 18px;">
        <div class="panel-title"><h3>📝 ${L('ثبت اطلاعات روز', 'Record of the day')}</h3>
          <div class="toolbar" style="margin:0"><button class="btn btn-sm" id="clPull" title="${esc(L('مقادیر خالی را از «ثبت اطلاعات روزانه» پر می‌کند', 'Fills empty values from the daily data entry'))}">⇩ ${L('دریافت از ثبت روزانه', 'Fill from daily data')}</button>
          ${admin ? `<button class="btn btn-sm" id="clParams">⚙ ${L('مدیریت پارامترها', 'Manage parameters')} <span class="u">(${D(ps.length)}/${D(all.length)})</span></button>` : ''}</div></div>
        ${dateField('cl_date', L('تاریخ (شمسی)', 'Date (Jalali)'), d.date)}
        <div class="notice" id="clHint" style="margin:0 0 10px;display:${existing && !d.dirty ? '' : 'none'}">ℹ️ ${L('برای این تاریخ قبلاً اطلاعات ثبت شده؛ ذخیره، آن را ویرایش می‌کند.', 'A record already exists for this date; saving will update it.')}</div>
        <div class="fgroup"><div class="fg-title">${L('پارامترهای روزانه', 'Daily parameters')}</div>
          <div class="field-row">${ps.map(p => `<div class="field"><label>${esc(clName(p))}${p.unit ? `<span class="u">(${esc(p.unit)})</span>` : ''}</label><input type="number" inputmode="decimal" step="any" data-cp="${esc(p.id)}" value="${esc(d.v[p.id] == null ? '' : d.v[p.id])}" ${p.min !== undefined ? `min="${p.min}"` : ''} ${p.max !== undefined ? `max="${p.max}"` : ''}></div>`).join('') || `<div style="color:var(--text-muted);font-size:13px">${L('هیچ پارامتری فعال نیست.', 'No parameter is enabled.')}</div>`}</div></div>
        <div class="fgroup"><div class="fg-title">${L('خاموشی (قطع برق یا درخواست کارفرما)', 'Shutdown (power cut or client request)')}</div>
          <div class="field-row"><div class="field"><label>${L('علت خاموشی', 'Reason')}</label><select data-f="reason">${reasons.map(r => `<option value="${esc(r[0])}" ${r[0] === d.reason ? 'selected' : ''}>${esc(r[1])}</option>`).join('')}</select></div>
          <div class="field"><label>${L('توضیح خاموشی (اختیاری)', 'Shutdown note (optional)')}</label><input type="text" data-f="rnote" value="${esc(d.rnote)}"></div></div></div>
        <div class="fgroup"><div class="fg-title">${L('کارهای انجام‌شده (ورود دستی)', 'Work carried out (manual list)')}</div>
          <div id="clWorks">${worksHTML}</div>
          <div class="toolbar" style="margin-top:8px"><button class="btn btn-sm" id="clWadd">＋ ${L('افزودن کار', 'Add item')}</button><button class="btn btn-sm btn-ghost" id="clWwo">⇩ ${L('دستورکارهای انجام‌شدهٔ این روز', 'Work orders completed this day')}</button></div></div>
        <div class="field"><label>${L('توضیحات (اختیاری)', 'Remarks (optional)')}</label><textarea data-f="note">${esc(d.note)}</textarea></div>
        <div class="toolbar"><button class="btn btn-primary" id="clSave">💾 ${L('ذخیره اطلاعات روز', 'Save the day')}</button></div>
      </div>
      <div class="card" style="padding:0;margin-top:14px;"><div class="panel-title" style="padding:12px 16px 0"><h3>${L('آخرین روزهای ثبت‌شده', 'Latest recorded days')}</h3></div>
        <div class="table-wrap" style="border:none;max-height:44vh;overflow:auto;"><table><thead><tr><th>${L('تاریخ', 'Date')}</th>${prodP ? `<th>${esc(clName(prodP))} ${prodP.unit ? `<span style="font-weight:400">(${esc(prodP.unit)})</span>` : ''}</th>` : ''}<th>${L('پارامتر ثبت‌شده', 'Values')}</th><th>${L('کارها', 'Work items')}</th><th></th></tr></thead>
        <tbody>${rows.length ? rows.map(r => { const nv = Object.values(r.v || {}).filter(x => x !== null && x !== '' && x !== undefined).length; return `<tr><td class="cell-strong cell-mono">${jStr(r.date || r.id)}</td>${prodP ? `<td class="cell-mono">${(r.v || {}).prod == null ? '—' : num(r.v.prod, prodP.dec)}</td>` : ''}<td class="cell-mono">${D(nv)}</td><td class="cell-mono">${D((r.works || []).length)}</td>
          <td><div class="cl-act"><span class="icon-sm" data-ce="${esc(r.id)}" title="${L('ویرایش', 'Edit')}">✎</span>${admin ? `<span class="icon-sm" data-cd="${esc(r.id)}" title="${L('حذف', 'Delete')}">🗑</span>` : ''}</div></td></tr>`; }).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px">${L('هنوز روزی ثبت نشده است.', 'No day recorded yet.')}</td></tr>`}</tbody></table></div></div>
      ${admin ? `<div class="card" style="padding:14px 16px;margin-top:14px;border-inline-start:4px solid var(--mc,#1565c0)">
        <div style="font-weight:800;font-size:14px;margin-bottom:4px">📑 ${L('خروجی گزارش (بدون لوگو)', 'Report export (no logo)')}</div>
        <div style="font-size:12px;color:var(--text-muted,#52708a);margin-bottom:10px;line-height:1.9">${L('بالای گزارش: «تهیه کننده: محمدرضا رستم پور». فقط پارامترهای فعال در گزارش می‌آید.', 'The report starts with “Prepared by: Mohammad Reza Rostampour”. Only the enabled parameters are included.')}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center" id="clExp">
          <select id="ce_kind" style="${st}"><option value="daily" ${ex.kind === 'daily' ? 'selected' : ''}>${L('روزانه', 'Daily')}</option><option value="monthly" ${ex.kind === 'monthly' ? 'selected' : ''}>${L('ماهانه', 'Monthly')}</option><option value="yearly" ${ex.kind === 'yearly' ? 'selected' : ''}>${L('سالانه', 'Yearly')}</option></select>
          <select id="ce_y" style="${st}">${years.map(y => `<option value="${y}" ${y === ex.jy ? 'selected' : ''}>${D(y)}</option>`).join('')}</select>
          <select id="ce_m" style="${st}">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === ex.jm ? 'selected' : ''}>${mName(i + 1)}</option>`).join('')}</select>
          <select id="ce_d" style="${st}">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${i + 1 === ex.jd ? 'selected' : ''}>${D(i + 1)}</option>`).join('')}</select>
          <button class="btn btn-primary" data-ce-x="pdf">📄 PDF</button><button class="btn" data-ce-x="word">📝 Word</button><button class="btn" data-ce-x="excel">📊 Excel</button>
          <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer"><input type="checkbox" id="ce_logo" ${ex.logo ? 'checked' : ''}> ${L('با لوگو (PDF / Word)', 'With logo (PDF / Word)')}</label></div>
        <div class="field" style="margin:12px 0 0"><label>${L('توضیحات کلی (آخر گزارش — برای همین بازه ذخیره می‌شود؛ خالی = در گزارش نمی‌آید)', 'General remarks (end of the report — saved for this period; empty = not printed)')}</label><textarea id="ce_rem" rows="3" placeholder="${esc(L('توضیحاتی که می‌خواهید برای کارفرما در انتهای گزارش بیاید…', 'Remarks for the client at the end of the report…'))}">${esc(ex.rt)}</textarea></div></div>` : ''}`;

    /* ---- form wiring (every edit goes to the draft, so a background refresh never loses typing) ---- */
    const dirty = () => { d.dirty = true; };
    c.querySelectorAll('[data-cp]').forEach(i => i.oninput = () => { d.v[i.dataset.cp] = i.value; dirty(); });
    c.querySelectorAll('[data-f]').forEach(i => { i.oninput = i.onchange = () => { d[i.dataset.f] = i.value; dirty(); }; });
    c.querySelectorAll('[data-w]').forEach(i => i.oninput = () => { d.works[+i.dataset.w] = i.value; dirty(); });
    c.querySelectorAll('[data-wd]').forEach(b => b.onclick = () => { d.works.splice(+b.dataset.wd, 1); dirty(); clRender(c); });
    document.getElementById('clWadd').onclick = () => { d.works.push(''); dirty(); clRender(c); const ins = c.querySelectorAll('[data-w]'); if (ins.length) ins[ins.length - 1].focus(); };
    document.getElementById('clWwo').onclick = () => {
      const list = (S.wo || []).filter(w => w.status === 'done' && String(w.completedAt || '').slice(0, 10) === d.date).map(w => String(w.description || '').trim()).filter(Boolean);
      const add = list.filter(x => !d.works.includes(x));
      if (!add.length) { toast(L('دستورکار انجام‌شده‌ای برای این روز یافت نشد', 'No completed work order found for this day')); return; }
      d.works.push(...add); dirty(); clRender(c); toast(L('دستورکارهای انجام‌شده افزوده شد: ', 'Added: ') + D(add.length));
    };
    const loadDate = (iso) => { U.draft = clDraftFor(iso); clRender(c); };
    c.querySelectorAll('#cl_date select').forEach(s => s.onchange = () => {
      const iso = dateVal(c, 'cl_date');
      if (iso === d.date) return;
      if (d.dirty) { modal(L('تغییرات ذخیره‌نشده', 'Unsaved changes'), `<div style="font-size:14px">${L('تغییرات این روز ذخیره نشده است. با رفتن به تاریخ دیگر دور ریخته می‌شود.', 'The changes of this day are not saved and will be discarded.')}</div>`, async () => { loadDate(iso); }, { saveLabel: L('دور ریختن و رفتن', 'Discard & go') }); const dl = document.getElementById('cl_date'); if (dl) { const p = isoToJ(d.date); dl.querySelector('[data-p=y]').value = p.year; dl.querySelector('[data-p=m]').value = p.month; dl.querySelector('[data-p=d]').value = p.day; } return; }
      loadDate(iso);
    });
    document.getElementById('clPull').onclick = () => {
      const r = S.daily.find(x => (x.date || x.id) === d.date);
      if (!r || !r.values) { toast(L('برای این روز در «ثبت اطلاعات روزانه» چیزی ثبت نشده', 'Nothing in the daily data entry for this day')); return; }
      let n = 0; ps.forEach(p => { const v = p.src ? r.values[p.src] : null; if (v !== null && v !== undefined && v !== '' && (d.v[p.id] === undefined || d.v[p.id] === '')) { d.v[p.id] = String(v); n++; } });
      if (n) { dirty(); clRender(c); } toast(n ? L('مقادیر دریافت شد: ', 'Values filled: ') + D(n) : L('مقدار خالی برای پر کردن نبود', 'No empty value to fill'));
    };
    document.getElementById('clSave').onclick = async () => {
      const values = Object.assign({}, (existing && existing.v) || {}); let bad = null;
      ps.forEach(p => {
        const raw = toEn(String(d.v[p.id] == null ? '' : d.v[p.id])).trim();
        if (raw === '') { values[p.id] = null; return; }
        const n = Number(raw); if (isNaN(n)) { bad = clName(p); return; }
        if ((p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max)) { bad = clName(p) + ` (${p.min !== undefined ? p.min : ''}–${p.max !== undefined ? p.max : ''})`; return; }
        values[p.id] = n;
      });
      if (bad) { toast(L('مقدار نامعتبر: ', 'Invalid value: ') + bad); return; }
      const works = d.works.map(w => String(w || '').trim()).filter(Boolean);
      if (Object.values(values).every(v => v === null || v === undefined) && !works.length && !String(d.note).trim()) { toast(L('حداقل یک مقدار یا کار وارد کنید', 'Enter at least one value or work item')); return; }
      try {
        await fbSet('client', d.date, { date: d.date, v: values, outageReason: d.reason || '', outageNote: String(d.rnote || '').trim(), works, note: String(d.note || '').trim(), by: (window.Role && window.Role.user && window.Role.user()) || '', updatedAt: new Date().toISOString() });
        logAct(existing ? L('ویرایش گزارش تحویلی کارفرما', 'Updated client report') : L('ثبت گزارش تحویلی کارفرما', 'Entered client report'), jStr(d.date));
        U.draft.dirty = false; toast(L('ذخیره شد', 'Saved'));
        clRender(c);
      } catch (e) { console.error(e); }
    };
    c.querySelectorAll('[data-ce]').forEach(b => b.onclick = () => { if (d.dirty) { toast(L('ابتدا تغییرات فعلی را ذخیره کنید', 'Save the current changes first')); return; } loadDate(b.dataset.ce); try { window.scrollTo(0, 0); c.scrollTop = 0; } catch (e) { } });
    c.querySelectorAll('[data-cd]').forEach(b => b.onclick = () => confirmDel(L('گزارش روز ', 'Delete client report of ') + jStr(b.dataset.cd) + L(' حذف شود؟', '?'), async () => { await fbDel('client', b.dataset.cd); logAct(L('حذف گزارش تحویلی کارفرما', 'Deleted client report'), jStr(b.dataset.cd)); if (U.draft.date === b.dataset.cd) U.draft = clDraftFor(b.dataset.cd); }));
    const pm = document.getElementById('clParams'); if (pm) pm.onclick = clParamsModal;

    /* ---- export ---- */
    const kindEl = document.getElementById('ce_kind');
    if (kindEl) {
      const sync = () => { document.getElementById('ce_m').style.display = kindEl.value === 'yearly' ? 'none' : ''; document.getElementById('ce_d').style.display = kindEl.value === 'daily' ? '' : 'none'; };
      const remEl = document.getElementById('ce_rem'), logoEl = document.getElementById('ce_logo');
      const saveRem = async () => {
        if (!ex.rd) return; const key = ex.rk, text = ex.rt.trim();
        try { await quick(setDoc(doc(db, 'settings', 'clientNotes'), { [key]: text, updatedAt: new Date().toISOString() }, { merge: true })); S.clientNotes = Object.assign({}, S.clientNotes, { [key]: text }); ex.rd = false; } catch (e) { console.error(e); toast(L('توضیحات ذخیره نشد', 'Remarks not saved')); }
      };
      remEl.oninput = () => { ex.rt = remEl.value; ex.rd = true; };
      remEl.onchange = saveRem;
      logoEl.onchange = () => { ex.logo = logoEl.checked; };
      ['ce_kind', 'ce_y', 'ce_m', 'ce_d'].forEach(id => document.getElementById(id).onchange = async () => { await saveRem(); ex.kind = kindEl.value; ex.jy = +document.getElementById('ce_y').value; ex.jm = +document.getElementById('ce_m').value; ex.jd = +document.getElementById('ce_d').value; sync(); clRender(c); });
      sync();
      c.querySelectorAll('[data-ce-x]').forEach(btn => btn.onclick = async () => {
        const k = btn.dataset.ceX, old = btn.textContent; btn.disabled = true; btn.textContent = '…';
        try {
          const kind = kindEl.value, jy = +document.getElementById('ce_y').value, jm = +document.getElementById('ce_m').value, jd = Math.min(+document.getElementById('ce_d').value, daysInJ(jy, jm));
          let rg;
          if (kind === 'daily') { const iso = jToISO(jy, jm, jd); rg = { kind, from: iso, to: iso, label: jStr(iso), jy, jm, jd }; }
          else if (kind === 'monthly') rg = { kind, from: jToISO(jy, jm, 1), to: jToISO(jy, jm, daysInJ(jy, jm)), label: mName(jm) + ' ' + D(jy), jy, jm, jd: 0 };
          else rg = { kind, from: jToISO(jy, 1, 1), to: jToISO(jy, 12, daysInJ(jy, 12)), label: L('سال ', 'Year ') + D(jy), jy, jm: 0, jd: 0 };
          await saveRem();
          const rep = await CLX().build(kind, rg, { params: clActive(), days: S.client || [], remarks: ex.rt }, clH());
          rep.withLogo = !!ex.logo;
          const name = 'Client-Report-' + { daily: 'Daily', monthly: 'Monthly', yearly: 'Yearly' }[kind] + '-' + (kind === 'daily' ? rg.from : kind === 'monthly' ? jy + '-' + String(jm).padStart(2, '0') : jy);
          if (k === 'pdf') await RK.pdf(rep, name); else if (k === 'word') await RK.word(rep, name); else await RK.excel(rep, name);
          toast(L('گزارش آماده شد', 'Report ready'));
        } catch (e) { console.error(e); toast(L('خطا در ساخت گزارش — اتصال اینترنت را بررسی کنید', 'Report failed — check your connection')); }
        btn.disabled = false; btn.textContent = old;
      });
    }
  }

  /* parameter manager: enable / disable, rename, unit, decimals, aggregation, order, add / delete own parameters */
  function clParamsModal() {
    if (!isAdminR()) return;
    const aggs = CLX().AGG;
    const rowH = (p) => `<tr data-id="${esc(p.id)}" data-b="${p.builtin ? 1 : 0}"><td style="text-align:center"><input type="checkbox" class="po" ${p.on !== false ? 'checked' : ''}></td>
      <td><input type="text" class="pf" value="${esc(p.fa)}" style="min-width:130px"></td><td><input type="text" class="pe" value="${esc(p.en || '')}" placeholder="English" style="min-width:110px"></td>
      <td><input type="text" class="pu" value="${esc(p.unit || '')}" style="width:68px"></td><td><input type="number" class="pd" min="0" max="6" value="${p.dec}" style="width:56px"></td>
      <td><select class="pa">${Object.keys(aggs).map(k => `<option value="${k}" ${p.agg === k ? 'selected' : ''}>${esc(L(aggs[k][0], aggs[k][1]))}</option>`).join('')}</select></td>
      <td style="white-space:nowrap"><span class="icon-sm" data-mv="-1" title="↑">▲</span><span class="icon-sm" data-mv="1" title="↓">▼</span>${p.builtin ? '' : `<span class="icon-sm" data-rm="1" title="${L('حذف', 'Delete')}">🗑</span>`}</td></tr>`;
    const body = `<div class="notice" style="margin-bottom:10px">ℹ️ <div>${L('تیک = پارامتر در فرم ثبت و گزارش‌ها بیاید. با برداشتن تیک، پارامتر غیرفعال می‌شود و در گزارش نمی‌آید (مقادیر قبلی حفظ می‌شود). پارامتر جدید با نام، واحد و نحوهٔ جمع‌بندی (میانگین / مجموع / آخرین) اضافه کنید.', 'Tick = the parameter appears in the entry form and reports. Untick to disable it (stored values are kept). Add a new parameter with its name, unit and aggregation (average / total / last).')}</div></div>
      <div class="table-wrap" style="max-height:52vh;overflow:auto"><table><thead><tr><th>${L('فعال', 'On')}</th><th>${L('نام (فارسی)', 'Name (FA)')}</th><th>${L('نام انگلیسی', 'Name (EN)')}</th><th>${L('واحد', 'Unit')}</th><th>${L('اعشار', 'Dec.')}</th><th>${L('جمع‌بندی ماهانه/سالانه', 'Monthly / yearly')}</th><th></th></tr></thead><tbody id="pmBody">${clParams().map(rowH).join('')}</tbody></table></div>
      <div class="toolbar" style="margin-top:10px"><button class="btn btn-sm" id="pmAdd">＋ ${L('پارامتر جدید', 'New parameter')}</button></div>`;
    modal(L('مدیریت پارامترهای گزارش تحویلی', 'Client report parameters'), body, async (m) => {
      const out = []; let bad = false;
      m.querySelectorAll('#pmBody tr').forEach(tr => {
        const fa = tr.querySelector('.pf').value.trim(); if (!fa) { bad = true; return; }
        out.push({ id: tr.dataset.id, fa, en: tr.querySelector('.pe').value.trim(), unit: tr.querySelector('.pu').value.trim(), dec: Math.max(0, Math.min(6, parseInt(toEn(tr.querySelector('.pd').value), 10) || 0)), agg: tr.querySelector('.pa').value, on: tr.querySelector('.po').checked });
      });
      if (bad) { toast(L('نام پارامتر نباید خالی باشد', 'Parameter name must not be empty')); return false; }
      const cfg = { params: out, updatedAt: new Date().toISOString() };
      await quick(setDoc(doc(db, 'settings', 'clientReport'), cfg));
      S.clientCfg = cfg; logAct(L('ویرایش پارامترهای گزارش تحویلی', 'Client report parameters changed'), D(out.filter(p => p.on).length) + '/' + D(out.length));
      toast(L('پارامترها ذخیره شد', 'Parameters saved')); renderCurrent();
    });
    const m = document.querySelector('.modal'), tb = m.querySelector('#pmBody');
    m.querySelector('#pmAdd').onclick = () => {
      const id = 'c' + Date.now().toString(36); tb.insertAdjacentHTML('beforeend', rowH({ id, fa: '', en: '', unit: '', dec: 2, agg: 'avg', on: true, builtin: false }));
      const last = tb.lastElementChild; last.querySelector('.pf').focus(); last.scrollIntoView({ block: 'nearest' });
    };
    tb.onclick = (e) => {
      const t = e.target, tr = t.closest('tr'); if (!tr) return;
      if (t.dataset.rm) tr.remove();
      else if (t.dataset.mv) { const dir = +t.dataset.mv; if (dir < 0 && tr.previousElementSibling) tb.insertBefore(tr, tr.previousElementSibling); else if (dir > 0 && tr.nextElementSibling) tb.insertBefore(tr.nextElementSibling, tr); }
    };
  }

  /* =====================================================================
     REPORTS / ANALYTICS
     ===================================================================== */
  function groupStats(g) {
    const A = UI.an, bk = buckets(A.mode, A.jy, A.jm);
    const gp = g.derived ? ALLP : g.params;
    const per = bk.map(b => { const rs = recsIn(b); const o = {}; gp.forEach(p => o[p.key] = aggregate(p, rs)); o._days = rs.length; return o; });
    const allRecs = S.daily.filter(r => { const d = r.date || r.id; return d >= bk[0].from && d <= bk[bk.length - 1].to; }).sort((a, b) => (a.date || a.id).localeCompare(b.date || b.id));
    const tot = {}; gp.forEach(p => tot[p.key] = aggregate(p, allRecs));
    const derivedVals = per.map(o => { const dv = {}; (g.derived || []).forEach(d => { const base = {}; g.params.forEach(p => base[p.key] = o[p.key] ? o[p.key].v : null); ALLP.forEach(p => { if (!(p.key in base)) { base[p.key] = null; } }); const val = d.fn(base); dv[d.key] = (val === null || val === undefined || !isFinite(val)) ? null : val; }); return dv; });
    const derivedTot = {}; (g.derived || []).forEach(d => { const base = {}; ALLP.forEach(p => base[p.key] = tot[p.key] ? tot[p.key].v : null); const val = d.fn(base); derivedTot[d.key] = (val === null || val === undefined || !isFinite(val)) ? null : val; });
    return { bk, per, tot, derivedVals, derivedTot, allRecs };
  }
  function buildGroup(g) {
    const st = groupStats(g), labels = st.bk.map(b => b.label);
    const kpis = [];
    g.params.forEach(p => {
      const t = st.tot[p.key]; if (!t) { kpis.push({ label: lab(p), value: '—', unit: unitOf(p) }); return; }
      if (p.agg === 'sum') kpis.push({ label: lab(p) + ' — ' + L('مجموع', 'Total'), value: fmtP(p, t.sum), unit: unitOf(p) }, { label: lab(p) + ' — ' + L('میانگین روزانه', 'Daily avg'), value: fmtP(p, t.avg), unit: unitOf(p) });
      else kpis.push({ label: lab(p) + ' — ' + L('میانگین', 'Average'), value: fmtP(p, t.avg), unit: unitOf(p) }, { label: lab(p) + ' — ' + L('کمینه / بیشینه', 'Min / Max'), value: fmtP(p, t.min) + ' / ' + fmtP(p, t.max), unit: unitOf(p) });
    });
    (g.derived || []).forEach(d => kpis.push({ label: lab(d), value: st.derivedTot[d.key] == null ? '—' : num(st.derivedTot[d.key], d.dec !== undefined ? d.dec : 1), unit: d.unit || '' }));
    const head = [L('بازه', 'Period'), ...g.params.map(p => lab(p) + (p.unit ? ` (${p.unit})` : '') + (p.agg === 'sum' ? ' Σ' : p.agg === 'last' ? ' ⟲' : ' ⌀')), ...(g.derived || []).map(d => lab(d) + (d.unit ? ` (${d.unit})` : '')), L('روزهای ثبت‌شده', 'Days')];
    const rows = st.bk.map((b, i) => [b.full, ...g.params.map(p => st.per[i][p.key] ? fmtP(p, st.per[i][p.key].v) : '—'), ...(g.derived || []).map(d => st.derivedVals[i][d.key] == null ? '—' : num(st.derivedVals[i][d.key], d.dec !== undefined ? d.dec : 1)), D(st.per[i]._days)]);
    const charts = (g.charts || []).map(cd => ({ title: lab(cd.title), type: cd.type || 'line', cfg: () => {
      const sets = cd.series.map((k, j) => {
        const isDer = (g.derived || []).some(d => d.key === k);
        const p = isDer ? g.derived.find(d => d.key === k) : PBY[k];
        const data = st.per.map((o, i) => isDer ? st.derivedVals[i][k] : (o[k] ? Number(o[k].v.toFixed(3)) : null));
        const color = (cd.colors && cd.colors[j]) || PAL[j % PAL.length];
        return cd.type === 'bar' ? bar(lab(p) + (p.unit ? ` (${p.unit})` : ''), data, color) : line(lab(p) + (p.unit ? ` (${p.unit})` : ''), data, color);
      });
      return chartCfg(cd.type || 'line', labels, sets, { stacked: cd.stacked, zero: cd.zero });
    } }));
    return { title: lab(g), kpis, head, rows, charts };
  }
  /* --- maintenance statistics --- */
  const catLab = (k) => { const c = spec.categories.find(x => x.key === k); return c ? lab(c) : (k || '—'); };
  function buildMaint() {
    const A = UI.an, bk = buckets(A.mode, A.jy, A.jm), rg = { from: bk[0].from, to: bk[bk.length - 1].to };
    const eqBy = {}; S.equipment.forEach(e => eqBy[e.id] = e);
    const cms = S.cm.filter(c => c.date >= rg.from && c.date <= rg.to);
    const open = cms.filter(c => c.status === 'open').length;
    const durs = cms.filter(c => c.status === 'closed' && c.closedAt).map(c => Math.max(0, diffDays(c.closedAt, c.date)));
    const ds = RK.stats(durs);
    const pmS = { overdue: 0, soon: 0, ok: 0 }; S.pm.forEach(p => pmS[pmStat(p).k]++);
    const compl = S.pm.length ? Math.round((pmS.ok + pmS.soon) / S.pm.length * 100) : 0;
    const pmDone = []; S.pm.forEach(p => { const h = new Set(Array.isArray(p.history) ? p.history : []); if (p.lastDone) h.add(p.lastDone); h.forEach(d => { if (d >= rg.from && d <= rg.to) pmDone.push(d); }); });
    const woIn = S.wo.filter(w => w.date >= rg.from && w.date <= rg.to);
    const kpis = [
      { label: L('تعداد تجهیزات', 'Equipment'), value: D(S.equipment.length), unit: '' },
      { label: L('تعمیرات ثبت‌شده', 'Repairs logged'), value: D(cms.length), unit: '' },
      { label: L('تعمیرات باز', 'Open repairs'), value: D(open), unit: '' },
      { label: L('میانگین زمان رفع خرابی', 'Avg time to repair'), value: ds.n ? num(ds.avg, 1) : '—', unit: L('روز', 'days') },
      { label: L('بازدیدهای انجام‌شده', 'Inspections done'), value: D(pmDone.length), unit: '' },
      { label: L('بازدید معوق', 'Overdue inspections'), value: D(pmS.overdue), unit: '' },
      { label: L('نرخ انطباق بازدید', 'Inspection compliance'), value: D(compl) + '٪', unit: '' }
    ];
    if (spec.workOrders) kpis.push({ label: L('دستورکارها', 'Work orders'), value: D(woIn.length), unit: '' }, { label: L('دستورکار تکمیل‌شده', 'Completed work orders'), value: D(woIn.filter(w => w.status === 'done').length), unit: '' });
    const labels = bk.map(b => b.label);
    const cmN = bk.map(b => S.cm.filter(c => c.date >= b.from && c.date <= b.to).length);
    const pmN = bk.map(b => { let n = 0; S.pm.forEach(p => { const h = new Set(Array.isArray(p.history) ? p.history : []); if (p.lastDone) h.add(p.lastDone); h.forEach(d => { if (d >= b.from && d <= b.to) n++; }); }); return n; });
    const woN = bk.map(b => S.wo.filter(w => w.date >= b.from && w.date <= b.to).length);
    const byEq = {}; cms.forEach(c => { const n = (eqBy[c.equipmentId] || {}).name || '—'; byEq[n] = (byEq[n] || 0) + 1; });
    const stL = (s) => s === 'open' ? L('باز', 'Open') : L('بسته‌شده', 'Closed');
    const tables = [
      { title: L('ریز تعمیرات و خرابی‌ها', 'Repairs & failures log'), head: [L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('شرح', 'Issue'), L('اقدام', 'Action'), L('تکنسین', 'Technician'), L('وضعیت', 'Status'), L('روز تا رفع', 'Days to fix')], rows: [...cms].sort((a, b) => a.date.localeCompare(b.date)).map(c => [jStr(c.date), (eqBy[c.equipmentId] || {}).name || '—', c.issue || '', c.action || '', c.technician || '—', stL(c.status), c.closedAt ? D(Math.max(0, diffDays(c.closedAt, c.date))) : '—']) },
      { title: L('وضعیت بازدیدهای دوره‌ای', 'Periodic inspection status'), head: [L('وضعیت', 'Status'), L('تجهیز', 'Equipment'), L('بازدید', 'Inspection'), L('تناوب (روز)', 'Interval'), L('آخرین انجام', 'Last done'), L('موعد بعدی', 'Next due')], rows: S.pm.map(p => { const s = pmStat(p); return [s.k === 'overdue' ? L('معوق', 'Overdue') : s.k === 'soon' ? L('نزدیک موعد', 'Due soon') : L('به‌روز', 'On time'), eqName(p.equipmentId), p.title, D(p.freqDays), p.lastDone ? jStr(p.lastDone) : '—', jStr(s.due)]; }) },
      { title: L('تجهیزات پرخرابی', 'Most failure-prone equipment'), head: [L('تجهیز', 'Equipment'), L('تعداد خرابی', 'Failures')], rows: Object.entries(byEq).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => [k, D(v)]) },
      { title: L('فهرست تجهیزات', 'Equipment register'), head: [L('نام', 'Name'), L('دسته', 'Category'), L('سریال / پلاک', 'Serial'), L('محل نصب', 'Location'), L('تاریخ نصب', 'Install date')], rows: S.equipment.map(e => [e.name, catLab(e.category), e.serial || '—', e.location || '—', e.installDate ? jStr(e.installDate) : '—']) }
    ];
    if (spec.workOrders) tables.splice(2, 0, { title: L('فهرست دستورکارها', 'Work orders'), head: [L('شماره', 'No.'), L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('نوع', 'Type'), L('اولویت', 'Priority'), L('شرح', 'Description'), L('مسئول', 'Assignee'), L('وضعیت', 'Status')], rows: [...woIn].sort((a, b) => a.date.localeCompare(b.date)).map(w => [w.no || '—', jStr(w.date), eqName(w.equipmentId), woTypeL(w.type), woPrioL(w.priority), w.description || '', w.assignee || '—', woStatL(w.status)]) });
    const sets = [{ label: L('تعمیرات', 'Repairs'), data: cmN, backgroundColor: '#ff7a59', borderRadius: 3 }, { label: L('بازدیدها', 'Inspections'), data: pmN, backgroundColor: '#00a896', borderRadius: 3 }];
    if (spec.workOrders) sets.push({ label: L('دستورکارها', 'Work orders'), data: woN, backgroundColor: '#1565c0', borderRadius: 3 });
    return { title: L('آمار تعمیرات، بازدید و دستورکار', 'Maintenance, inspections & work orders'), kpis, head: null, rows: null, extraTables: tables,
      charts: [{ title: L('تعمیرات / بازدیدها در هر بازه', 'Repairs / inspections per period'), type: 'bar', cfg: () => chartCfg('bar', labels, sets) },
        { title: L('وضعیت بازدیدها', 'Inspection status'), type: 'doughnut', cfg: () => ({ type: 'doughnut', data: { labels: [L('به‌روز', 'On time'), L('نزدیک موعد', 'Due soon'), L('معوق', 'Overdue')], datasets: [{ data: [pmS.ok, pmS.soon, pmS.overdue], backgroundColor: ['#1f9d76', '#f5a524', '#d43439'] }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { color: axisC() } } } } }) }] };
  }

  /* =====================================================================
     COMPREHENSIVE DAILY / MONTHLY REPORT (every recorded input & output)
     ===================================================================== */
  async function buildFull(r) {
    const days = r.days, rng = { from: r.from, to: r.to };
    const inR = (d) => RK.J.inRange(d, rng);
    const recs = S.daily.filter(x => inR(x.date || x.id)).sort((a, b) => (a.date || a.id).localeCompare(b.date || b.id));
    const byDate = {}; recs.forEach(x => { byDate[x.date || x.id] = x; });
    const sections = [];
    const missing = days.filter(d => !byDate[d] && d <= todayISO());
    sections.push({ title: L('خلاصه', 'Summary'), kpis: [
      { label: L('روزهای ثبت‌شده', 'Days recorded'), value: D(recs.length), unit: L('از ', 'of ') + D(days.length) },
      { label: L('روزهای بدون ثبت', 'Days without data'), value: D(missing.length), unit: '' },
      { label: L('تعمیرات ثبت‌شده', 'Repairs logged'), value: D(S.cm.filter(c => inR(c.date)).length), unit: '' },
      { label: L('تعمیرات باز', 'Open repairs'), value: D(S.cm.filter(c => c.status === 'open').length), unit: '' }],
      note: missing.length && r.kind === 'monthly' ? L('روزهای بدون ثبت: ', 'Days without data: ') + missing.map(d => isoToJ(d).day).map(D).join('، ') : '' });
    spec.groups.forEach(g => {
      const params = g.params, der = g.derived || [];
      const cols = params.map(p => ({ k: p.key, head: lab(p) + (p.unit ? ` (${p.unit})` : ''), p })).concat(der.map(d => ({ k: d.key, head: lab(d) + (d.unit ? ` (${d.unit})` : ''), d })));
      const CH = 6;
      for (let i = 0; i < cols.length; i += CH) {
        const part = cols.slice(i, i + CH);
        const rows = recs.map(x => [jStr(x.date || x.id), ...part.map(c => {
          if (c.p) { const v = (x.values || {})[c.k]; return v === null || v === undefined || v === '' ? '—' : fmtP(c.p, Number(v)); }
          const base = {}; ALLP.forEach(p => { const v = (x.values || {})[p.key]; base[p.key] = v === null || v === undefined || v === '' ? null : Number(v); });
          let v = null; try { v = c.d.fn(base); } catch (e) { } return v == null || !isFinite(v) ? '—' : num(v, c.d.dec !== undefined ? c.d.dec : 1);
        })]);
        if (r.kind === 'monthly' && recs.length > 1) {
          rows.push([L('مجموع / میانگین', 'Total / Avg'), ...part.map(c => {
            if (!c.p) return '';
            const vs = recs.map(x => (x.values || {})[c.k]).filter(v => v !== null && v !== undefined && v !== '' && !isNaN(Number(v))).map(Number);
            if (!vs.length) return '—';
            const sum = vs.reduce((a, b) => a + b, 0); return c.p.agg === 'sum' ? 'Σ ' + fmtP(c.p, sum) : '⌀ ' + fmtP(c.p, sum / vs.length);
          })]);
        }
        sections.push({ title: lab(g) + (cols.length > CH ? ` (${D(Math.floor(i / CH) + 1)}/${D(Math.ceil(cols.length / CH))})` : ''), table: { head: [L('تاریخ', 'Date'), ...part.map(c => c.head)], rows } });
      }
    });
    // maintenance events in the period
    const cms = S.cm.filter(c => inR(c.date)).sort((a, b) => a.date.localeCompare(b.date));
    sections.push({ title: L('تعمیرات و خرابی‌های ثبت‌شده', 'Repairs & failures logged'), table: { head: [L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('شرح', 'Issue'), L('اقدام', 'Action'), L('تکنسین', 'Technician'), L('وضعیت', 'Status')], rows: cms.map(c => [jStr(c.date), eqName(c.equipmentId), c.issue || '', c.action || '', c.technician || '', c.status === 'open' ? L('باز', 'Open') : L('بسته‌شده', 'Closed')]) } });
    const pmRows = []; S.pm.forEach(p => { const h = new Set(Array.isArray(p.history) ? p.history : []); if (p.lastDone) h.add(p.lastDone); [...h].filter(inR).sort().forEach(d => pmRows.push([jStr(d), eqName(p.equipmentId), p.title || '', freqL(p.freqDays)])); });
    sections.push({ title: L('بازدیدهای دوره‌ای انجام‌شده', 'Inspections performed'), table: { head: [L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('بازدید', 'Inspection'), L('تناوب', 'Interval')], rows: pmRows } });
    if (spec.workOrders) {
      const wos = S.wo.filter(w => inR(w.date)).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      sections.push({ title: L('دستورکارها', 'Work orders'), table: { head: [L('شماره', 'No.'), L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('نوع', 'Type'), L('اولویت', 'Priority'), L('شرح', 'Description'), L('مسئول', 'Assignee'), L('وضعیت', 'Status')], rows: wos.map(w => [w.no || '', jStr(w.date), w.equipmentId ? eqName(w.equipmentId) : '—', woTypeL(w.type), woPrioL(w.priority), w.description || '', w.assignee || '', woStatL(w.status)]) } });
    }
    if (isAdminR()) {
      const lg = S.log.filter(l => inR((l.at || '').slice(0, 10))).sort((a, b) => (a.at || '').localeCompare(b.at || ''));
      sections.push({ title: L('لاگ فعالیت کاربران', 'User activity log'), table: { head: [L('تاریخ و ساعت', 'Date & time'), L('عملیات', 'Action'), L('جزئیات', 'Details')], rows: lg.map(l => [jStr((l.at || '').slice(0, 10)) + ' ' + D((l.at || '').slice(11, 16)), l.action || '', l.detail || '']) } });
    }
    return { title: lab(spec.title) + ' — ' + (r.kind === 'daily' ? L('گزارش جامع روزانه', 'Comprehensive daily report') : L('گزارش جامع ماهانه', 'Comprehensive monthly report')), subtitle: r.label, meta: [[L('بخش', 'Section'), lab(spec.title)], [L('بازه', 'Period'), jStr(r.from) + (r.from !== r.to ? ' — ' + jStr(r.to) : '')]], sections };
  }
  const scopes = () => spec.groups.map(g => [g.id, lab(g)]).concat([['maint', L('تعمیرات و بازدید', 'Maintenance')], ['all', L('گزارش جامع (همه)', 'Full report (all)')]]);
  const build = (id) => id === 'maint' ? buildMaint() : buildGroup(spec.groups.find(g => g.id === id));
  const scopeIds = () => UI.an.scope === 'all' ? spec.groups.map(g => g.id).concat(['maint']) : [UI.an.scope];
  const periodTitle = () => { const A = UI.an; return A.mode === 'daily' ? L('روزانه', 'Daily') + ' — ' + mName(A.jm) + ' ' + D(A.jy) : A.mode === 'monthly' ? L('ماهانه', 'Monthly') + ' — ' + D(A.jy) : L('سالانه', 'Yearly'); };

  function vReports(c) {
    const A = UI.an; if (!A.scope) A.scope = spec.groups[0].id;
    setTitle(L('گزارش‌ها و آمار', 'Reports & statistics'), L('آمار روزانه، ماهانه و سالانه با نمودار و خروجی PDF / Word / Excel', 'Daily, monthly & yearly statistics with charts and PDF / Word / Excel export'));
    const ys = new Set([curJY()]); S.daily.forEach(r => ys.add(isoToJ(r.date || r.id).year)); S.cm.forEach(r => r.date && ys.add(isoToJ(r.date).year));
    c.innerHTML = `<div id="fullHost"></div><div class="card"><div class="seg" id="anSc" style="margin-bottom:12px;">${scopes().map(([k, l]) => `<button class="btn btn-sm ${A.scope === k ? 'btn-primary' : 'btn-ghost'}" data-s="${k}">${esc(l)}</button>`).join('')}</div>
      <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;">
        <div class="seg" id="anMo">${[['daily', L('روزانه', 'Daily')], ['monthly', L('ماهانه', 'Monthly')], ['yearly', L('سالانه', 'Yearly')]].map(([k, l]) => `<button class="btn btn-sm ${A.mode === k ? 'btn-primary' : 'btn-ghost'}" data-m="${k}">${l}</button>`).join('')}</div>
        <div class="field" style="min-width:100px;${A.mode === 'yearly' ? 'display:none' : ''}"><label>${L('سال', 'Year')}</label><select id="anY">${[...ys].sort((a, b) => b - a).map(y => `<option value="${y}" ${y === A.jy ? 'selected' : ''}>${D(y)}</option>`).join('')}</select></div>
        <div class="field" style="min-width:120px;${A.mode === 'daily' ? '' : 'display:none'}"><label>${L('ماه', 'Month')}</label><select id="anM">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === A.jm ? 'selected' : ''}>${mName(i + 1)}</option>`).join('')}</select></div>
        <div style="flex:1"></div><div id="anExp">${RK.exportBarHTML()}</div></div></div><div id="anBody"></div>`;
    RK.fullBar(document.getElementById('fullHost'), buildFull, () => spec.id + '-full', toast);
    c.querySelectorAll('#anSc [data-s]').forEach(b => b.onclick = () => { A.scope = b.dataset.s; vReports(c); });
    c.querySelectorAll('#anMo [data-m]').forEach(b => b.onclick = () => { A.mode = b.dataset.m; vReports(c); });
    document.getElementById('anY').onchange = (e) => { A.jy = +e.target.value; renderAnBody(); };
    document.getElementById('anM').onchange = (e) => { A.jm = +e.target.value; renderAnBody(); };
    RK.bindExport(document.getElementById('anExp'), getReport, () => spec.id + '-' + A.scope + '-' + A.mode + '-' + (A.mode === 'yearly' ? 'all' : A.jy), toast);
    renderAnBody();
  }
  async function renderAnBody() {
    destroyCharts(); await ensureChart();
    const body = document.getElementById('anBody'); if (!body) return;
    const built = scopeIds().map(id => ({ id, d: build(id) }));
    body.innerHTML = built.map(({ id, d }) => `<div class="card"><div class="panel-title"><div><h3>${esc(d.title)}</h3><div class="sub">${esc(periodTitle())}</div></div></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr));margin-bottom:14px;">${d.kpis.map(k => `<div style="border:1px solid var(--border);border-radius:10px;padding:8px 11px;background:var(--panel-2);"><div style="font-size:10.5px;color:var(--text-muted)">${esc(k.label)}</div><div style="font-family:var(--mono);font-size:15.5px;font-weight:800;color:var(--accent-2)">${esc(k.value)} <small style="font-size:10px;color:var(--text-dim);font-weight:500">${esc(k.unit || '')}</small></div></div>`).join('')}</div>
      <div class="charts-grid">${d.charts.map((ch, i) => `<div class="chart-card"><div class="ct">${esc(ch.title)}</div><div class="chart-box"><canvas id="an_${id}_${i}"></canvas></div></div>`).join('')}</div>
      ${d.rows ? `<div class="table-wrap" style="max-height:440px;overflow:auto;"><table><thead><tr>${d.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr>${r.map((x, i) => `<td class="${i ? 'cell-mono' : 'cell-strong'}">${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
      ${(d.extraTables || []).map(t => `<div style="margin-top:16px;"><div style="font-weight:800;font-size:13px;margin-bottom:6px;">${esc(t.title)}</div><div class="table-wrap" style="max-height:340px;overflow:auto;"><table><thead><tr>${t.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.length ? t.rows.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${t.head.length}" style="text-align:center;color:var(--text-dim)">${L('داده‌ای ثبت نشده', 'No data')}</td></tr>`}</tbody></table></div></div>`).join('')}</div>`).join('');
    if (typeof Chart !== 'undefined') built.forEach(({ id, d }) => d.charts.forEach((ch, i) => mkChart(`an_${id}_${i}`, ch.cfg())));
    else body.insertAdjacentHTML('afterbegin', `<div class="notice">⚠️ ${L('نمایش نمودارها نیاز به اتصال اینترنت دارد.', 'Charts need an internet connection.')}</div>`);
  }
  async function getReport() {
    const sections = [];
    for (const id of scopeIds()) {
      const d = build(id);
      for (let i = 0; i < d.charts.length; i++) {
        const ch = d.charts[i]; let img = '';
        try { const cfg = JSON.parse(JSON.stringify(ch.cfg(), (k, v) => (v === '#8db3c2' ? '#52708a' : v === 'rgba(255,255,255,0.07)' ? 'rgba(10,50,65,0.08)' : v))); img = await RK.chartImage(cfg, ch.type === 'doughnut' ? 520 : 900, ch.type === 'doughnut' ? 330 : 350); } catch (e) { }
        sections.push({ title: i === 0 ? d.title + ' — ' + ch.title : ch.title, kpis: i === 0 ? d.kpis : null, chart: img });
      }
      if (!d.charts.length) sections.push({ title: d.title, kpis: d.kpis });
      if (d.rows) sections.push({ title: d.title + ' — ' + L('جدول تفصیلی', 'Detailed table'), table: { head: d.head, rows: d.rows } });
      (d.extraTables || []).forEach(t => sections.push({ title: t.title, table: { head: t.head, rows: t.rows } }));
    }
    return { title: lab(spec.title) + ' — ' + L('گزارش جامع', 'Comprehensive report'), subtitle: periodTitle(), meta: [[L('بخش', 'Section'), lab(spec.title)], [L('بازه', 'Scope'), periodTitle()]], sections };
  }

  /* =====================================================================
     EQUIPMENT
     ===================================================================== */
  const eqName = (id) => (S.equipment.find(e => e.id === id) || {}).name || '—';
  function listExport(containerId, titleFn, headFn, rowsFn, base) {
    RK.bindExport(document.getElementById(containerId), async () => ({ title: lab(spec.title) + ' — ' + titleFn(), subtitle: '', meta: [], sections: [{ title: titleFn(), table: { head: headFn(), rows: rowsFn() } }] }), () => spec.id + '-' + base, toast);
  }
  function vEquip(c) {
    setTitle(L('تجهیزات', 'Equipment'), L('فهرست تجهیزات و ماشین‌آلات', 'Register of equipment and machinery'));
    const q = (UI.search.eq || '').toLowerCase(), cat = UI.filters.eqCat || '';
    const rows = S.equipment.filter(e => (!cat || e.category === cat) && (!q || (e.name + (e.serial || '') + (e.location || '')).toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name));
    c.innerHTML = `<div class="toolbar"><button class="btn btn-primary" id="add">＋ ${L('افزودن تجهیز', 'Add equipment')}</button><button class="btn" id="lbl">▦ ${L('چاپ برچسب‌های QR', 'Print QR labels')}</button>
      <div class="search">🔍<input id="q" placeholder="${L('جستجو...', 'Search...')}" value="${esc(UI.search.eq || '')}"></div>
      <select id="cat"><option value="">${L('همه دسته‌ها', 'All categories')}</option>${spec.categories.map(k => `<option value="${k.key}" ${cat === k.key ? 'selected' : ''}>${esc(lab(k))}</option>`).join('')}</select><div id="exp">${RK.exportBarHTML()}</div></div>
      <div class="card" style="padding:0"><div class="table-wrap" style="border:none"><table><thead><tr><th>${L('دسته', 'Category')}</th><th>${L('نام تجهیز', 'Name')}</th><th>${L('شماره سریال / پلاک', 'Serial / tag')}</th><th>${L('محل نصب', 'Location')}</th><th>${L('تاریخ نصب', 'Install date')}</th><th>${L('شناسنامه', 'Dossier')}</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map(e => `<tr><td><span class="tag tag-blue">${esc(catLab(e.category))}</span> ${discTag(SS.discOfEq(e))}</td><td class="cell-strong">${esc(e.name)}</td><td class="cell-mono">${esc(e.serial || '—')}</td><td>${esc(e.location || '—')}</td><td class="cell-mono">${e.installDate ? jStr(e.installDate) : '—'}</td>
        <td><button class="btn btn-sm" data-pp="${e.id}">📄 ${L('سوابق', 'History')}</button></td>
        <td><div class="row-actions"><span class="icon-sm" data-qr="${e.id}" title="QR">▦</span><span class="icon-sm" data-e="${e.id}">✎</span><span class="icon-sm" data-d="${e.id}">🗑</span></div></td></tr>`).join('') : `<tr><td colspan="8"><div class="empty"><h4>${L('تجهیزی ثبت نشده است', 'No equipment yet')}</h4><p>${L('با دکمه «افزودن تجهیز» شروع کنید.', 'Start with “Add equipment”.')}</p></div></td></tr>`}</tbody></table></div></div>`;
    document.getElementById('add').onclick = () => equipForm(null);
    document.getElementById('lbl').onclick = () => modal(L('چاپ برچسب‌های QR', 'Print QR labels'), `<p style="font-size:13px">${L('برچسب QR برای ' + D(rows.length) + ' تجهیزِ فهرست فعلی چاپ می‌شود (۱۲ برچسب در هر برگ A4).', 'QR labels for the ' + rows.length + ' equipment items in the current list will be printed (12 per A4 sheet).')}</p>`, () => { printLabels(rows, false); }, { saveLabel: L('چاپ', 'Print') });
    c.querySelectorAll('[data-pp]').forEach(b => b.onclick = () => openPassport(b.dataset.pp));
    c.querySelectorAll('[data-qr]').forEach(b => b.onclick = () => qrModal(S.equipment.find(x => x.id === b.dataset.qr)));
    document.getElementById('q').oninput = (e) => { UI.search.eq = e.target.value; const p = e.target.selectionStart; vEquip(c); const el = document.getElementById('q'); el.focus(); el.setSelectionRange(p, p); };
    document.getElementById('cat').onchange = (e) => { UI.filters.eqCat = e.target.value; vEquip(c); };
    c.querySelectorAll('[data-e]').forEach(b => b.onclick = () => equipForm(S.equipment.find(e => e.id === b.dataset.e)));
    c.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const e = S.equipment.find(x => x.id === b.dataset.d); confirmDel(L('تجهیز «', 'Delete equipment “') + e.name + L('» حذف شود؟', '”?'), async () => { await fbDel('equipment', e.id); logAct(L('حذف تجهیز', 'Deleted equipment'), e.name); toast(L('حذف شد', 'Deleted')); }); });
    listExport('exp', () => L('فهرست تجهیزات', 'Equipment register'), () => [L('دسته', 'Category'), L('نام', 'Name'), L('سریال / پلاک', 'Serial'), L('محل نصب', 'Location'), L('تاریخ نصب', 'Install date')], () => rows.map(e => [catLab(e.category), e.name, e.serial || '—', e.location || '—', e.installDate ? jStr(e.installDate) : '—']), 'equipment');
  }
  function equipForm(ex, pre) {
    ex = ex || null; const pf = ex || pre || {};
    modal(ex ? L('ویرایش تجهیز', 'Edit equipment') : L('افزودن تجهیز', 'Add equipment'),
      fSel('f_cat', L('دسته تجهیز', 'Category'), spec.categories.map(k => ({ v: k.key, l: lab(k) })), ex && ex.category) + fSel('f_stage', L('مرحله در PFD (اختیاری)', 'PFD stage (optional)'), [{ v: '', l: '—' }].concat(SP.STAGE_ORDER.map(k => ({ v: k, l: isFa() ? SP.STAGES[k].fa : SP.STAGES[k].en }))), pf.stage) + fSel('f_pfdel', L('واحد روی PFD (اختیاری — برای رنگ‌شدن سلامت روی PFD)', 'PFD unit (optional — shows health on the PFD)'), [{ v: '', l: '—' }].concat(SP.ELEMENTS.map(e => ({ v: e.id, l: isFa() ? e.fa : e.en }))), pf.pfdEl) + fText('f_name', L('نام تجهیز', 'Equipment name'), pf.name) + fSel('f_disc', L('تخصص پیش‌فرض (برای دسته‌بندی کارها)', 'Default discipline (groups the jobs)'), discOpts(L('خودکار از دسته تجهیز', 'Automatic from category')), ex && ex.disc) + fText('f_serial', L('شماره سریال / پلاک', 'Serial / tag number'), ex && ex.serial) + fText('f_loc', L('محل نصب', 'Install location'), ex && ex.location) + dateField('f_inst', L('تاریخ نصب (شمسی)', 'Install date (Jalali)'), ex && ex.installDate) + fArea('f_notes', L('توضیحات', 'Notes'), ex && ex.notes),
      async (m) => {
        const name = gv(m, 'f_name').trim(); if (!name) { toast(L('نام تجهیز را وارد کنید', 'Enter the equipment name')); return false; }
        const rec = { category: gv(m, 'f_cat'), stage: (SP.elInfo(gv(m, 'f_pfdel')) || { stage: gv(m, 'f_stage') }).stage, pfdEl: gv(m, 'f_pfdel'), name, disc: gv(m, 'f_disc'), serial: gv(m, 'f_serial').trim(), location: gv(m, 'f_loc').trim(), installDate: dateVal(m, 'f_inst'), notes: gv(m, 'f_notes').trim() };
        if (ex) await fbUpd('equipment', ex.id, rec); else await fbAdd('equipment', Object.assign({ createdAt: todayISO() }, rec));
        logAct(ex ? L('ویرایش تجهیز', 'Edited equipment') : L('افزودن تجهیز', 'Added equipment'), name); toast(L('ذخیره شد', 'Saved'));
      });
  }

  /* =====================================================================
     PERIODIC INSPECTIONS (PM)
     ===================================================================== */
  const FREQS = [[1, ['روزانه', 'Daily']], [7, ['هفتگی', 'Weekly']], [14, ['دو هفته', 'Bi-weekly']], [30, ['ماهانه', 'Monthly']], [90, ['سه‌ماهه', 'Quarterly']], [180, ['شش‌ماهه', 'Semi-annual']], [365, ['سالانه', 'Annual']]];
  function pmStat(p) { const base = p.lastDone || p.createdAt || todayISO(); const due = addDays(base, Number(p.freqDays) || 30); const d = diffDays(due, todayISO()); return { k: d < 0 ? 'overdue' : d <= 7 ? 'soon' : 'ok', d, due }; }
  function vPm(c) {
    setTitle(L('بازدید دوره‌ای', 'Periodic inspections'), L('برنامه‌ریزی و پایش بازدیدهای پیشگیرانه', 'Planning and monitoring preventive inspections'));
    const f0 = UI.filters.pm || '';
    c.innerHTML = `<div class="toolbar"><button class="btn btn-primary" id="add">＋ ${L('تعریف بازدید', 'Define inspection')}</button>
      <select id="st"><option value="">${L('همه وضعیت‌ها', 'All statuses')}</option><option value="overdue" ${f0 === 'overdue' ? 'selected' : ''}>${L('معوق', 'Overdue')}</option><option value="soon" ${f0 === 'soon' ? 'selected' : ''}>${L('نزدیک موعد', 'Due soon')}</option><option value="ok" ${f0 === 'ok' ? 'selected' : ''}>${L('به‌روز', 'On time')}</option></select><div style="flex:1"></div><div id="exp">${RK.exportBarHTML()}</div></div>
      ${advHTML('pm', { eq: true })}<div id="res"></div>`;
    document.getElementById('add').onclick = () => pmForm(null);
    document.getElementById('st').onchange = (e) => { UI.filters.pm = e.target.value; draw(); };
    const res = c.querySelector('#res');
    const stL = (k) => k === 'overdue' ? L('معوق', 'Overdue') : k === 'soon' ? L('نزدیک موعد', 'Due soon') : L('به‌روز', 'On time');
    function draw() {
      const sf = UI.filters.pm || '', f = advFilter('pm'), perf = evAll().filter(e => e.kind === 'pm');
      const rows = S.pm.map(p => ({ p, s: pmStat(p) })).filter(x => (!sf || x.s.k === sf) && pmMatch(x.p, f, perf)).sort((a, b) => a.s.d - b.s.d);
      const hist = advActive(f) ? SS.filter(perf, f) : [];
      res.innerHTML = `<div class="card" style="padding:0"><div class="table-wrap" style="border:none"><table><thead><tr><th>${L('وضعیت', 'Status')}</th><th>${L('تجهیز', 'Equipment')}</th><th>${L('تخصص', 'Discipline')}</th><th>${L('عنوان بازدید', 'Inspection')}</th><th>${L('تناوب', 'Interval')}</th><th>${L('آخرین انجام', 'Last done')}</th><th>${L('موعد بعدی', 'Next due')}</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map(({ p, s }) => `<tr><td><span class="tag ${s.k === 'overdue' ? 'tag-red' : s.k === 'soon' ? 'tag-amber' : 'tag-green'}">${stL(s.k)}</span></td><td class="cell-strong">${esc(eqName(p.equipmentId))}</td><td>${discTag(SS.discOf(p, eqOf(p.equipmentId)))}</td><td>${esc(p.title)}</td><td>${esc(freqL(p.freqDays))}</td><td class="cell-mono">${p.lastDone ? jStr(p.lastDone) : '—'}</td><td class="cell-mono">${jStr(s.due)}</td>
        <td><div class="row-actions"><button class="btn btn-sm" data-ok="${p.id}">✓ ${L('انجام شد', 'Done')}</button><span class="icon-sm" data-e="${p.id}">✎</span><span class="icon-sm" data-d="${p.id}">🗑</span></div></td></tr>`).join('') : `<tr><td colspan="8"><div class="empty"><h4>${L('بازدیدی یافت نشد', 'No inspections found')}</h4></div></td></tr>`}</tbody></table></div></div>
      ${hist.length ? `<div class="grp-head">${L('سابقهٔ انجام بازدیدها (مطابق فیلتر)', 'Inspection history (matching the filter)')} <span>${D(hist.length)}</span></div>${evTable(hist, 500)}` : ''}`;
      res.querySelectorAll('[data-e]').forEach(b => b.onclick = () => pmForm(S.pm.find(x => x.id === b.dataset.e)));
      res.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const p = S.pm.find(x => x.id === b.dataset.d); confirmDel(L('این بازدید حذف شود؟', 'Delete this inspection?'), async () => { await fbDel('pm', p.id); logAct(L('حذف بازدید', 'Deleted inspection'), p.title); toast(L('حذف شد', 'Deleted')); }); });
      res.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => pmDoneForm(S.pm.find(x => x.id === b.dataset.ok)));
      RK.bindExport(c.querySelector('#exp'), async () => ({ title: lab(spec.title) + ' — ' + L('بازدیدهای دوره‌ای', 'Periodic inspections'), subtitle: '', meta: [[L('تعداد', 'Count'), D(rows.length)]].concat(advMeta('pm')),
        sections: [{ title: L('بازدیدهای تعریف‌شده', 'Defined inspections'), table: { head: [L('وضعیت', 'Status'), L('تجهیز', 'Equipment'), L('تخصص', 'Discipline'), L('بازدید', 'Inspection'), L('تناوب', 'Interval'), L('آخرین انجام', 'Last done'), L('موعد بعدی', 'Next due')], rows: rows.map(({ p, s }) => [stL(s.k), eqName(p.equipmentId), discLab(SS.discOf(p, eqOf(p.equipmentId))), p.title, freqL(p.freqDays), p.lastDone ? jStr(p.lastDone) : '—', jStr(s.due)]) } }]
          .concat(hist.length ? [{ title: L('سابقهٔ انجام بازدیدها', 'Inspection history'), table: { head: EV_HEAD(), rows: hist.map(evRow) } }] : []) }), () => spec.id + '-inspections', toast);
    }
    bindAdv(c, 'pm', draw, () => vPm(c)); draw();
  }
  /* mark an inspection as done: who did it, when, notes */
  function pmDoneForm(p) {
    if (!p) return;
    let last = ''; try { last = localStorage.getItem('swro-lastby') || ''; } catch (e) { }
    modal(L('ثبت انجام بازدید — ', 'Record inspection — ') + p.title, `<div style="color:var(--text-muted);font-size:12.5px;margin-bottom:8px">${esc(eqName(p.equipmentId))}</div>${dateField('f_dd', L('تاریخ انجام (شمسی)', 'Date done (Jalali)'), todayISO())}${fText('f_by', L('انجام‌دهنده (چند نفر را با ویرگول جدا کنید)', 'Done by (separate several names with a comma)'), last)}${fArea('f_note', L('توضیحات / نتیجهٔ بازدید', 'Notes / result'), '')}`,
      async (m) => {
        const date = dateVal(m, 'f_dd'), by = gv(m, 'f_by').trim(), note = gv(m, 'f_note').trim();
        const h = Array.isArray(p.history) ? [...p.history] : [], hl = Array.isArray(p.hlog) ? [...p.hlog] : [];
        if (!h.includes(date)) h.push(date); hl.push({ date, by, note, rec: (window.Role && window.Role.user && window.Role.user()) || '' });
        const ld = (p.lastDone && p.lastDone > date) ? p.lastDone : date;
        await fbUpd('pm', p.id, { lastDone: ld, history: h, hlog: hl });
        try { localStorage.setItem('swro-lastby', by); } catch (e) { }
        logAct(L('ثبت انجام بازدید', 'Inspection done'), p.title + (by ? ' — ' + by : '')); toast(L('بازدید ثبت شد', 'Inspection recorded'));
      }, { saveLabel: L('ثبت انجام', 'Record') });
  }
  const freqL = (d) => { const f = FREQS.find(x => x[0] === Number(d)); return f ? L(f[1][0], f[1][1]) : D(d) + ' ' + L('روز', 'days'); };
  function needEq() { if (!S.equipment.length) { toast(L('ابتدا یک تجهیز اضافه کنید', 'Add equipment first')); return true; } return false; }
  const eqOpts = () => S.equipment.map(e => ({ v: e.id, l: e.name }));
  function pmForm(ex) {
    if (needEq()) return;
    modal(ex ? L('ویرایش بازدید', 'Edit inspection') : L('تعریف بازدید دوره‌ای', 'Define periodic inspection'),
      fSel('f_eq', L('تجهیز', 'Equipment'), eqOpts(), ex && ex.equipmentId) + fText('f_title', L('عنوان بازدید', 'Inspection title'), ex && ex.title) + fSel('f_disc', L('تخصص', 'Discipline'), discOpts(L('از تجهیز', 'From equipment')), ex && ex.disc) + fSel('f_freq', L('دوره تناوب', 'Interval'), FREQS.map(f => ({ v: f[0], l: L(f[1][0], f[1][1]) })), ex ? ex.freqDays : 30) + dateField('f_last', L('آخرین تاریخ انجام (شمسی)', 'Last done (Jalali)'), ex && ex.lastDone) + fArea('f_notes', L('یادداشت', 'Notes'), ex && ex.notes),
      async (m) => {
        const title = gv(m, 'f_title').trim(); if (!title) { toast(L('عنوان بازدید را وارد کنید', 'Enter the inspection title')); return false; }
        const rec = { equipmentId: gv(m, 'f_eq'), title, disc: gv(m, 'f_disc'), freqDays: Number(gv(m, 'f_freq')), lastDone: dateVal(m, 'f_last'), notes: gv(m, 'f_notes').trim() };
        if (ex) await fbUpd('pm', ex.id, rec); else await fbAdd('pm', Object.assign({ createdAt: todayISO() }, rec));
        logAct(ex ? L('ویرایش بازدید', 'Edited inspection') : L('تعریف بازدید', 'Defined inspection'), title); toast(L('ذخیره شد', 'Saved'));
      });
  }

  /* =====================================================================
     REPAIRS & FAILURES (CM)
     ===================================================================== */
  function vCm(c) {
    setTitle(L('تعمیرات و خرابی‌ها', 'Repairs & failures'), L('ثبت و پیگیری خرابی‌ها و تعمیرات اصلاحی', 'Log and follow up failures and corrective repairs'));
    const f0 = UI.filters.cm || '';
    c.innerHTML = `<div class="toolbar"><button class="btn btn-primary" id="add">＋ ${L('ثبت خرابی / تعمیر', 'Log failure / repair')}</button>
      <select id="st"><option value="">${L('همه', 'All')}</option><option value="open" ${f0 === 'open' ? 'selected' : ''}>${L('باز', 'Open')}</option><option value="closed" ${f0 === 'closed' ? 'selected' : ''}>${L('بسته‌شده', 'Closed')}</option></select><div style="flex:1"></div><div id="exp">${RK.exportBarHTML()}</div></div>
      ${advHTML('cm', { eq: true })}<div id="res"></div>`;
    document.getElementById('add').onclick = () => cmForm(null);
    document.getElementById('st').onchange = (e) => { UI.filters.cm = e.target.value; draw(); };
    const res = c.querySelector('#res');
    function draw() {
      const sf = UI.filters.cm || '', f = advFilter('cm');
      const evs = SS.filter(evAll().filter(e => e.kind === 'cm' && (!sf || e.stRaw === sf)), f);
      const rows = evs.map(e => ({ e, x: S.cm.find(y => y.id === e.src) })).filter(r => r.x);
      res.innerHTML = `<div class="card" style="padding:0"><div class="table-wrap" style="border:none"><table><thead><tr><th>${L('وضعیت', 'Status')}</th><th>${L('تاریخ', 'Date')}</th><th>${L('تجهیز', 'Equipment')}</th><th>${L('تخصص', 'Discipline')}</th><th>${L('شرح خرابی', 'Issue')}</th><th>${L('اقدام انجام‌شده', 'Action taken')}</th><th>${L('تکنسین', 'Technician')}</th><th>${L('قطعات / متریال', 'Parts / materials')}</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map(({ e, x }) => `<tr><td><span class="tag ${x.status === 'open' ? 'tag-amber' : 'tag-green'}">${x.status === 'open' ? L('باز', 'Open') : L('بسته‌شده', 'Closed')}</span></td><td class="cell-mono">${jStr(x.date)}</td><td class="cell-strong">${esc(e.eqName)}</td><td>${discTag(e.disc)}</td><td>${esc(x.issue)}</td><td>${esc(x.action || '—')}</td><td>${esc(x.technician || '—')}</td><td>${esc(x.materials || '—')}</td>
        <td><div class="row-actions"><span class="icon-sm" data-e="${x.id}">✎</span><span class="icon-sm" data-d="${x.id}">🗑</span></div></td></tr>`).join('') : `<tr><td colspan="9"><div class="empty"><h4>${L('رکوردی یافت نشد', 'No records found')}</h4></div></td></tr>`}</tbody></table></div></div>`;
      res.querySelectorAll('[data-e]').forEach(b => b.onclick = () => cmForm(S.cm.find(x => x.id === b.dataset.e)));
      res.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const x = S.cm.find(y => y.id === b.dataset.d); confirmDel(L('این رکورد حذف شود؟', 'Delete this record?'), async () => { await fbDel('cm', x.id); logAct(L('حذف تعمیر', 'Deleted repair'), x.issue); toast(L('حذف شد', 'Deleted')); }); });
      RK.bindExport(c.querySelector('#exp'), async () => ({ title: lab(spec.title) + ' — ' + L('تعمیرات و خرابی‌ها', 'Repairs & failures'), subtitle: '', meta: [[L('تعداد', 'Count'), D(rows.length)]].concat(advMeta('cm')),
        sections: [{ title: L('تعمیرات و خرابی‌ها', 'Repairs & failures'), table: { head: [L('وضعیت', 'Status'), L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('تخصص', 'Discipline'), L('شرح', 'Issue'), L('اقدام', 'Action'), L('تکنسین', 'Technician'), L('متریال', 'Materials')], rows: rows.map(({ e, x }) => [x.status === 'open' ? L('باز', 'Open') : L('بسته‌شده', 'Closed'), jStr(x.date), e.eqName, discLab(e.disc), x.issue || '', x.action || '', x.technician || '—', x.materials || '—']) } }] }), () => spec.id + '-repairs', toast);
    }
    bindAdv(c, 'cm', draw, () => vCm(c)); draw();
  }
  function cmForm(ex, pre) {
    if (needEq()) return;
    modal(ex ? L('ویرایش رکورد', 'Edit record') : L('ثبت خرابی / تعمیر', 'Log failure / repair'),
      fSel('f_eq', L('تجهیز', 'Equipment'), eqOpts(), (ex || pre || {}).equipmentId) + dateField('f_date', L('تاریخ وقوع (شمسی)', 'Date (Jalali)'), ex && ex.date) + fSel('f_disc', L('تخصص', 'Discipline'), discOpts(L('از تجهیز', 'From equipment')), ex && ex.disc) + fArea('f_issue', L('شرح خرابی / مشکل', 'Issue description'), (ex || pre || {}).issue) + fArea('f_action', L('اقدام انجام‌شده', 'Action taken'), ex && ex.action) + fText('f_tech', L('نام تکنسین (چند نفر را با ویرگول جدا کنید)', 'Technician (separate several names with a comma)'), ex && ex.technician) + fText('f_mat', L('قطعات / متریال مصرفی', 'Parts / materials used'), ex && ex.materials) + fSel('f_status', L('وضعیت', 'Status'), [{ v: 'open', l: L('باز', 'Open') }, { v: 'closed', l: L('بسته‌شده', 'Closed') }], ex ? ex.status : 'open'),
      async (m) => {
        const issue = gv(m, 'f_issue').trim(); if (!issue) { toast(L('شرح خرابی را وارد کنید', 'Describe the issue')); return false; }
        const status = gv(m, 'f_status');
        const rec = { equipmentId: gv(m, 'f_eq'), date: dateVal(m, 'f_date'), disc: gv(m, 'f_disc'), issue, action: gv(m, 'f_action').trim(), technician: gv(m, 'f_tech').trim(), materials: gv(m, 'f_mat').trim(), status, closedAt: status === 'closed' ? ((ex && ex.status === 'closed' && ex.closedAt) || todayISO()) : null };
        if (ex) await fbUpd('cm', ex.id, rec); else await fbAdd('cm', Object.assign({ createdAt: todayISO() }, rec));
        logAct(ex ? L('ویرایش تعمیر', 'Edited repair') : L('ثبت تعمیر', 'Logged repair'), eqName(rec.equipmentId) + ' — ' + issue); toast(L('ذخیره شد', 'Saved'));
      });
  }

  /* =====================================================================
     WORK ORDERS
     ===================================================================== */
  const WO_TYPES = [['preventive', ['پیشگیرانه', 'Preventive']], ['corrective', ['اصلاحی', 'Corrective']], ['inspection', ['بازرسی', 'Inspection']], ['improvement', ['اصلاح و بهبود', 'Improvement']], ['calibration', ['کالیبراسیون', 'Calibration']], ['cleaning', ['شست‌وشو / سرویس', 'Cleaning / service']]];
  const WO_PRIO = [['low', ['کم', 'Low'], 'tag-muted'], ['normal', ['عادی', 'Normal'], 'tag-blue'], ['high', ['بالا', 'High'], 'tag-amber'], ['urgent', ['اضطراری', 'Urgent'], 'tag-red']];
  const WO_STAT = [['new', ['جدید', 'New'], 'tag-blue'], ['progress', ['در حال انجام', 'In progress'], 'tag-amber'], ['done', ['انجام‌شده', 'Done'], 'tag-green'], ['cancelled', ['لغو‌شده', 'Cancelled'], 'tag-muted']];
  const woTypeL = (k) => { const x = WO_TYPES.find(t => t[0] === k); return x ? L(x[1][0], x[1][1]) : (k || '—'); };
  const woPrioL = (k) => { const x = WO_PRIO.find(t => t[0] === k); return x ? L(x[1][0], x[1][1]) : (k || '—'); };
  const woStatL = (k) => { const x = WO_STAT.find(t => t[0] === k); return x ? L(x[1][0], x[1][1]) : (k || '—'); };
  const nextWoNo = () => { const y = isoToJ(todayISO()).year; const n = S.wo.map(w => parseInt(String(w.no || '').split('-').pop(), 10)).filter(x => !isNaN(x)); return `WO-${y}-${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, '0')}`; };
  function vWo(c) {
    setTitle(L('دستورکار', 'Work orders'), L('صدور، پیگیری و تکمیل دستورکارهای نگهداری و تعمیرات', 'Issue, track and complete maintenance work orders'));
    const f0 = UI.filters.wo || '', cnt = (k) => S.wo.filter(w => w.status === k).length;
    c.innerHTML = `<div class="grid kpi-row">${WO_STAT.map(([k, l]) => `<div class="card kpi" style="--k:${k === 'done' ? 'var(--green)' : k === 'progress' ? 'var(--amber)' : k === 'new' ? 'var(--accent-2)' : 'var(--text-dim)'};margin:0;"><div class="kpi-label">${L(l[0], l[1])}</div><div class="kpi-value">${D(cnt(k))}</div></div>`).join('')}</div>
      <div class="toolbar"><button class="btn btn-primary" id="add">＋ ${L('صدور دستورکار', 'New work order')}</button>
      <select id="st"><option value="">${L('همه وضعیت‌ها', 'All statuses')}</option>${WO_STAT.map(([k, l]) => `<option value="${k}" ${f0 === k ? 'selected' : ''}>${L(l[0], l[1])}</option>`).join('')}</select><div style="flex:1"></div><div id="exp">${RK.exportBarHTML()}</div></div>
      ${advHTML('wo', { eq: true })}<div id="res"></div>`;
    document.getElementById('add').onclick = () => woForm(null);
    document.getElementById('st').onchange = (e) => { UI.filters.wo = e.target.value; draw(); };
    const res = c.querySelector('#res');
    function draw() {
      const sf = UI.filters.wo || '', f = advFilter('wo');
      const evs = SS.filter(evAll().filter(e => e.kind === 'wo' && (!sf || e.stRaw === sf)), f);
      const rows = evs.map(e => ({ e, w: S.wo.find(y => y.id === e.src) })).filter(r => r.w).sort((a, b) => (b.w.date || '').localeCompare(a.w.date || '') || String(b.w.no).localeCompare(String(a.w.no)));
      res.innerHTML = `<div class="card" style="padding:0"><div class="table-wrap" style="border:none"><table><thead><tr><th>${L('شماره', 'No.')}</th><th>${L('وضعیت', 'Status')}</th><th>${L('اولویت', 'Priority')}</th><th>${L('تاریخ صدور', 'Issued')}</th><th>${L('تجهیز', 'Equipment')}</th><th>${L('تخصص', 'Discipline')}</th><th>${L('نوع', 'Type')}</th><th>${L('شرح کار', 'Description')}</th><th>${L('مسئول / انجام‌دهنده', 'Assignee / done by')}</th><th>${L('مهلت', 'Due')}</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map(({ e, w }) => { const st = WO_STAT.find(x => x[0] === w.status) || WO_STAT[0], pr = WO_PRIO.find(x => x[0] === w.priority) || WO_PRIO[1]; const late = w.dueDate && w.status !== 'done' && w.status !== 'cancelled' && w.dueDate < todayISO(); return `<tr><td class="cell-strong cell-mono">${esc(w.no || '—')}</td><td><span class="tag ${st[2]}">${L(st[1][0], st[1][1])}</span></td><td><span class="tag ${pr[2]}">${L(pr[1][0], pr[1][1])}</span></td><td class="cell-mono">${jStr(w.date)}</td><td class="cell-strong">${esc(e.eqName)}</td><td>${discTag(e.disc)}</td><td>${esc(woTypeL(w.type))}</td><td>${esc(w.description || '')}</td><td>${esc(e.by.join('، ') || '—')}</td><td class="cell-mono" style="${late ? 'color:var(--red);font-weight:700' : ''}">${w.dueDate ? jStr(w.dueDate) : '—'}</td>
        <td><div class="row-actions">${w.status === 'new' ? `<button class="btn btn-sm" data-go="${w.id}">▶ ${L('شروع', 'Start')}</button>` : ''}${w.status === 'progress' ? `<button class="btn btn-sm" data-fin="${w.id}">✓ ${L('تکمیل', 'Complete')}</button>` : ''}<span class="icon-sm" data-e="${w.id}">✎</span><span class="icon-sm" data-d="${w.id}">🗑</span></div></td></tr>`; }).join('') : `<tr><td colspan="11"><div class="empty"><h4>${L('دستورکاری یافت نشد', 'No work orders found')}</h4></div></td></tr>`}</tbody></table></div></div>`;
      res.querySelectorAll('[data-e]').forEach(b => b.onclick = () => woForm(S.wo.find(x => x.id === b.dataset.e)));
      res.querySelectorAll('[data-go]').forEach(b => b.onclick = async () => { const w = S.wo.find(x => x.id === b.dataset.go); await fbUpd('wo', w.id, { status: 'progress', startedAt: todayISO() }); logAct(L('شروع دستورکار', 'Work order started'), w.no); toast(L('دستورکار در حال انجام است', 'Work order in progress')); });
      res.querySelectorAll('[data-fin]').forEach(b => b.onclick = () => { const w = S.wo.find(x => x.id === b.dataset.fin); modal(L('تکمیل دستورکار ', 'Complete work order ') + w.no, fText('f_by', L('انجام‌دهنده (چند نفر را با ویرگول جدا کنید)', 'Done by (separate several names with a comma)'), w.doneBy || w.assignee) + fNum('f_hrs', L('ساعت کار انجام‌شده', 'Hours spent'), w.hours) + fArea('f_note', L('گزارش انجام کار', 'Completion notes'), w.completionNote), async (m) => { await fbUpd('wo', w.id, { status: 'done', completedAt: todayISO(), doneBy: gv(m, 'f_by').trim(), hours: gv(m, 'f_hrs') === '' ? null : Number(toEn(gv(m, 'f_hrs'))), completionNote: gv(m, 'f_note').trim() }); logAct(L('تکمیل دستورکار', 'Work order completed'), w.no); toast(L('دستورکار تکمیل شد', 'Work order completed')); }, { saveLabel: L('ثبت تکمیل', 'Mark complete') }); });
      res.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const w = S.wo.find(x => x.id === b.dataset.d); confirmDel(L('دستورکار ', 'Delete work order ') + w.no + L(' حذف شود؟', '?'), async () => { await fbDel('wo', w.id); logAct(L('حذف دستورکار', 'Deleted work order'), w.no); toast(L('حذف شد', 'Deleted')); }); });
      RK.bindExport(c.querySelector('#exp'), async () => ({ title: lab(spec.title) + ' — ' + L('دستورکارها', 'Work orders'), subtitle: '', meta: [[L('تعداد', 'Count'), D(rows.length)]].concat(advMeta('wo')),
        sections: [{ title: L('دستورکارها', 'Work orders'), table: { head: [L('شماره', 'No.'), L('وضعیت', 'Status'), L('اولویت', 'Priority'), L('تاریخ', 'Date'), L('تجهیز', 'Equipment'), L('تخصص', 'Discipline'), L('نوع', 'Type'), L('شرح', 'Description'), L('مسئول / انجام‌دهنده', 'Assignee / done by'), L('مهلت', 'Due'), L('ساعت کار', 'Hours')], rows: rows.map(({ e, w }) => [w.no || '—', woStatL(w.status), woPrioL(w.priority), jStr(w.date), e.eqName, discLab(e.disc), woTypeL(w.type), w.description || '', e.by.join('، ') || '—', w.dueDate ? jStr(w.dueDate) : '—', w.hours == null ? '—' : num(w.hours, 1)]) } }] }), () => spec.id + '-work-orders', toast);
    }
    bindAdv(c, 'wo', draw, () => vWo(c)); draw();
  }
  function woForm(ex, pre) {
    modal(ex ? L('ویرایش دستورکار ', 'Edit work order ') + (ex.no || '') : L('صدور دستورکار جدید', 'New work order'),
      fText('f_no', L('شماره دستورکار', 'Work order no.'), ex ? ex.no : nextWoNo()) + dateField('f_date', L('تاریخ صدور (شمسی)', 'Issue date (Jalali)'), ex && ex.date) +
      fSel('f_eq', L('تجهیز (اختیاری)', 'Equipment (optional)'), [{ v: '', l: '—' }].concat(eqOpts()), (ex || pre || {}).equipmentId) +
      `<div class="field-row">${fSel('f_type', L('نوع کار', 'Work type'), WO_TYPES.map(t => ({ v: t[0], l: L(t[1][0], t[1][1]) })), ex ? ex.type : ((pre && pre.type) || 'preventive'))}${fSel('f_prio', L('اولویت', 'Priority'), WO_PRIO.map(t => ({ v: t[0], l: L(t[1][0], t[1][1]) })), ex ? ex.priority : 'normal')}</div>` +
      fSel('f_disc', L('تخصص', 'Discipline'), discOpts(L('از تجهیز', 'From equipment')), ex && ex.disc) + fArea('f_desc', L('شرح کار', 'Work description'), (ex || pre || {}).description) + fText('f_asg', L('مسئول انجام (چند نفر را با ویرگول جدا کنید)', 'Assignee (separate several names with a comma)'), ex && ex.assignee) + dateField('f_due', L('مهلت انجام (شمسی)', 'Due date (Jalali)'), ex && ex.dueDate ? ex.dueDate : addDays(todayISO(), 7), true) +
      fSel('f_status', L('وضعیت', 'Status'), WO_STAT.map(t => ({ v: t[0], l: L(t[1][0], t[1][1]) })), ex ? ex.status : 'new'),
      async (m) => {
        const desc = gv(m, 'f_desc').trim(); if (!desc) { toast(L('شرح کار را وارد کنید', 'Describe the work')); return false; }
        const status = gv(m, 'f_status');
        const rec = { no: gv(m, 'f_no').trim() || nextWoNo(), date: dateVal(m, 'f_date'), equipmentId: gv(m, 'f_eq'), disc: gv(m, 'f_disc'), type: gv(m, 'f_type'), priority: gv(m, 'f_prio'), description: desc, assignee: gv(m, 'f_asg').trim(), dueDate: dateVal(m, 'f_due'), status };
        if (status === 'done' && !(ex && ex.completedAt)) rec.completedAt = todayISO();
        if (ex) await fbUpd('wo', ex.id, rec); else await fbAdd('wo', Object.assign({ createdAt: todayISO() }, rec));
        logAct(ex ? L('ویرایش دستورکار', 'Edited work order') : L('صدور دستورکار', 'Issued work order'), rec.no + ' — ' + desc); toast(L('ذخیره شد', 'Saved'));
      });
  }

  /* =====================================================================
     PROFESSIONAL SEARCH — shared by inspections / repairs / work orders
     and the search centre (disciplines, person work record, export)
     ===================================================================== */
  const SS = window.SWRO_SEARCH;
  const discLab = (k) => lab(SS.discInfo(k));
  const discTag = (k) => { const d = SS.discInfo(k); return `<span class="tag" style="background:${d.c}22;color:${d.c}">${esc(lab(d))}</span>`; };
  const discOpts = (first) => [{ v: '', l: first }].concat(SS.DISC.map(d => ({ v: d.k, l: lab(d) })));
  const eqOf = (id) => S.equipment.find(e => e.id === id);
  const evAll = () => SS.events(S);
  const kindLab = (k) => lab(SS.KINDS.find(x => x.k === k) || { fa: k, en: k });
  const evStatL = (e) => e.kind === 'pm' ? L('انجام‌شده', 'Done') : e.kind === 'cm' ? (e.stRaw === 'closed' ? L('بسته‌شده', 'Closed') : L('باز', 'Open')) : woStatL(e.stRaw);
  const parseJ = (str) => { const t = toEn(String(str || '')).trim().replace(/[-.]/g, '/'); const m = t.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/); if (!m) return ''; const y = +m[1], mo = +m[2], d = +m[3]; if (mo < 1 || mo > 12 || d < 1 || d > daysInJ(y, mo)) return ''; return jToISO(y, mo, d); };
  const jTxt = (iso) => { const p = isoToJ(iso); return `${p.year}/${String(p.month).padStart(2, '0')}/${String(p.day).padStart(2, '0')}`; };
  const advState = (key) => { UI.adv = UI.adv || {}; return UI.adv[key] || (UI.adv[key] = { q: '', discs: [], kinds: [], person: '', fromTxt: '', toTxt: '', st: '', eqId: '', grp: '' }); };
  const advFilter = (key) => { const a = advState(key); return { q: a.q, discs: a.discs, kinds: a.kinds, person: a.person, from: parseJ(a.fromTxt), to: parseJ(a.toTxt), st: a.st, eqId: a.eqId }; };
  const advActive = (f) => !!(f.q || f.discs.length || (f.kinds && f.kinds.length) || f.person || f.from || f.to || f.st || f.eqId);
  /* human-readable description of the active filters → report meta */
  function advMeta(key) {
    const a = advState(key), f = advFilter(key), m = [];
    if (f.q) m.push([L('عبارت جستجو', 'Search'), f.q]);
    if (f.person) m.push([L('فرد', 'Person'), f.person]);
    if (f.discs.length) m.push([L('تخصص', 'Discipline'), f.discs.map(discLab).join('، ')]);
    if (f.kinds && f.kinds.length) m.push([L('نوع', 'Type'), f.kinds.map(kindLab).join('، ')]);
    if (f.eqId) m.push([L('تجهیز', 'Equipment'), eqName(f.eqId)]);
    if (f.st) m.push([L('وضعیت', 'Status'), lab(SS.STAT.find(x => x.k === f.st))]);
    if (f.from || f.to) m.push([L('بازه', 'Period'), (f.from ? jStr(f.from) : '…') + ' → ' + (f.to ? jStr(f.to) : '…')]);
    return m;
  }
  function advHTML(key, o) {
    o = o || {}; const a = advState(key), ppl = SS.people(evAll());
    const rng = [[7, L('۷ روز', '7 d')], [30, L('۳۰ روز', '30 d')], [90, L('۹۰ روز', '90 d')], ['y', L('امسال', 'This year')], [0, L('همه', 'All')]];
    return `<div class="card adv" id="adv_${key}">
      <div class="adv-row"><div class="search">🔍<input id="a_q" autocomplete="off" placeholder="${L('جستجوی چندکلمه‌ای: تجهیز، شرح، اقدام، قطعه، نام فرد، شماره دستورکار…', 'Multi-word search: equipment, issue, action, part, person, WO no…')}" value="${esc(a.q)}"></div>
        <div class="search" style="max-width:270px;flex:none">👤<input id="a_person" list="a_ppl" autocomplete="off" placeholder="${L('نام فرد (کارنامه)', 'Person (work record)')}" value="${esc(a.person)}"><datalist id="a_ppl">${ppl.map(p => `<option value="${esc(p.name)}">${D(p.n)} ${L('کار', 'jobs')}</option>`).join('')}</datalist></div></div>
      ${o.people ? `<div class="adv-row"><span class="adv-lab">${L('افراد', 'People')}</span>${ppl.slice(0, 10).map(p => `<button type="button" class="chip ${SS.norm(a.person) === p.key ? 'on' : ''}" data-ppl="${esc(p.name)}">${esc(p.name)} · ${D(p.n)}</button>`).join('') || `<span class="adv-hint">${L('هنوز نام فردی ثبت نشده است', 'No names recorded yet')}</span>`}</div>` : ''}
      ${o.kinds ? `<div class="adv-row"><span class="adv-lab">${L('نوع', 'Type')}</span>${SS.KINDS.map(k => `<button type="button" class="chip ${a.kinds.includes(k.k) ? 'on' : ''}" data-kind="${k.k}">${esc(lab(k))}</button>`).join('')}</div>` : ''}
      <div class="adv-row"><span class="adv-lab">${L('تخصص', 'Discipline')}</span>${SS.DISC.map(d => `<button type="button" class="chip ${a.discs.includes(d.k) ? 'on' : ''}" data-disc="${d.k}" style="--cc:${d.c}">${esc(lab(d))}</button>`).join('')}</div>
      <div class="adv-row"><span class="adv-lab">${L('بازه', 'Period')}</span>
        <input class="mini" id="a_from" inputmode="numeric" autocomplete="off" placeholder="${L('از ۱۴۰۵/۰۱/۰۱', 'From 1405/01/01')}" value="${esc(a.fromTxt)}"><input class="mini" id="a_to" inputmode="numeric" autocomplete="off" placeholder="${L('تا ۱۴۰۵/۱۲/۲۹', 'To 1405/12/29')}" value="${esc(a.toTxt)}">
        ${rng.map(r => `<button type="button" class="chip sm" data-rng="${r[0]}">${r[1]}</button>`).join('')}</div>
      <div class="adv-row">${o.status ? `<select id="a_st"><option value="">${L('همه وضعیت‌ها', 'All statuses')}</option>${SS.STAT.map(s => `<option value="${s.k}" ${a.st === s.k ? 'selected' : ''}>${esc(lab(s))}</option>`).join('')}</select>` : ''}
        ${o.eq ? `<select id="a_eq"><option value="">${L('همه تجهیزات', 'All equipment')}</option>${S.equipment.slice().sort((x, y) => x.name.localeCompare(y.name, 'fa')).map(e => `<option value="${e.id}" ${a.eqId === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>` : ''}
        ${o.group ? `<select id="a_grp"><option value="">${L('بدون گروه‌بندی', 'No grouping')}</option>${[['disc', L('گروه‌بندی بر اساس تخصص', 'Group by discipline')], ['person', L('گروه‌بندی بر اساس فرد', 'Group by person')], ['eq', L('گروه‌بندی بر اساس تجهیز', 'Group by equipment')], ['kind', L('گروه‌بندی بر اساس نوع', 'Group by type')], ['month', L('گروه‌بندی بر اساس ماه', 'Group by month')]].map(g => `<option value="${g[0]}" ${a.grp === g[0] ? 'selected' : ''}>${g[1]}</option>`).join('')}</select>` : ''}
        <button type="button" class="btn btn-sm" id="a_clear">✕ ${L('پاک‌کردن فیلترها', 'Clear filters')}</button></div></div>`;
  }
  function bindAdv(c, key, onChange, rerender) {
    const a = advState(key), p = document.getElementById('adv_' + key); if (!p) return;
    const q = (id) => p.querySelector('#' + id);
    q('a_q').oninput = (e) => { a.q = e.target.value; onChange(); };
    const per = q('a_person'); per.oninput = per.onchange = (e) => { a.person = e.target.value; p.querySelectorAll('[data-ppl]').forEach(b => b.classList.toggle('on', SS.norm(a.person) === SS.norm(b.dataset.ppl))); onChange(); };
    p.querySelectorAll('[data-ppl]').forEach(b => b.onclick = () => { a.person = SS.norm(a.person) === SS.norm(b.dataset.ppl) ? '' : b.dataset.ppl; per.value = a.person; p.querySelectorAll('[data-ppl]').forEach(x => x.classList.toggle('on', SS.norm(a.person) === SS.norm(x.dataset.ppl))); onChange(); });
    const tog = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };
    p.querySelectorAll('[data-disc]').forEach(b => b.onclick = () => { tog(a.discs, b.dataset.disc); b.classList.toggle('on', a.discs.includes(b.dataset.disc)); onChange(); });
    p.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { tog(a.kinds, b.dataset.kind); b.classList.toggle('on', a.kinds.includes(b.dataset.kind)); onChange(); });
    q('a_from').oninput = (e) => { a.fromTxt = e.target.value; onChange(); }; q('a_to').oninput = (e) => { a.toTxt = e.target.value; onChange(); };
    p.querySelectorAll('[data-rng]').forEach(b => b.onclick = () => {
      const v = b.dataset.rng, t = todayISO();
      if (v === '0') { a.fromTxt = ''; a.toTxt = ''; } else if (v === 'y') { a.fromTxt = jTxt(jToISO(curJY(), 1, 1)); a.toTxt = jTxt(t); } else { a.fromTxt = jTxt(addDays(t, -Number(v))); a.toTxt = jTxt(t); }
      q('a_from').value = a.fromTxt; q('a_to').value = a.toTxt; onChange();
    });
    ['a_st:st', 'a_eq:eqId', 'a_grp:grp'].forEach(x => { const [id, k] = x.split(':'), el = q(id); if (el) el.onchange = (e) => { a[k] = e.target.value; onChange(); }; });
    q('a_clear').onclick = () => { UI.adv[key] = null; rerender(); };
  }
  const pmDefEv = (p) => { const eq = eqOf(p.equipmentId); return { id: 'def:' + p.id, kind: 'pm', date: p.lastDone || p.createdAt || '', eqId: p.equipmentId, eqName: eq ? eq.name : '—', eqSerial: eq ? eq.serial || '' : '', eqLoc: eq ? eq.location || '' : '', title: p.title || '', detail: p.notes || '', action: '', by: [], disc: SS.discOf(p, eq), st: 'done', materials: '', no: '', type: '' }; };
  function pmMatch(p, f, perf) {
    const mine = perf.filter(e => e.src === p.id);
    if (!SS.filter([pmDefEv(p)].concat(mine), { q: f.q, discs: f.discs, eqId: f.eqId }).length) return false;
    if (f.person || f.from || f.to) return SS.filter(mine, { person: f.person, from: f.from, to: f.to }).length > 0;
    return true;
  }
  const evRow = (e) => [jStr(e.date), kindLab(e.kind), discLab(e.disc), e.eqName, e.no ? e.no + ' — ' + (e.title || '') : (e.title || ''), e.action || '', e.by.join('، ') || '—', evStatL(e)];
  const EV_HEAD = () => [L('تاریخ', 'Date'), L('نوع', 'Type'), L('تخصص', 'Discipline'), L('تجهیز', 'Equipment'), L('شرح', 'Description'), L('اقدام / یادداشت', 'Action / note'), L('انجام‌دهنده', 'Done by'), L('وضعیت', 'Status')];
  const evTable = (list, cap) => { const shown = cap ? list.slice(0, cap) : list; return `<div class="card" style="padding:0"><div class="table-wrap" style="border:none"><table><thead><tr>${EV_HEAD().map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${shown.length ? shown.map(e => `<tr><td class="cell-mono">${jStr(e.date)}</td><td><span class="tag ${e.kind === 'cm' ? 'tag-amber' : e.kind === 'wo' ? 'tag-blue' : 'tag-green'}">${esc(kindLab(e.kind))}</span></td><td>${discTag(e.disc)}</td><td class="cell-strong">${esc(e.eqName)}</td><td>${e.no ? `<span class="cell-mono">${esc(e.no)}</span> ` : ''}${esc(e.title || '')}</td><td>${esc(e.action || '—')}</td><td>${esc(e.by.join('، ') || '—')}</td><td><span class="tag ${e.st === 'open' ? 'tag-amber' : e.st === 'cancelled' ? 'tag-muted' : 'tag-green'}">${esc(evStatL(e))}</span></td></tr>`).join('') : `<tr><td colspan="8"><div class="empty"><h4>${L('نتیجه‌ای یافت نشد', 'No results')}</h4><p>${L('فیلترها را تغییر دهید یا پاک کنید.', 'Change or clear the filters.')}</p></div></td></tr>`}</tbody></table></div></div>${cap && list.length > cap ? `<p class="adv-hint" style="margin:8px 4px">${L('فقط ' + D(cap) + ' ردیف نخست نمایش داده شد؛ خروجی PDF/Excel شامل همهٔ ' + D(list.length) + ' ردیف است.', 'Only the first ' + cap + ' rows are shown; the PDF/Excel export contains all ' + list.length + ' rows.')}</p>` : ''}`; };

  /* ---------- search centre: everything in one place ---------- */
  const monthKey = (iso) => { const p = isoToJ(iso || todayISO()); return `${p.year}/${String(p.month).padStart(2, '0')} — ${mName(p.month)}`; };
  function groupEvents(list, g) {
    if (!g) return [{ key: '', items: list }];
    const fn = { disc: (e) => discLab(e.disc), person: (e) => e.by.length ? e.by : [L('— بدون نام —', '— unnamed —')], eq: (e) => e.eqName, kind: (e) => kindLab(e.kind), month: (e) => monthKey(e.date) }[g];
    const r = SS.groupBy(list, fn); if (g === 'month') r.sort((a, b) => b.key.localeCompare(a.key)); else r.sort((a, b) => b.items.length - a.items.length); return r;
  }
  function buildSearchReport(key, list) {
    const f = advFilter(key), a = advState(key), sm = SS.summary(list), fa = isFa();
    const byDisc = SS.groupBy(list, (e) => e.disc).map(g => [discLab(g.key), D(g.items.filter(e => e.kind === 'pm').length), D(g.items.filter(e => e.kind === 'cm').length), D(g.items.filter(e => e.kind === 'wo').length), D(g.items.length)]);
    const byPer = SS.groupBy(list, (e) => e.by.length ? e.by : [L('— بدون نام —', '— unnamed —')]).sort((x, y) => y.items.length - x.items.length).map(g => [g.key, D(g.items.filter(e => e.kind === 'pm').length), D(g.items.filter(e => e.kind === 'cm').length), D(g.items.filter(e => e.kind === 'wo').length), D(g.items.length), num(g.items.reduce((s, e) => s + (e.hours || 0), 0), 1)]);
    const sections = [{ title: L('خلاصه', 'Summary'), kpis: [{ label: L('کل موارد', 'Total'), value: D(sm.total), unit: '' }, { label: L('بازدید', 'Inspections'), value: D(sm.pm), unit: '' }, { label: L('تعمیر', 'Repairs'), value: D(sm.cm), unit: '' }, { label: L('دستورکار', 'Work orders'), value: D(sm.wo), unit: '' }, { label: L('نفرات', 'People'), value: D(sm.persons), unit: '' }, { label: L('ساعت کار ثبت‌شده', 'Hours logged'), value: num(sm.hours, 1), unit: L('ساعت', 'h') }] }];
    if (byDisc.length) sections.push({ title: L('تفکیک بر اساس تخصص', 'By discipline'), table: { head: [L('تخصص', 'Discipline'), L('بازدید', 'Inspections'), L('تعمیر', 'Repairs'), L('دستورکار', 'Work orders'), L('جمع', 'Total')], rows: byDisc } });
    if (byPer.length) sections.push({ title: L('تفکیک بر اساس فرد', 'By person'), table: { head: [L('نام', 'Name'), L('بازدید', 'Inspections'), L('تعمیر', 'Repairs'), L('دستورکار', 'Work orders'), L('جمع', 'Total'), L('ساعت', 'Hours')], rows: byPer } });
    groupEvents(list, a.grp).forEach(g => sections.push({ title: g.key ? (L('جزئیات — ', 'Details — ') + g.key + ' (' + D(g.items.length) + ')') : L('جزئیات کارها', 'Work details'), table: { head: EV_HEAD(), rows: g.items.map(evRow) } }));
    return { title: lab(spec.title) + ' — ' + (f.person ? L('کارنامهٔ ', 'Work record — ') + f.person : L('گزارش جستجوی نگهداری', 'Maintenance search report')), subtitle: '', meta: [[L('تعداد نتایج', 'Results'), D(sm.total)]].concat(advMeta(key)), sections };
  }
  function vMs(c) {
    setTitle(L('مرکز جستجو و کارنامه', 'Search centre & work record'), L('جستجو در همهٔ بازدیدها، تعمیرات و دستورکارها — با تفکیک تخصص و فرد', 'Search all inspections, repairs and work orders — by discipline and person'));
    c.innerHTML = `<div class="toolbar"><div style="flex:1"></div><div id="exp">${RK.exportBarHTML()}</div></div>${advHTML('ms', { kinds: true, status: true, eq: true, group: true, people: true })}<div id="res"></div>`;
    const res = c.querySelector('#res');
    const draw = () => {
      const f = advFilter('ms'), a = advState('ms'), list = SS.filter(evAll(), f), sm = SS.summary(list);
      const kp = (l, v, col) => `<div class="card kpi" style="--k:${col};margin:0"><div class="kpi-label">${l}</div><div class="kpi-value">${v}</div></div>`;
      let person = '';
      if (f.person) {
        const pk = SS.norm(f.person), mine = list.filter(e => e.by.some(n => SS.norm(n).indexOf(pk) >= 0)), byD = SS.groupBy(mine, (e) => e.disc);
        person = `<div class="card" style="margin-bottom:12px"><div style="font-weight:800;margin-bottom:8px">👤 ${L('کارنامهٔ ', 'Work record — ')}${esc(f.person)}</div><div style="display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13px;color:var(--text-muted)"><span>${L('بازدید', 'Inspections')}: <b>${D(sm.pm)}</b></span><span>${L('تعمیر', 'Repairs')}: <b>${D(sm.cm)}</b></span><span>${L('دستورکار', 'Work orders')}: <b>${D(sm.wo)}</b></span><span>${L('ساعت کار', 'Hours')}: <b>${num(sm.hours, 1)}</b></span><span>${L('تجهیزات متفاوت', 'Distinct equipment')}: <b>${D(sm.equipment)}</b></span></div><div style="margin-top:8px">${byD.map(g => `${discTag(g.key)} <b style="margin-inline-end:10px">${D(g.items.length)}</b>`).join('')}</div></div>`;
      }
      res.innerHTML = `<div class="grid kpi-row" style="margin-bottom:12px">${kp(L('کل نتایج', 'Results'), D(sm.total), 'var(--accent-2)')}${kp(L('بازدید', 'Inspections'), D(sm.pm), 'var(--green)')}${kp(L('تعمیر', 'Repairs'), D(sm.cm), 'var(--amber)')}${kp(L('دستورکار', 'Work orders'), D(sm.wo), 'var(--accent-2)')}${kp(L('نفرات', 'People'), D(sm.persons), 'var(--text-dim)')}</div>${person}
        ${groupEvents(list.slice(0, 500), a.grp).map(g => (g.key ? `<div class="grp-head">${esc(g.key)} <span>${D(g.items.length)}</span></div>` : '') + evTable(g.items)).join('')}
        ${list.length > 500 ? `<p class="adv-hint" style="margin:8px 4px">${L('فقط ۵۰۰ ردیف نخست نمایش داده شد؛ خروجی شامل همهٔ ' + D(list.length) + ' ردیف است.', 'Only the first 500 rows are shown; the export contains all ' + list.length + ' rows.')}</p>` : ''}`;
      RK.bindExport(c.querySelector('#exp'), async () => buildSearchReport('ms', list), () => spec.id + '-search' + (f.person ? '-' + f.person.replace(/\s+/g, '_') : ''), toast);
    };
    bindAdv(c, 'ms', draw, () => vMs(c)); draw();
  }

  /* =====================================================================
     EQUIPMENT PASSPORT (QR) — secure, view-only dossier + printable labels
     ===================================================================== */
  const QRB = () => { try { return localStorage.getItem('swro-qr-base') || ''; } catch (e) { return ''; } };
  const qrBase = () => QRB() || new URL('index.html', location.href).href.split('?')[0].split('#')[0];
  const qrUrl = (id) => qrBase() + '?eq=' + encodeURIComponent(id);
  function passportModel(eq) {
    const evs = SS.events(S).filter(e => e.eqId === eq.id), pms = S.pm.filter(p => p.equipmentId === eq.id);
    const perf = evs.filter(e => e.kind === 'pm'), cms = evs.filter(e => e.kind === 'cm'), wos = evs.filter(e => e.kind === 'wo');
    const lastOf = (a) => a.length ? a.reduce((m, e) => e.date > m ? e.date : m, '') : '';
    const hours = wos.reduce((s, e) => s + (e.hours || 0), 0);
    return {
      org: L('کارخانه آب‌شیرین‌کن ۱ — رستم‌پور', 'Desalination Plant 1 — Rostampour'),
      title: L('شناسنامه و سوابق نگهداری تجهیز', 'Equipment dossier & maintenance history'), sub: eq.name,
      info: [[L('نام تجهیز', 'Equipment'), eq.name], [L('دسته', 'Category'), catLab(eq.category)], [L('تخصص', 'Discipline'), discLab(SS.discOfEq(eq))], [L('شماره سریال / پلاک', 'Serial / tag'), eq.serial || ''],
        [L('محل نصب', 'Location'), eq.location || ''], [L('تاریخ نصب', 'Install date'), eq.installDate ? jStr(eq.installDate) : ''], [L('مرحلهٔ فرایند', 'Process stage'), eq.stage && SP.STAGES[eq.stage] ? lab(SP.STAGES[eq.stage]) : ''], [L('تاریخ تهیه', 'Issued'), jStr(todayISO())]],
      kpis: [{ label: L('بازدید انجام‌شده', 'Inspections done'), value: D(perf.length) }, { label: L('تعمیر / خرابی', 'Repairs'), value: D(cms.length) }, { label: L('تعمیر باز', 'Open repairs'), value: D(cms.filter(e => e.st === 'open').length) }, { label: L('دستورکار', 'Work orders'), value: D(wos.length) }, { label: L('آخرین بازدید', 'Last inspection'), value: lastOf(perf) ? jStr(lastOf(perf)) : '—' }, { label: L('آخرین تعمیر', 'Last repair'), value: lastOf(cms) ? jStr(lastOf(cms)) : '—' }, { label: L('ساعت کار ثبت‌شده', 'Hours logged'), value: num(hours, 1) }],
      notes: eq.notes || '',
      sections: [
        { title: L('برنامهٔ بازدیدهای دوره‌ای', 'Periodic inspection plan'), head: [L('بازدید', 'Inspection'), L('تناوب', 'Interval'), L('آخرین انجام', 'Last done'), L('موعد بعدی', 'Next due'), L('وضعیت', 'Status'), L('تخصص', 'Discipline')], empty: L('بازدیدی تعریف نشده است', 'No inspections defined'),
          rows: pms.map(p => { const st = pmStat(p); return [p.title, freqL(p.freqDays), p.lastDone ? jStr(p.lastDone) : '—', jStr(st.due), st.k === 'overdue' ? L('معوق', 'Overdue') : st.k === 'soon' ? L('نزدیک موعد', 'Due soon') : L('به‌روز', 'On time'), discLab(SS.discOf(p, eq))]; }) },
        { title: L('سابقهٔ کامل انجام بازدیدها (جدیدترین اول)', 'Full inspection history (newest first)'), head: [L('تاریخ', 'Date'), L('بازدید', 'Inspection'), L('انجام‌دهنده', 'Done by'), L('توضیحات / نتیجه', 'Notes / result'), L('تخصص', 'Discipline')], empty: L('بازدیدی انجام نشده است', 'No inspection recorded'),
          rows: perf.slice().sort((a, b) => b.date.localeCompare(a.date)).map(e => [jStr(e.date), e.title, e.by.join('، ') || '—', e.action || '—', discLab(e.disc)]) },
        { title: L('تعمیرات و خرابی‌ها (جدیدترین اول)', 'Repairs & failures (newest first)'), head: [L('تاریخ', 'Date'), L('شرح خرابی', 'Issue'), L('اقدام انجام‌شده', 'Action taken'), L('تکنسین', 'Technician'), L('قطعات / متریال', 'Parts'), L('وضعیت', 'Status'), L('تاریخ بسته‌شدن', 'Closed'), L('تخصص', 'Discipline')], empty: L('خرابی یا تعمیری ثبت نشده است', 'No repairs recorded'),
          rows: cms.slice().sort((a, b) => b.date.localeCompare(a.date)).map(e => [jStr(e.date), e.title, e.action || '—', e.by.join('، ') || '—', e.materials || '—', evStatL(e), e.closedAt ? jStr(e.closedAt) : '—', discLab(e.disc)]) },
        { title: L('دستورکارها (جدیدترین اول)', 'Work orders (newest first)'), head: [L('شماره', 'No.'), L('تاریخ', 'Date'), L('نوع', 'Type'), L('اولویت', 'Priority'), L('شرح کار', 'Description'), L('مسئول / انجام‌دهنده', 'Assignee / done by'), L('وضعیت', 'Status'), L('ساعت', 'Hours'), L('گزارش انجام', 'Completion note')], empty: L('دستورکاری ثبت نشده است', 'No work orders'),
          rows: wos.slice().sort((a, b) => b.date.localeCompare(a.date)).map(e => [e.no || '—', jStr(e.date), woTypeL(e.type), woPrioL(e.prio), e.title, e.by.join('، ') || '—', evStatL(e), e.hours == null ? '—' : num(e.hours, 1), e.action || '—']) }]
    };
  }
  function openPassport(eqId) { UI.passEq = eqId; UI.passSeen = null; go('passport'); }
  function vPassport(c) {
    setTitle(L('شناسنامهٔ تجهیز', 'Equipment dossier'), L('نمایش فقط‌خواندنی و امن', 'Secure view-only display'));
    const eq = S.equipment.find(e => e.id === UI.passEq), loaded = S.equipment.length > 0 || UI.passWait > 8;
    if (!eq) {
      if (UI.passInst) { UI.passInst.destroy(); UI.passInst = null; }
      UI.passWait = (UI.passWait || 0) + 1;
      c.innerHTML = `<div class="card login-note"><h3>${loaded && UI.passWait > 8 ? L('تجهیز یافت نشد', 'Equipment not found') : L('در حال بارگذاری شناسنامه…', 'Loading the dossier…')}</h3><p style="color:var(--text-muted);font-size:13px;margin:8px 0 14px">${loaded && UI.passWait > 8 ? L('این برچسب به تجهیزی اشاره می‌کند که حذف شده یا در دسترس شما نیست.', 'This label points to equipment that was deleted or that you cannot access.') : L('لطفاً چند لحظه صبر کنید.', 'Please wait a moment.')}</p><button class="btn" id="ppHome">${L('بازگشت به داشبورد', 'Back to the dashboard')}</button></div>`;
      document.getElementById('ppHome').onclick = () => { UI.passEq = null; go('dashboard'); };
      if (UI.passWait <= 8) setTimeout(() => { if (S.view === 'passport') renderCurrent(); }, 900);
      return;
    }
    const model = passportModel(eq), sig = JSON.stringify(model);
    if (UI.passInst && UI.passSig === sig && c.querySelector('.pp-root')) return;       // unchanged data: keep the open viewer (and its lock state)
    if (UI.passInst) { UI.passInst.destroy(); UI.passInst = null; }
    const first = UI.passSeen !== eq.id; UI.passSeen = eq.id; UI.passSig = sig; UI.passWait = 0;
    UI.passInst = window.SWRO_PASS.open(c, model, {
      user: (window.Role && window.Role.user && window.Role.user()) || (auth.currentUser && auth.currentUser.email || '').split('@')[0] || '—', fa: isFa(),
      labels: { close: L('بستن', 'Close'), note: L('🔒 این سند فقط برای مشاهدهٔ لحظه‌ای است: دانلود، چاپ و کپی غیرفعال است و نام شما و زمان مشاهده روی هر صفحه ثبت می‌شود.', '🔒 View-only for this moment: download, print and copy are disabled, and your name and the time are stamped on every page.'), locked: L('نمایش به‌دلیل امنیت قفل شد', 'Locked for security'), lockedSub: L('با خروج از صفحه یا عدم فعالیت، سند پنهان می‌شود.', 'The dossier hides when you leave the page or stay idle.'), unlock: L('نمایش مجدد', 'Show again'), viewOnly: L('فقط مشاهده', 'View only'), cont: L('(ادامه)', '(cont.)'), notes: L('توضیحات', 'Notes'), empty: L('موردی ثبت نشده است', 'Nothing recorded'), autoLock: L('قفل خودکار:', 'Auto-lock:') },
      onClose: () => { UI.passInst = null; UI.passEq = null; go(allowedView('equipment') ? 'equipment' : 'dashboard'); }
    });
    if (first) logAct(L('مشاهدهٔ شناسنامهٔ QR', 'Viewed QR dossier'), eq.name);
  }
  /* ---- QR dialog + labels ---- */
  const labelCss = `@page{size:A4;margin:8mm}*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial,sans-serif;color:#0f2438}.sheet{display:flex;flex-wrap:wrap;gap:0}.lb{width:63mm;height:76mm;border:1px dashed #9db0c2;padding:3.5mm;text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:space-between;page-break-inside:avoid}.lb .org{font-size:7.5pt;font-weight:700;color:#0b7a75}.lb svg{width:46mm;height:46mm}.lb .nm{font-size:10pt;font-weight:800;line-height:1.3;max-height:13mm;overflow:hidden}.lb .sr{font-size:7.5pt;color:#52708a}.lb .sc{font-size:7pt;color:#0f2438;border-top:1px solid #cfdbe6;padding-top:1.5mm;width:100%}.big .lb{width:100mm;height:120mm}.big .lb svg{width:76mm;height:76mm}.big .lb .nm{font-size:14pt;max-height:20mm}`;
  function labelsHTML(list, big) {
    const fa = isFa();
    return `<!doctype html><html lang="${fa ? 'fa' : 'en'}" dir="${fa ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>QR labels</title><style>${labelCss}</style></head><body><div class="sheet ${big ? 'big' : ''}">${list.map(e => `<div class="lb"><div class="org">${esc(L('آب‌شیرین‌کن ۱ — رستم‌پور', 'Desal Plant 1 — Rostampour'))}</div>${window.SWRO_QR.svg(qrUrl(e.id), { level: 'M', margin: 2 })}<div class="nm">${esc(e.name)}</div><div class="sr">${esc(e.serial || '')} ${e.location ? '· ' + esc(e.location) : ''}</div><div class="sc">${esc(L('اسکن کنید: سوابق بازدید و تعمیرات', 'Scan: inspection & repair history'))}</div></div>`).join('')}</div></body></html>`;
  }
  function printLabels(list, big) {
    if (!list.length) { toast(L('تجهیزی برای چاپ نیست', 'Nothing to print')); return; }
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(f);
    const d = f.contentWindow.document; d.open(); d.write(labelsHTML(list, big)); d.close(); UI.lastLabelHtml = labelsHTML(list, big);
    setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { console.error(e); } setTimeout(() => f.remove(), 90000); }, 450);
    logAct(L('چاپ برچسب QR', 'Printed QR labels'), list.length === 1 ? list[0].name : D(list.length) + ' ' + L('تجهیز', 'items'));
  }
  function qrModal(e) {
    modal(L('QR تجهیز — ', 'Equipment QR — ') + e.name,
      `<div style="text-align:center"><div class="qr-box" id="qrBox">${window.SWRO_QR.svg(qrUrl(e.id), { level: 'M', margin: 2, size: 240 })}</div><div style="font-weight:800;margin-top:8px">${esc(e.name)}</div><div style="color:var(--text-muted);font-size:12.5px">${esc(e.serial || '')} ${e.location ? '· ' + esc(e.location) : ''}</div></div>
      <div class="field" style="margin-top:12px"><label>${L('نشانی پایه‌ای که در QR نوشته می‌شود (نشانی نصب برنامه)', 'Base address written in the QR (the address of this app)')}</label><input type="text" id="qrBase" dir="ltr" value="${esc(qrBase())}"></div>
      <div class="pend-note" style="margin-top:6px">${L('کسی که QR را اسکن کند باید با نام کاربری خودش وارد برنامه شود؛ سپس فقط شناسنامهٔ این تجهیز را به‌صورت فقط‌مشاهده می‌بیند.', 'Whoever scans the QR must sign in with their own account; they then see only this equipment’s dossier, view-only.')}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn btn-primary" id="qrPrint">🖨 ${L('چاپ برچسب', 'Print label')}</button><button class="btn" id="qrPrintBig">🖨 ${L('برچسب بزرگ', 'Large label')}</button><button class="btn" id="qrOpen">📄 ${L('دیدن شناسنامه', 'Open dossier')}</button></div>`, null);
    const saveBase = () => { const v = document.getElementById('qrBase').value.trim(); try { if (v) localStorage.setItem('swro-qr-base', v); else localStorage.removeItem('swro-qr-base'); } catch (x) { } document.getElementById('qrBox').innerHTML = window.SWRO_QR.svg(qrUrl(e.id), { level: 'M', margin: 2, size: 240 }); };
    document.getElementById('qrBase').oninput = saveBase;
    document.getElementById('qrPrint').onclick = () => printLabels([e], false);
    document.getElementById('qrPrintBig').onclick = () => printLabels([e], true);
    document.getElementById('qrOpen').onclick = () => { document.getElementById('overlay').classList.remove('active'); openPassport(e.id); };
  }

  /* =====================================================================
     ACTIVITY LOG
     ===================================================================== */
  function vLog(c) {
    setTitle(L('لاگ فعالیت', 'Activity log'), L('تاریخچه ثبت و ویرایش‌ها', 'History of entries and edits'));
    const rows = [...S.log].sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 400);
    c.innerHTML = `<div class="toolbar"><div style="flex:1"></div><div id="exp">${RK.exportBarHTML()}</div></div><div class="card" style="padding:0"><div class="table-wrap" style="border:none;max-height:70vh;overflow:auto"><table><thead><tr><th>${L('تاریخ و ساعت', 'Date & time')}</th><th>${L('عملیات', 'Action')}</th><th>${L('جزئیات', 'Details')}</th></tr></thead><tbody>${rows.length ? rows.map(r => `<tr><td class="cell-mono">${jStr((r.at || '').slice(0, 10))} ${D((r.at || '').slice(11, 16))}</td><td class="cell-strong">${esc(r.action)}</td><td>${esc(r.detail || '')}</td></tr>`).join('') : `<tr><td colspan="3"><div class="empty"><h4>${L('رویدادی ثبت نشده', 'No events yet')}</h4></div></td></tr>`}</tbody></table></div></div>`;
    listExport('exp', () => L('لاگ فعالیت', 'Activity log'), () => [L('تاریخ و ساعت', 'Date & time'), L('عملیات', 'Action'), L('جزئیات', 'Details')], () => rows.map(r => [jStr((r.at || '').slice(0, 10)) + ' ' + D((r.at || '').slice(11, 16)), r.action, r.detail || '']), 'activity-log');
  }

  /* =====================================================================
     boot: auth gate, language/theme sync
     ===================================================================== */
  function applyTheme(m) { document.body.classList.toggle('dark-theme', m === 'dark'); }
  try { if (localStorage.getItem('rostampour-theme') === 'dark') applyTheme('dark'); } catch (e) { }
  window.addEventListener('message', (ev) => {
    const d = ev.data || {};
    if (d.rostampourTheme) { applyTheme(d.rostampourTheme); try { localStorage.setItem('rostampour-theme', d.rostampourTheme); } catch (e) { } if (S.ready) renderCurrent(); }
    if (d.rostampourNav) applyNav(d.rostampourNav);
    if (d.rostampourLang) { try { localStorage.setItem('rostampour-lang', d.rostampourLang); } catch (e) { } if (d.rostampourLang !== shownLang) { if (S.ready) { shell(); renderCurrent(); } else noAuth(); } }
  });
  function noAuth() {
    shownLang = getLang();
    document.documentElement.lang = isFa() ? 'fa' : 'en'; document.documentElement.dir = isFa() ? 'rtl' : 'ltr';
    root.innerHTML = `<div class="card login-note"><h3 style="margin-bottom:8px">${L('ابتدا وارد سامانه شوید', 'Please sign in first')}</h3><p style="color:var(--text-muted);font-size:13px;margin-bottom:16px">${L('این بخش فقط از داخل سامانه‌ی اصلی در دسترس است.', 'This section is available from inside the main application.')}</p><a class="btn btn-primary" href="index.html" target="_top">${L('رفتن به صفحه ورود', 'Go to sign-in')}</a></div>`;
  }
  /* navigation requests from the shell (alert centre / global search) */
  let navTry = 0;
  function applyNav(n) {
    const v = n && n.view;
    if (!v) return;
    const ok = () => { if (S.ready && ['dashboard', 'pfd', 'entry', 'client', 'reports', 'qreport', 'health', 'limits', 'equipment', 'pm', 'cm', 'wo', 'msearch', 'passport', 'log'].includes(v)) { if (v === 'passport') { UI.passEq = n.q || UI.passEq; UI.passSeen = null; UI.passWait = 0; } if (allowedView(v)) go(v); return true; } return false; };
    if (ok()) return;
    clearTimeout(applyNav._t); navTry = 0;
    (function retry() { if (ok() || ++navTry > 40) return; applyNav._t = setTimeout(retry, 300); })();
  }
  onAuthStateChanged(auth, (user) => {
    if (user && window.Role && window.Role.forUser(user)) {
      if (!S.ready) { S.ready = true; spec.groups.forEach(g => { }); if (!UI.an.scope) UI.an.scope = spec.groups[0].id; shell(); attach(); renderCurrent(); try { parent.postMessage({ rostampourReady: spec.id }, '*'); } catch (e) { } }
    } else { S.ready = false; unsubs.forEach(u => { try { u(); } catch (e) { } }); unsubs = []; noAuth(); }
  });
  root.innerHTML = '<div id="bootLoad" style="display:flex"><i></i></div>';
  setTimeout(() => { if (!S.ready && root.querySelector('#bootLoad')) noAuth(); }, 9000);
}
