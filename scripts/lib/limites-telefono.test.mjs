// Los avisos de tus límites en la portada del teléfono (FC-Entry 058, que retira D2 = a; FIC-27 pieza 3).
// Intención: la respuesta del capitán al plan del presupuesto, «Sí: la portada suma categorías cerca o
// pasadas; aviso donde gastas, unas líneas más», con su spec: hasta tres y «y N más», o «Todas dentro de
// su límite»; sin límites propios no aparece nada; montos sólo con el permiso de la puerta y sin
// comercios. El glifo, la palabra y el orden son los de la Mac (`avisos-de-limite.mjs`, con la leyenda
// del plan: ✓ dentro, ! cerca, ✕ pasado): el capitán eligió unificarlos al revisar los límites de «Tu
// presupuesto». Todo sobre el hogar SINTÉTICO de `tests/fixtures/tablero-hogar/sembrar.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger, guardarDeclaracion, insertEstado, insertTransacciones } from "./ledger.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { seccionPresupuesto, tableroCompacto } from "./tablero-hogar-pantalla.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));

/**
 * El tablero de una variante del hogar sintético con límites propios (`[categoría, centavos, mes]`, de
 * octubre si no dice mes); `cargar(libro)` agrega lo que el caso necesita antes de leer.
 */
async function tablero(t, variante, limites = [], cargar = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), "limites-telefono-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante });
  const l = openLedger(db);
  for (const [sujeto, centavos, mes = "2026-10"] of limites) guardarDeclaracion(l, { clase: "limite-categoria", sujeto, mes, centavos, declarado_en: HOY });
  cargar(l);
  l.close();
  return leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, asesor: false }).tablero;
}

