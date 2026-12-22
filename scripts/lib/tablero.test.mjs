// tanda: rapida
// Tests de tablero — SPEC-tablero, HOJA ÚNICA (§9–§13).
//
// Forma de destino: la maqueta v0.1 aprobada por el capitán (una sola hoja, cuatro zonas).
// El cuaderno de siete pantallas (`docs/superado/app-mock.html`) quedó superado; las pruebas
// que existían SÓLO por esa forma están reemplazadas por su equivalente de hoja única, no
// borradas — cada reemplazo dice de qué cláusula viene.
//
// Lo que se falsea acá NO es "¿se ve lindo?" sino las promesas que el tablero HACE:
//   1. Una sola hoja compone las cuatro zonas EN ORDEN (§9)  [reemplaza al test de 7 vistas, §1]
//   2. LOCAL-ONLY: cero referencias externas; script inline permitido (§2)
//   3. La compuerta de render: campos sin verificar ⇒ hueco + comando, no cifras (§3)
//   4. El hueco COMPACTO: cabe, no rompe la retícula, y sigue diciendo qué falta (§10)
//   5. Cuánto puedo gastar: RANGO en ventana corta, nunca una cifra exacta (§4, §5)
//   6. La cola de 7 días: evento con fecha, puede estar vacía y lo dice, sin cifras (§6)
//   7. La tabla de tarjetas, con compuerta FILA POR FILA (§12)
//   8. El marcador de verificación sobre el modelo (§11)
//   9. Fixtures inventados; jamás la base real; reuso, no segundo modelo (§8)
//
// Fixtures SINTÉTICAS siempre; ningún test lee data/, config/, output/ ni finanzas-datos/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compuerta,
  confianzaDelRango,
  confianzaDePanel,
  deudaDeTarjetas,
  estadosDelModelo,
  filasDeTarjetas,
  gestionDeDeuda,
  hoyAccionable,
  rangoGasto,
  renderTablero,
} from "./tablero.mjs";

// El tablero con --db pinta los nombres de la lista del hogar de esta copia: se apunta a un lugar vacío para no leer los de quien corre la prueba.
process.env.FC_HOGAR_DIR = join(tmpdir(), "sin-hogar-" + process.pid);

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const FIXTURES = join(RAIZ, "tests", "fixtures", "tablero");
const leer = (n) => JSON.parse(readFileSync(join(FIXTURES, n), "utf8"));

const HOY = "2026-08-16";
const DENSO = leer("modelo-sintetico.json");        // todo verificado ⇒ la hoja densa
const HUECO = leer("modelo-sin-verificar.json");    // paneles cerrados ⇒ la forma compacta

// ── fixture sintética mínima e INVENTADA (cero cifras reales) ───────────────
const MODELO = {
  personas: ["titular", "pareja"],
  quincena: { etiqueta: "quincena del 15 al 31 de agosto", desde: "2026-08-15", hasta: "2026-08-31" },
  hoy: HOY,
  tarjetas: [
    { etiqueta: "Tarjeta Azul", persona: "titular", saldo_centavos: 1842300, limite_centavos: 5000000, tasa: "45.5", corte: 19, pago: 10 },
  ],
  prestamos: [],
  pendientes: [
    { titulo: "Cita con el notario", deadline: "2026-08-18", estado: "abierto" },
  ],
  rango: {
    titular: { acordado: true, desde_centavos: 800000, hasta_centavos: 1100000 },
    pareja: { acordado: false },
  },
};

// mismo modelo, pero NADA vence dentro de la ventana (la tarjeta paga el 10 → 25 días;
// el pendiente vence el 05-sep → 20 días). Sirve para la cola vacía.
const MODELO_VACIO = {
  ...MODELO,
  pendientes: [{ titulo: "Renovar el seguro del auto", deadline: "2026-09-05", estado: "abierto" }],
};

/** Contenido de una sección por id (`<section … id="x"> … </section>`). */
function seccion(html, id) {
  const marca = html.indexOf(`id="${id}"`);
  assert.ok(marca >= 0, `no encontré la sección ${id}`);
  const abre = html.lastIndexOf("<section", marca);
  const cierra = html.indexOf("</section>", marca);
  assert.ok(abre >= 0 && cierra > abre, `la sección ${id} no está bien formada`);
  return html.slice(abre, cierra);
}

/** El texto que el lector VE (sin marcado, sin espacios redundantes). */
const texto = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// ── §9 — UNA SOLA HOJA con las cuatro zonas EN ORDEN ────────────────────────
// REEMPLAZA a "renderTablero: siete vistas navegables + dos personas" (§1): esa prueba
// existía SÓLO por la forma de siete pantallas, que la hoja única deja atrás.
test("§9 la hoja única compone las cuatro zonas en el orden aprobado", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  const ORDEN = ["gasto-titular", "patrimonio", "deuda", "vence", "verificacion", "tarjetas", "ritual", "vida"];
  let cursor = -1;
  for (const id of ORDEN) {
    const i = html.indexOf(`id="${id}"`);
    assert.ok(i >= 0, `falta el panel ${id}`);
    assert.ok(i > cursor, `el panel ${id} está fuera de orden en la hoja`);
    cursor = i;
  }
  // una sola hoja = una sola retícula, sin pantallas navegables
  assert.equal((html.match(/<div class="grid">/g) || []).length, 1, "la hoja tiene más de una retícula");
});

test("§9 la hoja conserva el selector de persona (el rango es propio, no un pozo común)", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  assert.ok(html.includes("quien('titular'"), "falta el selector de persona titular");
  assert.ok(html.includes("quien('pareja'"), "falta el selector de persona pareja");
  assert.ok(html.includes('id="gasto-titular"') && html.includes('id="gasto-pareja"'),
    "el panel de gasto dejó de ser propio por persona");
});

// ── §13 — el cuaderno de siete pantallas ya no está en la salida ────────────
test("§13 la salida ya no lleva el chrome de siete pantallas (nav + .screen)", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  assert.ok(!html.includes("ir('"), "quedó la navegación entre vistas (ir())");
  assert.ok(!html.includes("<nav>"), "quedó el nav de las siete vistas");
  assert.ok(!html.includes('class="screen'), "quedaron las pantallas apiladas (.screen)");
});

// ── §2 — LOCAL-ONLY: cero referencias externas, script inline permitido ─────
test("§2 LOCAL-ONLY — cero referencias externas, script inline", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  for (const p of ["http://", "https://", "src=", "@import", "url(", "fetch(", "XMLHttpRequest", "<iframe", "<link"]) {
    assert.ok(!html.includes(p), `el HTML contiene "${p}" — dejó de ser local-only`);
  }
  assert.ok(html.includes("<script"), "falta el script inline del selector de persona");
});

