/* Sunday System: tonight's dinner, step by step.
   Reads plans/<ISO week>.json. Keeps progress in this phone's localStorage. */
(function () {
  "use strict";

  const TARGET_DINNER = "18:00"; // default "Anna can eat" time
  const app = document.getElementById("app");
  const params = new URLSearchParams(location.search);

  // ---------- dates ----------
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const MIN = 60000;

  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
    return `${t.getUTCFullYear()}-W${pad(week)}`;
  }
  function atTime(dateStr, hhmm) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const [h, mi] = hhmm.split(":").map(Number);
    return new Date(y, m - 1, d, h, mi).getTime();
  }
  function prettyDay(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  }
  function mins(n) {
    n = Math.max(0, Math.round(n));
    if (n < 60) return `${n} min`;
    const h = Math.floor(n / 60), r = n % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  }
  function clock(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(s / 60)}:${pad(s % 60)}`;
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- storage ----------
  const store = {
    get(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  // ---------- loading ----------
  let plans = [];   // all dinners from this week and next
  let view = "cook";
  let dinner = null;
  let state = null;
  let timer = null;
  let wakeLock = null;

  async function fetchPlan(week) {
    try {
      const r = await fetch(`plans/${week}.json`, { cache: "no-cache" });
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; }
  }

  async function load() {
    const today = new Date();
    const weeks = [isoWeek(today), isoWeek(new Date(today.getTime() + 7 * 86400000))];
    if (params.get("week")) weeks.unshift(params.get("week"));
    const files = await Promise.all([...new Set(weeks)].map(fetchPlan));
    files.filter(Boolean).forEach((f) => (f.dinners || []).forEach((d) => plans.push({ ...d, week: f.week })));
    plans.sort((a, b) => a.date.localeCompare(b.date));
    pickDinner(params.get("date") || ymd(today));
    render();
    // tick every second while cooking, every 30 s otherwise (so taps on checkboxes are never lost)
    let ticks = 0;
    timer = setInterval(() => {
      ticks++;
      if (view !== "cook") return;
      if ((state && state.startedAt && !state.finishedAt) || ticks % 30 === 0) render();
    }, 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { render(); if (state && state.startedAt && !state.finishedAt) keepAwake(); } });
  }

  function pickDinner(dateStr) {
    dinner = plans.find((d) => d.date === dateStr) || plans.find((d) => d.date > dateStr) || null;
    state = dinner ? store.get(key(), blankState()) : null;
  }
  const key = () => `ss:${dinner.date}`;
  const blankState = () => ({ aheadDone: {}, startedAt: null, flow: null, cur: 0, starts: [], ends: [], finishedAt: null });
  const save = () => store.set(key(), state);

  // ---------- timeline ----------
  // Rule: a hands_off step runs alongside the next step.
  // The step after that waits until the hands_off step is finished.
  function flowFor(s) {
    if (s.flow) return s.flow;
    return dinner.steps.map((_, i) => i).filter((i) => !(dinner.steps[i].ahead && s.aheadDone[i]));
  }

  function project(s, now) {
    const flow = flowFor(s);
    const started = !!s.startedAt;
    const cur = started ? s.cur : 0;
    const out = [];
    let cursor = started ? s.startedAt : now;
    const gates = {}; // position -> earliest start
    for (let p = 0; p < flow.length; p++) {
      const step = dinner.steps[flow[p]];
      const dur = (Number(step.minutes) || 0) * MIN;
      let start, end, waitUntil = null;
      if (p < cur) {
        start = s.starts[p];
        end = step.hands_off ? start + dur : s.ends[p];
      } else if (p === cur && started) {
        start = s.starts[p];
        if (gates[p] && gates[p] > start) { waitUntil = gates[p]; start = gates[p]; }
        end = Math.max(start + dur, now);
      } else {
        start = Math.max(cursor, gates[p] || 0);
        if (p === cur) start = Math.max(start, now);
        end = start + dur;
      }
      if (step.hands_off) {
        // the next step starts right away, the one after waits for this to finish
        cursor = p < cur ? (s.starts[p + 1] ?? start) : start;
        gates[p + 2] = Math.max(gates[p + 2] || 0, start + dur);
      } else {
        cursor = end;
      }
      out.push({ i: flow[p], p, step, start, end, waitUntil });
    }
    const dinnerAt = out.reduce((m, x) => Math.max(m, x.end), cursor);
    return { flow, rows: out, dinnerAt };
  }

  // ---------- actions ----------
  function start() {
    const now = Date.now();
    state.flow = flowFor(state);
    state.startedAt = now;
    state.cur = 0;
    state.starts = [now];
    state.ends = [];
    save(); keepAwake(); render();
    window.scrollTo(0, 0);
  }
  function next() {
    const now = Date.now();
    state.ends[state.cur] = now;
    state.cur += 1;
    if (state.cur >= state.flow.length) { state.finishedAt = now; releaseAwake(); }
    else state.starts[state.cur] = now;
    save(); render();
  }
  function back() {
    if (state.finishedAt) { state.finishedAt = null; }
    else if (state.cur === 0) { reset(); return; }
    else { state.starts.length = state.cur; state.cur -= 1; }
    state.ends.length = state.cur;
    save(); render();
  }
  function reset() {
    if (!confirm("Start tonight over? Your ticks for do-ahead steps stay.")) return;
    const keep = state.aheadDone;
    state = blankState(); state.aheadDone = keep;
    save(); releaseAwake(); render();
  }
  function toggleAhead(i) {
    state.aheadDone[i] = !state.aheadDone[i];
    save(); render();
  }

  async function keepAwake() {
    try { if ("wakeLock" in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => (wakeLock = null)); } } catch {}
  }
  function releaseAwake() { try { wakeLock && wakeLock.release(); } catch {} wakeLock = null; }

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  // ---------- views ----------
  function render() {
    if (view === "shop") return renderShop();
    if (!dinner) return renderEmpty();
    if (state.finishedAt) return renderDone();
    if (state.startedAt) return renderCooking();
    return renderTonight();
  }

  function topBar(right) {
    return `<div class="top"><span class="day">${dinner ? esc(prettyDay(dinner.date)) : ""}</span>${right}</div>`;
  }
  const shopLink = () => {
    const n = shopItems().filter((x) => !x.got).length;
    return `<button class="linkbtn" data-act="shop">Shop${n ? ` (${n})` : ""}</button>`;
  };

  function renderEmpty() {
    app.innerHTML = `${topBar(shopLink())}
      <div class="card"><h1>No dinner planned</h1>
      <p class="muted">There is no plan file for this week yet. Ask Claude in the House project to write <b>plans/${esc(isoWeek(new Date()))}.json</b>.</p></div>`;
  }

  function renderTonight() {
    const now = Date.now();
    const isToday = dinner.date === ymd(new Date());
    const pr = project(state, now);
    const total = (pr.dinnerAt - now) / MIN;
    const target = atTime(dinner.date, TARGET_DINNER);
    const startBy = target - total * MIN;
    const ahead = dinner.steps.map((s, i) => ({ s, i })).filter((x) => x.s.ahead);
    const missing = (dinner.ingredients || []).filter((x) => x.have === false);
    const thawBy = atTime(dinner.date, "16:00");

    let eta = "";
    if (isToday) {
      eta = `<div class="eta">Start now, dinner around ${hm(pr.dinnerAt)}
        <small>${startBy > now ? `Start by ${hm(startBy)} to eat at ${TARGET_DINNER}.` : `Cooking takes about ${mins(total)}.`}</small></div>`;
    } else {
      eta = `<div class="eta">About ${mins(total)} of cooking<small>Start at ${hm(startBy)} to eat at ${TARGET_DINNER}.</small></div>`;
    }

    const thaw = dinner.thaw
      ? `<div class="card notice"><b>Thaw ${isToday && now > thawBy ? "now" : "by 16:00"}</b>${esc(dinner.thaw)}</div>`
      : `<div class="card notice ok"><b>Nothing to thaw tonight</b></div>`;

    const shop = missing.length
      ? `<div class="card notice"><b>Missing from the shop</b>${missing.map((m) => esc(m.item)).join(", ")}
          <div style="margin-top:10px"><button class="btn secondary" data-act="shop">Open shop list</button></div></div>`
      : `<div class="card notice ok"><b>You have everything</b></div>`;

    const aheadHtml = ahead.length ? `<div class="card"><h2>Do now, before you leave</h2>
        ${ahead.map(({ s, i }) => `<label class="check ${state.aheadDone[i] ? "done" : ""}">
          <input type="checkbox" data-ahead="${i}" ${state.aheadDone[i] ? "checked" : ""}>
          <span class="t">${esc(s.text)}${s.hands_off ? `<span class="tag">hands off</span>` : ""}</span>
          <span class="m">${mins(s.minutes)}</span></label>`).join("")}
        <p class="small muted" style="margin:8px 0 0">Anything you don't tick here moves into the cooking steps.</p></div>` : "";

    app.innerHTML = `${topBar(shopLink())}
      <div class="card dish">
        <h1>${esc(dinner.name)}</h1>
        ${dinner.who && dinner.who !== "both" ? `<p class="muted" style="margin:0 0 6px">For ${esc(dinner.who)}</p>` : ""}
        ${eta}
        ${isToday ? `<button class="btn" data-act="start">Start cooking</button>` : `<p class="muted">This is the next planned dinner.</p>`}
        ${dinner.source ? `<p class="small" style="margin:12px 0 0"><a href="${esc(dinner.source)}" target="_blank" rel="noopener">Open the recipe</a></p>` : ""}
      </div>
      ${thaw}
      ${shop}
      ${aheadHtml}
      <div class="card"><h2>All steps</h2><ul class="list">
        ${pr.rows.map((r) => `<li><span class="when">${mins(r.step.minutes)}</span><span>${esc(r.step.text)}${r.step.hands_off ? `<span class="tag">hands off</span>` : ""}</span></li>`).join("")}
      </ul></div>`;
  }

  function renderCooking() {
    const now = Date.now();
    const pr = project(state, now);
    const curRow = pr.rows[state.cur];
    const step = curRow.step;
    const dur = (Number(step.minutes) || 0) * MIN;
    const waiting = curRow.waitUntil && curRow.waitUntil > now;
    const elapsed = now - (waiting ? curRow.waitUntil : curRow.start);
    const left = dur - elapsed;

    // hands-off steps still running in the background
    const running = pr.rows.filter((r) => r.p < state.cur && r.step.hands_off && r.end > now);
    const upcoming = pr.rows.slice(state.cur + 1, state.cur + 3);
    const rest = pr.rows.slice(state.cur + 3);

    const blocker = waiting ? pr.rows.find((r) => r.p < state.cur && r.step.hands_off && r.end === curRow.waitUntil) : null;

    app.innerHTML = `${topBar(`<span class="muted small">Step ${state.cur + 1} of ${pr.rows.length}</span>`)}
      <div class="eta" style="margin-top:0">Dinner around ${hm(pr.dinnerAt)}</div>

      <div class="card now">
        <div class="label">Now${step.hands_off ? " · hands off" : ""}</div>
        <div class="step">${esc(step.text)}</div>
        <div class="timer">${waiting ? `Takes ${mins(step.minutes)} once you can start` : left >= 0 ? `${clock(left)} left of ${mins(step.minutes)}` : `${clock(-left)} over, no rush`}</div>
        ${waiting && blocker ? `<div class="wait">First wait for: ${esc(blocker.step.text)} (${clock(curRow.waitUntil - now)})</div>` : ""}
        ${step.hands_off ? `<div class="wait">Get it going, then tap below. It keeps running while you do the next step.</div>` : ""}
        <button class="btn" data-act="next">${state.cur === pr.rows.length - 1 ? "Done, time to eat" : step.hands_off ? "Started, next" : "Done, next"}</button>
      </div>

      ${running.map((r) => {
        const d = r.step.minutes * MIN, pct = Math.min(100, ((now - r.start) / d) * 100);
        return `<div class="card running"><h2 style="margin:0">Running alongside</h2>
          <div>${esc(r.step.text)}</div>
          <div class="small muted">${clock(r.end - now)} left, ready at ${hm(r.end)}</div>
          <div class="bar"><i style="width:${pct}%"></i></div></div>`;
      }).join("")}

      ${upcoming.length ? `<div class="card"><h2>Next</h2>
        ${upcoming.map((r) => `<div class="next"><div class="when">${hm(r.start)} · ${mins(r.step.minutes)}${r.step.hands_off ? `<span class="tag">hands off</span>` : ""}</div><div>${esc(r.step.text)}</div></div>`).join("")}
      </div>` : ""}

      ${rest.length ? `<div class="card"><h2>Later</h2><ul class="list">
        ${rest.map((r) => `<li><span class="when">${hm(r.start)}</span><span>${esc(r.step.text)}</span></li>`).join("")}
      </ul></div>` : ""}

      ${state.cur > 0 ? `<div class="card"><h2>Done</h2><ul class="list">
        ${pr.rows.slice(0, state.cur).map((r) => `<li class="past"><span class="when">${hm(r.start)}</span><span>${esc(r.step.text)}</span></li>`).join("")}
      </ul></div>` : ""}

      <div class="footer-actions">
        <button class="linkbtn" data-act="back">Undo last tap</button>
        <button class="linkbtn" data-act="reset">Start over</button>
      </div>`;
  }

  function renderDone() {
    app.innerHTML = `${topBar(shopLink())}
      <div class="card dish center" style="padding:32px 16px">
        <h1>Dinner is ready</h1>
        <p class="muted">Cooked in ${mins((state.finishedAt - state.startedAt) / MIN)}. Enjoy it. Kitchen clean by 20:30.</p>
        <button class="btn secondary" data-act="back">Oops, go back a step</button>
      </div>`;
  }

  // ---------- shop ----------
  const shopKey = () => `ss-shop:${plans[0] ? plans[0].week : "none"}`;
  function shopItems() {
    const got = store.get(shopKey(), {});
    const today = ymd(new Date());
    const items = [];
    plans.filter((d) => d.date >= today).forEach((d) => (d.ingredients || []).forEach((x) => {
      if (x.have === false) {
        const id = `${d.date}|${x.item}`;
        items.push({ id, item: x.item, amount: x.amount, dish: d.name, date: d.date, got: !!got[id] });
      }
    }));
    return items;
  }
  function shopText() {
    const items = shopItems().filter((x) => !x.got);
    return "Shopping list\n" + items.map((x) => `- ${x.item}${x.amount ? ` (${x.amount})` : ""}`).join("\n");
  }
  function renderShop() {
    const items = shopItems();
    const byDish = {};
    items.forEach((x) => (byDish[x.date + "|" + x.dish] ||= []).push(x));
    app.innerHTML = `<div class="top"><button class="linkbtn" data-act="cook">&larr; Tonight</button><span class="day">Shop</span></div>
      ${items.length ? Object.entries(byDish).map(([k, xs]) => `<div class="card"><h2>${esc(prettyDay(k.split("|")[0]).split(" ")[0])} · ${esc(k.split("|").slice(1).join("|"))}</h2>
        ${xs.map((x) => `<label class="check ${x.got ? "done" : ""}"><input type="checkbox" data-shop="${esc(x.id)}" ${x.got ? "checked" : ""}>
          <span class="t">${esc(x.item)}</span><span class="m">${esc(x.amount || "")}</span></label>`).join("")}
      </div>`).join("") : `<div class="card"><h1>Nothing to buy</h1><p class="muted">Everything for this week is in the house.</p></div>`}
      ${items.some((x) => !x.got) ? `<div class="row"><button class="btn" data-act="share">Send to Anna</button></div>
        <p class="small muted center">Sends the items you haven't ticked yet.</p>` : ""}`;
  }
  async function share() {
    const text = shopText();
    if (navigator.share) {
      try { await navigator.share({ title: "Shopping list", text }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text); toast("Copied. Paste it in WhatsApp."); }
    catch { prompt("Copy this list:", text); }
  }

  // ---------- events ----------
  app.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "start") start();
    else if (a === "next") next();
    else if (a === "back") back();
    else if (a === "reset") reset();
    else if (a === "shop") { view = "shop"; render(); window.scrollTo(0, 0); }
    else if (a === "cook") { view = "cook"; render(); window.scrollTo(0, 0); }
    else if (a === "share") share();
  });
  app.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.ahead !== undefined) toggleAhead(Number(t.dataset.ahead));
    if (t.dataset.shop !== undefined) {
      const got = store.get(shopKey(), {});
      got[t.dataset.shop] = t.checked;
      store.set(shopKey(), got);
      render();
    }
  });

  load();
})();
