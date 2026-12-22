// Pruebas de «ya lo pagué» (SPEC-finanzas§pago-hecho): la lib pura (`pago-hecho.mjs`), su resta en
// `planDeCortes` y su efecto en el `ModeloPagos`, sobre ledgers SINTÉTICOS en memoria con el esquema
// real. Un estado por prueba (criterio 1), sin doble conteo medido de las dos formas (criterio 2),
// las reglas 2 y 3 de la resta, D-P3 (b) y lo que mueve cada clase de deuda (criterio 4).
//
// Las de los CLI (identidad de `cabe`, `--monto` por su nombre, centinelas) viven en
// `pago-hecho-cli.test.mjs`; la identidad terminal↔app, en `app-local-pagos.test.mjs`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger } from "./ledger.mjs";
import { insumosDePagos } from "./pagos-disco.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import {
  validarModeloPagos, proyectarSinMontos, ESTADOS_DE_PAGO_HECHO as ESTADOS_C, TIPOS_DE_PAGO_HECHO,
  ENTIDADES_DE_PAGO_HECHO, EFECTOS_DE_PAGO_HECHO, VERSION_MODELO_PAGOS,
} from "./pagos-contrato.mjs";
import {
  evaluarPagosHechos, efectoSobreCifra, efectosDePagos, saldoDePrestamoTrasPagos, erroresDePagoHecho,
  montoDelModelo, resumenDeMarcas, atribucionDePago, ESTADOS_DE_PAGO_HECHO, TIPOS_POR_ENTIDAD, TIPOS_DE_PAGO,
  ENTIDADES_DE_PAGO, VENTANA_DIAS, MOTIVOS_DE_RETIRO,
} from "./pago-hecho.mjs";
import { TOLERANCIA_DIAS_DUP } from "./dedup-estados.mjs";
import { planDeCortes } from "./cortes-de-pago.mjs";
import { CARAS_DE_PAGO_HECHO, renderPagos } from "./pagos-pantalla.mjs";
import { construirModelo } from "./tablero-modelo.mjs";
import { deudaTrasPagos, renderTablero } from "./tablero.mjs";
import { anuncioDePagosHechos } from "./pago-hecho-disco.mjs";
import { sembrarPagos, estadoConMovimientos, filaDeActividad, marcarDirecto, HOY_SINT as HOY } from "./pago-hecho-sintetico.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const nuevo = (opts) => sembrarPagos(openLedger(":memory:"), opts);
const modeloDe = (db) => {
  const m = construirModeloPagos(insumosDePagos({ db, hoy: HOY }), { hoy: HOY });
  const v = validarModeloPagos(m);
  assert.equal(v.ok, true, JSON.stringify(v.errores.slice(0, 5)));
  return m;
};
const marca = (m, id) => m.pagos_hechos.find((x) => x.id === id);
const ficha = (m) => m.fichas.find((f) => f.etiqueta === "Azul");
const corteVigente = (m) => m.veredicto.meses.flatMap((x) => x.cortes).find((c) => c.etiqueta === "Azul" && c.vigente);

// ── la forma: tabla, vocabularios, contrato ─────────────────────────────────────────────────

test("la tabla `pago_hecho` NO tiene columna de estado: el estado se DERIVA (§pago-hecho-1)", () => {
  const db = nuevo();
  const cols = db.prepare("PRAGMA table_info(pago_hecho)").all().map((c) => c.name);
  // `traspaso_de` (0051, recibo 0402) dice de DÓNDE salió el dinero, no el estado de la marca.
  assert.deepEqual(cols.sort(), ["centavos", "declarado_en", "entidad", "etiqueta", "fecha", "fuente", "id", "retirado_en", "retiro_motivo", "tipo", "traspaso_de"]);
});

test("la migración 0037 es ADITIVA y sus CHECK sostienen la forma: tipo por entidad, monto > 0, fecha ≤ declarado, retiro entero, una viva por clave", () => {
  const texto = readFileSync(join(RAIZ, "db", "migrations", "0037_pago_hecho.sql"), "utf8").replace(/--.*$/gm, "");
  assert.doesNotMatch(texto, /\b(DROP|ALTER|DELETE|UPDATE)\b/i, "una migración de «ya lo pagué» no toca otra tabla");
  const db = nuevo();
  const ins = (o) => () => marcarDirecto(db, { fecha: "2026-10-08", centavos: 1000, ...o });
  assert.throws(ins({ entidad: "prestamo", etiqueta: "Auto", tipo: "minimo" }), /CHECK/);
  assert.throws(ins({ entidad: "tarjeta", tipo: "previsto" }), /CHECK/);
  assert.throws(ins({ centavos: 0 }), /CHECK/);
  assert.throws(ins({ fecha: "2026-10-21", declarado_en: "2026-10-20" }), /CHECK/);
  assert.throws(ins({ retirado_en: "2026-10-20" }), /CHECK/, "un retiro sin motivo no entra");
  ins({})();
  assert.throws(ins({}), /UNIQUE/, "dos marcas VIVAS idénticas no existen");
  ins({ retirado_en: "2026-10-20", retiro_motivo: "duplicado" })();
});