// ── §3 — la compuerta de render (NO se debilita en la hoja única) ───────────
test("§3 compuerta cerrada: rinde el hueco con el comando exacto y el campo faltante, sin cifras", () => {
  const g = compuerta(
    { confiable: false, n_evaluados: 1, faltan: [{ etiqueta: "X", campo: "saldo", motivo: "nunca-verificado" }] },
    { que: "deuda" },
  );
  assert.equal(g.gateado, true);
  assert.ok(g.html.includes("node scripts/verificar.mjs listar --plan"), "falta el comando exacto para llenarlo");
  assert.ok(g.html.includes("saldo"), "no nombra el campo faltante");
  assert.ok(!g.html.includes("$"), "el hueco filtró una cifra");
});

test("§3 compuerta abierta: no gatea", () => {
  const g = compuerta({ confiable: true, n_evaluados: 2, faltan: [] }, { que: "deuda" });
  assert.equal(g.gateado, false);
});

// ── §3-VACUO — «sin datos» no es «confiable» (recibo 0168 → 0169) ───────────
// `confiable` es `faltan.length === 0`, cierto del conjunto VACÍO: un panel cuyas entidades no
// existen salía ABIERTO y rendía `$0`. El cero mudo se lee «no debés nada» cuando el hecho es
// «no sé de ninguna», y el error va en la dirección que tranquiliza.
test("§3-VACUO un panel sin una sola fila NO abre: rinde «sin datos», no un cero", () => {
  const g = compuerta({ confiable: true, n_evaluados: 0, faltan: [] }, { que: "Deuda de tarjetas" });
  assert.equal(g.gateado, true, "el verde vacuo volvió: un panel sin datos rindió cifras");
  assert.ok(!g.html.includes("$"), "el hueco vacuo filtró una cifra");
  assert.ok(texto(g.html).includes("sin datos"), "no dice con PALABRAS que no hay datos");
});

test("§3-VACUO los DOS estados cerrados se distinguen por la PALABRA, no por la clase", () => {
  const vacuo = texto(compuerta({ confiable: true, n_evaluados: 0, faltan: [] }, { que: "Deuda" }).html);
  const falta = texto(compuerta(
    { confiable: false, n_evaluados: 3, faltan: [{ etiqueta: "X", campo: "saldo", motivo: "nunca-verificado" }] },
    { que: "Deuda" },
  ).html);
  assert.notEqual(vacuo, falta, "los dos cierres dicen exactamente lo mismo");
  assert.ok(vacuo.includes("sin datos") && !falta.includes("sin datos"));
  assert.ok(falta.includes("cerrado") && !falta.includes("sin datos"));
});

test("§3-VACUO el hueco vacuo NO ofrece el plan: ahí no hay ni un hueco que cerrar", () => {
  const g = compuerta({ confiable: true, n_evaluados: 0, faltan: [] }, { que: "Préstamos" });
  assert.ok(!g.html.includes("verificar.mjs listar --plan"), "manda al capitán a un plan que no tiene esa entidad");
  // Quien SÍ conoce la puerta de alta de su entidad la declara; el default es no inventarla.
  const conPuerta = compuerta({ confiable: true, n_evaluados: 0, faltan: [] },
    { que: "Préstamos", comandoSinDatos: "sh ops/gasto.sh fijo" });
  assert.ok(conPuerta.html.includes("sh ops/gasto.sh fijo"), "la puerta declarada no llegó a la hoja");
});

test("§3-VACUO es FAIL-CLOSED: un `conf` que no dice cuántos campos midió no rinde cifras", () => {
  const g = compuerta({ confiable: true, faltan: [] }, { que: "Patrimonio" });
  assert.equal(g.gateado, true, "una compuerta sin denominador se abrió igual");
});

test("§3-VACUO la hoja entera: un panel sin entidades no rinde su hero de cifras", () => {
  // MODELO no declara ni una cuenta ni un préstamo: patrimonio y préstamos son vacuos.
  const html = renderTablero(MODELO, { hoy: HOY });
  const pat = seccion(html, "patrimonio");
  assert.ok(pat.includes('class="hueco'), "patrimonio, sin una sola cuenta, siguió rindiendo cifras");
  assert.ok(texto(pat).includes("sin datos"), "patrimonio no dice que no hay datos");
  assert.ok(!pat.includes('class="hero"'), "patrimonio vacuo conservó su hero");
  assert.ok(pat.includes("<h2>Patrimonio"), "la promesa del panel se borró con el hueco");
});

// ── §10 — el hueco COMPACTO: cabe, no rompe la retícula, dice qué falta ─────
test("§10 el hueco tiene presupuesto acotado: un ghost, chips topeados, texto corto", () => {
  const muchos = Array.from({ length: 12 }, (_, i) => ({ etiqueta: `Tarjeta ${i}`, campo: "saldo", motivo: "nunca-verificado" }));
  // `por_motivo` va en la fixture a propósito: sin él la compuerta cae al camino fail-closed
  // («no se midió de qué clase son») y este presupuesto mediría una forma que la realidad no
  // produce. Es la lección del recibo 0185 — una fixture sin la clave hace invisible la clave.
  const g = compuerta({ confiable: false, n_evaluados: muchos.length, n_faltan: muchos.length, faltan: muchos, por_motivo: { "nunca-verificado": 12 } }, { que: "Deuda de tarjetas" });
  assert.equal((g.html.match(/class="ghost"/g) || []).length, 1, "el hueco no tiene exactamente un ghost");
  // el tope de chips es lo que impide que 12 campos faltantes estiren la tarjeta
  assert.equal((g.html.match(/class="campo"/g) || []).length, 3, "los chips dejaron de estar topeados");
  assert.ok(g.html.includes("+9 más"), "el hueco se calla cuántos campos NO listó");
  assert.ok(texto(g.html).length <= 260, `el hueco creció a ${texto(g.html).length} caracteres — dejó de ser compacto`);
});

test("§10 la variante densa es una sola línea: sin ghost y aún más corta", () => {
  const g = compuerta(
    { confiable: false, n_evaluados: 1, n_faltan: 1, faltan: [{ etiqueta: "Bruma", campo: "saldo", motivo: "nunca-verificado" }], por_motivo: { "nunca-verificado": 1 } },
    { que: "Esta tarjeta", cuerpo: "no rinde cifras hasta verificar sus campos", denso: true },
  );
  assert.ok(g.html.includes('class="hueco fila"'), "la variante densa no usa la fila");
  assert.ok(!g.html.includes('class="ghost"'), "la fila densa arrastró un ghost");
  assert.ok(texto(g.html).length <= 200, "la fila densa dejó de ser una línea");
  assert.ok(g.html.includes("node scripts/verificar.mjs listar --plan"), "la fila densa perdió la precondición");
});

