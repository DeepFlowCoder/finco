#!/usr/bin/env bash
# ops/app.sh — la APP LOCAL del capitán en UNA línea: levantarla, entrar, apagarla
# (SPEC-app-local§6, PR 2).
#
# POR QUÉ EXISTE. La invocación real es `node scripts/onboarding-formulario.mjs --app --puerto
# 8096 --entrada … --db …`, que no cabe en una terminal de ~56 columnas. Y faltan los dos pasos
# que se olvidan: ENTRAR (la app no contesta sin la cookie que deja la URL de un solo uso) y
# APAGARLA.
#
# LA ENTRADA ES DE UN SOLO USO, Y SÓLO LA VE EL NAVEGADOR. El receptor la acuña al escuchar y la
# deja en un archivo 0600 dentro de un directorio 0700 tuyo; este guion la lee, BORRA el archivo
# y abre `http://127.0.0.1:8096/entrar?t=<entrada>`. `/entrar` la consume, deja la cookie de
# sesión y redirige al tablero del hogar (a «Tu registro» si el libro aún no tiene movimientos); sin esa cookie TODA ruta contesta 403. La entrada no se imprime
# en ninguna terminal (la del receptor la lee el agente). Lo que no se cierra, dicho: la ventana
# de milisegundos en que `open` la lleva en sus argumentos (un solo uso, y vence a los 2 min).
#
# QUE SE DEJE APAGAR ES EL REQUISITO, no una comodidad — las tres decisiones del cuelgue de 5m21s
# (recibo 0112) que `ops/huecos.sh` ya tomó, copiadas punto por punto y sin relajar:
#   · `quien()` mira SÓLO el listener (`-sTCP:LISTEN`). Un `lsof` a secas también devuelve las
#     conexiones del navegador, y matarlas es matar a un tercero.
#   · `cerrar` manda TERM primero (el receptor cancela sus hijos), espera acotado, y recién
#     entonces KILL.
#   · `cerrar` es idempotente y COMPRUEBA: si el puerto sigue tomado, lo dice y sale ≠ 0.
#
# SÓLO ESTA MAC. Escucha en 127.0.0.1 y este guion no publica nada en ninguna red: escribir el
# ledger desde otra máquina no está autorizado por ninguna cláusula (SPEC-app-local§12).
#
# NO LEVANTA DOS SERVIDORES. Si el puerto ya lo tiene ESTA app, `abrir` le pide una entrada nueva
# (SIGUSR2) y abre el navegador con ella. Si lo tiene otro proceso, se NIEGA y dice quién.
#
# LOS MONTOS SE VEN EN LA PANTALLA (D2, decisión del capitán): la cookie de sesión hace lo que en
# «Los Huecos» hacían los dos permisos. La terminal del receptor sigue sin ver ni uno.
#
# Uso (una línea por vez, todas caben en 40 columnas):
#   sh ops/app.sh abrir
#   sh ops/app.sh estado
#   sh ops/app.sh cerrar
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"
CLI="scripts/onboarding-formulario.mjs"
# Puerto propio: 8099 es del formulario (el 8098 era de «Los Huecos», hoy una pantalla de esta app:
# recibo 0319). La puerta por minutos que publicaba 8097 fue retirada; la permanente tiene su propio
# puerto reservado. Compartir un puerto
# haría que apagar una superficie apagara otra y que `estado` contestara por la que no se preguntó.
# Each installation's port comes from its row (scripts/lib/instalaciones-hogar.mjs); row 1's is 8096 and nobody publishes it.
# Sólo el LISTENER. Una conexión del navegador al mismo puerto no es el proceso que abrimos y
# jamás se debe matar como efecto colateral de apagar la app.
# lsof(8) exits 1 both when nobody listens and when the search failed (it then prints a diagnostic), so a probe that did not answer
# cleanly prints «?»: an occupied port that no check may read as closed or free.
quien() { local o rc; o="$(lsof -nP -tiTCP:"$PUERTO" -sTCP:LISTEN 2>&1)"; rc=$?; if { [ "$rc" = 0 ] || { [ "$rc" = 1 ] && [ -z "$o" ]; }; } && ! printf '%s\n' "$o" | grep -qv '^[0-9]*$'; then printf '%s' "$o"; else printf '?'; fi; }

