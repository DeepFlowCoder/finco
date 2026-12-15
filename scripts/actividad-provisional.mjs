#!/usr/bin/env node
// actividad-provisional — ingiere el export intra-mes en su almacenamiento APARTE (PR-5).
//
// Uso:
//   node scripts/actividad-provisional.mjs --file <actividad.csv> [--institucion <carpeta>]
//     [--hoy AAAA-MM-DD] [--db <ledger.sqlite>] [--allowlist <cuentas.json>]
//     [--dry-run] [--json]   (--file - recibe el CSV por stdin)
//
// Lo provisional cuenta desde el ÚLTIMO CORTE ingerido de cada tarjeta hasta hoy (decisión del
// capitán 2026-10-07); lo que el estado ya cubre no entra. Cada fila va a la carpeta de SU tarjeta:
// el mapa `{"cuentas": {"<valor>": "<carpeta>"}}` de la allowlist GANA si existe; si no, el sistema
// lo DERIVA de las terminaciones que imprimen los estados ingeridos y del historial del export
// contra los movimientos ya ingeridos (`atarCuentas`). `--institucion` sólo ata un export de UNA
// tarjeta que nada más ató. Sin allowlist, toda cuenta tiene que atarse por evidencia.
//
// La salida es leak-safe: sólo carpetas, conteos y motivos cerrados; nunca descripción, cuenta,
// terminación, fecha de movimiento ni monto.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { prepararActividadProvisional } from "./lib/actividad-provisional.mjs";
import { RUTA_ALLOWLIST, cargarAllowlistCuentas } from "./lib/oraculo-csv.mjs";
import {
  openLedger, abrirLedgerLectura, migrate, exigirEscrituraSegura, reemplazarActividadProvisional,
  cortesProvisionales, institucionesConocidas, leerTerminaciones, movimientosParaAtarCuentas,
} from "./lib/ledger.mjs";
import { resumenDeAtaduras } from "./lib/terminaciones.mjs";
import { anuncioDePagosHechos } from "./lib/pago-hecho-disco.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");
const BANDERAS = new Set(["allowlist", "db", "file", "hoy", "institucion", "dry-run", "json"]);
const args = parseArgsCLI("actividad-provisional", process.argv.slice(2), new Set(["dry-run", "json"]), BANDERAS);
if (!args["dry-run"]) registrarInvocacionEscritura("actividad-provisional", { entidad: "actividad" });

if (args._.length || !args.file) {
  console.error("actividad-provisional: uso: --file <actividad.csv> [--institucion <carpeta>] [--hoy AAAA-MM-DD] [--db <ruta>] [--allowlist <ruta>] [--dry-run] [--json]");
  process.exit(2);
}
const hoy = args.hoy ?? hoyLocal();
if (!/^\d{4}-\d{2}-\d{2}$/.test(hoy)) {
  console.error("actividad-provisional: RECHAZADO — [hoy-invalido]");
  process.exit(2);
}
if (args.file !== "-" && !existsSync(args.file)) {
  console.error("actividad-provisional: RECHAZADO — [csv-ausente]");
  process.exit(2);
}

// Una allowlist AUSENTE ya no niega: sin lista que admita, cada cuenta tiene que atarse por la
// evidencia del libro. Una allowlist presente pero ilegible sí niega (fail-closed: se escribió algo
// que no se entiende).
const allow = cargarAllowlistCuentas(args.allowlist || RUTA_ALLOWLIST);
if (!allow.ok && allow.motivo !== "archivo-ausente") {
  console.error(`actividad-provisional: RECHAZADO — [allowlist:${allow.motivo}]`);
  process.exit(1);
}
const buffer = readFileSync(args.file === "-" ? 0 : args.file);

const GLOSAS = {
  "cuentas-sin-atar": "hay tarjetas del export que el sistema no pudo atar a una sola carpeta (ni por lo que imprimen los estados ni por el historial). No se adivina: ingiere un estado de esa tarjeta, corre `sh ops/actividad.sh rellenar ya`, o escribe el mapa {\"cuentas\": {\"<valor>\": \"<carpeta>\"}} en la allowlist.",
  "fila-sin-tarjeta": "hay filas sin tarjeta en la columna Cuenta y más de una tarjeta posible; no se adivina de cuál son.",
  "csv-sin-fecha-o-cuenta": "el export no trae la columna que dice de qué tarjeta es cada fila.",
  "ventana-sin-filas": "el export no trae movimientos posteriores al último corte ingerido (o del mes en curso, sin corte).",
};

