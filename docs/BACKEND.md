# Live sharing (Supabase)

GitHub Pages only serves files. It cannot hold ticks that two phones share. So the app uses one small table in Supabase, the same service Klaar and ICON Green use.

There are no accounts. A "kitchen" is one row in the table, found by a long random code. The code only lives in the kitchen link (`.../sunday-system/#k=<code>`) and on the phones that opened it. It is never in this repo.

Without this setup the app works exactly the same, with ticks on each phone only.

| File | What it does |
|---|---|
| `js/config.js` | The project address and public key. Empty means sharing is hidden |
| `js/backend.js` | Calls the two database functions with plain `fetch`, no library |
| `js/store.js` | Keeps everything on the phone first, then merges with the shared copy every 5 seconds while the app is open |

## How syncing works

- Every tick, the dinner time, the do-ahead list, "Done, next step", undo and "Start over" are saved on the phone first (`sundayDocV1` in localStorage).
- With a kitchen, the phone reads the shared copy every 5 seconds while the app is on screen, and right after every tap. It merges the two and writes the result back.
- A merge never wipes anything out. Every single tick carries the moment it changed, and the newer one wins, item by item. Two people ticking different things at the same time both keep their tick.
- "Done, next step" is saved as "step 3 is done", not "move one step on". So if both phones tap it at the same moment, it still only moves one step.
- Offline or Supabase asleep: the phone keeps working on its own copy and catches up later.

## Set it up (about 10 minutes)

### 1. Pick the project

Supabase's free plan allows two active projects, and you already have `klaar` and `icon-green`.

1. Go to https://supabase.com/dashboard and sign in.
2. Click **New project**. Name it `sunday-system`, region **West EU (Ireland)** or **Central EU (Frankfurt)**, click **Generate a password** (you will never need it), and click **Create new project**.
3. If Supabase says you have reached the limit of free projects: cancel, and open your **klaar** project instead. The table below has its own `sunday_` name and does not touch anything of Klaar.

### 2. Create the table and the two functions

1. In the left menu click **SQL Editor**, then **New query** (or the **+**).
2. Paste all of this and click **Run** (bottom right). It should say "Success. No rows returned".

```sql
-- one row per kitchen: everything the phones share, as one JSON document
create table if not exists public.sunday_kitchen (
  code text primary key check (code ~ '^[a-f0-9]{24,64}$'),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint sunday_kitchen_size check (pg_column_size(data) < 300000)
);

-- nobody reads or writes the table directly, not even with the public key
alter table public.sunday_kitchen enable row level security;
revoke all on table public.sunday_kitchen from anon, authenticated;

-- the app can only fetch or save the one kitchen whose code it already knows
create or replace function public.sunday_get(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select data from public.sunday_kitchen where code = p_code;
$$;

create or replace function public.sunday_put(p_code text, p_data jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.sunday_kitchen (code, data, updated_at)
  values (p_code, p_data, now())
  on conflict (code) do update set data = excluded.data, updated_at = now();
$$;

revoke all on function public.sunday_get(text) from public;
revoke all on function public.sunday_put(text, jsonb) from public;
grant execute on function public.sunday_get(text) to anon;
grant execute on function public.sunday_put(text, jsonb) to anon;
```

3. Check: in the left menu click **Table Editor**. You should see `sunday_kitchen` with a small "RLS enabled" label (no red "Unrestricted" label).

### 3. Copy the two values

1. Left menu: **Project Settings** (the gear at the bottom), then **API Keys**.
2. Copy the **Publishable key** (starts with `sb_publishable_`). If you only see a **Legacy API keys** tab, copy the **anon public** key there (a long text starting with `eyJ`).
3. Copy the **Project URL** from **Project Settings**, **Data API** (or the **Connect** button at the top). It looks like `https://abcdefghijkl.supabase.co`.
4. Send both to Claude. Or paste them yourself into `js/config.js`:

   ```js
   window.SUNDAY_CONFIG = {
     supabaseUrl: "https://abcdefghijkl.supabase.co",
     supabaseKey: "sb_publishable_..."
   };
   ```

The publishable (anon) key is meant to be public: the rules from step 2 protect the data. **Never** put the `service_role` key or an `sb_secret_` key anywhere in this repo. The repo is public. `node tools/check.js` fails if one shows up in `js/config.js`.

### 4. Release

```bash
python3 release.py "Ticks and cooking progress now show up live on both phones"
```

Then commit and push.

### 5. Make the kitchen

Do this inside the app on the home screen, not in Safari: on iPhone the home-screen app keeps its own storage, apart from Safari and from WhatsApp's browser.

1. On your phone, open the app from the home screen, tap the round button top right (your initial), then **Make a shared kitchen**. Send the link to Anna (WhatsApp is fine).
2. Anna adds the app to her home screen first, opens it from there, taps the round button top right, and pastes the link under **Join a kitchen**.
3. Tick something on one phone. Within about 5 seconds it shows on the other, with the name of who ticked it.

## What is stored

| Where | What |
|---|---|
| `sunday_kitchen` | The kitchen code, and the shared document: per day the dinner time, do-ahead ticks and cooking progress; the shop ticks. Each tick carries the first name typed on the phone that made it. Days older than three weeks are dropped |

Nothing else: no emails, no passwords, no accounts.

## Free plan

The free plan pauses a project after a week with no requests. Using the app keeps it awake. If it is ever paused, open the project in the dashboard and click **Restore**. Nothing is lost meanwhile, because every phone keeps its own copy.

## Turning it off

Empty the two values in `js/config.js`, run `release.py`, push. The app goes back to ticks on each phone.