test("§10 un panel cerrado NO agrega ni quita paneles: la retícula es la misma", () => {
  const cuenta = (m) => (renderTablero(m, { hoy: HOY }).match(/<section class="card/g) || []).length;
  assert.equal(cuenta(HUECO), cuenta(DENSO), "la hoja con huecos tiene otra cantidad de paneles");
});

test("§10 cada panel cerrado conserva su promesa: el título se queda, la cifra se va", () => {
  const html = renderTablero(HUECO, { hoy: HOY });
  for (const [id, promesa] of [["patrimonio", "Patrimonio"], ["deuda", "Deuda de tarjetas"], ["vida", "Vida"]]) {
    const s = seccion(html, id);
    assert.ok(s.includes(`<h2>${promesa}`) || s.includes(promesa), `el panel ${id} perdió su título`);
    assert.ok(s.includes('class="hueco'), `el panel ${id} no rinde el hueco`);
    assert.ok(s.includes("node scripts/verificar.mjs listar --plan"), `el panel ${id} no dice su precondición`);
    assert.ok(!s.includes("$"), `el panel ${id} está cerrado y filtró una cifra`);
  }
  // Vida cerrada conserva las CUATRO etiquetas de cuadrante: la promesa sobrevive al hueco
  const vida = seccion(html, "vida");
  for (const q of ["Fijo · no comprimible", "Fijo · comprimible", "Variable · no comprimible", "Variable · comprimible"]) {
    assert.ok(vida.includes(q), `Vida cerrada perdió el cuadrante "${q}"`);
  }
  assert.equal((vida.match(/class="ghost chico"/g) || []).length, 4, "Vida cerrada no marca los cuatro valores ausentes");
});

test("§10 el mismo panel, verificado, SÍ rinde sus cifras (la compuerta abre)", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  for (const id of ["patrimonio", "deuda", "vida"]) {
    const s = seccion(html, id);
    assert.ok(s.includes("$"), `el panel ${id} está verificado y no rindió cifras`);
    assert.ok(!s.includes('class="hueco'), `el panel ${id} está verificado y aun así rinde hueco`);
  }
});

// ── §5 — confianza del rango ────────────────────────────────────────────────
test("§5 confianzaDelRango: acordado abre, no-acordado cierra con motivo no-acordado", () => {
  assert.deepEqual(confianzaDelRango({ acordado: true, desde_centavos: 100, hasta_centavos: 200 }),
    { confiable: true, faltan: [], n_evaluados: 1, por_motivo: {} });
  const c = confianzaDelRango({ acordado: false });
  assert.equal(c.confiable, false);
  assert.equal(c.faltan[0].motivo, "no-acordado");
  // `por_motivo` CONCUERDA con `faltan`: quien redacta el desglose (`rastroDeFaltantes`) lee el
  // mapa, y un mapa que no cubre su lista imprime menos faltantes de los que el renglón afirma.
  assert.deepEqual(c.por_motivo, { "no-acordado": 1 });
});

// El acuerdo SIEMPRE se mira, así que acá NUNCA hay vacuidad. Sin `n_evaluados` la compuerta
// —fail-closed desde que juzga por `estadoDeConfianza`— cerraría un rango ACORDADO como «sin
// datos»: el panel del gasto dejaría de rendir su rango sin que nada fallara.
test("§5 el rango DECLARA que midió el acuerdo: acordado ⇒ la compuerta abre, no gatea por vacuidad", () => {
  const acordado = confianzaDelRango({ acordado: true });
  assert.equal(acordado.n_evaluados, 1, "un acuerdo mirado no puede declarar cero campos evaluados");
  assert.equal(compuerta(acordado, { que: "Cuánto puedes gastar" }).gateado, false);
  const sin = confianzaDelRango(null);
  assert.equal(sin.n_evaluados, 1, "no haber acordado no es no haber mirado");
  const g = compuerta(sin, { que: "Cuánto puedes gastar", maxChips: 0 });
  assert.equal(g.gateado, true);
  assert.ok(!g.html.includes("sin datos"), "el rango no acordado es un hueco, no una ausencia de datos");
});

// ── §4 — el rango: forma (dos cotas, jamás una cifra exacta) ────────────────
test("§4 rangoGasto: acordado devuelve DOS cotas (desde<hasta) y NUNCA un campo de cifra única", () => {
  const r = rangoGasto(MODELO, "titular");
  assert.equal(r.ok, true);
  assert.equal(r.gateado, false);
  assert.ok(Number.isInteger(r.desde_centavos) && Number.isInteger(r.hasta_centavos), "las cotas son centavos enteros");
  assert.ok(r.desde_centavos < r.hasta_centavos, "el rango está invertido");
  assert.ok(!("exacto" in r) && !("queda_centavos" in r), "la forma del dato tiene una cifra única — el rango murió");
});

test("§4 rangoGasto: sin acordar queda gateado y sin cotas", () => {
  const r = rangoGasto(MODELO, "pareja");
  assert.equal(r.ok, false);
  assert.equal(r.gateado, true);
  assert.equal(r.motivo, "rango-no-acordado");
});

test("§4 el PRIMER número de la hoja es un RANGO (dos cotas), nunca 'te quedan $N'", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  const g = seccion(html, "gasto-titular");
  assert.match(g, /<div class="hero">\$[\d,]+ <span class="small">a<\/span> \$[\d,]+<\/div>/,
    "el primer número no se rinde como dos cotas");
  assert.ok(!/te quedan \$[0-9]/.test(html), "rindió la cifra exacta prohibida");
  assert.ok(html.includes("quincena"), "la ventana no es corta (no nombra la quincena)");
});

test("§5 con el rango sin acordar, el panel es el hueco honesto (sin cifras, sin comando)", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  const g = seccion(html, "gasto-pareja");
  assert.ok(g.includes("no está acordado"), "falta el hueco del rango no acordado");
  assert.ok(!g.includes("$"), "el panel cerrado del rango filtró una cifra");
  // una conversación no se llena por terminal, y decirlo es parte de la honestidad
  assert.ok(!g.includes("node scripts/verificar.mjs listar --plan"), "el hueco del rango prometió un comando de terminal");
  assert.ok(g.includes("«No sé» es respuesta legítima"), "el hueco del rango perdió el «no sé» permanente");
});

// ── §6 — la cola de lo que vence ────────────────────────────────────────────
test("§6 hoyAccionable: levanta el pendiente con deadline dentro de la ventana", () => {
  const r = hoyAccionable(MODELO, HOY, 7);
  assert.equal(r.vacio, false);
  assert.ok(r.eventos.some((e) => e.que === "Cita con el notario"), "el pendiente con deadline no llegó");
});

