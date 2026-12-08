// Tests de las comisiones clasificadas (`comisiones-modelo.mjs`, PURO; `SPEC-app-local§suscripciones`,
// PR 2, recibo 0388), sobre filas, carpetas e importes INVENTADOS — ningún libro, ningún `data/`:
//   · la clase sale de un vocabulario cerrado y lo que no casa queda `otra`, nombrado;
//   · grupos `(carpeta, clase)`: con cadencia, el MISMO detector; si no, «a tu ritmo» con denominador;
//   · la SUMA CRUZADA: Σ del bloque = las comisiones de `loDelBanco`, mes por mes y al centavo;
//     intereses e IVA se copian intactos; lo «posible» y las suscripciones no se cuentan dos veces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  comisionesDelBanco, clasificarComision, pareceComision, CLASES_DE_COMISION, CERTEZAS_DE_CLASE, RITMOS_DE_COMISION,
  CONFIANZAS_DE_COMISION, COMO_SE_EVITA, LUGARES_DE_LA_APP,
} from "./comisiones-modelo.mjs";
import { filasDeGasto, loDelBanco, mesDeComision } from "./gasto-modelo.mjs";
import { costosPorTarjetaPeriodo } from "./costo-tarjetas.mjs";
import { detectarRecurrentes, CUMPLE } from "./recurrentes-modelo.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const TAX = JSON.parse(readFileSync(join(AQUI, "..", "..", "taxonomy.json"), "utf8"));
const HOY = "2026-11-17";
const MESES = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const ORO = "amex/oro";
const NOMINA = "_cuentas/banco/nomina";
const COM = "gasto.comisiones";
let n = 0;
const fila = (fecha, centavos, descripcion, { institucion = ORO, categoria = COM, ...extra } = {}) =>
  ({ id: ++n, linea_hash: `h${n}`, fecha, periodo: fecha.slice(0, 7), monto_centavos: -centavos, descripcion, categoria, origen: "taxonomia", regla: null, institucion, ...extra });
const obs = (institucion, desde = "2025-01-01", hasta = HOY) => ({ institucion, desde, hasta });
const INTERVALOS = [obs(ORO), obs(NOMINA)];

/** El hogar inventado: cada clase, intereses e IVA, una fila fuera de Comisiones y una suscripción. */
function hogar() {
  return [
    // Anualidad: un cobro el año pasado (fuera de la ventana) y otro este año → cadencia anual.
    fila("2025-10-20", 150000, "ANUALIDAD TARJETA"),
    fila("2026-10-20", 165000, "ANUALIDAD TARJETA"),
    // Pago tardío dos veces → a tu ritmo.
    fila("2026-07-25", 45000, "COMISION POR PAGO TARDIO"),
    fila("2026-09-25", 45000, "COMISION POR PAGO TARDIO"),
    // Una comisión que no dice cuál, con su periodo de estado (junio) distinto de su fecha (mayo).
    { ...fila("2026-05-30", 3500, "CARGO POR SERVICIO X"), periodo: "2026-06" },
    // Intereses e IVA: el estado ya los contó; aquí sólo son contexto.
    ...MESES.slice(0, 5).flatMap((m) => [fila(`${m}-28`, 51200, "INTERES ORDINARIO"), fila(`${m}-28`, 8192, "IVA DE INTERESES")]),
    // Manejo de cuenta mensual → cadencia mensual, Segura.
    ...["07", "08", "09", "10", "11"].map((m) => fila(`2026-${m}-10`, 11600, "COMISION MANEJO DE CUENTA", { institucion: NOMINA })),
    // «Comisión retiro»: sugiere cajero sin decirlo → Probable.
    fila("2026-08-14", 3000, "COMISION RETIRO", { institucion: NOMINA }),
    fila("2026-10-03", 3000, "COMISION RETIRO", { institucion: NOMINA }),
    // FUERA de Comisiones: un texto de comisión (Posible) y un retiro a secas (nada).
    fila("2026-09-02", 2900, "COMISION CAJERO RED", { institucion: NOMINA, categoria: "gasto.efectivo" }),
    fila("2026-09-02", 200000, "RETIRO CAJERO", { institucion: NOMINA, categoria: "gasto.efectivo" }),
    // Una suscripción: es del otro bloque.
    ...["07", "08", "09", "10", "11"].map((m) => fila(`2026-${m}-12`, 24900, "STREAMFLIX MX", { categoria: "gasto.suscripciones" })),
  ];
}
const bancoDe = (filas) => loDelBanco({
  costos: costosPorTarjetaPeriodo([{ etiqueta: "oro", institucion: ORO }], filas.filter((f) => f.institucion === ORO)),
  gasto: filasDeGasto(filas, TAX),
  meses: MESES,
});
const bloqueDe = (filas, banco = bancoDe(filas)) => comisionesDelBanco({ filas, tax: TAX, hoy: HOY, intervalos: INTERVALOS, meses: MESES, banco });
const grupo = (b, institucion, clase) => {
  const g = b.grupos.find((x) => x.institucion === institucion && x.clase === clase);
  assert.ok(g, `${institucion}|${clase}`);
  return g;
};

