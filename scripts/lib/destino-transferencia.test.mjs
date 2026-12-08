// Tests del DESTINO de una transferencia de salida (PR-5 del informe del lado contradicho, recibo 0328):
// la terminación que el estado imprime debajo decide pago-deuda (tarjeta tuya) o traspaso-propio
// (cuenta tuya declarada) en LAS DOS PIERNAS; el concepto lo lee la taxonomía; un tercero sigue por
// declarar y se agrupa por destinatario. Se prueban por la COMPOSICIÓN (`categorizarLedger`), la de
// `categorizar`, y por el agrupador de la sesión de grupos.
//
// Filas SINTÉTICAS: importes redondos inventados, carpetas `banco-sintetico/*`, terminaciones y nombres
// de fantasía (el nombre es un CENTINELA).
//
// Correr: node --test scripts/lib/destino-transferencia.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { categorizarLedger } from "./categorizacion-ledger.mjs";
import { agruparResiduo, reglaDeGrupo } from "./grupos-residuo.mjs";
import { validarLocal } from "./categorizacion-local.mjs";

// Un número de cuenta ENTERO (18 dígitos), armado aquí: el repo no guarda uno escrito.
const LARGA = ["0121", "8000", "1122", "3344", "56"].join("") + "78";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const DEB = "_cuentas/banco-sintetico/cheques";
const DEB2 = "_cuentas/banco-sintetico/ahorro";
const TAR = "banco-sintetico/tarjeta";
const CONV = new Map([[DEB, "activo"], [DEB2, "activo"], [TAR, "deuda"]]);
const SALIDA = "PAGO TRANSFERENCIA SPEI HORA 10:11:12";
const ENTRADA = "ABONO TRANSFERENCIA SPEI HORA 10:20:30";
const CENTINELA = "Persona Centinela QZXW";

// [id, institución, fecha, descripción, monto, detalle]
const FILAS = [
  [1, DEB, "2026-03-10", SALIDA, -50000, { terminacion: "4321", lectura: "ocr" }], // a TU tarjeta
  [2, TAR, "2026-03-11", ENTRADA, 50000, null], // su entrada en la tarjeta: la taxonomía dice ingreso
  [3, DEB, "2026-03-12", SALIDA, -70000, { terminacion: "8765", lectura: "texto" }], // a TU cuenta del ledger
  [4, DEB2, "2026-03-12", ENTRADA, 70000, null], // su entrada: la taxonomía dice ingreso
  [5, DEB, "2026-03-14", SALIDA, -30000, { terminacion: "5555", lectura: "texto" }], // a TU cuenta fuera del ledger
  [6, DEB, "2026-03-15", SALIDA, -12300, { terminacion: "9999", beneficiario: CENTINELA, lectura: "texto" }], // a un tercero
  [7, DEB, "2026-03-20", SALIDA, -45600, { terminacion: "9999", beneficiario: "PERSONA  CENTINELA qzxw", lectura: "ocr" }], // el mismo tercero
  [8, DEB, "2026-03-21", SALIDA, -20000, { beneficiario: "Otra Centinela", concepto: "RENTA MARZO", lectura: "texto" }], // el concepto lo nombra
  [9, DEB, "2026-03-25", SALIDA, -99900, null], // sin detalle: como siempre
  [10, DEB2, "2026-03-14", ENTRADA, 30000, null], // MISMO importe que la 5, en otra cuenta: no es su pierna
  [11, DEB, "2026-03-26", SALIDA, -15000, { concepto: "TRANSFERENCIA RECIBIDA", lectura: "texto" }], // un concepto de ENTRADA
];
const lado = (m) => (m < 0 ? "cargo" : "abono");
const texto = FILAS.map(([id, institucion, , descripcion, monto]) => ({ id, descripcion, lado: lado(monto), institucion }));
const movimientos = FILAS.map(([id, institucion, fecha, , monto_centavos]) => ({ id, institucion, fecha, periodo: fecha.slice(0, 7), monto_centavos, linea_hash: `${String(id).repeat(16)}`.slice(0, 16) }));
const detalles = FILAS.filter((f) => f[5]).map(([id, , , , , d]) => ({ id, terminacion: null, beneficiario: null, concepto: null, ...d }));
// La segunda la imprime una carpeta de CUENTA (convención activo): no es una tarjeta tuya.
const tarjetas = [{ institucion: TAR, terminacion: "4321", rol: "titular" }, { institucion: DEB2, terminacion: "9999", rol: "titular" }];
const cuentasPropias = [{ terminacion: "8765", institucion: DEB2 }, { terminacion: "5555" }];
const hash = (id) => movimientos.find((m) => m.id === id).linea_hash;

const componer = (extra = {}) => categorizarLedger({ texto, movimientos, tax, convenciones: CONV, detalles, tarjetas, cuentasPropias, ...extra });
const de = (res, id) => res.asignaciones.find((a) => a.id === id);