test("§6 hoyAccionable: vacío es vacío declarado, con lo próximo fuera de la ventana", () => {
  const r = hoyAccionable(MODELO_VACIO, HOY, 7);
  assert.equal(r.vacio, true);
  assert.equal(r.proximo.que, "Renovar el seguro del auto");
  assert.ok(r.proximo.dias > 7, "lo próximo está dentro de la ventana: no es una cola vacía");
});

test("§6 la cola muestra el evento con su cuándo y su quién, y NUNCA un monto", () => {
  const s = seccion(renderTablero(DENSO, { hoy: HOY }), "vence");
  assert.ok(s.includes("Cita con el notario"), "el pendiente con fecha no aparece");
  assert.ok(s.includes("Ámbar — pago"), "el pago de tarjeta no aparece");
  assert.ok(s.includes("hace 3 días") && s.includes("HOY") && s.includes("en 7 días"), "la cola perdió su escala de cuándo");
  // El saldo de una tarjeta no es lo que hay que pagar esta semana (MSI), y el modelo no
  // declara un pago requerido: rendir un monto acá sería inventarlo.
  assert.ok(!s.includes("$"), "la cola filtró una cifra");
});

test("§6 la cola vacía lo dice explícitamente", () => {
  const s = seccion(renderTablero(MODELO_VACIO, { hoy: HOY }), "vence");
  assert.ok(s.includes("Nada vence en los próximos"), "la cola vacía no declara la ventana vacía");
  assert.ok(!s.includes("$"), "la cola vacía filtró una cifra");
});

// ── §12 — la tabla de tarjetas: las cinco columnas, compuerta fila por fila ─
test("§12 la tabla de tarjetas existe con saldo, uso, tasa, corte y pago", () => {
  const s = seccion(renderTablero(DENSO, { hoy: HOY }), "tarjetas");
  for (const col of ["Tarjeta", "De", "Saldo", "Uso del límite", "Tasa", "Corte", "Pago"]) {
    assert.ok(s.includes(`>${col}</th>`), `la tabla no declara la columna ${col}`);
  }
  // una fila por tarjeta declarada, ninguna desaparecida
  for (const t of DENSO.tarjetas) assert.ok(s.includes(`<td>${t.etiqueta}</td>`), `la tarjeta ${t.etiqueta} no tiene fila`);
  assert.match(s, /<td class="num">\$[\d,]+<\/td>/, "la columna Saldo no rinde cifras");
  assert.match(s, /<span class="mini">/, "la columna Uso del límite no rinde su barra");
  assert.match(s, /<td class="num">\d+(\.\d+)?%<\/td>/, "la columna Tasa no rinde cifras");
});

test("§12 la compuerta de la tabla es FILA POR FILA: una tarjeta sin verificar no mata la tabla", () => {
  const s = seccion(renderTablero(HUECO, { hoy: HOY }), "tarjetas");
  assert.ok(s.includes('<tr class="gateada">'), "ninguna fila quedó cerrada en el fixture sin verificar");
  assert.equal((s.match(/<tr class="gateada">/g) || []).length, 1, "se cerró más de una fila");
  assert.ok(s.includes("Bruma·saldo"), "la fila cerrada no dice qué campo le falta");
  // las OTRAS tarjetas siguen rindiendo sus cifras
  assert.match(s, /<td>Ámbar<\/td><td>[^<]+<\/td>\s*<td class="num">\$/, "la tabla entera se cerró por una sola tarjeta");
});

// ── gestión de deuda — el orden, el abono para saldar y la estrategia ──
// El panel reusa `compararOrdenes` (tarjetas.mjs) y `abonoParaSaldarTodoEn` (abono-deuda.mjs,
// SPEC-DP§P9) — sin un segundo motor de deuda. La compuerta cierra el orden y el abono (que
// descansan en saldo y tasa), pero NO la estrategia (notas fijas, sin cifras).
test("§gestion-deuda gestionDeDeuda reusa compararOrdenes y el abono P9, sin motor nuevo", () => {
  const d = gestionDeDeuda(DENSO, { hoy: HOY, saldarMes: "2027-06" });
  assert.equal(d.filas.length, DENSO.tarjetas.length + DENSO.prestamos.length, "no entró toda la deuda viva al orden");
  // el orden es avalancha: las tarjetas van de mayor a menor tasa
  const tasas = d.filas.filter((f) => f.tipo === "tarjeta").map((f) => f.tasa);
  assert.deepEqual(tasas, [...tasas].sort((a, b) => b - a), "el orden no es avalancha (mayor tasa primero)");
  // política declarada (enmienda 2026-09-20): el préstamo familiar va PRIMERO
  assert.equal(d.filas[0].tipo, "prestamo");
  // el abono salda TODO en o antes del mes pedido (tie-back al simulador de §P9)
  assert.equal(d.abono.ok, true);
  assert.equal(d.abono.existe, true);
  assert.ok(d.abono.mesRealSaldado <= "2027-06", "el abono no salda a tiempo");
  assert.equal(d.abono.plan.saldadoMes, d.abono.mesRealSaldado, "el plan no coincide con el mes real");
});

test("§gestion-deuda el panel rinde el orden y el abono, leak-safe por default (sin $)", () => {
  const s = seccion(renderTablero(DENSO, { hoy: HOY }), "gestion-deuda");
  assert.ok(!s.includes('class="hueco'), "el panel verificado quedó cerrado");
  assert.ok(s.includes("#av") && s.includes("#bn"), "falta la comparación avalancha vs bola de nieve");
  assert.ok(s.includes("Abono para saldar"), "falta el instrumento del abono");
  for (const t of DENSO.tarjetas) assert.ok(s.includes(t.etiqueta), `falta ${t.etiqueta} en el orden`);
  assert.ok(!s.includes("$"), "sin --montos el panel filtró un peso");
});

test("§gestion-deuda la compuerta cierra el orden y el abono, pero NO la estrategia (fija, sin cifras)", () => {
  const s = seccion(renderTablero(HUECO, { hoy: HOY }), "gestion-deuda");
  assert.ok(s.includes('class="hueco'), "el panel no rinde el hueco");
  assert.ok(s.includes("node scripts/verificar.mjs listar --plan"), "el panel no dice su precondición");
  assert.ok(!s.includes("$"), "el panel cerrado filtró una cifra");
  assert.ok(!s.includes("#av"), "el panel cerrado igual rindió la tabla de orden");
  assert.ok(s.includes("Estrategia acordada"), "la estrategia (notas fijas) se borró con la compuerta");
  assert.ok(s.includes("Reclamar las medicinas"), "la estrategia perdió su contenido");
});

test("§gestion-deuda con --montos rinde el saldo y el abono en pesos", () => {
  const s = seccion(renderTablero(DENSO, { hoy: HOY, montos: true }), "gestion-deuda");
  assert.ok(s.includes("Saldo</th>"), "falta la columna Saldo con montos");
  assert.match(s, /abono mensual de <b>\$[\d,]+<\/b>/, "el abono no rinde su cifra con montos");
});

