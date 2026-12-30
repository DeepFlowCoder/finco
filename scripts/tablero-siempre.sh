#!/usr/bin/env bash
# scripts/tablero-siempre.sh — el ENVOLTORIO de la puerta permanente (SPEC-tablero§14-J-4, PR 2).
#
# Lo invoca launchd (el LaunchAgent que genera `sh ops/tablero.sh instalar`; RunAtLoad + KeepAlive).
# A mano no hace falta correrlo. Hace cuatro cosas, en este orden, y la primera que falla corta:
#   1 · FAIL-CLOSED: si `tailscale status --json` no dice `Running` con MagicDNS y la cuenta del
#       capitán, NO publica nada y sale ≠ 0 (launchd reintenta: ThrottleInterval).
#   2 · el puerto RESERVADO tiene que estar LIBRE: si otro lo tiene, no se publica (publicar sería
#       ponerle la tailnet delante a un proceso ajeno) y sale ≠ 0.
#   3 · arranca el receptor (`onboarding-formulario.mjs --tablero`) en 127.0.0.1 y ESPERA a que el
#       listener sea SUYO; recién entonces publica con `tailscale serve --bg --http` hacia
#       127.0.0.1. Jamás antes: una regla sin nadie detrás es una puerta que otro puede tomar.
#   4 · el `trap` QUITA la regla al salir, sea por `launchctl bootout` (SIGTERM), por una caída del
#       receptor o por un error. Así «permanente» es una propiedad de launchd, no de serve, y una
#       regla colgante sólo vive el instante entre una caída y el relanzamiento (`estado` la ve).
#
# El receptor corre bajo `caffeinate -s -w <pid>` (D-F): impide que el SISTEMA duerma mientras el
# receptor viva, SÓLO con corriente; la pantalla sí duerme. Sin caffeinate (no es una Mac) lo dice
# y sigue: el sueño es disponibilidad, no un guard.
#
# Lo que este guion NO hace, y un test de sintaxis lo fija sobre su CÓDIGO (esta cabecera nombra lo
# prohibido sólo para explicarlo): Funnel, escuchar fuera de 127.0.0.1, HTTPS (un certificado
# publica el nombre de la Mac en los registros de transparencia), una herramienta de anotación externa, compartir el nodo.
#
# La salida va a `_audit/tablero.log` (gitignored, lo fija el plist): horas, decisiones y motivos;
# jamás una cifra, la cuenta ni una IP.
#
# FC_DB, FC_RAIZ, FC_TABLERO_DIR y PUERTO_TABLERO existen SÓLO para probarlo contra un descarte
# (las lleva el plist únicamente si estaban puestas al instalar).
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$RAIZ" || exit 3
DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
DIR="${FC_TABLERO_DIR:-data/tablero}"
PUERTO="${PUERTO_TABLERO:-8095}"
COBERTURA=()
[ -n "${FC_RAIZ:-}" ] && COBERTURA=(--raiz "$FC_RAIZ")

sello() { date -u +%Y-%m-%dT%H:%M:%SZ; }
decir() { echo "$(sello) tablero-siempre: $*"; }
# Sólo el LISTENER del puerto (una conexión del navegador no es el proceso).
quien() { lsof -nP -tiTCP:"$PUERTO" -sTCP:LISTEN 2>/dev/null || true; }

# 1 · la tailnet: nombre de la Mac y cuenta del capitán, o nada.
if ! DATOS="$(tailscale status --json 2>/dev/null | node scripts/tablero-telefono.mjs tailnet)"; then
  decir "NO SE PUBLICA NADA: tailscale no dio el nombre de la máquina y la cuenta (¿encendido, con MagicDNS?)." >&2
  exit 1
fi
NOMBRE="${DATOS%%$'\t'*}"
CUENTA="${DATOS#*$'\t'}"

# 2 · el puerto reservado, libre.
if [ -n "$(quien)" ]; then
  decir "NO SE PUBLICA NADA: el puerto $PUERTO lo tiene OTRO proceso (PID $(quien))." >&2
  exit 1
fi

# The board port is one per Mac, so a Serve rule on it is ours only when this installation recorded that it published it (`publicada`,
# written before publishing and removed with the rule). A rule that exists at start with no such record belongs to somebody else or to an
# owner that cannot be proved: it is neither overwritten nor removed.
serve_estado() { tailscale serve status --json 2>/dev/null | node scripts/tablero-telefono.mjs serve --puerto "$PUERTO" 2>/dev/null; }
MARCA="$DIR/publicada"
S="$(serve_estado)" || S="?"
if [ "$S" = $'si\tsi\tno' ] && [ -f "$MARCA" ]; then
  # What this installation published and its trap could not remove; the port is free, so it is safe to take it back.
  tailscale serve --http="$PUERTO" off >/dev/null 2>&1 || { decir "NO SE PUBLICA NADA: no pude quitar la regla residual del puerto $PUERTO." >&2; exit 1; }
  rm -f "$MARCA"
  S="$(serve_estado)" || S="?"
