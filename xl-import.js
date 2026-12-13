/* =========================================================================
   Rostampour — ورود گروهی ثبت روزانه از فایل اکسل (هستهٔ مشترک)
   هر بخش یک «آداپتور» ثبت می‌کند:
     XLImport.register({
       id:'station', title:'ایستگاه توزیع آب پارس',
       sheets:[{
         name:'سطح مخازن',                       // نام شیت در اکسل (دقیقاً مثل قالب)
         columns:[{key,label,type,required,values,min,max}],   // type: text|num|int|date|enum
         keyOf(row)  -> string   // کلید یکتا برای تشخیص تکراری
         existingKeys() -> Set|Array (یا Promise)           // کلیدهای موجود
         check(row) -> string|''   // اعتبارسنجی اضافه (خطای فارسی)
         describe(row) -> string   // شرح کوتاه ردیف برای پیش‌نمایش (اختیاری)
         commit(rows, ctx) -> Promise<number>   // ثبت ردیف‌های تأییدشده (فقط ردیف‌های جدید)
       }],
       log(msg)  // اختیاری: ثبت در لاگ فعالیت
     });
   ردیف‌های تکراری پیش‌فرض رد می‌شوند. هیچ داده‌ای قبل از «تأیید و ثبت» ذخیره نمی‌شود.
   ========================================================================= */
