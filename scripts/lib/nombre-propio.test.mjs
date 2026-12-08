// Tests de la transferencia A TI MISMO por tu nombre (recibo 0329): una transferencia de salida cuyo
// BENEFICIARIO es un participante del hogar es `mecanica.traspaso-propio` (D3 del capitán), sin declarar
// terminaciones. El nombre sale de lo DECLARADO (`nombres_propios` del archivo local) o de la ETIQUETA del
// participante cuando ya es un nombre completo (dos palabras o más). La coincidencia es conservadora: el
// mismo conjunto de palabras (sin acentos, sin caja, en cualquier orden); un nombre que sólo se PARECE
// sigue como tercero y se cuenta. La terminación gana si choca; lo del capitán gana siempre.
//
// Filas SINTÉTICAS: importes redondos, carpetas `banco-sintetico/*`, nombres INVENTADOS (centinelas).
//
// Correr: node --test scripts/lib/nombre-propio.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { categorizarLedger } from "./categorizacion-ledger.mjs";
import { validarLocal, erroresDeNombresPropios } from "./categorizacion-local.mjs";
import { compararNombre, nombresDelHogar } from "./destino-transferencia.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const DEB = "_cuentas/banco-sintetico/cheques";
const DEB2 = "_cuentas/banco-sintetico/ahorro";
const TAR = "banco-sintetico/tarjeta";
const CONV = new Map([[DEB, "activo"], [DEB2, "activo"], [TAR, "deuda"]]);
const SALIDA = "PAGO TRANSFERENCIA SPEI HORA 10:11:12";
const ENTRADA = "ABONO TRANSFERENCIA SPEI HORA 10:20:30";
// El titular INVENTADO, como lo declara él y como lo imprimen los bancos.
const DECLARADO = "Ximena Qzórro Vántek";
const ETIQUETA = "Ximena";

// [id, institución, fecha, descripción, monto, detalle]
const FILAS = [
  [1, DEB, "2026-03-10", SALIDA, -50000, { beneficiario: "XIMENA QZORRO VANTEK" }], // orden directo
  [2, DEB, "2026-03-11", SALIDA, -60000, { beneficiario: "QZORRO VANTEK, XIMENA" }], // apellidos primero
  [3, DEB, "2026-03-12", SALIDA, -70000, { beneficiario: "  qzórro  vántek ximena " }], // otra caja y espacios
  [4, DEB, "2026-03-13", SALIDA, -12300, { beneficiario: "Persona Centinela QZXW" }], // un tercero
  [5, DEB, "2026-03-14", SALIDA, -45600, { beneficiario: "QZORRO VANTEK LUCIO" }], // se parece: un pariente
  [6, DEB, "2026-03-15", SALIDA, -33300, { beneficiario: "XIMENA QZORRO" }], // sólo en parte
  [7, DEB, "2026-03-16", SALIDA, -80000, { terminacion: "4321", beneficiario: "XIMENA QZORRO VANTEK" }], // a TU tarjeta
  [8, TAR, "2026-03-17", ENTRADA, 80000, null], // la entrada en la tarjeta
  [9, DEB, "2026-03-18", SALIDA, -90000, { terminacion: "8765", beneficiario: "XIMENA QZORRO VANTEK" }], // a una cuenta declarada
  [10, DEB, "2026-03-20", SALIDA, -25000, { beneficiario: "XIMENA QZORRO VANTEK" }], // a ti, con su entrada en el ledger
  [11, DEB2, "2026-03-21", ENTRADA, 25000, null], // la otra pierna: la taxonomía dice ingreso
  [12, DEB, "2026-03-22", SALIDA, -27000, { beneficiario: "XIMENA QZORRO VANTEK" }], // a ti, con su entrada en una TARJETA
  [13, TAR, "2026-03-23", ENTRADA, 27000, null],
];
const lado = (m) => (m < 0 ? "cargo" : "abono");
const texto = FILAS.map(([id, institucion, , descripcion, monto]) => ({ id, descripcion, lado: lado(monto), institucion }));
const movimientos = FILAS.map(([id, institucion, fecha, , monto_centavos]) => ({ id, institucion, fecha, periodo: fecha.slice(0, 7), monto_centavos, linea_hash: `h${String(id).padStart(15, "0")}` }));
const detalles = FILAS.filter((f) => f[5]).map(([id, , , , , d]) => ({ id, terminacion: null, beneficiario: null, concepto: null, lectura: "texto", ...d }));
const tarjetas = [{ institucion: TAR, terminacion: "4321", rol: "titular" }];
const cuentasPropias = [{ terminacion: "8765" }];
const nombresPropios = [{ participante: ETIQUETA, nombre: DECLARADO }];
const participantes = [ETIQUETA, "Otra"];
const hash = (id) => movimientos.find((m) => m.id === id).linea_hash;

