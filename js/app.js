/* Screens. Tonight (and cooking, once started), Shop, Me. Routes: #/  #/shop  #/me
   Screens return HTML strings; one click and one change listener on the document handle data-act.
   All data goes through Store. */
var App = (function () {
  "use strict";

  var MIN = 60000;
  var TARGETS = ["17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00", "22:30"];
  var DEFAULT_TARGET = "18:00", THAW_BY = "16:00", CLEAN_BY = "20:30";

  var top = document.getElementById("top");
  var main = document.getElementById("main");
  var lastRoute = null, timer = null, wakeLock = null, audio = null;
  var chimed = {};

  /* ---------- small helpers ---------- */
  var pad = function (n) { return String(n).padStart(2, "0"); };
  function hm(t) { var d = new Date(t); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function at(dateStr, hhmm) {
    var p = dateStr.split("-").map(Number), q = hhmm.split(":").map(Number);
    return new Date(p[0], p[1] - 1, p[2], q[0], q[1]).getTime();
  }
  function prettyDay(dateStr, short) {
    var p = dateStr.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("en-GB", short ? { weekday: "long" } : { weekday: "long", day: "numeric", month: "long" });
  }
  function mins(n) {
    n = Math.max(0, Math.round(n));
    if (n < 60) return n + " min";
    var h = Math.floor(n / 60), r = n % 60;
    return r ? h + " h " + r + " min" : h + " h";
  }
  function clock(ms) { var s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + pad(s % 60); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function route() { var h = (location.hash || "").replace(/^#\/?/, ""); return h.split("/")[0] || "tonight"; }
  function scrollTop0() {
    if (document.documentElement.classList.contains("shell")) main.scrollTop = 0;
    else (document.scrollingElement || document.documentElement).scrollTop = 0;
  }
  function toast(msg) {
    var old = document.querySelector(".toast"); if (old) old.remove();
    var t = document.createElement("div");
    t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }
  var ICON = {
    bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
    me: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    live: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/></svg>'
  };

  /* ---------- the timeline ----------
     Steps run in order. A hands_off step runs alongside the next step;
     the step after that waits until the hands-off step is finished. */
  function runInfo(dinner, day) {
    var run = day.run && day.run.id ? day.run : null;
    if (!run) return null;
    var doneAt = run.flow.map(function (_, p) { var e = day.done[run.id + ":" + p]; return e && e.at ? e.at : null; });
    var cur = doneAt.indexOf(null);
    if (cur === -1) cur = run.flow.length;
    return { run: run, doneAt: doneAt, cur: cur, finished: cur >= run.flow.length };
  }
  function flowFor(dinner, day) {
    return dinner.steps.map(function (_, i) { return i; }).filter(function (i) {
      var a = day.ahead[i];
      return !(dinner.steps[i].ahead && a && a.v);
    });
  }
  function project(dinner, day, nowT) {
    var info = runInfo(dinner, day);
    var flow = info ? info.run.flow : flowFor(dinner, day);
    var cur = info ? info.cur : 0;
    var rows = [], gates = {};
    var cursor = info ? info.run.at : nowT;
    var startOf = function (p) { return p === 0 ? info.run.at : (info.doneAt[p - 1] || info.run.at); };
    for (var p = 0; p < flow.length; p++) {
      var step = dinner.steps[flow[p]];
      var dur = (Number(step.minutes) || 0) * MIN;
      var start, end, waitUntil = null;
      if (info && p < cur) {
        start = startOf(p);
        end = step.hands_off ? start + dur : info.doneAt[p];
      } else if (info && p === cur) {
        start = startOf(p);
        if (gates[p] && gates[p] > start) { waitUntil = gates[p]; start = gates[p]; }
        end = Math.max(start + dur, nowT);
      } else {
        start = Math.max(cursor, gates[p] || 0);
        if (p === cur) start = Math.max(start, nowT);
        end = start + dur;
      }
      if (step.hands_off) {
        cursor = info && p < cur ? (info.doneAt[p] || start) : start;
        gates[p + 2] = Math.max(gates[p + 2] || 0, start + dur);
      } else {
        cursor = end;
      }
      rows.push({ i: flow[p], p: p, step: step, start: start, end: end, waitUntil: waitUntil });
    }
    var dinnerAt = rows.reduce(function (m, r) { return Math.max(m, r.end); }, cursor);
    return { flow: flow, rows: rows, dinnerAt: dinnerAt, info: info };
  }

  /* ---------- sound and screen ---------- */
  function unlockAudio() {
    try {
      if (!audio) { var C = window.AudioContext || window.webkitAudioContext; if (C) audio = new C(); }
      if (audio && audio.state === "suspended") audio.resume();
    } catch (e) {}
  }
  function chime(key) {
    if (chimed[key]) return;
    chimed[key] = true;
    try {
      if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
      if (!audio) return;
      [0, 0.22].forEach(function (off, n) {
        var o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + off;
        o.type = "sine"; o.frequency.value = n ? 988 : 784;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
        o.connect(g); g.connect(audio.destination); o.start(t0); o.stop(t0 + 0.55);
      });
    } catch (e) {}
  }
  /* only chime for moments that just happened, not for ones long gone when the app opens */
  function maybeChime(key, when, nowT) { if (when <= nowT && nowT - when < 6000) chime(key); else if (when <= nowT) chimed[key] = true; }

  function keepAwake() {
    try {
      if ("wakeLock" in navigator && !wakeLock) {
        navigator.wakeLock.request("screen").then(function (l) { wakeLock = l; l.addEventListener("release", function () { wakeLock = null; }); }).catch(function () {});
      }
    } catch (e) {}
  }
  function letSleep() { try { if (wakeLock) wakeLock.release(); } catch (e) {} wakeLock = null; }

  /* ---------- header ---------- */
  function header(r) {
    var k = Store.kitchen();
    var live = k.code && k.possible ? '<span class="live ' + (k.status === "ok" ? "on" : "") + '" title="Shared kitchen">' + ICON.live + '<span class="sr">' + (k.status === "ok" ? "Live" : "Connecting") + "</span></span>" : "";
    var left = r === "tonight"
      ? '<div class="brand"><span class="brand-word">Dinner</span>' + live + "</div>"
      : '<a class="iconbtn" href="#/" aria-label="Back to tonight">' + ICON.back + "</a>";
    var n = openShopCount();
    var right = '<div class="top-actions">' +
      (r !== "shop" ? '<a class="iconbtn" href="#/shop" aria-label="Shop list' + (n ? ", " + n + " to buy" : "") + '">' + ICON.bag + (n ? '<span class="badge">' + n + "</span>" : "") + "</a>" : "") +
      (r !== "me" ? '<a class="iconbtn" href="#/me" aria-label="You and sharing">' + (Store.me() ? '<span class="initial">' + esc(Store.me().charAt(0).toUpperCase()) + "</span>" : ICON.me) + "</a>" : "") +
      "</div>";
    var title = r === "shop" ? "<h1 class=\"top-title\">Shop list</h1>" : r === "me" ? "<h1 class=\"top-title\">You and sharing</h1>" : "";
    return '<div class="top-in">' + left + title + right + "</div>";
  }

  /* ---------- Tonight ---------- */
  function greeting(nowT) {
    var h = new Date(nowT).getHours(), name = Store.me();
    var part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    return part + (name ? ", " + esc(name) : "");
  }
  function nudge(dinner, day, pr, nowT, target) {
    var total = (pr.dinnerAt - nowT) / MIN;
    var startBy = target - total * MIN;
    var toStart = (startBy - nowT) / MIN;
    var thawBy = at(dinner.date, THAW_BY);
    if (dinner.thaw && nowT < thawBy && toStart > 60) return "First job: " + esc(lowerFirst(dinner.thaw)) + ". Then you are free until " + hm(startBy) + ".";
    if (toStart > 90) return "Plenty of time. Start cooking around " + hm(startBy) + " and you eat at " + hm(target) + ".";
    if (toStart > 0) return "Start in " + mins(toStart) + " and you eat at " + hm(target) + ".";
    if (pr.dinnerAt - target <= 10 * MIN) return "Start now and you eat at " + hm(pr.dinnerAt) + ". Right on time.";
    return "A bit later than planned, that is fine. Start now and you eat at " + hm(pr.dinnerAt) + ".";
  }
  function lowerFirst(s) { s = String(s || ""); return s.charAt(0).toLowerCase() + s.slice(1); }

  function renderTonight(nowT) {
    var date = Store.today();
    var dinner = Store.dinnerOn(date);
    if (!dinner) return renderNoDinner(date);
    var day = Store.day(date);
    var info = runInfo(dinner, day);
    if (info && info.finished) return renderDone(dinner, day, info, nowT);
    if (info) return renderCooking(dinner, day, nowT);

    var pr = project(dinner, day, nowT);
    var targetStr = (day.target && day.target.v) || DEFAULT_TARGET;
    var target = at(date, targetStr);
    var thawBy = at(date, THAW_BY);
    var missing = (dinner.ingredients || []).filter(function (x) { return x.have === false; });
    var ticks = Store.shopTicks();
    var stillMissing = missing.filter(function (x) { var t = ticks[date + "|" + x.item]; return !(t && t.v); });
    var ahead = dinner.steps.map(function (s, i) { return { s: s, i: i }; }).filter(function (x) { return x.s.ahead; });

    var askName = Store.me() ? "" :
      '<form class="card hello" data-form="name"><label for="f-name"><b>Who is cooking on this phone?</b><span class="muted">Just a first name, so the app can talk to you. It shows next to what you tick.</span></label>' +
      '<div class="row"><input id="f-name" name="name" autocomplete="given-name" placeholder="First name" maxlength="30"><button class="btn" type="submit">Save</button></div></form>';

    var thaw = dinner.thaw
      ? '<div class="card notice warn"><b>' + (nowT > thawBy ? "Thaw now" : "Thaw by " + THAW_BY) + "</b><span>" + esc(dinner.thaw) + "</span></div>"
      : '<div class="card notice"><b>Nothing to thaw tonight</b></div>';

    var shop = stillMissing.length
      ? '<a class="card notice warn linkcard" href="#/shop"><b>Still to buy</b><span>' + stillMissing.map(function (m) { return esc(m.item); }).join(", ") + '</span><span class="more">Open the shop list</span></a>'
      : '<div class="card notice"><b>' + (missing.length ? "Shopping done" : "You have everything") + "</b></div>";

    var aheadHtml = ahead.length ? '<section class="card"><h2>Do now, before you leave</h2>' +
      ahead.map(function (x) {
        var a = day.ahead[x.i], on = !!(a && a.v);
        return '<label class="check' + (on ? " done" : "") + '"><input type="checkbox" data-act="ahead" data-i="' + x.i + '"' + (on ? " checked" : "") + ">" +
          '<span class="t">' + esc(x.s.text) + (x.s.hands_off ? ' <span class="tag">hands off</span>' : "") + by(a) + "</span>" +
          '<span class="m">' + mins(x.s.minutes) + "</span></label>";
      }).join("") +
      '<p class="hint">What you don\'t tick here moves into the cooking steps.</p></section>' : "";

    var targetSel = '<label class="target"><span>We eat at</span><select data-act="target" aria-label="When we eat tonight">' +
      TARGETS.concat(TARGETS.indexOf(targetStr) === -1 ? [targetStr] : []).map(function (t) { return "<option" + (t === targetStr ? " selected" : "") + ">" + t + "</option>"; }).join("") +
      "</select></label>";

    var isToday = true;
    return askName +
      '<p class="hi">' + greeting(nowT) + "</p>" +
      '<section class="card hero">' +
        '<p class="eyebrow">Tonight' + (dinner.who && dinner.who !== "both" ? ", for " + esc(dinner.who) : "") + "</p>" +
        "<h1>" + esc(dinner.name) + "</h1>" +
        '<p class="nudge">' + nudge(dinner, day, pr, nowT, target) + "</p>" +
        '<div class="facts"><span><b>' + mins((pr.dinnerAt - nowT) / MIN) + "</b> of cooking</span>" + targetSel + "</div>" +
        (isToday ? '<button class="btn pop" data-act="start">Start cooking</button>' : "") +
        (dinner.source ? '<a class="quietlink" href="' + esc(dinner.source) + '" target="_blank" rel="noopener">Open the recipe</a>' : "") +
      "</section>" +
      thaw + shop + aheadHtml +
      '<section class="card"><h2>All steps</h2><ol class="list">' +
        pr.rows.map(function (r) { return '<li><span class="when">' + mins(r.step.minutes) + "</span><span>" + esc(r.step.text) + (r.step.hands_off ? ' <span class="tag">hands off</span>' : "") + "</span></li>"; }).join("") +
      "</ol></section>";
  }
  function by(entry) {
    if (!entry || !entry.v || !entry.by || entry.by === Store.me()) return "";
    return ' <span class="by">' + esc(entry.by) + "</span>";
  }

  function renderNoDinner(date) {
    var next = Store.nextDinner(date);
    var week = Store.isoWeek(date);
    return '<p class="hi">' + greeting(Date.now()) + "</p>" +
      '<section class="card hero"><p class="eyebrow">Tonight</p><h1>No dinner planned</h1>' +
      '<p class="nudge">' + (next
        ? "Nothing in the plan for tonight. Next up: " + esc(next.name) + " on " + esc(prettyDay(next.date, true)) + "."
        : "There is no plan for this week yet. Ask Claude in the House project to write plans/" + esc(week) + ".json.") + "</p></section>" +
      (next && next.thaw ? '<div class="card notice warn"><b>Coming up: thaw by ' + THAW_BY + " on " + esc(prettyDay(next.date, true)) + "</b><span>" + esc(next.thaw) + "</span></div>" : "");
  }

  /* ---------- Cooking ---------- */
  function pace(pr) {
    var planned = pr.info.run.planned;
    if (!planned) return "";
    var d = Math.round((pr.dinnerAt - planned) / MIN);
    if (Math.abs(d) <= 2) return "Right on time";
    if (d < 0) return mins(-d) + " ahead of plan";
    return mins(d) + " behind plan, no stress";
  }
  function renderCooking(dinner, day, nowT) {
    var pr = project(dinner, day, nowT), info = pr.info;
    var curRow = pr.rows[info.cur], step = curRow.step;
    var dur = (Number(step.minutes) || 0) * MIN;
    var waiting = curRow.waitUntil && curRow.waitUntil > nowT;
    var began = waiting ? curRow.waitUntil : curRow.start;
    var left = dur - (nowT - began);
    var running = pr.rows.filter(function (r) { return r.p < info.cur && r.step.hands_off && r.end > nowT - 60000; });
    var upcoming = pr.rows.slice(info.cur + 1, info.cur + 3);
    var rest = pr.rows.slice(info.cur + 3);
    var blocker = waiting ? pr.rows.filter(function (r) { return r.p < info.cur && r.step.hands_off && r.end === curRow.waitUntil; })[0] : null;
    var last = info.cur === pr.rows.length - 1;

    // chimes: this step's time is up, a hands-off step is ready
    if (!step.hands_off && !waiting && dur) maybeChime(info.run.id + ":" + info.cur + ":up", began + dur, nowT);
    pr.rows.forEach(function (r) { if (r.p < info.cur && r.step.hands_off) maybeChime(info.run.id + ":" + r.p + ":ready", r.end, nowT); });

    var timerText = waiting ? "Takes " + mins(step.minutes) + " once you can start"
      : left >= 0 ? clock(left) + " left of " + mins(step.minutes)
      : clock(-left) + " over, no rush";

    var doneBy = info.cur > 0 ? day.done[info.run.id + ":" + (info.cur - 1)] : null;
    var whoTapped = doneBy && doneBy.by && doneBy.by !== Store.me() ? '<p class="whotap">' + esc(doneBy.by) + " finished the last step</p>" : "";

    return '<div class="pace"><div><span class="eyebrow">Dinner around</span><b class="big">' + hm(pr.dinnerAt) + "</b></div>" +
        '<div class="pace-r"><span class="chip">' + pace(pr) + '</span><span class="muted">Step ' + (info.cur + 1) + " of " + pr.rows.length + "</span></div></div>" +
      whoTapped +
      '<section class="card now" aria-live="polite">' +
        '<p class="eyebrow">' + (step.hands_off ? "Now, hands off" : "Now") + "</p>" +
        '<p class="step">' + esc(step.text) + "</p>" +
        '<p class="timer tabular">' + timerText + "</p>" +
        (waiting && blocker ? '<p class="wait">First wait for: ' + esc(blocker.step.text) + " (" + clock(curRow.waitUntil - nowT) + ")</p>" : "") +
        (step.hands_off ? '<p class="wait">Get it going, then tap below. It keeps running while you do the next step.</p>' : "") +
        '<button class="btn pop" data-act="next">' + (last ? "Done, time to eat" : step.hands_off ? "Started, next step" : "Done, next step") + "</button>" +
      "</section>" +
      running.map(function (r) {
        var d = r.step.minutes * MIN, pct = Math.min(100, Math.max(0, ((nowT - r.start) / d) * 100)), ready = r.end <= nowT;
        return '<section class="card running' + (ready ? " ready" : "") + '"><h2>' + (ready ? "Ready" : "Running alongside") + "</h2>" +
          "<p>" + esc(r.step.text) + "</p>" +
          '<p class="muted tabular">' + (ready ? "Finished at " + hm(r.end) : clock(r.end - nowT) + " left, ready at " + hm(r.end)) + "</p>" +
          '<div class="bar"><i style="width:' + pct.toFixed(1) + '%"></i></div></section>';
      }).join("") +
      (upcoming.length ? '<section class="card"><h2>Next</h2>' + upcoming.map(function (r) {
        return '<div class="next"><p class="when tabular">' + hm(r.start) + ", " + mins(r.step.minutes) + (r.step.hands_off ? ' <span class="tag">hands off</span>' : "") + "</p><p>" + esc(r.step.text) + "</p></div>";
      }).join("") + "</section>" : "") +
      (rest.length ? '<section class="card"><h2>Later</h2><ol class="list">' + rest.map(function (r) {
        return '<li><span class="when tabular">' + hm(r.start) + "</span><span>" + esc(r.step.text) + "</span></li>";
      }).join("") + "</ol></section>" : "") +
      (info.cur > 0 ? '<section class="card"><h2>Done</h2><ol class="list">' + pr.rows.slice(0, info.cur).map(function (r) {
        return '<li class="past"><span class="when tabular">' + hm(r.start) + "</span><span>" + esc(r.step.text) + "</span></li>";
      }).join("") + "</ol></section>" : "") +
      '<div class="footer-actions"><button class="btn quiet" data-act="undo">Undo last tap</button><button class="btn quiet" data-act="reset">Start over</button></div>';
  }

  function renderDone(dinner, day, info, nowT) {
    var end = info.doneAt[info.doneAt.length - 1], took = (end - info.run.at) / MIN;
    var clean = at(Store.today(), CLEAN_BY);
    var name = Store.me();
    return '<section class="card hero done-card">' +
      '<p class="eyebrow">' + esc(dinner.name) + "</p>" +
      "<h1>Dinner is ready</h1>" +
      '<p class="nudge">Nice work' + (name ? ", " + esc(name) : "") + ". Cooked in " + mins(took) + ", ready at " + hm(end) + "." +
        (nowT < clean ? " Eat, relax, and the kitchen is clean by " + CLEAN_BY + "." : "") + "</p>" +
      '<button class="btn quiet" data-act="undo">Oops, go back a step</button></section>' +
      tomorrowCard();
  }
  function tomorrowCard() {
    var next = Store.nextDinner(Store.today());
    if (!next) return "";
    var isTomorrow = next.date === Store.addDays(Store.today(), 1);
    return '<section class="card"><h2>' + (isTomorrow ? "Tomorrow" : esc(prettyDay(next.date, true))) + "</h2><p>" + esc(next.name) + "</p>" +
      (next.thaw ? '<p class="muted">Thaw by ' + THAW_BY + ": " + esc(next.thaw) + "</p>" : "") + "</section>";
  }

  /* ---------- Shop ---------- */
  function shopItems() {
    var ticks = Store.shopTicks(), today = Store.today(), items = [];
    Store.dinners().filter(function (d) { return d.date >= today; }).forEach(function (d) {
      (d.ingredients || []).forEach(function (x) {
        if (x.have !== false) return;
        var id = d.date + "|" + x.item, t = ticks[id];
        items.push({ id: id, item: x.item, amount: x.amount, dish: d.name, date: d.date, got: !!(t && t.v), tick: t });
      });
    });
    return items;
  }
  function openShopCount() { return shopItems().filter(function (x) { return !x.got; }).length; }
  function shopText() {
    var open = shopItems().filter(function (x) { return !x.got; });
    return "Shopping list\n" + open.map(function (x) { return "- " + x.item + (x.amount ? " (" + x.amount + ")" : ""); }).join("\n");
  }
  function renderShop() {
    var items = shopItems(), groups = [], seen = {};
    items.forEach(function (x) { var k = x.date + "|" + x.dish; if (!seen[k]) { seen[k] = { date: x.date, dish: x.dish, xs: [] }; groups.push(seen[k]); } seen[k].xs.push(x); });
    var open = items.filter(function (x) { return !x.got; }).length;
    var k = Store.kitchen();
    var shared = k.code && k.possible ? "Ticks show up on every phone in your kitchen." : "";
    if (!items.length) return '<section class="card hero"><h1>Nothing to buy</h1><p class="nudge">Everything for the coming dinners is in the house.</p></section>';
    return '<p class="hi">' + (open ? open + " to buy" : "All bought, well done") + (shared ? '<span class="muted"> ' + shared + "</span>" : "") + "</p>" +
      groups.map(function (g) {
        return '<section class="card"><h2>' + esc(prettyDay(g.date, true)) + ": " + esc(g.dish) + "</h2>" +
          g.xs.map(function (x) {
            return '<label class="check' + (x.got ? " done" : "") + '"><input type="checkbox" data-act="shop" data-id="' + esc(x.id) + '"' + (x.got ? " checked" : "") + ">" +
              '<span class="t">' + esc(x.item) + by(x.tick) + '</span><span class="m">' + esc(x.amount || "") + "</span></label>";
          }).join("") + "</section>";
      }).join("") +
      (open ? '<button class="btn pop" data-act="send">Send the list</button><p class="hint center">Sends what is not ticked yet, to WhatsApp or anywhere.</p>' : "");
  }
  function sendList() {
    var text = shopText();
    if (navigator.share) {
      navigator.share({ title: "Shopping list", text: text }).catch(function (e) { if (!e || e.name !== "AbortError") copy(text); });
      return;
    }
    copy(text);
  }
  function copy(text, msg) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
      .then(function () { toast(msg || "Copied. Paste it in WhatsApp."); })
      .catch(function () { window.prompt("Copy this:", text); });
  }

  /* ---------- Me ---------- */
  function renderMe() {
    var k = Store.kitchen(), name = Store.me();
    var sharing;
    if (!k.possible) {
      sharing = '<section class="card"><h2>Live sharing</h2><p>Not switched on yet, so ticks and cooking progress stay on this phone.</p>' +
        '<p class="muted">It needs a free Supabase table. The steps are in docs/BACKEND.md in the repo.</p></section>';
    } else if (!k.code) {
      sharing = '<section class="card"><h2>Live sharing</h2><p>Make a shared kitchen, then send the link to the other phone. From then on, ticks, the shop list and cooking progress show up on both phones within a few seconds.</p>' +
        '<button class="btn pop" data-act="kitchen-new">Make a shared kitchen</button></section>' +
        '<form class="card" data-form="join"><label for="f-join"><b>Join a kitchen</b><span class="muted">Got a kitchen link? Paste it here. Do this inside the app on your home screen.</span></label>' +
        '<div class="row"><input id="f-join" name="link" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the link"><button class="btn" type="submit">Join</button></div></form>';
    } else {
      var st = k.status === "ok" ? "Live. Last synced " + (k.last ? hm(k.last) : "just now") + "."
        : k.status === "offline" ? "Offline right now. Your ticks are saved here and go up when you are back online."
        : "Connecting...";
      sharing = '<section class="card"><h2>Shared kitchen</h2><p>' + st + "</p>" +
        '<button class="btn pop" data-act="kitchen-share">Send the kitchen link</button>' +
        '<p class="hint">Anyone with this link can see and tick your dinners. Only send it to people in your home.</p>' +
        '<button class="btn quiet" data-act="kitchen-leave">Stop sharing on this phone</button></section>';
    }
    var ver = window.SUNDAY_SHELL ? window.SUNDAY_SHELL.version() : "";
    return '<form class="card" data-form="name"><label for="f-name"><b>Your first name</b><span class="muted">The app uses it to talk to you, and shows it next to what you tick.</span></label>' +
      '<div class="row"><input id="f-name" name="name" autocomplete="given-name" placeholder="First name" maxlength="30" value="' + esc(name) + '"><button class="btn" type="submit">Save</button></div></form>' +
      sharing +
      '<section class="card"><h2>Add to your home screen</h2><p>In Safari: tap Share, then Add to Home Screen. In Chrome: tap the share icon in the address bar, then Add to Home Screen.</p></section>' +
      (ver ? '<p class="hint center">Version ' + esc(ver) + "</p>" : "");
  }

  /* ---------- render ---------- */
  function render() {
    var r = route(), nowT = Date.now();
    if (["tonight", "shop", "me"].indexOf(r) === -1) r = "tonight";
    top.innerHTML = header(r);
    var html = r === "shop" ? renderShop() : r === "me" ? renderMe() : renderTonight(nowT);
    main.innerHTML = html;
    main.className = r === lastRoute ? "" : "enter";
    if (r !== lastRoute) { lastRoute = r; scrollTop0(); }
    var cooking = isCooking();
    if (cooking) keepAwake(); else letSleep();
  }
  function isCooking() {
    var date = Store.today(), dinner = Store.dinnerOn(date);
    if (!dinner) return false;
    var info = runInfo(dinner, Store.day(date));
    return !!(info && !info.finished);
  }

  /* ---------- actions ---------- */
  var actions = {
    start: function () {
      unlockAudio();
      var date = Store.today(), dinner = Store.dinnerOn(date), day = Store.day(date);
      var pr = project(dinner, day, Date.now());
      Store.startRun(date, flowFor(dinner, day), pr.dinnerAt);
      scrollTop0();
    },
    next: function () {
      unlockAudio();
      var date = Store.today(), dinner = Store.dinnerOn(date), info = runInfo(dinner, Store.day(date));
      if (info && !info.finished) Store.markDone(date, info.run.id, info.cur);
    },
    undo: function () {
      var date = Store.today(), dinner = Store.dinnerOn(date), info = runInfo(dinner, Store.day(date));
      if (!info) return;
      if (info.cur === 0) { actions.reset(); return; }
      Store.undoDone(date, info.run.id, info.cur - 1);
    },
    reset: function () {
      if (!window.confirm("Start tonight over? Your do-ahead ticks stay.")) return;
      Store.resetRun(Store.today());
    },
    ahead: function (el) { Store.setAhead(Store.today(), Number(el.dataset.i), el.checked); },
    target: function (el) { Store.setTarget(Store.today(), el.value); },
    shop: function (el) { Store.setShop(el.dataset.id, el.checked); },
    send: sendList,
    "kitchen-new": function () { Store.createKitchen(); shareKitchen(); },
    "kitchen-share": shareKitchen,
    "kitchen-leave": function () {
      if (!window.confirm("Stop sharing on this phone? The other phones keep the kitchen. You can join again with the link.")) return;
      Store.leaveKitchen();
    }
  };
  function shareKitchen() {
    var link = Store.kitchen().link;
    if (!link) return;
    var text = "Our dinner app. Add it to your home screen, open it, tap the round button top right, and paste this link under Join a kitchen:";
    if (navigator.share) navigator.share({ title: "Dinner", text: text, url: link }).catch(function (e) { if (!e || e.name !== "AbortError") copy(link, "Link copied. Send it on WhatsApp."); });
    else copy(link, "Link copied. Send it on WhatsApp.");
  }
  var forms = {
    join: function (form) {
      if (Store.joinKitchen(form.elements.link.value)) toast("You joined the shared kitchen.");
      else toast("That is not a kitchen link. Ask for the link again.");
    },
    name: function (form) {
      var v = form.elements.name.value.trim();
      if (!v) { form.elements.name.focus(); return; }
      Store.setMe(v);
      toast("Nice to meet you, " + v + ".");
    }
  };

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]");
    if (!b || b.tagName === "INPUT" || b.tagName === "SELECT") return;
    var fn = actions[b.dataset.act];
    if (fn) { e.preventDefault(); fn(b); }
  });
  document.addEventListener("change", function (e) {
    var el = e.target;
    if (!el.dataset || !el.dataset.act) return;
    var fn = actions[el.dataset.act];
    if (fn) fn(el);
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest("[data-form]");
    if (!f) return;
    e.preventDefault();
    if (forms[f.dataset.form]) forms[f.dataset.form](f);
  });
  window.addEventListener("hashchange", render);

  function start() {
    Store.init().then(function (r) {
      Store.onChange(function (why) {
        if (why === "sync" && route() === "me" && !(document.activeElement && document.activeElement.tagName === "INPUT")) { render(); return; }
        if (why === "sync") { var l = document.querySelector(".live"); if (l) l.classList.toggle("on", Store.kitchen().status === "ok"); return; }
        if (document.activeElement && document.activeElement.tagName === "INPUT" && document.activeElement.type === "text" && why === "remote") return;
        render();
      });
      render();
      if (r && r.joined) toast("You joined the shared kitchen.");
      /* every second while cooking (timers), every 30 seconds otherwise (so a tap on a checkbox is never lost) */
      var ticks = 0;
      timer = setInterval(function () {
        ticks++;
        if (document.hidden) return;
        if (route() === "tonight" && isCooking()) render();
        else if (ticks % 30 === 0 && !(document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName))) render();
      }, 1000);
      document.addEventListener("visibilitychange", function () { if (!document.hidden) render(); });
    });
  }

  return { start: start, render: render, scrollTop0: scrollTop0, _project: project };
})();