test("los vocabularios se cruzan: lib ↔ contrato ↔ pantalla ↔ CHECK de la migración", () => {
  assert.deepEqual(ESTADOS_C, [...ESTADOS_DE_PAGO_HECHO]);
  assert.deepEqual(TIPOS_DE_PAGO_HECHO, [...TIPOS_DE_PAGO]);
  assert.deepEqual(ENTIDADES_DE_PAGO_HECHO, [...ENTIDADES_DE_PAGO]);
  assert.deepEqual(Object.keys(CARAS_DE_PAGO_HECHO).sort(), [...ESTADOS_DE_PAGO_HECHO].sort());
  const sql = readFileSync(join(RAIZ, "db", "migrations", "0037_pago_hecho.sql"), "utf8");
  assert.match(sql, /entidad = 'tarjeta' AND tipo IN \('minimo', 'pngi', 'otro'\)/);
  assert.deepEqual([...TIPOS_POR_ENTIDAD.tarjeta], ["minimo", "pngi", "otro"]);
  assert.deepEqual([...TIPOS_POR_ENTIDAD.prestamo], ["previsto", "otro"]);
  for (const m of MOTIVOS_DE_RETIRO) assert.match(sql, new RegExp(`'${m}'`));
  assert.equal(VENTANA_DIAS, TOLERANCIA_DIAS_DUP, "la ventana de casado es la de §B2-DESFASE: una sola definición");
  assert.ok(VERSION_MODELO_PAGOS >= 3);
  for (const e of ["resta", "ya-incluido", "no-aplica", "sin-fecha", "sin-carril", "sin-deuda"]) assert.ok(EFECTOS_DE_PAGO_HECHO.includes(e));
});

test("`erroresDePagoHecho` niega la forma con su nombre: fecha futura, tipo que no aplica, monto ≤ 0", () => {
  const ok = { entidad: "tarjeta", etiqueta: "Azul", fecha: "2026-10-08", centavos: 100, tipo: "otro" };
  assert.deepEqual(erroresDePagoHecho(ok, { hoy: HOY }), []);
  assert.deepEqual(erroresDePagoHecho({ ...ok, fecha: "2026-10-21" }, { hoy: HOY }), ["fecha-futura"]);
  assert.deepEqual(erroresDePagoHecho({ ...ok, tipo: "previsto" }, { hoy: HOY }), ["tipo-no-aplica"]);
  assert.deepEqual(erroresDePagoHecho({ ...ok, entidad: "prestamo", tipo: "pngi" }, { hoy: HOY }), ["tipo-no-aplica"]);
  assert.deepEqual(erroresDePagoHecho({ ...ok, centavos: 0 }, { hoy: HOY }), ["monto-invalido"]);
  assert.deepEqual(erroresDePagoHecho({ ...ok, entidad: "cuenta" }, { hoy: HOY }), ["entidad-invalida"]);
});

test("la atribución: una tarjeta paga su PRIMER vencimiento ≥ la fecha; un préstamo, su mes", () => {
  assert.deepEqual(atribucionDePago({ entidad: "tarjeta", fecha: "2026-10-08" }, { pago: 10 }), { vencimiento: "2026-10-10", mes: "2026-10" });
  assert.deepEqual(atribucionDePago({ entidad: "tarjeta", fecha: "2026-10-11" }, { pago: 10 }), { vencimiento: "2026-11-10", mes: "2026-11" });
  assert.deepEqual(atribucionDePago({ entidad: "prestamo", fecha: "2026-10-11" }), { vencimiento: null, mes: "2026-10" });
});

// ── criterio 1: un estado por prueba ────────────────────────────────────────────────────────

