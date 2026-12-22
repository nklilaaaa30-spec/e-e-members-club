/* E+E Members Club · script loader (v107)
   supabase mode: load the Supabase client and backend, fetch the shared data, then start the app.
   other modes: start the app at once, as before. */
(function () {
  var cfg = window.EE_CONFIG || {};
  var me = document.currentScript && document.currentScript.src || '';
  var V = (me.match(/[?&]v=([^&#]+)/) || [])[1] || '';
  var base = me ? me.replace(/js\/platform\/boot\.js(\?.*)?$/, '') : '/';
  function load(src) {
    return new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = base + src + (V ? '?v=' + V : ''); s.async = false;
      s.onload = ok; s.onerror = function () { no(new Error('could not load ' + src)); };
      document.body.appendChild(s);
    });
  }
  function seq(list) { return list.reduce(function (p, src) { return p.then(function () { return load(src); }); }, Promise.resolve()); }
  var app = ['js/vendor/qrcode-generator.js', 'js/app.js'];
  /* the QR reader is only for the staff scanner: fetch it after the page is up, so it never slows the first view */
  function later() { setTimeout(function () { load('js/vendor/jsqr.js').catch(function () {}); }, 1500); }
  function started() { if (document.readyState === 'complete') window.dispatchEvent(new Event('load')); later(); }

  if (cfg.DATA_MODE === 'supabase') {
    seq(['js/vendor/supabase-2.120.0.js', 'js/platform/supabase-backend.js', 'js/platform/order-bell.js', 'js/platform/ee-sync.js'])
      .then(function () { return window.EE_BOOT || { ok: false }; })
      .then(function (boot) { if (window.EE_SYNC) EE_SYNC.pre(boot); return seq(app).then(function () { if (window.EE_SYNC) EE_SYNC.post(boot); started(); }); })
      .catch(function (e) { console.error('[E+E]', e); seq(app).then(started); });
  } else {
    seq((cfg.DATA_MODE === 'local-demo' ? ['js/platform/local-demo-backend.js'] : []).concat(app)).then(started);
  }
})();
