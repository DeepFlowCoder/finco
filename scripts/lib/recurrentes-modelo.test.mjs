// Tests del detector de recurrentes (`recurrentes-modelo.mjs`, PURO; `SPEC-app-local§suscripciones`,
// PR 1), sobre filas y comercios INVENTADOS — ningún libro, ningún `data/`:
//   · los 7 casos de la sonda del diseño (A–G), donde `fugasDelGasto` fallaba en 5;
//   · un mes sin observar dentro de la racha no la rompe ni suma (y uno observado sin cobro sí la rompe);
//   · una carpeta sin estado tras el último cobro: «sin confirmar», jamás «ya no cobra»;
//   · «mercado pago» con espacio no se come al comercio;
//   · lo sin nombre legible se agrupa por importe exacto y no pasa de «Posible»;
//   · la confianza, la evidencia y el costo salen del modelo; el total no suma lo posible.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectarRecurrentes, seCobraSolo, costoDe, CONFIANZAS, CADENCIAS, CLASES_DE_IMPORTE, ESTADOS_DE_VIDA, CRITERIOS, CUMPLE,
  CORTES_DE_RACHA, CICLOS_SEGURA, TOLERANCIA_DIA, VARIACION_ACOTADA_PCT, DIAS_ANUAL, HOLGURA_ANUAL, HUECOS_SEGUIDOS_MAX,
} from "./recurrentes-modelo.mjs";
import { comercioDe, MESES_DE_RECURRENTE } from "./gasto-modelo.mjs";
import { TOLERANCIA_DIAS_DUP } from "./dedup-estados.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const TAX = JSON.parse(readFileSync(join(AQUI, "..", "..", "taxonomy.json"), "utf8"));
const HOY = "2026-11-17";
const SUS = "gasto.suscripciones";
let n = 0;
const fila = (fecha, centavos, descripcion, { institucion = "amex/oro", categoria = SUS, origen = "taxonomia", ...extra } = {}) =>
  ({ id: ++n, linea_hash: `h${n}`, fecha, monto_centavos: -centavos, descripcion, categoria, origen, regla: null, institucion, ...extra });
const mensual = (meses, dia, centavos, descripcion, op) => meses.map((m) => fila(`2026-${m}-${dia}`, centavos, descripcion, op));
/** La carpeta tiene estados cargados de `desde` a `hasta` (la observación de `intervalosDeEstados`). */
const obs = (institucion, desde = "2025-01-01", hasta = HOY) => ({ institucion, desde, hasta });
const detectar = (filas, intervalos, hoy = HOY) => detectarRecurrentes({ filas, tax: TAX, hoy, intervalos });
const solo = (res) => { assert.equal(res.recurrentes.length, 1, JSON.stringify(res.recurrentes.map((r) => r.id))); return res.recurrentes[0]; };
const criterio = (r, c) => r.evidencia.filter((e) => e.criterio === c);

test("constantes: cada una con la vara que la app ya usa", () => {
  assert.equal(CICLOS_SEGURA, MESES_DE_RECURRENTE, "los dos detectores no discrepan sobre qué es recurrente");
  assert.equal(TOLERANCIA_DIA, TOLERANCIA_DIAS_DUP);
  assert.deepEqual([VARIACION_ACOTADA_PCT, DIAS_ANUAL, HOLGURA_ANUAL, HUECOS_SEGUIDOS_MAX], [5, 365, 15, 2]);
  assert.deepEqual(CONFIANZAS, ["segura", "probable", "posible"]);
  for (const l of [CONFIANZAS, CADENCIAS, CLASES_DE_IMPORTE, ESTADOS_DE_VIDA, CRITERIOS, CUMPLE, CORTES_DE_RACHA]) assert.ok(Object.isFrozen(l));
});