test("catálogos cerrados y «cómo se evita» para CADA clase, de tú y sin enlaces externos", () => {
  assert.deepEqual(CLASES_DE_COMISION, ["anualidad", "pago-tardio", "manejo-de-cuenta", "cajero", "disposicion-de-efectivo", "sobregiro", "otra"]);
  for (const l of [CLASES_DE_COMISION, CERTEZAS_DE_CLASE, RITMOS_DE_COMISION, CONFIANZAS_DE_COMISION, COMO_SE_EVITA, LUGARES_DE_LA_APP]) assert.ok(Object.isFrozen(l));
  assert.deepEqual(Object.keys(COMO_SE_EVITA).sort(), [...CLASES_DE_COMISION].sort());
  for (const { texto, lleva_a } of Object.values(COMO_SE_EVITA)) {
    assert.ok(texto.length > 0);
    assert.doesNotMatch(texto, /:\/\//);
    assert.doesNotMatch(texto, /\bvos\b|ten[ée]s\b|pagá\b|revisá\b/i, "de tú");
    for (const l of lleva_a) assert.ok(LUGARES_DE_LA_APP.includes(l));
  }
  assert.deepEqual(COMO_SE_EVITA["pago-tardio"].lleva_a, ["plan", "semana"], "el pago tardío lleva a las fechas límite y a «Tu semana»");
});

test("clasificarComision: nombra · a medias · otra, por un vocabulario cerrado", () => {
  const casos = [
    ["ANUALIDAD TARJETA", "anualidad", "nombra"],
    ["Cuota anual titular", "anualidad", "nombra"],
    ["COMISION POR PAGO TARDÍO", "pago-tardio", "nombra"],
    ["PENALIZACION", "pago-tardio", "a-medias"],
    ["COMISION MANEJO DE CUENTA", "manejo-de-cuenta", "nombra"],
    ["COMISION SALDO MINIMO", "manejo-de-cuenta", "nombra"],
    ["COMISION MENSUAL", "manejo-de-cuenta", "a-medias"],
    ["COM RETIRO CAJERO OTRO BANCO", "cajero", "nombra"],
    ["COMISION RETIRO", "cajero", "a-medias"],
    ["COMISION DISPOSICION DE EFECTIVO EN CAJERO", "disposicion-de-efectivo", "nombra"],
    ["COMISION POR SOBREGIRO", "sobregiro", "nombra"],
    ["CARGO POR SERVICIO X", "otra", "ninguna"],
  ];
  for (const [d, clase, certeza] of casos) assert.deepEqual(clasificarComision(d), { clase, certeza }, d);
  assert.equal(pareceComision("COMISION CAJERO RED"), true);
  assert.equal(pareceComision("RETIRO CAJERO"), false, "un retiro a secas no es comisión");
  assert.equal(pareceComision("INTERES ORDINARIO"), false, "intereses e IVA no son comisión");
});

test("SUMA CRUZADA: ningún peso contado dos veces entre `loDelBanco` y el bloque nuevo, al centavo", () => {
  const filas = hogar();
  const banco = bancoDe(filas);
  const b = bloqueDe(filas, banco);
  for (const m of banco.meses) {
    assert.equal(b.por_mes[m.mes], m.comisiones_centavos, `comisiones de ${m.mes}`);
    assert.equal(b.grupos.reduce((a, g) => a + g.por_mes[m.mes], 0), m.comisiones_centavos, `grupos de ${m.mes}`);
  }
  const comisionesBanco = banco.meses.reduce((a, m) => a + m.comisiones_centavos, 0);
  assert.equal(b.total_centavos, comisionesBanco);
  assert.equal(b.grupos.reduce((a, g) => a + g.total_centavos, 0), comisionesBanco);
  // Lo esperado, a mano: anualidad 2026 + dos pagos tardíos + la «otra» + cinco manejos + dos retiros.
  assert.equal(comisionesBanco, 165000 + 2 * 45000 + 3500 + 5 * 11600 + 2 * 3000);
  // Cada fila del universo cae en UN grupo: el conteo cuadra con las filas que `mesDeComision` acepta en la ventana.
  const universo = filasDeGasto(filas, TAX).filter((f) => MESES.includes(mesDeComision(f)));
  assert.equal(b.grupos.reduce((a, g) => a + g.n, 0), universo.length);
  // Intereses e IVA: copiados INTACTOS de `loDelBanco`, ni sumados al bloque ni recalculados.
  assert.deepEqual(
    [b.contexto.intereses_centavos, b.contexto.iva_centavos, b.contexto.n_meses_medidos],
    [banco.meses.reduce((a, m) => a + m.intereses_centavos, 0), banco.meses.reduce((a, m) => a + m.iva_centavos, 0), banco.n_meses_medidos],
  );
  assert.equal(b.contexto.intereses_centavos, 5 * 51200);
  assert.equal(b.contexto.iva_centavos, 5 * 8192);
  assert.deepEqual(b.contexto.lleva_a, ["plan"]);
  assert.match(b.contexto.dicho, /no se cancelan/i);
  // Lo posible queda FUERA de toda suma (no está en `loDelBanco`).
  assert.equal(b.posibles.length, 1);
});

test("…y tampoco entre el bloque de comisiones y el de suscripciones", () => {
  const filas = hogar();
  const b = bloqueDe(filas);
  const sus = detectarRecurrentes({ filas, tax: TAX, hoy: HOY, intervalos: INTERVALOS });
  const enComisiones = new Set(filasDeGasto(filas, TAX).filter((f) => mesDeComision(f) !== null).map((f) => f.linea_hash));
  for (const r of [...sus.recurrentes, ...sus.ya_no_cobran]) {
    for (const c of r.cobros) assert.ok(!enComisiones.has(c.linea_hash), `${r.id} cuenta una comisión`);
  }
  assert.deepEqual(sus.recurrentes.map((r) => r.comercio), ["streamflix"]);
  assert.ok(!b.grupos.some((g) => g.ultimo.linea_hash && sus.recurrentes.some((r) => r.cobros.some((c) => c.linea_hash === g.ultimo.linea_hash))));
});

test("grupos (carpeta, clase): cadencia por el MISMO detector, o «a tu ritmo» con su denominador", () => {
  const b = bloqueDe(hogar());
  assert.equal(b.grupos.length, 5);

  const manejo = grupo(b, NOMINA, "manejo-de-cuenta");
  assert.deepEqual([manejo.confianza, manejo.ritmo.tipo, manejo.ritmo.cadencia, manejo.ritmo.ciclos, manejo.ritmo.importe.clase, manejo.ritmo.vida.estado], ["segura", "cadencia", "mensual", 5, "fijo", "activa"]);
  assert.deepEqual(manejo.ritmo.costo, { al_mes_centavos: 11600, al_anio_centavos: 12 * 11600, aproximado: false });
  assert.match(manejo.ultimo.linea_hash, /^h\d+$/, "el ancla de la decisión (PR 3) viaja");
  assert.equal(manejo.ultimo.fecha, "2026-11-10");

  const anual = grupo(b, ORO, "anualidad");
  assert.deepEqual([anual.confianza, anual.ritmo.tipo, anual.ritmo.cadencia, anual.n, anual.total_centavos], ["segura", "cadencia", "anual", 1, 165000]);
  assert.deepEqual(anual.ritmo.costo, { al_mes_centavos: Math.round(165000 / 12), al_anio_centavos: 165000, aproximado: true });

  const tardio = grupo(b, ORO, "pago-tardio");
  assert.deepEqual([tardio.confianza, tardio.ritmo.tipo, tardio.ritmo.veces, tardio.ritmo.meses_observados], ["segura", "a-tu-ritmo", 2, 5]);
  assert.equal(tardio.ritmo.dicho, "2 veces en 5 meses observados", "el mes en curso no está completo: no entra al denominador");
  assert.deepEqual(tardio.ritmo.costo, { al_mes_centavos: 18000, al_anio_centavos: 12 * 18000, aproximado: true, a_tu_ritmo: true });

  const retiro = grupo(b, NOMINA, "cajero");
  assert.equal(retiro.confianza, "probable", "«comisión retiro» no dice si fue en otro banco");
  assert.equal(retiro.evidencia.find((e) => e.criterio === "clase").dicho, "el texto la sugiere, sin nombrarla");

  const otra = grupo(b, ORO, "otra");
  assert.equal(otra.confianza, "probable");
  assert.deepEqual(otra.por_mes["2026-06"], 3500, "el mes es el periodo del estado, como en `loDelBanco`");
  assert.equal(otra.como_se_evita, COMO_SE_EVITA.otra);

  for (const g of b.grupos) {
    assert.ok(CLASES_DE_COMISION.includes(g.clase) && CONFIANZAS_DE_COMISION.includes(g.confianza) && RITMOS_DE_COMISION.includes(g.ritmo.tipo));
    for (const e of g.evidencia) {
      assert.ok(CUMPLE.includes(e.cumple) && e.dicho.length > 0, JSON.stringify(e));
      assert.doesNotMatch(e.dicho, /\d{4}-\d{2}/, "la evidencia no dice ids de fecha");
    }
  }
  // Lo que se cobra solo, al mes: los cinco grupos tienen costo medido.
  assert.equal(b.se_cobra.n, 5);
  assert.equal(b.se_cobra.al_mes_centavos, b.grupos.reduce((a, g) => a + g.ritmo.costo.al_mes_centavos, 0));
  assert.deepEqual(b.se_cobra.fuera, { sin_ritmo: 0, posibles: 1 });
});

test("«Posible»: una fila FUERA de Comisiones con texto de comisión se lista, no se recategoriza ni se suma", () => {
  const filas = hogar();
  const b = bloqueDe(filas);
  const [p] = b.posibles;
  assert.deepEqual([p.confianza, p.categoria, p.clase, p.importe_centavos, p.institucion], ["posible", "gasto.efectivo", "cajero", 2900, NOMINA]);
  assert.equal(p.linea_hash, filas.find((f) => f.descripcion === "COMISION CAJERO RED").linea_hash);
  assert.equal(filas.find((f) => f.descripcion === "COMISION CAJERO RED").categoria, "gasto.efectivo", "jamás se recategoriza sola");
  assert.ok(!b.grupos.some((g) => g.por_mes["2026-09"] === 2900));
});

test("un mes SIN estado no es un mes sin comisión: sin meses completos no hay ritmo, y se dice", () => {
  const filas = [fila("2026-08-25", 45000, "COMISION POR PAGO TARDIO"), fila("2026-10-25", 45000, "COMISION POR PAGO TARDIO")];
  const b = comisionesDelBanco({ filas, tax: TAX, hoy: HOY, intervalos: [], meses: MESES });
  const [g] = b.grupos;
  assert.deepEqual([g.ritmo.tipo, g.ritmo.meses_observados, g.ritmo.costo], ["a-tu-ritmo", 0, null]);
  assert.equal(g.ritmo.dicho, "ningún mes completo observado en esta carpeta: sin ritmo que decir");
  assert.equal(g.evidencia.find((e) => e.criterio === "ritmo").cumple, "sin-observar");
  assert.deepEqual([b.se_cobra.n, b.se_cobra.al_mes_centavos, b.se_cobra.fuera.sin_ritmo], [0, 0, 1]);
  assert.equal(b.total_centavos, 90000, "lo cobrado se cuenta igual: la suma cruzada no depende del ritmo");
  assert.equal(b.contexto, null, "sin `loDelBanco`, no hay contexto que copiar");
});

test("una comisión mensual que dejó de cobrarse (días observados): cadencia, «ya no cobra», sin costo", () => {
  const filas = ["03", "04", "05", "06", "07"].map((m) => fila(`2026-${m}-10`, 11600, "COMISION MANEJO DE CUENTA", { institucion: NOMINA }));
  const b = comisionesDelBanco({ filas, tax: TAX, hoy: HOY, intervalos: [obs(NOMINA)], meses: MESES });
  const [g] = b.grupos;
  assert.deepEqual([g.ritmo.tipo, g.ritmo.vida.estado, g.ritmo.costo, g.total_centavos], ["cadencia", "ya-no-cobra", null, 2 * 11600]);
  assert.match(g.ritmo.dicho, /no cobró hacia el 10 ago, y esos días están en tus estados$/);
  assert.equal(b.se_cobra.al_mes_centavos, 0);
});

test("PURO: sin fs, sin libro, sin reloj", () => {
  const src = readFileSync(join(AQUI, "comisiones-modelo.mjs"), "utf8");
  assert.doesNotMatch(src, /node:fs|from "fs"|ledger|DatabaseSync|new Date\(\)|Date\.now/);
});
