// Tests del «Tablero del hogar» (pedido del capitán 2026-10-07): el constructor PURO
// (`tablero-hogar-modelo.mjs`), la vista PURA (`tablero-hogar-pantalla.mjs`), su armado
// (`tablero-hogar-disco.mjs`) y sus DOS superficies: la ruta `/tablero` de la app local y la versión
// compacta de la puerta del teléfono.
//
// TODO SINTÉTICO: el hogar sale de `tests/fixtures/tablero-hogar/sembrar.mjs` (esquema real, datos
// inventados) en un temporal; ningún test lee `data/`. Cada SECCIÓN se prueba con dato y con su
// HUECO (una variante del hogar sin lo que la alimenta), porque un hueco que nadie dibujó en un test
// es un blanco que nadie vio.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger } from "./ledger.mjs";
import { hrefNivel } from "./app-local/app.mjs";
import {
  construirTableroHogar, validarTableroHogar, estadoDeQuincena, nivelDelTablero, moverMes, UMBRAL_CERCA_PCT,
  ESTADOS_DE_QUINCENA, MOTIVOS_DEL_TABLERO,
} from "./tablero-hogar-modelo.mjs";
import {
  tableroCompleto, seccionHoy, seccionEspera, CARAS_DE_LO_LIBRE, veredictoDeLoLibre,
} from "./tablero-hogar-pantalla.mjs";
import { proyectarSinMontos } from "./pagos-contrato.mjs";
import { CSS_TABLERO, CSS_KIT, pesosRedondos } from "./pagina-local.mjs";
import { marcarDirecto } from "./pago-hecho-sintetico.mjs";
import { RAIZ, hogar, seccion, ordenDeSecciones, texto, RE_MONTO, judgementChips } from "../../tests/herramientas/tablero-hogar-ayudas.mjs";

/** El HTML de UN bloque del tablero (`data-bloque`), hasta el siguiente. */
function bloqueDe(html, id) {
  const i = html.indexOf(`data-bloque="${id}"`);
  assert.ok(i >= 0, `el bloque ${id} no está`);
  const j = html.indexOf("data-bloque=", i + 10);
  return html.slice(i, j < 0 ? undefined : j);
}

const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

// ── el constructor PURO ─────────────────────────────────────────────────────────────────────

test("moverMes cruza años en los dos sentidos (la ventana de seis meses NO colapsa)", () => {
  assert.equal(moverMes("2026-10", -5), "2026-05");
  assert.equal(moverMes("2026-02", -3), "2025-11");
  assert.equal(moverMes("2026-11", 3), "2027-02");
  assert.equal(moverMes("2026-10", 0), "2026-10");
});

test("estadoDeQuincena: dentro bajo el umbral, cerca desde el umbral, pasado sobre el tope; sin números, null (y se dice)", () => {
  assert.equal(UMBRAL_CERCA_PCT, 80);
  assert.deepEqual(estadoDeQuincena(7900, 10000), { estado: "dentro", pct: 79 });
  assert.deepEqual(estadoDeQuincena(8000, 10000), { estado: "cerca", pct: 80 });
  assert.deepEqual(estadoDeQuincena(10000, 10000), { estado: "cerca", pct: 100 });
  assert.equal(estadoDeQuincena(10001, 10000).estado, "pasado");
  assert.deepEqual(estadoDeQuincena(null, 10000), { estado: null, pct: null });
  assert.deepEqual(estadoDeQuincena(500, null), { estado: null, pct: null });
  // La vista tiene cara para cada estado del vocabulario cerrado, y para nada más.
  assert.deepEqual(Object.keys(CARAS_DE_LO_LIBRE).sort(), [...ESTADOS_DE_QUINCENA].sort());
});

test("todo motivo que nace en el tablero lleva su glosa, y el tablero de cada variante cumple su forma", async () => {
  for (const [k, g] of Object.entries(MOTIVOS_DEL_TABLERO)) assert.ok(typeof g === "string" && g.length > 20, k);
  for (const v of ["completo", "sin-ingreso", "sin-actividad", "sin-snapshots", "vacio"]) {
    const h = await hogar(v);
    try {
      const r = h.leer();
      assert.equal(r.ok, true, v);
      assert.deepEqual(validarTableroHogar(r.tablero), [], v);
      // Sobre la proyección SIN montos también (la cara del teléfono): ni un `centavos` sobrevive.
      const sin = proyectarSinMontos(r.tablero);
      assert.deepEqual(validarTableroHogar(sin), [], `${v} sin montos`);
      assert.doesNotMatch(JSON.stringify(sin), /centavos/, `${v}: la proyección sin montos no lleva una sola clave de monto`);
    } finally { h.fin(); }
  }
});

// ── 1 · hoy ─────────────────────────────────────────────────────────────────────────────────