test("A · fija seis meses seguidos: Segura, mensual, fija, activa, con su costo", () => {
  const r = solo(detectar(mensual(["06", "07", "08", "09", "10", "11"], "12", 24900, "STREAMFLIX MX"), [obs("amex/oro")]));
  assert.equal(r.comercio, "streamflix");
  assert.deepEqual([r.cadencia, r.ciclos, r.importe.clase, r.confianza, r.vida.estado], ["mensual", 6, "fijo", "segura", "activa"]);
  assert.equal(r.vida.proximo, "2026-12-12");
  assert.deepEqual(r.costo, { al_mes_centavos: 24900, al_anio_centavos: 298800, aproximado: false });
  assert.equal(r.ultimo.linea_hash, r.cobros.at(-1).linea_hash, "el ancla del PR 3 viaja");
  for (const e of r.evidencia) {
    assert.ok(CRITERIOS.includes(e.criterio) && CUMPLE.includes(e.cumple) && e.dicho.length > 0, JSON.stringify(e));
    assert.doesNotMatch(e.dicho, /\d{4}-\d{2}/, "la evidencia no dice ids de fecha");
    assert.doesNotMatch(e.dicho, /\bvos\b|ten[ée]s\b/, "de tú");
  }
  assert.ok(r.evidencia.filter((e) => e.criterio !== "hueco").every((e) => e.cumple === "si"));
});

test("B · cobrada en dólares (varía centavos): acotada, SIN cambio de precio, Segura", () => {
  const filas = [["06", 35112], ["07", 35490], ["08", 34987], ["09", 35820], ["10", 36004], ["11", 35577]]
    .map(([m, c]) => fila(`2026-${m}-03`, c, "CHATBOTPRO SUBSCRIPTION"));
  const r = solo(detectar(filas, [obs("amex/oro")]));
  assert.equal(r.importe.clase, "acotado");
  assert.equal(r.importe.cambio_de_precio, null, "un cobro en dólares que varía centavos NO subió");
  assert.ok(r.importe.variacion_pct <= VARIACION_ACOTADA_PCT);
  assert.equal(r.confianza, "segura");
  assert.match(criterio(r, "importe")[0].dicho, /^varía hasta \d+ % de un cobro a otro$/);
  assert.equal(r.costo.al_mes_centavos, 35577, "al mes = el ÚLTIMO cobro (el precio de hoy)");
});

test("B, el otro lado · un aumento real fuera de lo acotado SÍ es cambio de precio (y la clase es la del precio nuevo)", () => {
  const filas = [...mensual(["06", "07", "08", "09"], "05", 14900, "VIDEOMAX"), ...mensual(["10", "11"], "05", 16900, "VIDEOMAX")];
  const r = solo(detectar(filas, [obs("amex/oro")]));
  assert.deepEqual(r.importe.cambio_de_precio, { antes_centavos: 14900, ahora_centavos: 16900, desde: "2026-10-05", direccion: "subio" });
  assert.equal(r.importe.clase, "fijo");
  assert.equal(r.confianza, "segura");
  assert.match(criterio(r, "importe")[0].dicho, /^subió de precio desde el 5 oct/);
  // El aumento en el ÚLTIMO cobro también se ve.
  const ultimo = solo(detectar([...mensual(["06", "07", "08", "09", "10"], "05", 14900, "VIDEOMAX"), fila("2026-11-05", 16900, "VIDEOMAX")], [obs("amex/oro")]));
  assert.equal(ultimo.importe.cambio_de_precio?.direccion, "subio");
});

test("C · el mismo comercio cada mes en DOS tarjetas: dos recurrentes, cada uno «también se cobra en» el otro", () => {
  const filas = ["08", "09", "10", "11"].flatMap((m) => [
    fila(`2026-${m}-05`, 14900, "MUSICAPP PREMIUM", { institucion: "amex/oro" }),
    fila(`2026-${m}-20`, 14900, "MUSICAPP PREMIUM", { institucion: "bbva/azul" }),
  ]);
  const { recurrentes } = detectar(filas, [obs("amex/oro"), obs("bbva/azul", "2025-01-01", "2026-10-31")]);
  assert.equal(recurrentes.length, 2);
  assert.deepEqual(recurrentes.map((r) => r.institucion).sort(), ["amex/oro", "bbva/azul"]);
  for (const r of recurrentes) {
    assert.equal(r.comercio, "musicapp");
    assert.equal(r.ciclos, 4);
    assert.deepEqual(r.tambien_en, [r.institucion === "amex/oro" ? "bbva/azul" : "amex/oro"]);
  }
});

