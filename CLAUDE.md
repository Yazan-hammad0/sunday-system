# Working on Sunday System (Dinner)

Read README.md first for the file map.

## What it is
A kitchen companion for two people on weeknights: open it at any point in the evening and see what to do right now. The rhythm it is built around: 16:00 decide and thaw, 17:00 start prep, 18:00 eat, 20:30 kitchen clean. Some days work against that (gym, office until late), so the app bends: the dinner time is picked per night, steps have durations not clock times, and do-ahead steps can be done earlier.

## Rules
- Small changes only: one problem, one fix, shipped the same day. No frameworks, no build tools, no npm dependencies shipped to the browser.
- Every change to the app ends with `python3 release.py "<one line for users>"`, then commit and push. Without it, installed apps never update. A new plan file alone needs no release.
- A new file in `js/` goes in three places: a `<script>` in index.html, the `SHELL` list in sw.js, the `files` list in release.py. `node tools/check.js` fails if one is missing.
- Test before pushing. `node tools/check.js` first. Then serve the folder (`python3 -m http.server 8765`) and run `node tools/walk.js http://127.0.0.1:8765/ <shots folder>` (Playwright; it fakes the clock, the Supabase functions and two phones). Zero problems, and look at the screenshots of what you changed.
- Plans are data, not code. Claude in the House project writes `plans/YYYY-Www.json` in the format of docs/PLAN-FORMAT.md. Never invent dishes in code. Run `node tools/check.js` after adding a plan.
- All data goes through `js/store.js`. Screens never touch localStorage, fetch or Backend.
- Shared state is merged leaf by leaf, newest `t` wins (see the top of js/store.js). Any new shared value must be a leaf with `t`, never a counter or a "move one on". Cooking progress is "step N is done", so a double tap on two phones counts once.
- The home-screen app uses a screen-tall shell (`html.shell` in css/app.css and js/shell.js): content scrolls inside `<main>`. Use `App.scrollTop0()`, never `window.scrollTo`.
- Look: warm paper, ink and one terracotta pop (`--pop`). Fonts Familjen Grotesk (headings, big numbers) and Atkinson Hyperlegible Next (reading), from `fonts/`, never an outside font service. Weights 600 headings, 500 labels, 400 body, nothing above 700. Sentence case, no all-caps labels, no middle dots between facts. One main action per screen (`.btn.pop`). 44 px tap targets.
- Copy: plain English, short, warm, like a calm friend in the kitchen. Never nag or blame ("no stress", "that is fine"). No em dashes. No calories, no breakfast or lunch, no weekly grid.
- This repo is public. Meal plans are fine in it. Never put personal details, the kitchen code or a secret key in it. `notes.md` stays out of git. The page keeps `<meta name="robots" content="noindex">`.
- Commits use the GitHub noreply address (`git config user.email`), or GitHub refuses the push.
