/* Rostampour — Excel import adapter: انبار قطعات مصرفی (warehouse.html)
   Classic script loaded after the main warehouse script (uses its globals: STATE, getItem, genId,
   logActivity, scheduleSave, isoToJalaliStr, renderPage). Items are matched by name (+ optional specs). */
(function (global) {
  'use strict';
  function U() { return global.XLImport.util; }
  function norm(s) { return U().digits(s == null ? '' : s).replace(/[‌‏‎]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function data() { try { return STATE.data; } catch (e) { return null; } }
  function user() { try { return STATE.currentUser; } catch (e) { return null; } }
  function canIn() { var u = user(); return !!(u && u.role === 'admin' && global.Role && Role.can('intake')); }
  function canOut() { var u = user(); return !!(u && (u.role === 'admin' || u.role === 'keeper')); }
  function findItems(name, specs) {
    var d = data(); if (!d) return [];
    var n = norm(name), s = specs == null || specs === '' ? null : norm(specs);
    return d.items.filter(function (i) { return norm(i.name) === n && (s == null || norm(i.specs) === s); });
  }
  function resolve(row) {
    var c = findItems(row.name, row.specs);
    if (!c.length) return { err: 'قطعه «' + row.name + '»' + (row.specs ? ' با مشخصات «' + row.specs + '»' : '') + ' در انبار ثبت نشده است' };
    if (c.length > 1) return { err: 'چند قطعه با نام «' + row.name + '» وجود دارد؛ ستون «مشخصات فنی» را دقیقاً پر کنید' };
    return { item: c[0] };
  }
  function dateOf(row) { return row.date || U().todayJ(); }
  function isoNoon(j) { var p = j.split('/').map(Number), g = U().j2g(p[0], p[1], p[2]); return new Date(g[0], g[1] - 1, g[2], 12, 0, 0).toISOString(); }
  function existing(type) {
    var d = data(), out = [];
    if (!d) return out;
    d.transactions.forEach(function (t) {
      if (t.type !== type) return;
      out.push(keyParts(type, t.itemId, isoToJalaliStr(t.date), t.qty, type === 'in' ? t.description : (t.takerName + '|' + (t.location || '') + '|' + (t.description || ''))));
    });
    return out;
  }
  function keyParts(type, itemId, j, qty, extra) { return [type, itemId, j, Number(qty), norm(extra)].join('#'); }
  function keyOf(type, row) {
    var r = resolve(row), id = r.item ? r.item.id : 'name:' + norm(row.name) + '/' + norm(row.specs);
    return keyParts(type, id, dateOf(row), row.qty, type === 'in' ? (row.notes || '') : ((row.taker || '') + '|' + (row.loc || '') + '|' + (row.notes || '')));
  }

  var common = [
    { key: 'date', label: 'تاریخ (شمسی)', type: 'date' },
    { key: 'name', label: 'نام قطعه', type: 'text', required: true },
    { key: 'specs', label: 'مشخصات فنی', type: 'text' }
  ];
  var inSheet = {
    name: 'ورود به انبار',
    columns: common.concat([
      { key: 'qty', label: 'تعداد ورودی', type: 'num', required: true, min: 0 },
      { key: 'notes', label: 'توضیحات', type: 'text' }
    ]),
    keyOf: function (row) { return keyOf('in', row); },
    existingKeys: function () { return existing('in'); },
    check: function (row) {
      if (!data()) return 'انبار هنوز بارگذاری نشده است';
      if (!canIn()) return 'ثبت ورودی فقط برای مدیر مجاز است';
      var r = resolve(row); if (r.err) return r.err;
      if (!(row.qty > 0)) return 'تعداد باید بزرگ‌تر از صفر باشد';
      return '';
    },
    describe: function (row) { return 'ورود | ' + dateOf(row) + ' | ' + row.name + (row.specs ? ' - ' + row.specs : '') + ' | ' + row.qty + ' عدد'; },
    commit: async function (rows) {
      if (!canIn()) throw new Error('forbidden');
      var plan = rows.map(function (r) { var x = resolve(r); if (x.err) throw new Error(x.err); if (!(r.qty > 0)) throw new Error('تعداد نامعتبر'); return { r: r, item: x.item }; });
      plan.forEach(function (p) {
        p.item.currentStock += p.r.qty;
        data().transactions.push({ id: genId('tx'), itemId: p.item.id, type: 'in', qty: p.r.qty, description: p.r.notes || '', user: user().username, date: p.r.date ? isoNoon(p.r.date) : new Date().toISOString() });
        if (plan.length <= 30) logActivity('ثبت ورودی قطعه', p.item.name + ' - ' + Number(p.r.qty).toLocaleString('en-US') + ' عدد');
      });
      scheduleSave();
      return plan.length;
    }
  };
  var outSheet = {
    name: 'خروج و مصرف',
    columns: common.concat([
      { key: 'qty', label: 'تعداد خروج', type: 'num', required: true, min: 0 },
      { key: 'loc', label: 'محل مصرف', type: 'text' },
      { key: 'taker', label: 'نام خارج‌کننده', type: 'text', required: true },
      { key: 'notes', label: 'توضیحات', type: 'text' }
    ]),
    keyOf: function (row) { return keyOf('out', row); },
    existingKeys: function () { return existing('out'); },
    check: function (row) {
      if (!data()) return 'انبار هنوز بارگذاری نشده است';
      if (!canOut()) return 'ثبت خروج برای این کاربر مجاز نیست';
      var r = resolve(row); if (r.err) return r.err;
      if (!(row.qty > 0)) return 'تعداد باید بزرگ‌تر از صفر باشد';
      if (row.qty > r.item.currentStock) return 'تعداد خروج (' + row.qty + ') از موجودی فعلی (' + r.item.currentStock + ') بیشتر است';
      return '';
    },
    describe: function (row) { return 'خروج | ' + dateOf(row) + ' | ' + row.name + (row.specs ? ' - ' + row.specs : '') + ' | ' + row.qty + ' عدد | ' + (row.taker || ''); },
    commit: async function (rows) {
      if (!canOut()) throw new Error('forbidden');
      var need = {}, plan = rows.map(function (r) { var x = resolve(r); if (x.err) throw new Error(x.err); if (!(r.qty > 0)) throw new Error('تعداد نامعتبر'); need[x.item.id] = (need[x.item.id] || 0) + r.qty; return { r: r, item: x.item }; });
      plan.forEach(function (p) { if (need[p.item.id] > p.item.currentStock) throw new Error('جمع خروج «' + p.item.name + '» (' + need[p.item.id] + ') از موجودی (' + p.item.currentStock + ') بیشتر است — هیچ ردیفی ثبت نشد'); });
      plan.forEach(function (p) {
        data().transactions.push({ id: genId('tx'), itemId: p.item.id, type: 'out', qty: p.r.qty, location: p.r.loc || '', takerName: p.r.taker, description: p.r.notes || '', user: user().username, date: p.r.date ? isoNoon(p.r.date) : new Date().toISOString() });
        p.item.currentStock -= p.r.qty;
        if (plan.length <= 30) logActivity('ثبت خروج قطعه', p.item.name + ' - ' + Number(p.r.qty).toLocaleString('en-US') + ' عدد - خارج‌کننده: ' + p.r.taker);
      });
      scheduleSave();
      return plan.length;
    }
  };
  global.XLImport.register({
    id: 'warehouse', title: 'انبار قطعات مصرفی',
    sheets: [inSheet, outSheet],
    log: function (msg) { try { logActivity('ورود گروهی از اکسل', msg); scheduleSave(); } catch (e) { } },
    refresh: function () { try { renderPage(STATE.currentPage || 'items'); } catch (e) { } }
  });
  global.__xlWarehouse = { inSheet: inSheet, outSheet: outSheet };
})(window);