const componer = (extra = {}) => categorizarLedger({ texto, movimientos, tax, convenciones: CONV, detalles, tarjetas, cuentasPropias, nombresPropios, participantes, ...extra });
const de = (res, id) => res.asignaciones.find((a) => a.id === id);
const cat = (res, id) => [de(res, id).categoria, de(res, id).regla];

test("§NP-1 · el beneficiario ES tu nombre declarado: traspaso propio, en orden directo y apellidos primero", () => {
  const r = componer();
  for (const id of [1, 2, 3]) assert.deepEqual(cat(r, id), ["mecanica.traspaso-propio", "destino:nombre-propio"], `fila ${id}`);
  assert.equal(de(r, 1).ladoContradicho, null);
  // Sin tu nombre, la MISMA salida sigue POR DECLARAR (como hoy).
  const sin = componer({ nombresPropios: [] });
  for (const id of [1, 2, 3]) assert.equal(de(sin, id).ladoContradicho, "ingreso.transferencia", `fila ${id} sin nombre`);
});

test("§NP-2 · la ETIQUETA del participante cuenta sólo si ya es un nombre completo (dos palabras o más)", () => {
  const completa = componer({ nombresPropios: [], participantes: ["Ximena Qzorro Vantek", "Otra"] });
  assert.deepEqual(cat(completa, 2), ["mecanica.traspaso-propio", "destino:nombre-propio"]);
  const dePila = componer({ nombresPropios: [], participantes: [ETIQUETA] });
  assert.equal(de(dePila, 1).categoria, "sin-categoria", "un nombre de pila coincide sólo en parte: no se adivina");
  assert.equal(dePila.estructura.destino.nombresConocidos, 0);
});

test("§NP-3 · un tercero sigue por declarar; un nombre PARECIDO o PARCIAL tampoco se adivina, y se cuenta", () => {
  const r = componer();
  for (const id of [4, 5, 6]) assert.deepEqual([de(r, id).categoria, de(r, id).ladoContradicho], ["sin-categoria", "ingreso.transferencia"], `fila ${id}`);
  const d = r.estructura.destino;
  assert.equal(d.parecidos, 2, "el pariente y el nombre a medias se parecen sin serlo");
  assert.equal(d.aTercero, 3, "y los tres siguen siendo de un tercero");
});

test("§NP-4 · la TERMINACIÓN gana si choca: tu tarjeta es pago a deuda; tu cuenta declarada, por su terminación", () => {
  const r = componer();
  assert.deepEqual(cat(r, 7), ["mecanica.pago-deuda", "destino:tarjeta"]);
  assert.deepEqual(cat(r, 8), ["mecanica.pago-deuda", "destino:tarjeta"]);
  assert.deepEqual(cat(r, 9), ["mecanica.traspaso-propio", "destino:cuenta-propia"]);
});

