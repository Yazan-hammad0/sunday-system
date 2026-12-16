/* Talks to the sharing backend (Supabase) with plain fetch, no library. Only js/store.js calls this file.
   Backend.on is false until js/config.js is filled in; then nothing here runs and ticks stay on the phone.
   There are no accounts: a kitchen is one row, found by a long random code that only lives in the kitchen link.
   The two database functions it calls are in docs/BACKEND.md. */
var Backend = (function () {
  var cfg = window.SUNDAY_CONFIG || {};
  var base = String(cfg.supabaseUrl || "").replace(/\/+$/, "");
  var key = cfg.supabaseKey || "";
  var on = /^https:\/\//.test(base) && key.length > 20;

  function rpc(name, body) {
    return fetch(base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { "apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) {}
        if (!r.ok) { var err = new Error((data && (data.message || data.error)) || ("HTTP " + r.status)); err.status = r.status; throw err; }
        return data;
      });
    });
  }

  /* the whole shared document of one kitchen, or null when it does not exist yet */
  function load(code) { return rpc("sunday_get", { p_code: code }); }
  function save(code, data) { return rpc("sunday_put", { p_code: code, p_data: data }); }

  return { on: on, load: load, save: save };
})();