(function (global) {
  'use strict';
  var adapters = [];
  var FA = '۰۱۲۳۴۵۶۷۸۹', AR = '٠١٢٣٤٥٦٧٨٩';
  function digits(s) {
    return String(s == null ? '' : s).replace(/[۰-۹]/g, function (c) { return FA.indexOf(c); })
      .replace(/[٠-٩]/g, function (c) { return AR.indexOf(c); }).replace(/[٫]/g, '.').replace(/[،]/g, ',');
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  /* ---------- Jalali <-> Gregorian ---------- */
  function g2j(gy, gm, gd) {
    var gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    var gy2 = gm > 2 ? gy + 1 : gy;
    var days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + gdm[gm - 1];
    var jy = -1595 + 33 * Math.floor(days / 12053); days %= 12053;
    jy += 4 * Math.floor(days / 1461); days %= 1461;
    if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
    var jm, jd;
    if (days < 186) { jm = 1 + Math.floor(days / 31); jd = 1 + days % 31; } else { jm = 7 + Math.floor((days - 186) / 30); jd = 1 + (days - 186) % 30; }
    return [jy, jm, jd];
  }
  function j2g(jy, jm, jd) {
    jy += 1595;
    var days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
    var gy = 400 * Math.floor(days / 146097); days %= 146097;
    if (days > 36524) { gy += 100 * Math.floor(--days / 36524); days %= 36524; if (days >= 365) days++; }
    gy += 4 * Math.floor(days / 1461); days %= 1461;
    if (days > 365) { gy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
    var gd = days + 1, sal = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], gm;
    for (gm = 0; gm < 13 && gd > sal[gm]; gm++) gd -= sal[gm];
    return [gy, gm, gd];
  }
  function jDaysIn(jy, jm) { return jm <= 6 ? 31 : jm <= 11 ? 30 : (isLeapJ(jy) ? 30 : 29); }
  function isLeapJ(jy) { var a = j2g(jy, 12, 30), b = g2j(a[0], a[1], a[2]); return b[0] === jy && b[1] === 12 && b[2] === 30; }
  /* تاریخ شمسی (متن یا سریال اکسل) -> {j:'1405/09/22', iso:'2026-12-13'} یا null */
  function parseDate(v) {
    if (v == null || v === '') return null;
    var s = digits(v).trim(), m;
    if (/^\d{5}(\.\d+)?$/.test(s)) {   // سریال اکسل (میلادی)
      var d = new Date(Math.round((parseFloat(s) - 25569) * 86400000));
      var jj = g2j(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      return { j: jj[0] + '/' + pad(jj[1]) + '/' + pad(jj[2]), iso: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) };
    }
    m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
    if (!m) return null;
    var y = +m[1], mo = +m[2], da = +m[3];
    if (y >= 1700) {   // میلادی
      var jg = g2j(y, mo, da);
      return { j: jg[0] + '/' + pad(jg[1]) + '/' + pad(jg[2]), iso: y + '-' + pad(mo) + '-' + pad(da) };
    }
    if (y < 1300 || y > 1500 || mo < 1 || mo > 12 || da < 1 || da > jDaysIn(y, mo)) return null;
    var g = j2g(y, mo, da);
    return { j: y + '/' + pad(mo) + '/' + pad(da), iso: g[0] + '-' + pad(g[1]) + '-' + pad(g[2]) };
  }
  function todayJ() { var n = new Date(), j = g2j(n.getFullYear(), n.getMonth() + 1, n.getDate()); return j[0] + '/' + pad(j[1]) + '/' + pad(j[2]); }

  /* ---------- xlsx reader (zip + deflate-raw via DecompressionStream) ---------- */
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  async function inflate(raw) {
    var ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter();
    w.write(raw); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  async function unzip(buf) {
    var b = new Uint8Array(buf), e = b.length - 22;
    while (e >= 0 && u32(b, e) !== 0x06054b50) e--;
    if (e < 0) throw new Error('not-zip');
    var n = u16(b, e + 10), o = u32(b, e + 16), files = {};
    for (var i = 0; i < n; i++) {
      var method = u16(b, o + 10), csize = u32(b, o + 20), nl = u16(b, o + 28), el = u16(b, o + 30), cl = u16(b, o + 32), lo = u32(b, o + 42);
      var name = new TextDecoder().decode(b.subarray(o + 46, o + 46 + nl));
      var ln = u16(b, lo + 26), le = u16(b, lo + 28), ds = lo + 30 + ln + le, data = b.subarray(ds, ds + csize);
      files[name] = { method: method, data: data };
      o += 46 + nl + el + cl;
    }
    async function get(name) {
      var f = files[name]; if (!f) return null;
      var d = f.method === 0 ? f.data : await inflate(f.data);
      return new TextDecoder('utf-8').decode(d);
    }
    return { get: get, names: Object.keys(files) };
  }
  function colIdx(ref) { var m = /^([A-Z]+)/.exec(ref), s = 0; for (var i = 0; i < m[1].length; i++) s = s * 26 + m[1].charCodeAt(i) - 64; return s - 1; }
  async function readXlsx(buf) {
    var z = await unzip(buf), P = new DOMParser();
    function xml(t) { return P.parseFromString(t, 'application/xml'); }
    var shared = [], sst = await z.get('xl/sharedStrings.xml');
    if (sst) xml(sst).querySelectorAll('si').forEach(function (si) {
      var t = ''; si.querySelectorAll('t').forEach(function (x) { t += x.textContent; }); shared.push(t);
    });
    var wb = xml(await z.get('xl/workbook.xml')), rels = xml(await z.get('xl/_rels/workbook.xml.rels')), relMap = {};
    rels.querySelectorAll('Relationship').forEach(function (r) { relMap[r.getAttribute('Id')] = r.getAttribute('Target'); });
    var out = {};
    var sheets = wb.querySelectorAll('sheet');
    for (var i = 0; i < sheets.length; i++) {
      var sh = sheets[i], name = sh.getAttribute('name'), rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      var tg = relMap[rid] || ''; tg = tg.replace(/^\//, ''); if (tg.indexOf('xl/') !== 0) tg = 'xl/' + tg;
      var sx = await z.get(tg); if (!sx) continue;
      var rows = [];
      xml(sx).querySelectorAll('sheetData > row').forEach(function (r) {
        var arr = [];
        r.querySelectorAll('c').forEach(function (c) {
          var ci = colIdx(c.getAttribute('r')), t = c.getAttribute('t'), v = c.querySelector('v'), val = '';
          if (t === 's') val = v ? shared[+v.textContent] : '';
          else if (t === 'inlineStr') { var is = c.querySelector('is'); val = is ? is.textContent : ''; }
          else val = v ? v.textContent : '';
          arr[ci] = val;
        });
        rows.push(arr);
      });
      out[name] = rows;
    }
    return out;
  }

  /* ---------- parse + validate ---------- */
  function norm(s) { return digits(s).replace(/[‌‏‎]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim(); }
  function parseSheet(sh, rows) {
    var hdr = null, hi = -1, r;
    for (r = 0; r < Math.min(rows.length, 10); r++) {
      var cells = (rows[r] || []).map(norm), hit = 0;
      sh.columns.forEach(function (c) { if (cells.indexOf(norm(c.label)) >= 0) hit++; });
      if (hit >= Math.max(1, Math.ceil(sh.columns.filter(function (c) { return c.required; }).length))) { hdr = cells; hi = r; break; }
    }
    if (!hdr) return { error: 'سرستون‌های شیت «' + sh.name + '» با قالب نمی‌خواند. از قالب برنامه استفاده کنید.', items: [] };
    var pos = sh.columns.map(function (c) { return hdr.indexOf(norm(c.label)); });
    var items = [];
    for (r = hi + 1; r < rows.length; r++) {
      var raw = rows[r] || [], row = {}, errs = [], empty = true;
      sh.columns.forEach(function (c, k) {
        var v = pos[k] >= 0 ? raw[pos[k]] : ''; v = v == null ? '' : v;
        if (String(v).trim() !== '') empty = false;
        var t = String(v).trim();
        if (t === '') { if (c.required) errs.push('«' + c.label + '» خالی است'); row[c.key] = null; return; }
        if (c.type === 'num' || c.type === 'int') {
          var n = parseFloat(digits(t).replace(/,/g, ''));
          if (isNaN(n)) { errs.push('«' + c.label + '» عدد نیست'); row[c.key] = null; return; }
          if (c.type === 'int') n = Math.round(n);
          if (c.min != null && n < c.min) errs.push('«' + c.label + '» کمتر از ' + c.min);
          if (c.max != null && n > c.max) errs.push('«' + c.label + '» بیشتر از ' + c.max);
          row[c.key] = n;
        } else if (c.type === 'date') {
          var d = parseDate(t);
          if (!d) { errs.push('«' + c.label + '» تاریخ معتبر نیست (مثال ۱۴۰۵/۰۹/۲۲)'); row[c.key] = null; return; }
          row[c.key] = d.j; row[c.key + '_iso'] = d.iso;
        } else if (c.type === 'enum') {
          var tv = norm(t), vals = c.values || [], hit = vals.filter(function (x) { return norm(x) === tv; })[0];
          if (hit == null) { var part = vals.filter(function (x) { return norm(x).indexOf(tv) >= 0 || tv.indexOf(norm(x)) >= 0; }); if (part.length === 1) hit = part[0]; }
          if (hit == null) { errs.push('«' + c.label + '» باید یکی از: ' + (c.values || []).join('، ')); row[c.key] = null; return; }
          row[c.key] = hit;
        } else row[c.key] = t;
      });
      if (empty) continue;
      if (!errs.length && sh.check) { var m = sh.check(row); if (m) errs.push(m); }
      items.push({ row: row, errs: errs, line: r + 1 });
    }
    return { items: items };
  }

  /* ---------- UI ---------- */
  var css = '.xli-fab{position:fixed;left:14px;bottom:14px;z-index:9000;background:#7c5cff;color:#fff;border:0;border-radius:999px;padding:10px 16px;font:700 13px Vazirmatn,Tahoma,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35);cursor:pointer}' +
    '.xli-ov{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:9500;display:flex;align-items:center;justify-content:center;padding:14px}' +
    '.xli-box{background:var(--panel,#fff);color:var(--text,#0f2438);border:1px solid var(--border-strong,#888);border-radius:14px;max-width:980px;width:100%;max-height:92vh;display:flex;flex-direction:column;font:13px Vazirmatn,Tahoma,sans-serif;direction:rtl}' +
    '.xli-h{padding:14px 18px;border-bottom:1px solid var(--border,#ccc);display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:15px}' +
    '.xli-b{padding:14px 18px;overflow:auto;flex:1}.xli-f{padding:12px 18px;border-top:1px solid var(--border,#ccc);display:flex;gap:8px;justify-content:flex-start;align-items:center;flex-wrap:wrap}' +
    '.xli-btn{border:1px solid var(--border-strong,#888);background:transparent;color:inherit;border-radius:9px;padding:8px 14px;cursor:pointer;font:inherit}.xli-btn.p{background:#00a896;border-color:#00a896;color:#fff;font-weight:800}.xli-btn[disabled]{opacity:.45;cursor:not-allowed}' +
    '.xli-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}.xli-tab{padding:6px 12px;border-radius:999px;border:1px solid var(--border-strong,#888);cursor:pointer}.xli-tab.on{background:#7c5cff;color:#fff;border-color:#7c5cff}' +
    '.xli-t{width:100%;border-collapse:collapse}.xli-t th,.xli-t td{border-bottom:1px solid var(--border,#ddd);padding:5px 7px;text-align:right;font-size:12px}.xli-t th{position:sticky;top:0;background:var(--panel-2,#eee)}' +
    '.xli-new{color:#0a8f4d}.xli-dup{color:#b8860b}.xli-err{color:#d43439}.xli-sum{display:flex;gap:14px;flex-wrap:wrap;margin:8px 0;font-weight:700}.xli-drop{border:2px dashed var(--border-strong,#888);border-radius:12px;padding:26px;text-align:center}';
  function el(t, c, h) { var e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function isAdmin() { try { return !global.Role || Role.get() === 'admin'; } catch (e) { return true; } }

  function open(ad) {
    var ov = el('div', 'xli-ov'), box = el('div', 'xli-box'), head = el('div', 'xli-h', '<span>ورود از فایل اکسل — ' + esc(ad.title) + '</span>'),
      body = el('div', 'xli-b'), foot = el('div', 'xli-f');
    var close = el('button', 'xli-btn', 'بستن'); head.appendChild(close);
    box.append(head, body, foot); ov.appendChild(box); document.body.appendChild(ov);
    close.onclick = function () { ov.remove(); };
    var state = null;
    function pick() {
      body.innerHTML = '<div class="xli-drop">فایل اکسل ثبت روزانه را انتخاب کنید (قالب برنامه).<br><br><input type="file" accept=".xlsx"></div>' +
        '<p><a href="Daily-Entry-Template.xlsx" download style="color:#7c5cff;font-weight:800">⬇ دانلود قالب اکسل ثبت روزانه</a></p><p style="opacity:.8;margin-top:12px">نکته: هیچ داده‌ای قبل از تأیید شما ثبت نمی‌شود. ردیف‌هایی که تاریخشان از قبل ثبت شده است به‌صورت پیش‌فرض رد می‌شوند.</p>';
      foot.innerHTML = '';
      body.querySelector('input').onchange = async function (e) {
        var f = e.target.files[0]; if (!f) return;
        body.innerHTML = '<p>در حال خواندن فایل...</p>';
        try { analyse(await readXlsx(await f.arrayBuffer())); } catch (er) { console.error(er); body.innerHTML = '<p class="xli-err">فایل خوانده نشد؛ فقط فایل .xlsx قالب برنامه پذیرفته می‌شود.</p>'; pick2(); }
      };
    }
    function pick2() { var b = el('button', 'xli-btn', 'انتخاب فایل دیگر'); b.onclick = pick; foot.innerHTML = ''; foot.appendChild(b); }
    async function analyse(wbk) {
      var res = [];
      for (var i = 0; i < ad.sheets.length; i++) {
        var sh = ad.sheets[i], rows = wbk[sh.name];
        if (!rows) { res.push({ sh: sh, missing: true, items: [] }); continue; }
        var p = parseSheet(sh, rows), ex = {};
        var keys = await Promise.resolve(sh.existingKeys ? sh.existingKeys() : []);
        (keys.forEach ? keys : Array.from(keys)).forEach(function (k) { ex[k] = 1; });
        var seen = {};
        (p.items || []).forEach(function (it) {
          if (it.errs.length) { it.st = 'err'; return; }
          var k = sh.keyOf(it.row); it.key = k;
          if (ex[k]) it.st = 'dup'; else if (seen[k]) { it.st = 'err'; it.errs.push('در همین فایل تکراری است (ردیف ' + seen[k] + ')'); } else { it.st = 'new'; seen[k] = it.line; }
        });
        res.push({ sh: sh, error: p.error, items: p.items || [] });
      }
      state = { res: res, tab: 0 }; render();
    }
    function cnt(r, s) { return r.items.filter(function (x) { return x.st === s; }).length; }
    function render() {
      var tabs = el('div', 'xli-tabs');
      state.res.forEach(function (r, i) {
        var t = el('span', 'xli-tab' + (i === state.tab ? ' on' : ''), esc(r.sh.name) + (r.missing ? ' (در فایل نیست)' : ' (' + cnt(r, 'new') + ')'));
        t.onclick = function () { state.tab = i; render(); }; tabs.appendChild(t);
      });
      var r = state.res[state.tab], h = '';
      if (r.missing) h = '<p class="xli-dup">این شیت در فایل وجود ندارد و نادیده گرفته می‌شود.</p>';
      else if (r.error) h = '<p class="xli-err">' + esc(r.error) + '</p>';
      else {
        h = '<div class="xli-sum"><span class="xli-new">جدید: ' + cnt(r, 'new') + '</span><span class="xli-dup">تکراری (رد می‌شود): ' + cnt(r, 'dup') + '</span><span class="xli-err">خطا: ' + cnt(r, 'err') + '</span></div>' +
          '<table class="xli-t"><tr><th>ردیف</th><th>وضعیت</th><th>شرح</th><th>توضیح</th></tr>' +
          r.items.map(function (it) {
            var d = r.sh.describe ? r.sh.describe(it.row) : r.sh.columns.slice(0, 4).map(function (c) { return it.row[c.key] == null ? '' : it.row[c.key]; }).join(' | ');
            return '<tr><td>' + it.line + '</td><td class="xli-' + it.st + '">' + ({ new: 'جدید', dup: 'تکراری', err: 'خطا' }[it.st]) + '</td><td>' + esc(d) + '</td><td>' + esc(it.errs.join('؛ ')) + '</td></tr>';
          }).join('') + '</table>';
      }
      body.innerHTML = ''; body.appendChild(tabs); body.appendChild(el('div', '', h));
      var total = state.res.reduce(function (a, r) { return a + cnt(r, 'new'); }, 0), errs = state.res.reduce(function (a, r) { return a + cnt(r, 'err'); }, 0);
      foot.innerHTML = '';
      var ok = el('button', 'xli-btn p', 'تأیید و ثبت (' + total + ' ردیف جدید)'); ok.disabled = !total;
      var other = el('button', 'xli-btn', 'انتخاب فایل دیگر'); other.onclick = pick;
      foot.append(ok, other);
      if (errs) foot.appendChild(el('span', 'xli-err', 'ردیف‌های خطادار ثبت نمی‌شوند؛ می‌توانید فایل را اصلاح و دوباره بارگذاری کنید.'));
      ok.onclick = async function () {
        ok.disabled = true; ok.textContent = 'در حال ثبت...'; var done = [], failed = 0;
        for (var i = 0; i < state.res.length; i++) {
          var r = state.res[i], rows = r.items.filter(function (x) { return x.st === 'new'; }).map(function (x) { return x.row; });
          if (!rows.length) continue;
          try { var n = await r.sh.commit(rows, {}); done.push(r.sh.name + ': ' + (n == null ? rows.length : n) + ' ردیف'); }
          catch (er) { console.error(er); failed++; done.push(r.sh.name + ': خطا در ثبت (' + (er && er.message || er) + ')'); }
        }
        try { if (ad.log) ad.log('ورود گروهی از اکسل: ' + done.join(' ؛ ')); } catch (e) { }
        body.innerHTML = '<p class="' + (failed ? 'xli-err' : 'xli-new') + '" style="font-weight:800">' + (failed ? 'ثبت با خطا همراه بود' : 'ثبت انجام شد') + '</p><ul>' + done.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>';
        foot.innerHTML = ''; var c2 = el('button', 'xli-btn p', 'بستن'); c2.onclick = function () { ov.remove(); try { if (ad.refresh) ad.refresh(); } catch (e) { } }; foot.appendChild(c2);
      };
    }
    pick();
  }
  function mount(ad) {
    if (document.getElementById('xli-fab-' + ad.id)) return;
    var b = el('button', 'xli-fab', '⬆ ورود از اکسل'); b.id = 'xli-fab-' + ad.id; b.title = 'ورود گروهی ثبت روزانه از فایل اکسل';
    b.onclick = function () { open(ad); }; document.body.appendChild(b);
    function sync() { var r = ''; try { r = global.Role ? Role.get() : ''; } catch (e) { } b.style.display = (r === 'operator' || r === 'viewer') ? 'none' : ''; }
    sync(); setInterval(sync, 1500);
  }
  addEventListener('message', function (e) { if (e.data && e.data.rostampourXlOpen && adapters.length) open(adapters[0]); });
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  global.XLImport = {
    register: function (ad) { adapters.push(ad); if (document.body) mount(ad); else addEventListener('DOMContentLoaded', function () { mount(ad); }); },
    open: function (id) { adapters.forEach(function (a) { if (a.id === id) open(a); }); },
    util: { digits: digits, parseDate: parseDate, j2g: j2g, g2j: g2j, todayJ: todayJ, readXlsx: readXlsx, adapters: adapters }
  };
})(window);