test("§NP-5 · una regla LOCAL o un OVERRIDE del capitán gana SIEMPRE", () => {
  const local = { texto: "pago transferencia", categoria: "gasto.compras", lado: "cargo", instituciones: [DEB], importes_centavos: [50000] };
  assert.deepEqual(cat(componer({ reglasLocales: [local] }), 1), ["gasto.compras", "local:1"]);
  const store = { version: 1, overrides: [{ linea_hash: hash(2), categoria: "gasto.compras" }, { linea_hash: hash(11), categoria: "ingreso.extraordinario" }] };
  const r = componer({ store });
  assert.deepEqual(cat(r, 2), ["gasto.compras", "manual"]);
  assert.deepEqual(cat(r, 10), ["mecanica.traspaso-propio", "destino:nombre-propio"]);
  assert.deepEqual(cat(r, 11), ["ingreso.extraordinario", "manual"], "la entrada que corregiste no se toca");
});

test("§NP-6 · la otra pierna: su entrada en una CUENTA tuya del ledger deja de ser ingreso; en una tarjeta no se mueve", () => {
  const r = componer();
  assert.deepEqual(cat(r, 10), ["mecanica.traspaso-propio", "destino:nombre-propio"]);
  assert.deepEqual(cat(r, 11), ["mecanica.traspaso-propio", "destino:nombre-propio"]);
  assert.deepEqual(cat(r, 12), ["mecanica.traspaso-propio", "destino:nombre-propio"]);
  assert.notEqual(de(r, 13).regla, "destino:nombre-propio", "una carpeta de deuda no es una cuenta tuya");
  // Sin tu nombre la entrada sigue siendo ingreso (la de siempre).
  assert.equal(de(componer({ nombresPropios: [] }), 11).categoria, "ingreso.transferencia");
});

test("§NP-7 · el resumen: a ti mismo, parecidos y cuántos nombres conoce (sólo conteos)", () => {
  const d = componer().estructura.destino;
  assert.equal(d.aTiMismo, 5);
  assert.equal(d.piernas, 2, "la de la tarjeta (por terminación) y la de tu cuenta (por nombre)");
  assert.equal(d.nombresConocidos, 1);
  assert.equal(JSON.stringify(d).toLowerCase().includes("qzorro"), false, "el resumen no lleva un nombre");
});

test("§NP-8 · IDENTIDAD: sin nombres, cada asignación es la de siempre", () => {
  const sinNada = categorizarLedger({ texto, movimientos, tax, convenciones: CONV, detalles, tarjetas, cuentasPropias });
  const vacios = componer({ nombresPropios: [], participantes: [] });
  assert.deepEqual(vacios.asignaciones, sinNada.asignaciones);
});

test("§NP-9 · compararNombre: mismo conjunto de palabras ⇒ propio; dos o más en común ⇒ parecido; si no, nada", () => {
  const nombres = nombresDelHogar({ declarados: nombresPropios, participantes: [] });
  assert.equal(compararNombre("VANTEK XIMENA QZORRO", nombres), "propio");
  assert.equal(compararNombre("Ximena  Qzorro-Vantek", nombres), "propio", "un guion no es una palabra");
  assert.equal(compararNombre("XIMENA QZORRO VANTEK VANTEK", nombres), "parecido", "una palabra de más no es el mismo nombre");
  assert.equal(compararNombre("XIMENA LOPEZ", nombres), null, "una sola palabra en común no es nada");
  assert.equal(compararNombre("", nombres), null);
  assert.equal(compararNombre("XIMENA QZORRO VANTEK", []), null);
});

