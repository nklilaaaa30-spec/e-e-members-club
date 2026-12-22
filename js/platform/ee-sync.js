/* E+E Members Club · keeps the app's state in step with Supabase (v93)
   pre(boot)  runs before app.js: writes the signed-in member, staff role, site settings and orders into the
              app's saved state, so app.js starts with the shared data.
   post(boot) runs after app.js: wraps a few app functions (join, profile, staff dashboard, order status),
              pushes changes after every save() and listens for live changes.
   Only active when EE_CONFIG.DATA_MODE is 'supabase'. */
(function () {
  var cfg = window.EE_CONFIG || {};
  if (cfg.DATA_MODE !== 'supabase') return;
  var K = 'ee_connected_v1', T = 'ee_docs';
  var SITE = ['cat', 'cats', 'catv', 'ocfg', 'cfg', 'cp', 'ph', 'promos', 'camps'];
  var UID = null, ROLE = null, CODE = '', BOOT = null, PEND = null;
  var lastSite = null, lastProfile = null, lastO = {}, timer = 0, ready = false;

  function A() { return window.EE_AUTH; }
  function sb() { return A().client; }
  function J(v) { return JSON.stringify(v == null ? null : v); }
  function siteOf(s) { var o = {}; SITE.forEach(function (k) { if (s[k] !== undefined) o[k] = s[k]; }); return o; }
  function profileOf(m) { return m ? { name: m.name || '', email: m.email || '', phone: m.phone || '', bday: m.bday || '', id: m.id || '', since: m.since || '' } : null; }
  function escH(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function purchasesOf(oo, uid) {
    return (oo || []).filter(function (x) { return x && x.uid === uid && x.status === 'completed'; }).map(function (x) {
      var done = (x.hist || []).filter(function (h) { return h.s === 'completed'; }).pop();
      return { id: x.id, key: x.sig, outlet: x.outlet, items: (x.items || []).map(function (i) { return { id: i.id, q: i.q, price: i.price, opts: i.opts, note: i.note }; }),
        sub: x.sub, disc: x.disc, total: x.total, pts: x.pts, date: (done && done.at) || x.date, mid: x.cust && x.cust.mid, channel: 'online' };
    });
  }
  function byDate(a, b) { return new Date(b.date) - new Date(a.date); }

  /* ---------- before app.js ---------- */
  function pre(boot) {
    BOOT = boot || { ok: false };
    var raw; try { raw = JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { raw = {}; }
    if (!BOOT.ok) return;
    var s = BOOT.session; UID = s ? s.user.id : null; ROLE = BOOT.role || null; CODE = BOOT.code || '';
    if (BOOT.site) SITE.forEach(function (k) { if (BOOT.site[k] !== undefined) raw[k] = BOOT.site[k]; });
    if (!UID) {
      raw.m = null; raw.oo = []; raw.orders = []; raw.ledger = []; raw.role = null; raw.admin = false;
    } else {
      var email = (s.user.email || '').toLowerCase();
      try { PEND = JSON.parse(sessionStorage.getItem('ee_reg') || 'null'); } catch (e) { PEND = null; }
      if (BOOT.profile) {
        raw.m = Object.assign({}, BOOT.profile, { id: CODE, email: BOOT.profile.email || email });
        PEND = null;
      } else if (PEND && String(PEND.e || '').toLowerCase() === email) {
        raw.m = { name: PEND.n, email: email, phone: PEND.p, bday: PEND.b || '', id: CODE, since: new Date().toISOString() };
      } else if (raw.m && String(raw.m.email || '').toLowerCase() === email) {
        raw.m = Object.assign({}, raw.m, { id: CODE, email: email });
      } else {
        raw.m = null;
      }
      sessionStorage.removeItem('ee_reg');
      raw.role = ROLE; raw.admin = ROLE === 'admin';
      if (BOOT.orders) {
        raw.oo = BOOT.orders.map(function (r) { return r.data; }).filter(Boolean).sort(byDate);
        raw.orders = purchasesOf(raw.oo, UID).sort(byDate);
      }
      raw.ledger = [];
    }
    try { localStorage.setItem(K, JSON.stringify(raw)); } catch (e) {}
  }

  /* ---------- pushing changes ---------- */
  function upsert(path, data) { return sb().from(T).upsert({ path: path, data: data }, { onConflict: 'path' }).then(function (r) { if (r.error) throw r.error; }); }
  function failed(e) { console.warn('[E+E] sync', e); try { toast('Not saved online yet. Check your connection.'); } catch (x) {} }
  function saved() { if (!ready) return; clearTimeout(timer); timer = setTimeout(flush, 350); }
  function flush() {
    if (!UID || typeof S === 'undefined') return;
    if (S.m) {
      var p = profileOf(S.m), pj = J(p);
      if (pj !== lastProfile) { var was = lastProfile; lastProfile = pj; upsert('members/' + UID, p).catch(function (e) { lastProfile = was; failed(e); }); }
    }
    if (ROLE) {
      var sj = J(siteOf(S));
      if (sj !== lastSite) { var ws = lastSite; lastSite = sj; upsert('settings/site', JSON.parse(sj)).catch(function (e) { lastSite = ws; failed(e); }); }
    }
    (S.oo || []).forEach(function (o) {
      if (!o || !o.id) return;
      var j = J(o), prev = lastO[o.id];
      if (j === prev) return;
      lastO[o.id] = j;
      var undo = function (e) { lastO[o.id] = prev; failed(e); };
      if (ROLE) upsert('orders/' + o.id, o).catch(undo);
      else if (prev === undefined) {
        if (o.uid !== UID) return;
        sb().from(T).insert({ path: 'orders/' + o.id, data: o }).then(function (r) { if (r.error) undo(r.error); });
      } else {
        var was; try { was = JSON.parse(prev); } catch (e) { was = {}; }
        if (o.status === 'cancelled' && was.status === 'received')
          sb().rpc('ee_cancel_order', { p_ref: o.id }).then(function (r) { if (r.error || !r.data) undo(r.error || 'not cancelled'); });
      }
    });
  }

  /* ---------- listening ---------- */
  function typing() { var a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }
  function soft() { if (!typing() && ['orders', 'admin', 'member', 'rewards', 'profile', 'menu', 'home', 'cart'].indexOf(tab) >= 0) render(); }
  function listen(db) {
    if (UID) db.collection('orders').onSnapshot(function (snap) {
      var L = snap.docs.map(function (d) { return d.data(); }).filter(Boolean), ids = {};
      L.forEach(function (x) { ids[x.id] = 1; lastO[x.id] = J(x); });
      (S.oo || []).forEach(function (x) { if (x && !ids[x.id] && lastO[x.id] === undefined) L.push(x); });
      L.sort(byDate);
      if (window.EE_BELL) EE_BELL.check(L, !!ROLE);
      if (J(L) === J(S.oo)) return;
      S.oo = L; S.orders = purchasesOf(L, UID).sort(byDate); save(); soft();
    });
    db.doc('settings/site').onSnapshot(function (s) {
      if (!s.exists) return;
      var d = s.data() || {}, dj = J(siteOf(d));
      if (dj === lastSite || dj === J(siteOf(S))) { lastSite = dj; return; }
      lastSite = dj;
      ['cat', 'ocfg', 'cfg', 'promos', 'camps', 'cp', 'ph', 'catv'].forEach(function (k) { if (d[k] !== undefined) S[k] = d[k]; });
      if (Array.isArray(d.cats) && d.cats.length) { S.cats = d.cats; CATS.splice(0, CATS.length, ...d.cats); }
      try { if (typeof applyPh === 'function') applyPh(); } catch (e) {}
      save(); soft();
    });
  }

  /* ---------- sign-in sheet ---------- */
  var AU = { step: 'email', email: '', msg: '', busy: false, then: '' };
  function sheet() {
    var el = document.getElementById('eeauth');
    if (!el) { el = document.createElement('div'); el.id = 'eeauth'; document.body.appendChild(el); }
    if (!AU.open) { el.innerHTML = ''; return; }
    var body = AU.step === 'email'
      ? '<h2>Sign in</h2><p class="mut">Type your email. We send you a 6-digit code. No password needed.</p>' +
        '<label class="lb" for="eea_e">Email</label><input class="inp" id="eea_e" type="email" autocomplete="email" inputmode="email" value="' + escH(AU.email) + '" onkeydown="if(event.key==\'Enter\')eeAuthSend()">' +
        '<div class="err" role="alert">' + escH(AU.msg) + '</div><button class="btn" ' + (AU.busy ? 'disabled' : '') + ' onclick="eeAuthSend()">' + (AU.busy ? 'Sending…' : 'Send my code') + '</button>'
      : '<h2>Check your email</h2><p class="mut">We sent a code to <b>' + escH(AU.email) + '</b>. Type it here, or tap the link in that email on this phone.</p>' +
        '<label class="lb" for="eea_c">Code</label><input class="inp" id="eea_c" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="123456" onkeydown="if(event.key==\'Enter\')eeAuthVerify()">' +
        '<div class="err" role="alert">' + escH(AU.msg) + '</div><button class="btn" ' + (AU.busy ? 'disabled' : '') + ' onclick="eeAuthVerify()">' + (AU.busy ? 'Checking…' : 'Sign in') + '</button>' +
        ' <button class="btn al" onclick="eeAuthBack()">Use another email</button><p class="mut" style="margin-top:14px;font-size:13px">No email? Look in spam, or wait a minute and send it again.</p>';
    el.innerHTML = '<div class="mo" onclick="eeAuthClose()"><div class="mb" style="max-width:420px;text-align:left" onclick="event.stopPropagation()">' + body + '</div></div>';
    var f = document.getElementById(AU.step === 'email' ? 'eea_e' : 'eea_c'); if (f) setTimeout(function () { f.focus(); }, 30);
  }
  function errText(e) {
    var m = String((e && (e.message || e.msg)) || '');
    if (/rate|seconds|too many/i.test(m)) return 'Too many codes asked for. Wait a minute, then try again.';
    if (/expired|invalid|token/i.test(m)) return 'That code does not work. Check it, or send a new one.';
    if (/fetch|network/i.test(m)) return 'No connection. Try again.';
    return m || 'Something went wrong. Try again.';
  }
  window.eeSignIn = function (then, email) { AU = { open: true, step: 'email', email: email || '', msg: '', busy: false, then: then || '' }; sheet(); };
  window.eeAuthClose = function () { AU.open = false; sheet(); };
  window.eeAuthBack = function () { AU.step = 'email'; AU.msg = ''; sheet(); };
  window.eeAuthSend = function () {
    var e = (document.getElementById('eea_e') || {}).value || AU.email; e = String(e).trim();
    if (!/^\S+@\S+\.\S+$/.test(e)) { AU.msg = 'That email does not look quite right.'; return sheet(); }
    AU.email = e; AU.busy = true; AU.msg = ''; sheet();
    A().send(e).then(function () { AU.busy = false; AU.step = 'code'; sheet(); }, function (x) { AU.busy = false; AU.msg = errText(x); sheet(); });
  };
  window.eeAuthVerify = function () {
    var c = String((document.getElementById('eea_c') || {}).value || '').replace(/\D/g, '');
    if (c.length < 6) { AU.msg = 'Type the code from the email.'; return sheet(); }
    AU.busy = true; AU.msg = ''; sheet();
    A().verify(AU.email, c).then(function () { if (AU.then) sessionStorage.setItem('ee_go', AU.then); location.reload(); },
      function (x) { AU.busy = false; AU.msg = errText(x); sheet(); });
  };
  window.eeSignOut = function () {
    A().signOut().then(function () {
      try { var raw = JSON.parse(localStorage.getItem(K)) || {}; raw.m = null; raw.oo = []; raw.orders = []; raw.ledger = []; raw.role = null; raw.admin = false; localStorage.setItem(K, JSON.stringify(raw)); } catch (e) {}
      location.reload();
    });
  };
  function signinStart(reg) {
    sessionStorage.setItem('ee_reg', JSON.stringify(reg));
    AU = { open: true, step: 'email', email: reg.e, msg: '', busy: false, then: '' }; sheet(); eeAuthSend();
  }

  /* ---------- after app.js ---------- */
  function post() {
    window.EE_UID = UID;
    window.EE_REF = function () { var a = crypto.getRandomValues(new Uint8Array(4)), X = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', s = ''; for (var i = 0; i < 4; i++) s += X[a[i] % X.length]; return s; };
    lastSite = BOOT.ok && BOOT.site ? J(siteOf(S)) : (BOOT.ok ? null : J(siteOf(S)));
    lastProfile = BOOT.ok && BOOT.profile ? J(profileOf(S.m)) : null;
    (S.oo || []).forEach(function (o) { if (o && o.id && BOOT.ok) lastO[o.id] = J(o); });

    /* join: confirm the email with a code before the pass is made */
    var _join = join; join = function () {
      var h = _join.apply(this, arguments);
      h = h.replace('Stored in this browser only. This is a prototype.', 'We email you a 6-digit code to confirm it is you. Your pass, points and stamps then follow you to any phone.<br><a href="#" onclick="eeSignIn();return false" style="text-decoration:underline">Already a member? Sign in</a>');
      if (UID) h = h.replace('id="e" type="email"', 'id="e" type="email" value="' + escH(A().email() || '') + '" readonly');
      return h;
    };
    var _reg = reg; reg = function () {
      if (UID) { _reg.apply(this, arguments); if (S.m) { S.m.id = CODE; S.m.email = A().email() || S.m.email; save(); } return; }
      var g = function (id) { var x = document.getElementById(id); return x ? x.value.trim() : ''; };
      var n = g('n'), e = g('e'), p = g('p'), b = g('b');
      if (n.length < 2 || !/^\S+@\S+\.\S+$/.test(e) || !/^\+?\d{8,14}$/.test(p)) return _reg.apply(this, arguments);
      signinStart({ n: n, e: e, p: p, b: b, after: sessionStorage.getItem('ee_after') || '' });
    };
    /* profile: sign out instead of wiping prototype data */
    var _pf = profile; profile = function () {
      return _pf.apply(this, arguments).replace('<button class="btn al" onclick="modal=\'out\';render()">Reset prototype data</button>', '')
        .replace('Your points stay saved on this phone. Get in again with the same number to see them.', 'Your pass, points, stamps and orders are saved to your account. Sign in with the same email on any phone.')
        .replace('<button class="btn al" onclick="go(\'admin\')">Staff dashboard</button>', ROLE ? '<button class="btn al" onclick="go(\'admin\')">Staff dashboard</button>' : '');
    };
    /* staff dashboard: real accounts instead of PINs */
    var _ad = admin; admin = function () {
      if (!UID) return '<div class="ad"><div class="wrap" style="max-width:440px"><div class="lb">E+E staff</div><h1>Sign in</h1><p class="mut">Use the email the E+E owner added as staff. We send you a 6-digit code.</p><button class="btn" onclick="eeSignIn(\'admin\')">Sign in with email</button></div></div>';
      if (!ROLE) return '<div class="ad"><div class="wrap" style="max-width:480px"><div class="lb">E+E staff</div><h1>Not on the staff list</h1><p class="mut">You are signed in as ' + escH(A().email()) + '. Ask the E+E owner to add this email as staff, then open this page again.</p><button class="btn al" onclick="eeSignOut()">Sign out</button></div></div>';
      S.role = ROLE; S.admin = ROLE === 'admin';
      return _ad.apply(this, arguments);
    };
    staffOut = function () { eeSignOut(); };
    window.memberOut = function () { eeSignOut(); return false; };
    var _bd = board; board = function () { return _bd.apply(this, arguments).replace('Orders placed on the website in this browser.', 'Orders placed on the website, live from every phone.'); };
    /* stamp desk and card page: a sign-in button where the app says "sign in" */
    var _lx = lxPaint; lxPaint = function () {
      _lx.apply(this, arguments); var w = document.getElementById('lxw');
      if (w && w.querySelector('.lc-gate') && !LC.staff) {
        var g = w.querySelector('.lc-gate');
        g.innerHTML = '<b>' + (UID ? 'This account is not on the staff list' : 'Sign in first') + '</b>' + (UID ? 'Signed in as ' + escH(A().email()) + '. Ask the E+E owner to add this email as staff.' : 'Stamps can only be added by E+E staff accounts.') +
          '<br><button class="btn" style="margin-top:14px" onclick="' + (UID ? 'eeSignOut()' : 'eeSignIn(\'stx\')') + '">' + (UID ? 'Sign out' : 'Sign in with email') + '</button>';
      }
    };
    var _li = lcPageInner; lcPageInner = function () {
      var h = _li.apply(this, arguments);
      return h.replace('Sign in, then come back here.</div>', 'Sign in with your email to open it.<br><button class="btn" style="margin-top:14px" onclick="eeSignIn(\'card\')">Sign in with email</button></div>');
    };
    /* online orders: points land on the member's card when staff mark the order collected */
    var _st = setSt; setSt = function (ref) {
      var x0 = (S.oo || []).find(function (o) { return o.id == ref; }), before = x0 && x0.status;
      var r = _st.apply(this, arguments);
      var x = (S.oo || []).find(function (o) { return o.id == ref; });
      if (x && ROLE && x.uid && before !== x.status) {
        if (x.status === 'completed') orderPts(x, 1); else if (x.status === 'refunded') orderPts(x, -1);
      }
      return r;
    };

    ready = true;
    claude.use('db').then(listen);
    flush();
    var goTo = sessionStorage.getItem('ee_go'); sessionStorage.removeItem('ee_go');
    if (PEND && S.m) {
      if (PEND.after === 'checkout' && S.cart.items.length) { sessionStorage.removeItem('ee_after'); ck.name = S.m.name; ck.phone = S.m.phone; go('checkout'); }
      else go(S.outlet ? 'member' : 'home');
      toast('You are in. Welcome to E+E.');
    } else if (goTo) go(goTo);
  }

  function orderPts(x, sign) {
    claude.use('db').then(async function (db) {
      try {
        var cref = db.doc('cards/' + x.uid), id = sign > 0 ? 'order-' + x.id : 'order-rv-' + x.id, t = cref.collection('tx').doc(id);
        if ((await t.get()).exists) return;
        var amt = Math.max(0, Math.min(50000000, (x.total | 0) - (x.fee | 0))), pts = Math.floor(amt / (typeof LP_RATE !== 'undefined' ? LP_RATE : 10000));
        if (sign < 0) { if (!(await cref.collection('tx').doc('order-' + x.id).get()).exists) return; }
        else if (!pts) return;
        var now = Date.now();
        if (!(await cref.get()).exists) {
          await cref.set({ code: await lcCodeOf(x.uid), created: now, outlet: x.outlet, by: UID });
          var wr = cref.collection('tx').doc('welcome');
          if ((typeof LP_WELCOME !== 'undefined' ? LP_WELCOME : 0) > 0 && !(await wr.get()).exists) await wr.set({ type: 'welcome', qty: 0, pts: LP_WELCOME, outlet: x.outlet, at: now - 1, by: UID });
        }
        await t.set({ type: 'order', qty: 0, amount: sign > 0 ? amt : 0, pts: sign * pts, outlet: x.outlet, receipt: x.id + (sign < 0 ? ' refund' : ''), at: now, by: UID });
        toast(sign > 0 ? '+' + pts + ' pts added to the member card' : pts + ' pts taken back from the member card');
        if (sign > 0 && x.ref) refBonus(db, cref, x, now);
      } catch (e) { console.warn('[E+E] order points', e); toast('Points not added yet. Open the order again to retry.'); }
    });
  }

  /* invite a friend: on the friend's first collected order, both cards get the referral points (once per friend) */
  async function refBonus(db, cref, x, now) {
    try {
      var R = (typeof REF_PTS === 'function' ? REF_PTS() : 15), mine = cref.collection('tx').doc('ref-joined');
      if ((await mine.get()).exists) return;
      var all = await cref.collection('tx').get(), orders = 0;
      all.forEach(function (d) { var v = d.data ? d.data() : d; if (v && v.type === 'order' && v.pts > 0) orders++; });
      if (orders > 1) return;
      var cs = await cref.get(), myCode = ((cs.data && cs.data()) || {}).code || '';
      if (!x.ref || x.ref === myCode) return;
      var q = await db.collection('cards').where('code', '==', x.ref).limit(1).get();
      if (q.empty) return;
      var rcard = db.doc('cards/' + q.docs[0].id);
      await mine.set({ type: 'referral', qty: 0, pts: R, outlet: x.outlet, receipt: 'Joined with ' + x.ref, at: now + 1, by: UID });
      var rt = rcard.collection('tx').doc('ref-' + x.uid);
      if (!(await rt.get()).exists) await rt.set({ type: 'referral', qty: 0, pts: R, outlet: x.outlet, receipt: 'Friend joined: ' + x.id, at: now + 1, by: UID });
      toast('+' + R + ' pts to this member and the friend who invited them');
    } catch (e) { console.warn('[E+E] referral', e); }
  }

  window.EE_SYNC = { pre: pre, post: post, saved: saved, flush: flush };
})();