# A port is not ownership. Check the same listener's interpreter, script, mode and installation before every signal.
# Exit 0: ours. Exit 1: checked and it is another program's. Exit 2: could not be read (the process vanished, lsof or ps failed):
# an unreadable owner is neither ours to signal nor proof that the app is closed.
esNuestro() {
  local pid="$1" cwd exe cmd
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] && [ "$pid" = "$(quien)" ] || return 2
  cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')" || return 2
  [ -n "$cwd" ] || return 2
  [ "$cwd" = "$(pwd -P)" ] || return 1
  # On Linux `comm` is the main thread's name, which Node renames node-MainThread, so the executable comes from
  # /proc/<pid>/exe; the Mac has no /proc and its `comm` is already the executable's path.
  exe="$(readlink "/proc/$pid/exe" 2>/dev/null || ps -o comm= -p "$pid")" || return 2
  [ -n "$exe" ] || return 2
  [ "${exe##*/}" = node ] || return 1
  cmd="$(ps -ww -o command= -p "$pid")" || return 2
  case "$cmd" in
    "node $CLI --app "*|"$exe $CLI --app "*) return 0 ;;
  esac
  return 1
}

PUERTO="${PUERTO_APP:-}"
[ -n "$PUERTO" ] || PUERTO="$(node scripts/instalacion.mjs campo puertoApp --raiz "${FC_RAIZ:-$RAIZ}" 2>/dev/null)" || PUERTO=""
if [ -z "$PUERTO" ]; then
  # A list that became unreadable while the app was open must not leave its receiver without a way to close: estado and cerrar
  # look for the receiver of THIS folder (same cwd, interpreter and --app mode) on every row's app port, and nothing else is touched.
  case "${1:-}" in
    estado|cerrar)
      for p in $(node scripts/instalacion.mjs puertos-app 2>/dev/null); do
        PUERTO="$p"
        pid="$(quien)"
        [ "$pid" = "?" ] && break
        if [ -n "$pid" ]; then
          esNuestro "$pid" && dueno=0 || dueno=$?
          [ "$dueno" != 1 ] && break
        fi
        PUERTO=""
      done ;;
  esac
fi
[ -n "$PUERTO" ] || { echo "app: no pude leer el puerto de esta instalación (la lista de instalaciones de esta Mac)." >&2; exit 1; }
# FC_DB / FC_LOCAL / FC_STORE / FC_SESION / FC_APLICADO / FC_ESTADOS / FC_PERFILES / FC_RAIZ — la misma convención que
# `ops/categorias.sh`: existen SÓLO para el falsador. Sin ellas jamás se toca otra cosa que lo real.
# Dónde «Aplicar al libro» registra la huella de lo aplicado (D9, recibo 0335): junto a tus reglas
# (con FC_LOCAL de descarte, el registro también es de descarte; FC_APLICADO lo fija a mano).
# «Los Huecos» (recibo 0319): dónde buscar el documento de un dato, y la bolsa de reglas de `señalar`
# (sin FC_PERFILES, la de siempre: el `perfiles.json` del repo, que es donde aprende).
PERFILES_EXTRA=()
[ -n "${FC_PERFILES:-}" ] && PERFILES_EXTRA=(--perfiles "$FC_PERFILES")
# FC_RAIZ — la raíz de la cobertura y de los estados que «Corregir un mes» resuelve por el plan
# (`cargar plan-item --raiz`, como `ops/dev/corregir.sh`), y bajo la cual vive la caché de geometría
# del recorte (recibo 0338). SÓLO para el falsador: sin ella, la raíz es el repo.
RAIZ_EXTRA=()
[ -n "${FC_RAIZ:-}" ] && RAIZ_EXTRA=(--raiz "$FC_RAIZ")
# El store de SESIONES del modelo: el par de --db que la ficha de «Tu registro» usa para escribir
# por `set-*` (recibo 0312). Viaja SIEMPRE con --db (recibo 0277): uno sin el otro se niega.
# Las propuestas del asesor viven junto a su bitácora; el override es sólo para pruebas sintéticas.
BITACORA="${FC_BITACORA:-data/asesor}"
# FC_ABRIR — quién abre el navegador. Inyectable SÓLO para el falsador (si no, le abriría un
# navegador de verdad al capitán en cada corrida). No es una bandera y no se documenta en el uso.
ABRIR="${FC_ABRIR:-open}"
# Ruta inicial: la app abre en el TABLERO DEL HOGAR (decisión del capitán 2026-10-08, recibo 0303).
# Los atajos hermanos pueden pedir otra de la lista cerrada (`RUTAS_DE_ENTRADA` del contrato); no es
# una bandera pública y nunca se interpola una ruta arbitraria en la URL de entrada.
RUTA_INICIAL="${FC_RUTA_INICIAL:-/tablero}"
[ "$RUTA_INICIAL" = "/tablero" ] || [ "$RUTA_INICIAL" = "/" ] || [ "$RUTA_INICIAL" = "/registro#confirmar-un-dato" ] || [ "$RUTA_INICIAL" = "/tarjetas" ] || {
  echo "ruta inicial no permitida: $RUTA_INICIAL" >&2; exit 2;
}
# Dónde deja el receptor la entrada: un directorio 0700 tuyo, por puerto. El receptor se niega a
# escribirla en uno ajeno o abierto.
DIR_ENTRADA="${TMPDIR:-/tmp}"
DIR_ENTRADA="${DIR_ENTRADA%/}/finanzas-app-$(id -u)-$PUERTO"
ENTRADA="$DIR_ENTRADA/entrada"
POLL_PID=""

