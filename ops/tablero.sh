#!/usr/bin/env bash
# ops/tablero.sh — el TABLERO del hogar en TU teléfono, siempre (SPEC-tablero§14-J).
#
#   sh ops/tablero.sh instalar      una vez: launchd la levanta y la publica
#   sh ops/tablero.sh enrolar       abre 2 min para enrolar TU teléfono
#   sh ops/tablero.sh estado        ¿encendida? ¿publicada? ¿algo raro?
#   sh ops/tablero.sh sesiones      los teléfonos enrolados
#   sh ops/tablero.sh revocar <n>   corta una sesión (o: revocar todo)
#   sh ops/tablero.sh reiniciar     tras un git pull
#   sh ops/tablero.sh apagar        la apaga y despublica, COMPROBADO
#   sh ops/tablero.sh desinstalar   apagar + quitar de launchd + revocar
#
# ═══ QUÉ HACE Y QUÉ NO ══════════════════════════════════════════════════════════════════
#
# La puerta permanente es el receptor único (`onboarding-formulario.mjs --tablero`) en 127.0.0.1,
# lanzado por launchd a través de `scripts/tablero-siempre.sh`, que es QUIEN publica la regla de
# `tailscale serve` (y la quita en su trap). Este guion NO publica nada: instala el LaunchAgent,
# mira, enrola, revoca y apaga. Los guards que sostiene —el resto vive en `pagos-app.mjs`,
# `sesiones-disco.mjs` y el envoltorio—:
#   · JAMÁS Funnel, JAMÁS 0.0.0.0, jamás HTTPS, una herramienta de anotación externa ni compartir el nodo: un test de sintaxis lo
#     fija sobre el CÓDIGO de este guion (esta cabecera NOMBRA lo prohibido para explicarlo).
#   · `tailscale` se invoca en DOS formas y ninguna publica: `status --json` y `serve status --json`. Una regla de serve que
#     quede en el puerto compartido no se quita desde aquí: no consta de qué instalación es, así que se conserva y se avisa.
#   · el puerto 8095 es RESERVADO para esta puerta: ningún otro guion de ops/ lo usa (test).
#   · `estado` ALARMA (sale ≠ 0) ante una regla de serve COLGANTE (sin nadie detrás), una regla que
#     no apunta a 127.0.0.1, el puerto en manos de OTRO proceso, o CUALQUIER entrada con Funnel.
#   · `apagar` checks that nobody listens and that Serve no longer names the port; a rule still there is kept and reported (the
#     installation that made it cannot be told from Serve), and `apagar` exits non-zero.
#   · `enrolar` imprime el código ACÁ (D-I), nunca en una URL ni en argv; vale 2 min y una vez.
#   · ninguna salida lleva una cifra: fechas, nombres de dispositivo, conteos y sí/no.
#
# LO QUE HACÉS VOS FUERA DEL REPO (§14-J-5) está en `ops/README.md`: la ACL del teléfono y quitar
# el atributo `funnel` de tu policy file, en la consola de Tailscale. Ningún guion toca eso.
#
# FC_DB, FC_RAIZ, FC_TABLERO_DIR, FC_TABLERO_LOG, FC_LAUNCHAGENTS y PUERTO_TABLERO existen SÓLO para
# probar este guion contra un descarte (con un `launchctl` y un `tailscale` de descarte primero en
# el PATH). El capitán no pasa nada más que el subcomando.
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$RAIZ" || exit 3
# The label comes from this checkout's row, the same root `tablero-telefono.mjs plist --raiz` names in the plist it writes, so the file,
# the label inside it and the program it runs belong to one installation. Only the operations that act on the Mac's services need it:
# sessions, revoking and enrolling use this installation's own files and keep working while the list cannot be read.
resolver() { ETIQUETA="$(node scripts/instalacion.mjs campo etiqueta-tablero --raiz "$RAIZ")" || { echo "tablero: la lista de instalaciones de esta Mac no es legible; no se hace nada" >&2; exit 3; }; PLIST="$AGENTES/$ETIQUETA.plist"; }
DOMINIO="gui/$(id -u)"
AGENTES="${FC_LAUNCHAGENTS:-$HOME/Library/LaunchAgents}"
DIR="${FC_TABLERO_DIR:-data/tablero}"
LOG="${FC_TABLERO_LOG:-_audit/tablero.log}"
PUERTO="${PUERTO_TABLERO:-8095}"
CLI="scripts/tablero-telefono.mjs"

