// Recibo 0402 — el REFINANCIAMIENTO: una tarjeta liquidada por traspaso de un préstamo nuevo
// (SPEC-finanzas§pago-hecho-6, SPEC-onboarding§refinanciamiento), sobre hogares SINTÉTICOS:
//   · el traspaso baja la tarjeta y su corte, y NO sale de lo disponible (no es gasto);
//   · SIN DOBLE CONTEO: la deuda se MUDA (tarjeta − X, préstamo + X) y, cuando el estado de la
//     tarjeta trae el abono, la marca se confirma y deja de restarse aparte (la deuda total no baja dos veces);
//   · un traspaso cuyo préstamo no está vivo no baja nada (bajaría una deuda sin subir la otra);
//   · el juicio de las liquidaciones (jamás más que el préstamo) y la agrupación para mirarlas;
//   · el acto simula en memoria el alta del préstamo con la MISMA puerta de la ficha.
// Cifras redondas inventadas; libros en memoria.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openLedger } from "./ledger.mjs";
import { insumosDePagos } from "./pagos-disco.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { validarModeloPagos } from "./pagos-contrato.mjs";
import { evaluarPagosHechos, efectosDePagos, efectoSobreCifra, erroresDePagoHecho, referenciaDeDeuda } from "./pago-hecho.mjs";
import { sembrarPagos, estadoConMovimientos, marcarDirecto, HOY_SINT as HOY } from "./pago-hecho-sintetico.mjs";
import { juzgarLiquidaciones, marcasDeTraspaso, refinanciamientosDelModelo, fotoDelCambio } from "./refinanciamiento.mjs";
import { deudaPorCuentaTrasPagos } from "./tablero-hogar-modelo.mjs";

const SALDO = 1000000;      // lo que la tarjeta «Azul» debe en su último estado (septiembre)
const PRESTAMO = 1200000;   // el préstamo nuevo
const LIQUIDA = 1000000;    // lo que el préstamo le pagó a la tarjeta

/** Un hogar con la tarjeta «Azul» (estado de septiembre) y el préstamo NUEVO «Consolida». */
function hogar({ conPrestamo = true } = {}) {
  const db = sembrarPagos(openLedger(":memory:"), { prestamo: null });
  if (conPrestamo) {
    db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, dia_pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)")
      .run("Consolida", 1, PRESTAMO, "24", "18", 0, 5, "s1");
    const v = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
    for (const campo of ["monto", "tasa", "plazo"]) v.run("prestamo", "Consolida", campo, "declarado", "2026-10-15");
  }
  return db;
}
const modelo = (db) => {
  const m = construirModeloPagos(insumosDePagos({ db, hoy: HOY }), { hoy: HOY });
  assert.deepEqual(validarModeloPagos(m).errores ?? [], []);
  return m;
};
const totalDeuda = (m) => fotoDelCambio(m, { prestamo: "Consolida", tarjetas: ["Azul"] });
const corteVigente = (m) => m.veredicto.meses.flatMap((x) => x.cortes).find((c) => c.etiqueta === "Azul" && c.vigente);

test("la FORMA: un traspaso es de una tarjeta, tipo otro; el CHECK de la 0051 lo repite", () => {
  const ok = { entidad: "tarjeta", etiqueta: "Azul", fecha: "2026-10-15", centavos: 1, tipo: "otro", traspaso_de: "Consolida" };
  assert.deepEqual(erroresDePagoHecho(ok, { hoy: HOY }), []);
  assert.deepEqual(erroresDePagoHecho({ ...ok, tipo: "minimo" }, { hoy: HOY }), ["traspaso-no-aplica"]);
  assert.deepEqual(erroresDePagoHecho({ ...ok, entidad: "prestamo", etiqueta: "Auto", tipo: "otro" }, { hoy: HOY }), ["traspaso-no-aplica"]);
  const db = hogar();
  assert.throws(() => marcarDirecto(db, { fecha: "2026-10-15", centavos: 1000, tipo: "minimo", traspaso_de: "Consolida" }), /CHECK/);
  assert.throws(() => marcarDirecto(db, { fecha: "2026-10-15", centavos: 1000, traspaso_de: "" }), /CHECK/);
});