test("DECLARADO: sin evidencia la marca RESTA — la deuda, el corte pendiente y lo disponible del mes, rotulados `declarado`", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  const m = modeloDe(db);
  const x = marca(m, id);
  assert.deepEqual([x.estado, x.aplica, x.efecto, x.alerta], ["declarado", true, "resta", false]);
  assert.equal(x.monto.estado, "declarado");
  assert.equal(x.monto.fuente, "declarado");
  // la ficha: los `medido` NO se tocan; lo pagado va al lado y lo que queda es derivado
  const f = ficha(m);
  assert.deepEqual([f.tres_numeros.total.centavos, f.tres_numeros.total.estado], [1000000, "medido"]);
  assert.deepEqual([f.pagado.centavos, f.pagado.estado], [400000, "declarado"]);
  assert.deepEqual([f.tras_pagos.total.centavos, f.tras_pagos.total.estado], [600000, "derivado"]);
  assert.equal(f.tras_pagos.pngi.centavos, 600000);
  assert.equal(f.tras_pagos.minimo.centavos, 0, "el mínimo pendiente tiene piso 0");
  assert.equal(f.deuda_modelo_tras_pagos.centavos, 600000);
  // el corte VIGENTE (noviembre) baja a lo pendiente; lo disponible de octubre (el mes del
  // vencimiento que pagó) baja por lo que salió
  const c = corteVigente(m);
  assert.deepEqual([c.monto.centavos, c.pagado.centavos], [600000, 400000]);
  assert.deepEqual([m.veredicto.mes, m.veredicto.pagado.centavos, m.veredicto.queda.centavos], ["2026-10", 400000, 2600000]);
  assert.equal(m.veredicto.cascada[0].paso, "pagado");
  assert.deepEqual(m.veredicto.cascada[0].items.map((it) => it.monto.centavos), [400000]);
});

test("CONFIRMADO por el estado de cuenta: casa al centavo DOS días después (la ventana de §B2) y deja de restar a la cifra del estado", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 600000, movimientos: [{ fecha: "2026-10-10", monto: 400000 }] });
  const m = modeloDe(db);
  const x = marca(m, id);
  assert.deepEqual([x.estado, x.por, x.aplica, x.cubierta_periodo], ["confirmado", "estado-de-cuenta", false, "2026-10"]);
  const f = ficha(m);
  assert.equal(f.tres_numeros.total.centavos, 600000, "la cifra MEDIDA es la del estado nuevo");
  assert.equal(f.pagado.centavos, 0, "el estado ya trae el pago: la ficha no lo resta otra vez");
  assert.equal(f.tras_pagos.total.centavos, 600000);
});

test("CONFIRMADO por la actividad provisional: casa, y SIGUE restando (el saldo sigue siendo el del estado anterior)", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  filaDeActividad(db, { fecha: "2026-10-09", monto: 400000 });
  const m = modeloDe(db);
  const x = marca(m, id);
  assert.deepEqual([x.estado, x.por, x.aplica, x.efecto], ["confirmado", "actividad-provisional", true, "resta"]);
  assert.equal(ficha(m).tras_pagos.total.centavos, 600000);
});

test("LO PROVISIONAL CONFIRMA, NUNCA DESMIENTE: una foto sin el pago deja la marca `declarado`, jamás `no-encontrado`", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  // La foto trae OTRO abono en la ventana (de otro monto) y cargos: ni casa ni desmiente. Sin ese
  // abono la prueba no medía nada — la evidencia sólo guarda lo que baja la deuda (medido por el
  // falsador: con sólo cargos, el sabotaje «la actividad desmiente» quedaba verde).
  filaDeActividad(db, { fecha: "2026-10-09", monto: 150000 });
  filaDeActividad(db, { fecha: "2026-10-09", monto: -12000 });
  filaDeActividad(db, { fecha: "2026-10-18", monto: -3000 });
  const x = marca(modeloDe(db), id);
  assert.deepEqual([x.estado, x.aplica], ["declarado", true]);
});

test("NO-ENCONTRADO: el estado cubre la ventana y no trae ni un pago ⇒ ALERTA nombrada arriba del veredicto, y no mueve ninguna cifra", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 1010000, movimientos: [{ fecha: "2026-10-05", monto: -5000 }, { fecha: "2026-10-19", monto: -5000 }] });
  const m = modeloDe(db);
  const x = marca(m, id);
  assert.deepEqual([x.estado, x.alerta, x.aplica, x.efecto], ["no-encontrado", true, false, "no-aplica"]);
  assert.deepEqual(m.veredicto.alertas.map((a) => [a.id, a.estado]), [[id, "no-encontrado"]]);
  assert.equal(m.veredicto.pagado.centavos, 0, "manda el documento: lo disponible no baja");
  assert.equal(corteVigente(m).pagado.centavos, 0);
});

