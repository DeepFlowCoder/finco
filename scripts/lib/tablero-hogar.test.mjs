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
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY, CENTINELA_DESC, METAS_SINT } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger, guardarDeclaracion } from "./ledger.mjs";
import { manejar, hrefNivel } from "./app-local/app.mjs";
import { juzgar } from "./app-local/portero.mjs";
import { RUTAS, RUTA_DE_ENTRADA, RUTAS_DE_ENTRADA, PASO_CONFIRMAR_UN_DATO, validarEstado } from "./app-local/contrato.mjs";
import { A_LAS_TAREAS } from "./app-local/pantallas/tablero.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import {
  construirTableroHogar, validarTableroHogar, estadoDeQuincena, nivelDelTablero, moverMes,
  UMBRAL_CERCA_PCT, VERSION_TABLERO, ESTADOS_DE_QUINCENA, MOTIVOS_DEL_TABLERO, MOTIVOS_DE_CATEGORIAS,
} from "./tablero-hogar-modelo.mjs";
import { tableroCompacto, tableroCompleto, seccionEspera, seccionPresupuesto, CARAS_DE_LO_LIBRE, CARAS_DE_META, veredictoDeLoLibre, mesCorto } from "./tablero-hogar-pantalla.mjs";
import { renderPagos } from "./pagos-pantalla.mjs";
import { NOMBRES_DE_CIFRA, nombreDeCifra } from "./nombres-del-hogar.mjs";
import { manejarPagos, crearPuerta } from "./pagos-app.mjs";
import { proyectarSinMontos } from "./pagos-contrato.mjs";
import { CSS_TABLERO, CSS_KIT, pesosRedondos } from "./pagina-local.mjs";
import { marcarDirecto } from "./pago-hecho-sintetico.mjs";
import { progresoDeHorizonte, VEREDICTOS_DE_HORIZONTE } from "./progreso-horizonte.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");

/** Un hogar sembrado en un temporal, con todo lo que la app necesita. Se borra con `fin()`. */
async function hogar(variante = "completo", { declaraciones = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tablero-hogar-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante });
  if (declaraciones.length) {
    const l = openLedger(db);
    for (const d of declaraciones) guardarDeclaracion(l, d);
    l.close();
  }
  const ctx = {
    rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
  };
  const pedir = (consulta = {}) => manejar({ metodo: "GET", ruta: RUTAS.tablero, consulta, ctx });
  const leer = (o = {}) => leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, bitacora: ctx.bitacora, ...o });
  return { dir, db, ctx, pedir, leer, fin: () => rmSync(dir, { recursive: true, force: true }) };
}

/** El HTML de UNA sección (hasta la siguiente): las aserciones no pueden medir la página entera. */
function seccion(html, id) {
  const i = html.indexOf(`data-seccion="${id}"`);
  assert.ok(i >= 0, `la sección ${id} no está`);
  const j = html.indexOf("data-seccion=", i + 10);
  return html.slice(i, j < 0 ? undefined : j);
}
/** El HTML de UN bloque del tablero (`data-bloque`), hasta el siguiente. */
function bloqueDe(html, id) {
  const i = html.indexOf(`data-bloque="${id}"`);
  assert.ok(i >= 0, `el bloque ${id} no está`);
  const j = html.indexOf("data-bloque=", i + 10);
  return html.slice(i, j < 0 ? undefined : j);
}
/** Los `data-seccion` en el orden del documento. */
const ordenDeSecciones = (html) => [...html.matchAll(/data-seccion="([^"]+)"/g)].map((m) => m[1]);
/** El texto visible (sin `<style>`, sin etiquetas; las etiquetas se BORRAN, no se cambian por espacios). */
const texto = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");
const RE_MONTO = /\$\d/;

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
    assert.match(s, /Lo libre de la quincenaYa no hay libre, en los 4 día\(s\) que quedan/);
    assert.match(s, /PROVISIONAL ?3 fila\(s\) provisionales \(export de actividad o gasto anotado\)/, "lo provisional se sigue diciendo, en el plegable");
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
    assert.match(s, />ingreso \$60,000</, "el rótulo directo de la línea de ingreso");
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