# Sólo el LISTENER: una conexión del navegador al mismo puerto no es el proceso que buscamos.
# lsof(8) exits 1 both when nobody listens and when the search failed (it then prints a diagnostic), so a probe that did not answer
# cleanly prints «?»: an occupied port that no check may read as closed or free.
quien() { local o rc; o="$(lsof -nP -tiTCP:"$PUERTO" -sTCP:LISTEN 2>&1)"; rc=$?; if { [ "$rc" = 0 ] || { [ "$rc" = 1 ] && [ -z "$o" ]; }; } && ! printf '%s\n' "$o" | grep -qv '^[0-9]*$'; then printf '%s' "$o"; else printf '?'; fi; }

# The working folder of a process, from lsof on the Mac and /proc where there is one.
cwd_de() { lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 | grep . || readlink "/proc/$1/cwd" 2>/dev/null; }

# The PIDs of the listener that are THIS door. A port is not ownership, and the port is one per Mac: another household's receiver also
# says --tablero. A process is ours only when it runs from THIS checkout's folder, its executable is node, and its command is node (or that
# executable) followed by this checkout's script and --tablero: the absolute script the wrapper launches now, or the relative one the
# previous version launched.
nuestros() {
  local pid cmd exe
  for pid in $(quien); do
    [ "$(cwd_de "$pid")" = "$RAIZ" ] || continue
    exe="$(readlink "/proc/$pid/exe" 2>/dev/null || ps -o comm= -p "$pid" 2>/dev/null)" || continue
    [ "${exe##*/}" = node ] || continue
    cmd="$(ps -ww -o command= -p "$pid" 2>/dev/null)" || continue
    case "$cmd" in
      "node $RAIZ/scripts/onboarding-formulario.mjs --tablero "*|"$exe $RAIZ/scripts/onboarding-formulario.mjs --tablero "*|"node scripts/onboarding-formulario.mjs --tablero "*|"$exe scripts/onboarding-formulario.mjs --tablero "*) echo "$pid" ;;
    esac
  done
}

cargado() { launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; }

# Lo que serve dice del puerto: `publicado<TAB>local<TAB>funnel` (si|no|? · si|no|- · si|no|?).
# «No se pudo preguntar» es `?`, y eso NO es `no`.
serve_estado() {
  local j
  if ! j="$(tailscale serve status --json 2>/dev/null)"; then printf '?\t-\t?\n'; return 0; fi
  printf '%s' "$j" | node "$CLI" serve --puerto "$PUERTO" 2>/dev/null || printf '?\t-\t?\n'
}
publicado() { serve_estado | cut -f1; }

# El nombre de la Mac y tu cuenta: `NOMBRE<TAB>CUENTA`, o falla sin imprimir nada.
tailnet() { tailscale status --json 2>/dev/null | node "$CLI" tailnet; }

# Espera hasta <n> décimas a que la puerta esté ENCENDIDA (listener nuestro) Y PUBLICADA.
esperar_arriba() {
  local i
  for i in $(seq 1 "$1"); do
    if [ -n "$(nuestros)" ] && [ "$(publicado)" = si ]; then return 0; fi
    sleep 0.1
  done
  return 1
}

