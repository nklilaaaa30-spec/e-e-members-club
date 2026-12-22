/* E+E Members Club · order bell (v107)
   On a staff device: plays a chime, vibrates and flashes the tab title when a new order (status "received") arrives.
   Phones only allow sound after a tap, so a small "Tap to turn on order sound" button shows until the first tap. */
(function () {
  var ctx = null, on = false, seen = null, staff = false, pill = null, base = document.title, flashT = 0;

  function tone() {
    if (!ctx) return;
    var t = ctx.currentTime + 0.02;
    [[880, 0], [1175, 0.18], [1568, 0.36]].forEach(function (n) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, t + n[1]);
      g.gain.exponentialRampToValueAtTime(0.6, t + n[1] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + n[1] + 0.6);
      o.connect(g); g.connect(ctx.destination);
      o.start(t + n[1]); o.stop(t + n[1] + 0.65);
    });
  }
  function unlock(test) {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      on = true;
      if (test) tone();
    } catch (e) {}
    paint();
  }
  function paint() {
    var want = staff && !on;
    if (want && !pill && document.body) {
      pill = document.createElement('button');
      pill.type = 'button';
      pill.textContent = '🔔 Tap to turn on order sound';
      pill.setAttribute('style', 'position:fixed;left:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:9999;' +
        'background:#111;color:#fff;border:0;border-radius:999px;padding:12px 18px;font:500 13px/1 Inter,system-ui,sans-serif;' +
        'letter-spacing:.02em;box-shadow:0 6px 20px rgba(0,0,0,.25);cursor:pointer');
      pill.onclick = function (e) { e.stopPropagation(); unlock(true); };
      document.body.appendChild(pill);
    }
    if (!want && pill) { pill.remove(); pill = null; }
  }
  function flash(n) {
    clearInterval(flashT);
    var msg = '(' + n + ') New order · ' + base, i = 0;
    flashT = setInterval(function () { document.title = (i++ % 2) ? base : msg; }, 1000);
    document.title = msg;
  }
  function calm() { if (flashT) { clearInterval(flashT); flashT = 0; document.title = base; } }
  function ring(n) {
    if (on && ctx) { if (ctx.state === 'suspended') ctx.resume(); tone(); setTimeout(tone, 1300); }
    if (navigator.vibrate) { try { navigator.vibrate([250, 120, 250]); } catch (e) {} }
    flash(n);
  }
  /* list: every order the device can see; isStaff: this device is signed in as staff */
  function check(list, isStaff) {
    staff = !!isStaff; paint();
    if (!staff) return 0;
    var fresh = (list || []).filter(function (o) { return o && o.id && o.status === 'received'; });
    if (seen === null) { seen = {}; fresh.forEach(function (o) { seen[o.id] = 1; }); return 0; }
    var n = 0;
    fresh.forEach(function (o) { if (!seen[o.id]) { seen[o.id] = 1; n++; } });
    if (n) ring(n);
    return n;
  }
  document.addEventListener('pointerdown', function (e) { calm(); if (staff && !on && e.target !== pill) unlock(false); }, true);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) calm(); });
  window.EE_BELL = { check: check, unlock: unlock };
})();