test("EL TRASPASO baja la tarjeta y su corte, y NO sale de lo disponible: ni lo pagado del mes ni lo que queda se mueven", () => {
  const db = hogar();
  const antes = modelo(db);
  marcarDirecto(db, { fecha: "2026-10-15", centavos: LIQUIDA, traspaso_de: "Consolida" });
  const despues = modelo(db);
  const m = despues.pagos_hechos[0];
  assert.equal(m.traspaso_de, "Consolida");
  assert.equal(m.estado, "declarado");
  assert.equal(m.efecto, "resta");
  assert.equal(m.sale_de_disponible.centavos, 0, "el traspaso no salió de la caja del mes");
  assert.equal(despues.veredicto.pagado.centavos, antes.veredicto.pagado.centavos);
  assert.equal(despues.veredicto.queda.centavos, antes.veredicto.queda.centavos);
  const ficha = despues.fichas.find((f) => f.etiqueta === "Azul");
  assert.equal(ficha.deuda_modelo_tras_pagos.centavos, SALDO - LIQUIDA);
  // El corte que vence baja por lo pagado (piso 0): el préstamo lo liquidó.
  assert.ok(corteVigente(antes).monto.centavos > 0);
  assert.equal(corteVigente(despues).monto.centavos, 0);
  // Un pago de CAJA del mismo monto, en cambio, sí sale de lo disponible: la diferencia es el traspaso.
  const caja = hogar();
  marcarDirecto(caja, { fecha: "2026-10-15", centavos: LIQUIDA });
  assert.equal(modelo(caja).pagos_hechos[0].sale_de_disponible.centavos, LIQUIDA);
});

test("SIN DOBLE CONTEO: la deuda se MUDA, y el estado que trae el abono no la baja otra vez", () => {
  // Antes del refinanciamiento: la tarjeta y nada más.
  const sin = modelo(hogar({ conPrestamo: false }));
  const T = totalDeuda(sin).deuda_total_centavos;
  assert.equal(T, SALDO);
  // Registrado: el préstamo entra (+ PRESTAMO) y la tarjeta baja (− LIQUIDA). Lo que sobra del préstamo
  // es deuda real (comisiones o efectivo): la total sube exactamente eso, ni un peso más.
  const db = hogar();
  marcarDirecto(db, { fecha: "2026-10-15", centavos: LIQUIDA, traspaso_de: "Consolida" });
  const reg = totalDeuda(modelo(db));
  assert.equal(reg.deuda_tarjetas_centavos, SALDO - LIQUIDA);
  assert.equal(reg.deuda_prestamos_centavos, PRESTAMO);
  assert.equal(reg.deuda_total_centavos, T + PRESTAMO - LIQUIDA);
  // Llega el estado de octubre de la tarjeta con el abono (2 días después) y el saldo nuevo; la ingesta
  // pone su saldo y su marca con el periodo del documento. La marca se CONFIRMA y ya no resta aparte.
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: SALDO - LIQUIDA, movimientos: [{ fecha: "2026-10-17", monto: LIQUIDA }] });
  db.prepare("UPDATE tarjeta SET saldo_centavos = ? WHERE etiqueta = 'Azul'").run(SALDO - LIQUIDA);
  db.prepare("UPDATE verificacion SET verificado_en = ? WHERE entidad = 'tarjeta' AND etiqueta = 'Azul' AND campo = 'saldo'").run("2026-10-01");
  const conf = modelo(db);
  const m = conf.pagos_hechos[0];
  assert.equal(m.estado, "confirmado");
  assert.equal(m.por, "estado-de-cuenta");
  assert.equal(m.efecto, "ya-incluido");
  const despues = totalDeuda(conf);
  assert.equal(despues.deuda_tarjetas_centavos, SALDO - LIQUIDA, "la tarjeta no baja dos veces");
  assert.equal(despues.deuda_total_centavos, reg.deuda_total_centavos);
  assert.equal(m.sale_de_disponible.centavos, 0);
});

test("un traspaso cuyo préstamo no está VIVO no baja nada (fail-closed) y lo dice", () => {
  const db = hogar({ conPrestamo: false });
  marcarDirecto(db, { fecha: "2026-10-15", centavos: LIQUIDA, traspaso_de: "Fantasma" });
  const m = modelo(db);
  const p = m.pagos_hechos[0];
  assert.equal(p.efecto, "no-aplica");
  assert.equal(p.efecto_motivo, "traspaso-sin-prestamo");
  assert.match(p.efecto_glosa, /no está vivo/);
  assert.equal(m.fichas[0].deuda_modelo_tras_pagos.centavos, SALDO);
  // Sin la lista de préstamos tampoco se adivina.
  const [ev] = evaluarPagosHechos({ marcas: [{ id: 1, entidad: "tarjeta", etiqueta: "Azul", fecha: "2026-10-15", centavos: 1, tipo: "otro", traspaso_de: "Consolida" }], tarjetas: [{ etiqueta: "Azul", institucion: "bbva", pago: 10 }] });
  assert.equal(efectoSobreCifra(ev, { tipo: "tecleada", fecha: "2026-01-01" }).motivo, "traspaso-sin-prestamo");
});

