/* Rostampour — Excel import adapter: کنتوربرداری انشعابات (meters.html)
   Needs window.__xlMeters (exposed by the module in meters.html) at call time. */
(function (global) {
  'use strict';
  function H() { return global.__xlMeters || null; }
  function U() { return global.XLImport.util; }
  function norm(s) { return U().digits(s == null ? '' : s).replace(/[‌‏‎]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, '').toLowerCase(); }
  function consumersByCode(code) { var h = H(); if (!h) return []; var k = norm(code); return h.S.consumers.filter(function (c) { return norm(c.code) === k; }); }
  function serialOf(dateStr) { var p = String(dateStr).split('/'); return H().serial(+p[0], +p[1], +p[2]); }
  function isClosed(row) { return norm(row.closed) === 'بله'; }
  /* previous non-closed reading strictly before `ser` for consumer (existing data + extra list) */
  function prevOf(cons, ser, extra) {
    var best = null;
    H().S.readings.concat(extra || []).forEach(function (r) {
      if (r.consumerId === cons.id && !r.closed && (r.mode || 'meter') === 'meter' && r.newReading != null && (r.periodSerial || 0) < ser && (!best || r.periodSerial > best.periodSerial)) best = r;
    });
    return best ? Number(best.newReading) || 0 : 0;
  }
  function can() { var h = H(); if (!h) return false; var r = h.role(); return r === 'admin' || r === 'operator'; }

  var columns = [
    { key: 'code', label: 'کد کنتور', type: 'text', required: true },
    { key: 'date', label: 'تاریخ قرائت (شمسی)', type: 'date', required: true },
    { key: 'neu', label: 'عدد جدید', type: 'num', min: 0 },
    { key: 'prev', label: 'عدد قبلی', type: 'num', min: 0 },
    { key: 'closed', label: 'تعطیل / خراب', type: 'enum', values: ['بله', 'خیر'] },
    { key: 'notes', label: 'توضیحات', type: 'text' }
  ];

  var sheet = {
    name: 'قرائت کنتور',
    columns: columns,
    keyOf: function (row) { var c = consumersByCode(row.code)[0]; return (c ? c.id : 'code:' + norm(row.code)) + '|' + serialOf(row.date); },
    existingKeys: function () {
      var h = H(), out = [];
      if (!h) return out;
      h.S.readings.forEach(function (r) { if (r.consumerId) out.push(r.consumerId + '|' + r.periodSerial); });
      return out;
    },
    check: function (row) {
      if (!H()) return 'بخش کنتوربرداری هنوز آماده نیست';
      var cs = consumersByCode(row.code);
      if (!cs.length) return 'کد کنتور «' + row.code + '» در لیست کنتورها نیست';
      if (cs.length > 1) return 'کد کنتور «' + row.code + '» تکراری است و مشخص نیست کدام کنتور مراد شماست';
      var c = cs[0];
      if (c.status === 'inactive') return 'کنتور «' + row.code + '» غیرفعال است';
      var ser = serialOf(row.date), closed = isClosed(row);
      if (!closed) {
        if (row.neu == null) return '«عدد جدید» خالی است (مگر آنکه کنتور تعطیل/خراب باشد)';
        var prev = row.prev != null ? row.prev : prevOf(c, ser);
        if (row.neu < prev) return 'عدد جدید (' + row.neu + ') کمتر از عدد قبلی (' + prev + ') است';
      }
      return '';
    },
    describe: function (row) {
      var c = consumersByCode(row.code)[0];
      return row.code + (c ? ' — ' + c.name : '') + ' | ' + row.date + ' | ' + (isClosed(row) ? 'تعطیل/خراب' : 'عدد جدید ' + row.neu + (row.prev != null ? ' (قبلی ' + row.prev + ')' : ''));
    },
    commit: async function (rows) {
      var h = H(); if (!h) throw new Error('not-ready');
      if (!can()) throw new Error('forbidden');
      var items = rows.map(function (r) { return { r: r, c: consumersByCode(r.code)[0], ser: serialOf(r.date) }; });
      items.sort(function (a, b) { return a.ser - b.ser; });
      var made = [], chain = [], i, it, prev, data;
      /* build all records first (chronological per consumer); abort before any write if one is invalid */
      for (i = 0; i < items.length; i++) {
        it = items[i];
        if (!it.c) throw new Error('کنتور ناشناخته: ' + it.r.code);
        var closed = isClosed(it.r);
        prev = it.r.prev != null ? it.r.prev : prevOf(it.c, it.ser, chain);
        if (!closed && it.r.neu < prev) throw new Error('عدد جدید کمتر از قبلی است (' + it.r.code + ' ' + it.r.date + ') — هیچ قرائتی ثبت نشد');
        var d = it.r.date.split('/').map(Number);
        data = {
          consumerId: it.c.id, consumerCode: it.c.code, consumerName: it.c.name, group: it.c.group,
          date: it.r.date, periodSerial: it.ser, jy: d[0], jm: d[1],
          prevReading: prev, newReading: closed ? prev : it.r.neu,
          consumption: closed ? 0 : Math.round((it.r.neu - prev) * 100) / 100, closed: closed, status: closed ? 'closed' : 'ok', mode: closed ? 'none' : 'meter',
          notes: it.r.notes || '', agent: 'rostampour', agentRole: h.role(), createdAt: new Date().toISOString()
        };
        made.push(data); chain.push(data);
      }
      for (i = 0; i < made.length; i++) await h.addReading(made[i]);
      return made.length;
    }
  };

  global.XLImport.register({
    id: 'meters', title: 'کنتوربرداری انشعابات',
    sheets: [sheet],
    log: function (msg) { var h = H(); if (h) h.logAct('ورود گروهی قرائت', msg); },
    refresh: function () { var h = H(); if (h) h.refresh(); }
  });
  global.__xlMetersAdapter = sheet;   // for tests
})(window);