test("1 · HOY: rango diario ±15 %, quincena contra su tope con estado, sobra CALCULADA, deuda total y su cambio, fecha libre", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    const x = t.hoy_;
    assert.equal(x.margen_pct, 15);
    assert.equal(x.seguimiento.provisional, true, "lo del mes viene del export de actividad");
    assert.ok(ESTADOS_DE_QUINCENA.includes(x.quincena.estado));
    assert.equal(x.quincena.estado, estadoDeQuincena(x.quincena.gastado.centavos, x.quincena.tope.centavos).estado);
    assert.equal(x.a_deuda.calculado.estado, "derivado");
    assert.equal(x.a_deuda.declarado, null, "sin declaración del mes, sólo lo calculado");
    // Σ de las cuatro deudas sintéticas: 9 000 + 4 000 + 12 000 + 24 000 pesos.
    assert.equal(x.deuda.total.centavos, 4900000);
    // contra el PRIMER snapshot de la ventana (28 may, 56 000 pesos).
    assert.equal(x.deuda.cambio.centavos, 4900000 - 5600000);
    assert.equal(x.deuda.desde, "2026-05-28");
    assert.match(x.libre.mes, /^\d{4}-\d{2}$/);

    const html = h.pedir().cuerpo;
    const s = texto(seccion(html, "hoy"));
    assert.match(s, /Lo libre de la quincenaYa no hay libre en los 4 días que quedan/);
    assert.match(s, /PROVISIONAL ?3 filas provisionales \(export de actividad o gasto anotado\)/, "lo provisional se sigue diciendo, en el plegable");
    assert.match(s, new RegExp(veredictoDeLoLibre(x.quincena.estado, "esta quincena"), "i"));
    assert.match(s, /A deudas al mes en el plan calculado/);
    assert.match(s, /Para pagar deudas este mes: \$[\d,]+(\.\d\d)? calculado — la misma cifra de «ya lo pagué»/);
    assert.match(s, /\$49,000(?![.\d])/);
    assert.match(s, /−\$7,000 desde el 28 may/);
    assert.match(s, /Libre de deudas · nivel moderado/);
  } finally { h.fin(); }
});

test("1 · HOY: sin movimientos del mes el rango es un HUECO con su razón (jamás $0); sin fotos, el cambio también", async () => {
  const h = await hogar("sin-actividad");
  try {
    const s = texto(seccion(h.pedir().cuerpo, "hoy"));
    assert.match(s, /no hay movimientos del mes en curso/);
    assert.match(s, /No hay con qué juzgar la quincena/);
    assert.doesNotMatch(s, /vas dentro del rango|vas cerca del tope|te pasaste/i);
  } finally { h.fin(); }
  const g = await hogar("sin-snapshots");
  try {
    const t = g.leer().tablero;
    assert.equal(t.hoy_.deuda.cambio.estado, "sin-dato");
    assert.equal(t.hoy_.deuda.cambio.motivo, "sin-snapshots");
    assert.match(texto(seccion(g.pedir().cuerpo, "hoy")), /cambio: — sin dato ?no hay fotos de la deuda/);
  } finally { g.fin(); }
});

test("1 · HOY: sin registro de ingreso, lo que sobra para deuda es un hueco nombrado, no un cero", async () => {
  const h = await hogar("sin-ingreso");
  try {
    const t = h.leer().tablero;
    assert.equal(t.hoy_.a_deuda.calculado.estado, "sin-dato");
    assert.equal(t.hoy_.a_deuda.calculado.centavos, null);
    assert.match(texto(seccion(h.pedir().cuerpo, "hoy")), /A deudas al mes en el plan — sin dato/);
  } finally { h.fin(); }
});

// ── 2 · el selector de nivel, SIN JavaScript ───────────────────────────────────────────────