test("MONTO-DISTINTO: el estado cubre la ventana y trae un pago de OTRO monto ⇒ ALERTA, y manda el documento", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 650000, movimientos: [{ fecha: "2026-10-09", monto: 350000 }, { fecha: "2026-10-19", monto: -5000 }] });
  const m = modeloDe(db);
  const x = marca(m, id);
  assert.deepEqual([x.estado, x.alerta, x.efecto], ["monto-distinto", true, "no-aplica"]);
  assert.equal(m.veredicto.alertas[0].estado, "monto-distinto");
});

test("AMBIGUO (dos candidatos): dos movimientos casan al centavo — no se elige ninguno, y es ALERTA", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 200000, movimientos: [{ fecha: "2026-10-07", monto: 400000 }, { fecha: "2026-10-09", monto: 400000 }] });
  const x = marca(modeloDe(db), id);
  assert.deepEqual([x.estado, x.motivo, x.alerta, x.aplica], ["ambiguo", "dos-candidatos", true, false]);
});

test("AMBIGUO (dos marcas, un candidato): la unicidad MUTUA — el movimiento no se le da a ninguna", () => {
  const db = nuevo();
  const a = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  const b = marcarDirecto(db, { fecha: "2026-10-09", centavos: 400000 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 600000, movimientos: [{ fecha: "2026-10-09", monto: 400000 }] });
  const m = modeloDe(db);
  assert.deepEqual([marca(m, a).estado, marca(m, a).motivo], ["ambiguo", "candidato-disputado"]);
  assert.deepEqual([marca(m, b).estado, marca(m, b).motivo], ["ambiguo", "candidato-disputado"]);
});

test("SIN-CARRIL: un préstamo (ningún documento suyo entra) y una tarjeta de carpeta COMPARTIDA", () => {
  const db = nuevo({ ambigua: true });
  const p = marcarDirecto(db, { entidad: "prestamo", etiqueta: "Auto", fecha: "2026-10-05", centavos: 300000 });
  const t = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  const m = modeloDe(db);
  assert.deepEqual([marca(m, p).estado, marca(m, p).motivo, marca(m, p).aplica], ["sin-carril", "sin-documento-del-acreedor", true]);
  assert.deepEqual([marca(m, t).estado, marca(m, t).motivo], ["sin-carril", "institucion-ambigua"]);
  // REGLA 4 (TODO O NADA): la tarjeta de carpeta ambigua tiene su saldo marcado por un estado que
  // no se sabe cuál es — no se le resta, y por lo tanto tampoco sale de lo disponible.
  assert.equal(marca(m, t).efecto, "sin-carril");
  assert.equal(marca(m, t).sale_de_disponible.centavos, 0);
});

test("RETIRADO: se conserva como historia y no mueve nada", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000, retirado_en: HOY, retiro_motivo: "error-de-captura" });
  const m = modeloDe(db);
  assert.deepEqual([marca(m, id).estado, marca(m, id).aplica, marca(m, id).efecto], ["retirado", false, "no-aplica"]);
  assert.equal(m.veredicto.pagado.centavos, 0);
  assert.equal(ficha(m).tras_pagos.total.centavos, 1000000);
});

// ── criterio 2: SIN DOBLE CONTEO, medido de las dos formas ─────────────────────────────────

test("SIN DOBLE CONTEO (antes/después): la misma marca antes y después de ingerir el estado que la trae deja la deuda y lo disponible en el MISMO número", () => {
  const db = nuevo();
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  const antes = modeloDe(db);
  // Llega el estado de octubre con el pago, y la ingesta marca el saldo nuevo con su periodo.
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 600000, movimientos: [{ fecha: "2026-10-09", monto: 400000 }] });
  db.prepare("UPDATE tarjeta SET saldo_centavos = 600000 WHERE etiqueta = 'Azul'").run();
  db.prepare("UPDATE verificacion SET verificado_en = '2026-10-01' WHERE entidad = 'tarjeta' AND campo = 'saldo'").run();
  const despues = modeloDe(db);
  assert.equal(ficha(antes).tras_pagos.total.centavos, 600000);
  assert.equal(ficha(despues).tras_pagos.total.centavos, 600000, "la deuda bajó DOS veces: el estado ya traía el pago");
  assert.equal(ficha(antes).deuda_modelo_tras_pagos.centavos, ficha(despues).deuda_modelo_tras_pagos.centavos);
  assert.equal(corteVigente(antes).monto.centavos, corteVigente(despues).monto.centavos);
  assert.equal(antes.veredicto.queda.centavos, despues.veredicto.queda.centavos, "lo disponible del mes cambió al llegar el estado");
});