test("§12 filasDeTarjetas y deudaDeTarjetas componen las funciones existentes, sin aritmética propia", () => {
  const filas = filasDeTarjetas(DENSO, HOY);
  assert.equal(filas.length, DENSO.tarjetas.length, "una tarjeta declarada se cayó de la tabla");
  assert.ok(filas.every((f) => f.corte != null && f.pago != null), "faltan corte/pago en alguna fila");
  const d = deudaDeTarjetas(DENSO);
  const suma = DENSO.tarjetas.reduce((a, t) => a + t.saldo_centavos, 0);
  const lim = DENSO.tarjetas.reduce((a, t) => a + t.limite_centavos, 0);
  assert.equal(d.total_centavos, suma, "el total de deuda no es el de totalDeuda");
  assert.equal(d.limite_centavos, lim);
  assert.ok(Math.abs(d.uso_pct - (suma / lim) * 100) < 1e-9, "el uso del límite no sale de utilizacion()");
  assert.equal(d.completo, true);
});

// ── §11 — el marcador de verificación sobre el modelo ───────────────────────
test("§11 estadosDelModelo mapea las cinco entidades verificables desde el fixture", () => {
  const e = estadosDelModelo(DENSO, HOY);
  for (const ent of ["tarjeta", "prestamo", "cuenta", "gasto_fijo", "evento"]) {
    assert.ok(Array.isArray(e[ent]), `falta la entidad ${ent}`);
  }
  assert.equal(e.tarjeta.length, DENSO.tarjetas.length);
  assert.equal(e.evento.length, DENSO.pendientes.length, "los pendientes no entraron como eventos verificables");
  // el fixture denso deja `prestamo.plazo` sin marcar A PROPÓSITO: el marcador tiene que
  // poder mostrar un hueco de verificación sin que eso cierre ningún panel de la hoja.
  assert.equal(confianzaDePanel(e, "tablero:tabla-tarjetas").confiable, true);
  assert.equal(confianzaDePanel(e, "tablero:patrimonio").confiable, true);
});

test("§11 el marcador rinde verificados sobre total y nombra los supuestos", () => {
  const s = seccion(renderTablero(DENSO, { hoy: HOY }), "verificacion");
  assert.match(s, /<div class="hero">\d+ <span class="small">de \d+ campos<\/span><\/div>/, "el marcador no rinde N de M campos");
  assert.ok(s.includes('class="meter"'), "falta el medidor de campos");
  assert.ok(s.includes("sin testigo") || s.includes("vencido") || s.includes("sólo declarado"),
    "el marcador no nombra ningún supuesto");
});

test("§11 el marcador NO lleva compuerta: gatear el marcador con el marcador es circular", () => {
  const s = seccion(renderTablero(HUECO, { hoy: HOY }), "verificacion");
  assert.ok(!s.includes('class="hueco'), "el marcador de verificación se gateó a sí mismo");
  assert.match(s, /<div class="hero">\d+ <span class="small">de \d+ campos<\/span><\/div>/,
    "el marcador dejó de contar justo cuando más falta hace");
});

// ── §8 — fixtures, no base real; reuso, no segundo modelo ──────────────────
test("§8 la lib es pura (sin fs ni ledger) y el CLI no referencia la base real", () => {
  const libSrc = readFileSync(join(HERE, "tablero.mjs"), "utf8");
  const cliSrc = readFileSync(join(HERE, "..", "tablero.mjs"), "utf8");
  assert.ok(!libSrc.includes("openLedger") && !libSrc.includes("readFileSync"),
    "la lib toca disco o el ledger — renderTablero dejó de ser puro");
  assert.ok(!cliSrc.includes("data/base_datos"), "el CLI referencia la base real");
  assert.ok(cliSrc.includes("modelo-sintetico.json"), "el CLI no apunta al fixture sintético por defecto");
});

test("§8 renderTablero declara que las cifras son sintéticas", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  assert.ok(/sint[ée]tic/.test(html), "el HTML no declara que las cifras son sintéticas");
});