test("§NP-10 · `nombres_propios` del archivo local: forma cerrada, nombre completo, sin repetirse; el error no repite el nombre", () => {
  const base = { version: 1, reglas: [] };
  assert.deepEqual(validarLocal({ ...base, nombres_propios: nombresPropios }, tax).nombresPropios, nombresPropios);
  assert.deepEqual(erroresDeNombresPropios([{ participante: ETIQUETA, nombre: "Ximena" }]), ["nombre#1:nombre-incompleto"]);
  assert.deepEqual(erroresDeNombresPropios([{ nombre: DECLARADO }]), ["nombre#1:participante-invalido"]);
  assert.deepEqual(erroresDeNombresPropios([{ participante: ETIQUETA, nombre: DECLARADO, apodo: "x" }]), ["nombre#1:clave-desconocida:apodo"]);
  assert.deepEqual(erroresDeNombresPropios([...nombresPropios, { participante: ETIQUETA, nombre: "VANTEK QZORRO XIMENA" }]), ["nombre#2:nombre-repetido"]);
  assert.deepEqual(erroresDeNombresPropios("x"), ["nombres_propios-no-lista"]);
  const todos = erroresDeNombresPropios([{ participante: ETIQUETA, nombre: "Qzorro" }, { participante: 3, nombre: 4 }]).join(" ");
  assert.equal(todos.toLowerCase().includes("qzorro"), false);
  assert.equal(validarLocal({ ...base, nombres_propios: [{ participante: ETIQUETA, nombre: "Ximena" }] }, tax).ok, false);
});

// ── LAS ENTRADAS (ampliación del capitán, 2026-10-09; el REMITENTE de la cola, 0332): el dinero que
// REGRESA de una cuenta tuya fuera del ledger trae tu nombre en la DESCRIPCIÓN o en el renglón
// `DEL CLIENTE …` que el estado imprime debajo (`transferencia_detalle` con `lado:"entrada"`). Sin esto
// la misma liquidación se cuenta DOS veces como ingreso.
const DEB3 = "_cuentas/banco-sintetico/nomina";
const CONV_E = new Map([[DEB, "activo"], [DEB3, "activo"], [TAR, "deuda"]]);
// [id, institución, fecha, descripción, monto]
const ENTRADAS = [
  [21, DEB, "2026-04-02", "ABONO TRANSFERENCIA SPEI DE QZORRO VANTEK XIMENA REF 0042", 100000], // desde ti (apellidos primero)
  [22, DEB, "2026-04-03", "ABONO TRANSFERENCIA SPEI DE PERSONA CENTINELA QZXW", 40000], // de un tercero
  [23, DEB, "2026-04-04", "ABONO TRANSFERENCIA SPEI DE XIMENA QZORRO", 41000], // sólo en parte
  [24, DEB, "2026-04-05", "DEPOSITO NOMINA EMPRESA SINTETICA XIMENA QZORRO VANTEK", 900000], // tu nómina, con tu nombre
  [25, DEB, "2026-04-06", "SPEI RECIBIDO XIMENA QZORRO VANTEK DESDE AHORRO", 55000], // desde ti (orden directo)
  [26, DEB, "2026-04-07", "ABONO TRANSFERENCIA SPEI DE QZORRO VANTEK LUCIO", 42000], // un pariente
  [27, DEB, "2026-04-08", "SPEI RECIBIDO DE LUCIO QZORRO VANTEK A XIMENA", 43000], // un pariente te manda: tus palabras, no SEGUIDAS
  // Una carpeta donde TODAS las entradas por transferencia llevan tu nombre: ahí es el BENEFICIARIO que
  // el banco imprime, no quien manda. No discrimina: no decide.
  [31, DEB3, "2026-04-01", "SPEI RECIBIDO EMPRESA SINTETICA A XIMENA QZORRO VANTEK", 300000],
  [32, DEB3, "2026-04-15", "SPEI RECIBIDO OTRA PERSONA A XIMENA QZORRO VANTEK", 20000],
  [33, DEB3, "2026-04-20", "SPEI RECIBIDO TERCERA PERSONA A XIMENA QZORRO VANTEK", 30000],
];
const textoE = ENTRADAS.map(([id, institucion, , descripcion]) => ({ id, descripcion, lado: "abono", institucion }));
const movimientosE = ENTRADAS.map(([id, institucion, fecha, , monto_centavos]) => ({ id, institucion, fecha, periodo: fecha.slice(0, 7), monto_centavos, linea_hash: `e${String(id).padStart(15, "0")}` }));
const componerE = (extra = {}) => categorizarLedger({ texto: textoE, movimientos: movimientosE, tax, convenciones: CONV_E, nombresPropios, participantes, ...extra });

