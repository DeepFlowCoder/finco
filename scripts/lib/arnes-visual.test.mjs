// arnes-visual.test — the page rules, judged over the HTML of the synthetic pages rendered in process (no
// browser, no child process). Intent: the FINC-48 part 1 request, "rules over the exported HTML in the fast tanda,
// with a closed list that only shrinks": one h1 per page, one filled button, a marked destination,
// no raw date, snake_case id or internal reference in the visible text, chart text in the type scale.
// The full export (about 250 pages) is judged by tests/herramientas/arnes-visual.mjs and, in the slow tanda,
// by lenguaje-claro.test.mjs; this file runs the first-run pages, the household board and its phone entry «Tus tarjetas»
// with «Tus hogares», which the fast gate can afford.
//
// Fixture: a synthetic household, the same fixtures the exporters use (tests/fixtures/tablero-hogar).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { caraEnLaMac } from "./app-local/pantallas/quien.mjs";
import { checkPage, compareWithClosedList, CLOSED_LIST_PAGES, countH1, countFilledButtons, barWithoutDestination, sizesOffScale, colorFaults, countLiteralColors, CLOSED_LIST_COLORS, languageFaults, headingSkips, motionOutsideReducedMotion, controlsWithoutName, messagesOutsideLiveRegion, fieldErrorFaults, judgeAxTree, judgeRendered } from "../../tests/herramientas/arnes-reglas.mjs";
import { MARK_CSS, mark } from "./app-local/pantallas/cfo-mark.mjs";
import { franja, panel } from "./pagina-local.mjs";
import { juzgarPagina } from "./lenguaje-claro.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Renderiza, en proceso, las páginas que la puerta rápida puede pagar; sus nombres son los del exportador. */
async function syntheticPages() {
  const dir = mkdtempSync(join(tmpdir(), "arnes-visual-"));
  try {
    const de = async (variante, rutas) => {
      const db = join(dir, `${variante}.sqlite`);
      await sembrarHogar(db, { raiz: RAIZ, variante });
      const ctx = {
        rutas: { db, local: join(dir, `${variante}-local.json`), store: join(dir, `${variante}-recl.json`), sesion: join(dir, `${variante}-ses.json`), taxonomia: join(RAIZ, "taxonomy.json"), aplicado: join(dir, `${variante}-aplicado.json`), etiquetas: join(dir, `${variante}-etiquetas.json`) },
        raiz: dir, bitacora: join(dir, `${variante}-asesor`), hoy: HOY, apagar() {},
      };
      return rutas.map(([nombre, direccion]) => {
        const [ruta, q = ""] = direccion.split("?");
        return [nombre, manejar({ metodo: "GET", ruta, consulta: Object.fromEntries(new URLSearchParams(q)), ctx }).cuerpo];
      });
    };
    const vacio = await de("vacio", [["primer-uso-registro.html", RUTAS.registro], ["app-vacio.html", RUTAS.tablero]]);
    const completo = await de("completo", [["app-completo.html", RUTAS.tablero], ["tarjetas.html", RUTAS.tarjetas], ["tarjetas-lista.html", `${RUTAS.tarjetas}?vista=lista`], ["hogares.html", RUTAS.hogares]]);
    return new Map([...vacio, ...completo]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("every first-run and full-household page meets the rules, except what its closed-list entry names (checked both ways)", async () => {
  const pages = await syntheticPages();
  for (const [nombre, html] of pages) {
    const { uncovered, stale } = compareWithClosedList(nombre, checkPage(html), CLOSED_LIST_PAGES);
    assert.deepEqual(uncovered, [], `${nombre}: a broken rule outside the closed list`);
    assert.deepEqual(stale, [], `${nombre}: the closed list still names it, but the rule passes now; remove it`);
  }
});

test("«Tu registro» with an empty ledger shows its welcome and one title", async () => {
  const html = (await syntheticPages()).get("primer-uso-registro.html");
  assert.equal(countH1(html), 1);
  assert.match(html, /data-inicio="registro"/);
});

test("a page with two h1 titles breaks the title rule", () => {
  const html = "<main><h1>Tu gasto</h1><p>Mayo</p><h1>Tu semana</h1></main>";
  assert.equal(countH1(html), 2);
  assert.ok(checkPage(html).some((h) => h.rule === "h1-unico"));
});

test("two filled buttons on one page break the main-action rule", () => {
  const html = '<main><h1>Ya lo pagué</h1><button class="k-boton is-filled" type="submit">Pagué el total</button><button class="k-boton is-filled" type="submit">El mínimo</button></main>';
  assert.equal(countFilledButtons(html), 2);
  assert.ok(checkPage(html).some((h) => h.rule === "boton-lleno-unico"));
});

test("a button the page's CSS paints with the solid accent counts as filled, as «Enviar» was; a tint or a fill the rest of the page turns off does not", () => {
  const caja = (css) => `<style>${css}</style><main><h1>Tus tarjetas</h1><button class="k-boton is-filled" type="submit">Ya lo pagué</button><button class="tj-enviar" type="submit">Enviar</button></main>`;
  assert.equal(countFilledButtons(caja(".tj-enviar{height:48px;background:var(--t-acento);color:var(--t-sobre-acento)}")), 2);
  assert.equal(countFilledButtons(caja(".tj-campo,.tj-enviar{background:var(--t-acento)}")), 2);
  assert.ok(checkPage(caja(".tj-enviar{background:var(--t-acento)}")).some((h) => h.rule === "boton-lleno-unico"));
  assert.equal(countFilledButtons(caja(".tj-enviar{background:var(--t-acento-suave);color:var(--t-acento-texto)}")), 1);
  assert.equal(countFilledButtons(caja("main:not(:has(.is-filled)) .tj-enviar{background:var(--t-acento)}")), 1);
});

test("a button painted solid through a compound selector counts as the cascade paints it, as on «Tu registro», «Novedades», «Armar escenario» and «Antes de guardar»", () => {
  const SOLIDO = "{background:var(--t-acento);color:var(--t-sobre-acento)}";
  const pagina = (css, cuerpo) => `<style>${css}</style><main><h1>Página</h1>${cuerpo}</main>`;
  const lleno = '<button class="k-boton is-filled" type="submit">Guardar</button>';
  // registro.mjs: the guided step's link and button.
  const pasos = `.pap-ir{background:var(--t-sup)}.pap-ir.primero${SOLIDO}.registro button.pap-primero${SOLIDO}`;
  assert.equal(countFilledButtons(pagina(pasos, '<a class="pap-ir primero" href="/a">Ir</a><a class="pap-ir" href="/b">Otro</a>')), 1);
  assert.equal(countFilledButtons(pagina(pasos, `<section class="registro"><form><button class="pap-primero" type="submit">Confirmar</button></form></section>${lleno}`)), 2);
  assert.equal(countFilledButtons(pagina(pasos, '<button class="pap-primero" type="submit">Confirmar</button>')), 0, "outside .registro the rule paints nothing");
  // novedades.mjs: «Instalar» among the version links.
  assert.equal(countFilledButtons(pagina(`.nov-acciones a{background:var(--t-sup)}.nov-acciones a.nov-principal${SOLIDO}`, '<p class="nov-acciones"><a class="nov-principal" href="x">Instalar</a><a href="y">Buscar versión nueva</a></p>')), 1);
  // escenario.mjs: every submit is solid until a later, more specific rule turns the others to the surface.
  const escenario = `.esc-zona button[type=submit]${SOLIDO}.esc:has(.esc-usar) .esc-botones:not(.esc-usar) button[type=submit],.esc-guardar:has(form)+.esc button[type=submit]{background:var(--t-sup)}`;
  const recalcular = '<div class="esc-botones"><button type="submit">Recalcular</button></div>';
  const usar = '<div class="esc-botones esc-usar"><button type="submit">Usar este escenario</button></div>';
  const guardar = '<section class="esc-guardar"><form><div class="esc-botones"><button type="submit">Guardar como mi plan</button></div></form></section>';
  assert.equal(countFilledButtons(pagina(escenario, `<div class="esc-zona"><div class="esc">${recalcular}</div></div>`)), 1);
  assert.equal(countFilledButtons(pagina(escenario, `<div class="esc-zona"><div class="esc"><form>${usar}</form>${recalcular}</div></div>`)), 1);
  assert.equal(countFilledButtons(pagina(escenario, `<div class="esc-zona">${guardar}<div class="esc"><form>${usar}</form>${recalcular}</div></div>`)), 1);
  assert.equal(countFilledButtons(pagina(escenario.replace(/\.esc-guardar[^{]*/, ".nadie"), `<div class="esc-zona">${guardar}<div class="esc"><form>${usar}</form>${recalcular}</div></div>`)), 2, "without the rule that turns it off, «Usar» stays solid beside «Guardar»");
  // marco.mjs: the save inside a filled simulation panel, never its «No guardar» link button.
  const efecto = `button{background:var(--t-sup)}.is-filled>form>button:not(.reg-enlace)${SOLIDO}`;
  assert.equal(countFilledButtons(pagina(efecto, '<section class="is-filled"><form><button type="submit">Guardar</button></form><form><button class="reg-enlace" type="submit">No guardar</button></form></section>')), 1);
  // A first step's preview is solid only while the page has no filled button; a fill only under the pointer is not at rest.
  const vista = `main:not(:has(.is-filled)) button.k-boton.is-preview${SOLIDO}`;
  const dosVistas = '<button class="k-boton is-preview" type="submit">Encender…</button><button class="k-boton is-preview" type="submit">Encender…</button>';
  assert.equal(countFilledButtons(pagina(vista, dosVistas)), 2);
  assert.equal(countFilledButtons(pagina(vista, `${dosVistas}${lleno}`)), 1);
  assert.equal(countFilledButtons(pagina(`.k-boton:hover${SOLIDO}`, '<button class="k-boton" type="submit">Encender…</button>')), 0);
});

test("a top bar with no marked destination breaks the orientation rule; with one marked it passes", () => {
  const sinMarca = '<div class="cabeza"><nav class="tabbar" aria-label="Secciones"><a href="/tablero">Tablero</a><a href="/gasto">Tu gasto</a></nav></div>';
  const conMarca = '<div class="cabeza"><nav class="tabbar" aria-label="Secciones"><a href="/tablero" aria-current="page">Tablero</a><a href="/gasto">Tu gasto</a></nav></div>';
  assert.equal(barWithoutDestination(sinMarca), true);
  assert.equal(barWithoutDestination(conMarca), false);
  assert.ok(checkPage(sinMarca).some((h) => h.rule === "destino-marcado"));
});

test("a refused history request keeps the household identity without selecting a destination", () => {
  const refusal = manejar({ metodo: "GET", ruta: RUTAS.historial, consulta: { pagina: "0" }, ctx: {} });
  assert.equal(refusal.codigo, 400);
  const html = caraEnLaMac(refusal.cuerpo, { nombre: "Alma", rol: "capitan" });
  assert.ok(html.includes("Estás como: <b>Alma</b>"), "the shared header must still show who is using the app");
  assert.equal((html.match(/<a\b[^>]*\saria-current="page"/g) ?? []).length, 0);
  assert.equal(barWithoutDestination(html), false, "a refusal belongs to none of the four destinations");
});

test("a raw date in visible text breaks the rule; a file name that carries one does not", () => {
  assert.deepEqual(juzgarPagina("<p>Cargada el 2026-04-16 01:30.</p>").map((h) => h.id), ["fecha-cruda"]);
  assert.deepEqual(juzgarPagina("<p>Renómbralo con el mes (por ejemplo, 2026-03.pdf).</p>").map((h) => h.id), []);
});

test("a snake_case id and an internal reference in the text break the rule", () => {
  assert.deepEqual(juzgarPagina("<p>Clase de gasto: gasto_fijo</p>").map((h) => h.id), ["clave-snake"]);
  assert.deepEqual(juzgarPagina("<p>Lo que falta: FIC-48.</p>").map((h) => h.id), ["referencia-interna"]);
});

test("a chart text size outside the scale breaks the rule; scale tokens pass", () => {
  assert.deepEqual(sizesOffScale("<style>svg text{font-size:14.5px}</style>"), ["14.5px"]);
  assert.deepEqual(sizesOffScale("<style>svg text{font-size:var(--t-xs)}</style>"), []);
  assert.deepEqual(sizesOffScale('<svg><text font-size="16">x</text></svg>'), ["16"]);
});

test("the closed list only shrinks: a new break is red, and so is an entry that no longer breaks", () => {
  assert.deepEqual(compareWithClosedList("p.html", [{ rule: "fecha-cruda" }], {}).uncovered, ["fecha-cruda"]);
  assert.deepEqual(compareWithClosedList("p.html", [], { "p.html": ["fecha-cruda"] }).stale, ["fecha-cruda"]);
  assert.deepEqual(compareWithClosedList("p.html", [{ rule: "fecha-cruda" }], { "p.html": ["fecha-cruda"] }), { uncovered: [], stale: [] });
});

// Intent: FINC-47's finding, sent to this harness: zero literal colours outside the shared base (pagina-local.mjs),
// with a closed list that only shrinks. Fixture: the real production code under scripts/ (no synthetic data here).
function productionCode(dir = join(RAIZ, "scripts")) {
  return readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))
    .map((f) => ({ path: join("scripts", f).split("\\").join("/"), text: readFileSync(join(dir, f), "utf8") }));
}

test("no production code under scripts/ has a literal colour outside the shared base, except what its list names", () => {
  assert.deepEqual(colorFaults(productionCode()), []);
});

test("a literal colour outside the base breaks the rule; an HTML entity such as &#124; is not a colour", () => {
  assert.equal(countLiteralColors(".x{color:#8a2b1f;background:rgb(1,2,3)}"), 2);
  assert.equal(countLiteralColors("<p>a &#124; b &#110;</p>"), 0);
  assert.deepEqual(colorFaults([{ path: "scripts/lib/nuevo.mjs", text: "const c = '#8a2b1f';" }], {}), ["scripts/lib/nuevo.mjs has 1 literal colours and its ceiling is 0: use the tokens of scripts/lib/pagina-local.mjs"]);
});

test("the colour list only shrinks: a file that dropped must lower its entry, and a file that no longer exists leaves the list", () => {
  assert.deepEqual(colorFaults([{ path: "scripts/lib/x.mjs", text: "" }], { "scripts/lib/x.mjs": 2 }), ["scripts/lib/x.mjs dropped to 0 literal colours (ceiling 2): lower its entry in CLOSED_LIST_COLORS"]);
  assert.deepEqual(colorFaults([], { "scripts/lib/gone.mjs": 1 }), ["scripts/lib/gone.mjs is in CLOSED_LIST_COLORS but no longer exists: remove it"]);
  assert.equal(CLOSED_LIST_COLORS["scripts/lib/pagina-local.mjs"], undefined, "the shared base is not listed: it is the source");
});

test("the empty-ledger board is one guided start: the panel, a dashed line per section, one filled button, no $0 and no chart", async () => {
  const html = (await syntheticPages()).get("app-vacio.html");
  assert.match(html, /Tu tablero se arma con tres cosas/);
  assert.equal(countFilledButtons(html), 1);
  assert.equal((html.match(/data-bloque-pendiente=/g) ?? []).length, 4);
  assert.doesNotMatch(html, /\$\s?0(?![\d,.])/);
  assert.doesNotMatch(html, /<svg(?![^>]*aria-hidden="true")/, "only the decorative icons of the bars are drawn, no chart");
});

// ── Accessibility, WCAG 2.2 AA ─────────────────────────────────────────────────────────────────────────
// Intent: the FINC-209 accessibility part (judged with FINC-8's CFO tab in): names on every control and link, an error
// that points to its field, a result message in a live region, motion that honours prefers-reduced-motion, headings
// that do not skip a level, lang="es" on every page. Fixture: markup the app's own emitters write, and the real
// Tu CFO mark stylesheet FINC-8 added.

test("a page that is not in Spanish, or declares no language, breaks the language rule", () => {
  assert.deepEqual(languageFaults('<html lang="es"><body></body></html>'), []);
  assert.equal(languageFaults('<html lang="en">').length, 1);
  assert.equal(languageFaults("<html>").length, 1);
});

test("a heading that jumps down a level breaks the rule; a page whose panels hang from its h1 or its franja does not", () => {
  assert.deepEqual(headingSkips("<h1>Tu gasto</h1><h3>Lo básico</h3>"), ["h1 → h3"]);
  assert.deepEqual(headingSkips("<h1>A</h1><h2>B</h2><h4>C</h4><h2>D</h2><h3>E</h3>"), ["h2 → h4"]);
  const sinFranja = `<h1>Agregar ingreso</h1>${panel("Tu ingreso", "", "<p>x</p>")}`;
  assert.deepEqual(headingSkips(sinFranja), [], "a panel straight under the page title is an h2");
  const enFranja = `<h1>Tablero</h1>${franja("b-hoy", "Hoy", "", panel("Próximos 7 días", "", "<p>x</p>"))}`;
  assert.deepEqual(headingSkips(enFranja), [], "a panel inside a franja hangs from the franja's h2");
  assert.match(enFranja, /<h3>Próximos 7 días<\/h3>/);
});

test("the Tu CFO mark (FINC-8) moves only when the person has not asked for less motion", () => {
  const html = `<style>${MARK_CSS}</style><div class="cf-chat">${mark()}</div>`;
  assert.deepEqual(motionOutsideReducedMotion(html), []);
  const sinGuarda = MARK_CSS.replace("@media(prefers-reduced-motion:no-preference){", "@media(min-width:1px){");
  const fuera = motionOutsideReducedMotion(`<style>${sinGuarda}</style>`);
  assert.ok(fuera.some((x) => x.startsWith("@keyframes cf-turn")), "the keyframes count");
  assert.ok(fuera.some((x) => x.startsWith("animation:cf-turn var(--turn)")), "the declaration counts");
  assert.deepEqual(motionOutsideReducedMotion("<style>a{transition:color .2s ease}</style>"), ["transition:color .2s ease"]);
  assert.deepEqual(motionOutsideReducedMotion("<style>a{transition:none}</style>"), []);
});

test("a button, link or field with no name breaks the rule; text, aria-label, a label or a hidden icon beside text pass", () => {
  assert.equal(controlsWithoutName('<button class="k-boton"><svg aria-hidden="true"></svg></button>').length, 1);
  assert.equal(controlsWithoutName('<a href="/gasto"><span aria-hidden="true">←</span></a>').length, 1);
  assert.equal(controlsWithoutName('<input name="etiqueta" value="x">').length, 1);
  assert.deepEqual(controlsWithoutName('<button aria-label="Cerrar"><svg aria-hidden="true"></svg></button>'), []);
  assert.deepEqual(controlsWithoutName('<a href="/gasto"><span aria-hidden="true">←</span> Volver a tu registro</a>'), []);
  assert.deepEqual(controlsWithoutName('<label>¿De quién es este ingreso?<input name="etiqueta" autocomplete="off"></label>'), []);
  assert.deepEqual(controlsWithoutName('<label for="v-saldo">Saldo</label><input id="v-saldo" type="text">'), []);
  assert.deepEqual(controlsWithoutName('<input type="hidden" name="token" value="x"><a name="ancla">x</a>'), []);
});

test("a result message outside a live region breaks the rule; role=status, role=alert and aria-live pass", () => {
  assert.deepEqual(messagesOutsideLiveRegion('<div class="acuse">Revisión guardada.</div>'), ['<div class="acuse">']);
  assert.deepEqual(messagesOutsideLiveRegion('<div class="acuse" role="status">Revisión guardada.</div>'), []);
  assert.deepEqual(messagesOutsideLiveRegion('<div class="pap-aviso" role="alert"><b>No se guardó.</b></div>'), []);
  const conGuion = '<p id="aviso"></p><script>var aviso = document.getElementById("aviso"); aviso.textContent = "x";</script>';
  assert.equal(messagesOutsideLiveRegion(conGuion).length, 1, "a script that writes into an element needs it to be a live region");
  assert.deepEqual(messagesOutsideLiveRegion(conGuion.replace('<p id="aviso">', '<p id="aviso" aria-live="polite">')), []);
});

test("a field with an error is aria-invalid and points to its message; an error nobody points to breaks the rule", () => {
  const roto = '<input id="v-saldo" name="v.saldo"><span class="reg-error">✗ falta el saldo</span>';
  assert.equal(fieldErrorFaults(roto).length, 1);
  const bien = '<input id="v-saldo" name="v.saldo" aria-invalid="true" aria-describedby="v-saldo-err-0"><span class="reg-error" id="v-saldo-err-0">✗ falta el saldo</span>';
  assert.deepEqual(fieldErrorFaults(bien), []);
  assert.equal(fieldErrorFaults('<input aria-invalid="true" aria-describedby="nadie">').length, 1, "invalid with no message on the page");
  assert.deepEqual(fieldErrorFaults('<p class="esc-error" role="alert" data-sin-campo>✗ sin control</p>'), [], "an error about something with no field says so");
});

// Fixture: Chrome's own reading (Accessibility.getFullAXTree) of the synthetic household board at 390 px, without its text nodes,
// with each node's name cut to 60 characters (tests/fixtures/arnes-visual/arbol-ax-tablero.json).
const ARBOL = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "arnes-visual", "arbol-ax-tablero.json"), "utf8"));