test("SIN DOBLE CONTEO (asentado después del corte): un pago que el banco asienta DESPUÉS del corte sigue restando hasta el estado siguiente", () => {
  const db = nuevo();
  const id = marcarDirecto(db, { fecha: "2026-10-17", centavos: 400000 });
  // El estado de octubre corta el 19: no cubre la ventana entera (17 + 4 = 21) y no trae el pago.
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 1010000, movimientos: [{ fecha: "2026-10-12", monto: -5000 }, { fecha: "2026-10-19", monto: -5000 }] });
  const m = modeloDe(db);
  assert.deepEqual([marca(m, id).estado, marca(m, id).efecto], ["declarado", "resta"]);
  assert.equal(ficha(m).tras_pagos.total.centavos, 610000);
});

// ── reglas 2 y 3 de la resta ────────────────────────────────────────────────────────────────

test("REGLA 2: un saldo TECLEADO el día del pago ya lo trae — ni la deuda ni el corte bajan, pero lo disponible sí (el dinero salió)", () => {
  const db = nuevo({ marcaSaldo: { fuente: "declarado", en: "2026-10-08" } });
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  const m = modeloDe(db);
  assert.deepEqual([marca(m, id).efecto, marca(m, id).efecto_motivo], ["ya-incluido", "ya-incluido"]);
  assert.equal(corteVigente(m).pagado.centavos, 0);
  assert.equal(ficha(m).deuda_modelo_tras_pagos.centavos, 1000000);
  assert.equal(m.veredicto.pagado.centavos, 400000);
  // Control: tecleado el día ANTERIOR al pago, no lo trae y SÍ se resta.
  const db2 = nuevo({ marcaSaldo: { fuente: "declarado", en: "2026-10-07" } });
  marcarDirecto(db2, { fecha: "2026-10-08", centavos: 400000 });
  assert.equal(corteVigente(modeloDe(db2)).pagado.centavos, 400000);
});

test("REGLA 3: una cifra SIN fecha de referencia no recibe la resta — y por la REGLA 4 la marca no mueve nada", () => {
  const db = nuevo({ marcaSaldo: null });
  const id = marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  const m = modeloDe(db);
  assert.deepEqual([marca(m, id).efecto, marca(m, id).efecto_motivo], ["sin-fecha", "cifra-sin-fecha"]);
  assert.equal(m.veredicto.pagado.centavos, 0);
  assert.equal(corteVigente(m).pagado.centavos, 0);
});

test("`efectoSobreCifra` sin modelo: documento posterior ⇒ ya-incluido; anterior ⇒ resta; sin carril ⇒ sin-carril", () => {
  const ev = { estado: "confirmado", fecha: "2026-10-08", cubierta: { periodo: "2026-10" } };
  assert.equal(efectoSobreCifra(ev, { tipo: "documento", periodo: "2026-10", carril_ok: true }).efecto, "ya-incluido");
  assert.equal(efectoSobreCifra(ev, { tipo: "documento", periodo: "2026-09", carril_ok: true }).efecto, "resta");
  assert.equal(efectoSobreCifra(ev, { tipo: "documento", periodo: "2026-10", carril_ok: false, carril_motivo: "institucion-ambigua" }).efecto, "sin-carril");
  assert.equal(efectoSobreCifra({ ...ev, estado: "no-encontrado" }, null).efecto, "no-aplica");
});

// ── D-P3 (b) ────────────────────────────────────────────────────────────────────────────────

test("D-P3 (b): el saldo de un préstamo baja por lo pagado menos UN mes de interés; tasa 0 = todo capital; sin tasa no baja; piso 0", () => {
  assert.deepEqual(saldoDePrestamoTrasPagos(5000000, "12", [{ fecha: "2026-10-05", centavos: 300000 }]).centavos, 4750000);
  assert.equal(saldoDePrestamoTrasPagos(5000000, "0", [{ fecha: "2026-10-05", centavos: 300000 }]).centavos, 4700000);
  const sin = saldoDePrestamoTrasPagos(5000000, null, [{ fecha: "2026-10-05", centavos: 300000 }]);
  assert.deepEqual([sin.centavos, sin.motivo], [5000000, "tasa-no-medida"]);
  assert.equal(saldoDePrestamoTrasPagos(5000000, "12", [{ fecha: "2026-10-05", centavos: 9000000 }]).centavos, 0, "jamás negativo");
  assert.equal(saldoDePrestamoTrasPagos(5000000, "12", [{ fecha: "2026-10-05", centavos: 30000 }]).centavos, 5000000, "un pago menor que el interés no sube el saldo");
});