test("§NP-11 · una ENTRADA con tu nombre en la descripción es traspaso propio, no ingreso; sin detalle de salida también", () => {
  const r = componerE();
  for (const id of [21, 25]) assert.deepEqual(cat(r, id), ["mecanica.traspaso-propio", "remitente:nombre-propio"], `fila ${id}`);
  assert.equal(r.estructura.destino.entradasPropias, 2);
  // Sin tu nombre, ingreso como siempre.
  const sin = componerE({ nombresPropios: [], participantes: [] });
  for (const id of [21, 25]) assert.equal(de(sin, id).categoria, "ingreso.transferencia", `fila ${id} sin nombre`);
});

test("§NP-12 · de un tercero, un nombre parcial o un pariente: sigue siendo ingreso (y los parecidos se cuentan)", () => {
  const r = componerE();
  for (const id of [22, 23, 26, 27]) assert.equal(de(r, id).categoria, "ingreso.transferencia", `fila ${id}`);
  assert.equal(r.estructura.destino.entradasParecidas, 3);
});

test("§NP-13 · tu NÓMINA con tu nombre no cae aquí: sólo se mueve lo que la taxonomía llamó transferencia (o nadie)", () => {
  assert.equal(de(componerE(), 24).categoria, "ingreso.nomina");
});

test("§NP-14 · una carpeta donde TODAS las entradas por transferencia llevan tu nombre: el nombre no discrimina, no decide", () => {
  const r = componerE();
  for (const id of [31, 32, 33]) assert.equal(de(r, id).categoria, "ingreso.transferencia", `fila ${id}`);
  assert.equal(r.estructura.destino.entradasSinDiscriminar, 3);
});

test("§NP-15 · las ENTRADAS: una regla local o un override del capitán ganan siempre", () => {
  const local = { texto: "abono transferencia", categoria: "ingreso.extraordinario", lado: "abono", instituciones: [DEB], importes_centavos: [100000] };
  assert.deepEqual(cat(componerE({ reglasLocales: [local] }), 21), ["ingreso.extraordinario", "local:1"]);
  // …ni aunque tu regla la llame `ingreso.transferencia`: sólo se mueve lo que puso la TAXONOMÍA.
  const tuya = { texto: "spei recibido", categoria: "ingreso.transferencia", lado: "abono", instituciones: [DEB] };
  assert.deepEqual(cat(componerE({ reglasLocales: [tuya] }), 25), ["ingreso.transferencia", "local:1"]);
  const store = { version: 1, overrides: [{ linea_hash: movimientosE.find((m) => m.id === 25).linea_hash, categoria: "ingreso.reembolso" }] };
  assert.deepEqual(cat(componerE({ store }), 25), ["ingreso.reembolso", "manual"]);
});

test("§NP-16 · IDENTIDAD de las entradas: sin nombres ni detalle, la composición no gana la clave del destino", () => {
  const r = componerE({ nombresPropios: [], participantes: [] });
  assert.equal(r.estructura.destino ?? null, null);
});

