// Todo es INVENTADO. Esta fixture no lee datos del hogar ni reutiliza resultados del motor.
import { join } from "node:path";
import {
  openLedger, migrate, insertEstado, insertTransacciones, upsertAsercion,
  reemplazarActividadProvisional, guardarDeclaracion,
} from "../../../scripts/lib/ledger.mjs";

export const HOY = "2026-10-06";
export const TARJETAS = [
  { etiqueta: "Alfa oro sint", saldo_centavos: 500003, tasa: "36", institucion: "bbva" },
  { etiqueta: "Beta oro sint", saldo_centavos: 300007, tasa: "24", institucion: "santander/Beta" },
];
export const PRESTAMOS = [
  { etiqueta: "Familiar oro sint", monto_centavos: 200000, tasa: "0", plazo: "10", prioritaria: 1 },
];

/** Esquema real, libro de descarte; el llamador debe pasar AMBAS rutas explícitas. */
export function sembrarHogarDeOro({ dbPath, raiz, porcentajes = null, limites = null }) {
  const db = openLedger(dbPath);
  try {
    migrate(db, join(raiz, "db", "migrations"));
    db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?, ?)").run("Persona oro sint", "oro");
    db.prepare("INSERT INTO ingreso (etiqueta, modalidad, neto_centavos, periodicidad_pago, dia_pago, dia_pago_2, sesion_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("Persona oro sint", "observado", 1000000, "quincenal", 10, 25, "oro");
    for (const t of TARJETAS) {
      db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, pago_minimo_centavos, sesion_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(t.etiqueta, 1, t.saldo_centavos, 2000000, t.tasa, 5, 9, t.institucion, 10000, "oro");
    }
    for (const p of PRESTAMOS) {
      db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(p.etiqueta, 1, p.monto_centavos, p.plazo, p.tasa, p.prioritaria, "oro");
    }
    // El anual vence en diciembre: octubre + noviembre + diciembre = tres apartados.
    db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, clase_flujo, periodicidad, mes_de_pago, sesion_id) VALUES (?, ?, ?, ?, ?, ?)")
      .run("Anual oro sint", 30000, "gasto-real", "anual", 12, "oro");
    db.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, de_gasto, sesion_id) VALUES (?, ?, ?, ?, ?)")
      .run("Caja oro sint", "banco-sint", 40000, 1, "oro");

    const marca = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?, ?, ?, ?, ?)");
    for (const t of TARJETAS) {
      for (const c of ["saldo", "tasa"]) marca.run("tarjeta", t.etiqueta, c, "estado-de-cuenta", HOY);
      for (const c of ["corte", "pago", "limite"]) marca.run("tarjeta", t.etiqueta, c, "contrato", HOY);
    }
    for (const c of ["monto", "plazo", "tasa"]) marca.run("prestamo", PRESTAMOS[0].etiqueta, c, "contrato", HOY);
    marca.run("cuenta", "Caja oro sint", "saldo", "estado-de-cuenta", HOY);

    for (const [i, periodo] of ["2026-07", "2026-08", "2026-09"].entries()) {
      const sha = "abc"[i].repeat(64);
      const estado = insertEstado(db, { institucion: "bbva", periodo, archivo: `${periodo}-sint.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: `${HOY}T00:00:00Z` });
      // Los cargos suman 800100; el pago los compensa: saldo anterior = saldo de cierre.
      const filas = [
        ["01", "RENTA oro sint", -300000], ["03", "FARMACIA oro sint", -100000],
        ["06", "CINEPOLIS oro sint", -200100], ["09", "AMAZON oro sint", -100000],
        ["12", "QZW oro sint", -80000], ["18", "INTERES oro sint", -20000],
        ["21", "PAGO RECIBIDO oro sint", 800100],
      ];
      insertTransacciones(db, estado, filas.map(([dia, descripcion, monto_centavos]) => ({ fecha: `${periodo}-${dia}`, descripcion, monto_centavos, moneda: "MXN" })), sha);
      upsertAsercion(db, { institucion: "bbva", periodo, convencion: "deuda", saldo_anterior_centavos: 500003, saldo_cierre_centavos: 500003, saldo_a_meses_centavos: 0, origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: `${HOY}T00:00:00Z` });
    }
    const sha = "d".repeat(64);
    insertEstado(db, { institucion: TARJETAS[1].institucion, periodo: "2026-09", archivo: "beta-sint.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: `${HOY}T00:00:00Z` });
    upsertAsercion(db, { institucion: TARJETAS[1].institucion, periodo: "2026-09", convencion: "deuda", saldo_anterior_centavos: 300007, saldo_cierre_centavos: 300007, saldo_a_meses_centavos: 0, origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: `${HOY}T00:00:00Z` });
    reemplazarActividadProvisional(db, { archivo: "oro-sint.csv", origen_sha256: "e".repeat(64), institucion: "bbva", ingerido_en: `${HOY}T08:00:00Z` }, [
      { fecha: "2026-10-02", descripcion: "CINEPOLIS oro sint", monto_centavos: -20010 },
      { fecha: "2026-10-04", descripcion: "AMAZON oro sint", monto_centavos: -10000 },
      { fecha: "2026-10-05", descripcion: "QZW oro sint", monto_centavos: -8000 },
    ]);
    if (porcentajes) {
      for (const [i, clase] of ["pct-mixto-necesario", "pct-sincat-necesario"].entries()) {
        guardarDeclaracion(db, { clase, mes: "2026-10", pct: porcentajes[i], declarado_en: HOY });
      }
    }
    for (const [sujeto, centavos, mes = "2026-10"] of limites ?? []) {
      guardarDeclaracion(db, { clase: "limite-categoria", sujeto, mes, centavos, declarado_en: HOY });
    }
  } finally { db.close(); }
  return dbPath;
}