test("§DEST-1 · un SPEI a la terminación de una TARJETA tuya es pago a deuda, en LAS DOS piernas", () => {
  const r = componer();
  assert.deepEqual([de(r, 1).categoria, de(r, 1).regla, de(r, 1).ladoContradicho], ["mecanica.pago-deuda", "destino:tarjeta", null]);
  assert.deepEqual([de(r, 2).categoria, de(r, 2).regla], ["mecanica.pago-deuda", "destino:tarjeta"],
    "la entrada que la taxonomía llamó ingreso es la otra pierna del MISMO pago");
});

test("§DEST-2 · a una CUENTA tuya declarada es traspaso propio: con carpeta, las dos piernas; fuera del ledger, una", () => {
  const r = componer();
  assert.deepEqual([de(r, 3).categoria, de(r, 3).regla], ["mecanica.traspaso-propio", "destino:cuenta-propia"]);
  assert.deepEqual([de(r, 4).categoria, de(r, 4).regla], ["mecanica.traspaso-propio", "destino:cuenta-propia"]);
  assert.deepEqual([de(r, 5).categoria, de(r, 5).regla], ["mecanica.traspaso-propio", "destino:cuenta-propia"]);
  assert.equal(de(r, 10).categoria, "ingreso.transferencia",
    "una cuenta FUERA del ledger no tiene otra pierna: la entrada de otra cuenta con el mismo importe no es la suya");
  // Sin declararla, la MISMA salida sigue por declarar y su entrada sigue siendo ingreso.
  const sinDeclarar = componer({ cuentasPropias: [] });
  assert.equal(de(sinDeclarar, 3).ladoContradicho, "ingreso.transferencia");
  assert.equal(de(sinDeclarar, 4).categoria, "ingreso.transferencia");
});

test("§DEST-3 · a un TERCERO sigue por declarar (D5) y la sesión de grupos lo agrupa por DESTINATARIO", () => {
  const r = componer();
  // (su terminación la imprime una carpeta de convención activo: eso no la vuelve tarjeta tuya)
  for (const id of [6, 7]) assert.deepEqual([de(r, id).categoria, de(r, id).ladoContradicho], ["sin-categoria", "ingreso.transferencia"]);
  const benef = new Map(detalles.map((d) => [d.id, d.beneficiario]));
  const filas = FILAS.map(([id, institucion, fecha, descripcion, monto_centavos]) => ({
    id, institucion, fecha, descripcion, monto_centavos, lado: lado(monto_centavos), categoria: de(r, id).categoria, beneficiario: benef.get(id) ?? null,
  }));
  const { grupos } = agruparResiduo({ filas, tax });
  const g = grupos.find((x) => x.via === "destinatario");
  assert.ok(g, "hay un grupo por destinatario");
  assert.deepEqual(g.filas.sort(), [6, 7], "el mismo nombre con otra caja y otros espacios es UN destinatario");
  assert.equal(g.lado, "cargo");
  // Un destinatario no se vuelve REGLA de texto: el nombre no está en la descripción.
  assert.deepEqual(reglaDeGrupo(g, new Map(filas.map((f) => [f.id, f])), { categoria: "gasto.compras" }), { ok: false, motivo: "por-destinatario" });
  // La fila sin detalle sigue en su grupo de siempre (aquí: suelta, importe único).
  assert.equal(grupos.some((x) => x.filas.includes(9)), false);
});

test("§DEST-4 · el CONCEPTO lo lee la taxonomía, del lado cargo", () => {
  const r = componer();
  assert.deepEqual([de(r, 8).categoria, de(r, 8).regla], ["gasto.vivienda", "concepto:renta"]);
  assert.equal(de(r, 11).categoria, "sin-categoria", "un concepto que nombra una ENTRADA no vuelve ingreso a un cargo");
});

test("§DEST-5 · una regla LOCAL o un OVERRIDE del capitán gana SIEMPRE, en las dos piernas", () => {
  const local = { texto: "pago transferencia", categoria: "gasto.compras", lado: "cargo", instituciones: [DEB], importes_centavos: [50000] };
  const conLocal = componer({ reglasLocales: [local] });
  assert.deepEqual([de(conLocal, 1).categoria, de(conLocal, 1).regla], ["gasto.compras", "local:1"]);
  assert.equal(de(conLocal, 2).categoria, "ingreso.transferencia", "sin destino decidido, la otra pierna no se mueve");
  const localEntrada = { texto: "abono transferencia", categoria: "ingreso.extraordinario", lado: "abono", instituciones: [DEB2] };
  const conLocalE = componer({ reglasLocales: [localEntrada] });
  assert.equal(de(conLocalE, 3).categoria, "mecanica.traspaso-propio");
  assert.deepEqual([de(conLocalE, 4).categoria, de(conLocalE, 4).regla], ["ingreso.extraordinario", "local:1"], "la entrada que el capitán nombró no se toca");
  // …ni aunque la haya nombrado `ingreso.transferencia`: sólo se mueve lo que puso la TAXONOMÍA.
  const conLocalIngreso = componer({ reglasLocales: [{ ...localEntrada, categoria: "ingreso.transferencia" }] });
  assert.deepEqual([de(conLocalIngreso, 4).categoria, de(conLocalIngreso, 4).regla], ["ingreso.transferencia", "local:1"]);
  const store = { version: 1, overrides: [{ linea_hash: hash(1), categoria: "gasto.compras" }, { linea_hash: hash(4), categoria: "ingreso.extraordinario" }] };
  const conOverride = componer({ store });
  assert.deepEqual([de(conOverride, 1).categoria, de(conOverride, 1).regla], ["gasto.compras", "manual"]);
  assert.deepEqual([de(conOverride, 4).categoria, de(conOverride, 4).regla], ["ingreso.extraordinario", "manual"]);
});