test("2 · el selector son ENLACES `?nivel=` que el servidor vuelve a dibujar; sin pedido rige el declarado o moderado", async () => {
  const h = await hogar();
  try {
    const base = h.pedir().cuerpo;
    const sel = seccion(base, "nivel");
    for (const n of ["conservador", "moderado", "agresivo"]) assert.ok(sel.includes(`href="${hrefNivel(n)}"`), n);
    assert.equal(hrefNivel("agresivo"), "/tablero?nivel=agresivo");
    const nav = sel.match(/<nav[\s\S]*?<\/nav>/)[0];
    assert.doesNotMatch(nav, /<form|<button|<input/, "elegir un nivel no envía nada");
    // El único formulario es FIJAR (D-9, recibo 0315): simula, no escribe; su prueba vive en app-local-nivel.
    assert.deepEqual([...sel.matchAll(/<form method="post" action="([^"]+)">/g)].map((m) => m[1]), ["/tablero/nivel/simular"]);
    assert.match(sel, /href="\/tablero\?nivel=moderado" aria-current="true"/, "sin pedido y sin declaración: moderado");
    assert.match(texto(sel), /el nivel por defecto: moderado/);

    const ag = h.pedir({ nivel: "agresivo" }).cuerpo;
    assert.match(seccion(ag, "nivel"), /href="\/tablero\?nivel=agresivo" aria-current="true"/);
    assert.match(texto(seccion(ag, "hoy")), /Libre de deudas · nivel agresivo/);
    assert.match(texto(seccion(ag, "t-deuda")), /Al nivel que miras \(agresivo\)/);
    assert.notEqual(texto(seccion(ag, "hoy")), texto(seccion(base, "hoy")), "otro nivel dibuja otras cifras");

    const raro = h.pedir({ nivel: "temerario" }).cuerpo;
    assert.match(texto(seccion(raro, "nivel")), /Ese nivel no existe: se muestra el por defecto \(moderado\)/);
    assert.match(seccion(raro, "nivel"), /nivel=moderado" aria-current="true"/);
  } finally { h.fin(); }
});

test("2 · la declaración `nivel-de-ajuste` manda por defecto, y MIRAR otro nivel NO la escribe (el ledger no cambia ni un byte)", async () => {
  const h = await hogar("completo", { declaraciones: [{ clase: "nivel-de-ajuste", mes: "2026-09", pct: 100, declarado_en: "2026-09-01" }] });
  try {
    const antes = sha(h.db);
    const html = h.pedir().cuerpo;
    assert.match(seccion(html, "nivel"), /nivel=conservador" aria-current="true"/);
    assert.match(texto(seccion(html, "nivel")), /el nivel declarado: conservador/);
    h.pedir({ nivel: "agresivo" });
    h.pedir({ nivel: "moderado" });
    assert.equal(sha(h.db), antes, "elegir un nivel en la pantalla no toca el ledger");
    assert.equal(nivelDelTablero(h.leer().modelo, null).declarado, "conservador");
  } finally { h.fin(); }
});

// ── 3 · ingreso contra gasto · el camino a libre de deudas ─────────────────────────────────

test("3a · INGRESO CONTRA GASTO: seis meses de barras con la línea de ingreso; los meses sin datos se DICEN", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    assert.deepEqual(t.gasto.meses.map((m) => m.mes), ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]);
    assert.equal(t.gasto.ingreso.centavos, 6000000);
    const s = seccion(h.pedir().cuerpo, "t-gasto");
    assert.match(s, /<svg/);
    // LA FORMA DEL DISEÑO (PR 4): leyenda de 4 (sin «Costo de deuda» ni la línea), los meses como
    // «may», el mes en curso con «*» y al 55 %, y el rótulo directo «ingreso $X». Sin título repetido.
    assert.match(texto(s), /Necesario.*Recortable.*Mixto.*Sin categoría/);
    assert.doesNotMatch(s, /Costo de deuda<\/span>/, "el costo de deuda salió de la leyenda");
    assert.doesNotMatch(s, /class="ley"><i style="background:var\(--tinta\)"><\/i>Ingreso \(registro de hoy\)/, "la línea ya no va en la leyenda: la nombra su rótulo");
    assert.match(s, />may</);
    assert.match(s, />sep</);
    assert.match(s, />oct\*</, "el mes en curso lleva «*»");
    assert.doesNotMatch(s, />2[0-9]-\d{2}\*?</, "los meses ya no van «26-05» en el eje");
    assert.match(s, />Ingreso \$60,000</, "el rótulo directo de la línea de ingreso");
    assert.doesNotMatch(s, /<figcaption>/, "sin título repetido dentro de la gráfica");
    assert.match(texto(s), /Sin movimientos cargados: may 2026, jun 2026 \(sin dato, no es cero\)/);
    // El costo de deuda no desaparece en silencio: se DICE, en el plegable.
    assert.match(texto(s), /El costo de deuda \(comisiones e intereses\) no entra a esta gráfica/);
  } finally { h.fin(); }
  const g = await hogar("sin-ingreso");
  try {
    assert.match(texto(seccion(g.pedir().cuerpo, "t-gasto")), /La línea de INGRESO no se dibuja: el ingreso del hogar no está entero/);
  } finally { g.fin(); }
});

test("3a-diseño · el mes EN CURSO se dibuja al 55 % con «*» y SIN caja punteada; el tramo punteado es de los huecos (sin datos, a medio ingerir)", async () => {
  const h = await hogar();
  try {
    const s = seccion(h.pedir().cuerpo, "t-gasto");
    // 2026-10 es el mes en curso del hogar sintético y SÍ tiene datos: barras al 55 %, nunca caja.
    const oct = s.indexOf(">oct*<");
    assert.ok(oct >= 0);
    assert.match(s.slice(0, oct), /opacity="0\.55"/, "las barras del mes en curso van al 55 %");
    // Las cajas punteadas quedan para los meses sin movimientos (may, jun) — el hueco se dibuja hueco.
    const tramos = s.match(/stroke-dasharray="3 3"/g) ?? [];
    const dibujos = (s.match(/<svg class="gv"/g) ?? []).length; assert.ok(dibujos >= 2);
    assert.equal(tramos.length, 2 * dibujos, "sólo los dos meses sin datos llevan el tramo punteado, una vez por dibujo");
    assert.doesNotMatch(s, /en curso( · PROVISIONAL)?<\/title>/, "«en curso» ya no es una caja punteada");
  } finally { h.fin(); }
});