// ── POR QUÉ NO (recibo 0330): el DIAGNÓSTICO de las entradas con tu nombre que NO se movieron. Sólo
// conteos, ids de categoría y el origen; no cambia ninguna asignación.
const DEB2_E = DEB2;
const CONV_X = new Map([...CONV_E, [DEB2_E, "activo"]]);
// [id, institución, fecha, descripción, monto, detalle]
const MAS = [
  [41, DEB, "2026-05-02", SALIDA, -25000, { beneficiario: "XIMENA QZORRO VANTEK" }], // a ti, por tu nombre…
  [42, DEB2_E, "2026-05-03", "SPEI RECIBIDO XIMENA QZORRO VANTEK DESDE CHEQUES", 25000, null], // …y su otra pierna, con tu nombre
  [43, DEB, "2026-05-05", "DOMICILIACION TARJETA SINTETICA", -31000, null], // una domiciliación a tu tarjeta…
  [44, TAR, "2026-05-06", "MOVIMIENTO XIMENA QZORRO VANTEK", 31000, null], // …su entrada la reclama el PAR
  [45, DEB, "2026-05-07", "INTERESES GANADOS XIMENA QZORRO VANTEK", 1200, null], // un rendimiento: la taxonomía ya lo nombró
];
const textoX = [...textoE, ...MAS.map(([id, institucion, , descripcion, monto]) => ({ id, descripcion, lado: lado(monto), institucion }))];
const movimientosX = [...movimientosE, ...MAS.map(([id, institucion, fecha, , monto_centavos]) => ({ id, institucion, fecha, periodo: fecha.slice(0, 7), monto_centavos, linea_hash: `x${String(id).padStart(15, "0")}` }))];
const detallesX = MAS.filter((f) => f[5]).map(([id, , , , , d]) => ({ id, terminacion: null, beneficiario: null, concepto: null, lectura: "texto", ...d }));
const componerX = (extra = {}) => categorizarLedger({ texto: textoX, movimientos: movimientosX, tax, convenciones: CONV_X, detalles: detallesX, nombresPropios, participantes, ...extra });
const hashX = (id) => movimientosX.find((m) => m.id === id).linea_hash;
const uno = (propio, parecido = 0) => ({ propio, parecido });

test("§NP-17 · el diagnóstico: cuántos abonos llevan tu nombre, y los que ya tenían categoría POR ORIGEN y POR CATEGORÍA", () => {
  const dx = componerE().estructura.destino.diagnosticoEntradas;
  // 21, 24, 25, 31, 32, 33 lo llevan entero y seguido; 23, 26, 27 sólo se parecen.
  assert.deepEqual(dx.conTuNombre, uno(6, 3));
  // Sólo la nómina se SALTÓ por tener categoría; las movibles las cuentan los contadores de siempre.
  assert.deepEqual(dx.conCategoria, { taxonomia: { "ingreso.nomina": uno(1) } });
  assert.deepEqual(dx.reclamadas, {});
  assert.deepEqual([dx.conDetalle, dx.nombreSoloEnDetalle], [0, 0]);
  const d = componerE().estructura.destino;
  assert.deepEqual([d.entradasPropias, d.entradasParecidas, d.entradasSinDiscriminar], [2, 3, 3], "los de siempre no cambian");
});

test("§NP-18 · el origen: tu regla dice su número, tu corrección dice `manual` (corre después y manda)", () => {
  const local = { texto: "abono transferencia", categoria: "ingreso.extraordinario", lado: "abono", instituciones: [DEB], importes_centavos: [100000] };
  const store = { version: 1, overrides: [{ linea_hash: hash24(), categoria: "ingreso.reembolso" }] };
  const r = componerE({ reglasLocales: [local], store });
  assert.deepEqual(r.estructura.destino.diagnosticoEntradas.conCategoria, {
    "local:1": { "ingreso.extraordinario": uno(1) },
    manual: { "ingreso.reembolso": uno(1) },
  });
  // Una corrección sobre una entrada que SÍ se movía no es un «por qué no»: la cuenta `entradasPropias`.
  const sobreMovible = componerE({ store: { version: 1, overrides: [{ linea_hash: movimientosE.find((m) => m.id === 25).linea_hash, categoria: "ingreso.reembolso" }] } });
  assert.deepEqual(sobreMovible.estructura.destino.diagnosticoEntradas.conCategoria, { taxonomia: { "ingreso.nomina": uno(1) } });
  // Una corrección a una categoría que la taxonomía no tiene no se aplica: el origen sigue siendo el que se vio.
  const invalida = componerE({ store: { version: 1, overrides: [{ linea_hash: hash24(), categoria: "no.existe" }] } });
  assert.deepEqual(invalida.estructura.destino.diagnosticoEntradas.conCategoria, { taxonomia: { "ingreso.nomina": uno(1) } });
});
function hash24() { return movimientosE.find((m) => m.id === 24).linea_hash; }

