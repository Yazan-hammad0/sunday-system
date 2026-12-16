# Sunday System app

## Status
- 16 Dec 2026: cook-flow page built and tested at phone size (tonight view, do-ahead list, start, done/next, hands-off steps running alongside, shop list with send to Anna).
- Live: https://yazan-hammad0.github.io/sunday-system/ (repo Yazan-hammad0/sunday-system, public).
- Commits use the GitHub noreply email (push of private email is blocked).

## Decisions
- Plain HTML, CSS and JavaScript. No build step, no frameworks.
- One plan file per week in plans/, named by ISO week (2026-W51.json). App loads this week and next week.
- Format spec for the House project Claude: PLAN-FORMAT.md.
- hands_off step runs alongside the next step; the step after that waits for it.
- Progress and shop ticks live in each phone's localStorage (not shared between phones).
- Sample plan dated 16 Dec (W51) so it shows as tonight. Thaw is null in the sample.
- Hosting: GitHub Pages (public link, meal plans only).

## Open items
- Give PLAN-FORMAT.md to the House project Claude. Decide how it gets plan files into the repo.

## Next step
- Wait for Yazan's feedback from a real evening before building more.