test("3b · EL CAMINO: lo medido (snapshots) + la proyección de los tres niveles, con la tarjeta de cada nivel enlazada", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    assert.deepEqual(t.camino.medido.map((p) => p.mes), ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
    assert.deepEqual(t.camino.niveles.map((n) => n.nombre), ["conservador", "moderado", "agresivo"]);
    const s = seccion(h.pedir().cuerpo, "t-camino");
    assert.match(s, /<svg/);
    assert.match(texto(s), /Deuda medida/);
    // PR 5 (0361): la gráfica no repite su título dentro y los meses van «may», no «26-05»; la
    // tarjeta de nivel es de TRES líneas (lo que va a deuda al mes va al plegable).
    assert.doesNotMatch(s, /<figcaption>/);
    assert.doesNotMatch(s, />26-05</);
    assert.match(s, />may</);
    const lv = s.match(/<a class="lv[^"]*"[^>]*>([\s\S]*?)<\/a>/);
    assert.equal((lv[1].match(/<span class="i">/g) ?? []).length, 1, "tres líneas: rótulo, fecha e intereses");
    assert.match(s, /A deudas al mes en el plan por nivel:/);
    for (const n of ["conservador", "moderado", "agresivo"]) assert.ok(s.includes(`class="lv${n === "moderado" ? " on" : ""}" href="${hrefNivel(n)}"`), n);
  } finally { h.fin(); }
  const g = await hogar("sin-snapshots");
  try {
    assert.match(texto(seccion(g.pedir().cuerpo, "t-camino")), /La serie MEDIDA no se dibuja: todavía no hay fotos guardadas de la deuda/);
  } finally { g.fin(); }
});

// ── 4 · los próximos días ──────────────────────────────────────────────────────────────────

test("4 · PRÓXIMOS 7 DÍAS: fechas límite con «para no generar intereses» y mínimo, el ingreso esperado y los «sin fecha» en UN renglón (recibo 0359)", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    const alfa = t.proximos.eventos.find((e) => e.etiqueta === "Alfa sint");
    assert.equal(alfa.clase, "limite");
    assert.equal(alfa.fecha, "2026-10-09");
    assert.equal(alfa.minimo.centavos, 45000);
    const cobro = t.proximos.eventos.find((e) => e.clase === "ingreso");
    assert.deepEqual([cobro.fecha, cobro.monto.centavos], ["2026-10-10", 3000000], "quincenal: la mitad del neto el día 10");
    assert.deepEqual(t.proximos.sin_fecha.map((x) => x.etiqueta).sort(), ["Familiar sint", "Nomina sint", "Renta sint"]);

    const html = seccion(h.pedir().cuerpo, "t-proximos");
    const s = texto(html);
    assert.match(s, /9 oct.*Alfa sint · fecha límite.*para no generar intereses · mínimo/);
    assert.match(html, /mín\. <span class="num">\$450<\/span>/, "el mínimo es lo que se PAGA: su cifra, sin redondear ni marcas sueltas");
    assert.match(s, /10 oct.*Uno · ingreso esperado.*\+\$30,000(?!\.\d)/);
    // El diseño: sin «en N día(s)», sin glifos por tipo y sin «~ declarado» suelto.
    assert.doesNotMatch(s, /en \d+ día\(s\)/);
    assert.doesNotMatch(html, /⏰|✂|◆|■|~ declarado/);
    // Los «sin fecha» en UN renglón que lleva a Tu registro; su detalle (con lo que se paga, D1 = a)
    // va al plegable: la mensualidad de 952.76 sigue con sus centavos.
    assert.match(s, /sin fecha ?3 pagos sin fecha ?Completar en Tu registro → ?Familiar sint · Nomina sint · Renta sint/);
    assert.match(html, /<a class="ir" href="\/registro">Completar en Tu registro →<\/a>/);
    assert.doesNotMatch(html.slice(0, html.indexOf("<details")), /\$952\.76/, "el detalle ya no está a la vista");
    const pliegue = texto(html.slice(html.indexOf("<details")));
    assert.match(pliegue, /Nomina sint · mensualidad falta dato \$952\.76/);
    assert.match(pliegue, /Familiar sint · mensualidad falta dato/);
    assert.match(pliegue, /Renta sint · gasto fijo falta dato/);
  } finally { h.fin(); }
});

test("4 · un ingreso sin días de pago no se fecha a ojo: sale «falta dato» con su razón", async () => {
  const h = await hogar();
  try {
    const r = h.leer();
    const t = construirTableroHogar({
      modelo: r.modelo, ingresos: [{ etiqueta: "Dos", modalidad: "observado", neto_centavos: 100000 }], participantes: [],
    });
    const x = t.proximos.sin_fecha.find((s) => s.etiqueta === "Dos");
    assert.equal(x.motivo, "ingreso-sin-dia");
    assert.equal(t.proximos.eventos.some((e) => e.etiqueta === "Dos"), false);
    const html = texto(tableroCompleto(t, { hrefNivel }));
    assert.match(html, /\d+ pagos sin fecha/);
    assert.match(html, /Dos · ingreso esperado falta dato.*el ingreso no tiene periodicidad/);
  } finally { h.fin(); }
});

// ── 5 · la deuda por cuenta ────────────────────────────────────────────────────────────────

