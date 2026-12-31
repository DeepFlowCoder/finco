#!/bin/bash
# P2. Sólo el capitán ejecuta esto en su Mac. ACL/invitaciones son manuales.
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$RAIZ" || exit 2
BASE="${FC_RAIZ:-$RAIZ}"
DIR="${FC_HOGAR_DIR:-$BASE/data/hogar}"
LOG="${FC_HOGAR_LOG:-$RAIZ/_audit/hogar.log}"
AGENTES="${FC_LAUNCHAGENTS:-$HOME/Library/LaunchAgents}"
# This installation's door port and launchd label come from the row it owns in the Mac's list (scripts/lib/instalaciones-hogar.mjs);
# without an entry that is row 1 (only while no listed folder owns row 1): 8094 and com.finanzas-control.hogar, as always.
campo() { node scripts/instalacion.mjs campo "$1" --raiz "$BASE"; }
DOMINIO="gui/$(id -u)"
# Only the operations that touch the door, launchd or Serve need the row. Sessions and revocation read this installation's own
# folder, so a damaged list never leaves a running door without a way to revoke a phone.
resolver() {
  PUERTO="$(campo puertoHogar)" || { echo 'hogar: la lista de instalaciones de esta Mac no es legible; no se hace nada'; exit 1; }
  ETIQUETA="$(campo etiqueta-hogar)" || exit 1
  PLIST="$AGENTES/$ETIQUETA.plist"
}
# lsof(8) exits 1 both when nobody listens and when the search failed (it then prints a diagnostic), so a probe that did not answer
# cleanly prints «?»: an occupied port that no check may read as closed or free.
quien() { local o rc; o="$(lsof -nP -tiTCP:"$PUERTO" -sTCP:LISTEN 2>&1)"; rc=$?; if { [ "$rc" = 0 ] || { [ "$rc" = 1 ] && [ -z "$o" ]; }; } && ! printf '%s\n' "$o" | grep -qv '^[0-9]*$'; then printf '%s' "$o"; else printf '?'; fi; }
# A failed probe is not an empty port: lsof(8) exits 1 both when nobody listens and when it could not search, so only exit 1 with no
# output at all is «nobody»; any text besides process numbers is a diagnostic and means «could not ask».
escuchan() { local o rc; o="$(lsof -nP -tiTCP:"$PUERTO" -sTCP:LISTEN 2>&1)"; rc=$?; { [ "$rc" = 0 ] || { [ "$rc" = 1 ] && [ -z "$o" ]; }; } || return 1; ! printf '%s\n' "$o" | grep -qv '^[0-9]*$' || return 1; printf '%s' "$o"; }
nadie_escucha() { local L; L="$(escuchan)" && [ -z "$L" ]; }
# The working folder of a process, from lsof on the Mac and /proc where there is one.
cwd_de() { lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 | grep . || readlink "/proc/$1/cwd" 2>/dev/null; }
# A port is not ownership: the other household's receiver also says --hogar. A process is this door's only when it runs from THIS checkout's
# folder, its executable is node, and its command is node (or that executable) followed by this checkout's script and --hogar.
nuestros() {
  local p cmd exe
  for p in $(quien); do
    [ "$(cwd_de "$p")" = "$RAIZ" ] || continue
    exe="$(readlink "/proc/$p/exe" 2>/dev/null || ps -o comm= -p "$p" 2>/dev/null)" || continue
    [ "${exe##*/}" = node ] || continue
    cmd="$(ps -ww -o command= -p "$p" 2>/dev/null)" || continue
    case "$cmd" in
      "node $RAIZ/scripts/onboarding-formulario.mjs --hogar "*|"$exe $RAIZ/scripts/onboarding-formulario.mjs --hogar "*) echo "$p" ;;
    esac
  done
}
# El programa que escucha en el puerto, por su nombre (jamás se mata): sin nombre legible, lo dice.
# El nombre es el del ejecutable: en Linux `comm` es el del hilo principal, que Node renombra
# (node-MainThread), así que ahí se lee /proc/<pid>/exe; en la Mac no hay /proc y `comm` ya es la ruta.
programa_ocupante() {
  local p n
  p="$(quien | head -n 1)"
  n="$([ -n "$p" ] && { readlink "/proc/$p/exe" 2>/dev/null || ps -o comm= -p "$p" 2>/dev/null; } | sed 's#.*/##')"
  if [ -n "$n" ]; then echo "$n (proceso $p)"; else echo 'otro programa que no pude nombrar'; fi
}
cargado() { launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; }
serve_estado() {
  local j
  j="$(tailscale serve status --json 2>/dev/null)" || { printf '?\t-\t?\n'; return; }
  printf '%s' "$j" | node scripts/tablero-telefono.mjs serve --puerto "$PUERTO"
}
apagar() {
  local i fallo=0 p Q
  if cargado; then launchctl bootout "$DOMINIO/$ETIQUETA" >/dev/null 2>&1 || fallo=1; fi
  p="$(nuestros)"
  [ -z "$p" ] || kill -TERM $p 2>/dev/null
  for i in $(seq 1 100); do [ -z "$(nuestros)" ] && break; sleep .1; done
  Q="$(quien)"
  if [ "$Q" = "?" ]; then echo 'hogar: no pude comprobar quién escucha; no se señala ni se retira nada'; fallo=1
  elif [ -n "$Q" ]; then echo 'hogar: alguien sigue escuchando; no se mata un proceso ajeno'; fallo=1; fi
  if [ "$(serve_estado | cut -f1)" = si ]; then
    # The rule is this door's only when Serve sends the port to this Mac's own receiver port, without Funnel, and nobody else listens.
    if [ -z "$Q" ] && [ "$(serve_estado)" = $'si\tsi\tno' ] && nadie_escucha; then
      echo 'hogar: regla residual; se retira y se declara alarma'
      tailscale serve --http="$PUERTO" off >/dev/null 2>&1 || true
    else
      echo 'hogar: Serve publica este puerto hacia otro destino o escucha otro proceso; la regla no es de esta puerta y no se retira'
    fi
    fallo=1
  fi
  [ "$(serve_estado | cut -f1)" = no ] || fallo=1
  [ "$fallo" = 0 ] && echo 'hogar: apagado comprobado; sin listener ni publicación'
  return "$fallo"
}
case "${1:-}" in instalar|enrolar|estado|apagar|desinstalar) resolver ;; esac
case "${1:-}" in
  instalar)
    [ "$#" = 1 ] || exit 2
    # Before unloading anything: a probe that did not answer cleanly leaves the service loaded and says nothing about who listens.
    [ "$(quien)" != "?" ] || { echo "hogar: no pude comprobar quién escucha en el puerto $PUERTO; no se descarga ni se instala"; exit 1; }
    # Cada negativa se dice en palabras: «Aparatos» muestra estas líneas tal cual a quien no usa la terminal.
    ERR="$(node scripts/hogar.mjs comprobar --dir "$DIR" --datos "$BASE/data" 2>&1 >/dev/null)" || {
      case "$ERR" in
        *hogar-sin-version-aprobada*|*hogar-version-difiere*) echo 'hogar: la versión instalada no está aprobada o esta carpeta cambió; no se instala' ;;
        *) echo 'hogar: la lista de personas del hogar falta o no es legible; no se instala' ;;
      esac
      exit 1
    }
    # Tailscale se comprueba ANTES de tocar launchd: descargar la puerta y negarse después la dejaba apagada,
    # y launchd ya no la reintenta cuando Tailscale vuelve.
    tailscale status --json 2>/dev/null | node scripts/tablero-telefono.mjs tailnet >/dev/null 2>&1 \
      || { echo 'hogar: Tailscale no está conectado en esta Mac: ábrelo y conéctalo'; exit 1; }
    if cargado; then
      [ -n "$(nuestros)" ] && [ "$(serve_estado)" = $'si\tsi\tno' ] && { echo 'hogar: ya instalado'; exit 0; }
      [ -z "$(nuestros)" ] || { echo 'hogar: cargado pero sin servicio sano; revisa estado y apaga antes de instalar'; exit 1; }
      # Only a port checked as free may be read as «no receiver»: a listener that cannot be identified keeps the service loaded.
      nadie_escucha || { echo "hogar: cargado y el puerto $PUERTO lo tiene un proceso que no pude identificar como esta puerta; no se descarga ni se instala"; exit 1; }
      # Cargado sin receptor: launchd no la relanza (salió con éxito) o no logra arrancarla. Es el paso
      # que «Aparatos» nombra para encenderla, así que la descarga aquí y sigue con los guards de siempre.
      echo 'hogar: cargado sin receptor; se descarga para volver a instalar'
      launchctl bootout "$DOMINIO/$ETIQUETA" >/dev/null 2>&1
      for _ in $(seq 1 100); do cargado || break; sleep .1; done
      ! cargado || { echo 'hogar: no se pudo descargar; no se instala'; exit 1; }
    fi
    [ -z "$(quien)" ] || { echo "hogar: el puerto $PUERTO lo ocupa $(programa_ocupante); no se instala ni se cierra por ti"; exit 1; }
    # Con el puerto libre, la regla propia (sólo hacia el puerto propio en 127.0.0.1, sin Funnel) la retira el envoltorio al arrancar.
    case "$(serve_estado)" in
      $'no\t-\tno'|$'si\tsi\tno') ;;
      $'?'*) echo 'hogar: no pude leer las reglas de Serve de Tailscale; no se instala'; exit 1 ;;
      *) echo 'hogar: Serve ya tiene una regla ajena a finco (u otro puerto o con Funnel); no se pisa y no se instala'; exit 1 ;;
    esac
    for c in node tailscale caffeinate lsof; do command -v "$c" >/dev/null || exit 1; done
    mkdir -p "$AGENTES" "$(dirname "$LOG")"
    # Captura los binarios efectivos, incluidos stubs, sin depender del shell de launchd.
    PATH_SERVICIO="$PATH"
    node scripts/hogar.mjs plist --dir "$DIR" --datos "$BASE/data" --raiz "$RAIZ" --registro "$LOG" --path "$PATH_SERVICIO" > "$PLIST.tmp" || exit 1
    mv "$PLIST.tmp" "$PLIST"
    launchctl bootstrap "$DOMINIO" "$PLIST" || exit 1
    LISTO=0
    for _ in $(seq 1 200); do
      if [ -n "$(nuestros)" ] && [ "$(serve_estado)" = $'si\tsi\tno' ]; then LISTO=1; break; fi
      sleep .1
    done
    if [ "$LISTO" != 1 ]; then apagar; echo 'hogar: no arrancó; revisa el registro'; exit 1; fi
    echo 'hogar: instalado; corriente y sesión iniciada mantienen la disponibilidad'
    ;;
  enrolar)
    [ "$#" = 2 ] || exit 2
    [ -n "$(nuestros)" ] || { echo 'hogar: instala primero'; exit 1; }
    node scripts/hogar.mjs enrolar "$2" --dir "$DIR"
    ;;
  sesiones|revocar|persona|rol|retirar-persona)
    node scripts/hogar.mjs "$@" --dir "$DIR"
    ;;
  estado)
    [ "$#" = 1 ] || exit 2
    ALARMA=0
    if cargado; then echo 'launchd: cargado'; else echo 'launchd: no cargado'; fi
    if [ -n "$(nuestros)" ]; then
      echo 'receptor: encendido'
      [ "$(serve_estado)" = $'si\tsi\tno' ] || ALARMA=1
    elif [ "$(quien)" = "?" ]; then echo 'receptor: no pude comprobar el puerto'; ALARMA=1
    elif [ -n "$(quien)" ]; then echo 'receptor: puerto ajeno'; ALARMA=1
    else
      echo 'receptor: apagado'
      [ "$(serve_estado)" = $'no\t-\tno' ] || ALARMA=1
    fi
    node scripts/hogar.mjs comprobar --dir "$DIR" --datos "$BASE/data" || ALARMA=1
    node scripts/hogar.mjs sesiones --dir "$DIR" || ALARMA=1
    exit "$ALARMA"
    ;;
  apagar) [ "$#" = 1 ] || exit 2; apagar ;;
  desinstalar)
    [ "$#" = 1 ] || exit 2
    apagar || exit 1
    node scripts/hogar.mjs revocar todo --dir "$DIR" || exit 1
    rm -f "$PLIST" "$DIR"/*/enrolar
    [ ! -e "$PLIST" ] || exit 1
    echo 'hogar: desinstalado y sesiones revocadas; datos conservados'
    ;;
  *) echo 'uso: sh ops/hogar.sh instalar|enrolar <persona>|sesiones|revocar <n|todo>|estado|apagar|desinstalar'; exit 2 ;;
esac