test("D-P3 (b) en el modelo: `total_tras_pagos` derivado con su supuesto y su motivo; el `total` del modelo no se toca", () => {
  const db = nuevo();
  marcarDirecto(db, { entidad: "prestamo", etiqueta: "Auto", fecha: "2026-10-05", centavos: 300000 });
  const p = modeloDe(db).prestamos.find((x) => x.etiqueta === "Auto");
  assert.equal(p.total.centavos, 5000000);
  assert.deepEqual([p.total_tras_pagos.centavos, p.total_tras_pagos.estado, p.total_tras_pagos.motivo], [4750000, "derivado", "pago-a-capital"]);
  // El supuesto dice la regla de D-P3 (b) en palabras, sin su id (recibo 0390: un plegable no muestra ids).
  assert.match(p.total_tras_pagos.supuesto, /menos un mes de interés por pago/);
  assert.equal(p.pagado_del_mes.centavos, 300000);
  const sinTasa = nuevo({ prestamo: { monto: 5000000, plazo: "24", tasa: null } });
  marcarDirecto(sinTasa, { entidad: "prestamo", etiqueta: "Auto", fecha: "2026-10-05", centavos: 300000 });
  const q = modeloDe(sinTasa).prestamos.find((x) => x.etiqueta === "Auto");
  assert.deepEqual([q.total_tras_pagos.centavos, q.total_tras_pagos.motivo], [5000000, "tasa-no-medida"]);
});

// ── criterio 4: qué mueve lo disponible ─────────────────────────────────────────────────────

test("CRITERIO 4: un gasto fijo pagado NO mueve lo disponible (ya lo descontó) y sí sale de «por pagar»; una tarjeta sí lo mueve", () => {
  const db = nuevo();
  marcarDirecto(db, { entidad: "gasto_fijo", etiqueta: "Renta", fecha: "2026-10-03", centavos: 1200000, tipo: "previsto" });
  const m = modeloDe(db);
  assert.equal(m.veredicto.pagado.centavos, 0);
  const renta = m.necesarios.find((x) => x.etiqueta === "Renta");
  assert.deepEqual([renta.pagado_del_mes.centavos, renta.pendiente.centavos], [1200000, 0]);
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  assert.equal(modeloDe(db).veredicto.pagado.centavos, 400000);
});

test("CRITERIO 4: un préstamo sale ENTERO de lo DECLARADO y, contra lo CALCULADO, sólo por lo que EXCEDE su mensualidad", () => {
  const evs = [{ id: 1, entidad: "prestamo", etiqueta: "Auto", fecha: "2026-10-05", mes: "2026-10", centavos: 300000, estado: "sin-carril" }];
  const ref = () => ({ tipo: "tecleada", fecha: "2026-09-15" });
  const decl = efectosDePagos({ evaluaciones: evs, referenciaDeDeuda: ref, origenPorMes: { "2026-10": "declarado" }, mensualidadPorPrestamo: { Auto: 200000 } });
  assert.equal(decl.pagadoPorMes["2026-10"], 300000);
  const calc = efectosDePagos({ evaluaciones: evs, referenciaDeDeuda: ref, origenPorMes: { "2026-10": "calculado" }, mensualidadPorPrestamo: { Auto: 200000 } });
  assert.equal(calc.pagadoPorMes["2026-10"], 100000, "restar la mensualidad entera de lo calculado es contarla dos veces");
  assert.equal(calc.porMarca.get(evs[0]).sale_de_disponible, 100000);
  const gasto = efectosDePagos({ evaluaciones: [{ ...evs[0], entidad: "gasto_fijo", etiqueta: "Renta" }], referenciaDeDeuda: ref });
  assert.deepEqual(gasto.pagadoPorMes, {});
});

test("PRESUPUESTO (§pago-hecho-5): junto a lo que sobra para deuda, lo ya pagado este mes (declarado) y lo que queda", () => {
  const db = nuevo();
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  const c = modeloDe(db).plan.presupuesto.capacidad;
  assert.deepEqual([c.pagado.centavos, c.pagado.estado], [400000, "declarado"]);
  // sin gasto medido no hay capacidad calculada: lo que queda es el MISMO hueco, jamás un número
  assert.equal(c.a_deuda.estado, "sin-dato");
  assert.deepEqual([c.queda.estado, c.queda.motivo], ["sin-dato", c.a_deuda.motivo]);
});

// ── la resta vive UNA vez: `planDeCortes` ───────────────────────────────────────────────────