cerrar() {
  local pid intentos=0 dueno
  pid="$(quien)"
  if [ "$pid" = "?" ]; then
    echo "NO COMPROBADO: no pude preguntar quién escucha en el puerto $PUERTO; no se señala ni se cierra nada." >&2
    return 1
  fi
  if [ -n "$pid" ]; then
    esNuestro "$pid" && dueno=0 || dueno=$?
    if [ "$dueno" = 2 ]; then
      echo "NO COMPROBADO: no pude identificar quién escucha en el puerto $PUERTO; no se señala nada." >&2
      return 1
    fi
    [ "$dueno" = 0 ] || { echo "No apago el proceso de otra aplicación." >&2; return 1; }
    kill "$pid" 2>/dev/null || true
    while [ "$(quien)" = "$pid" ] && [ "$intentos" -lt 20 ]; do
      sleep 0.1
      intentos=$((intentos + 1))
    done
    if esNuestro "$pid"; then kill -KILL "$pid" 2>/dev/null || true; fi
  fi
  rm -f "$ENTRADA"
  if [ "$(quien)" = "?" ]; then
    echo "NO COMPROBADO: no pude confirmar que el puerto $PUERTO quedó cerrado." >&2
    return 1
  fi
  if [ -n "$(quien)" ]; then
    echo "NO SE APAGÓ: el puerto $PUERTO sigue ocupado (PID $(quien))." >&2
    return 1
  fi
  echo "APAGADO: puerto $PUERTO cerrado."
}

limpiar() {
  if [ -n "$POLL_PID" ] && jobs -pr | grep -Fxq "$POLL_PID"; then kill "$POLL_PID" 2>/dev/null || true; fi
  cerrar || true
}

# Lee la entrada que dejó el receptor, BORRA el archivo y abre el navegador con ella. Sólo el
# navegador la ve: no se imprime.
entrarConLaEntrada() {
  local t
  t="$(cat "$ENTRADA")"
  rm -f "$ENTRADA"
  if command -v "$ABRIR" >/dev/null 2>&1; then
    "$ABRIR" "http://127.0.0.1:$PUERTO/entrar?t=$t&ruta=${RUTA_INICIAL//#/%23}"
  else
    echo "no encuentro con qué abrir el navegador ($ABRIR)." >&2
    return 1
  fi
}

# Espera a que aparezca la entrada (el receptor la acuña recién ESCUCHANDO) y recién entonces
# abre el navegador. Si no aparece, LO DICE: un navegador abierto contra un puerto muerto deja al
# capitán mirando una página en blanco sin saber si la culpa es suya.
esperarYEntrar() {
  local i
  for i in $(seq 1 100); do
    if [ -s "$ENTRADA" ]; then
      entrarConLaEntrada
      return $?
    fi
    sleep 0.1
  done
  echo "" >&2
  echo "NO ARRANCÓ: nadie dejó la entrada en 10s." >&2
  echo "  el navegador NO se abrió (mira el error de arriba)." >&2
  return 1
}

# The household paths are read only by the subcommand that needs them, so a broken pointer or a pending journal never
# keeps `estado` or `cerrar` from shutting the receiver down. Recovery of an interrupted migration comes first.
resolver_hogar() {
  node scripts/hogar-unidad.mjs recuperar || exit 1
  DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
  LOCAL="${FC_LOCAL:-$(node scripts/hogar-unidad.mjs ruta data/categorizacion-local.json)}"
  STORE="${FC_STORE:-$(node scripts/hogar-unidad.mjs ruta data/reclasificaciones.json)}"
  SESION="${FC_SESION:-$(node scripts/hogar-unidad.mjs ruta data/categorizacion-grupos.json)}"
  APLICADO="${FC_APLICADO:-$(dirname "$LOCAL")/categorizacion-aplicado.json}"
  ESTADOS="${FC_ESTADOS:-$(node scripts/hogar-unidad.mjs ruta data/estados_cuenta)}"
  SESIONES="${FC_SESIONES:-$(node scripts/hogar-unidad.mjs ruta data/onboarding/sesiones.jsonl)}"
  [ -n "${FC_BITACORA:-}" ] || BITACORA="$(node scripts/hogar-unidad.mjs ruta data/asesor)"
}

