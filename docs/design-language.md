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
navigation. The destinations stay in the top bar, or in the bottom bar on a narrow screen. The local owner
gets a fifth destination, **Tu CFO**. The household entrance does not show it.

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

## Page moulds

Every screen is one of five moulds. A mould fixes the order of the page, not its copy: name the
mould in the page's first comment when you add one, and let the rules in the next section judge it.

- **Board.** A dashboard of several small answers. Its first screen holds the one headline and its
  main figure, then at most three cards of what needs a decision, each with one action, then the
  overview figures. Existing: the household board (`/tablero`), with «Tu semana» as its detail. When a level
  or a matter's preview awaits confirmation, only its save button is filled. Otherwise, while the guided start is
  unfinished, its next step holds the filled button. The matters and guided steps remain available.
- **Cards.** The phone's entry, «Tus tarjetas» (`scripts/lib/app-local/pantallas/tarjetas.mjs`). One card per matter the
  judges raise, uncapped, in two lanes under a two-button switch that shows each count: «Te esperan» (dated or blocking:
  due dates first, then notices) and «Ratos libres» (no date: uncategorized expenses, which add the household's two
  marks, and older missing statements; «Saltar» sends a card to the end; it shows twelve cards at a time and opens with the
  strip «Hoy llevas N de M»: a bar of what the person resolved today out of that plus every card left, today's answers
  under it, and a closing line once the lane is empty). A card holds, top to bottom, its state and its
  judge, the title, the figure with its source, whom it waits for («Espera a <name>» or «Cuenta del hogar») and its
  actions with the one filled button last. One card shows at a time with «1 de N» and previous/next links, or a list,
  where only the first card that asks for something keeps its filled button and the others draw theirs with a border; a
  save waiting on a card or the reply to the person's message takes the fill instead. The message box's «Enviar» is
  tinted and its clip's «Subir el PDF» has a border: neither is filled. A shared book's page follows the same rule. «Hechas» keeps what was resolved, who did it and «Deshacer» where the act allows. The read role sees the same cards
  with no buttons. Every other page opens with «← Tus tarjetas» instead of a bottom bar.
- **Act form.** One action the person takes now, such as recording a payment or a purchase. Its first
  screen holds the form's fields and the one filled button that does the act. The choice of the
  amount, the date and the account comes before any explanation. Existing: «Ya lo pagué», «Anotar un
  gasto», «Corregir un mes».
- **List.** Rows of the same kind, each with a date or a name, an amount and at most one button. Its
  first screen holds the first rows and the filter that changes them. Existing: the account and card
  list in «Tu registro», the history.
- **Guided step.** One task split into numbered steps, one step on screen at a time. Its first screen
  names the step, says what it needs, and offers the one action that moves on. Existing: the guided start
  («Tu tablero se arma con tres cosas», `scripts/lib/app-local/pantallas/inicio.mjs`) on the board and on «Tu registro»
  with an empty ledger (`app-vacio.html`, `primer-uso-registro.html`), the confirmation of a figure.

Every mould shares the top bar with its section marked, or declared as none (see the page rules), the title as the
only `h1`, and one filled button.

## First screen

The first 800 px at 1100 wide and the first 844 px at 390 wide show the page's main figure or the main
act. The main figure is the one value the page exists to show (the headline of the board, the balance
of the account, the amount of the payment). The main act is the one filled button of an act form or
a guided step. A page with neither (an empty list, say) shows its empty-state sentence and the one
action that fills it inside those pixels.

The harness measures it (`primeraPantalla.cabeLaFigura` in `measures.json`): it takes the top of the
first figure or of the first filled button and asks whether it sits above the fold. The measure is a
proxy: a picture judges whether the figure is the right one. A page that fails the measure is listed
in the report, not silently changed.

## Page rules

Each rule is a test over the HTML of a rendered synthetic page, with no browser. The fast gate runs them
on the first-run pages and one full household's board, «Tus tarjetas» and «Tus hogares»
(`scripts/lib/arnes-visual.test.mjs`); the harness runs them on the whole export (`tests/herramientas/arnes-visual.mjs`
writes `rules.json`).

- One `h1` per page.
- At most one filled button per page: a button or link that is `k-boton is-filled`, or whose background the page's
  own CSS paints with the solid accent at rest, through whichever selector wins the cascade
  (`tests/herramientas/css-cascade.mjs`). `.tj-enviar`, `.registro button.pap-primero` and `.esc-zona button[type=submit]`
  count; so does an `is-preview` while the page has no other filled button. A fill that a later rule turns off, or that
  shows only on hover or focus, does not.
- A page with the top bar marks one destination with `aria-current="page"`. A page that belongs to none of them (a
  refusal, «Los montos están ocultos», «Tus tarjetas» and «Tus hogares») says so with `data-sin-destino` on the bar.
- No raw ISO date (`2026-10-05`), no snake_case id (`gasto_fijo`) and no internal reference (`FIC-48`,
  `recibo 0306`) in the visible text. The phrases are the closed list `PALABRAS_QUE_NO_LLEGAN` in
  `scripts/lib/lenguaje-claro.mjs`; a file name such as `2026-03.pdf` is not a date.
