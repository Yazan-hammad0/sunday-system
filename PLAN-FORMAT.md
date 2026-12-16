# Plan file format (for Claude in the House project)

The app reads one file per week: `plans/YYYY-Www.json`, using the ISO week number
(Monday to Sunday). Example: `plans/2026-W52.json` covers 21 to 27 December 2026.
The app loads this week's file and next week's file, so Sunday planning for the coming week shows up right away.

The file is public (GitHub Pages). Put only meal plans in it, nothing private.

```json
{
  "week": "2026-W52",
  "dinners": [
    {
      "date": "2026-12-21",
      "name": "Coconut broth bowl with crispy tofu",
      "who": "both",
      "source": "https://example.com/recipe",
      "thaw": "Beef mince, move to the fridge in the morning",
      "ingredients": [
        {"item": "firm tofu", "amount": "400 g", "have": true},
        {"item": "pak choi", "amount": "2 heads", "have": false}
      ],
      "steps": [
        {"text": "Press the tofu", "minutes": 30, "ahead": true, "hands_off": true},
        {"text": "Soften shallots, ginger and garlic", "minutes": 5}
      ]
    }
  ]
}
```

## Fields

| Field | Required | Meaning |
|---|---|---|
| `date` | yes | `YYYY-MM-DD`. One dinner per date. |
| `name` | yes | Dish name, sentence case. |
| `who` | no | `both`, `Yazan` or `Anna`. Shown only when it is not `both`. |
| `source` | no | Recipe link. |
| `thaw` | no | What to take out of the freezer, or `null`. Shown as "Thaw by 16:00". |
| `ingredients[].item` | yes | Ingredient name. |
| `ingredients[].amount` | no | Free text, for example `400 g`. |
| `ingredients[].have` | yes | `false` puts it on the shop list. |
| `steps[].text` | yes | One action, plain English. |
| `steps[].minutes` | yes | How long it takes. No clock times. |
| `steps[].ahead` | no | `true` if it can be done earlier (before the gym, the night before). |
| `steps[].hands_off` | no | `true` for oven, simmering, pressing, marinating. |

## How the timeline is calculated

- Steps run in the order they are listed.
- A `hands_off` step runs alongside the **next** step. The step after that waits until the hands-off step is finished.
  So list it like this: start the simmer (hands off), then the thing you do while it simmers, then the thing that needs the simmer to be done.
- `ahead` steps are listed first under "Do now, before you leave". If they are not ticked off before Start, they join the cooking steps in their normal place.
- Text rules: sentence case, no em dashes.