test("the accessibility tree judge passes a real board, and flags a control stripped of its name or a heading pushed down a level", () => {
  assert.deepEqual(judgeAxTree(ARBOL), []);
  const sinNombre = structuredClone(ARBOL);
  sinNombre.find((n) => n.role.value === "link").name.value = " ";
  assert.deepEqual(judgeAxTree(sinNombre).map((h) => h.rule), ["a11y-ax-nombre"]);
  const saltado = structuredClone(ARBOL);
  const h2 = saltado.find((n) => n.role.value === "heading" && n.properties[0].value.value === 2);
  h2.properties[0].value.value = 4;
  assert.deepEqual(judgeAxTree(saltado).map((h) => h.rule), ["a11y-ax-encabezados"]);
  const oculto = structuredClone(ARBOL);
  Object.assign(oculto.find((n) => n.role.value === "link"), { ignored: true, name: { value: "" } });
  assert.deepEqual(judgeAxTree(oculto), [], "a node Chrome hides from the tree is not read");
  assert.deepEqual(judgeAxTree([...ARBOL].reverse()), [], "the list is in no document order: the walk follows childIds");
});

test("a small target with no room around it, a page that is not Spanish and an animation under reduced motion are each a finding", () => {
  const lectura = { objetivosMenores24: [{ que: "a[href=/gasto] “ver”", ancho: 18, alto: 16 }], lang: "es", animacionesConReduccion: ["cf-turn (CSSAnimation)"] };
  assert.deepEqual(judgeRendered(lectura).map((h) => h.rule), ["a11y-objetivo-24", "a11y-movimiento-reducido"]);
  assert.deepEqual(judgeRendered({ objetivosMenores24: [], lang: "es", animacionesConReduccion: [] }), []);
  assert.equal(judgeRendered({ objetivosMenores24: [], lang: "en", animacionesConReduccion: [] })[0].rule, "a11y-idioma");
});
