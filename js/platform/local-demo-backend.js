/* Local demo backend.
   The original Claude artifact used the host's `claude.use('db')` and `claude.use('user')`.
   This file provides the same small interface, backed by localStorage, so the page runs
   outside Claude. It is a stand-in for development only:
   - data lives in this one browser and is lost when site data is cleared
   - there is no sign-in: each browser gets a random member id
   - access rules are NOT enforced
   Replace with a real backend (see docs/SUPABASE.md) before using it with customers. */
(function () {
  var cfg = window.EE_CONFIG || {};
  if (cfg.DATA_MODE !== 'local-demo' || typeof window.claude !== 'undefined') return;

  var KEY = 'ee_demo_db_v1', UID = 'ee_demo_uid';
  var store; try { store = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { store = {}; }
  var leases = {}, subs = [];
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function norm(p) { return String(p).replace(/^\/+|\/+$/g, ''); }
  function rid() { return Math.random().toString(36).slice(2, 12) + Date.now().toString(36); }
  var META = { hasPendingWrites: false, fromCache: false };

  function docSnap(path) {
    var d = store[path];
    return { id: path.split('/').pop(), ref: docRef(path), exists: d !== undefined, metadata: META, data: function () { return clone(d); } };
  }
  function children(col) {
    var pre = col + '/', out = [];
    Object.keys(store).forEach(function (k) { if (k.indexOf(pre) === 0 && k.slice(pre.length).indexOf('/') < 0) out.push(k); });
    return out.sort();
  }
  function querySnap(col, filters, lim) {
    var docs = children(col).map(docSnap).filter(function (s) {
      return filters.every(function (f) {
        var v = (s.data() || {})[f[0]];
        switch (f[1]) { case '==': return v === f[2]; case '!=': return v !== f[2]; case '<': return v < f[2];
          case '<=': return v <= f[2]; case '>': return v > f[2]; case '>=': return v >= f[2]; default: return false; }
      });
    });
    if (lim) docs = docs.slice(0, lim);
    return { docs: docs, empty: !docs.length, size: docs.length, metadata: META, forEach: function (fn) { docs.forEach(fn); } };
  }
  function notify() { subs.slice().forEach(function (s) { try { s.fire(); } catch (e) {} }); }
  function sub(fire) { var s = { fire: fire }; subs.push(s); setTimeout(fire, 0); return function () { subs = subs.filter(function (x) { return x !== s; }); }; }

  function docRef(path) {
    path = norm(path);
    return {
      id: path.split('/').pop(), path: path,
      get: function () { return Promise.resolve(docSnap(path)); },
      set: function (data, opt) { store[path] = (opt && opt.merge && store[path]) ? Object.assign({}, store[path], clone(data)) : clone(data); persist(); notify(); return Promise.resolve(); },
      update: function (data) { if (store[path] === undefined) return Promise.reject({ code: 'not_found' }); return this.set(data, { merge: true }); },
      delete: function () { delete store[path]; persist(); notify(); return Promise.resolve(); },
      collection: function (name) { return colRef(path + '/' + name); },
      onSnapshot: function (cb) { return sub(function () { cb(docSnap(path)); }); },
      acquire: function (o) {
        var now = Date.now(), l = leases[path], holder = (o && o.holder) || 'me';
        if (l && l.until > now && l.holder !== holder) return Promise.resolve({ acquired: false });
        leases[path] = { holder: holder, until: now + ((o && o.ttlMs) || 20000) };
        return Promise.resolve({ acquired: true, release: function () { delete leases[path]; return Promise.resolve(); } });
      }
    };
  }
  function queryRef(col, filters, lim) {
    return {
      where: function (f, op, v) { return queryRef(col, filters.concat([[f, op, v]]), lim); },
      limit: function (n) { return queryRef(col, filters, n); },
      orderBy: function () { return queryRef(col, filters, lim); },
      get: function () { return Promise.resolve(querySnap(col, filters, lim)); },
      onSnapshot: function (cb) { return sub(function () { cb(querySnap(col, filters, lim)); }); }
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

  var uid = localStorage.getItem(UID);
  if (!uid) { uid = 'demo-' + rid(); localStorage.setItem(UID, uid); }
  var user = {
    id: function () { return Promise.resolve(uid); },
    canEdit: function () { return Promise.resolve(!!cfg.DEMO_STAFF || localStorage.getItem('ee_demo_staff') === '1' || (typeof S !== 'undefined' && !!S.role)); }
  };

  window.addEventListener('storage', function (e) { if (e.key === KEY) { try { store = JSON.parse(e.newValue) || {}; } catch (x) {} notify(); } });
  window.claude = { __localDemo: true, use: function (name) { return Promise.resolve(name === 'db' ? db : name === 'user' ? user : null); } };
  console.info('[E+E] local-demo backend active: stamp card data is stored in this browser only.');
})();