test("§NP-19 · RECLAMADAS por otra capa: el PAR de una domiciliación y la otra pierna de una salida a ti mismo", () => {
  const r = componerX();
  assert.deepEqual(cat(r, 44), ["mecanica.pago-deuda", `par:${DEB}`]);
  assert.deepEqual(cat(r, 42), ["mecanica.traspaso-propio", "destino:nombre-propio"]);
  const dx = r.estructura.destino.diagnosticoEntradas;
  assert.deepEqual(dx.reclamadas, { par: { "mecanica.pago-deuda": uno(1) }, destino: { "mecanica.traspaso-propio": uno(1) } });
  // El rendimiento con tu nombre: la taxonomía lo llamó rendimiento, no transferencia — no se mueve, y se dice.
  assert.deepEqual(dx.conCategoria, { taxonomia: { "ingreso.nomina": uno(1), "ingreso.rendimientos": uno(1) } });
  assert.deepEqual(dx.conTuNombre, uno(9, 3));
  // Y tu corrección manda también sobre una reclamada.
  const c = componerX({ store: { version: 1, overrides: [{ linea_hash: hashX(44), categoria: "ingreso.extraordinario" }] } }).estructura.destino.diagnosticoEntradas;
  assert.deepEqual(c.reclamadas, { destino: { "mecanica.traspaso-propio": uno(1) } });
  assert.deepEqual(c.conCategoria.manual, { "ingreso.extraordinario": uno(1) });
});

test("§NP-20 · en OTRO campo: un abono con tu nombre SÓLO en el remitente de su detalle (`lado:entrada`, recibo 0332) SE MUEVE a ti mismo", () => {
  const detalles = [
    { id: 22, terminacion: null, beneficiario: "QZORRO VANTEK XIMENA", concepto: null, lectura: "texto", lado: "entrada" }, // sólo en el detalle
    { id: 21, terminacion: null, beneficiario: null, concepto: "AHORRO XIMENA QZORRO VANTEK", lectura: "texto", lado: "entrada" }, // también en la descripción: no es «sólo ahí»
    { id: 26, terminacion: null, beneficiario: null, concepto: "DE XIMENA QZORRO", lectura: "ocr", lado: "entrada" }, // la descripción sólo se parece
  ];
  const r = componerE({ detalles });
  // La entrada del tercero era ingreso; con tu nombre en el remitente es un regreso a ti mismo.
  assert.deepEqual(cat(r, 22), ["mecanica.traspaso-propio", "remitente:nombre-propio"]);
  assert.equal(de(componerE(), 22).categoria, "ingreso.transferencia", "control: sin el detalle era ingreso");
  assert.equal(r.estructura.destino.entradasPropias, 3, "las dos de la descripción + la del remitente");
  // El diagnóstico describe el campo: 3 con detalle, 1 con tu nombre sólo ahí (ése ya se movió).
  const dx = r.estructura.destino.diagnosticoEntradas;
  assert.deepEqual([dx.conDetalle, dx.nombreSoloEnDetalle], [3, 1]);
  // Fuera de la fila 22, cada asignación es la de siempre.
  assert.deepEqual(r.asignaciones.filter((a) => a.id !== 22), componerE().asignaciones.filter((a) => a.id !== 22));
});