test("5 · DEUDA POR CUENTA en el orden recomendado (el préstamo marcado primero) con la frase del costo de la alternativa", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    assert.equal(t.deuda.orden.filas[0].etiqueta, "Familiar sint");
    assert.equal(t.deuda.orden.filas[0].prioritaria, true);
    const s = seccion(h.pedir().cuerpo, "t-deuda");
    // La LISTA NUMERADA del diseño (PR 5, recibo 0361): sin gráfica chica; número y nombre, barra y
    // «monto · tasa» por renglón, y la recomendación como nota.
    assert.doesNotMatch(s, /<svg/);
    assert.match(s, /<ul class="hbarras deuda">/);
    assert.match(texto(s), /1 · ★ Familiar sint/);
    assert.match(s, /data-cuenta="Nomina sint"/);
    assert.match(s, /<div class="barra pista c-deuda" role="img"/);
    assert.match(s, /<span class="de">· 0%<\/span>/, "la tasa 0 del préstamo es un hecho, no un hueco");
    assert.match(s, /<span class="de">· 48%<\/span>/);
    assert.match(texto(s), /Recomendado:/);
    assert.match(texto(s), /Pagar con el declarado \(el marcado primero\) costaría \$[\d,]+ (más|menos|el MISMO) de interés/);
  } finally { h.fin(); }
  const v = await hogar("vacio");
  try {
    // The route draws the guided start for an empty home (FINC-62); the sections' own gap wording is judged on the model itself.
    const html = tableroCompleto(v.leer().tablero, { hrefNivel });
    assert.match(texto(seccion(html, "t-deuda")), /sin datos ?La deuda por cuenta/);
    // Con la compuerta de la agenda cerrada no se dice «nada con fecha» (se leería «no hay que pagar»),
    // y sin un solo campo de deuda no se rinde «0 de 0» como si fuera un cero medido.
    assert.doesNotMatch(texto(seccion(html, "t-proximos")), /Nada con fecha/);
    assert.match(texto(seccion(html, "t-proximos")), /sin datos/);
    assert.doesNotMatch(texto(seccion(html, "t-espera")), /0 de 0/);
    assert.doesNotMatch(texto(seccion(html, "t-espera")), /campos del registro sin verificar/, "sin campos evaluados no hay chip de campos: un cero no avisa");
  } finally { v.fin(); }
});

// ── «ya lo pagué»: la deuda del tablero es la del `ModeloPagos` TRAS los pagos marcados ─────────

/** `pagos --json --montos` sobre el mismo ledger: la superficie contra la que se cruza la identidad. */
function pagosJson(h) {
  const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "pagos.mjs"), "--db", h.db, "--raiz", h.dir, "--hoy", HOY, "--json", "--montos"], { encoding: "utf8", cwd: RAIZ });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

/** Σ de la deuda tras pagos que `pagos --json` da por cuenta (fichas + préstamos). */
const sumaTrasPagos = (m) => [...m.fichas.map((f) => f.deuda_modelo_tras_pagos), ...m.prestamos.map((p) => p.total_tras_pagos)]
  .reduce((a, c) => a + Math.max(0, c.centavos), 0);

const marcarEn = (h, o) => { const l = openLedger(h.db); try { return marcarDirecto(l, o); } finally { l.close(); } };