# With the household in the encrypted volume, opening it (a fingerprint) comes before any household path is read: the
# window runs this launcher, so this is the step that opens the volume. A refusal ends the launch and says why; without
# a volume, or with it already open, it does nothing.
abrir_hogar_cifrado() {
  node scripts/volumen.mjs abrir --si-hace-falta || exit 1
}

case "${1:-}" in
  abrir)
    # Sólo al ENCENDER: `estado` y `cerrar` no escriben y no necesitan el par.
    if [ -n "${FC_DB:-}" ] && [ -z "${FC_SESIONES:-}" ]; then
      echo "FC_DB sin FC_SESIONES: la base y su store de sesiones viajan juntos (recibo 0277)." >&2
      exit 2
    fi
    if [ -n "${2:-}" ]; then echo "no entiendo '${2}'. abrir no lleva nada más."; exit 2; fi
    abrir_hogar_cifrado
    resolver_hogar
    mkdir -p "$DIR_ENTRADA"
    chmod 700 "$DIR_ENTRADA"

    pid="$(quien)"
    if [ "$pid" = "?" ]; then
      echo "NO COMPROBADO: no pude preguntar quién escucha en el puerto $PUERTO; no abro nada."
      exit 1
    fi
    if [ -n "$pid" ]; then
      if esNuestro "$pid"; then
        # YA ESTÁ ENCENDIDA: se le pide una entrada nueva y se abre el navegador con ella.
        # Arrancar una segunda sería un EADDRINUSE en el mejor caso y dos procesos sobre el mismo
        # ledger en el peor.
        rm -f "$ENTRADA"
        kill -USR2 "$pid"
        echo "ya estaba encendida (PID $(quien)). Entro de nuevo."
        esperarYEntrar
        echo "para apagarla: sh ops/app.sh cerrar"
        exit 0
      fi
      echo "el puerto $PUERTO lo tiene OTRO proceso (PID $(quien))."
      echo "no lo mato a ciegas. Mira quién es con:"
      echo "  ps -o command= -p $(quien)"
      exit 1
    fi

    # Primer arranque: sin libro la app se niega ([sin-ledger]). Se crea VACÍO, sólo si falta; con un
    # libro puesto, `crear-libro` ni se llama y su huella no cambia.
    if [ ! -e "$DB" ]; then
      node scripts/crear-libro.mjs --db "$DB" || exit 1
    fi

    rm -f "$ENTRADA"
    trap limpiar EXIT INT TERM
    esperarYEntrar &
    POLL_PID=$!
    echo ""
    echo "LA APP: se abre sola en el navegador."
    echo "montos: a la vista en ESA pantalla (y en"
    echo "ninguna terminal)."
    echo "para apagarla: Ctrl-C acá, el botón de la"
    echo "página, o sh ops/app.sh cerrar"
    echo ""
    node "$CLI" --app --puerto "$PUERTO" --entrada "$ENTRADA" \
      --db "$DB" --store "$SESIONES" --local "$LOCAL" --reclasificaciones "$STORE" \
      --sesion "$SESION" --aplicado "$APLICADO" --estados "$ESTADOS" --bitacora "$BITACORA" ${PERFILES_EXTRA[@]+"${PERFILES_EXTRA[@]}"} ${RAIZ_EXTRA[@]+"${RAIZ_EXTRA[@]}"}
    ;;

  estado)
    P="$(quien)"
    if [ "$P" = "?" ]; then
      echo "NO COMPROBADO: no pude preguntar quién escucha en el puerto $PUERTO"
      exit 1
    elif [ -z "$P" ]; then
      echo "apagada: nadie escucha en el puerto $PUERTO"
    else
      esNuestro "$P" && dueno=0 || dueno=$?
      if [ "$dueno" = 0 ]; then
        echo "ENCENDIDA: puerto $PUERTO, PID $P"
        echo "  para entrar: sh ops/app.sh abrir"
      elif [ "$dueno" = 1 ]; then
        echo "OCUPADO POR OTRO: puerto $PUERTO, PID $P"
        echo "  no es la app local. No la apagues desde acá."
      else
        echo "NO COMPROBADO: no pude identificar quién escucha en el puerto $PUERTO"
        exit 1
      fi
    fi
    ;;

  cerrar) cerrar ;;

  *)
    echo "uso:"
    echo "  sh ops/app.sh abrir"
    echo "  sh ops/app.sh estado"
    echo "  sh ops/app.sh cerrar"
    exit 2
    ;;
esac