const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const db = args["dry-run"] ? abrirLedgerLectura(dbPath) : openLedger(dbPath);
try {
  if (!args["dry-run"]) {
    exigirEscrituraSegura(db, "actividad-provisional");
    migrate(db, MIGRATIONS);
  }
  const preparada = prepararActividadProvisional(buffer.toString("utf8"), {
    // La escritura de esta versión migra a I9. El dry-run anuncia el MISMO efecto sin migrar.
    conservarObservaciones: true,
    hoy,
    allowlist: allow.ok ? allow.cuentas : null,
    institucionDe: allow.ok ? allow.institucionDe ?? null : null,
    institucion: args.institucion ?? null,
    cortes: cortesProvisionales(db),
    evidencia: { terminaciones: leerTerminaciones(db), movimientos: movimientosParaAtarCuentas(db) },
  });
  if (!preparada.ok) {
    if (args.json) console.log(JSON.stringify({ ok: false, motivo: preparada.motivo }));
    else console.error(`actividad-provisional: RECHAZADO — [${preparada.motivo}]${GLOSAS[preparada.motivo] ? ` ${GLOSAS[preparada.motivo]}` : ""}`);
    for (const k of ["omitidas", "cuentas_en_archivo", "cuentas_desconocidas", "cuentas_sin_atar", "ambiguas", "sin_evidencia", "fuentes_en_conflicto", "filas_sin_tarjeta", "cubiertas_por_corte"]) {
      if (!args.json && Number.isInteger(preparada[k])) console.error(`  ${k}: ${preparada[k]}`);
    }
    process.exitCode = 1;
  } else {
    // Una carpeta que el libro no conoce no tiene corte ni estado que la descarte: se niega.
    const conocidas = institucionesConocidas(db);
    const ajenas = preparada.meta.por_institucion.map((p) => p.institucion).filter((i) => !conocidas.has(i));
    if (ajenas.length) {
      if (args.json) console.log(JSON.stringify({ ok: false, motivo: "institucion-desconocida" }));
      else console.error(`actividad-provisional: RECHAZADO — [institucion-desconocida] ${ajenas.join(", ")}: ni un estado ingerido ni una tarjeta del modelo la nombran.`);
      process.exitCode = 1;
    } else if (args["dry-run"]) {
      console.log(JSON.stringify({ ok: true, filas: preparada.filas.length, tarjetas: preparada.meta.por_institucion.length }));
    } else {
      const resultado = reemplazarActividadProvisional(db, {
        archivo: args.file === "-" ? "actividad-app.csv" : basename(args.file),
        origen_sha256: createHash("sha256").update(buffer).digest("hex"),
        ingerido_en: new Date().toISOString(),
      }, preparada.filas);
      if (args.json) console.log(JSON.stringify({ ok: true, filas: resultado.insertadas, tarjetas: preparada.meta.por_institucion.length }));
      else {
        console.log(`actividad-provisional: GUARDADA — filas=${resultado.insertadas} reemplazadas=${resultado.reemplazadas} cubiertas_por_corte=${preparada.meta.cubiertas_por_corte}`);
        console.log(`  ${resumenDeAtaduras(preparada.meta.ataduras)}`);
        for (const p of preparada.meta.por_institucion) {
          console.log(`  ${p.institucion}: filas=${p.filas} desde=${p.via === 'observaciones' ? 'las observaciones del export (casado individual)' : p.via === "corte" ? "el último corte ingerido" : "el inicio del mes (sin corte ingerido)"}`);
          // «ya lo pagué» (SPEC-finanzas§pago-hecho-5): las marcas de esta carpeta, contra la foto nueva
          // (la actividad CONFIRMA, nunca desmiente). La misma lib del modelo; leak-safe.
          for (const l of anuncioDePagosHechos(db, p.institucion) ?? []) console.log(l);
        }
        console.log("  almacenamiento separado; transaccion=0");
      }
    }
  }
} finally {
  db.close();
}