test("«YA LO PAGUÉ»: sin marcas el tablero NO cambia; con una marca que resta, su deuda total y la de la cuenta bajan IGUAL que en `pagos --json`, rotuladas declarado", async () => {
  const h = await hogar();
  try {
    // ── sin marcas: la cifra de siempre (la Σ del modelo), sin rótulo, y la identidad ya vale ──
    const antes = h.leer().tablero;
    const pjAntes = pagosJson(h);
    assert.equal(antes.hoy_.deuda.total.centavos, 4900000);
    assert.equal(antes.hoy_.deuda.total.supuesto.startsWith("la suma de lo que debe cada tarjeta y cada préstamo hoy"), true);
    assert.equal(antes.hoy_.deuda.pagado, null);
    assert.equal(antes.deuda.pagado, null);
    assert.equal(antes.hoy_.deuda.total.centavos, sumaTrasPagos(pjAntes), "identidad tablero ↔ pagos --json sin marcas");
    assert.deepEqual(antes.deuda.orden.filas.map((f) => f.saldo), pjAntes.plan.orden.filas.map((f) => f.saldo), "sin marcas, el saldo por cuenta es el del orden, tal cual");
    assert.ok(antes.deuda.orden.filas.every((f) => f.pagado === null));
    assert.doesNotMatch(texto(seccion(h.pedir().cuerpo, "hoy")), /tras lo pagado/);

    // ── una marca en Alfa, posterior a su estado: RESTA (lo decide pago-hecho, no el tablero) ──
    marcarEn(h, { etiqueta: "Alfa sint", fecha: "2026-10-05", centavos: 100000, declarado_en: HOY });
    const t = h.leer().tablero;
    const pj = pagosJson(h);
    const [marca] = pj.pagos_hechos;
    assert.equal(marca.efecto, "resta", "la prueba no mediría nada si la marca no restara");
    const alfaPj = pj.fichas.find((f) => f.etiqueta === "Alfa sint");
    assert.equal(alfaPj.deuda_modelo_tras_pagos.centavos, 900000 - 100000);

    // la deuda total baja IGUAL que en pagos --json, y es su Σ (identidad)
    assert.equal(t.hoy_.deuda.total.centavos, sumaTrasPagos(pj));
    assert.equal(antes.hoy_.deuda.total.centavos - t.hoy_.deuda.total.centavos, sumaTrasPagos(pjAntes) - sumaTrasPagos(pj));
    assert.equal(t.hoy_.deuda.total.centavos, 4900000 - 100000);
    assert.match(t.hoy_.deuda.total.supuesto, /después de los pagos que marcaste/);
    assert.deepEqual([t.hoy_.deuda.pagado.estado, t.hoy_.deuda.pagado.fuente, t.hoy_.deuda.pagado.centavos], ["declarado", "declarado", 100000]);
    // el cambio contra la foto se mide desde la deuda tras pagos
    assert.equal(t.hoy_.deuda.cambio.centavos, 4800000 - 5600000);

    // la deuda POR CUENTA: la celda tras pagos del modelo, con lo pagado declarado; las demás, intactas
    const alfa = t.deuda.orden.filas.find((f) => f.etiqueta === "Alfa sint");
    assert.deepEqual(alfa.saldo, alfaPj.deuda_modelo_tras_pagos);
    assert.equal(alfa.pagado.estado, "declarado");
    assert.equal(alfa.pagado.centavos, 100000);
    for (const f of t.deuda.orden.filas.filter((x) => x.etiqueta !== "Alfa sint")) {
      assert.deepEqual(f.saldo, antes.deuda.orden.filas.find((x) => x.etiqueta === f.etiqueta).saldo, f.etiqueta);
      assert.equal(f.pagado, null);
    }

    // el CAMINO es la proyección del modelo, que ya arranca de la deuda tras pagos
    for (const n of t.camino.niveles) {
      const e = pj.plan.escenarios.find((x) => x.nombre === n.nombre);
      const o = e.ordenes.find((x) => x.clave === "recomendado");
      assert.deepEqual(n.calendario.map((c) => c.saldo), (o?.calendario ?? []).map((c) => c.saldo_total), n.nombre);
    }
    const primerSaldo = (tab) => tab.camino.niveles.find((n) => n.elegido).calendario[0]?.saldo.centavos;
    assert.ok(primerSaldo(t) < primerSaldo(antes), "la marca no movió el camino");

    assert.deepEqual(validarTableroHogar(t), []);
    const html = h.pedir().cuerpo;
    // El indicador queda limpio; el detalle de lo pagado va al plegable (recibo 0359), rotulado igual.
    assert.match(texto(seccion(html, "hoy")), /Deuda total hoy calculado ?\$48,000(?![.\d]).*ya restó lo que marcaste ?declarado ?: \$1,000(?![.\d]).*tras lo pagado/);
    assert.match(texto(seccion(html, "t-deuda")), /Los saldos ya restan lo que marcaste como pagado ?declarado ?: Alfa sint \$1,000(?![.\d])/);
  } finally { h.fin(); }
});

test("«YA LO PAGUÉ»: una marca RETIRADA no resta (el tablero vuelve a la cifra de siempre)", async () => {
  const h = await hogar();
  try {
    marcarEn(h, { etiqueta: "Alfa sint", fecha: "2026-10-05", centavos: 100000, declarado_en: HOY, retirado_en: HOY, retiro_motivo: "error-de-captura" });
    const t = h.leer().tablero;
    assert.equal(t.hoy_.deuda.total.centavos, 4900000);
    assert.equal(t.hoy_.deuda.pagado, null);
    assert.equal(t.hoy_.deuda.total.centavos, sumaTrasPagos(pagosJson(h)));
  } finally { h.fin(); }
});

// ── 6 · el gasto libre del mes ─────────────────────────────────────────────────────────────

test("6 · EL GASTO LIBRE DEL MES acumulado contra el tope con banda ±15 %, rotulado PROVISIONAL; sin movimientos, el hueco", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    const s = seccion(h.pedir().cuerpo, "t-mes");
    assert.match(texto(s), /Gasto libre de octubre/);
    assert.match(texto(s), /banda ±15 %/);
    assert.match(texto(s), /PROVISIONAL · 3 filas provisionales \(export de actividad o gasto anotado\)/);
    assert.match(s, /<svg/);
    // LOS RÓTULOS DIRECTOS del diseño (PR 4): «hoy · $X» con su punto y «tope <nivel> $Y» al final de
    // la línea del tope — SIN leyenda y SIN título repetido dentro de la gráfica. Las cifras son las
    // del MODELO (`gastado_mes`, `tope`), redondas (D1 = a).
    const acum = pesosRedondos(t.mes.seguimiento.gastado_mes.centavos);
    const tope = pesosRedondos(t.mes.tope.centavos);
    assert.match(s, new RegExp(`>hoy · ${acum.replace("$", "\\$")}<`), "el rótulo «hoy · $X»");
    assert.match(s, new RegExp(`>tope moderado ${tope.replace("$", "\\$")}<`), "el rótulo «tope moderado $Y»");
    assert.match(s, /<circle[^>]*r="4"[^>]*fill="var\(--t-cut\)"/, "el punto de «hoy»");
    assert.doesNotMatch(s, /<div class="leyenda">/, "sin leyenda: los rótulos nombran las líneas");
    assert.doesNotMatch(s, /<figcaption>/, "sin título repetido dentro de la gráfica");
    // La banda de confianza va ANTES que la gráfica (recibo 0350).
    assert.ok(s.indexOf("PROVISIONAL") < s.indexOf("<svg"), "PROVISIONAL va antes que la gráfica");
  } finally { h.fin(); }
  const g = await hogar("sin-actividad");
  try {
    const s = seccion(g.pedir().cuerpo, "t-mes");
    assert.doesNotMatch(s, /<svg/);
    assert.match(texto(s), /no hay movimientos del mes en curso/);
  } finally { g.fin(); }
});