test("`planDeCortes`: el corte pendiente tiene piso 0 y el veredicto se juzga sobre lo que QUEDA (E − P ≤ D − P)", () => {
  const t = { etiqueta: "T", saldo_centavos: 100000, pago: 25 };
  const base = { tarjetas: [t], hoy: "2026-10-20", hasta: "2026-10-31", diferidoPorEtiqueta: { T: { centavos: 0, fuente: "estado-de-cuenta" } }, disponiblePorMes: { "2026-10": 100000 } };
  const sin = planDeCortes(base);
  const con = planDeCortes({ ...base, pagadoCortePorEtiqueta: { T: 60000 }, pagadoPorMes: { "2026-10": 60000 } });
  assert.equal(sin.ventanas[0].cabe, true);
  assert.deepEqual([con.ventanas[0].exigido_centavos, con.ventanas[0].queda_centavos, con.ventanas[0].cabe], [40000, 40000, true]);
  // Lo que salió por un vencimiento YA PASADO no está en lo exigido, y sí en lo que queda: acá se ve
  // si el veredicto se juzga contra lo que QUEDA (no cabe) o contra lo disponible entero (cabría).
  const pasado = planDeCortes({ ...base, disponiblePorMes: { "2026-10": 150000 }, pagadoPorMes: { "2026-10": 70000 } });
  assert.deepEqual([pasado.ventanas[0].exigido_centavos, pasado.ventanas[0].queda_centavos, pasado.ventanas[0].cabe], [100000, 80000, false]);
  assert.equal(pasado.ventanas[0].faltante_centavos, 20000);
  const demas = planDeCortes({ ...base, pagadoCortePorEtiqueta: { T: 150000 } });
  assert.equal(demas.cortes[0].pago_centavos, 0, "pagar de más no vuelve negativo lo que se debe pagar");
  assert.equal(demas.cortes[0].pago_bruto_centavos, 100000);
});

// ── montoDelModelo, resumen, privacidad ─────────────────────────────────────────────────────

test("`montoDelModelo` lee la celda que el modelo YA tiene; sin número, NIEGA con su motivo", () => {
  const m = modeloDe(nuevo());
  assert.deepEqual(montoDelModelo(m, { entidad: "tarjeta", etiqueta: "azul", tipo: "minimo" }), { ok: true, centavos: 50000, estado: "declarado" });
  assert.equal(montoDelModelo(m, { entidad: "tarjeta", etiqueta: "Azul", tipo: "pngi" }).centavos, 1000000);
  assert.equal(montoDelModelo(m, { entidad: "gasto_fijo", etiqueta: "Renta", tipo: "previsto" }).centavos, 1200000);
  assert.equal(montoDelModelo(m, { entidad: "tarjeta", etiqueta: "Nadie", tipo: "minimo" }).motivo, "entidad-desconocida");
  assert.equal(montoDelModelo(m, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro" }).ok, false);
});

test("`resumenDeMarcas` es LEAK-SAFE: estados, conteos y alertas nombradas — ni un monto", () => {
  const db = nuevo();
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 433217 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 1010000, movimientos: [{ fecha: "2026-10-19", monto: -5000 }] });
  const evs = evaluarPagosHechos({ marcas: db.prepare("SELECT * FROM pago_hecho").all(), tarjetas: [{ etiqueta: "Azul", institucion: "bbva", pago: 10 }], evidencia: insumosDePagos({ db, hoy: HOY }).evidencia_pagos });
  const r = resumenDeMarcas(evs);
  assert.equal(r.alertas.length, 1);
  assert.doesNotMatch(JSON.stringify(r), /433217|4,?332\.17/);
});

test("PRIVACIDAD: `proyectarSinMontos` borra el monto de cada marca y lo que salió de lo disponible (centinela)", () => {
  const db = nuevo();
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 433217 });
  const txt = JSON.stringify(proyectarSinMontos(modeloDe(db)));
  assert.doesNotMatch(txt, /433217/);
  assert.match(txt, /"pagos_hechos":\[\{/);
});

test("LA HOJA (§pago-hecho-5): el panel de deuda COMPONE la misma lib — la deuda tras pagos marcados, dicha `declarado`", () => {
  const db = nuevo();
  // El panel se gatea por sus campos (§3): el límite verificado y el saldo con su marca VIGENTE (un
  // saldo marcado hace más de un ciclo vence y el panel calla todo).
  db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES ('tarjeta','Azul','limite','contrato','2026-08-01')").run();
  db.prepare("UPDATE verificacion SET verificado_en = '2026-10-01' WHERE entidad = 'tarjeta' AND campo = 'saldo'").run();
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  const m = construirModelo(db, { hoy: HOY });
  const d = deudaTrasPagos(m);
  assert.deepEqual([d.total_centavos, d.pagado_centavos, d.vivas], [600000, 400000, 1]);
  const html = renderTablero(m, { hoy: HOY });
  assert.match(html, /Tras 1 pago\(s\) marcado\(s\) \(declarado\)/);
  // sin marcas no hay segunda cifra
  assert.equal(deudaTrasPagos(construirModelo(nuevo(), { hoy: HOY })), null);
});

