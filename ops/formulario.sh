#!/usr/bin/env bash
# ops/formulario.sh — el atajo del capitán para PUBLICAR el formulario de ingreso y
# apagarlo (SPEC-PL§N1, enmendada 2026-09-05).
#
# POR QUÉ EXISTE: encender el receptor y publicarlo son dos comandos que hay que
# recordar en el orden correcto, y DESPUBLICARLO es el que se olvida. Acá los tres
# van juntos: escuchar, publicar, y limpiar SIEMPRE al salir (trap), aunque se corte
# con Ctrl-C. Misma forma y mismo criterio que `ops/perfil.sh` y `ops/dev/senalar-ocr.sh`
# (su terminal mide ~56 columnas).
#
# NO decide nada. El receptor (`scripts/onboarding-formulario.mjs`) es de un solo uso
# y se apaga solo; los guards viven en `scripts/lib/perfil-laboral.mjs`, en un solo
# lugar. Acá sólo se cablean el puerto y la publicación en la tailnet.
#
# LA ETIQUETA SE CRUZA ANTES DE PUBLICAR (enmienda 2026-09-05). `abrir` corre
# primero `--comprobar`, que rechaza una etiqueta que no es participante del
# modelo. Antes eso era un aviso al encender, salía debajo del banner y se lo
# llevaba el scroll: se abrió el formulario como "pareja" en vez de "Luna" y
# nadie lo vio hasta que ya estaba lleno. Un aviso que llega cuando el error ya
# no se puede corregir no es un aviso.
#
# EL BORRADOR (enmienda 2026-09-05 (3)). Lo tecleado se guarda on-device sin
# enviarse, así que `abrir` dos veces continúa donde se quedó en vez de empezar
# de cero. Ese archivo lleva el sueldo de una persona: vive en
# `data/onboarding/borradores/` (0700) con modo 0600, se borra SOLO cuando el
# envío completo entra al modelo o a los 7 días (el canary diario lo purga), y
# `borrar` es la tercera forma — la de la mano.
#
# GASTOS FIJOS Y COMPROMISOS (enmienda 2026-09-06). El formulario también da de alta
# gastos fijos —incluidos los que NO son gasto: un plan de retiro sale de la cuenta
# pero sigue siendo patrimonio suyo— y compromisos con fecha. Si a alguien no le
# alcanzan los bloques, se abren más por variable de entorno (ver abajo).
#
# `huecos` SE RETIRÓ (D-8 del capitán 2026-10-08, recibo 0319). Publicaba en la tailnet la
# página de huecos del verificador; hoy los huecos se cierran en UNA superficie, «Los Huecos» de la
# app local (`sh ops/huecos.sh abrir`), que no sale de esta Mac. El subcomando queda sólo para
# DECIR a dónde se fue: un comando que desaparece en silencio deja al capitán con un `uso:`.
#
# Uso (una línea por vez, todas caben):
#   ops/formulario.sh abrir Luna
#   GASTOS=8 ops/formulario.sh abrir Luna
#   ops/formulario.sh estado
#   ops/formulario.sh cerrar
#   ops/formulario.sh borrar Luna
#   ops/formulario.sh papel
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"
CLI="scripts/onboarding-formulario.mjs"
# El puerto es fijo y está fuera del bloque 8080-8086 de las landings. Los DOS
# argumentos extra ($3 base, $4 store) existen SÓLO para probar este guion contra
# archivos de descarte — sin ellos jamás se toca la base ni el store reales.
PUERTO="${PUERTO_FORM:-8099}"
# CUÁNTOS BLOQUES dibuja cada sección repetible. Se pasan por variable de entorno (mismo
# criterio que PUERTO_FORM) porque las posiciones $3 y $4 ya están tomadas, y porque el caso
# normal es no tocarlos. Existen para el caso que SÍ pasa: alguien tiene siete gastos fijos y
# la página dibuja seis, así que el séptimo no tiene dónde escribirse. El borrador ensancha
# solo lo que YA se llenó, no lo que todavía no cabe:
#   GASTOS=8 ops/formulario.sh abrir Luna
EXTRA=()
[ -n "${PRESTACIONES:-}" ] && EXTRA+=(--prestaciones "$PRESTACIONES")
[ -n "${TARJETAS:-}" ]     && EXTRA+=(--tarjetas "$TARJETAS")
[ -n "${GASTOS:-}" ]       && EXTRA+=(--gastos "$GASTOS")
[ -n "${EVENTOS:-}" ]      && EXTRA+=(--eventos "$EVENTOS")
# The household paths are read only by the subcommands that need them, so a broken pointer or a pending journal never
# keeps `estado` or `cerrar` from shutting the receiver down. Recovery of an interrupted migration comes first.
resolver_hogar() {
  node scripts/hogar-unidad.mjs recuperar || exit 1
  DB="${3:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
  STORE="${4:-$(node scripts/hogar-unidad.mjs ruta data/onboarding/sesiones.jsonl)}"
}

