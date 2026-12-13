/* ورود گروهی ثبت روزانهٔ ایستگاه توزیع آب پارس از اکسل — آداپتور cmm.html
   همان مسیر ذخیرهٔ فرم‌های دستی: fbAdd(prop, data) -> CMMFirebase.addDoc
   تاریخ‌ها در دیتابیس به‌صورت میلادی ISO (YYYY-MM-DD) نگه‌داری می‌شوند (همان خروجی parseJalaliInput). */
(function () {
  'use strict';
  var U = XLImport.util;
  function S(name) { try { return (0, eval)(name); } catch (e) { return undefined; } }   // دسترسی به let/const سراسری
  function st() { return S('state') || {}; }
  function metaT() { return S('TANKS_META') || { t20000: { label: 'مخزن ۲۰۰۰۰', capacity: 20000 }, t15000: { label: 'مخزن ۱۵۰۰۰', capacity: 15000 } }; }
  function metaP() { return S('PLANTS_META') || { norouzheh: 'کارخانه نورویژه', bonab: 'کارخانه بناب' }; }
  function metaU() { return S('PUMP_META') || { mainpump: 'پمپاژ اصلی', tankerload: 'بارگیری تانکر' }; }
  function nrm(s) { return U.digits(s).replace(/[‌‏‎]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim(); }
  function revKey(meta, label, pick) {
    var t = nrm(label), k;
    for (k in meta) if (nrm(pick ? pick(meta[k]) : meta[k]) === t) return k;
    return null;
  }
  /* ساعت: «HH:MM»، «H:MM:SS» یا کسر روز اکسل (مثلاً 0.5) -> 'HH:MM' یا null */
  function normTime(v) {
    var s = U.digits(v == null ? '' : v).trim(), m;
    if (!s) return null;
    if (/^\d*\.\d+$|^[01]$/.test(s)) {
      var mins = Math.round(parseFloat(s) * 1440) % 1440;
      return p2(Math.floor(mins / 60)) + ':' + p2(mins % 60);
    }
    m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return p2(+m[1]) + ':' + m[2];
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function need() {
    if (!(window.Role && Role.can && Role.can('daily'))) throw new Error('اجازهٔ ثبت داده روزانه را ندارید');
    if (!window.CMMFirebase || !CMMFirebase.isReady()) throw new Error('اتصال به پایگاه داده برقرار نیست');
  }
  async function addAll(prop, records) {
    need();
    var n = 0;
    for (var i = 0; i < records.length; i += 8) {
      var chunk = records.slice(i, i + 8);
      await Promise.all(chunk.map(function (r) { return fbAdd(prop, r); }));
      n += chunk.length;
    }
    return n;
  }
  var DATE = { key: 'date', label: 'تاریخ', type: 'date', required: true };

  var tankSheet = {
    name: 'سطح مخازن',
    columns: [
      { key: 'tank', label: 'مخزن', type: 'enum', required: true, values: ['مخزن ۲۰۰۰۰', 'مخزن ۱۵۰۰۰'] },
      DATE,
      { key: 'time', label: 'ساعت قرائت', type: 'text', required: true },
      { key: 'volume', label: 'حجم (m³)', type: 'num', required: true, min: 0, max: 20000 }
    ],
    keyOf: function (r) { return (revKey(metaT(), r.tank, function (x) { return x.label; }) || r.tank) + '|' + r.date_iso + '|' + (normTime(r.time) || r.time); },
    existingKeys: function () {
      return (st().tankReadings || []).filter(function (r) { return r.datetime; }).map(function (r) { return r.tankKey + '|' + r.datetime.slice(0, 10) + '|' + r.datetime.slice(11, 16); });
    },
    check: function (r) {
      if (!normTime(r.time)) return '«ساعت قرائت» معتبر نیست (مثال 08:30)';
      var k = revKey(metaT(), r.tank, function (x) { return x.label; });
      if (!k) return 'مخزن نامعتبر';
      if (r.volume > metaT()[k].capacity) return '«حجم (m³)» از ظرفیت مخزن (' + metaT()[k].capacity + ') بیشتر است';
      return '';
    },
    describe: function (r) { return r.tank + ' | ' + r.date + ' ' + (normTime(r.time) || r.time) + ' | ' + r.volume + ' m³'; },
    commit: function (rows) {
      var recs = rows.map(function (r) {
        var k = revKey(metaT(), r.tank, function (x) { return x.label; });
        return { createdAt: S('todayISO')(), tankKey: k, datetime: r.date_iso + 'T' + normTime(r.time) + ':00', volume: Math.min(Math.max(Number(r.volume) || 0, 0), metaT()[k].capacity) };
      });
      return addAll('tankReadings', recs);
    }
  };
  function dailySheet(name, prop, typeKey, typeLabel, metaFn, volLabel) {
    return {
      name: name,
      columns: [
        { key: 'kind', label: typeLabel, type: 'enum', required: true, values: Object.keys(metaFn()).map(function (k) { return metaFn()[k]; }) },
        DATE,
        { key: 'volume', label: volLabel, type: 'num', required: true, min: 0 }
      ],
      keyOf: function (r) { return (revKey(metaFn(), r.kind) || r.kind) + '|' + r.date_iso; },
      existingKeys: function () { return (st()[prop] || []).map(function (r) { return r[typeKey] + '|' + r.date; }); },
      check: function (r) { return revKey(metaFn(), r.kind) ? '' : typeLabel + ' نامعتبر'; },
      describe: function (r) { return r.kind + ' | ' + r.date + ' | ' + r.volume + ' m³'; },
      commit: function (rows) {
        var recs = rows.map(function (r) {
          var o = {}; o[typeKey] = revKey(metaFn(), r.kind); o.date = r.date_iso; o.volume = Number(r.volume) || 0; o.createdAt = S('todayISO')();
          return o;
        });
        return addAll(prop, recs);
      }
    };
  }
  var plantSheet = dailySheet('تولید کارخانه‌ها', 'plantProd', 'plant', 'کارخانه', metaP, 'حجم تولید (m³)');
  var pumpSheet = dailySheet('پمپاژ و بارگیری', 'pumpLoad', 'type', 'نوع', metaU, 'حجم (m³)');

  XLImport.register({
    id: 'station', title: 'ایستگاه توزیع آب پارس',
    sheets: [tankSheet, plantSheet, pumpSheet],
    log: function (msg) { try { if (typeof logActivity === 'function') logActivity('ورود گروهی از اکسل', msg); } catch (e) { } },
    refresh: function () {
      ['renderTanksView', 'renderPlantsView', 'renderPumpingView', 'refreshNavCounts', 'renderDashboard', 'renderPfdView'].forEach(function (f) {
        try { if (typeof window[f] === 'function') window[f](); else { var fn = S(f); if (typeof fn === 'function') fn(); } } catch (e) { console.warn(f, e); }
      });
    }
  });
})();
