#!/usr/bin/env bash
# actualizar-boda — el ciclo "pagué → el sistema se entera" en un comando.
#
#   1. toma el CSV más reciente de ~/Downloads (o el que pases como argumento)
#   2. lo VALIDA con un dry-run del cargador — FAIL-CLOSED: si el CSV no es la tabla
#      de la boda (encabezados por nombre) o viene roto, ABORTA sin tocar nada:
#      ni el data/boda/boda.csv anterior ni la base. El caso real que cubre: bajaste
#      otro CSV cualquiera hoy y "el más reciente" no es el de la boda.
#   3. sólo si pasa: lo mueve a data/boda/boda.csv, carga en serio y muestra --estado
#
# Correr SIEMPRE desde la Mac del titular (escribe sqlite; el puente no puede).
# Uso:  ops/actualizar-boda.sh [ruta.csv]
#
# PLANTILLA: cuando exista un segundo proyecto (mudanza, viaje…), parametrizar
# PROYECTO y decidir la generalización de la tabla CON dos casos reales enfrente,
# no antes. (Decisión 2026-08-10: abstraer desde un solo caso sale caro.)

set -euo pipefail

PROYECTO="boda"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESTINO="$(cd "$REPO" && node scripts/hogar-unidad.mjs ruta "data/$PROYECTO/$PROYECTO.csv")"
case "$DESTINO" in /*) ;; *) DESTINO="$REPO/$DESTINO" ;; esac

# ── 1. candidato ─────────────────────────────────────────────────────────────
if [[ $# -ge 1 ]]; then
  CANDIDATO="$1"
else
  CANDIDATO="$(ls -t "$HOME"/Downloads/*.csv 2>/dev/null | head -1 || true)"
fi
if [[ -z "${CANDIDATO:-}" || ! -f "$CANDIDATO" ]]; then
  echo "actualizar-$PROYECTO: no encontré ningún CSV (ni en ~/Downloads ni como argumento)." >&2
  echo "  Primero: editar el Sheet → Archivo → Descargar → CSV." >&2
  exit 2
fi
echo "actualizar-$PROYECTO: candidato → $CANDIDATO"

# ── 2. validar ANTES de pisar nada (fail-closed) ────────────────────────────
if ! node "$REPO/scripts/$PROYECTO.mjs" --cargar --file "$CANDIDATO" --dry-run; then
  echo "" >&2
  echo "actualizar-$PROYECTO: RECHAZADO por el validador — NO toqué ni el CSV anterior ni la base." >&2
  echo "  ¿Es este el archivo correcto? El más reciente de Downloads no siempre es el de la $PROYECTO." >&2
  exit 1
fi

# ── 3. mover, cargar en serio, mostrar ──────────────────────────────────────
# Under the household write lock: a migration that ran since DESTINO was resolved refuses this move instead of
# leaving the CSV in the abandoned layout. A rename keeps the move atomic; only another volume (EXDEV) needs a copy.
(cd "$REPO" && node --input-type=module -e '
const { escribirEnHogarOSalir } = await import(process.argv[1] + "/scripts/lib/hogar-unidad.mjs");
const { copyFileSync, mkdirSync, renameSync, unlinkSync } = await import("node:fs");
const { dirname } = await import("node:path");
const [, , candidato, destino] = process.argv;
escribirEnHogarOSalir([destino], "actualizar-boda", "actualizar-boda", () => {
  mkdirSync(dirname(destino), { recursive: true });
  try { renameSync(candidato, destino); } catch (e) {
    if (e.code !== "EXDEV") throw e;
    copyFileSync(candidato, destino + ".nuevo"); renameSync(destino + ".nuevo", destino); unlinkSync(candidato);
  }
});
' "$REPO" "$CANDIDATO" "$DESTINO")
node "$REPO/scripts/$PROYECTO.mjs" --cargar --file "$DESTINO"
echo ""
node "$REPO/scripts/$PROYECTO.mjs" --estado

# ── 4. la calculadora del préstamo se regenera sola: sus números del modelo
#      incluyen la boda, y una calculadora vieja miente con confianza ─────────
node "$REPO/scripts/escenarios-prestamo.mjs" --html