maquina() { tailscale status --self --peers=false 2>/dev/null | awk 'NR==1{print $2}'; }
# Sólo el LISTENER. Una conexión del navegador al mismo puerto no es el proceso que abrimos y
# jamás se debe matar como efecto colateral de apagar el formulario.
# lsof(8) exits 1 both when nobody listens and when the search failed (it then prints a diagnostic), so a probe that did not answer
# cleanly prints «?»: an occupied port that no check may read as closed or free.
quien() { local o rc; o="$(lsof -nP -tiTCP:"$PUERTO" -sTCP:LISTEN 2>&1)"; rc=$?; if { [ "$rc" = 0 ] || { [ "$rc" = 1 ] && [ -z "$o" ]; }; } && ! printf '%s\n' "$o" | grep -qv '^[0-9]*$'; then printf '%s' "$o"; else printf '?'; fi; }

# What Serve says about the shared port as «published, to this Mac's own receiver port, with Funnel»: «si/si/no» is the private,
# local publication, «no/-/no» none, anything with «?» could not be read. A rule says nothing about who made it.
serve_estado() {
  local j
  j="$(tailscale serve status --json 2>/dev/null)" || { printf '?\t-\t?'; return; }
  printf '%s' "$j" | node scripts/tablero-telefono.mjs serve --puerto "$PUERTO" 2>/dev/null || printf '?\t-\t?'
}
# Whether Serve publishes the shared port: «si», «no» or «?» (it could not be read).
serve_publicada() { serve_estado | cut -f1 | grep -E '^(si|no)$' || printf '?'; }
# The access this run opened lives as long as one `tailscale serve` process started WITHOUT --bg (Serve ends a foreground session's
# access when the process ends), so closing it is terminating that child: a rule is never removed by port, and a rule somebody else made,
# replaced or left over is never this run's child.
SERVE_PID=""
# The receiver `abrir` started: closing ends and collects exactly this child, never whatever else listens on the port later.
NODO=""
# 1 once this run saw its own private publication of its own receiver, the condition to announce the address.
PUBLICADO=0

# The port is shared by every installation on the Mac, so a listener is this folder's only when it runs from THIS checkout, its
# executable is node and its command is node (or that executable) followed by this CLI and --etiqueta. Exit 0: ours. 1: another
# installation's or program's. 2: could not be read.
esNuestro() {
  local pid="$1" cwd exe cmd
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] || return 2
  cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1)" || return 2
  [ -n "$cwd" ] || return 2
  [ "$cwd" = "$(pwd -P)" ] || return 1
  exe="$(readlink "/proc/$pid/exe" 2>/dev/null || ps -o comm= -p "$pid")" || return 2
  [ -n "$exe" ] || return 2
  [ "${exe##*/}" = node ] || return 1
  cmd="$(ps -ww -o command= -p "$pid")" || return 2
  case "$cmd" in
    "node $CLI --etiqueta "*|"$exe $CLI --etiqueta "*) return 0 ;;
  esac
  return 1
}

