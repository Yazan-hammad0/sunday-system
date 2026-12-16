/* Live sharing between phones. Leave both values empty and every phone keeps its own ticks.
   Filled in (see docs/BACKEND.md), ticks and cooking progress are shared live between the phones that have the kitchen link.
   The key that goes here is Supabase's public "anon" or "publishable" key. It is meant to be public; the database rules protect the data.
   Never put the service_role key or a sb_secret_ key here. */
window.SUNDAY_CONFIG = {
  supabaseUrl: "",
  supabaseKey: ""
};
