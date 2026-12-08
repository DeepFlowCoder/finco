// Hogar de descarte para Salud: faltante, en disco, cargado, sin corte y revisión rota.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, insertEstado, insertTransacciones, upsertAsercion, marcarVerificacion } from "../../../scripts/lib/ledger.mjs";
import { sha256 } from "../../../scripts/lib/custodia.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "../../..");
export const HOY_SALUD = "2026-04-18";

/** PP1: cuenta al día y sólo clasificación por hacer. Todo el hogar es inventado. */
export function sembrarSoloClasificacion(dir) {
  const institucion = "_cuentas/sint/captacion", documento = "documento sintético abril";
  const carpeta = join(dir, "data", "estados_cuenta", institucion);
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "2026-04.pdf"), documento);
  const rutas = { db: join(dir, "l.sqlite"), raiz: dir, taxonomia: join(RAIZ, "taxonomy.json"),
    local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "sesion.json") };
  const db = openLedger(rutas.db);
  try {
    migrate(db, join(RAIZ, "db", "migrations"));
    db.prepare("INSERT INTO cuenta (etiqueta, institucion, titular, saldo_centavos) VALUES (?, ?, ?, ?)")
      .run("Cuenta sintética", institucion, "mancomunada", 0);
    // Un hogar «al día» también tiene ingreso (P8, recibo 0426): sin él, «Falta tu ingreso» es pendiente.
    db.prepare("INSERT INTO ingreso (etiqueta) VALUES (?)").run("Ingreso sintético");
    marcarVerificacion(db, { entidad: "cuenta", etiqueta: "Cuenta sintética", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: HOY_SALUD });
    const e = insertEstado(db, { institucion, periodo: "2026-04", archivo: "2026-04.pdf",
      origen_sha256: sha256(documento), formato: "pdf", ingerido_en: "2026-04-18T12:00:00Z" });
    insertTransacciones(db, e, Array.from({ length: 124 }, () => ({ fecha: "2026-04-04",
      descripcion: "SENTINELA SIN REGLA SINTÉTICA", monto_centavos: -1, moneda: "MXN" })), sha256(documento));
  } finally { db.close(); }
  return rutas;
}

export function sembrarSalud(dir) {
  const estados = join(dir, "data", "estados_cuenta");
  for (const c of ["bbva", "_cuentas/sint/captacion", "_bandeja"]) mkdirSync(join(estados, c), { recursive: true });
  const enero = "documento sintético enero";
  writeFileSync(join(estados, "bbva", "2026-01.pdf"), enero);
  writeFileSync(join(estados, "bbva", "2026-03.pdf"), "documento sintético marzo");
  writeFileSync(join(estados, "_cuentas/sint/captacion", "2026-01.pdf"), "cuenta sin corte sintética");
  writeFileSync(join(estados, "_bandeja", "pendiente.pdf"), "pendiente sintético");
  const rutas = { db: join(dir, "l.sqlite"), raiz: dir, taxonomia: join(RAIZ, "taxonomy.json"),
    local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "sesion.json") };
  const db = openLedger(rutas.db);
  try {
    migrate(db, join(RAIZ, "db", "migrations"));
    db.prepare("INSERT INTO tarjeta (etiqueta, institucion, corte, tasa) VALUES (?, ?, ?, ?)").run("Tarjeta sintética", "bbva", 5, 40);
    marcarVerificacion(db, { entidad: "tarjeta", etiqueta: "Tarjeta sintética", campo: "corte", fuente: "estado-de-cuenta", verificado_en: HOY_SALUD });
    for (const mes of ["01", "02"]) {
      const e = insertEstado(db, { institucion: "bbva", periodo: `2026-${mes}`, archivo: `${mes}.pdf`,
        origen_sha256: mes === "01" ? sha256(enero) : "b".repeat(64), formato: "pdf", ingerido_en: "2026-03-01T12:00:00Z" });
      insertTransacciones(db, e, [{ fecha: `2026-${mes}-04`, descripcion: "SENTINELA DETALLE PRIVADO", monto_centavos: -10000,
        moneda: "MXN" }], mes.repeat(32));
      upsertAsercion(db, { institucion: "bbva", periodo: `2026-${mes}`, convencion: "deuda", fuente: "documento",
        saldo_anterior_centavos: mes === "01" ? 0 : 10000, saldo_cierre_centavos: mes === "01" ? 10000 : 21000,
        origen_sha256: mes === "01" ? sha256(enero) : "b".repeat(64), creada_en: "2026-03-01T12:00:00Z" });
    }
    db.prepare(`INSERT INTO actividad_provisional (institucion, periodo, fecha, descripcion, monto_centavos, archivo,
      origen_sha256, linea_hash, ordinal, ingerido_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("bbva", "2026-04", "2026-04-15", "SENTINELA ACTIVIDAD PRIVADA", -33300, "privado.csv", "c".repeat(64), "d".repeat(64), 0, "2026-04-16T01:30:00Z");
  } finally { db.close(); }
  mkdirSync(join(dir, "_audit"), { recursive: true });
  writeFileSync(join(dir, "_audit", "self-audit.log"), "prosa privada que no sale\n2026-04-17T12:00:00Z  self-audit OK\n2026-04-18T12:00:00Z  self-audit ALARMA (exit 1)\n");
  return rutas;
}
