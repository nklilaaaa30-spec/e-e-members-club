/* E+E Members Club · Supabase backend (v93)
   Gives app.js the same small interface the Claude artifact had (claude.use('db') and claude.use('user')),
   backed by the ee_docs table in Supabase, plus EE_AUTH (email code sign-in) and EE_BOOT (data the app needs
   before it starts: session, profile, staff role, site settings and orders).
   Only the public publishable key is used here. Access rules live in the database (supabase/schema.sql). */
(function () {
  var cfg = window.EE_CONFIG || {};
  if (cfg.DATA_MODE !== 'supabase') return;
  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_KEY) { console.error('[E+E] Supabase is not configured'); return; }

  var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'ee-auth' }
  });
  var T = 'ee_docs', META = { hasPendingWrites: false, fromCache: false };
  var session = null, staffRole = null;

  function norm(p) { return String(p).replace(/^\/+|\/+$/g, ''); }
  function rid() { var a = crypto.getRandomValues(new Uint8Array(8)), s = ''; for (var i = 0; i < 8; i++) s += (a[i] % 36).toString(36); return s + Date.now().toString(36); }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function err(e) {
    if (!e) return { code: 'unknown' };
    var c = String(e.code || ''), m = String(e.message || '');
    if (c === '42501' || /row-level security|permission denied/i.test(m)) return { code: 'invalid_argument', message: m };
    if (c === '23505') return { code: 'already_exists', message: m };
    if (c === 'PGRST301' || /JWT/i.test(m)) return { code: 'unauthenticated', message: m };
    return { code: 'unavailable', message: m };
  }

  /* ---------- live updates: one realtime channel per subscription, with a slow safety refresh ---------- */
  var subs = [];
  function sub(filter, fetch, cb, ecb) {
    var s = { alive: true, t: 0, fetch: null };
    s.fetch = function () {
      if (!s.alive) return;
      fetch().then(function (snap) { if (s.alive) cb(snap); }, function (e) { if (s.alive && ecb) ecb(err(e)); });
    };
    var kick = function () { clearTimeout(s.t); s.t = setTimeout(s.fetch, 120); };
    s.ch = sb.channel('ee-' + rid())
      .on('postgres_changes', { event: '*', schema: 'public', table: T, filter: filter }, kick)
      .subscribe(function (st) { if (st === 'SUBSCRIBED') kick(); });
    subs.push(s); s.fetch();
    return function () { s.alive = false; clearTimeout(s.t); subs = subs.filter(function (x) { return x !== s; }); try { sb.removeChannel(s.ch); } catch (e) {} };
  }
  function refreshAll() { subs.forEach(function (s) { s.fetch(); }); }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshAll(); });
  setInterval(function () { if (!document.hidden) refreshAll(); }, 30000);

  /* ---------- documents ---------- */
  function docSnap(path, row) {
    return { id: path.split('/').pop(), ref: docRef(path), exists: !!row, metadata: META, data: function () { return row ? clone(row.data) : undefined; } };
  }
  function readDoc(path) {
    return sb.from(T).select('path,data').eq('path', path).maybeSingle().then(function (r) { if (r.error) throw r.error; return r.data; });
  }
  function docRef(path) {
    path = norm(path);
    return {
      id: path.split('/').pop(), path: path,
      get: function () { return readDoc(path).then(function (row) { return docSnap(path, row); }, function (e) { throw err(e); }); },
      set: function (data, opt) {
        var go = function (base) {
          var d = base ? Object.assign({}, base, clone(data)) : clone(data);
          return sb.from(T).upsert({ path: path, data: d }, { onConflict: 'path' }).then(function (r) { if (r.error) throw err(r.error); });
        };
        if (opt && opt.merge) return readDoc(path).then(function (row) { return go(row && row.data); }, function (e) { throw err(e); });
        return go(null);
      },
      update: function (data) {
        var self = this;
        return readDoc(path).then(function (row) { if (!row) throw { code: 'not_found' }; return self.set(data, { merge: true }); });
      },
      delete: function () { return sb.from(T).delete().eq('path', path).then(function (r) { if (r.error) throw err(r.error); }); },
      collection: function (name) { return colRef(path + '/' + name); },
      onSnapshot: function (cb, ecb) {
        return sub('path=eq.' + path, function () { return readDoc(path).then(function (row) { return docSnap(path, row); }); }, cb, ecb);
      },
      acquire: function (o) {
        var holder = String((o && o.holder) || (session && session.user.id) || 'me'), ttl = (o && o.ttlMs) || 20000;
        return sb.rpc('ee_acquire', { p_path: path, p_holder: holder, p_ttl_ms: ttl }).then(function (r) {
          if (r.error) throw err(r.error);
          if (!r.data) return { acquired: false };
          return { acquired: true, release: function () { return sb.from('ee_locks').delete().eq('path', path).eq('holder', holder).then(function () {}); } };
        });
      }
    };
  }
  function test(v, op, x) {
    switch (op) { case '==': return v === x; case '!=': return v !== x; case '<': return v < x; case '<=': return v <= x;
      case '>': return v > x; case '>=': return v >= x; default: return false; }
  }
  function readCol(col, filters, lim) {
    var q = sb.from(T).select('path,data').eq('col', col);
    var eqs = filters.filter(function (f) { return f[1] === '==' && (typeof f[2] === 'string' || typeof f[2] === 'number'); });
    eqs.forEach(function (f) { q = q.eq('data->>' + f[0], String(f[2])); });
    var local = filters.length > eqs.length;
    q = q.order('path', { ascending: true }).limit(local || !lim ? 1000 : lim);
    return q.then(function (r) {
      if (r.error) throw r.error;
      var docs = (r.data || []).filter(function (row) {
        return filters.every(function (f) { return test((row.data || {})[f[0]], f[1], f[2]); });
      }).map(function (row) { return docSnap(row.path, row); });
      if (lim) docs = docs.slice(0, lim);
      return { docs: docs, empty: !docs.length, size: docs.length, metadata: META, forEach: function (fn) { docs.forEach(fn); } };
    });
  }
  function queryRef(col, filters, lim) {
    return {
      where: function (f, op, v) { return queryRef(col, filters.concat([[f, op, v]]), lim); },
      limit: function (n) { return queryRef(col, filters, n); },
      orderBy: function () { return queryRef(col, filters, lim); },
      get: function () { return readCol(col, filters, lim).catch(function (e) { throw err(e); }); },
      onSnapshot: function (cb, ecb) { return sub('col=eq.' + col, function () { return readCol(col, filters, lim); }, cb, ecb); }
    };
  }
  function colRef(path) {
    path = norm(path);
    var q = queryRef(path, [], 0);
    q.path = path;
    q.doc = function (id) { return docRef(path + '/' + (id || rid())); };
    q.add = function (data) { var r = docRef(path + '/' + rid()); return r.set(data).then(function () { return r; }); };
    return q;
  }
  var db = { doc: docRef, collection: colRef };
  var user = {
    id: function () { return Promise.resolve(session ? session.user.id : null); },
    canEdit: function () { return Promise.resolve(!!staffRole); }
  };
  window.claude = { __supabase: true, use: function (name) { return Promise.resolve(name === 'db' ? db : name === 'user' ? user : null); } };

  /* ---------- sign-in by email code (or the link in the same email) ---------- */
  window.EE_AUTH = {
    client: sb,
    session: function () { return session; },
    uid: function () { return session ? session.user.id : null; },
    email: function () { return session ? session.user.email : null; },
    role: function () { return staffRole; },
    send: function (email) {
      var to = location.origin + location.pathname;
      return sb.auth.signInWithOtp({ email: String(email).trim().toLowerCase(), options: { shouldCreateUser: true, emailRedirectTo: to } })
        .then(function (r) { if (r.error) throw r.error; });
    },
    verify: function (email, code) {
      return sb.auth.verifyOtp({ email: String(email).trim().toLowerCase(), token: String(code).replace(/\D/g, ''), type: 'email' })
        .then(function (r) { if (r.error) throw r.error; session = r.data.session; return session; });
    },
    signOut: function () { return sb.auth.signOut().catch(function () {}).then(function () { session = null; staffRole = null; }); }
  };

  /* ---------- the member code shown under the QR (same as app.js lcCodeOf) ---------- */
  function codeOf(uid) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode('ee-card:' + uid)).then(function (b) {
      var h = new Uint8Array(b), A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
      for (var i = 0; i < 8; i++) s += A[h[i] % 32];
      return 'EE-' + s.slice(0, 4) + '-' + s.slice(4);
    });
  }

  /* ---------- boot: everything the app reads at start, fetched before app.js runs ---------- */
  function timeout(p, ms, v) { return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(v); }, ms); })]); }
  window.EE_BOOT = timeout(sb.auth.getSession().then(function (r) {
    session = (r && r.data && r.data.session) || null;
    var uid = session && session.user.id;
    return Promise.all([
      readDoc('settings/site').catch(function () { return null; }),
      uid ? readDoc('members/' + uid).catch(function () { return null; }) : null,
      uid ? sb.from('ee_staff').select('role').eq('user_id', uid).maybeSingle().then(function (x) { return x.data; }, function () { return null; }) : null,
      uid ? sb.from(T).select('path,data').eq('col', 'orders').order('updated_at', { ascending: false }).limit(500).then(function (x) { return x.error ? null : x.data; }, function () { return null; }) : null,
      uid ? codeOf(uid) : ''
    ]).then(function (a) {
      staffRole = a[2] ? a[2].role : null;
      return { ok: true, session: session, site: a[0] && a[0].data, profile: a[1] && a[1].data, role: staffRole, orders: a[3], code: a[4] };
    });
  }), 6000, { ok: false }).catch(function (e) { console.warn('[E+E] boot', e); return { ok: false }; });

  sb.auth.onAuthStateChange(function (ev, s) { if (ev === 'TOKEN_REFRESHED' || ev === 'SIGNED_IN') session = s || session; });
  console.info('[E+E] Supabase backend active');
})();