# Apagar COMPROBADO. Idempotente. 0 = nadie escucha y serve no nombra el puerto.
apagar() {
  local i fallo=0 p
  if cargado; then
    launchctl bootout "$DOMINIO/$ETIQUETA" >/dev/null 2>&1 || echo "bootout FALLÓ (mira launchctl print $DOMINIO/$ETIQUETA)." >&2
  fi
  for i in $(seq 1 100); do [ -z "$(nuestros)" ] && break; sleep 0.1; done
  p="$(nuestros)"
  if [ -n "$p" ]; then
    # Corre sin launchd (a mano): es nuestra por su línea de comando, así que se apaga igual.
    kill -TERM $p 2>/dev/null
    for i in $(seq 1 50); do [ -z "$(nuestros)" ] && break; sleep 0.1; done
  fi
  if [ -n "$(nuestros)" ]; then
    echo "NO SE APAGÓ: el puerto $PUERTO sigue escuchando (PID $(quien))." >&2
    fallo=1
  elif [ "$(quien)" = "?" ]; then
    echo "NO COMPROBADO: no pude preguntar quién escucha en el puerto $PUERTO; no se señala nada." >&2
    fallo=1
  elif [ -n "$(quien)" ]; then
    echo "OCUPADO POR OTRO: el puerto $PUERTO (PID $(quien)) no es esta puerta; no lo toco." >&2
    fallo=1
  fi
  case "$(publicado)" in
    no) ;;
    si)
      fallo=1
      # A Serve rule does not say which installation published it, and the port is one per Mac: the wrapper's own trap removes what it
      # published when launchd stops it, so one that is still here is kept and reported, never removed from this script.
      echo "⚠ el puerto $PUERTO sigue publicado y no consta de quién es la regla; no la toco. Si es de este tablero: tailscale serve --http=$PUERTO off" >&2
      ;;
    *) echo "NO SE PUDO COMPROBAR la tailnet: serve status no contestó." >&2; fallo=1 ;;
  esac
  [ "$fallo" -eq 0 ] && echo "APAGADA: puerto $PUERTO cerrado y fuera de la tailnet."
  return "$fallo"
}

# El PATH que launchd le dará al envoltorio: las carpetas de node, tailscale, caffeinate, lsof y git
# tal como las ve ESTA terminal al instalar (launchd no hereda el PATH del shell), y las del sistema.
path_launchd() {
  local c d out=""
  for c in node caffeinate lsof git tailscale; do
    d="$(command -v "$c" 2>/dev/null)" || continue
    d="$(dirname "$d")"
    case ":$out:" in *":$d:"*) ;; *) out="${out:+$out:}$d" ;; esac
  done
  for d in /usr/bin /bin /usr/sbin /sbin; do
    case ":$out:" in *":$d:"*) ;; *) out="${out:+$out:}$d" ;; esac
  done
  printf '%s' "$out"
}