test("§DEST-6 · lo que la taxonomía ya nombró NO se mueve: sólo `ingreso.transferencia` o lo que nadie reclamó", () => {
  const otra = FILAS.map((f) => (f[0] === 2 ? [2, TAR, "2026-03-11", "SU PAGO GRACIAS SINTETICO", 50000, null] : f));
  const r = categorizarLedger({
    texto: otra.map(([id, institucion, , descripcion, monto]) => ({ id, descripcion, lado: lado(monto), institucion })),
    movimientos, tax, convenciones: CONV, detalles, tarjetas, cuentasPropias,
  });
  assert.deepEqual([de(r, 2).categoria, de(r, 2).regla], ["mecanica.pago-deuda", "su pago"], "ya era pago de deuda por su texto");
});

test("§DEST-7 · una terminación de tu tarjeta Y de una cuenta declarada es AMBIGUA: no decide nada", () => {
  const r = componer({ cuentasPropias: [...cuentasPropias, { terminacion: "4321" }] });
  assert.equal(de(r, 1).ladoContradicho, "ingreso.transferencia");
  assert.equal(de(r, 2).categoria, "ingreso.transferencia");
  assert.equal(r.estructura.destino.ambiguos, 1);
});

test("§DEST-8 · IDENTIDAD: sin detalle, la composición es la de siempre (ni una asignación ni una clave cambian)", () => {
  const sin = categorizarLedger({ texto, movimientos, tax, convenciones: CONV });
  const vacio = categorizarLedger({ texto, movimientos, tax, convenciones: CONV, detalles: [], tarjetas, cuentasPropias });
  assert.deepEqual(vacio, sin);
  assert.equal("destino" in sin.estructura, false);
  // Y con detalle, la fila que NO lo tiene queda igual que sin detalle.
  assert.deepEqual(de(componer(), 9), de(sin, 9));
});

test("§DEST-9 · el resumen dice cuántas, por clase y por lectura (sólo conteos)", () => {
  assert.deepEqual(componer().estructura.destino, {
    conDetalle: 7, yaConCategoria: 0, aTarjeta: 1, aCuentaPropia: 2, porConcepto: 1, piernas: 2, ambiguos: 0, aTercero: 2, sinDestino: 1,
    porLectura: { texto: 2, ocr: 1 },
    // Sin un nombre del hogar (recibo 0329): ceros.
    aTiMismo: 0, parecidos: 0, nombresConocidos: 0, entradasPropias: 0, entradasParecidas: 0, entradasSinDiscriminar: 0,
  });
  assert.equal(componer().porDeclarar["ingreso.transferencia"], 4, "quedan por declarar los dos del tercero, la del concepto de entrada y la que no trae detalle");
});

test("§DEST-10 · `cuentas_propias` del archivo local: forma cerrada, terminación de 4 o 5 dígitos, sin repetirse", () => {
  const ok = validarLocal({ version: 1, reglas: [], cuentas_propias: [{ terminacion: "8765", institucion: DEB2, nota: "ahorro", declarada_en: "2026-10-09" }, { terminacion: "55555" }] }, tax);
  assert.equal(ok.ok, true, ok.errores.join(","));
  assert.deepEqual(ok.cuentasPropias.map((c) => c.terminacion), ["8765", "55555"]);
  assert.deepEqual(validarLocal({ version: 1, reglas: [] }, tax).cuentasPropias, []);
  const mal = validarLocal({ version: 1, reglas: [], cuentas_propias: [{ terminacion: LARGA }, { terminacion: "12a4" }, { terminacion: "8765", carpeta: "x" }, { terminacion: "8765" }, { terminacion: "1234", institucion: "" }] }, tax);
  assert.equal(mal.ok, false);
  assert.deepEqual(mal.errores, ["cuenta#1:terminacion-invalida", "cuenta#2:terminacion-invalida", "cuenta#3:clave-desconocida:carpeta", "cuenta#4:terminacion-repetida", "cuenta#5:institucion-invalida"]);
  assert.equal(mal.errores.join(" ").includes(LARGA), false, "un error jamás repite el número");
  assert.equal(validarLocal({ version: 1, reglas: [], cuentas_propias: {} }, tax).errores.includes("cuentas_propias-no-lista"), true);
});