test("LA INGESTA ANUNCIA (§pago-hecho-5): qué pasó con las marcas de ESA carpeta — conteos y alertas nombradas, sin montos; sin marcas, calla", () => {
  const db = nuevo();
  assert.equal(anuncioDePagosHechos(db, "bbva"), null, "una carpeta sin marcas no anuncia un cero que nadie pidió");
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 433217 });
  marcarDirecto(db, { fecha: "2026-10-01", centavos: 120000 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 600000, movimientos: [{ fecha: "2026-10-09", monto: 433217 }, { fecha: "2026-10-19", monto: -5000 }] });
  const l = anuncioDePagosHechos(db, "bbva");
  assert.match(l[0], /confirmados 1 · monto distinto 0 · no encontrados 1 · ambiguos 0 · aún declarados 0/);
  assert.match(l[1], /⚠ marca #2 Azul \(2026-10\): no-encontrado/);
  assert.doesNotMatch(l.join("\n"), /433217|4,?332|1200\.00|120000/);
  assert.equal(anuncioDePagosHechos(db, "otra-carpeta"), null);
});

test("EL TELÉFONO SÓLO MUESTRA (§pago-hecho-4, D-P4): cada marca con su estado en glifo y palabra, las alertas ARRIBA del veredicto, y ni un `<input>` ni un `<form>`", () => {
  const db = nuevo();
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 433217 });
  marcarDirecto(db, { fecha: "2026-10-01", centavos: 120000 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 600000, movimientos: [{ fecha: "2026-10-09", monto: 433217 }, { fecha: "2026-10-19", monto: -5000 }] });
  const m = modeloDe(db);
  const html = renderPagos(m, { montos: false });
  assert.equal((html.match(/<input|<form/gi) ?? []).length, 0);
  assert.match(html, /data-estado="confirmado"/);
  assert.match(html, /✓ confirmado por el estado de cuenta/);
  assert.match(html, /⚠ no encontrado/);
  // ARRIBA del veredicto, y también cuando la compuerta lo calla (una alerta no es una cifra)
  const sec = html.slice(html.indexOf('id="veredicto"'));
  const veredicto = Math.max(sec.indexOf('class="ver '), sec.indexOf('class="hueco"'));
  assert.ok(sec.indexOf("data-alertas-pago") > 0 && sec.indexOf("data-alertas-pago") < veredicto, "la alerta va ARRIBA del veredicto");
  assert.doesNotMatch(html, /4,332\.17|1,200\.00/, "sin montos, la página no lleva el monto de ninguna marca");
  assert.match(renderPagos(m, { montos: true }), /\$4,332\.17/);
});

test("receipt 0533 · the phone's «Pagos que marcaste» says once the sentence of a payment its statement contradicts, and keeps the line its effect adds", () => {
  const db = nuevo();
  marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
  marcarDirecto(db, { fecha: "2026-10-01", centavos: 120000 });
  marcarDirecto(db, { entidad: "prestamo", etiqueta: "Auto", fecha: "2026-09-10", centavos: 250000 });
  estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 650000, movimientos: [{ fecha: "2026-10-09", monto: 350000 }, { fecha: "2026-10-19", monto: -5000 }] });
  const html = renderPagos(modeloDe(db), { montos: true });
  const seccion = html.slice(html.indexOf('id="pagos-hechos"'), html.indexOf("</section>", html.indexOf('id="pagos-hechos"')));
  const items = Object.fromEntries(seccion.split('<div class="it" data-pago-hecho').slice(1)
    .map((t) => [t.match(/data-estado="([^"]+)"/)[1], t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")]));
  assert.deepEqual(Object.keys(items).sort(), ["monto-distinto", "no-encontrado", "sin-carril"]);
  assert.equal(items["monto-distinto"].match(/el estado de cuenta cubre esa fecha y trae un pago en la ventana, pero de OTRO monto/g)?.length, 1, items["monto-distinto"]);
  assert.equal(items["no-encontrado"].match(/el estado de cuenta cubre esa fecha y no trae ningún pago en la ventana/g)?.length, 1, items["no-encontrado"]);
  assert.match(items["sin-carril"], /esta cifra es posterior al pago: ya lo trae, y restarlo otra vez sería contarlo dos veces/,
    "a loan payment older than the loan's checked balance keeps the line its effect adds");
});
