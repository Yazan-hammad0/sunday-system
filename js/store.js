/* The only door to data. Screens never touch localStorage, fetch or Backend.
   Plans: read-only JSON files in plans/, one per ISO week.
   Ticks and cooking progress: one shared document. It lives on the phone first (localStorage);
   with a kitchen link and js/config.js filled in, a copy is kept in Supabase and every phone merges it.

   The shared document:
   {
     days: { "2026-12-16": {
       target: {v: "18:00", t},                     // when we want to eat tonight
       run:    {id, at, by, flow: [stepIndex...], planned, t},   // id null after "Start over"
       done:   {"<runId>:<position>": {at, by, t}},  // at null = undone
       ahead:  {"<stepIndex>": {v, by, t}}
     } },
     shop: { "<date>|<item>": {v, by, t} }
   }
   Every leaf has t (when it changed). Merging two copies keeps the newer leaf, key by key,
   so two phones tapping at once never wipe each other out. */
var Store = (function () {
  var KEY_DOC = "sundayDocV1", KEY_ME = "sundayMeV1", KEY_KITCHEN = "sundayKitchenV1", KEY_PLANS = "sundayPlansV1";
  var POLL_MS = 5000;

  var doc = { days: {}, shop: {} };
  var plans = [];
  var listeners = [];
  var sync = { status: "off", last: 0, busy: false, again: false, dirty: false, timer: null };

  /* ---------- small helpers ---------- */
  function getLS(k, fallback) { try { var v = localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; } }
  function setLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function delLS(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function now() { return Date.now(); }
  var pad = function (n) { return String(n).padStart(2, "0"); };
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function isoWeek(d) {
    var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    var day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    var y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return t.getUTCFullYear() + "-W" + pad(Math.ceil(((t - y0) / 86400000 + 1) / 7));
  }
  function addDays(dateStr, n) {
    var p = dateStr.split("-").map(Number);
    return ymd(new Date(p[0], p[1] - 1, p[2] + n));
  }
  function emit(why) { listeners.forEach(function (fn) { try { fn(why); } catch (e) { console.warn(e); } }); }

  /* ---------- merge: newest leaf wins ---------- */
  function isLeaf(o) { return o && typeof o === "object" && !Array.isArray(o) && typeof o.t === "number"; }
  function merge(a, b) {
    if (a == null) return b;
    if (b == null) return a;
    if (isLeaf(a) || isLeaf(b)) {
      if (!isLeaf(a)) return b;
      if (!isLeaf(b)) return a;
      if (a.t !== b.t) return a.t > b.t ? a : b;
      return JSON.stringify(a) >= JSON.stringify(b) ? a : b; // same moment: pick the same one on every phone
    }
    if (typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
      var out = {};
      Object.keys(a).forEach(function (k) { out[k] = a[k]; });
      Object.keys(b).forEach(function (k) { out[k] = merge(a[k], b[k]); });
      return out;
    }
    return b;
  }
  /* drop days and shop items older than three weeks so the document stays small */
  function prune(d) {
    var cut = addDays(today(), -21);
    Object.keys(d.days || {}).forEach(function (k) { if (k < cut) delete d.days[k]; });
    Object.keys(d.shop || {}).forEach(function (k) { if (k.slice(0, 10) < cut) delete d.shop[k]; });
    return d;
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  /* ---------- dates ---------- */
  var override = null;
  try { override = new URLSearchParams(location.search).get("date"); } catch (e) {}
  function today() { return override && /^\d{4}-\d{2}-\d{2}$/.test(override) ? override : ymd(new Date()); }

  /* ---------- plans ---------- */
  function fetchPlan(week) {
    return fetch("plans/" + week + ".json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }
  function loadPlans() {
    var p = today().split("-").map(Number), d = new Date(p[0], p[1] - 1, p[2]);
    var weeks = [isoWeek(d), isoWeek(new Date(p[0], p[1] - 1, p[2] + 7))];
    return Promise.all(weeks.map(fetchPlan)).then(function (files) {
      var got = files.filter(Boolean);
      if (!got.length) { plans = getLS(KEY_PLANS, []); return; } // offline: last copy
      var list = [];
      got.forEach(function (f) { (f.dinners || []).forEach(function (x) { var c = Object.assign({}, x); c.week = f.week; list.push(c); }); });
      list.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      plans = list;
      setLS(KEY_PLANS, plans);
    });
  }

  /* ---------- local document ---------- */
  function persist() {
    prune(doc);
    setLS(KEY_DOC, doc);
    sync.dirty = true;
    pushSoon();
    emit("local");
  }
  function dayDoc(date) {
    doc.days[date] = doc.days[date] || {};
    var d = doc.days[date];
    d.done = d.done || {}; d.ahead = d.ahead || {};
    return d;
  }
  function me() { return getLS(KEY_ME, ""); }

  /* ---------- kitchen (sharing) ---------- */
  function kitchenCode() { return getLS(KEY_KITCHEN, ""); }
  function newCode() {
    var a = new Uint8Array(18);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  /* a kitchen link looks like https://.../sunday-system/#k=<code>. The code is read once, saved, and taken out of the address bar. */
  function readLink() {
    var m = /[#&]k=([a-f0-9]{24,64})/.exec(location.hash || "");
    if (!m) return false;
    setLS(KEY_KITCHEN, m[1]);
    try { history.replaceState(null, "", location.pathname + location.search + "#/"); } catch (e) {}
    return true;
  }
  function linkFor(code) { return location.origin + location.pathname + "#k=" + code; }

  function pull() {
    var code = kitchenCode();
    if (!Backend.on || !code) return Promise.resolve();
    if (sync.busy) { sync.again = true; return Promise.resolve(); }
    sync.busy = true;
    return Backend.load(code).then(function (remote) {
      remote = remote || { days: {}, shop: {} };
      var merged = prune(merge(remote, doc));
      var changedHere = !same(merged, doc);
      doc = merged;
      setLS(KEY_DOC, doc);
      sync.status = "ok"; sync.last = now();
      var needPush = sync.dirty || !same(merged, remote);
      sync.dirty = false;
      if (changedHere) emit("remote");
      else emit("sync");
      if (needPush) return Backend.save(code, doc).then(function () { sync.last = now(); });
    }).catch(function () {
      sync.status = "offline";
      emit("sync");
    }).then(function () {
      sync.busy = false;
      if (sync.again) { sync.again = false; return pull(); }
    });
  }
  var pushTimer = null;
  function pushSoon() {
    if (!Backend.on || !kitchenCode()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pull, 250);
  }
  function startSync() {
    if (!Backend.on || !kitchenCode()) { sync.status = Backend.on ? "alone" : "off"; return; }
    sync.status = "connecting";
    pull();
    clearInterval(sync.timer);
    sync.timer = setInterval(function () { if (!document.hidden) pull(); }, POLL_MS);
    if (!sync.hooked) {
      sync.hooked = true;
      document.addEventListener("visibilitychange", function () { if (!document.hidden) pull(); });
      window.addEventListener("online", pull);
    }
  }

  /* ---------- public ---------- */
  return {
    init: function () {
      doc = getLS(KEY_DOC, null) || { days: {}, shop: {} };
      doc.days = doc.days || {}; doc.shop = doc.shop || {};
      var joined = readLink();
      return loadPlans().then(function () { startSync(); return { joined: joined }; });
    },
    onChange: function (fn) { listeners.push(fn); },
    today: today,
    isoWeek: function (dateStr) { var p = dateStr.split("-").map(Number); return isoWeek(new Date(p[0], p[1] - 1, p[2])); },
    addDays: addDays,

    /* plans */
    dinners: function () { return plans.slice(); },
    dinnerOn: function (date) { return plans.find(function (d) { return d.date === date; }) || null; },
    nextDinner: function (date) { return plans.find(function (d) { return d.date > date; }) || null; },

    /* who holds this phone (first name only, stays on the phone) */
    me: me,
    setMe: function (name) { setLS(KEY_ME, String(name || "").trim().slice(0, 30)); emit("local"); },

    /* tonight */
    day: function (date) { return JSON.parse(JSON.stringify(dayDoc(date))); },
    setTarget: function (date, hhmm) { dayDoc(date).target = { v: hhmm, by: me(), t: now() }; persist(); },
    setAhead: function (date, i, v) { dayDoc(date).ahead[i] = { v: !!v, by: me(), t: now() }; persist(); },
    startRun: function (date, flow, planned) {
      var d = dayDoc(date), t = now();
      d.run = { id: newCode().slice(0, 8), at: t, by: me(), flow: flow, planned: planned, t: t };
      persist();
    },
    /* "Done" for one position. Tapping the same step on two phones is the same key, so it only counts once. */
    markDone: function (date, runId, pos) {
      var d = dayDoc(date), k = runId + ":" + pos;
      if (d.done[k] && d.done[k].at) return;
      d.done[k] = { at: now(), by: me(), t: now() };
      persist();
    },
    undoDone: function (date, runId, pos) { dayDoc(date).done[runId + ":" + pos] = { at: null, by: me(), t: now() }; persist(); },
    resetRun: function (date) { dayDoc(date).run = { id: null, t: now() }; persist(); },

    /* shop list */
    shopTicks: function () { return JSON.parse(JSON.stringify(doc.shop)); },
    setShop: function (id, v) { doc.shop[id] = { v: !!v, by: me(), t: now() }; persist(); },

    /* sharing */
    kitchen: function () {
      var code = kitchenCode();
      return { possible: Backend.on, code: code, link: code ? linkFor(code) : "", status: sync.status, last: sync.last };
    },
    createKitchen: function () { setLS(KEY_KITCHEN, newCode()); sync.dirty = true; startSync(); emit("local"); return linkFor(kitchenCode()); },
    /* paste a kitchen link or the bare code. Needed on iPhone: the home-screen app does not share storage with Safari or WhatsApp. */
    joinKitchen: function (text) {
      var m = /(?:k=)?([a-f0-9]{24,64})\s*$/.exec(String(text || "").trim().toLowerCase());
      if (!m) return false;
      setLS(KEY_KITCHEN, m[1]); sync.dirty = true; startSync(); emit("local");
      return true;
    },
    leaveKitchen: function () { delLS(KEY_KITCHEN); clearInterval(sync.timer); sync.status = Backend.on ? "alone" : "off"; emit("local"); },
    syncNow: pull,

    /* for tools/walk.js only */
    _merge: merge
  };
})();