test("3a-diseño · el mes EN CURSO se dibuja al 55 % con «*» y SIN caja punteada; la caja es de los huecos (sin datos, a medio ingerir)", async () => {
  const h = await hogar();
  try {
    const s = seccion(h.pedir().cuerpo, "t-gasto");
    // 2026-10 es el mes en curso del hogar sintético y SÍ tiene datos: barras al 55 %, nunca caja.
    const oct = s.indexOf(">oct*<");
    assert.ok(oct >= 0);
    assert.match(s.slice(0, oct), /opacity="0\.55"/, "las barras del mes en curso van al 55 %");
    // Las cajas punteadas quedan para los meses sin movimientos (may, jun) — el hueco se dibuja hueco.
    const cajas = s.match(/stroke-dasharray="4 3"/g) ?? [];
    assert.equal(cajas.length, 2 * 2, "sólo los dos meses sin datos llevan la caja punteada (la gráfica va en dos tamaños)");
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
    const html = v.pedir().cuerpo;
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
    assert.match(texto(seccion(html, "hoy")), /Deuda total hoy ?\$48,000(?![.\d]).*ya restó lo que marcaste ?declarado ?: \$1,000(?![.\d]).*tras lo pagado/);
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
    assert.match(texto(s), /PROVISIONAL · 3 fila\(s\) provisionales \(export de actividad o gasto anotado\)/);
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
    assert.match(CSS_KIT, /\.k-atajos a\{[^}]*min-height:44px/, "cada atajo se toca con el pulgar");
    assert.match(CSS_KIT, /@media \(max-width:760px\)\{\.k-cabeza\{flex-direction:column/);
  } finally { h.fin(); }
});

test("DISEÑO: la tarjeta de hoy — el rango grande a la izquierda, la quincena con su barra a la derecha, y bajo una línea los tres datos y la pastilla de punto", async () => {
  const h = await hogar();
  try {
    const s = seccion(h.pedir().cuerpo, "hoy");
    const arriba = s.indexOf('class="hoy-arriba"'), izq = s.indexOf('class="izq"'), quin = s.indexOf('data-kpi="quincena"'), datos = s.indexOf('class="datos"');
    assert.ok(arriba >= 0 && arriba < izq && izq < quin && quin < datos, "rango, luego quincena, en la fila de arriba; los datos debajo");
    assert.deepEqual([...s.slice(datos).matchAll(/data-kpi="([^"]+)"/g)].map((m) => m[1]), ["a-deuda", "deuda", "libre"]);
    assert.match(s.slice(quin, datos), /class="barra /, "la barra va con la quincena");
    assert.ok(s.indexOf('class="pills"') > datos, "la pastilla de estado va al final");
    assert.match(texto(s.slice(datos)), /A deudas al mes en el plan calculado/, "la etiqueta de origen junto a la cifra");
    // La pastilla es PUNTO + palabra, sin glifo (recibo 0359); cada indicador, UNA línea de glosa.
    assert.match(s, /<span class="pill pasado"><i class="pto" aria-hidden="true"><\/i>Esta quincena te pasaste del tope<\/span>/);
    assert.match(s, /<div class="s">ingreso − necesario − libre conservado<\/div>/);
    const visible = s.slice(0, s.indexOf("<details"));
    assert.doesNotMatch(visible, /rango ±|Entre tus pagos declarados|Piso de caja|gasto libre conservado − apartados|PROVISIONAL|✓|◐|✕/,
      "los párrafos extra y el glifo no están a la vista: van al plegable");
    // Los supuestos y el detalle quedan plegados, sin JavaScript.
    assert.match(s, /<details class="de-donde"><summary>De dónde sale cada cifra<\/summary>/);
    assert.match(texto(s.slice(s.indexOf("<details"))), /Rango ±15 % · nivel moderado/);
    assert.match(CSS_TABLERO, /\.tablero \.datos\{[^}]*border-top:1px solid var\(--t-linea\)/);
  } finally { h.fin(); }
});

test("6b · PRESUPUESTO POR CATEGORÍA: el renglón juez ES `mes.tope` (el mismo objeto) y las referencias libres lo suman, al nivel que se mira", async () => {
  const h = await hogar("categorias");
  try {
    for (const nivel of ["conservador", "moderado", "agresivo"]) {
      const t = h.leer({ nivel }).tablero;
      const c = t.categorias;
      assert.equal(c.motivo, null);
      assert.equal(c.nivel, nivel);
      assert.equal(c.juez.tope, t.mes.tope, "el juez del desglose no es otro número: es el MISMO objeto");
      const filas = [...c.libres, c.sin_categoria, ...c.no_recorta];
      assert.equal(filas.reduce((a, f) => a + f.referencia_libre.centavos, 0), t.mes.tope.centavos, `${nivel}: Σ referencias libres = tope`);
      for (const f of c.no_recorta) assert.equal(f.referencia_libre.centavos, 0, "lo necesario y la deuda no se recortan");
      for (const f of filas) assert.ok(["encima", "dentro"].includes(f.direccion));
    }
    // La referencia SIGUE al `?nivel=`: al bajar el nivel bajan juntas (y lo necesario no se mueve).
    const ref = (nivel, id) => h.leer({ nivel }).tablero.categorias.libres.find((f) => f.categoria === id).referencia.centavos;
    assert.ok(ref("agresivo", "gasto.restaurantes") < ref("moderado", "gasto.restaurantes"));
    assert.ok(ref("moderado", "gasto.restaurantes") < ref("conservador", "gasto.restaurantes"));
    const fijo = (nivel) => h.leer({ nivel }).tablero.categorias.no_recorta.map((f) => f.referencia.centavos);
    assert.deepEqual(fijo("agresivo"), fijo("conservador"));
    // Y la vista cambia con el enlace: «agresivo» en el subtítulo.
    assert.match(texto(seccion(h.pedir({ nivel: "agresivo" }).cuerpo, "t-presupuesto")), /lo que el nivel agresivo le deja/);
  } finally { h.fin(); }
});

test("6b · la pantalla: juez con SU palabra, 4 categorías + sin categoría a la vista, lo demás plegado, y la proporción sin categoría en los dos lados", async () => {
  const h = await hogar("categorias");
  try {
    const s = seccion(h.pedir().cuerpo, "t-presupuesto");
    const tx = texto(s);
    assert.match(tx, /lo gastado contra lo que el nivel moderado le deja a cada categoría · oct 2026, en curso/);
    assert.match(s, /data-juez="libre-del-mes"/);
    assert.match(tx, /Lo libre del mes/);
    assert.match(tx, /Es el mismo tope del gasto libre del mes: no es otro número/);
    const visibles = s.slice(0, s.indexOf("<details")).match(/data-categoria="([^"]+)"/g).map((x) => x.slice(16, -1));
    assert.deepEqual(visibles, ["gasto.viajes", "gasto.restaurantes", "gasto.compras", "gasto.entretenimiento", "sin-categoria"],
      "4 libres ordenadas por referencia y, al final, sin categoría");
    assert.match(s, /<summary>4 categoría\(s\) libre\(s\) más<\/summary>/);
    assert.match(s, /<summary>Lo que no se recorta: necesario y deuda<\/summary>/);
    assert.match(tx, /Sin categoría\s*cuenta 50 % como libre \(por defecto\) · nunca se reparte/);
    assert.match(tx, /Sin categoría: 3 % del gasto del mes · 3\.5 % en la ventana\. Lo gastado por categoría es un piso/);
    assert.match(tx, /PROVISIONAL · 5 fila\(s\) provisionales \(export de actividad o gasto anotado\)/);
    assert.match(tx, /Viajes\s*recortable/);
    assert.match(tx, /Suscripciones\s*mixto · 50 % necesario/);
    // LA FORMA DE BARRAS del mockup de Presupuesto (PR 4): «$gastado de $referencia», la raya de la
    // referencia y la dirección en palabras; el comando va plegado (§3.6), la leyenda cierra el panel.
    assert.match(tx, /\$2,600 de \$1,260\s*arriba de su referencia/);
    assert.match(s, /<span class="ref" style="left:/);
    assert.match(tx, /Recortable.*Mixto.*Sin categoría.*su referencia/, "la leyenda de la forma de barras");
    assert.doesNotMatch(s.slice(0, s.indexOf('<details class="de-donde"')), /sh ops\//, "ningún comando a la vista");
    // T2 (recibo 0390): el plegable dice la CUENTA del tope y de dónde sale lo gastado, sin comando.
    assert.match(tx, /La cuenta: Tope del gasto libre del mes/);
    assert.match(tx, /Lo gastado por categoría sale de cómo categorizaste cada movimiento/);
  } finally { h.fin(); }
});

test("6b · SABOTAJE: una pastilla (semáforo) por categoría ⇒ ROJO — la pastilla vive SÓLO en el renglón juez; la palabra, sólo con límite propio", async () => {
  const h = await hogar("categorias", { declaraciones: [{ clase: "limite-categoria", sujeto: "gasto.viajes", mes: "2026-10", centavos: 100000, declarado_en: HOY }] });
  try {
    const s = seccion(h.pedir().cuerpo, "t-presupuesto");
    assert.equal((s.match(/class="pill /g) ?? []).length, 0, "sin pastilla: la única de la pantalla es la de la quincena (A2)");
    for (const li of s.match(/<li data-categoria=[\s\S]*?<\/li>/g)) {
      assert.doesNotMatch(li, /data-categoria="gasto\.viajes"/.test(li) ? /class="pill|barra (dentro|cerca|pasado)/i : /class="pill|barra (dentro|cerca|pasado)|te pasaste|cerca del tope|vas dentro/i, "una categoría no lleva pastilla ni barra de color; la palabra sólo con límite propio");
    }
    assert.match(s, /class="juez-palabra" data-estado="pasado">✕ En [a-z]+ te pasaste del tope/, "el juez sí lleva su palabra, con su ventana");
    assert.match(s, /class="barra pista c-discrecional"/, "las barras de categoría son NEUTRAS, del color de su cubeta");
  } finally { h.fin(); }
});

test("6b · SIN montos: los nombres en su orden y la palabra del juez; ni un centavo, ni una barra (centinela)", async () => {
  const h = await hogar("categorias");
  try {
    const t = h.leer().tablero;
    const sin = proyectarSinMontos(t);
    assert.doesNotMatch(JSON.stringify(sin.categorias), /centavos/);
    assert.deepEqual(validarTableroHogar(sin), []);
    const s = seccionPresupuesto(sin, { montos: false });
    assert.doesNotMatch(texto(s), RE_MONTO);
    assert.doesNotMatch(s, /class="barra/);
    assert.doesNotMatch(texto(s), /2,600\.00|2600/, "el centinela (lo gastado en viajes del mes) no sale");
    assert.match(texto(s), /Viajes/);
    assert.match(texto(s), /En [a-z]+ te pasaste del tope/);
    assert.match(texto(seccionPresupuesto(t, { montos: true })), /\$2,600(?![.\d])/, "control: con montos, el centinela sí sale");
  } finally { h.fin(); }
});

test("6b · el mes comparado se rotula: sin actividad del mes es el último cerrado; sin gasto medido, un HUECO nombrado (no el vacío de antes)", async () => {
  const h = await hogar("sin-actividad");
  try {
    const t = h.leer().tablero;
    assert.equal(t.categorias.comparado.tipo, "ultimo-cerrado");
    assert.equal(t.categorias.comparado.mes, "2026-09");
    assert.match(texto(seccion(h.pedir().cuerpo, "t-presupuesto")), /sep 2026, último mes cerrado/);
  } finally { h.fin(); }
  const v = await hogar("vacio");
  try {
    const t = v.leer().tablero;
    assert.ok(MOTIVOS_DE_CATEGORIAS.includes(t.categorias.motivo));
    const s = seccion(v.pedir().cuerpo, "t-presupuesto");
    assert.match(s, /class="hueco-g">⊘ /);
    assert.doesNotMatch(s, /vacio-e|Configura límites/, "sin límites propios no hay nada que configurar: la propuesta es de finco");
  } finally { v.fin(); }
});

test("6b · el validador EXIGE filas o un motivo CERRADO (desde la versión 3)", async () => {
  const h = await hogar("categorias");
  try {
    const t = h.leer().tablero;
    assert.ok(t.version >= 3);
    assert.deepEqual(validarTableroHogar(t), []);
    assert.ok(validarTableroHogar({ ...t, categorias: { motivo: null } }).includes("categorias:sin-filas-ni-motivo"));
    assert.ok(validarTableroHogar({ ...t, categorias: { motivo: "sin-limites-por-categoria", glosa: "x" } }).includes("categorias.motivo:fuera-de-vocabulario"));
    assert.ok(validarTableroHogar({ ...t, categorias: { ...t.categorias, juez: { ...t.categorias.juez, estado: "rojo" } } }).includes("categorias.juez.estado:fuera-de-vocabulario"));
  } finally { h.fin(); }
});

test("6b · FC-Entry 058 (retira D2 = a): el teléfono nombra sólo categorías con límite propio cerca o pasadas, con o sin montos; el desglose se queda en la Mac", async () => {
  const h = await hogar("limites");
  try {
    for (const montos of [true, false]) {
      const c = tableroCompacto(h.leer({ asesor: false }).tablero, { montos });
      assert.doesNotMatch(c, /t-presupuesto|data-juez/, "el presupuesto por categoría se queda en la Mac");
      assert.deepEqual([...c.matchAll(/(?:data-limite="(\w+)" )?data-categoria="([^"]+)"/g)].map((x) => `${x[1]} ${x[2]}`), ["pasado gasto.viajes", "pasado gasto.entretenimiento", "cerca gasto.restaurantes"]);
    }
  } finally { h.fin(); }
});

/** Una lista de `progresoDeHorizonte` a mano (PURO): metas sin cuenta, avance 0 por flujos. */
const horizonte = (...metas) => ({
  ok: true,
  lista: progresoDeHorizonte({
    hoy: HOY,
    metas: metas.map((o, i) => ({ etiqueta: `M${i} sint`, target_centavos: 120000, deadline: "2027-09", orden: i + 1, depende_de: null, estado: "activa", cuenta: null, ...o })),
  }),
});
/** El modelo con el mes libre del recomendado movido a `mes` en TODOS los niveles (sólo esa fecha). */
function conLibreEn(modelo, mes) {
  const m = structuredClone(modelo);
  for (const e of m.plan.escenarios) for (const o of e.ordenes) if (o.clave === "recomendado") o.libre_en = mes;
  return m;
}

test("M3 · sin metas: el ESTADO VACÍO del diseño SIN comando (va plegado, PR 5) y sin comando en el teléfono; la referencia del colchón del plan sigue, en el plegable", async () => {
  const h = await hogar();
  try {
    const r0 = h.leer();
    const t = r0.tablero;
    assert.deepEqual([t.metas.leidas, t.metas.lista.length, t.metas.choque], [true, 0, null]);
    const s = seccion(h.pedir().cuerpo, "t-metas");
    assert.match(s, /<div class="vacio-e" data-vacio="sin-metas"><b>Define tu primera meta de ahorro<\/b><span>Aquí aparecerá su objetivo, su avance y lo que pide al mes\.<\/span><\/div>/);
    assert.doesNotMatch(s.replace(/<details class="de-donde">[\s\S]*<\/details>/, ""), /sh ops\//, "ningún comando fuera del plegable");
    // T2 (recibo 0390): el plegable dice dónde se define, sin comando (un plegable no muestra ids).
    assert.match(s, /<details class="de-donde"><summary>De dónde sale cada cifra<\/summary>[\s\S]*Tu primera meta se crea en la Mac/, "dónde se define queda a un toque");
    // La referencia del colchón es el MISMO objeto del plan (D6: M4 es quien lo cambia, no esto).
    assert.equal(t.metas.colchon.previo, r0.modelo.plan.presupuesto.colchon.previo);
    assert.equal(t.metas.colchon.objetivo, r0.modelo.plan.presupuesto.colchon.objetivo);
    assert.match(s, /data-colchon="plan"/);
    assert.match(texto(s), /El plan ya aparta un colchón: \$7,075 antes de acelerar \(1 mes\(es\) de abono al nivel moderado\), y hasta \$14,150 en paralelo con el 10 % del abono\. Hoy lo fija la regla del plan, no una meta\./);
    const tel = seccion(tableroCompacto(h.leer({ asesor: false }).tablero, { montos: true }), "t-metas");
    assert.match(texto(tel), /Todavía no hay metas de ahorro ?Se definen en la Mac\./);
    assert.doesNotMatch(tel, /sh ops\/|data-colchon/, "en el teléfono ni el comando ni el colchón");
  } finally { h.fin(); }
});

test("M4 · D6 = a: con una meta `colchon`, la referencia del colchón la FIJA la meta (su objetivo, lo apartado descontado) y la sección lo dice", async () => {
  const h = await hogar();
  try {
    const antes = h.leer().tablero.metas.colchon;
    assert.equal(antes.fuente, "regla");
    const l = openLedger(h.db);
    l.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, sesion_id) VALUES (?,?,?,?)").run("Ahorro sint", "banco-sint", 200000, "s1");
    l.prepare("INSERT INTO meta (etiqueta, target_centavos, estado, cuenta, sesion_id) VALUES (?,?,?,?,?)").run("colchon", 2500000, "activa", "Ahorro sint", "s1");
    l.close();
    const r = h.leer();
    const c = r.tablero.metas.colchon;
    assert.deepEqual(validarTableroHogar(r.tablero), []);
    assert.deepEqual([c.fuente, c.meta, c.objetivo.estado, c.objetivo.centavos], ["meta", "colchon", "declarado", 2500000], "la declaración gana a la regla");
    assert.equal(c.previo, r.modelo.plan.presupuesto.colchon.previo, "el MISMO objeto del plan");
    assert.equal(r.modelo.plan.presupuesto.colchon.apartado.centavos, 200000, "lo apartado es el saldo de su cuenta (M2)");
    assert.ok(c.meses_previos <= antes.meses_previos, "lo apartado descuenta, jamás suma meses");
    assert.match(texto(seccion(h.pedir().cuerpo, "t-metas")), /Lo fija tu meta colchon, y lo ya apartado en ella cuenta\./);
  } finally { h.fin(); }
});

test("M3 · las metas del libro: el VEREDICTO de progresoDeHorizonte en su orden, las no activas al final y atenuadas, cada cifra una Celda", async () => {
  const h = await hogar("metas");
  try {
    const r = h.leer();
    const t = r.tablero;
    assert.deepEqual(validarTableroHogar(t), []);
    assert.equal(t.version, VERSION_TABLERO);
    assert.deepEqual(t.metas.lista.map((x) => [x.etiqueta, x.veredicto, x.activa]), [
      ["Colchon sint", "pide-aporte", true], ["Viaje sint", "pide-aporte", true], ["Casa sint", "sin-objetivo", true],
      ["Auto sint", "en-espera", true], ["Depto sint", "en-espera", true], ["Pausa sint", "no-activa", false],
    ]);
    assert.deepEqual(METAS_SINT.map((m) => m[0]).sort(), t.metas.lista.map((x) => x.etiqueta).sort());
    const colchon = t.metas.lista[0];
    // La cascada de la cuenta: 3,000 de 6,000 → pide 3,000 ÷ 6 meses (oct 2026 … mar 2027).
    assert.deepEqual([colchon.avance.centavos, colchon.objetivo.centavos, colchon.aportacion.centavos, colchon.meses_restantes, colchon.progreso_pct], [300000, 600000, 50000, 6, 50]);
    assert.equal(t.metas.lista[1].avance.centavos, 0, "la cuenta ya se la llevó la primera de la cascada");
    // Toda cara de la vista corresponde a un veredicto del vocabulario cerrado, y nada más.
    assert.deepEqual(Object.keys(CARAS_DE_META).sort(), [...VEREDICTOS_DE_HORIZONTE].sort());

    const s = seccion(h.pedir().cuerpo, "t-metas");
    assert.doesNotMatch(s, /data-vacio=/, "con metas, el vacío no se dibuja");
    const tx = texto(s);
    assert.match(tx, /1 · Colchon sint ◐ pide aporte ?plazo mar 2027 · en la cuenta Ahorro sint ?\$3,000 ?de \$6,000 ?~ declarado ?pide \$500 al mes hasta mar 2027/);
    assert.match(s, /aria-label="50 % del objetivo"><i style="width:50%">/);
    assert.match(tx, /3 · Casa sint \? sin objetivo ?sin plazo declarado · 0 movimiento\(s\) categorizado\(s\) ?la meta no tiene objetivo: sin él nada la acerca/);
    assert.match(tx, /4 · Auto sint ⧗ en espera ?.*empieza cuando se alcance Viaje sint/);
    assert.match(s, /<li data-meta="no-activa" class="no-activa"><span class="que"><b>5 · Pausa sint<\/b> <span class="tipo">‖ pausada<\/span>/);
    assert.ok(s.indexOf("Pausa sint") > s.indexOf("Auto sint"), "la pausada va al final");
  } finally { h.fin(); }
});

test("M3 · D-R3 enmienda D5: los apartados bajan el plan; la línea explica las metas exigibles antes del mes libre", async () => {
  const h = await hogar("metas");
  try {
    const r = h.leer();
    const t = r.tablero;
    // En el libro: dos metas piden aporte (500 + 200 al mes) y el plan queda libre en dic 2026.
    assert.equal(t.hoy_.libre.mes, "2026-12");
    assert.deepEqual(t.metas.choque.metas, ["Colchon sint", "Viaje sint"]);
    assert.equal(t.metas.choque.aportacion.centavos, 70000);
    assert.equal(t.metas.choque.a_deuda, t.hoy_.a_deuda.calculado, "lo que va a deuda es el MISMO objeto de «Hoy», no otro número");
    assert.equal(t.metas.choque.libre_en, t.hoy_.libre.mes);
    const s = seccion(h.pedir().cuerpo, "t-metas");
    assert.match(texto(s), /Tus metas con fecha piden \$700 al mes\. Sus apartados ya bajan el margen diario y el abono/);
    assert.doesNotMatch(texto(s), /El plan no cambia/);
    // D-R3 sustituye la identidad de D5: el plan ahora descuenta lo exigible.
    const sin = await hogar();
    try {
      const base = sin.leer().modelo.plan;
      assert.equal(r.modelo.plan.presupuesto.apartados.total.centavos, 70000);
      assert.equal(r.modelo.plan.escenarios[1].a_deuda.centavos, base.escenarios[1].a_deuda.centavos - 70000);
    } finally { sin.fin(); }

    // El «si y sólo si», sobre el constructor PURO.
    const casos = [
      ["pide aporte, hoy antes del mes libre", horizonte({}), "2026-12", true],
      ["pide aporte, el mes libre es el siguiente", horizonte({}), "2026-11", true],
      ["pide aporte, pero el mes libre ya es éste", horizonte({}), "2026-10", false],
      ["pide aporte, el mes libre ya pasó", horizonte({}), "2026-08", false],
      ["ninguna pide: sin plazo, en espera, sin objetivo", horizonte({ deadline: null }, { depende_de: "M0 sint" }, { target_centavos: null }), "2026-12", false],
      ["la única que pediría está pausada", horizonte({ estado: "pausada" }), "2026-12", false],
      ["ya alcanzada", horizonte({ target_centavos: 0 }), "2026-12", false],
      ["vencida", horizonte({ deadline: "2026-09" }), "2026-12", false],
      ["deuda y el plan sin mes libre", horizonte({}), null, true],
    ];
    for (const [que, metas, libre, hay] of casos) {
      const tt = construirTableroHogar({ modelo: conLibreEn(r.modelo, libre), metas });
      assert.deepEqual(validarTableroHogar(tt), [], que);
      assert.equal(tt.metas.choque != null, hay, que);
      assert.equal(/data-choque=/.test(seccion(tableroCompleto(tt, { hrefNivel }), "t-metas")), hay, `${que}: la vista sigue al modelo`);
    }
    // Sin deuda (el hogar vacío) no hay choque aunque una meta pida aporte.
    const v = await hogar("vacio");
    try {
      const tv = construirTableroHogar({ modelo: v.leer().modelo, metas: horizonte({}) });
      assert.deepEqual([tv.metas.lista[0].veredicto, tv.metas.choque], ["pide-aporte", null]);
    } finally { v.fin(); }
  } finally { h.fin(); }
});

test("M3 · sin montos: CERO centavos en la proyección y ni un monto en las dos superficies; el teléfono lleva SÓLO las metas activas, una línea cada una que la nombra", async () => {
  const h = await hogar("metas");
  try {
    const r = h.leer({ asesor: false });
    const sinM = proyectarSinMontos(r.tablero);
    assert.deepEqual(validarTableroHogar(sinM), []);
    assert.doesNotMatch(JSON.stringify(sinM.metas), /centavos/);
    assert.doesNotMatch(JSON.stringify(sinM), /centavos/);
    const app = seccion(tableroCompleto(r.tablero, { hrefNivel, montos: false }), "t-metas");
    assert.doesNotMatch(texto(app), RE_MONTO);
    assert.doesNotMatch(app, /class="barra/, "la barra es una proporción de dos montos");
    assert.match(app, /data-choque="si"/, "sin montos el choque se sigue diciendo");

    const tel = seccion(tableroCompacto(r.tablero, { montos: false }), "t-metas");
    assert.doesNotMatch(texto(tel), RE_MONTO);
    assert.doesNotMatch(texto(tel), /%|·····/, "sin montos ni el porcentaje ni la cifra apagada: el nombre y la palabra");
    const lineas = [...tel.matchAll(/<li data-meta="([^"]+)">(.*?)<\/li>/g)].map((m) => [m[1], texto(m[2])]);
    assert.deepEqual(lineas, [
      ["pide-aporte", "Colchon sint ◐ pide aporte"], ["pide-aporte", "Viaje sint ◐ pide aporte"],
      ["sin-objetivo", "Casa sint ? sin objetivo"], ["en-espera", "Auto sint ⧗ en espera"], ["en-espera", "Depto sint ⧗ en espera"],
    ], "la pausada no va al teléfono");
    assert.doesNotMatch(tel, /data-choque|data-colchon|sh ops\//, "en el teléfono la meta va sin choque ni colchón (lo que FC-Entry 058 conserva de D2 = a)");

    const con = texto(seccion(tableroCompacto(r.tablero, { montos: true }), "t-metas"));
    assert.match(con, /Colchon sint ◐ pide aporte · 50 % · pide \$500\/mes/);
    assert.match(con, /Viaje sint ◐ pide aporte · 0 % · pide \$200\/mes/);
  } finally { h.fin(); }
});

test("M5 · D7 = a: `libre-de-deudas` se resuelve contra el camino del NIVEL que se mira — inicio = su mes libre, fecha = su abono liberado; cambiar ?nivel= MUEVE la fecha", async () => {
  const h = await hogar("metas");
  try {
    const vistas = {};
    for (const nivel of ["conservador", "moderado", "agresivo"]) {
      const t = h.leer({ nivel }).tablero;
      assert.deepEqual(validarTableroHogar(t), [], nivel);
      const x = t.metas.lista.find((m) => m.etiqueta === "Depto sint");
      assert.equal(x.veredicto, "en-espera", `${nivel}: mientras haya deuda, espera`);
      assert.equal(x.tras_deuda.nivel, nivel);
      assert.equal(x.tras_deuda.inicio, t.hoy_.libre.mes, `${nivel}: el mes de inicio ES el mes libre de ESE nivel`);
      assert.equal(x.tras_deuda.abono, t.hoy_.a_deuda.calculado, `${nivel}: el abono es el MISMO objeto de «Hoy», no otro número`);
      vistas[nivel] = x.tras_deuda.fecha_estimada;
      assert.ok(!t.metas.choque.metas.includes("Depto sint"), "una meta que espera a la deuda no pide aporte ni choca");
      const s = seccion(h.pedir({ nivel }).cuerpo, "t-metas");
      assert.match(texto(s), new RegExp(`6 · Depto sint ⧗ en espera.*empieza cuando quedes libre de deudas \\(dic 2026\\) · con lo de «a deudas al mes en el plan» \\(\\$[\\d,]+, nivel ${nivel}\\) llega en `));
    }
    // D-R3 enmienda D5: el abono liberado ya descuenta los apartados de las otras metas.
    assert.deepEqual(vistas, { conservador: "2028-07", moderado: "2028-06", agresivo: "2028-06" }, "el nivel mueve la fecha después de apartados");
    assert.match(texto(seccion(h.pedir({ nivel: "agresivo" }).cuerpo, "t-metas")), /llega en jun 2028/);

    // Sobre el constructor PURO: mover sólo el mes libre mueve el inicio y la fecha, mes a mes.
    const modelo = h.leer().modelo;
    const base = construirTableroHogar({ modelo: conLibreEn(modelo, "2027-04"), metas: metasDepto(modelo) });
    const td = base.metas.lista.find((m) => m.etiqueta === "D sint").tras_deuda;
    assert.deepEqual([td.inicio, td.fecha_estimada], ["2027-04", "2027-05"]);
    // Sin mes libre (con deuda): ni inicio ni fecha, un hueco nombrado — en la vista también.
    const sin = construirTableroHogar({ modelo: conLibreEn(modelo, null), metas: metasDepto(modelo) });
    const tdS = sin.metas.lista.find((m) => m.etiqueta === "D sint").tras_deuda;
    assert.deepEqual([tdS.motivo, tdS.inicio, tdS.fecha_estimada], ["sin-mes-libre", null, null]);
    assert.deepEqual(validarTableroHogar(sin), []);
    assert.match(texto(seccion(tableroCompleto(sin, { hrefNivel }), "t-metas")), /empieza cuando quedes libre de deudas · el camino, a este nivel, no dice cuándo/);

    // Sin montos: la fecha se dice (no es un monto), el abono no.
    const app = seccion(tableroCompleto(h.leer().tablero, { hrefNivel, montos: false }), "t-metas");
    assert.doesNotMatch(texto(app), RE_MONTO);
    assert.match(texto(app), /llega en jun 2028/);
    assert.doesNotMatch(JSON.stringify(proyectarSinMontos(h.leer().tablero).metas), /centavos/);

    // El validador: una espera tras la deuda sin fecha ni motivo nombrado no pasa.
    const malo = structuredClone(h.leer().tablero);
    const i = malo.metas.lista.findIndex((m) => m.etiqueta === "Depto sint");
    Object.assign(malo.metas.lista[i].tras_deuda, { fecha_estimada: null, motivo: null, glosa: null });
    assert.deepEqual(validarTableroHogar(malo), [`metas.lista[${i}].tras_deuda:ni-fecha-ni-motivo`]);
  } finally { h.fin(); }
});

/** Una sola meta (objetivo 1,000.00) que espera quedar libre de deudas, por `progresoDeHorizonte` (PURO). */
const metasDepto = () => ({
  ok: true,
  lista: progresoDeHorizonte({ hoy: HOY, metas: [{ etiqueta: "D sint", target_centavos: 100000, deadline: null, orden: 1, depende_de: "libre-de-deudas", estado: "activa", cuenta: null }] }),
});

test("M3 · el validador niega un veredicto fuera del vocabulario y un choque sin sus cifras", async () => {
  const h = await hogar("metas");
  try {
    const t = h.leer().tablero;
    const malo = structuredClone(t);
    malo.metas.lista[0].veredicto = "en-progreso";
    assert.deepEqual(validarTableroHogar(malo), ["metas.lista[0].veredicto:fuera-de-vocabulario"]);
    const sinCifra = structuredClone(t);
    delete sinCifra.metas.choque.aportacion;
    assert.deepEqual(validarTableroHogar(sinCifra), ["metas.choque:incompleto"]);
  } finally { h.fin(); }
});

test("DISEÑO: metas que no se leyeron son un HUECO con su razón (no el vacío «define tu primera meta»), en las dos superficies", async () => {
  const h = await hogar();
  try {
    const r = h.leer();
    for (const [metas, motivo] of [[null, "metas-no-leidas"], [{ ok: false, motivo: "metas-ilegibles" }, "metas-ilegibles"]]) {
      const t = construirTableroHogar({ modelo: r.modelo, metas });
      assert.equal(t.metas.motivo, motivo);
      assert.equal(t.metas.choque, null);
      for (const s of [seccion(tableroCompleto(t, { hrefNivel }), "t-metas"), seccion(tableroCompacto(t), "t-metas")]) {
        assert.doesNotMatch(s, /Define tu primera meta|data-vacio=/);
        assert.match(texto(s), new RegExp(`⊘ ${MOTIVOS_DEL_TABLERO[motivo].slice(0, 20)}`));
      }
    }
  } finally { h.fin(); }
});

test("DISEÑO: la tarjeta de nivel ELEGIDA se resalta (borde e interior `acento`) y sigue al `?nivel=`; las otras no", async () => {
  const h = await hogar();
  try {
    for (const elegido of ["conservador", "moderado", "agresivo"]) {
      const s = seccion(h.pedir({ nivel: elegido }).cuerpo, "t-camino");
      const tarjetas = [...s.matchAll(/<a class="lv( on)?" href="([^"]+)"( aria-current="true")?>/g)].map((m) => [m[2], Boolean(m[1]), Boolean(m[3])]);
      assert.deepEqual(tarjetas, ["conservador", "moderado", "agresivo"].map((n) => [hrefNivel(n), n === elegido, n === elegido]), elegido);
    }
    assert.match(CSS_TABLERO, /\.tablero \.lv\.on\{border-color:var\(--t-acento\);box-shadow:inset 0 0 0 1px var\(--t-acento\)\}/);
  } finally { h.fin(); }
});

test("DISEÑO a lo angosto: toda cifra mide al menos 16 px y lo tocable al menos 44 px (la promesa del CSS; el navegador la mide en medir-tablero-hogar.sh)", () => {
  const angosto = CSS_TABLERO.match(/@media \(max-width:760px\)\{([^]*?)\}\s*$/)[1];
  assert.match(angosto, /\.tablero \.num,\.tablero \.monto \.num,\.tablero \.lv \.i \.num,\.tablero \.chip b\{font-size:16px\}/);
  assert.match(CSS_TABLERO, /\.tablero \.grande \.num\{[^}]*font-size:inherit/, "el rango grande no hereda el 16 px de la `.num` de la página que lo hospeda");
  assert.match(CSS_TABLERO, /\.tablero \.grande \.num\{[^}]*font-size:inherit/, "el rango grande no toma el 16 px de la `.num` de la página que lo hospeda (la puerta del teléfono)");
  assert.match(CSS_KIT, /\.k-selector a\{[^}]*min-height:44px/, "el selector es del kit (recibo 0357)");
  assert.match(CSS_TABLERO, /\.tablero \.de-donde summary\{min-height:44px/);
});

test("DISEÑO del TELÉFONO (D-6, recibo 0317): toda letra de menos de 13 px de la Mac mide 13 px bajo `.compacto`, y las tintas de estado se oscurecen sólo ahí", () => {
  const [mac, angosto] = CSS_TABLERO.split(/(?=@media \(max-width:760px\))/);
  const reglas = [...mac.matchAll(/^([^{}@\n]+)\{([^}]*)\}/gm)].map(([, sel, cuerpo]) => ({ sel: sel.split(","), cuerpo }));
  const delTelefono = reglas.filter((r) => r.sel.every((s) => s.startsWith(".tablero:where(.compacto) ")));
  const chicas = reglas.filter((r) => !delTelefono.includes(r)).flatMap((r) => {
    const px = r.cuerpo.match(/(?:^|;)font-size:(\d+(?:\.\d+)?)px/);
    return px && Number(px[1]) < 13 ? r.sel : [];
  });
  assert.ok(chicas.includes(".tablero .glosa") && chicas.includes(".tablero .ceja"), "la Mac sigue en el diseño aprobado (glosa 12 px, ceja 11 px)");
  const a13 = new Set(delTelefono.filter((r) => /^font-size:13px$/.test(r.cuerpo)).flatMap((r) => r.sel));
  for (const s of chicas) assert.ok(a13.has(s.replace(/^\.tablero /, ".tablero:where(.compacto) ")), `${s} no sube a 13 px en el teléfono`);
  for (const sel of [".etq.calc", ".etq.prov", ".etq.falta", ".mas", ".pill.cerca", ".nd"]) {
    assert.ok(delTelefono.some((r) => r.sel.includes(`.tablero:where(.compacto) ${sel}`) && /^color:color-mix\(in srgb,var\(--t-[a-z]+\) \d+%,var\(--t-tinta\)\)$/.test(r.cuerpo)), `${sel} lleva su tinta del teléfono`);
  }
  // La pastilla `bien` ya no lleva la palabra en `bien` (4.37:1, regla de §3.5 del informe, recibo
  // 0359): la palabra va en tinta y el estado lo da el punto y el fondo — en la Mac y en el teléfono.
  assert.match(CSS_TABLERO, /\.tablero \.pill\.dentro\{color:var\(--t-tinta\)/);
  assert.match(CSS_TABLERO, /\.tablero \.pill\.dentro \.pto\{background:var\(--t-bien\)\}/);
  assert.ok(mac.indexOf(".tablero:where(.compacto)") > mac.lastIndexOf(".tablero .apunte.costo"), "va DESPUÉS de las reglas de la Mac (misma especificidad: gana por orden)");
  assert.match(angosto, /\.tablero \.lv \.i \.num[^{]*\{font-size:16px\}/, "y ANTES del 16 px de las cifras a lo angosto, que la letra del teléfono no pisa");
});

// ── la página entera: montos, privacidad, sin JavaScript ────────────────────────────────────

test("la página `/tablero` cumple el contrato de la app, no trae NADA de afuera y no lleva JavaScript (barrido de `pagina-local`)", async () => {
  for (const v of ["completo", "vacio"]) {
    const h = await hogar(v);
    try {
      const r = h.pedir();
      assert.equal(r.codigo, 200, v);
      assert.doesNotMatch(r.cuerpo.replace(/<link rel="(?:manifest|icon|apple-touch-icon)"[^>]*>/g, ""), /<script|<link\b|\bsrc\s*=|:\/\/|url\s*\(|\son[a-z]+\s*=/i, v);
      assert.doesNotMatch(r.cuerpo, /fonts\.googleapis|gstatic/i);
      assert.ok(!r.cuerpo.includes(CENTINELA_DESC), "el tablero no dibuja descripciones de movimientos");
      assert.deepEqual(validarEstado({ version: 1, pagina: "tablero", huecos: [], acuse: null, cuerpo: "" }), ["tablero-sin-cuerpo"]);
    } finally { h.fin(); }
  }
  assert.doesNotMatch(CSS_TABLERO, /url\s*\(|:\/\/|@import/i);
});

test("SIN la cookie de la app, `/tablero` se niega en el portero antes de leer un byte (403 `sin-sesion`)", () => {
  const v = juzgar({ metodo: "GET", ruta: RUTAS.tablero, consulta: { nivel: "agresivo" }, host: "127.0.0.1:8096" }, { puerto: 8096, sesiones: new Set(), ahora: Date.now() });
  assert.equal(v.ok, false);
  assert.equal(v.motivo, "sin-sesion");
});

test("un ledger que no se puede leer no dibuja un tablero «con lo que haya»: rechazo nombrado, sin una cifra", async () => {
  const h = await hogar();
  try {
    rmSync(h.db);
    const r = h.pedir();
    assert.notEqual(r.codigo, 200);
    assert.doesNotMatch(texto(r.cuerpo), RE_MONTO);
  } finally { h.fin(); }
});

test("la portada pone el Tablero como su PRIMER enlace (y sigue sin cifras)", async () => {
  const h = await hogar();
  try {
    const p = manejar({ metodo: "GET", ruta: RUTAS.portada, consulta: {}, ctx: h.ctx }).cuerpo;
    // La cabeza del marco (portada · «Tu registro», recibo 0312) es la navegación de TODA página, no de la portada.
    const enlaces = [...p.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]).filter((x) => x !== RUTAS.portada && x !== RUTAS.registro);
    assert.equal(enlaces[0], RUTAS.tablero);
    assert.doesNotMatch(texto(p), RE_MONTO);
  } finally { h.fin(); }
});

test("la app ABRE en el tablero (recibo 0303): `/entrar` lleva ahí, y de ahí las tareas quedan a UN enlace en palabras de persona, con «apagar la app» visible", async () => {
  assert.equal(RUTA_DE_ENTRADA, RUTAS.tablero);
  assert.deepEqual([...RUTAS_DE_ENTRADA].sort(), [RUTAS.portada, RUTAS.tablero, PASO_CONFIRMAR_UN_DATO].sort(), "lista CERRADA de destinos (`/huecos` salió de ella y Tu registro, donde vive el paso, entró: FIC-100)");
  const h = await hogar();
  try {
    const p = h.pedir().cuerpo;
    const cabeza = p.slice(p.indexOf('<div class="cabeza">'), p.indexOf("</div>", p.indexOf('<div class="cabeza">')));
    // La MARCA «finco» es el enlace a la portada (la barra viste el mock, recibo 0354): las
    // palabras de persona viajan en su `title`.
    assert.ok(cabeza.includes(`<a class="marca" href="${RUTAS.portada}" title="${A_LAS_TAREAS}">finco</a>`), "el enlace a las tareas, con su texto");
    // Y como un `title` no se ve, las palabras también van VISIBLES: un enlace discreto bajo el título
    // de la cabeza del kit (recibo 0357), que ya no repite los destinos de la barra.
    assert.ok(p.includes(`<p class="tablero-pie"><a class="k-discreto" href="${RUTAS.portada}">${A_LAS_TAREAS}</a>`), "las tareas, dichas a la vista en el pie");
    assert.ok(!p.includes(`<a href="${RUTAS.escenario}">Armar escenario`) && !p.includes(`<a href="${RUTAS.gasto}">Tu gasto:`), "sin los enlaces que repiten la barra");
    assert.doesNotMatch(A_LAS_TAREAS, /\bsh\b|ops\/|portada/, "palabras de persona: ni comandos ni jerga");
    assert.match(cabeza, new RegExp(`<form method="post" action="${RUTAS.apagar}"><button[^>]*>apagar la app</button>`));
    // Las demás pantallas llevan la misma marca, con su título de siempre…
    const c = manejar({ metodo: "GET", ruta: RUTAS.cola, consulta: { c: "sueltas" }, ctx: h.ctx }).cuerpo;
    assert.ok(c.includes(`<a class="marca" href="${RUTAS.portada}" title="a la portada">finco</a>`));
    // Categorizar también lleva la barra y la cabeza del kit (0363).
    const g = manejar({ metodo: "GET", ruta: RUTAS.grupos, consulta: {}, ctx: h.ctx }).cuerpo;
    assert.ok(g.includes(`<a class="marca" href="${RUTAS.portada}" title="a la portada">finco</a>`));
    assert.match(g, /<p class="k-ceja">Categorizar<\/p><h1>Categorizar por grupos<\/h1>/);
    assert.equal((g.match(new RegExp(`action="${RUTAS.apagar}"`, "g")) ?? []).length, 1);
    assert.doesNotMatch(g, /<footer class="cat-pie">|← Tablero del hogar/);
  } finally { h.fin(); }
});

// ── la versión COMPACTA del teléfono ───────────────────────────────────────────────────────

test("TELÉFONO: la versión compacta lleva SÓLO hoy, próximos días, gasto libre del mes, los avisos de tus límites si los hay (FC-Entry 058), las alertas en chips (Telefono.dc.html) y al final las metas, al nivel declarado", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    // El teléfono no lee al asesor: sus dos conteos van `null` (ni «?» ni cero); lo del modelo sí viaja.
    assert.equal(r.tablero.espera.propuestas, null);
    assert.equal(r.tablero.espera.preguntas, null);
    const c = tableroCompacto(r.tablero, { montos: true });
    assert.deepEqual(ordenDeSecciones(c), ["hoy", "t-proximos", "t-mes", "t-espera", "t-metas"]);
    const chips = texto(seccion(c, "t-espera"));
    assert.match(seccion(c, "t-espera"), /<b class="n">9<\/b><span class="t">de 25 campos del registro sin verificar/);
    assert.doesNotMatch(seccion(c, "t-espera"), /<b class="n">0<\/b>/, "un cero medido no es una alerta");
    assert.doesNotMatch(chips, /propuestas del asesor|preguntas abiertas/, "lo que el teléfono no leyó no se dibuja");
    assert.doesNotMatch(chips, /sh ops\//, "los comandos se corren en la Mac: en el teléfono no van");
    assert.doesNotMatch(seccion(c, "t-espera"), /<a /, "ni enlaces: se atienden en la Mac");
    assert.doesNotMatch(c, /data-bloque=/, "el teléfono no lleva los tres bloques");
    assert.doesNotMatch(texto(c), /Tablero · nivel/, "la ceja «Tablero · nivel …» la lleva la cabeza de la puerta (PR 6, D2), no la compacta");
  } finally { h.fin(); }
});

test("TELÉFONO SIN permiso de montos: ni un monto, ni una gráfica, ni una barra (su forma también es una cifra)", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    const sin = tableroCompacto(r.tablero, { montos: false });
    assert.doesNotMatch(texto(sin), RE_MONTO);
    assert.doesNotMatch(sin, /<svg|class="barra/);
    assert.match(texto(sin), /·····/, "la cifra está, apagada");
    assert.match(texto(sin), /Las gráficas sólo se dibujan con los montos encendidos/);
    const con = tableroCompacto(r.tablero, { montos: true });
    assert.match(texto(con), RE_MONTO, "control: con permiso, los montos sí salen");
    assert.match(con, /<svg/);
  } finally { h.fin(); }
});

test("TELÉFONO: la puerta ABRE en el tablero del diseño (PR 6, D2) con su selector de nivel; «Pagos y deuda» queda a un enlace", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    const puerta = crearPuerta();
    // La lectura de la puerta RECIBE el `?nivel=` (mirar no escribe: el armado relee a ese nivel).
    const ctx = { puerto: 8097, montos: false, leerModelo: (nivel = null) => h.leer({ asesor: false, nivel }) };
    const ab = manejarPagos({ metodo: "POST", ruta: "/codigo", cabeceras: { host: "127.0.0.1:8097" }, cuerpo: { codigo: puerta.codigo }, puerta, ctx });
    const cookie = ab.cabeceras["set-cookie"].split(";")[0];
    const pedir = (ruta, consulta = {}) => manejarPagos({ metodo: "GET", ruta, consulta, cabeceras: { host: "127.0.0.1:8097", cookie }, puerta, ctx });

    // «/» ES el tablero del diseño: la compacta, el h1 y la ceja, el selector con enlaces `?nivel=`
    // (mirar no escribe, y lo dice) y «Pagos y deuda» a UN enlace. El veredicto ya no está acá.
    const pagina = pedir("/");
    assert.equal(pagina.codigo, 200);
    assert.match(pagina.cuerpo, /data-tablero="compacto"/);
    assert.match(pagina.cuerpo, /<h1>Tablero del hogar<\/h1>/);
    assert.ok(pagina.cuerpo.includes(r.modelo.cobertura.frase), "la portada conserva la cobertura declarada del modelo");
    assert.ok(pagina.cuerpo.indexOf(r.modelo.cobertura.frase) < pagina.cuerpo.indexOf('data-tablero="compacto"'), "el denominador se declara antes de las cifras");
    for (const n of ["conservador", "moderado", "agresivo"]) assert.ok(pagina.cuerpo.includes(`href="/?nivel=${n}"`), `el selector enlaza ${n}`);
    assert.match(pagina.cuerpo, /<a href="\/pagos">Pagos y deuda<\/a>/);
    assert.doesNotMatch(pagina.cuerpo, /id="veredicto"/);
    assert.match(texto(pagina.cuerpo), /Mirar otro aquí no lo cambia\. Se fija en la Mac/, "el selector dice que mirar no escribe");
    assert.doesNotMatch(texto(pagina.cuerpo), RE_MONTO, "sin `--montos` en el proceso, ni un monto en toda la página");
    assert.doesNotMatch(pagina.cuerpo, /<script|<link\b|\bsrc\s*=|:\/\/|url\s*\(/i);

    // Mirar otro nivel: la MISMA página se redibuja a ese nivel (el enlace queda marcado).
    const agresivo = pedir("/", { nivel: "agresivo" });
    assert.equal(agresivo.codigo, 200);
    assert.match(agresivo.cuerpo, /<a href="\/\?nivel=agresivo" aria-current="true">Agresivo<\/a>/);
    const desconocido = pedir("/", { nivel: "no-existe" });
    assert.equal(desconocido.codigo, 200, "un nivel desconocido no rompe la puerta: se muestra el declarado");

    // «Pagos y deuda» (tarjeta por tarjeta, ¿me alcanza?) queda detrás de su enlace, con la vuelta.
    const deuda = pedir("/pagos");
    assert.equal(deuda.codigo, 200);
    assert.match(deuda.cuerpo, /id="veredicto"/);
    assert.match(deuda.cuerpo, /<a href="\/">← Tablero<\/a>/);
    assert.match(deuda.cuerpo, /data-puerta-telefono/, "su regla de medida sigue siendo la del teléfono");
    assert.doesNotMatch(deuda.cuerpo, /data-tablero="compacto"/, "el tablero ya no se empotra en «Pagos y deuda»");

    // Sin tablero leído, «/» es la página de siempre y dice el motivo.
    const ctx2 = { ...ctx, leerModelo: () => ({ ok: true, modelo: r.modelo, tablero: null, tablero_motivo: "modelo-invalido" }) };
    const sinT = manejarPagos({ metodo: "GET", ruta: "/", cabeceras: { host: "127.0.0.1:8097", cookie }, puerta, ctx: ctx2 });
    assert.equal(sinT.codigo, 200);
    assert.match(texto(sinT.cuerpo), /El tablero del hogar no se pudo armar \[modelo-invalido\]; lo de abajo sí/);
    assert.match(sinT.cuerpo, /id="veredicto"/);
  } finally { h.fin(); }
});

test("TELÉFONO: sin `arriba`, `renderPagos` es la página de siempre (el volcado `--html` no cambia)", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    assert.equal(renderPagos(r.modelo, { montos: false }), renderPagos(r.modelo, { montos: false, arriba: "" }));
  } finally { h.fin(); }
});

// ── A2 · un solo veredicto de lo libre, con su ventana; A6 · una cifra, un nombre (recibo 0308) ──

/** Cada palabra de lo libre que sale en el texto, con lo que la precede inmediatamente. */
const VENTANA_DELANTE = /(esta quincena|en (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)) $/i;
function palabrasSinVentana(txt) {
  return [...txt.matchAll(/vas dentro del rango|vas cerca del tope|te pasaste del tope|dentro del rango|cerca del tope/gi)]
    .filter((m) => !VENTANA_DELANTE.test(txt.slice(Math.max(0, m.index - 30), m.index)))
    .map((m) => txt.slice(Math.max(0, m.index - 30), m.index + m[0].length));
}

test("A2 · el caso que se CONTRADECÍA (pasado en la quincena, dentro en el mes): dos veredictos, cada uno con su ventana nombrada", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    // La premisa del caso: la quincena se pasó y el mes en curso va dentro (si esto cambia, la prueba es vacía).
    assert.equal(t.hoy_.quincena.estado, "pasado");
    assert.equal(t.categorias.juez.estado, "dentro");
    assert.equal(t.categorias.comparado.tipo, "en-curso");
    const html = h.pedir().cuerpo;
    const hoy = texto(seccion(html, "hoy"));
    // La pastilla de la quincena (ya sin glifo, recibo 0359) y la palabra del mes con SU ventana.
    assert.match(hoy, /Esta quincena te pasaste del tope/);
    assert.match(hoy, /en octubre vas dentro del rango \(69\.4 % del tope\)/);
    assert.match(texto(seccion(html, "t-presupuesto")), /✓ En octubre vas dentro del rango/, "el panel del mes repite la MISMA ventana");
    // UNA sola pastilla de lo libre en toda la pantalla: la de la quincena.
    assert.deepEqual([...html.matchAll(/class="pill (dentro|cerca|pasado|nose)"/g)].map((m) => m[1]), ["pasado"]);
    // Nunca «pasaste» ni «dentro» sin su ventana: ni en la Mac ni en el teléfono, con y sin montos.
    for (const pagina of [html, tableroCompacto(t, { montos: true }), tableroCompacto(t, { montos: false })]) {
      assert.deepEqual(palabrasSinVentana(texto(pagina)), []);
    }
    // Sin montos, la palabra del mes sigue (no es una cifra) pero su % no (es una proporción de dos montos).
    const sin = texto(tableroCompacto(t, { montos: false }));
    assert.match(sin, /en octubre vas dentro del rango/);
    assert.doesNotMatch(sin, /% del tope/);
  } finally { h.fin(); }
});

test("A2 · SABOTAJE: una palabra de lo libre sin ventana ⇒ el detector la acusa, y la vista no la puede pedir", () => {
  assert.deepEqual(palabrasSinVentana("Gasto libre ✓ Vas dentro del rango $1.00"), ["Gasto libre ✓ Vas dentro del rango"]);
  assert.deepEqual(palabrasSinVentana("✕ Esta quincena te pasaste del tope · en octubre vas dentro del rango"), []);
  assert.throws(() => veredictoDeLoLibre("pasado", ""), /veredicto-sin-ventana/);
  assert.equal(veredictoDeLoLibre(null, "esta quincena"), null);
});

test("A2 · sin actividad del mes: la quincena no se juzga y el panel dice el ÚLTIMO MES CERRADO con su nombre, sin pastilla", async () => {
  const h = await hogar("sin-actividad");
  try {
    const t = h.leer().tablero;
    const html = h.pedir().cuerpo;
    assert.doesNotMatch(texto(seccion(html, "hoy")), /vas dentro|vas cerca|te pasaste/i, "Hoy no adelanta un mes que no es el suyo");
    assert.deepEqual(palabrasSinVentana(texto(html)), []);
    if (t.categorias.juez?.estado) assert.match(texto(seccion(html, "t-presupuesto")), new RegExp(`En ${mesCorto(t.categorias.comparado.mes).split(" ")[0]}`, "i"));
    assert.equal((seccion(html, "t-presupuesto").match(/class="pill /g) ?? []).length, 0);
  } finally { h.fin(); }
});

test("A6 · una cifra, un nombre: «para pagar deudas este mes» es la MISMA cifra con el MISMO nombre en el tablero, en «ya lo pagué» y en el teléfono", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    const t = r.tablero;
    assert.equal(t.hoy_.a_deuda.pagos_mes, r.modelo.veredicto.disponible, "el MISMO objeto del veredicto, no otro número");
    const nombre = nombreDeCifra("pagos-mes");
    // La primera cifra que sigue al nombre (el teléfono pone el rótulo de origen en medio).
    const cifraTras = (txt, n) => txt.match(new RegExp(`${n}[^$]{0,200}?(−?\\$[\\d,.]+)`, "i"))?.[1] ?? null;
    // El tablero escribe lo que se paga sin «.00» (D1 = a) y «ya lo pagué» siempre con centavos: se
    // compara la CIFRA, no su escritura.
    const aCentavos = (x) => (x === null ? null : Math.round(Number(x.replace(/[$,]/g, "").replace("−", "-")) * 100));
    const enTablero = cifraTras(texto(seccion(h.pedir().cuerpo, "hoy")), nombre);
    const enPagos = cifraTras(texto(manejar({ metodo: "GET", ruta: RUTAS.pagos, consulta: {}, ctx: h.ctx }).cuerpo), nombre);
    const enTelefono = cifraTras(texto(renderPagos(r.modelo, { montos: true })), nombre);
    assert.ok(enTablero, "el tablero dice la cifra con su nombre");
    assert.deepEqual([enPagos, enTelefono].map(aCentavos), [enTablero, enTablero].map(aCentavos));
    assert.equal(aCentavos(enTablero), t.hoy_.a_deuda.pagos_mes.centavos, "lo que se paga no se redondea");
    // Y la otra cifra, la del plan con las mensualidades, se llama distinto y vale distinto (premisa del caso).
    assert.notEqual(t.hoy_.a_deuda.calculado.centavos, t.hoy_.a_deuda.pagos_mes.centavos);
  } finally { h.fin(); }
});

test("A6 · los nombres viven en UN sitio: son distintos entre sí, ninguna pantalla los escribe a mano, y los nombres viejos no vuelven", async () => {
  const valores = Object.values(NOMBRES_DE_CIFRA);
  assert.equal(new Set(valores).size, valores.length, "dos cifras con el mismo nombre");
  assert.throws(() => nombreDeCifra("disponible"), /cifra-desconocida/);
  const pantallas = ["tablero-hogar-pantalla.mjs", "pagos-pantalla.mjs", "app-local/pantallas/pagos.mjs", "app-local/pantallas/tablero.mjs"];
  for (const f of pantallas) {
    const src = readFileSync(join(RAIZ, "scripts", "lib", f), "utf8");
    for (const v of valores) assert.ok(!src.toLowerCase().includes(v), `${f} escribe a mano «${v}»: pídelo a nombreDeCifra`);
  }
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    const paginas = [h.pedir().cuerpo, manejar({ metodo: "GET", ruta: RUTAS.pagos, consulta: {}, ctx: h.ctx }).cuerpo, renderPagos(r.modelo, { montos: true }), tableroCompacto(r.tablero, { montos: true })];
    for (const p of paginas) assert.doesNotMatch(texto(p), /Sobra para deuda al mes|lo disponible es|· disponible \$|Disponible\s*calculado/, "un nombre viejo que nombraba dos cifras");
  } finally { h.fin(); }
});
