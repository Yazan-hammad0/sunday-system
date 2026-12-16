# Dinner (Sunday System)

Tonight's dinner, step by step. Open it at any point in the evening and it tells you what to do right now.

**Live:** https://yazan-hammad0.github.io/sunday-system/

- **Tonight:** the dish, when to start to eat on time, what to thaw, what is still to buy, and the steps you can do before you leave.
- **Cooking:** one big "now" step with a timer, the next two small, the rest as a list. "Done, next step" moves the whole timeline. Hands-off steps (simmering, oven) run alongside and chime when ready. The top says when dinner will be on the table, and whether you are ahead or behind.
- **Shop list:** the week's missing items, tickable, and one button to send the rest to WhatsApp.
- **Live sharing:** two phones in one "kitchen" see each other's ticks and cooking progress within seconds (see docs/BACKEND.md).
- Installable to the home screen, works offline, light and dark.

## Files

| Path | What it is |
|---|---|
| `index.html` | The page. Loads the scripts in order |
| `css/app.css` | All styles. Home-screen shell near the end, motion last |
| `js/config.js` | Supabase address and public key. Empty: no sharing |
| `js/backend.js` | The two Supabase calls, plain fetch |
| `js/store.js` | The only door to data: plans, the shared document, merging, syncing |
| `js/app.js` | Screens (Tonight, cooking, Shop, Me), the timeline, actions |
| `js/shell.js` | Home-screen layout, service worker, update card. `release.py` stamps the version here |
| `sw.js` | Offline cache. Plans and the page are network first |
| `plans/` | One plan per ISO week, written by Claude in the House project. Format: docs/PLAN-FORMAT.md |
| `tools/check.js` | Fast checks: plans, dashes, service worker list, secrets |
| `tools/walk.js` | Playwright walk of a whole evening on two phones |
| `release.py` | Stamps a new version so installed apps update |

## Change something

See CLAUDE.md for the rules. In short: change, `node tools/check.js`, walk, `python3 release.py "what is new"`, commit, push.