test("D · cancelada (último cobro en julio, hoy noviembre, estados cargados): «ya no cobra», fuera de las sumas", () => {
  const res = detectar(mensual(["03", "04", "05", "06", "07"], "08", 9900, "NUBEFOTOS STORAGE"), [obs("amex/oro")]);
  assert.equal(res.recurrentes.length, 0);
  assert.equal(res.ya_no_cobran.length, 1);
  const r = res.ya_no_cobran[0];
  assert.deepEqual([r.vida.estado, r.vida.esperado], ["ya-no-cobra", "2026-08-08"]);
  assert.deepEqual(criterio(r, "vida").map((e) => [e.cumple, e.dicho]), [["no", "no cobró hacia el 8 ago, y esos días están en tus estados"]]);
  assert.equal(seCobraSolo(res).al_mes_centavos, 0);
  assert.equal(seCobraSolo(res).fuera.ya_no_cobran, 1);
});

test("E · anual (dos cobros a doce meses): anual, Probable, al mes ≈ ÷ 12, esperando el cobro del año que viene", () => {
  const filas = [fila("2025-10-15", 129900, "ANTIVIRUSPLUS ANUAL"), fila("2026-10-15", 139900, "ANTIVIRUSPLUS ANUAL")];
  for (const intervalos of [[obs("amex/oro")], []]) {
    const r = solo(detectar(filas, intervalos));
    assert.deepEqual([r.cadencia, r.ciclos, r.confianza], ["anual", 2, "probable"], `con observación: ${intervalos.length}`);
    assert.deepEqual(r.costo, { al_mes_centavos: Math.round(139900 / 12), al_anio_centavos: 139900, aproximado: true });
    assert.equal(r.vida.estado, "activa");
    assert.equal(criterio(r, "vida")[0].dicho, "esperando el cobro de oct 2027");
  }
  // Una anual FUERA de Suscripciones no pasa de Posible.
  const fuera = solo(detectar(filas.map((f) => ({ ...f, categoria: "gasto.salud" })), [obs("amex/oro")]));
  assert.equal(fuera.confianza, "posible");
});

test("F · taller en feb, jun y nov (meses salteados y OBSERVADOS): no es recurrente", () => {
  const filas = mensual(["02", "06", "11"], "02", 45000, "TALLERAUTO SERVICIO", { categoria: "gasto.transporte" });
  const res = detectar(filas, [obs("amex/oro")]);
  assert.deepEqual([res.recurrentes.length, res.ya_no_cobran.length, res.debiles], [0, 0, 0]);
  // Y sin un solo estado cargado tampoco: tres meses seguidos sin observar ya no son evidencia.
  const ciego = detectar(filas, []);
  assert.deepEqual([ciego.recurrentes.length, ciego.ya_no_cobran.length], [0, 0]);
});

test("G · comisión de manejo de cuenta cinco meses: NO es suscripción; su bloque es el de comisiones (PR 2, recibo 0388)", () => {
  const inst = "_cuentas/banco/nomina";
  const res = detectar(mensual(["07", "08", "09", "10", "11"], "10", 11600, "COMISION MANEJO DE CUENTA", { institucion: inst, categoria: "gasto.comisiones" }), [obs(inst)]);
  assert.deepEqual([res.recurrentes.length, res.ya_no_cobran.length, res.debiles], [0, 0, 0], "ningún peso en los dos bloques");
  // Fuera de Comisiones, el mismo texto sigue siendo un candidato del detector (y en comisiones, sólo «Posible»).
  const fuera = solo(detectar(mensual(["07", "08", "09", "10", "11"], "10", 11600, "COMISION MANEJO DE CUENTA", { institucion: inst, categoria: "gasto.servicios" }), [obs(inst)]));
  assert.deepEqual([fuera.cadencia, fuera.ciclos, fuera.importe.clase, fuera.confianza], ["mensual", 5, "fijo", "probable"]);
});

test("intereses e IVA no son una decisión: no entran aunque se repitan cada mes", () => {
  const filas = [
    ...mensual(["07", "08", "09", "10", "11"], "10", 51200, "INTERES ORDINARIO", { categoria: "gasto.comisiones" }),
    ...mensual(["07", "08", "09", "10", "11"], "10", 8192, "IVA DE INTERESES", { categoria: "gasto.comisiones" }),
  ];
  const res = detectar(filas, [obs("amex/oro")]);
  assert.deepEqual([res.recurrentes.length, res.ya_no_cobran.length, res.debiles], [0, 0, 0]);
});

