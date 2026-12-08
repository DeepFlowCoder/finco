// ledgers-sinteticos — los ledgers de DESCARTE que miden la capa de acciones de la categorización
// (SPEC-app-local§2, PR 1): los de las pruebas de identidad terminal↔acción
// (`scripts/lib/acciones-categorizacion.test.mjs`) y los del ANTES/DESPUÉS
// (`tests/herramientas/falsar-acciones-categorizacion.sh`).
//
// TODO ES INVENTADO: carpetas `banco-sintetico/*`, descripciones con palabras que no existen
// (PLATAFX, ZORVEX, LUNARIA, «PERSONA CENTINELA QZX»), importes redondos. Son las mismas formas que
// ya usan `categorizacion-cli.test.mjs` y `categorizacion-grupos-cli.test.mjs`, juntas en un solo
// sitio para que las dos mediciones se paren sobre el MISMO material.
//
// `raiz` es la raíz del árbol cuyo `ledger.mjs` y cuyas migraciones siembran (el ANTES y el DESPUÉS
// comparten migraciones: esta capa no agrega ninguna).

import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const DEB = "_cuentas/banco-sintetico/cheques";
export const TAR = "banco-sintetico/tarjeta";
export const CENTINELA = "PERSONA CENTINELA QZX";

// Por dinero: el importe repetido sin beneficiario (2 × 1 500) · PLATAFX (690; una cuarta fila ya es
// suscripción) · ZORVEX (410) · CENTINELA (400) · LUNARIA (8). Suelto: un SPEI de importe único.
const GRUPOS = {
  [DEB]: { c: "a", conv: "activo", periodo: "2026-03", filas: [
    ["PAGO TRANSFERENCIA SPEI HORA 10:11:12", -150000, "10"],
    ["PAGO TRANSFERENCIA SPEl HORA 09:08:07", -150000, "20"],
    ["PAGO TRANSFERENCIA SPE| HORA 01:02:03", -77700, "21"],
    ["PAGO TRANSF ZZQENVIO SPEl TRANSFERENCIA A CENTINELA QZXW", -20000, "22"],
    ["PAGO TRANSF ZZQENVIO SPEI TRANSFERENCIA A CENTINELA QZXW", -20000, "23"],
    ["RETIRO SIN TARJETA EN ATM SINTETICO", -111100, "05"],
    ["RETIRO SIN TARJETA EN ATM SINTETICO", -7700, "06"],
    ["ABONO NOMINA SINTETICA", 900000, "15"],
    ["SPEI RECIBIDO DE PERSONA CENTINELA QZX", 45000, "16"],
  ] },
  [TAR]: { c: "b", conv: "deuda", periodo: "2026-03", filas: [
    ["de marzo PLATAFX QUIMBAMEDIA", -30000, "02"],
    ["de marzo PLATAFX QUIMBAMEDIA", -30000, "03"],
    ["de marzo PLATAFX ZORVEXTIENDA", -9000, "04"],
    ["de marzo PLATAFX NETFLIX", -500, "05"],
    ["de marzo ZORVEX MONTERREY", -40000, "06"],
    ["de marzo ZORVEX NORTE", -1000, "07"],
    ["de marzo LUNARIA", -800, "08"],
    ["SU PAGO GRACIAS SINTETICO", 50000, "09"],
    ["ABONO SINTETICO", 70000, "10"],
  ] },
};

// VIVIENDA POR TOTAL MENSUAL (total sintético: 9 000 pesos): 2026-01 cuadra (dos tandas + una
// transferencia a un peso del total); 2026-02 es AMBIGUO (dos transferencias caben) y trae una
// tercera, de traspaso propio, que una corrección a mano saca de las candidatas.
const VIVIENDA = {
  "2026-01": [["RETIRO SIN TARJETA EN ATM SINTETICO", -400000, "02"], ["RETIRO SIN TARJETA EN ATM SINTETICO", -400000, "03"], [`PAGO TRANSF 08:15 ${CENTINELA}`, -99900, "10"], [`PAGO TRANSF 13:40 ${CENTINELA}`, -333300, "20"]],
  "2026-02": [["RETIRO SIN TARJETA EN ATM SINTETICO", -400000, "02"], ["RETIRO SIN TARJETA EN ATM SINTETICO", -400000, "03"], [`PAGO TRANSF 09:10 ${CENTINELA}`, -100000, "10"], [`PAGO TRANSF 10:20 ${CENTINELA}`, -101100, "12"], [`PAGO TRANSF 11:30 ${CENTINELA}`, -99500, "14"]],
};