# Whether this shell still has the child running. The shell's own job table is the proof of identity: once the child ends the shell
# reaps it and drops it, so a process id the system reassigns later is never mistaken for it.
hijo_vivo() {
  local lista p
  lista="$(jobs -r -p)"
  for p in $lista; do [ "$p" = "$1" ] && return 0; done
  return 1
}
# Ends one child this run started, by its own process id and never by port: TERM, a bounded wait, KILL, then it is collected. Only
# a child the shell still holds is signalled, and a child that ignores TERM is KILLed, so the wait that follows cannot hang.
terminar_hijo() {
  local pid="$1" i
  [ -n "$pid" ] || return 0
  hijo_vivo "$pid" || { wait "$pid" 2>/dev/null || true; return 0; }
  kill -TERM "$pid" 2>/dev/null || true
  for i in $(seq 1 30); do
    hijo_vivo "$pid" || break
    sleep 0.1
  done
  if hijo_vivo "$pid"; then kill -KILL "$pid" 2>/dev/null || true; fi
  wait "$pid" 2>/dev/null || true
}
# The children `abrir` started: the foreground Serve session first (the access), then the receiver. A finished or already-ended
# child is not a failure (set -e), so the checks that follow always run.
cerrar_hijos() {
  if [ -n "$SERVE_PID" ]; then terminar_hijo "$SERVE_PID"; SERVE_PID=""; fi
  if [ -n "$NODO" ]; then terminar_hijo "$NODO"; NODO=""; fi
}
# Says whether the port is closed and out of the tailnet. Reads and reports; it signals nothing and removes no rule.
comprobar_cierre() {
  local espera
  # Another run's foreground session ends on its own once its receiver is gone; give it a moment, and never remove a rule by port.
  for espera in $(seq 1 30); do
    [ "$(serve_publicada)" = no ] && break
    sleep 0.1
  done
  if [ "$(serve_publicada)" != no ]; then
    echo "NO SE DESPUBLICÓ: Serve sigue publicando el puerto $PUERTO (o no pude leerlo); no se declara fuera de la tailnet." >&2
    return 1
  fi
  if [ "$(quien)" = "?" ]; then
    echo "NO COMPROBADO: no pude confirmar que el puerto $PUERTO quedó cerrado." >&2
    return 1
  fi
  if [ -n "$(quien)" ]; then
    echo "NO SE APAGÓ: el puerto $PUERTO sigue ocupado (PID $(quien))." >&2
    return 1
  fi
  echo "APAGADO: puerto $PUERTO cerrado y fuera de la tailnet."
}
# What `abrir` does on any exit: only its own children, then the report. Another receiver of this folder that listens on the shared
# port (a second opening that won the race) is not this run's to signal.
cerrar_abrir() { cerrar_hijos; comprobar_cierre; }

# The independent `cerrar` command: close this folder's receiver by the PID of the LISTENER, and check. Idempotent. Only this folder's
# own receiver is signalled and no Serve rule is ever removed by port: the other household's form is not ours.
cerrar() {
  local pids pid dueno propios=""
  pids="$(quien)"
  if [ "$pids" = "?" ]; then
    echo "NO COMPROBADO: no pude preguntar quién escucha en el puerto $PUERTO; no se señala ni se despublica nada." >&2
    return 1
  fi
  for pid in $pids; do
    esNuestro "$pid" && dueno=0 || dueno=$?
    if [ "$dueno" = 0 ]; then propios="$propios $pid"
    elif [ "$dueno" = 2 ]; then
      echo "NO COMPROBADO: no pude identificar quién escucha en el puerto $PUERTO; no se señala ni se despublica nada." >&2
      return 1
    else
      echo "NO SE TOCA: el puerto $PUERTO lo tiene el formulario de otra instalación u otro programa (PID $pid); no se señala ni se despublica." >&2
      return 1
    fi
  done
  pids="${propios# }"
  # No receiver of this folder to vouch for the rule: any rule on the shared port, or one that cannot be read, is kept and reported.
  if [ -z "$pids" ] && [ "$(serve_publicada)" != no ]; then
    echo "NO SE TOCA: el puerto $PUERTO está publicado (o no pude leer Serve) y no consta que sea de esta carpeta; no se despublica." >&2
    return 1
  fi
  if [ -n "$pids" ]; then
    kill $pids 2>/dev/null || true
    # TERM permite que el receptor cancele sus hijos. La espera es corta y acotada: apagar no
    # puede volver a colgarse detrás del proceso que justamente se intenta apagar.
    local intentos=0 vivos="$pids"
    while [ -n "$vivos" ] && [ "$intentos" -lt 20 ]; do
      sleep 0.1
      vivos=""
      for pid in $pids; do kill -0 "$pid" 2>/dev/null && vivos="$vivos $pid"; done
      intentos=$((intentos + 1))
    done
    [ -z "$vivos" ] || kill -KILL $vivos 2>/dev/null || true
  fi
  comprobar_cierre
}