test("§8 el fixture sin verificar deja al menos un panel cerrado (la demostración de §10)", () => {
  const html = renderTablero(HUECO, { hoy: HOY });
  const cerrados = (html.match(/class="hueco/g) || []).length;
  assert.ok(cerrados >= 4, `sólo ${cerrados} hueco(s): el fixture dejó de demostrar la forma compacta`);
});

// ── CLI: genera HTML desde los dos fixtures sintéticos commiteados ─────────
test("el CLI genera el HTML local-only desde cada fixture sintético", () => {
  const dir = mkdtempSync(join(tmpdir(), "tablero-"));
  try {
    for (const f of ["modelo-sintetico.json", "modelo-sin-verificar.json",
      "modelo-ingesta-antes.json", "modelo-ingesta-despues.json"]) {
      const salida = join(dir, `${f}.html`);
      execFileSync(process.execPath, ["scripts/tablero.mjs", "--fixture", join(FIXTURES, f), "--salida", salida],
        { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
      const html = readFileSync(salida, "utf8");
      assert.match(html, /<!doctype html>/i);
      for (const id of ["gasto-titular", "patrimonio", "deuda", "vence", "verificacion", "tarjetas", "ritual", "gestion-deuda", "vida"]) {
        assert.ok(html.includes(`id="${id}"`), `falta el panel ${id} en el CLI (${f})`);
      }
      for (const p of ["http://", "https://", "src=", "@import", "url(", "fetch(", "XMLHttpRequest", "<iframe", "<link"]) {
        assert.ok(!html.includes(p), `el HTML del CLI contiene "${p}" (${f})`);
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── §3-VACUO — la TERMINAL y la HOJA no pueden decir dos cosas del mismo hecho ──
// Se mide contra un ledger SINTÉTICO en el temporal (`mkdtemp` es raíz permitida por
// `exigirLibroDelArbol`), con UN gasto fijo inventado y ni una tarjeta, ni una cuenta, ni un
// préstamo: exactamente la forma que el recibo 0168 midió pintada de verde en once tableros.
test("§3-VACUO el CLI contra un ledger sin deudas: la terminal dice SIN DATOS y la hoja también", () => {
  const dir = mkdtempSync(join(tmpdir(), "tablero-vacuo-"));
  try {
    const db = join(dir, "ledger.sqlite");
    execFileSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", "set-gasto-fijo",
      "--etiqueta", "gasto-inventado", "--monto", "1234.00", "--db", db, "--store", join(dir, "s.jsonl")],
    { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });

    const salida = join(dir, "t.html");
    const term = execFileSync(process.execPath, ["scripts/tablero.mjs", "--db", db, "--salida", salida],
      { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });

    // LA TERMINAL: los cuatro paneles cuyas entidades no existen dejan de decir ABIERTO.
    for (const p of ["patrimonio", "deuda-tarjetas", "préstamos", "gestión-deuda"]) {
      assert.match(term, new RegExp(`panel ${p}: SIN DATOS`), `la terminal sigue bendiciendo el panel ${p} vacuo`);
    }
    // …y el que SÍ tiene una fila sin verificar sigue CERRADO, que es otro hecho.
    assert.match(term, /panel vida: CERRADO/, "vida tiene un gasto fijo sin verificar: eso no es «sin datos»");

    // LA HOJA: la misma palabra, y ni un cero mudo donde iba el hero.
    const html = readFileSync(salida, "utf8");
    for (const id of ["patrimonio", "deuda"]) {
      const s = seccion(html, id);
      assert.ok(texto(s).includes("sin datos"), `el panel ${id} de la hoja no dice «sin datos»`);
      assert.ok(!s.includes('class="hero"'), `el panel ${id} rindió un cero mudo donde no hay datos`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── el efecto de la auto-verificación de la ingesta, a la vista ─────────────
// El par antes/después difiere en UNA cosa: las cinco marcas de `tarjeta.saldo` que la
// ingesta escribe sola (fuente estado-de-cuenta, fechadas con el ESTADO). Este test fija
// que el par siga siendo esa demostración — si alguien "arregla" el fixture de antes
// agregándole marcas, o debilita la compuerta, el contraste se apaga y esto cae.
test("el par antes/después muestra el efecto de la ingesta: paneles cerrados que se abren solos", () => {
  const antes = JSON.parse(readFileSync(join(FIXTURES, "modelo-ingesta-antes.json"), "utf8"));
  const despues = JSON.parse(readFileSync(join(FIXTURES, "modelo-ingesta-despues.json"), "utf8"));

  // La ÚNICA diferencia son marcas de tarjeta.saldo, y todas nacidas de un estado de cuenta.
  const sinSaldos = (m) => JSON.stringify({ ...m, verificaciones: m.verificaciones.filter((v) => !(v.entidad === "tarjeta" && v.campo === "saldo")) });
  assert.equal(sinSaldos(antes), sinSaldos(despues), "los fixtures difieren en algo más que las marcas de saldo: el contraste dejó de ser atribuible a la ingesta");
  const nuevas = despues.verificaciones.filter((v) => v.entidad === "tarjeta" && v.campo === "saldo");
  assert.equal(antes.verificaciones.filter((v) => v.entidad === "tarjeta" && v.campo === "saldo").length, 0);
  assert.equal(nuevas.length, despues.tarjetas.length);
  for (const v of nuevas) {
    assert.equal(v.fuente, "estado-de-cuenta");
    assert.equal(v.verificado_en, "2026-08-01", "la marca automática lleva la fecha del ESTADO, no la de la ingesta");
    assert.match(v.nota, /^auto: estado de cuenta /);
  }

  const hoyF = antes.hoy;
  const htmlAntes = renderTablero(antes, { hoy: hoyF });
  const htmlDespues = renderTablero(despues, { hoy: hoyF });
  const huecos = (s) => (s.match(/class="hueco/g) || []).length;
  const filasCerradas = (s) => (s.match(/<tr class="gateada">/g) || []).length;

  assert.ok(huecos(htmlAntes) > huecos(htmlDespues), "el después no abrió ningún panel");
  assert.ok(filasCerradas(htmlAntes) >= despues.tarjetas.length, "el antes debería tener toda la tabla de tarjetas cerrada");
  assert.equal(filasCerradas(htmlDespues), 0, "el después debería abrir todas las filas de la tabla");

  // Los dos paneles que dependen de tarjeta.saldo: cerrados antes, abiertos después.
  const panel = (s, id) => s.slice(s.indexOf(`id="${id}"`), s.indexOf("</section>", s.indexOf(`id="${id}"`)));
  for (const id of ["deuda", "tarjetas"]) {
    assert.match(panel(htmlAntes, id), /class="hueco/, `${id} debería estar CERRADO antes de la ingesta`);
    assert.ok(!/class="hueco/.test(panel(htmlDespues, id)), `${id} debería ABRIRSE con la marca de la ingesta`);
  }
  // Y la compuerta NO se debilitó: lo que nadie verificó sigue cerrado en las dos hojas.
  assert.match(htmlDespues, /class="hueco/, "el después no dejó NINGÚN hueco: la compuerta se debilitó");
});

// ── 10. LA COBERTURA: la hoja no habla de dinero sin decir sobre cuánto habla ─────────
//
// El defecto que esto cierra está documentado en `tablero-modelo.mjs`: el constructor real
// OMITE la clave de documentos a propósito (sale del disco, no del ledger), así que en el
// camino `--db` la hoja rendía deuda, saldos y uso del límite sin una sola palabra sobre
// cuántos estados de cuenta había detrás. Callar el denominador se lee como tenerlo entero.

test("§cobertura: la hoja DECLARA su cobertura arriba, antes de la retícula", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  assert.match(html, /class="cob cob-parcial"/);
  assert.match(html, /7 de 13 estados de cuenta/, "sin denominador la cifra es media afirmación");
  assert.match(html, /2 cuentas/);
  assert.ok(html.indexOf('class="cob ') < html.indexOf('<div class="grid">'),
    "la tira va ANTES de los paneles: un denominador que hay que buscar no cuenta");
});

test("§cobertura: SIN la clave, la hoja NO se calla — declara ceguera", () => {
  // `modelo-sin-verificar.json` es justo un modelo sin cobertura: el mismo estado en que el
  // constructor real entrega el modelo. Antes eso producía silencio.
  assert.ok(HUECO.cobertura === undefined, "el fixture ciego dejó de serlo: este test ya no prueba nada");
  const html = renderTablero(HUECO, { hoy: HOY });
  assert.match(html, /class="cob cob-ciego"/);
  assert.match(html, /No puedo decir sobre cuántos documentos hablo/);
  assert.match(html, /Documentos: no se pudo medir la cobertura/,
    "el marcador de verificación tampoco puede callarse su denominador");
});

test("§cobertura: el hueco de un mes se ve DISTINTO de un mes cargado, y se dice por escrito", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  assert.match(html, /class="cob-mes e-cargado"/);
  assert.match(html, /class="cob-mes e-en-disco"/);
  assert.match(html, /class="cob-mes e-falta"/);
  assert.match(html, /falta el dato, no es un cero/);
  // 2026-02 se omitió del fixture a propósito: es el hueco intercalado.
  assert.match(html, /title="febrero 2026 · no hay documento/);
});

test("§cobertura: la línea de documentos del marcador sale de la MISMA declaración", () => {
  // Dos fuentes del mismo hecho se separan y una queda vieja. El marcador cita el mismo n/m.
  const html = renderTablero(DENSO, { hoy: HOY });
  assert.match(html, /Documentos: 7 de 13 estados cargados \(53%\)/);
});

test("§cobertura: la ruta para cargar viaja en la hoja, no en la memoria del capitán", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  assert.ok(html.includes("sh ops/cargar.sh"));
});

test("§cobertura: la tira no rompe la garantía local-only de §2", () => {
  const html = renderTablero(DENSO, { hoy: HOY });
  for (const p of ["http://", "https://", "src=", "@import", "url(", "<link", "<iframe", "fetch("]) {
    assert.ok(!html.includes(p), `la hoja con tira contiene "${p}"`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// §CHIPS-CLASE — «sus campos no están verificados» NO ES UNA SOLA COSA (recibo 0189)
//
// El hueco que los recibos 0187 y 0188 declararon abierto, del lado del tablero. La compuerta
// enumeraba `etiqueta·campo` y decía «no están verificados», y esa frase cubre los TRES estados
// negativos que `ESTADOS_DE_CAMPO` distingue con glifo y palabra en las otras tres superficies.
//
// MEDIDO el 2026-09-21 sobre el MISMO panel, la MISMA cuenta y el MISMO campo, cambiando SÓLO
// por qué no es confiable: **1 cara de 3**, byte a byte iguales. Un saldo que CADUCÓ casi seguro
// sigue valiendo y se re-confirma en un gesto; uno que nadie miró JAMÁS hay que ir a buscarlo.
// ─────────────────────────────────────────────────────────────────────────────

// El texto FIEL se obtiene BORRANDO la etiqueta, no cambiándola por un espacio: `texto()` (el
// helper viejo de este archivo) INVENTA la separación que después se mide, y con él el sabotaje
// que pega «faltan 1» con «1 vencido» queda verde. Es el hallazgo del recibo 0187.
const fiel = (s) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

/** El panel de patrimonio de un ledger-modelo cuya ÚNICA variable es por qué no es confiable. */
const panelPorClase = (verificaciones) => {
  const modelo = { cuentas: [{ etiqueta: "Nomina", saldo_centavos: 111111 }], verificaciones };
  const conf = confianzaDePanel(estadosDelModelo(modelo, HOY), "tablero:patrimonio");
  return { conf, html: compuerta(conf, { que: "Patrimonio" }).html };
};
const VENCIDO = [{ entidad: "cuenta", etiqueta: "Nomina", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2024-01-01" }];
const DECLARADO = [{ entidad: "cuenta", etiqueta: "Nomina", campo: "saldo", fuente: "declarado", verificado_en: HOY }];
const NUNCA = [];

test("§CHIPS-CLASE EL PUNTO: el mismo panel y el mismo campo, tres clases de duda, tres caras", () => {
  const caras = [VENCIDO, DECLARADO, NUNCA].map((v) => {
    const { conf, html } = panelPorClase(v);
    assert.equal(conf.n_faltan, 1, "el arnés no produjo exactamente un faltante");
    assert.ok(html.includes('class="hueco'), "el panel se abrió: no hay nada que clasificar");
    return html;
  });
  assert.equal(new Set(caras).size, 3, "las tres clases de duda siguen dibujándose iguales");
  // Y la cifra que YA estaba se conserva palabra por palabra: los chips no se tocaron.
  for (const c of caras) assert.ok(c.includes('<span class="campo">Nomina·saldo</span>'), c);
});

test("§CHIPS-CLASE glifo Y palabra, escritos LITERALES (una expectativa armada con la función bajo prueba no mide nada)", () => {
  assert.ok(fiel(panelPorClase(VENCIDO).html).includes("1 ⏰ vencido"), fiel(panelPorClase(VENCIDO).html));
  assert.ok(fiel(panelPorClase(DECLARADO).html).includes("1 ~ sólo declarado"), fiel(panelPorClase(DECLARADO).html));
  assert.ok(fiel(panelPorClase(NUNCA).html).includes("1 · nunca verificado"), fiel(panelPorClase(NUNCA).html));
});

test("§CHIPS-CLASE la distinción NO es el color: sobrevive a que se borre el `<style>` entero", () => {
  const hoja = renderTablero(
    { ...MODELO, cuentas: [{ etiqueta: "Nomina", saldo_centavos: 111111 }], verificaciones: VENCIDO },
    { hoy: HOY },
  );
  const sinCss = hoja.replace(/<style[\s\S]*?<\/style>/g, "");
  assert.ok(fiel(sinCss).includes("⏰ vencido"), "sin CSS la clase del faltante desaparece de la hoja");
});

test("§CHIPS-CLASE UNA redacción: es la MISMA función que usan «Los Huecos» y la terminal", async () => {
  const { rastroDeFaltantes } = await import("./huecos-estado.mjs");
  for (const v of [VENCIDO, DECLARADO, NUNCA]) {
    const { conf, html } = panelPorClase(v);
    assert.ok(fiel(html).includes(rastroDeFaltantes(conf)), "el tablero escribió su propia redacción");
  }
});

test("§CHIPS-CLASE la variante DENSA la lleva también: la tabla de tarjetas es donde más filas hay", () => {
  const g = compuerta(
    { confiable: false, n_evaluados: 2, n_faltan: 2, faltan: [{ etiqueta: "Bruma", campo: "saldo", motivo: "vencido" }, { etiqueta: "Bruma", campo: "tasa", motivo: "vencido" }], por_motivo: { vencido: 2 } },
    { que: "Esta tarjeta", denso: true },
  );
  assert.ok(fiel(g.html).includes("2 ⏰ vencido"), fiel(g.html));
});

test("§CHIPS-CLASE `sin-datos` NO lo lleva: sin campos evaluados no hay faltantes que clasificar", () => {
  const g = compuerta({ confiable: true, n_evaluados: 0, faltan: [], n_faltan: 0, por_motivo: {} }, { que: "Préstamos" });
  assert.equal(g.gateado, true, "el vacuo dejó de gatear");
  assert.ok(!g.html.includes('class="clases"'), "un panel sin un solo dato clasificó faltantes que no tiene");
});

test("§CHIPS-CLASE `maxChips: 0` tampoco: esa bandera dice «acá no se enumeran campos»", () => {
  // El acuerdo del rango: su precondición NO es una lista de campos, y `1 no-acordado` al lado
  // de «el rango no se acordó» es la misma frase dicha dos veces.
  const g = compuerta(confianzaDelRango(null), { que: "Cuánto puedes gastar", maxChips: 0 });
  assert.equal(g.gateado, true);
  assert.ok(!g.html.includes('class="clases"'), g.html);
  // Con los chips encendidos, en cambio, el motivo de vocabulario ABIERTO sale con su kebab.
  assert.ok(fiel(compuerta(confianzaDelRango(null), { que: "x" }).html).includes("1 no-acordado"));
});

test("§CHIPS-CLASE FAIL-CLOSED HACIA LO DECLARADO: sin `por_motivo` se dice, no se calla", () => {
  // El renglón ya AFIRMA que esos campos no están verificados; callar el alcance deja la
  // afirmación sin medida. Es la decisión opuesta a `marcaDeHueco`, donde la pastilla ya lo dice.
  const g = compuerta({ confiable: false, n_evaluados: 3, n_faltan: 1, faltan: [{ etiqueta: "A", campo: "saldo", motivo: "vencido" }] }, { que: "Patrimonio" });
  assert.ok(fiel(g.html).includes("no se midió de qué clase son"), fiel(g.html));
});

test("§CHIPS-CLASE el desglose cubre los N, también los que el tope de chips NO listó", () => {
  // Es el motivo por el que se dice el AGREGADO y no la clase de cada chip: los chips se truncan
  // en 3 y el resto sale como `+N más`. Media clasificación es la forma de no clasificar.
  const faltan = [
    ...Array.from({ length: 5 }, (_, i) => ({ etiqueta: `T${i}`, campo: "saldo", motivo: "vencido" })),
    ...Array.from({ length: 7 }, (_, i) => ({ etiqueta: `U${i}`, campo: "saldo", motivo: "nunca-verificado" })),
  ];
  const g = compuerta({ confiable: false, n_evaluados: 12, n_faltan: 12, faltan, por_motivo: { vencido: 5, "nunca-verificado": 7 } }, { que: "Deuda de tarjetas" });
  assert.equal((g.html.match(/class="campo"/g) || []).length, 3, "los chips dejaron de estar topeados");
  assert.ok(g.html.includes("+9 más"));
  const t = fiel(g.html);
  assert.ok(t.includes("5 ⏰ vencido"), t);
  assert.ok(t.includes("7 · nunca verificado"), t);
});

test("§CHIPS-CLASE el desglose no lleva ni una cifra del modelo", () => {
  const modelo = { cuentas: [{ etiqueta: "Nomina", saldo_centavos: 777777 }], verificaciones: VENCIDO };
  const conf = confianzaDePanel(estadosDelModelo(modelo, HOY), "tablero:patrimonio");
  const html = compuerta(conf, { que: "Patrimonio" }).html;
  const clases = html.match(/<p class="clases">([^<]*)<\/p>/)[1];
  for (const c of ["777777", "7777.77", "7,777.77"]) assert.ok(!clases.includes(c), `el desglose filtró ${c}`);
});

test("§CHIPS-CLASE las DOS compuertas del rango tratan su precondición igual (una sola bandera, un solo significado)", () => {
  // El rango PROPIO y el AJENO juzgan el MISMO `confianzaDelRango`. Hasta el recibo 0189 sólo el
  // ajeno pasaba `maxChips: 0`, y el chip `rango·acuerdo` del propio se leía como decoración;
  // con el desglose de clases al lado pasaba a ser el mismo hecho escrito TRES veces.
  const sinAcordar = { ...MODELO, rango: {} };
  const html = renderTablero(sinAcordar, { hoy: HOY });
  assert.ok(!html.includes("rango·acuerdo"), "el rango propio sigue enumerando un campo que su frase ya dice");
  assert.ok(!html.includes("no-acordado"), "el rango propio clasifica un faltante que no es una lista de campos");
  // Y la frase que SÍ lo dice se conserva entera, en los dos paneles.
  assert.ok(fiel(html).includes("el rango todavía no está acordado"), "se perdió la frase del rango propio");
  assert.ok(fiel(html).includes("sin acordar"), "se perdió el hueco del rango ajeno");
});

// ── short pesos on the sheet: the sign stays and a missing amount is a gap ──
/** The card table row of one card, from its name cell to the end of the row. */
function filaDe(tabla, etiqueta) {
  const desde = tabla.indexOf(`<td>${etiqueta}</td>`);
  assert.ok(desde >= 0, `no row for ${etiqueta}`);
  return tabla.slice(desde, tabla.indexOf("</tr>", desde));
}
const conCambios = (cambiar) => { const m = structuredClone(DENSO); cambiar(m); return m; };

test("§pesos a negative figure keeps its minus sign, once: net worth, a card's credit balance, the 12-month change", () => {
  const modelo = conCambios((m) => {
    m.patrimonio.total_centavos = -1240000;
    m.patrimonio.delta_12m_centavos = -315000;
    m.tarjetas.find((t) => t.etiqueta === "Bruma").saldo_centavos = -74800;
  });
  const html = renderTablero(modelo, { hoy: HOY });
  const pat = seccion(html, "patrimonio");
  assert.match(pat, /<div class="hero">−\$12,400<\/div>/, "a negative net worth lost its sign");
  assert.ok(texto(pat).includes("· −$3,150 en 12 meses"), "the 12-month change lost its sign");
  assert.ok(!pat.includes("−−"), "the 12-month change printed its minus twice");
  assert.ok(filaDe(seccion(html, "tarjetas"), "Bruma").includes('<td class="num">−$748</td>'), "a card's credit balance reads as a debt");
});

test("§pesos a missing figure is a gap, never $0: net worth, two life quadrants, a loan amount", () => {
  const modelo = conCambios((m) => {
    delete m.patrimonio.total_centavos;
    delete m.vida.cuadrantes.fijo_comprimible;
    delete m.vida.cuadrantes.variable_comprimible;
    delete m.prestamos.find((p) => p.etiqueta === "Crédito de muebles").monto_centavos;
  });
  const html = renderTablero(modelo, { hoy: HOY });
  assert.match(seccion(html, "patrimonio"), /<div class="hero">—<\/div>/, "a missing net worth printed a figure");
  const vida = seccion(html, "vida");
  assert.equal((vida.match(/<div class="v">—<\/div>/g) || []).length, 2, "the two missing quadrants are not gaps");
  assert.ok(vida.includes('<div class="v">$20,180</div>'), "a quadrant with its amount lost it");
  assert.ok(!vida.includes("$0<"), "a missing quadrant printed $0");
  assert.ok(texto(seccion(html, "tarjetas")).includes("Crédito de muebles — sin interés"), "a loan without an amount printed a figure");
});

test("§pesos a negative that rounds to zero prints $0, not −$0", () => {
  const modelo = conCambios((m) => { m.tarjetas.find((t) => t.etiqueta === "Bruma").saldo_centavos = -30; });
  const fila = filaDe(seccion(renderTablero(modelo, { hoy: HOY }), "tarjetas"), "Bruma");
  assert.ok(fila.includes('<td class="num">$0</td>'), "a 30-centavo credit balance did not print $0");
});