test("`efectosDePagos`: el corte recibe el traspaso, lo disponible del mes no", () => {
  const db = hogar();
  marcarDirecto(db, { fecha: "2026-10-15", centavos: LIQUIDA, traspaso_de: "consolida" });
  const ins = insumosDePagos({ db, hoy: HOY });
  const evs = evaluarPagosHechos({ marcas: ins.pagos_hechos, tarjetas: ins.tarjetas, evidencia: ins.evidencia_pagos, prestamos: ins.prestamos, gastosFijos: ins.gastos_fijos });
  assert.equal(evs[0].traspaso_de, "Consolida", "la etiqueta canónica del préstamo");
  const ef = efectosDePagos({ evaluaciones: evs, referenciaDeDeuda: referenciaDeDeuda(ins.verificaciones), hoy: HOY });
  assert.equal(ef.pagadoCortePorEtiqueta.Azul, LIQUIDA);
  assert.deepEqual(ef.pagadoPorMes, {});
  assert.equal(ef.porMarca.get(evs[0]).por_traspaso, true);
});

test("`juzgarLiquidaciones`: jamás más que el préstamo; tarjeta viva, una vez, con monto; fecha de hecho", () => {
  const vivas = [{ etiqueta: "Azul" }, { etiqueta: "Verde" }];
  const base = { vivas, prestamoCentavos: PRESTAMO, fecha: "2026-10-15", hoy: HOY };
  const ok = juzgarLiquidaciones({ ...base, tarjetas: [{ etiqueta: "azul", monto: "$10,000.00" }] });
  assert.deepEqual(ok, { ok: true, liquidaciones: [{ etiqueta: "Azul", centavos: LIQUIDA }], liquidado_centavos: LIQUIDA, resto_centavos: PRESTAMO - LIQUIDA });
  const no = (extra) => juzgarLiquidaciones({ ...base, ...extra }).errores;
  assert.deepEqual(no({ tarjetas: [{ etiqueta: "Azul", monto: "10000" }, { etiqueta: "Verde", monto: "5000" }] }), ["liquidado-excede-prestamo"]);
  assert.deepEqual(no({ tarjetas: [{ etiqueta: "Azul", monto: "1" }, { etiqueta: "AZUL", monto: "1" }] }), ["tarjeta-repetida"]);
  assert.deepEqual(no({ tarjetas: [{ etiqueta: "Roja", monto: "1" }] }), ["tarjeta-desconocida"]);
  assert.deepEqual(no({ tarjetas: [{ etiqueta: "Azul", monto: "0" }] }), ["monto-de-tarjeta-invalido"]);
  assert.deepEqual(no({ tarjetas: [] }), ["sin-tarjetas"]);
  assert.deepEqual(no({ tarjetas: [{ etiqueta: "Azul", monto: "1" }], fecha: "2026-10-21" }), ["fecha-del-traspaso-futura"]);
  assert.deepEqual(no({ tarjetas: [{ etiqueta: "Azul", monto: "1" }], prestamoCentavos: null }), ["monto-del-prestamo-requerido"]);
});

test("`refinanciamientosDelModelo` agrupa por préstamo las marcas VIVAS; el panel de deuda DICE la mudanza", () => {
  const db = hogar();
  const id = marcarDirecto(db, { fecha: "2026-10-15", centavos: LIQUIDA, traspaso_de: "Consolida" });
  const m = modelo(db);
  const [g] = refinanciamientosDelModelo(m);
  assert.equal(g.prestamo, "Consolida");
  assert.equal(g.vivo, true);
  assert.equal(g.liquidado_centavos, LIQUIDA);
  assert.equal(g.prestamo_centavos, PRESTAMO);
  assert.deepEqual(g.tarjetas.map((t) => [t.id, t.etiqueta, t.estado]), [[id, "Azul", "declarado"]]);
  const cuentas = deudaPorCuentaTrasPagos(m).cuentas;
  assert.deepEqual(cuentas.find((c) => c.etiqueta === "Azul").traspaso, { liquidada_por: ["Consolida"] });
  assert.deepEqual(cuentas.find((c) => c.etiqueta === "Consolida").traspaso, { liquido: ["Azul"] });
  db.prepare("UPDATE pago_hecho SET retirado_en = ?, retiro_motivo = 'error-de-captura' WHERE id = ?").run(HOY, id);
  assert.deepEqual(refinanciamientosDelModelo(modelo(db)), []);
});

test("`marcasDeTraspaso` simula lo que guardará `marcar-pago --traspaso-de` (en memoria, ids que no chocan)", () => {
  const ms = marcasDeTraspaso({ prestamo: "Consolida", fecha: "2026-10-15", liquidaciones: [{ etiqueta: "Azul", centavos: 5 }], hoy: HOY });
  assert.deepEqual(ms, [{ id: -1, entidad: "tarjeta", etiqueta: "Azul", fecha: "2026-10-15", centavos: 5, tipo: "otro", fuente: "declarado", declarado_en: HOY, retirado_en: null, retiro_motivo: null, traspaso_de: "Consolida" }]);
});
