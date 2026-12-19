/* Rostampour shared palette engine — 3 colour themes (forest · sapphire · terracotta), optional layer on the dark theme.
   state lives in localStorage 'rp-palette' (shared by shell + iframes, same origin). */
(function () {
  var K = 'rp-palette', L = ['forest', 'sapphire', 'terracotta'];
  var N = { forest: 'جنگل زمردی', sapphire: 'یاقوت کبود', terracotta: 'ترکوتا' };
  function get() { try { var v = localStorage.getItem(K) || ''; return L.indexOf(v) >= 0 ? v : ''; } catch (e) { return ''; } }
  function apply() {
    var p = get(), h = document.documentElement;
    if (p) h.setAttribute('data-palette', p); else h.removeAttribute('data-palette');
    var m = document.querySelector('meta[name="theme-color"]');
    if (m && !m.dataset.orig) m.dataset.orig = m.getAttribute('content') || '';
    if (m) m.setAttribute('content', p ? { forest: '#07120d', sapphire: '#060c1b', terracotta: '#110a07' }[p] : m.dataset.orig);
  }
  function set(p) { try { if (p) localStorage.setItem(K, p); else localStorage.removeItem(K); } catch (e) { } apply(); }
  window.RPPal = { list: L, names: N, get: get, set: set, apply: apply };
  apply();
  window.addEventListener('message', function (e) { var d = e.data; if (d && typeof d === 'object' && 'rostampourPalette' in d) apply(); });
  window.addEventListener('storage', function (e) { if (e.key === K) apply(); });
})();