const secciones = (html) => [...html.matchAll(/data-seccion="([^"]+)"/g)].map((m) => m[1]);
/** El texto de la sección `t-limites`, con cada etiqueta como un espacio; null si no está. */
function avisos(html) {
  const i = html.indexOf('data-seccion="t-limites"');
  if (i < 0) return null;
  return html.slice(i, html.indexOf("</section>", i)).replace(/^[^>]*>/, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

test("con límites, la portada nombra hasta tres categorías cerca o pasadas, las pasadas primero, y «y N más»; sin comercios", async (t) => {
  const c = tableroCompacto(await tablero(t, "limites"), { montos: true });
  assert.deepEqual(secciones(c), ["hoy", "t-proximos", "t-mes", "t-limites", "t-espera", "t-metas"], "el aviso va junto al gasto libre del mes");
  // Octubre (LIMITES_SINT): viajes 2,600 de 2,000 y entretenimiento 600 de 500 pasaron; restaurantes
  // 900 de 1,000 y combustible 700 de 800 van cerca; compras 0 de 600 va dentro y no se nombra.
  assert.equal(avisos(c), "Tus límites oct 2026, en curso, provisional · se cambian en la Mac"
    + " Viajes ✕ pasado · 130 % · $2,600 de $2,000"
    + " Entretenimiento ✕ pasado · 120 % · $600 de $500"
    + " Restaurantes ! cerca · 90 % · $900 de $1,000"
    + " y 1 más");
});

test("sin el permiso de montos, los mismos avisos sin % ni un monto", async (t) => {
  const c = tableroCompacto(await tablero(t, "limites"), { montos: false });
  assert.equal(avisos(c), "Tus límites oct 2026, en curso, provisional · se cambian en la Mac"
    + " Viajes ✕ pasado Entretenimiento ✕ pasado Restaurantes ! cerca y 1 más");
});

test("un límite de $0 ya pasado va primero entre las pasadas, en la portada y en el panel de la Mac", async (t) => {
  // Octubre de `categorias`: combustible gastó $700 contra un límite de $0 (sin %), viajes 2,600 de
  // 2,000 (130 %) y entretenimiento 600 de 500 (120 %).
  const tab = await tablero(t, "categorias", [["gasto.combustible", 0], ["gasto.viajes", 200000], ["gasto.entretenimiento", 50000]]);
  const orden = ["Combustible", "Viajes", "Entretenimiento"];
  assert.deepEqual([...tableroCompacto(tab, { montos: true }).matchAll(/data-limite="pasado"[^>]*><b>([^<]+)<\/b>/g)].map((m) => m[1]), orden, "la portada del teléfono");
  assert.deepEqual([...seccionPresupuesto(tab).matchAll(/data-aviso-limite="pasado"><b>([^<]+)<\/b>/g)].map((m) => m[1]), orden, "el panel «Presupuesto por categoría»");
});

test("con todos los límites dentro, la portada dice «Todas dentro de su límite» y no nombra ninguna", async (t) => {
  const tab = await tablero(t, "categorias", [["gasto.viajes", 500000], ["gasto.restaurantes", 200000]]);
  for (const montos of [true, false]) {
    assert.equal(avisos(tableroCompacto(tab, { montos })), "Tus límites oct 2026, en curso, provisional · se cambian en la Mac ✓ Todas dentro de su límite");
  }
});

test("sin límites propios no aparece nada: la portada lleva las secciones de siempre", async (t) => {
  const tab = await tablero(t, "categorias");
  for (const montos of [true, false]) {
    assert.deepEqual(secciones(tableroCompacto(tab, { montos })), ["hoy", "t-proximos", "t-mes", "t-espera", "t-metas"]);
  }
});

// HUECO ≠ CERO (`cobertura-declarada`): sin con qué juzgar, la portada lo dice; jamás «Todas dentro».
test("un límite que en el mes comparado todavía no regía no se juzga: la portada lo dice", async (t) => {
  // Sin actividad de octubre, el mes comparado es septiembre, anterior al límite de restaurantes.
  const c = tableroCompacto(await tablero(t, "sin-actividad", [["gasto.restaurantes", 100000]]), { montos: true });
  assert.equal(avisos(c), "Tus límites sep 2026, último mes cerrado · se cambian en la Mac ? Ninguno de tus límites regía en septiembre: todavía no hay con qué juzgarlos.");
});

// En `sin-actividad` el mes comparado es septiembre: restaurantes gastó $1,800 y entretenimiento $1,200.
test("un límite que cambió se juzga con el que regía en el mes comparado, y uno que todavía no regía no se nombra", async (t) => {
  const tab = await tablero(t, "sin-actividad", [["gasto.restaurantes", 200000, "2026-09"], ["gasto.restaurantes", 500000], ["gasto.entretenimiento", 50000]]);
  assert.equal(avisos(tableroCompacto(tab, { montos: true })), "Tus límites sep 2026, último mes cerrado · se cambian en la Mac"
    + " Restaurantes ! cerca · 90 % · $1,800 de $2,000");
});

test("si sólo algunas regían en el mes comparado, «Todas dentro» se dice de las que regían", async (t) => {
  const tab = await tablero(t, "sin-actividad", [["gasto.restaurantes", 500000, "2026-09"], ["gasto.entretenimiento", 50000]]);
  for (const montos of [true, false]) {
    assert.equal(avisos(tableroCompacto(tab, { montos })), "Tus límites sep 2026, último mes cerrado · se cambian en la Mac ✓ Todas las que regían en septiembre, dentro de su límite");
  }
});

test("con el mes comparado a medio ingerir, la portada lo dice junto al mes", async (t) => {
  // Nueve movimientos más en julio y en agosto (una segunda tarjeta sin estado de septiembre) dejan a
  // septiembre con menos de la mitad de la mediana de movimientos: a medio ingerir.
  const tab = await tablero(t, "sin-actividad", [["gasto.restaurantes", 400000, "2026-09"]], (l) => {
    for (const [periodo, k] of [["2026-07", "7"], ["2026-08", "8"]]) {
      const e = insertEstado(l, { institucion: "santander/Beta", periodo, archivo: `beta-${periodo}.pdf`, origen_sha256: k.repeat(64), formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
      insertTransacciones(l, e, Array.from({ length: 9 }, (_, i) => ({ fecha: `${periodo}-1${i}`, descripcion: "UBER EATS sint", monto_centavos: -10000, moneda: "MXN" })), k.repeat(64));
    }
  });
  assert.equal(tab.categorias.comparado.a_medio_ingerir, true);
  assert.equal(avisos(tableroCompacto(tab, { montos: true })), "Tus límites sep 2026, último mes cerrado, a medio ingerir · se cambian en la Mac ✓ Todas dentro de su límite");
});

test("con límites que rigen y el desglose sin medir, la portada dice por qué no avisa", async (t) => {
  const tab = await tablero(t, "vacio", [["gasto.restaurantes", 100000]]);
  assert.equal(tab.categorias.motivo, "sin-meses-completos");
  assert.equal(avisos(tableroCompacto(tab, { montos: true })), `Tus límites se cambian en la Mac ⊘ ${tab.categorias.glosa}`);
  assert.equal(avisos(tableroCompacto(await tablero(t, "vacio"), { montos: true })), null, "sin límites, el hueco no se dibuja");
});