case "${1:-}" in
  abrir)
    ET="${2:-}"
    if [ -z "$ET" ]; then
      echo "falta la etiqueta. Ej: ops/formulario.sh abrir Luna"; exit 2
    fi
    resolver_hogar "$@"
    # FAIL-CLOSED: si el puerto ya está ocupado NO se mata a ciegas — podría ser
    # otro proceso del capitán. Se dice quién lo tiene y se para.
    if [ "$(quien)" = "?" ]; then
      echo "NO COMPROBADO: no pude preguntar quién escucha en el puerto $PUERTO; no se abre nada."
      exit 1
    fi
    if [ -n "$(quien)" ]; then
      echo "el puerto $PUERTO ya está ocupado (PID $(quien))."
      echo "si es un receptor viejo: ops/formulario.sh cerrar"
      exit 1
    fi
    # A rule already on the shared port is not this run's to replace, even with no receiver behind it.
    if [ "$(serve_estado)" != $'no\t-\tno' ]; then
      echo "el puerto $PUERTO ya está publicado, o Serve tiene Funnel, o no pude leerlo: no se abre ni se pisa. Si es una publicación tuya vieja: tailscale serve --http=$PUERTO off"
      exit 1
    fi
    # LA ETIQUETA, ANTES DE PUBLICAR. Va acá y no después porque el error se
    # corrige tecleando otra palabra — pero sólo mientras el teléfono no haya
    # cambiado de manos. Escribir "pareja" en vez de "Luna" costó una sesión
    # entera: el aviso salía DESPUÉS del banner y se lo llevaba el scroll.
    # El cruce lo hace el receptor (`--comprobar`), no este guion: dos jueces
    # del mismo hecho terminan discrepando.
    node "$CLI" --etiqueta "$ET" --comprobar --db "$DB"
    # La limpieza va en trap: el comando que se olvida es el de despublicar, y un
    # `tailscale serve` que sobrevive al proceso deja una puerta abierta sin nadie
    # atrás. Con trap se limpia aunque salga por Ctrl-C o por error.
    # A signal closes and ends the run: the trap must not let the opening go on.
    terminar() { trap - EXIT; cerrar_abrir || true; exit 1; }
    trap cerrar_abrir EXIT
    trap terminar INT TERM
    NOMBRE="$(maquina)"
    # The receiver comes first and nothing is published until THIS folder's receiver is the one listening on the shared port.
    node "$CLI" --etiqueta "$ET" --puerto "$PUERTO" --db "$DB" --store "$STORE" ${NOMBRE:+--nombre-formulario "$NOMBRE"} ${EXTRA[@]+"${EXTRA[@]}"} &
    NODO=$!
    LISTO=0
    for _ in $(seq 1 150); do
      kill -0 "$NODO" 2>/dev/null || break
      if [ "$(quien)" = "$NODO" ]; then LISTO=1; break; fi
      sleep 0.1
    done
    if [ "$LISTO" != 1 ]; then
      echo "el receptor no escuchó en el puerto $PUERTO: no se publica nada."
      exit 1
    fi
    tailscale serve --http="$PUERTO" "http://127.0.0.1:$PUERTO" >/dev/null 2>&1 &
    SERVE_PID=$!
    for _ in $(seq 1 100); do
      kill -0 "$SERVE_PID" 2>/dev/null || break
      [ "$(serve_estado)" = $'si\tsi\tno' ] && { PUBLICADO=1; break; }
      sleep 0.1
    done
    if [ "$PUBLICADO" != 1 ]; then
      echo "Serve NO publicó el puerto $PUERTO hacia este receptor, sólo en la red privada: no se abre el formulario."
      exit 1
    fi
    # The address is shown only while the receiver this run started is still the one listening behind that publication.
    if ! kill -0 "$NODO" 2>/dev/null || [ "$(quien)" != "$NODO" ]; then
      echo "el receptor ya no escucha en el puerto $PUERTO: no se abre el formulario."
      exit 1
    fi
    echo ""
    echo "ABRE ESTO EN SU TELÉFONO (misma tailnet):"
    echo "  http://$NOMBRE:$PUERTO"
    echo ""
    # The receiver's own result is the command's: a form that expired unsent or a receiver that failed is not a completed one.
    RC=0
    wait "$NODO" || RC=$?
    NODO=""
    exit "$RC"
    ;;

  huecos)
    # RETIRADO (recibo 0319): no publica nada ni levanta nada. Sólo dice a dónde se fue.
    echo "formulario.sh huecos se retiró: los huecos se"
    echo "cierran en «Tu registro» de la app (en esta"
    echo "Mac, sin tailnet):"
    echo "  sh ops/huecos.sh abrir"
    exit 2
    ;;

  estado)
    P="$(quien)"
    if [ "$P" = "?" ]; then echo "NO COMPROBADO: no pude preguntar quién escucha en el puerto $PUERTO"
    elif [ -n "$P" ]; then echo "ENCENDIDO: puerto $PUERTO, PID $P"
    else echo "apagado: nadie escucha en el puerto $PUERTO"; fi
    echo "en la tailnet:"
    case "$(serve_publicada)" in
      si) tailscale serve status 2>/dev/null | grep -A2 ":$PUERTO" || echo "  (publicado)" ;;
      no) echo "  (no publicado)" ;;
      *) echo "  NO COMPROBADO: no pude leer Serve; no sé si el puerto $PUERTO está publicado" ;;
    esac
    # Un borrador es el sueldo de alguien en claro: si existe, se VE acá. Se
    # listan nombre y fecha, jamás el contenido.
    echo "borradores (se borran solos a los 7 días):"
    # The CLI fixes the folder (and sanitizes the file name); this only lists it. A household
    # that cannot be resolved must not stop the status from saying whether the receiver is on.
    BORRADORES="$(node scripts/hogar-unidad.mjs consultar data/onboarding/borradores 2>/dev/null || true)"
    [ -z "$BORRADORES" ] || ls -lT "$BORRADORES" 2>/dev/null | tail -n +2 || echo "  (ninguno)"
    ;;

  cerrar) cerrar ;;

  borrar)
    ET="${2:-}"
    if [ -z "$ET" ]; then
      echo "falta la etiqueta. Ej: ops/formulario.sh borrar Luna"; exit 2
    fi
    # El CLI es el que sabe a qué archivo corresponde una etiqueta (sanea el
    # nombre y rechaza lo que no produce uno seguro). Acá no se deduce la ruta.
    node "$CLI" --etiqueta "$ET" --borrar-borrador
    ;;

  papel)
    node "$CLI" --plantilla docs/form-nomina.md
    echo "imprime docs/form-nomina.md y pregunta sin pantalla."
    ;;

  *)
    echo "uso:"
    echo "  ops/formulario.sh abrir <etiqueta-de-participante>"
    echo "    (más bloques: GASTOS=8 / EVENTOS=5 / TARJETAS=4 / PRESTACIONES=6)"
    echo "  ops/formulario.sh estado"
    echo "  ops/formulario.sh cerrar"
    echo "  ops/formulario.sh borrar <etiqueta>"
    echo "  ops/formulario.sh papel"
    exit 2
    ;;
esac