// PROPUESTAS (paso 5, D2): DOS tarjetas (deuda). La regla local acotada a `tarjeta` no llega al
// comercio repetido en `otra` (PLATAFX), y los DOS ZORVEX de `tarjeta` corregidos a mano se pueden
// convertir en regla. NETFLIX en `otra` cae en gasto.suscripciones por taxonomía: mide el ROBO de
// ampliar. Las reglas y los overrides NO viven acá (cada prueba los escribe en su archivo).
export const OTRA_TARJETA = "banco-sintetico/otra";
const DOS_TARJETAS = {
  [TAR]: { c: "a", conv: "deuda", periodo: "2026-03", filas: [
    ["de marzo PLATAFX QUIMBAMEDIA", -30000, "02"],
    ["de marzo PLATAFX QUIMBAMEDIA", -30000, "03"],
    ["de marzo ZORVEX MONTERREY", -40000, "06"],
    ["de marzo ZORVEX NORTE", -1000, "07"],
  ] },
  [OTRA_TARJETA]: { c: "b", conv: "deuda", periodo: "2026-03", filas: [
    ["de marzo PLATAFX QUIMBAMEDIA", -25000, "02"],
    ["de marzo PLATAFX NETFLIX", -500, "03"],
  ] },
};

// BODA: dos cargos en enero, uno en febrero, uno en abril (fuera de la ventana) y un ABONO en
// febrero que dice «boda» (un regalo): un abono jamás se marca como gasto.
const BODA = {
  "2026-01": [[`SPEI ENVIADO ${CENTINELA}`, -500000, "05"], ["COMPRA COMERCIO SINTETICO", -120000, "08"]],
  "2026-02": [[`SPEI ENVIADO ${CENTINELA}`, -300000, "03"], ["SPEI RECIBIDO REGALO BODA SINTETICO", 250000, "04"]],
  "2026-04": [[`SPEI ENVIADO ${CENTINELA}`, -700000, "02"]],
};

/** Siembra un ledger SINTÉTICO en `ruta`. `tipo`: `grupos` · `vivienda` · `boda`. */
export async function sembrarLedger(tipo, ruta, { raiz }) {
  const { openLedger, migrate, insertEstado, insertTransacciones } = await import(pathToFileURL(join(raiz, "scripts", "lib", "ledger.mjs")).href);
  const db = openLedger(ruta);
  migrate(db, join(raiz, "db", "migrations"));
  const cargar = (institucion, periodo, conv, sha, filas, sufijo = false) => {
    const e = insertEstado(db, { institucion, periodo, archivo: `${sha.slice(0, 4)}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
    insertTransacciones(db, e, filas.map(([descripcion, monto_centavos, dia], i) => ({
      fecha: `${periodo}-${dia}`, descripcion: sufijo ? `${descripcion} ${i}` : descripcion, monto_centavos, moneda: "MXN",
    })), sha);
    db.prepare("INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, ?, ?, 0, ?, 'documento', '2026-05-01T00:00:00Z')")
      .run(institucion, periodo, conv, sha);
  };
  if (tipo === "grupos") {
    for (const [inst, x] of Object.entries(GRUPOS)) cargar(inst, x.periodo, x.conv, x.c.repeat(64), x.filas);
  } else if (tipo === "propuestas") {
    for (const [inst, x] of Object.entries(DOS_TARJETAS)) cargar(inst, x.periodo, x.conv, x.c.repeat(64), x.filas);
  } else if (tipo === "vivienda") {
    for (const [periodo, filas] of Object.entries(VIVIENDA)) cargar(DEB, periodo, "activo", periodo.at(-1).repeat(64), filas, true);
  } else if (tipo === "boda") {
    for (const [periodo, filas] of Object.entries(BODA)) cargar(DEB, periodo, "activo", periodo.at(-1).repeat(64), filas);
  } else {
    db.close();
    throw new Error(`ledger sintético desconocido: ${tipo}`);
  }
  db.close();
  return ruta;
}

/** El `linea_hash` de la fila cuya descripción contiene `texto` (para armar overrides de prueba). */
export async function lineaHashDe(ruta, texto, { raiz }) {
  const { openLedger } = await import(pathToFileURL(join(raiz, "scripts", "lib", "ledger.mjs")).href);
  const db = openLedger(ruta);
  try {
    return db.prepare("SELECT linea_hash FROM transaccion WHERE descripcion LIKE ? ORDER BY id").get(`%${texto}%`)?.linea_hash ?? null;
  } finally { db.close(); }
}