test("un mes SIN OBSERVAR dentro de la racha no la rompe ni suma, y se dice; uno OBSERVADO sin cobro sí la rompe", () => {
  const filas = mensual(["06", "07", "08", "10", "11"], "12", 24900, "STREAMFLIX MX");
  const conHueco = solo(detectar(filas, [obs("amex/oro", "2025-01-01", "2026-08-31"), obs("amex/oro", "2026-10-01", HOY)]));
  assert.deepEqual([conHueco.ciclos, conHueco.huecos, conHueco.confianza], [5, ["2026-09"], "segura"]);
  assert.deepEqual(criterio(conHueco, "hueco").map((e) => [e.cumple, e.dicho]), [["sin-observar", "⊘ sep 2026 sin estado cargado: no cuenta ni rompe la racha"]]);

  const salteado = solo(detectar(filas, [obs("amex/oro")]));
  assert.deepEqual([salteado.ciclos, salteado.huecos, salteado.corte], [2, [], "ciclo-sin-cobro"]);
  assert.equal(salteado.confianza, "probable", "Suscripciones con 2 ciclos");
});

test("una carpeta SIN estado tras el último cobro: sigue activa «sin confirmar» y suma", () => {
  const res = detectar(mensual(["05", "06", "07", "08", "09"], "12", 24900, "STREAMFLIX MX"), [obs("amex/oro", "2025-01-01", "2026-09-30")]);
  const r = solo(res);
  assert.deepEqual([r.vida.estado, r.vida.esperado], ["sin-confirmar", "2026-10-12"]);
  assert.deepEqual(criterio(r, "vida").map((e) => e.cumple), ["sin-observar"]);
  assert.equal(seCobraSolo(res).al_mes_centavos, 24900, "un mes sin estado cargado no es un mes sin cobro");
});

test("«mercado pago» con espacio no se come al comercio: dos suscripciones por la pasarela son DOS recurrentes", () => {
  assert.equal(comercioDe({ descripcion: "MERCADO PAGO STREAMFLIX" }), "mercado", "el filo que la sonda nombró");
  const filas = ["07", "08", "09", "10", "11"].flatMap((m) => [
    fila(`2026-${m}-04`, 9900, "MERCADO PAGO STREAMFLIX"),
    fila(`2026-${m}-21`, 5900, "MERCADO PAGO MUSICAPP"),
  ]);
  const { recurrentes } = detectar(filas, [obs("amex/oro")]);
  assert.deepEqual(recurrentes.map((r) => [r.comercio, r.ciclos, r.confianza]).sort(), [["musicapp", 5, "segura"], ["streamflix", 5, "segura"]]);
});

test("sin nombre legible: se agrupa por (carpeta, importe exacto), jamás pasa de Posible y no suma", () => {
  const filas = [
    ...mensual(["06", "07", "08", "09", "10", "11"], "09", 19900, "PAGO 4029", { categoria: "sin-categoria", origen: null }),
    ...mensual(["06", "07", "08", "09", "10", "11"], "16", 7500, "CARGO 4029", { categoria: "sin-categoria", origen: null }),
  ];
  const res = detectar(filas, [obs("amex/oro")]);
  assert.equal(res.recurrentes.length, 2, "dos importes, dos grupos");
  for (const r of res.recurrentes) {
    assert.deepEqual([r.via, r.comercio, r.confianza, r.ciclos], ["importe", null, "posible", 6]);
    assert.equal(criterio(r, "nombre")[0].cumple, "no");
  }
  assert.deepEqual(seCobraSolo(res), { al_mes_centavos: 0, al_anio_centavos: 0, n: 0, aproximado: false, fuera: { posibles: 2, ya_no_cobran: 0 } });
});

