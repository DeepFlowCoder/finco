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
#       listener sea SUYO; recién entonces publica con `tailscale serve --http` en primer plano (sin
#       --bg) hacia 127.0.0.1. Jamás antes: una regla sin nadie detrás es una puerta que otro puede tomar.
#   4 · the access is bound to the one `tailscale serve` process this run started, which Serve closes when the process ends: a stop,
#       a crash or an unlock that makes the receiver exit ends this run and with it the access. Nothing is removed by port, so a rule
#       somebody else made (or one left from an older version, which blocks the start until removed by hand with
#       `tailscale serve --http=<port> off`) is never touched.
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
# A failed probe is not an empty port: lsof(8) exits 1 both when nobody listens and when it could not search, so only exit 1 with no
# output at all is «nobody»; any text besides process numbers is a diagnostic and means «could not ask».
escuchan() { local o rc; o="$(lsof -nP -tiTCP:"$PUERTO" -sTCP:LISTEN 2>&1)"; rc=$?; { [ "$rc" = 0 ] || { [ "$rc" = 1 ] && [ -z "$o" ]; }; } || return 1; ! printf '%s\n' "$o" | grep -qv '^[0-9]*$' || return 1; printf '%s' "$o"; }
# A partial answer (exit 1 with a process number, or a diagnostic) names nobody: only a clean answer counts as the listener.
quien() { escuchan || true; }

# 1 · la tailnet: nombre de la Mac y cuenta del capitán, o nada.
if ! DATOS="$(tailscale status --json 2>/dev/null | node scripts/tablero-telefono.mjs tailnet)"; then
  decir "NO SE PUBLICA NADA: tailscale no dio el nombre de la máquina y la cuenta (¿encendido, con MagicDNS?)." >&2
  exit 1
fi
NOMBRE="${DATOS%%$'\t'*}"
CUENTA="${DATOS#*$'\t'}"

# 2 · el puerto reservado, libre.
if ! LIBRE="$(escuchan)"; then
  decir "NO SE PUBLICA NADA: no pude comprobar si el puerto $PUERTO está libre." >&2
  exit 1
fi
if [ -n "$LIBRE" ]; then
  decir "NO SE PUBLICA NADA: el puerto $PUERTO lo tiene OTRO proceso (PID $LIBRE)." >&2
  exit 1
fi

# The board port is one per Mac, and a Serve rule says nothing about which installation made it. This run therefore takes the port only when
# no rule names it, and closes only the access session it started itself: a rule that was already there, or whose owner cannot be told,
# is kept and reported, never overwritten or removed.
serve_estado() { tailscale serve status --json 2>/dev/null | node scripts/tablero-telefono.mjs serve --puerto "$PUERTO" 2>/dev/null; }
S="$(serve_estado)" || S="?"
if [ "$S" != $'no\t-\tno' ]; then
  decir "NO SE PUBLICA NADA: el puerto $PUERTO ya está publicado, o no pude comprobarlo, y no consta de quién es la regla: se conserva. Si es de este tablero, quítala con: tailscale serve --http=$PUERTO off" >&2
  exit 1
fi

NODO=""
SERVE=""
# The access lives only as long as one `tailscale serve` process this run started WITHOUT --bg: Serve ends a foreground session's access
# when its process ends, so closing it is terminating that child, and nothing is ever removed by port. A rule somebody else made, a
# leftover or a replacement is never this run's child and is never touched.
cerrar_acceso() {
  [ -n "$SERVE" ] || return 0
  kill -TERM "$SERVE" 2>/dev/null
  wait "$SERVE" 2>/dev/null
  SERVE=""
  decir "acceso de serve de esta sesión cerrado (puerto $PUERTO)."
}
terminar() {
  cerrar_acceso
  if [ -n "$NODO" ]; then
    kill -TERM "$NODO" 2>/dev/null
    wait "$NODO" 2>/dev/null
  fi
  exit 0
}
trap cerrar_acceso EXIT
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

# … recién ahora, publicar: SÓLO a la tailnet, SÓLO hacia 127.0.0.1, por HTTP, en una sesión en primer plano (sin --bg) que este guion
# puede terminar.
tailscale serve --http="$PUERTO" "http://127.0.0.1:$PUERTO" >/dev/null 2>&1 &
SERVE=$!
VISTO=0
for _ in $(seq 1 100); do
  kill -0 "$SERVE" 2>/dev/null || break
  if [ "$(serve_estado)" = $'si\tsi\tno' ]; then VISTO=1; break; fi
  sleep 0.1
done
if [ "$VISTO" -ne 1 ]; then
  decir "serve NO publicó el puerto $PUERTO: se apaga el receptor." >&2
  cerrar_acceso
  kill -TERM "$NODO" 2>/dev/null
  wait "$NODO" 2>/dev/null
  exit 1
fi
decir "publicado en la tailnet (serve --http, puerto $PUERTO → 127.0.0.1, sesión en primer plano)."

# D-F: que el sistema no duerma mientras el receptor viva (sólo con corriente).
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -s -w "$NODO" &
else
  decir "sin caffeinate (¿no es una Mac?): el sistema puede dormir y nadie contestará."
fi

# Poll, not `wait -n` (the Mac's bash 3.2 has none): the run ends when the receiver ends (a stop, a crash or a deliberate exit on unlock)
# or when its own access session ends, so launchd starts it again from a state it can account for.
while kill -0 "$NODO" 2>/dev/null && kill -0 "$SERVE" 2>/dev/null; do sleep 1; done
if kill -0 "$NODO" 2>/dev/null; then
  decir "la sesión de serve terminó: se apaga el receptor." >&2
  kill -TERM "$NODO" 2>/dev/null
fi
wait "$NODO"
RC=$?
decir "el receptor terminó (exit $RC)."
exit "$RC"