// ── 7 · lo que espera del capitán ──────────────────────────────────────────────────────────

test("7 · LO QUE ESPERA DE TI: sólo CONTEOS y cada chip es un ENLACE a su pantalla (recibo 0359); una lectura que falla es «?», jamás un cero", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    assert.equal(t.espera.propuestas.n, 0, "una bitácora sin propuestas: se miró y no hay");
    assert.ok(Number.isInteger(t.espera.preguntas.n));
    const s = seccion(h.pedir().cuerpo, "t-espera");
    assert.doesNotMatch(texto(s), RE_MONTO, "ni un monto");
    assert.match(texto(s), /Alertas y pendientes/);
    // Sin un comando: los chips enlazan (las preguntas de la entrevista no tienen pantalla: palabras).
    assert.doesNotMatch(s, /<code>|sh ops\//);
    assert.doesNotMatch(s, /propuestas del asesor por aplicar/);
    assert.match(s, /<li class="chip"><span class="chip-in"><b class="n">\d+<\/b><span class="t">preguntas abiertas de la entrevista<\/span><\/span><\/li>/);
    assert.match(s, /<form method="post" action="\/registro">[^]*?name="pendiente" value="p-[a-f0-9]{64}"><button type="submit"><b class="n">9<\/b><span class="t">de 25 campos del registro sin verificar →<\/span>/);
    // P8 (recibo 0426): el chip lleva a «Diferido a meses» de su tarjeta; con cero no es una alerta.
    assert.equal(t.espera.sin_diferido, 0);
    assert.doesNotMatch(s, /sin diferido a meses medido/);
    assert.match(seccionEspera({ ...t, espera: { ...t.espera, sin_diferido: 1 } }, { enlaces: { diferido: "/registro#pap-diferido" } }), /<a href="\/registro#pap-diferido"><b class="n">1<\/b><span class="t">tarjeta\(s\) sin diferido a meses medido →<\/span><\/a>/);
    assert.match(s, /<a href="\/registro"><b class="n">\?<\/b><span class="t">estados de cuenta por cargar →<\/span><small class="porque">[^<]+<\/small><\/a>/, "sin raíz de estados la cobertura es ciega y se dice por qué, en palabras");

    const ilegible = construirTableroHogar({ modelo: h.leer().modelo, asesor: { propuestas: { ok: false, motivo: "propuestas-fuera-del-arbol" }, censo: { ok: false, motivo: "censo-ilegible" } } });
    const s2 = seccionEspera(ilegible, {});
    assert.match(s2, /<b class="n">\?<\/b><span class="t">propuestas del asesor por aplicar<\/span><small class="porque">No pude leer lo que dejó el asesor\.<\/small>/);
    assert.match(s2, /<b class="n">\?<\/b><span class="t">preguntas abiertas de la entrevista<\/span><small class="porque">No pude leer lo que dejó el asesor\.<\/small>/);
  } finally { h.fin(); }
});

// ── el diseño aprobado: tres bloques, dos estados vacíos, la tarjeta de nivel resaltada ─────────

