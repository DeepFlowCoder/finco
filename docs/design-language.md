# finco design language

The local app and the compact dashboard share a palette, type scale and HTML helpers. A screen
chooses the facts and the order in which to show them. The helpers do not read the ledger, decide
whether a figure is trustworthy or promote a missing value to zero.

## Type and layout

`SCALE`, `TOKENS_DE_COLOR` and `declararTokens` in `scripts/lib/pagina-local.mjs` are the source of
truth. The local frame (`app-local/pantallas/marco.mjs`) and phone pages declare the tokens on
`:root`; the dashboard also declares them on `.tablero`. Both themes follow the system setting.
The standalone form does not import the app theme.

| Role | Tokens | At the default text size |
| --- | --- | --- |
| Caption, control, body | `--t-xs`, `--t-sm`, `--t-md` | 13, 14, 15 px |
| Section, figure, main figure | `--t-lg`, `--t-xl`, `--t-2xl` | 18, 24, 40 px |
| Space | `--sp-1` through `--sp-7` | 4, 8, 12, 16, 24, 32, 48 px |
| Corners | `--r-1`, `--r-2`, `--r-3` | 6 px tag, 10 px control, 14 px panel |
| Control | `--ctl` | At least 44 px high |

A screen title uses the display face at 26 px, weight 600. Keep form inputs at 16 px to avoid
zoom on focus and compact dashboard row figures at least that large. Use the reading face
(`--t-cifra` aliases `--t-cuerpo`), weight 600 and tabular digits for amounts and dates. Align
numeric columns to the right. The main figure uses `--t-display`; code, file names, paste fields
and pairing codes can use `--t-mono`. All three stacks are local system fonts.

Use surface and line, not a shadow, to separate a panel. Give the primary action the only solid
accent fill (`k-boton is-filled`); other actions have a border, a tint or text alone. In a two-step
form `k-boton is-preview` takes that fill only until there is a commit action. A view selector is not the main
navigation. The four destinations stay in the top bar, or in the bottom bar on a narrow screen.

## Shared parts

Import the helpers from `pagina-local.mjs`. `pagina()` includes `CSS_KIT`. The helpers below take
plain text, not pre-escaped HTML. Keep screen copy in Spanish.

- `tabs(label, links, options)` renders served links in order. A link has `text`, `href`, an optional
  `count` (zero is visible) and a `current` flag. Use the default `aria-current="page"` for pages
  and `{ current: "true" }` for a choice such as the adjustment level. Use only local routes.
- `figure({ label, value, basis, stamp, big })` pairs a formatted value with its basis. Use `stamp`
  for provenance, for example “calculado”, and reserve `big` for the primary value. When the model
  withholds a figure, show the reason instead. Never pass raw cents or substitute a guess.
- `ruler({ value, label, marks, here, tone })` takes percentages, not money. Each mark has `at` and
  `text`; `here` names the current point. Keep names short and marks separated. Provide the whole
  comparison in `label` for screen readers. Non-finite or missing values draw no ruler; a missing
  mark draws no tick. A measured zero still draws the empty track. When a finite value
  exceeds the limit, the fill stops at the end. State the actual excess in text. Never draw a proportion with hidden amounts.
- `chip(text, state)` pairs a word with a sign: check (`ok`), triangle (`warn`), cross (`bad`) or
  information (neutral). A state is not a spending category. Keep `COLOR_DE_CUBETA` and the legend
  for categories, without a traffic light for each one.
- `bloqueHueco` in `marco.mjs` keeps the sign and state together inside the dashed `ojo` border.
  Let a long explanation wrap. Use `plural(count, singular, plural)` for words and agreements,
  including adjectives. Only one takes the singular.

The original 15 colours are unchanged. For text use the `-texto` inks on the corresponding soft
grounds, `--t-tinta` on `--t-hundido`, and `--t-sobre-acento` on solid accent. Reserve
`--t-linea-fuerte` for control edges and `--t-pista` for an empty track. The contrast test checks
both themes: 4.5:1 for text and 3:1 for control boundaries and marks.

## Reading the three overview screens

- **Tablero del hogar:** read the daily headline and amount before the pay-period comparison.
  The track scales to the larger of spending and cap, so an overshoot does not hide the cap.
  Name both endpoints and keep the judgement visible when the ruler is folded. Report an overshoot
  in words even if both amounts round to the same peso. Below the cap, the gap is not spending permission.
  Keep the source and basis beside the three supporting figures; preserve payment precision in the agenda.
- **Tu gasto:** keep period tabs and filters together. Put the partial-period warning before amounts.
  The pace ruler compares observed spending with the same-period average; the projection is conditional,
  not a forecast. Category bars share one scale, use bucket colours and express differences in words.
  Only the existing trend selector uses local JavaScript: select a category to isolate it and select
  it again to restore all series. The overview controls and rulers do not need a script.
- **Tu registro:** show the model's next step beside progress. The table has one row per account and
  three signed statuses; optional and unread are not pending. Open the account name for supporting
  detail, history and alternate actions. Only an actionable account offers a continuation.

## Check a change

Run `node --test scripts/lib/design-language.test.mjs scripts/lib/identidad-app.test.mjs` and both
batches in `CONTRIBUTING.md`. Export synthetic pages with `node tests/herramientas/app-local-sintetica.mjs <dir>`
and `node tests/herramientas/tablero-hogar-sintetico.mjs <other-dir>`. Use separate empty output
directories. Check both themes at 1100, 820 and 360 px. Check the labels inside SVG charts, the
longest tab group, keyboard focus, missing data and long values. Wide tables may scroll inside
their wrapper, never the page. Open disclosures and check each independent target, not a page
average: the clickable height must be at least 44 px. Count an associated label for a checkbox or
radio. Check the actual field borders in both themes, not just the palette entries. Do not use a personal ledger or a real statement for screenshots.