fi
if [ "$S" != $'no\t-\tno' ]; then
  decir "NO SE PUBLICA NADA: el puerto $PUERTO ya está publicado, o no pude comprobarlo, y la regla no consta como de esta instalación." >&2
  exit 1
fi

# The trap only removes what this run published: PUBLICAR is raised right before publishing.
NODO=""
DESPUBLICADO=0
PUBLICAR=0
despublicar() {
  [ "$DESPUBLICADO" -eq 1 ] && return 0
  DESPUBLICADO=1
  [ "$PUBLICAR" -eq 1 ] || return 0
  # The board port is one per Mac: a listener that is not our receiver is another installation's, and so is its Serve rule.
  if [ -n "$(quien)" ] && [ "$(quien)" != "$NODO" ]; then
    decir "el puerto $PUERTO lo tiene otro receptor: no se toca su regla de serve."
    return 0
  fi
  # Only a rule that still sends the port to this receiver (no Funnel) is ours to remove.
  if [ "$(serve_estado)" != $'si\tsi\tno' ]; then
    decir "la regla de serve del puerto $PUERTO ya no apunta a esta puerta: no se toca."
    return 0
  fi
  if tailscale serve --http="$PUERTO" off >/dev/null 2>&1; then
    rm -f "$MARCA"
    decir "regla de serve quitada (puerto $PUERTO)."
  else
    decir "⚠ NO se pudo quitar la regla de serve del puerto $PUERTO: sh ops/tablero.sh estado" >&2
  fi
}
terminar() {
  if [ -n "$NODO" ]; then
    kill -TERM "$NODO" 2>/dev/null
    wait "$NODO" 2>/dev/null
  fi
  despublicar
  exit 0
}
trap despublicar EXIT
trap terminar INT TERM

SHA="$(git rev-parse --short HEAD 2>/dev/null || echo '?')"
mkdir -p "$DIR" && chmod 700 "$DIR"
( umask 077 && printf '%s\n' "$SHA" > "$DIR/corriendo" )
decir "arranca el receptor (código $SHA) en 127.0.0.1:$PUERTO."

# 3 · el receptor, y ESPERAR a que el listener sea el suyo.
node "$RAIZ/scripts/onboarding-formulario.mjs" --tablero --puerto "$PUERTO" --db "$DB" \
  --sesiones "$DIR/sesiones.json" --enrolar "$DIR/enrolar" \
  --tailnet-host "$NOMBRE" --tailnet-usuario "$CUENTA" \
  ${COBERTURA[@]+"${COBERTURA[@]}"} &
NODO=$!
LISTO=0
for _ in $(seq 1 150); do
  kill -0 "$NODO" 2>/dev/null || break
  if [ "$(quien)" = "$NODO" ]; then LISTO=1; break; fi
  sleep 0.1
done
if [ "$LISTO" -ne 1 ]; then
  decir "el receptor NO escuchó en 127.0.0.1:$PUERTO: no se publica nada." >&2
  kill -TERM "$NODO" 2>/dev/null
  wait "$NODO" 2>/dev/null
  exit 1
fi

# … recién ahora, publicar: SÓLO a la tailnet, SÓLO hacia 127.0.0.1, por HTTP.
( umask 077 && printf '%s\n' "$PUERTO" > "$MARCA" )
PUBLICAR=1
if ! tailscale serve --bg --http="$PUERTO" "http://127.0.0.1:$PUERTO" >/dev/null 2>&1; then
  decir "serve NO publicó el puerto $PUERTO: se apaga el receptor." >&2
  kill -TERM "$NODO" 2>/dev/null
  wait "$NODO" 2>/dev/null
  exit 1
fi
decir "publicado en la tailnet (serve --http, puerto $PUERTO → 127.0.0.1)."

# D-F: que el sistema no duerma mientras el receptor viva (sólo con corriente).
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -s -w "$NODO" &
else
  decir "sin caffeinate (¿no es una Mac?): el sistema puede dormir y nadie contestará."
fi

wait "$NODO"
RC=$?
decir "el receptor terminó (exit $RC)."
exit "$RC"