case "${1:-}" in instalar|estado|reiniciar|apagar|desinstalar) resolver ;; esac
case "${1:-}" in
  instalar)
    if cargado; then
      echo "ya está instalada ($DOMINIO/$ETIQUETA)."
      echo "mírala con: sh ops/tablero.sh estado"
      exit 0
    fi
    # PRE-VUELO, fail-closed: si algo falta, no queda ni plist ni regla.
    if ! command -v node >/dev/null 2>&1; then echo "falta node en el PATH." >&2; exit 1; fi
    if ! DATOS="$(tailnet)"; then
      echo "NO SE INSTALA: tailscale no dio el nombre" >&2
      echo "de la máquina y tu cuenta (¿encendido," >&2
      echo "con MagicDNS?). Mira: tailscale status" >&2
      exit 1
    fi
    NOMBRE="${DATOS%%$'\t'*}"
    if [ "$(quien)" = "?" ]; then
      echo "NO SE INSTALA: no pude comprobar quién escucha en el puerto $PUERTO." >&2
      exit 1
    fi
    if [ -n "$(quien)" ]; then
      echo "NO SE INSTALA: el puerto $PUERTO lo tiene OTRO proceso (PID $(quien))." >&2
      echo "  mira quién es con: ps -o command= -p $(quien)" >&2
      exit 1
    fi
    # Only here does the household get resolved: `estado`, `apagar` and the rest must work while a move is pending.
    node scripts/hogar-unidad.mjs recuperar || exit 1
    DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
    if [ ! -r "$DB" ]; then
      echo "NO SE INSTALA: no se puede leer el ledger ($DB)." >&2
      exit 1
    fi
    mkdir -p "$AGENTES" "$(dirname "$LOG")"
    if ! node "$CLI" plist --raiz "$RAIZ" --path "$(path_launchd)" --registro "$LOG" > "$PLIST.tmp"; then
      rm -f "$PLIST.tmp"; echo "no se pudo generar el plist." >&2; exit 1
    fi
    mv "$PLIST.tmp" "$PLIST"
    if ! launchctl bootstrap "$DOMINIO" "$PLIST"; then
      rm -f "$PLIST"
      echo "bootstrap FALLÓ (mira el error de launchd de arriba): no quedó nada instalado." >&2
      exit 1
    fi
    if ! esperar_arriba 200; then
      echo "NO ARRANCÓ: launchd la cargó pero no quedó escuchando y publicada en 20 s." >&2
      echo "  lo que dijo: tail $LOG" >&2
      apagar >/dev/null 2>&1
      rm -f "$PLIST"
      exit 1
    fi
    echo "INSTALADA: launchd la levanta al iniciar sesión"
    echo "y la relanza si se cae."
    echo ""
    echo "EN TU TELÉFONO (app de Tailscale encendida):"
    echo "  http://$NOMBRE:$PUERTO/"
    echo ""
    echo "ahora, para enrolarlo:"
    echo "  sh ops/tablero.sh enrolar"
    ;;

  enrolar)
    if [ -z "$(nuestros)" ]; then
      echo "la puerta NO está encendida: un código no" >&2
      echo "serviría de nada. Primero:" >&2
      echo "  sh ops/tablero.sh instalar" >&2
      exit 1
    fi
    node "$CLI" enrolar --ventana "$DIR/enrolar" --sesiones "$DIR/sesiones.json"
    ;;

  estado)
    ALARMA=0
    if [ -f "$PLIST" ]; then echo "plist: instalado"; else echo "plist: NO instalado"; fi
    if cargado; then echo "launchd: CARGADA"; else echo "launchd: no cargada"; fi
    P="$(quien)"
    ENCENDIDA=0
    if [ "$P" = "?" ]; then
      echo "receptor: NO COMPROBADO (no pude preguntar quién escucha en $PUERTO)"
      ALARMA=1
    elif [ -z "$P" ]; then
      echo "receptor: apagado (nadie escucha en $PUERTO)"
    elif [ -n "$(nuestros)" ]; then
      echo "receptor: ENCENDIDO (puerto $PUERTO, PID $P)"
      ENCENDIDA=1
    else
      echo "⚠ OCUPADO POR OTRO: puerto $PUERTO, PID $P — no es esta puerta"
      ALARMA=1
    fi
    S="$(serve_estado)"
    PUB="$(printf '%s' "$S" | cut -f1)"
    LOC="$(printf '%s' "$S" | cut -f2)"
    FUN="$(printf '%s' "$S" | cut -f3)"
    case "$PUB" in
      si)
        echo "tailnet: PUBLICADA (puerto $PUERTO)"
        if [ "$ENCENDIDA" -ne 1 ] && [ -z "$P" ]; then
          echo "⚠ regla COLGANTE: serve sigue publicando el $PUERTO y la puerta no escucha."
          echo "  finco no puede decir de quién es esa regla, así que ni 'apagar' ni el arranque la quitan."
          echo "  Si es de este tablero, quítala tú con: tailscale serve --http=$PUERTO off"
          ALARMA=1
        fi
        if [ "$LOC" != si ]; then
          echo "⚠ la regla del $PUERTO NO apunta a 127.0.0.1."
          ALARMA=1
        fi
        ;;
      no) echo "tailnet: no publicada" ;;
      *) echo "tailnet: no se pudo preguntar"; ALARMA=1 ;;
    esac
    case "$FUN" in
      no) echo "funnel: ninguna entrada" ;;
      si) echo "⚠ FUNNEL ENCENDIDO en serve: algo de esta Mac está en Internet."; ALARMA=1 ;;
      *) echo "funnel: no se pudo preguntar" ;;
    esac
    if VIVAS="$(node "$CLI" sesiones --sesiones "$DIR/sesiones.json" --conteo 2>/dev/null)"; then
      echo "sesiones vivas: $VIVAS"
    else
      echo "⚠ el archivo de sesiones no se puede leer: sh ops/tablero.sh sesiones"
      ALARMA=1
    fi
    F="$(node "$CLI" fallos --registro "$LOG" --visto "$DIR/visto" 2>/dev/null || printf '?\t?\t?')"
    echo "desde la última mirada: $(printf '%s' "$F" | cut -f1) código(s) errado(s) · $(printf '%s' "$F" | cut -f2) forastero(s) · $(printf '%s' "$F" | cut -f3) de otro dispositivo"
    if [ -f "$DIR/corriendo" ]; then
      CORRE="$(cat "$DIR/corriendo")"
      HEAD_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo '?')"
      if [ "$CORRE" = "$HEAD_SHA" ]; then echo "código: $CORRE (el del checkout)"
      else echo "código: corre $CORRE, el checkout está en $HEAD_SHA → sh ops/tablero.sh reiniciar"; fi
    fi
    if [ -f "$LOG" ]; then
      echo "últimas líneas de $LOG:"
      tail -n 5 "$LOG" | sed 's/^/  /'
    fi
    exit "$ALARMA"
    ;;

  sesiones)
    node "$CLI" sesiones --sesiones "$DIR/sesiones.json"
    ;;

  revocar)
    if [ -z "${2:-}" ]; then
      echo "uso: sh ops/tablero.sh revocar <n|todo>"
      echo "(el número sale de: sh ops/tablero.sh sesiones)"
      exit 2
    fi
    node "$CLI" revocar "$2" --sesiones "$DIR/sesiones.json"
    ;;

  reiniciar)
    if ! cargado; then echo "no está instalada: sh ops/tablero.sh instalar" >&2; exit 1; fi
    launchctl kickstart -k "$DOMINIO/$ETIQUETA" >/dev/null 2>&1 || { echo "kickstart FALLÓ." >&2; exit 1; }
    if esperar_arriba 200; then echo "REINICIADA: encendida y publicada."
    else echo "NO VOLVIÓ en 20 s: sh ops/tablero.sh estado" >&2; exit 1; fi
    ;;

  apagar)
    apagar; RC=$?
    # El plist se QUEDA: launchd la vuelve a levantar al próximo inicio de sesión. Se dice.
    if [ -f "$PLIST" ]; then
      echo "vuelve al iniciar sesión (el plist sigue)."
      echo "para que no vuelva: sh ops/tablero.sh desinstalar"
    fi
    exit "$RC"
    ;;

  desinstalar)
    apagar; RC=$?
    rm -f "$PLIST" && echo "plist quitado de $AGENTES."
    rm -f "$DIR/enrolar"
    if [ -f "$DIR/sesiones.json" ]; then
      node "$CLI" revocar todo --sesiones "$DIR/sesiones.json" || RC=1
    fi
    exit "$RC"
    ;;

  *)
    echo "uso:"
    echo "  sh ops/tablero.sh instalar"
    echo "  sh ops/tablero.sh enrolar"
    echo "  sh ops/tablero.sh estado"
    echo "  sh ops/tablero.sh sesiones"
    echo "  sh ops/tablero.sh revocar <n|todo>"
    echo "  sh ops/tablero.sh reiniciar"
    echo "  sh ops/tablero.sh apagar"
    echo "  sh ops/tablero.sh desinstalar"
    exit 2
    ;;
esac