test("DISEÑO: tres bloques con encabezado y subtítulo — Hoy · Este mes · A futuro — cada uno con su par lado a lado y su panel a todo lo ancho", async () => {
  const h = await hogar();
  try {
    const html = h.pedir().cuerpo;
    assert.deepEqual([...html.matchAll(/data-bloque="([^"]+)"/g)].map((m) => m[1]), ["hoy", "nivel", "mes", "futuro"]);
    const esperado = {
      hoy: ["Hoy", "disponible, próximos pagos y alertas", ["hoy", "t-proximos"], "t-espera"],
      mes: ["Este mes", "ingresos y gastos, presupuesto por categoría y ritmo de gasto", ["t-gasto", "t-presupuesto"], "t-mes"],
      futuro: ["A futuro", "deudas, estrategia y proyección de liquidación", ["t-deuda", "t-camino"], "t-metas"],
    };
    for (const [id, [titulo, sub, lado, ancho]] of Object.entries(esperado)) {
      const b = bloqueDe(html, id);
      assert.match(b, new RegExp(`<h2 id="b-${id}">${titulo}</h2><span>${sub}</span>`), id);
      assert.deepEqual(ordenDeSecciones(b), [...lado, ancho], id);
      // El par va en la rejilla de dos columnas; el ancho, fuera de ella.
      const g = b.indexOf('<div class="grid2">');
      assert.ok(g >= 0 && g < b.indexOf(`data-seccion="${lado[0]}"`), `${id}: el par va en .grid2`);
    }
    // La cabecera: la ceja del mes y la quincena, y el selector, antes del primer bloque.
    assert.ok(html.indexOf('data-bloque="hoy"') < html.indexOf('data-seccion="nivel"') && html.indexOf('data-seccion="nivel"') < html.indexOf('data-bloque="mes"'));
    // D-R2 enmienda D-F (GO 2026-11-05): la cabecera dice la ventana ENTRE PAGOS.
    assert.match(texto(html), /Hogar · octubre 2026 · entre pagos del 25 sep al 9 oct/);
    assert.match(texto(html), /próximo pago 10 oct/);
    // Los paneles de un bloque se titulan h3 (el bloque es el h2).
    assert.match(seccion(html, "t-proximos"), /<h3 id="t-proximos">Próximos 7 días<\/h3>/);
    assert.match(CSS_TABLERO, /\.tablero \.grid2\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
    assert.match(CSS_TABLERO, /@media \(max-width:760px\)\{[^]*\.tablero \.grid2,\.tablero \.freedom\{grid-template-columns:minmax\(0,1fr\)\}/);
  } finally { h.fin(); }
});

test("DISEÑO: la cabecera (recibos 0357 y 0449) — ceja → «Tablero del hogar» → los tres actos de cada día en UNA fila; el selector de nivel ya no vive en ella", async () => {
  const h = await hogar();
  try {
    const p = h.pedir().cuerpo;
    const i = p.indexOf('<header class="k-cabeza">');
    assert.ok(i >= 0 && i < p.indexOf('class="tablero"'), "la cabeza del kit abre la página, antes del tablero");
    const cab = p.slice(i, p.indexOf("</header>", i));
    const ceja = cab.indexOf('<p class="k-ceja">'), h1 = cab.indexOf("<h1>Tablero del hogar</h1>");
    assert.ok(ceja >= 0 && ceja < h1, "ceja, luego el título");
    assert.match(texto(cab.slice(ceja, h1)), /Hogar · octubre 2026/);
    assert.doesNotMatch(cab, /k-selector|data-fijar/, "el selector de nivel salió de la cabeza");
    const atajos = p.slice(p.indexOf('<nav class="k-atajos"'), p.indexOf("</nav>", p.indexOf('<nav class="k-atajos"')));
    assert.deepEqual([...atajos.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]), ["Ya lo pagué", "Anotar gasto", "Tu semana"], "los actos de cada día, a un toque");
    assert.equal((p.match(/<h1>/g) ?? []).length, 1, "un solo h1");
    assert.ok(!p.includes('class="cab"') && (p.match(/Hogar · octubre 2026/g) ?? []).length === 1, "la ceja va UNA vez, arriba");
    assert.match(CSS_KIT, /\.k-atajos a\{[^}]*min-height:var\(--ctl\)/, "cada atajo se toca con el pulgar");
    assert.match(CSS_KIT, /@media \(max-width:760px\)\{\.k-cabeza\{flex-direction:column/);
  } finally { h.fin(); }
});

test("Dashboard overview: the daily range, pay-period limit and supporting figures stay distinct", async () => {
  const h = await hogar();
  try {
    const today = seccion(h.pedir().cuerpo, "hoy");
    const limit = today.slice(today.indexOf('data-kpi="quincena"'), today.indexOf('class="datos"'));
    assert.match(today, /<h3[^>]*>Ya no hay libre en los 4 días que quedan<\/h3>/);
    assert.match(texto(today), /Te pasas, por día, entre\$89 y \$121/);
    assert.match(today, /esto no es un permiso para gastar/);
    assert.match(limit, /aria-label="Llevas \$1,500 de \$1,080 \(138\.9 % del tope\)\. Exceso: \$420\."/);
    assert.deepEqual(judgementChips(today.split("<details")[0]), ["bad"], "the warning precedes every closed disclosure");
    assert.match(limit, /left:72%[^>]*><b>tope \$1,080/);
    assert.match(limit, /left:100%[^>]*><b>llevas \$1,500/);
    const model = h.leer().tablero, q = model.hoy_.quincena;
    const withSpent = (gastado) => seccionHoy({ ...model, hoy_: { ...model.hoy_, quincena: { ...q, gastado, ...estadoDeQuincena(gastado.centavos, q.tope.centavos) } } }, undefined, { overview: true });
    assert.match(withSpent({ ...q.gastado, centavos: 0 }), /aria-label="Llevas \$0 de \$1,080 \(0 % del tope\)/);
    assert.match(withSpent({ ...q.gastado, centavos: 0 }), /La diferencia no es un permiso para gastar/);
    assert.doesNotMatch(withSpent({ estado: "sin-dato", motivo: "sin-actividad-del-mes" }), /role="img" aria-label="Llevas/);
    assert.deepEqual([...today.matchAll(/class="k-stamp">([^<]+)/g)].map(m => m[1]), ["calculado", "calculado", "proyección"]);
    assert.deepEqual([...today.matchAll(/data-kpi="([^"]+)"/g)].map(m => m[1]), ["quincena", "a-deuda", "deuda", "libre"]);
    assert.match(today, /ingreso − necesario − libre conservado/);
    assert.match(today, /<details class="de-donde"><summary>De dónde sale cada cifra<\/summary>/);
    assert.match(texto(today.split('class="de-donde"')[1]), /Rango ±15 % · nivel moderado/);
  } finally { h.fin(); }
});