test("la confianza: probable fuera de Suscripciones, posible con importe variable, y lo débil se CUENTA", () => {
  const gym = solo(detectar(mensual(["07", "08", "09", "10", "11"], "01", 59900, "GIMNASIOFIT", { categoria: "gasto.salud" }), [obs("amex/oro")]));
  assert.equal(gym.confianza, "probable");
  const variable = solo(detectar([["07", 30000], ["08", 52000], ["09", 18000], ["10", 41000], ["11", 27000]]
    .map(([m, c]) => fila(`2026-${m}-03`, c, "LUZPLUS", { categoria: "gasto.servicios" })), [obs("amex/oro")]));
  assert.deepEqual([variable.importe.clase, variable.confianza], ["variable", "posible"]);
  // Dos meses seguidos fuera de Suscripciones con importe fijo: debajo de Posible.
  const debil = detectar(mensual(["10", "11"], "06", 32000, "CAFEDELBARRIO", { categoria: "gasto.restaurantes" }), [obs("amex/oro")]);
  assert.deepEqual([debil.recurrentes.length, debil.debiles], [0, 1]);
  // Más cobros del mismo comercio en la carpeta, fuera del patrón: no pasa de Posible.
  const mezcla = solo(detectar([...mensual(["07", "08", "09", "10", "11"], "15", 9900, "TIENDAZON PRIME"), fila("2026-09-27", 45000, "TIENDAZON PRIME")], [obs("amex/oro")]));
  assert.deepEqual([mezcla.fuera_del_patron, mezcla.confianza], [1, "posible"]);
  // Una regla dudosa no da Segura.
  const dudosa = solo(detectar(mensual(["07", "08", "09", "10", "11"], "15", 9900, "STREAMFLIX MX", { origen: "ambiguo" }), [obs("amex/oro")]));
  assert.equal(dudosa.confianza, "probable");
});

test("el total «Se cobra solo» suma Segura + Probable activos y ordena por lo que cuesta al año", () => {
  const filas = [
    ...mensual(["07", "08", "09", "10", "11"], "12", 24900, "STREAMFLIX MX"),
    ...mensual(["07", "08", "09", "10", "11"], "01", 59900, "GIMNASIOFIT", { categoria: "gasto.salud" }),
    fila("2025-10-15", 139900, "ANTIVIRUSPLUS"), fila("2026-10-15", 139900, "ANTIVIRUSPLUS"),
    ...mensual(["07", "08", "09", "10", "11"], "09", 19900, "PAGO 4029", { categoria: "sin-categoria", origen: null }),
  ];
  const res = detectar(filas, [obs("amex/oro")]);
  assert.deepEqual(res.recurrentes.map((r) => r.comercio), ["gimnasiofit", "streamflix", null, "antivirusplus"]);
  const t = seCobraSolo(res);
  assert.equal(t.n, 3);
  assert.equal(t.al_mes_centavos, 59900 + 24900 + Math.round(139900 / 12));
  assert.equal(t.al_anio_centavos, 12 * 59900 + 12 * 24900 + 139900);
  assert.equal(t.aproximado, true);
  assert.deepEqual(t.fuera, { posibles: 1, ya_no_cobran: 0 });
  assert.deepEqual(costoDe({ cadencia: "mensual", ultimo: { importe_centavos: 100 } }), { al_mes_centavos: 100, al_anio_centavos: 1200, aproximado: false });
});

test("las etiquetas viajan: lo atribuido al hermano lleva su etiqueta (D4 la suma igual)", () => {
  const filas = mensual(["07", "08", "09", "10", "11"], "12", 24900, "STREAMFLIX MX");
  const etiquetas = { version: 1, marcas: [{ linea_hash: filas.at(-1).linea_hash, atribucion: "hermano" }] };
  const r = solo(detectarRecurrentes({ filas, tax: TAX, hoy: HOY, intervalos: [obs("amex/oro")], etiquetas }));
  assert.deepEqual(r.etiqueta, { beneficiario: null, atribucion: "hermano" });
  assert.equal(seCobraSolo({ recurrentes: [r] }).n, 1);
});

test("PURO: sin fs, sin libro, sin reloj", () => {
  const src = readFileSync(join(AQUI, "recurrentes-modelo.mjs"), "utf8");
  assert.doesNotMatch(src, /node:fs|from "fs"|ledger|DatabaseSync|new Date\(\)|Date\.now/);
});