- Chart text declares a token of the type scale (`var(--t-xs)` and so on). The static rule cannot see
  the scaling of an SVG, so the harness measures the rendered size of each chart label in `measures.json`
  (`svgPx`) and lists the sizes that fall outside the scale.
- No literal colour (`#rgb`, `#rrggbb`, `rgb()`, `hsl()`) in production code under `scripts/`, except in
  `scripts/lib/pagina-local.mjs`, which holds the shared tokens. This one reads the code, not the HTML.

### Accessibility (WCAG 2.2 AA)

The HTML rules, in `arnes-reglas.mjs` and the fast gate (rule ids start with `a11y-`):

- `<html lang="es">` on every page.
- No heading skips a level (`h1` → `h3`). A `panel()` without an anchor is an `h2`; inside a `franja()` it drops to `h3`.
- Every button, link, summary and field has an accessible name (text, `aria-label`, `aria-labelledby` or a `<label>`).
- A message that reports what an action did (`.acuse`, `.reg-malo`, `.pap-aviso`, `.cont-aviso`) is `role="status"` or
  `role="alert"`; an element a script writes into is `aria-live`.
- A field with an error is `aria-invalid="true"` and `aria-describedby` points to its message (`.reg-error`, `.esc-error`,
  which carry the id). A message about something with no field says so with `data-sin-campo`.
- Motion (`animation`, `transition`, `@keyframes`, `@view-transition`, smooth scrolling) sits inside
  `@media (prefers-reduced-motion:no-preference)`.

The rules that need a browser run in the harness, which reads Chrome's accessibility tree
(`Accessibility.getFullAXTree`) and writes `rules-rendered.json` against `CLOSED_LIST_RENDERED`: a control, link or image
with no name, a skipped heading level, a target under 24 × 24 px with no room around it (2.5.8), and any animation still
running with `prefers-reduced-motion: reduce` emulated (the mark of the Tu CFO tab included).

**The closed lists only shrink.** `CLOSED_LIST_PAGES` and `CLOSED_LIST_RENDERED` in `tests/herramientas/arnes-reglas.mjs` name, page by page,
the rules a page breaks today; `CLOSED_LIST_COLORS` names, file by file, the literal colours it has today.
A new break is red at once. An entry whose rule now passes, whose page is no longer exported, or whose file
dropped its colours is also red until it is removed, so the lists can only get shorter. Adding an entry to
make a new page or file pass is not a fix: correct it, or leave it red and say so.

## Check a change

Run `node --test scripts/lib/design-language.test.mjs scripts/lib/identidad-app.test.mjs` and both
batches in `CONTRIBUTING.md`. Run `node tests/herramientas/arnes-visual.mjs`: it exports both synthetic sets to a folder under the
system temp, photographs each page at 1100 and 390 px in light and dark, writes `measures.json`, `rules.json`
and contact sheets (`sheets/`), and exits 1 if a rule breaks outside the closed list. The two exporters
(`node tests/herramientas/app-local-sintetica.mjs <dir>` and `node tests/herramientas/tablero-hogar-sintetico.mjs <dir>`)
stay available for one folder at a time. Use separate empty output
directories. The harness photographs 1100 and 390 px; check 820 px by hand in both themes, and do not expect a
check to fail on a height limit: `measures.json` reports the heights, and no rule reads them. Check the labels inside SVG charts, the
longest tab group, keyboard focus, missing data and long values. Wide tables may scroll inside
their wrapper, never the page. Open disclosures and check each independent target, not a page
average: the clickable height must be at least 44 px. Count an associated label for a checkbox or
radio. Check the actual field borders in both themes, not just the palette entries. Do not use a personal ledger or a real statement for screenshots.

## CFO conversation

The mark is two soft eyes inside four wavy orbits, in the theme accent, not a second brand. It
draws Bohr's atom with de Broglie's waves: the orbit of level n has a radius that grows as n²,
carries n whole wavelengths, takes a time that grows as n³ for a turn, in the sense opposite to
its neighbours, and fades as 1/n². At rest the orbits turn and the eyes blink and look around. As
a person writes, the orbits stop and draw in and the eyes turn down to the question. While the CFO
works, each orbit moves on one wavelength a second and the gaze sweeps from side to side. The
status names lookups recorded in the advisor log. When the complete answer arrives, the mark
returns to rest. With reduced motion it stays still; the same status appears in words. Refreshing
the page never submits a question.

`app-local/pantallas/cfo-mark.mjs` holds the equations. Only `transform` and `opacity` move, each
on a layer of its own, which a browser can animate without the page's main thread.

The destination's icon in both navigation bars is the mark's inner orbit and its two eyes, drawn
from the same equations at the size and line of the other destination icons. It stands still on
every page. When a pointer rests on the destination or the keyboard reaches it, the wave moves on
one wavelength, in the sense the mark's inner orbit turns, and the eyes blink once; a whole
wavelength lays the wave on its own drawing, so the step ends as it began. With reduced motion it
stays still.
