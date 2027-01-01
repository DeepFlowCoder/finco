// Un ledger SINTÉTICO para probar el transmisor del asesor de punta a punta: lo usan la prueba
// e2e y `sh ops/asesor.sh probar`. Etiquetas, institución, descriptor y montos son inventados;
// la ruta tiene que caer en un temporal (la crea quien llama, con `mkdtemp`).

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate } from "../ledger.mjs";
import { escribirArchivoPrivado } from "../permisos-hogar.mjs";

const MIGRACIONES = fileURLToPath(new URL("../../../db/migrations", import.meta.url));

/** Etiquetas y descriptor que JAMÁS pueden salir por el transmisor (la prueba los busca). */
export const CRUDOS_SINTETICOS = Object.freeze([
  "alias-sintetico-alpha", "alias-sintetico-beta", "DESCRIPTOR SINTETICO PRIVADO", "institucion-sintetica",
  // §documentos-6 (D-H (a)): del seguro sólo cruzan tipo, estado, MES y seudónimo; la aseguradora,
  // la etiqueta, el archivo de la póliza y la fecha con día, jamás.
  "seguro-sintetico-epsilon", "aseguradora-sintetica-privada", "poliza-sintetica-folio", "2031-04-30",
]);

/** El `--hoy` con el que se corre contra este ledger. */
export const HOY_SINTETICO = "2031-04-10";

export function crearLedgerSintetico(ruta) {
  const db = openLedger(ruta);
  try {
    migrate(db, MIGRACIONES);
    db.prepare(`INSERT INTO tarjeta
      (etiqueta, saldo_centavos, limite_centavos, tasa, corte, pago, msi, sesion_id, institucion, cat, cat_supuesto, pago_minimo_centavos)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("alias-sintetico-alpha", 120000, 300000, "24", 15, 28, null, "sesion-sintetica", "institucion-sintetica", null, null, 5000);
    db.prepare(`INSERT INTO prestamo
      (etiqueta, monto_centavos, plazo, tasa, sesion_id, prioritaria)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run("alias-sintetico-beta", 80000, "12", "0", "sesion-sintetica", 0);
    const estado = db.prepare(`INSERT INTO estado_cuenta
      (institucion, periodo, archivo, origen_sha256, formato, ingerido_en, filas)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run("institucion-sintetica", "2031-03", "estado-sintetico.csv", "hash-sintetico", "csv", "2031-04-01T00:00:00Z", 1);
    const movimiento = db.prepare(`INSERT INTO transaccion
      (estado_id, fecha, descripcion, monto_centavos, moneda, estado, linea_hash, ordinal)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(Number(estado.lastInsertRowid), "2031-03-03", "DESCRIPTOR SINTETICO PRIVADO", -20000, "MXN", "liquidada", "linea-sintetica", 0);
    db.prepare("INSERT INTO categorizacion (transaccion_id, categoria) VALUES (?, ?)")
      .run(Number(movimiento.lastInsertRowid), "gasto.restaurantes");
    // Un seguro contratado CON su póliza registrada que vence en el mes de `HOY_SINTETICO`: la
    // entrevista pregunta por la renovación con `vence_mes`, y el día no sale.
    db.prepare(`INSERT INTO seguro
      (etiqueta, tipo, estado, aseguradora, prima_centavos, periodicidad_pago, vigencia_desde, vigencia_hasta, sesion_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("seguro-sintetico-epsilon", "gmm", "contratado", "aseguradora-sintetica-privada", 90000, "anual", "2030-04-30", "2031-04-30", "sesion-sintetica");
    db.prepare(`INSERT INTO documento
      (tipo, sujeto_entidad, sujeto_etiqueta, archivo, origen_sha256, legible, paginas, registrado_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("poliza-gmm", "seguro", "seguro-sintetico-epsilon", "poliza-sintetica-folio.pdf", "e".repeat(64), "texto", 1, "2031-04-01");
  } finally {
    db.close();
  }
  return ruta;
}

/** Una llamada por herramienta, con argumentos válidos para el ledger sintético. */
export const LLAMADAS_DE_PRUEBA = Object.freeze([
  ["proximos-cortes", {}],
  ["alcanza-este-mes", { nivel: "conservador" }],
  ["deuda-total", { metodo: "avalancha" }],
  ["gasto-por-categoria", { mes: "2031-03" }],
  ["por-que-subio-la-deuda", { mes: "2031-03" }],
  ["cuando-libre-de-deudas", { metodo: "avalancha", abonoMensualCentavos: 50000 }],
  ["escenario-de-recorte", { categoria: "gasto.restaurantes", factor: 0.5 }],
  ["que-falta-verificar", {}],
  ["siguiente-pregunta", {}],
  // §asesor-A8 (PR 2): una respuesta de DECISIÓN sin sujeto. La propuesta queda en la bitácora
  // TEMPORAL de la prueba (las propuestas viven bajo su directorio), jamás en data/.
  ["proponer-cambio", { respuestas: [{ pregunta_id: "nivel-de-ajuste", respuesta: "moderado" }] }],
  ["propuestas-pendientes", {}],
  ["tus-tarjetas", {}],
  ["preparar-acto", { acto: "pago-hecho", deuda: "tarjeta A", tipo: "minimo", fecha: "2031-04-09" }],
]);

export const rutaEn = (dir) => join(dir, "ledger-sintetico.sqlite");

/**
 * The invented household's statements folder, under the root `--raiz` receives: one January statement for the card
 * that ingested March, so `tus-tarjetas` counts the missing ones (the same shape mcp-e2e.test.mjs uses).
 */
export function crearEstadosSinteticos(raiz) {
  escribirArchivoPrivado(join(raiz, "data", "estados_cuenta", "institucion-sintetica", "2031-01.pdf"), "estado sintético de enero");
  return raiz;
}
