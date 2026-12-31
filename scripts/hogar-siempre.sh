#!/bin/bash
# P2: sólo este envoltorio publica; el trap retira incluso si cae el receptor.
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$RAIZ" || exit 2
BASE="${FC_RAIZ:-$RAIZ}"
DIR="${FC_HOGAR_DIR:-$BASE/data/hogar}"
PUERTO="$(node scripts/instalacion.mjs campo puertoHogar --raiz "$BASE")" || exit 1
# A failed probe is not an empty port: lsof(8) exits 1 both when nobody listens and when it could not search, so only exit 1 with no
# output at all is «nobody»; any text besides process numbers is a diagnostic and means «could not ask».
escuchan() { local o rc; o="$(lsof -nP -tiTCP:"$PUERTO" -sTCP:LISTEN 2>&1)"; rc=$?; { [ "$rc" = 0 ] || { [ "$rc" = 1 ] && [ -z "$o" ]; }; } || return 1; ! printf '%s\n' "$o" | grep -qv '^[0-9]*$' || return 1; printf '%s' "$o"; }
# A partial answer (exit 1 with a process number, or a diagnostic) names nobody: only a clean answer counts as the listener.
quien() { escuchan || true; }
node scripts/hogar.mjs comprobar --dir "$DIR" --datos "$BASE/data" >/dev/null || exit 1
DATOS="$(tailscale status --json 2>/dev/null | node scripts/tablero-telefono.mjs tailnet)" || exit 1
NOMBRE="${DATOS%%$'\t'*}"
LIBRE="$(escuchan)" || { echo 'hogar: no pude comprobar si el puerto está libre; no se publica'; exit 1; }
[ -z "$LIBRE" ] || { echo 'hogar: puerto ocupado; no se publica'; exit 1; }
serve_estado() { tailscale serve status --json 2>/dev/null | node scripts/tablero-telefono.mjs serve --puerto "$PUERTO"; }
S="$(serve_estado)" || exit 1
# Con el puerto libre, una regla sólo hacia el puerto propio en 127.0.0.1 y sin Funnel es la que este envoltorio
# publica y su trap no pudo retirar al detenerse. Negarse a arrancar por ella deja la puerta apagada
# para siempre; se retira, se comprueba y se vuelve a publicar como siempre.
if [ "$S" = $'si\tsi\tno' ]; then
  tailscale serve --http="$PUERTO" off >/dev/null 2>&1 || { echo 'hogar: alarma al retirar la regla residual'; exit 1; }
  S="$(serve_estado)" || exit 1
  [ "$S" != $'no\t-\tno' ] || echo 'hogar: regla residual retirada'
fi
# Cualquier otra regla de Serve que ya existía al arrancar no se pisa ni se retira.
[ "$S" = $'no\t-\tno' ] || { echo 'hogar: publicación previa o canal inseguro'; exit 1; }
NODO=""; CAFF=""; PUBLICAR=0
limpiar() {
  if [ "$PUBLICAR" = 1 ]; then
    # Only a rule that still sends the port to this receiver is ours to remove, and not once another process has taken the port: a
    # listener that is not our (already gone) receiver is somebody else's, and so is the rule in front of it.
    if [ "$(serve_estado)" = $'si\tsi\tno' ] && L="$(escuchan)" && { [ -z "$L" ] || [ "$L" = "$NODO" ]; }; then
      tailscale serve --http="$PUERTO" off >/dev/null 2>&1 || echo 'hogar: alarma al retirar Serve'
    else
      echo 'hogar: la regla de Serve no es de esta puerta (otro destino u otro proceso en el puerto); no se retira'
    fi
  fi
  [ -z "$CAFF" ] || kill "$CAFF" 2>/dev/null || true
}
terminar() {
  [ -z "$NODO" ] || kill -TERM "$NODO" 2>/dev/null
  [ -z "$NODO" ] || wait "$NODO" 2>/dev/null
  exit 0
}
trap limpiar EXIT
trap terminar TERM INT
node "$RAIZ/scripts/onboarding-formulario.mjs" --hogar --tailnet-host "$NOMBRE" \
  --hogar-dir "$DIR" --raiz "$BASE" &
NODO=$!
LISTO=0
for _ in $(seq 1 150); do
  kill -0 "$NODO" 2>/dev/null || break
  if [ "$(quien)" = "$NODO" ]; then LISTO=1; break; fi
  sleep .1
done
if [ "$LISTO" != 1 ]; then
  kill -TERM "$NODO" 2>/dev/null; wait "$NODO" 2>/dev/null; exit 1
fi
PUBLICAR=1
if ! tailscale serve --bg --http="$PUERTO" "http://127.0.0.1:$PUERTO" >/dev/null 2>&1; then
  kill -TERM "$NODO" 2>/dev/null; wait "$NODO" 2>/dev/null; exit 1
fi
caffeinate -s -w "$NODO" &
CAFF=$!
wait "$NODO"; RC=$?
exit "$RC"