test("§NP-20b · GUARDS del remitente: un detalle del lado equivocado o sin nombre NO ate nada; el guard del banco que imprime al beneficiario también pesa por el detalle", () => {
  // Un detalle de SALIDA colgado de un abono no lo mueve (el lado manda).
  const ladoSalida = componerE({ detalles: [{ id: 22, terminacion: null, beneficiario: "QZORRO VANTEK XIMENA", concepto: null, lectura: "texto", lado: "salida" }] });
  assert.equal(de(ladoSalida, 22).categoria, "ingreso.transferencia");
  // «RECIBIDO DE» sin «DEL CLIENTE»: hay detalle, pero nadie a quien atar.
  const sinNombre = componerE({ detalles: [{ id: 22, terminacion: null, beneficiario: null, banco: "BANCO SINTETICO", concepto: null, lectura: "texto", lado: "entrada" }] });
  assert.equal(de(sinNombre, 22).categoria, "ingreso.transferencia");
  // Tres abonos SIN tu nombre en la descripción, en una carpeta propia, con tu nombre sólo en el
  // remitente del detalle. Si TODAS lo llevan, ese banco imprime al beneficiario: no discrimina.
  const DEB4 = "_cuentas/banco-sintetico/vista";
  const G = [
    [51, DEB4, "2026-04-01", "ABONO TRANSFERENCIA SPEI HORA 01:02:03", 10000],
    [52, DEB4, "2026-04-02", "ABONO TRANSFERENCIA SPEI HORA 04:05:06", 20000],
    [53, DEB4, "2026-04-03", "ABONO TRANSFERENCIA SPEI HORA 07:08:09", 30000],
  ];
  const componerG = (detallesG) => categorizarLedger({
    texto: G.map(([id, institucion, , descripcion]) => ({ id, descripcion, lado: "abono", institucion })),
    movimientos: G.map(([id, institucion, fecha, , monto_centavos]) => ({ id, institucion, fecha, periodo: fecha.slice(0, 7), monto_centavos, linea_hash: `g${String(id).padStart(15, "0")}` })),
    tax, convenciones: new Map([...CONV_E, [DEB4, "activo"]]), nombresPropios, participantes, detalles: detallesG,
  });
  const detG = (ids) => ids.map((id) => ({ id, terminacion: null, beneficiario: "XIMENA QZORRO VANTEK", concepto: null, lectura: "texto", lado: "entrada" }));
  const todas = componerG(detG([51, 52, 53]));
  for (const id of [51, 52, 53]) assert.equal(de(todas, id).categoria, "ingreso.transferencia", `fila ${id}`);
  assert.equal(todas.estructura.destino.entradasSinDiscriminar, 3);
  // …pero si una de las tres NO te nombra, el nombre sí discrimina y las tuyas se mueven.
  const unaAjena = componerG(detG([51, 52]));
  assert.deepEqual(cat(unaAjena, 51), ["mecanica.traspaso-propio", "remitente:nombre-propio"]);
  assert.deepEqual(cat(unaAjena, 52), ["mecanica.traspaso-propio", "remitente:nombre-propio"]);
  assert.equal(de(unaAjena, 53).categoria, "ingreso.transferencia");
});

test("§NP-21 · IDENTIDAD: sin un nombre del hogar no hay diagnóstico; con él, ninguna asignación cambia; y no lleva un nombre", () => {
  assert.equal("diagnosticoEntradas" in componerX({ nombresPropios: [], participantes: [] }).estructura.destino, false);
  assert.equal("diagnosticoEntradas" in componer({ nombresPropios: [], participantes: [] }).estructura.destino, false);
  const dx = componerX().estructura.destino.diagnosticoEntradas;
  for (const c of ["qzorro", "vantek", "ximena", "centinela", "lucio"]) assert.equal(JSON.stringify(dx).toLowerCase().includes(c), false, `salió «${c}»`);
});
