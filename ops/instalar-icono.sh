#!/usr/bin/env bash
# ops/instalar-icono.sh — pone en el Escritorio el icono de doble clic de la app local, «finco»
# (`ops/app.sh`, SPEC-app-local; PR 7 del diseño).
#
# EL NOMBRE VISIBLE ES «finco» (pedido del capitán, 2026-12-01); antes era «Finanzas». Sólo cambió lo
# que se ve: el identificador, el ejecutable y el icono siguen siendo los de siempre, así que el
# `Finanzas.app` que quedó en un Escritorio se reconoce como NUESTRO y se quita al instalar el nuevo
# (y con `quitar`). Ver `NOMBRES_VIEJOS`.
#
# «LOS HUECOS» YA NO TIENE ICONO PROPIO (recibo 0319). Desde la D-8 del capitán (2026-10-08) es una
# PANTALLA de «finco» (desde FIC-100, el paso «Confirmar un dato» de Tu registro), así que un segundo
# icono sería la segunda puerta a la misma app que el recibo 0298 ya vio confundir. Este guion
# todavía lo CONOCE —su identificador sigue en la tabla— para dos cosas: decir que se retiró si se
# le pide, y QUITAR el que quedó instalado (`quitar huecos`). Mientras siga en el Escritorio, ese
# icono viejo abre «finco» directo en Tu registro (`ops/huecos.sh` es ahora un atajo).
#
# LO CORRE EL CAPITÁN, UNA VEZ, A PROPÓSITO. Es el ÚNICO guion de este repo que escribe fuera
# del árbol, y por eso: no se instala solo, no lo corre ningún test contra el Escritorio real
# (el falsador lo manda a un temporal con `FC_ESCRITORIO`), y tiene su propio `quitar` — lo que
# se pone con un comando se saca con otro.
# La otra puerta es `reinstalar <ruta del finco.app>`, y no es del capitán: la corre la ventana tras un cambio
# de versión que la persona confirmó y que salió bien (`scripts/ventana-mac/reinstalar.sh`). Rehace ESE
# paquete, donde esté y sólo si es nuestro, con el código de la versión que quedó instalada; sin la ventana
# compilada no lo toca (jamás lo cambia por el lanzador de navegador).
#
# QUÉ CONSTRUYE: un bundle `.app` mínimo y sin dependencias. Con `swiftc`: la VENTANA PROPIA
# (`scripts/ventana-mac/`, Swift y WebKit) como `Contents/MacOS/<ejecutable>`, más `servidor`, `apagar`,
# `ofertas`, `cambiar`, `reinstalar` y `datos` (guiones que la ventana lanza), `Contents/Info.plist` con la versión
# INSTALADA y `Contents/Resources/<icono>.icns`. Sin `swiftc` (o si no compila) se DICE y el ejecutable es el
# lanzador de navegador de siempre. Sin Automator, sin firmar, sin permisos especiales, sin
# instalar nada. Es una carpeta; se tira a la papelera y no queda rastro.
#
# LOS TRES REQUISITOS DEL ICONO, y dónde se resuelve cada uno:
#   (a) DOS DOBLE CLIC NO LEVANTAN DOS SERVIDORES. No se resuelve acá: el lanzador llama al
#       `abrir` del guion de SU app (`ops/app.sh`), que ya reconoce la app viva
#       preguntándole al PROCESO y en ese caso SÓLO vuelve a abrir el navegador. Escribir acá un segundo chequeo de «¿ya está viva?» sería
#       una segunda definición del mismo hecho, y la que se quede atrás es la que un día
#       levanta el segundo servidor.
#   (b) SE DEJA APAGAR SIN TERMINAL. La propia pantalla tiene su botón de apagado (`POST
#       /apagar`; en «finco», «apagar la app» arriba de la portada y del tablero), que es el
#       camino del capitán sin teclado; `sh ops/app.sh cerrar` sigue siendo el de la terminal. La
#       ventana propia suma ⌘Q, que corre ESE MISMO `cerrar` (`apagar`): no es otro apagado. El
#       lanzador de navegador no apaga nada.
#   (c) SI NO ARRANCA, LO DICE. El lanzador espera a que el puerto escuche y, si no escucha,
#       abre un diálogo del sistema con las últimas líneas del log. Un icono que falla en
#       silencio deja al capitán mirando un navegador vacío sin saber de quién es la culpa.
#
# EL ICONO SE GENERA, no se commitea: `scripts/lib/icono-finanzas.mjs` es la fuente (texto,
# diffeable, regenerable) y `sips` + `iconutil` —las dos herramientas del sistema— derivan de ella
# los diez tamaños y el `.icns`.
#
# LA RUTA DEL REPO SE HORNEA en el lanzador en el momento de instalar. Si movés el repo, el
# icono lo DICE en un diálogo y no adivina: volvé a correr este guion desde la ruta nueva.
# EL PATH TAMBIÉN (recibo 0304, ver `path_lanzador`): sin node en esta terminal no se instala, y
# si node deja la carpeta horneada, el icono lo dice en su diálogo.
#
# SÓLO DESDE UNA CARPETA EN UNA VERSIÓN INSTALADA (FIC-38, pieza version-verdad). El lanzador hornea
# la ruta de esta carpeta: si es la de desarrollo, el icono abriría para siempre lo que `main` traiga
# ese día, sin versión, sin notas y sin punto de restauración. Se niega y dice cómo llegar a una
# carpeta de uso (`releases/README.md`, «Carpeta de uso»). `quitar` no lo exige. No hay escotilla: el
# falsador instala desde una copia sintética con su propio registro de versión.
#
# Uso (todas caben en 40 columnas). `quitar` sin nombre saca los dos (también el viejo):
#   sh ops/instalar-icono.sh
#   sh ops/instalar-icono.sh quitar
#   sh ops/instalar-icono.sh quitar huecos
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"

# FC_ESCRITORIO — del falsador, misma convención que FC_DB/FC_STORE/FC_ABRIR. Sin ella el
# destino es el Escritorio de verdad, que es el punto de este guion.
ESCRITORIO="${FC_ESCRITORIO:-$HOME/Desktop}"

# LA TABLA DE LOS ICONOS. Todo lo que distingue a uno del otro vive acá y en ningún otro lado:
# el lanzador es UNO solo y recibe horneado lo de su app. Elegir un icono es llamar a `elegir`,
# que deja estas variables puestas o se niega nombrando los válidos.
# LOS QUE SE INSTALAN (sin nombre) y LOS QUE SE CONOCEN (para quitar). «Los Huecos» sólo en el
# segundo: ya no se construye (recibo 0319), pero el que quedó en un Escritorio se tiene que poder sacar.
ICONOS="finanzas"
CONOCIDOS="finanzas huecos"
elegir() { # elegir <finanzas|huecos>
  NOMBRES_VIEJOS=""
  case "$1" in
    finanzas)
      NOMBRE="finco"
      # El nombre de antes (el identificador es el mismo): su bundle se quita al instalar el nuevo.
      NOMBRES_VIEJOS="Finanzas"
      EJECUTABLE="finanzas"
      IDENTIFICADOR="local.finanzas-control.finanzas"
      ICONO="finanzas"
      FUENTE="icono-finanzas"
      GUION_APP="ops/app.sh"
      ;;
    huecos)
      # RETIRADO (recibo 0319): sólo lo que hace falta para reconocer el viejo y quitarlo.
      NOMBRE="Los Huecos"
      IDENTIFICADOR="local.finanzas-control.los-huecos"
      ;;
    *) return 1 ;;
  esac
  APP="$ESCRITORIO/$NOMBRE.app"
}

uso() {
  echo "uso:"
  echo "  sh ops/instalar-icono.sh"
  echo "  sh ops/instalar-icono.sh quitar"
  echo "  sh ops/instalar-icono.sh quitar huecos"
  exit 2
}

# «Los Huecos» ya no se construye: se DICE dónde quedó, y cómo sacar el viejo.
retirado() {
  echo "«Los Huecos» ya no tiene icono propio: es un"
  echo "paso de Tu registro en «finco»."
  echo "  sh ops/instalar-icono.sh"
  echo "si te quedó el viejo en el Escritorio:"
  echo "  sh ops/instalar-icono.sh quitar huecos"
  exit 2
}

# ¿Ese bundle es NUESTRO? Se le pregunta a su Info.plist por el identificador que escribimos.
# Un `rm -rf` sobre una ruta que apenas coincide de nombre es la forma de borrarle a alguien
# una app que no pusimos nosotros. El identificador se compara ENTERO (entre sus etiquetas):
# `…los-huecos` y `…finanzas` no pueden pasar uno por el otro.
esNuestro() { # esNuestro <ruta.app>
  [ -f "$1/Contents/Info.plist" ] && grep -qF "<string>$IDENTIFICADOR</string>" "$1/Contents/Info.plist"
}

faltan_herramientas() {
  if ! command -v node >/dev/null 2>&1; then
    echo "no encuentro node en el PATH de esta terminal." >&2
    echo "el icono lo necesita: no instalo nada." >&2
    return 1
  fi
  local falta=""
  for h in sips iconutil; do
    command -v "$h" >/dev/null 2>&1 || falta="$falta $h"
  done
  [ -z "$falta" ] || { echo "faltan herramientas del sistema:$falta" >&2; return 1; }
}

# EL PATH SE HORNEA (recibo 0304). Un doble clic desde el Finder NO hereda el PATH de la
# terminal: hereda el mínimo de launchd (/usr/bin:/bin:/usr/sbin:/sbin), donde node no está, y el
# icono moría con «node: command not found» en un log que nadie mira. Lo arregla el mismo gesto que
# `path_launchd` de ops/tablero.sh: la carpeta de CADA binario que la app llama (node, lsof, open,
# tailscale para el QR de «Aparatos» y claude para «Tu semana», §asesor-A9), tal como la ve ESTA terminal al instalar, y después las del sistema.
# /usr/local/bin va AL FINAL de las del sistema (es del PATH por omisión de macOS, /etc/paths): ahí deja
# Tailscale su comando, así que un instalador corrido con un PATH que no la trae (uno ya horneado) no
# la pierde. Al final, porque sólo agrega lo que las del sistema no traen.
path_lanzador() {
  local c d out=""
  for c in node lsof open tailscale claude; do
    d="$(command -v "$c" 2>/dev/null)" || continue
    d="$(dirname "$d")"
    case ":$out:" in *":$d:"*) ;; *) out="${out:+$out:}$d" ;; esac
  done
  for d in /usr/bin /bin /usr/sbin /sbin /usr/local/bin; do
    case ":$out:" in *":$d:"*) ;; *) out="${out:+$out:}$d" ;; esac
  done
  printf '%s' "$out"
}

exigir_version() {
  # Sin node no hay con qué comprobar: `faltan_herramientas` lo dice con su propio mensaje.
  command -v node >/dev/null 2>&1 || return 0
  node scripts/carpeta-de-uso.mjs comprobar >&2 && return 0
  {
    echo "no instalo el icono desde esta carpeta: abriría"
    echo "código que no es una versión instalada."
    echo "el orden aprobado:"
    echo "  1. sh ops/carpeta-de-uso.sh crear ~/Projects/finco"
    echo "  2. sh ops/carpeta-de-uso.sh mudar ~/Projects/finco"
    echo "  3. en esa carpeta: git fetch origin --tags"
    echo "     y sh ops/version.sh instalar vX.Y"
    echo "     (la versión aprobada, que trae este control)"
    echo "  4. cd ~/Projects/finco && sh ops/instalar-icono.sh"
    echo "los pasos completos: releases/README.md,"
    echo "sección «Carpeta de uso»."
  } >&2
  exit 1
}

# Comprueba ANTES de construir nada: con dos iconos, negarse a mitad dejaría uno puesto y el
# otro no, y el capitán no sabría cuál quedó.
puedeInstalar() { # puedeInstalar <icono>
  elegir "$1"
  if [ -e "$APP" ] && ! esNuestro "$APP"; then
    echo "ya hay algo en $APP y NO es este icono." >&2
    echo "no lo toco. Muévelo o renómbralo tú." >&2
    return 1
  fi
}

# La cabecera de cada guion del bundle: la raíz, el nombre y el guion de SU app (`printf %q`, así que
# un espacio en la ruta no parte el guion) y el PATH y la carpeta de node de ESTA instalación.
cabecera_horneada() {
  printf '#!/bin/sh\n'
  printf '# GENERADO por ops/instalar-icono.sh. No se edita a mano: se reinstala.\n'
  printf 'RAIZ=%q\n' "$RAIZ"
  printf 'NOMBRE=%q\n' "$NOMBRE"
  printf 'GUION_APP=%q\n' "$GUION_APP"
  printf 'LOG_POR_DEFECTO=%q\n' "$EJECUTABLE.log"
  printf 'PATH=%q\n' "$(path_lanzador)"
  printf 'DIR_NODE=%q\n' "$(dirname "$(command -v node)")"
  printf 'export PATH\n'
}

# El lanzador de siempre (sin ventana propia): abre el navegador. Lo escribe en el bundle `$CONT`.
lanzador_navegador() {
  LANZADOR="$CONT/MacOS/$EJECUTABLE"
  {
    cabecera_horneada
    cat <<'CUERPO'
# FC_DIALOGO / FC_LOG existen SÓLO para el falsador (misma convención que FC_ABRIR en
# ops/app.sh): sin ellas cada corrida de prueba le abriría un diálogo de verdad.
DIALOGO="${FC_DIALOGO:-}"
LOG="${FC_LOG:-${TMPDIR:-/tmp}/$LOG_POR_DEFECTO}"

# AVISAR ES EL REQUISITO (c). Sin terminal, `echo` no lo ve nadie: el mensaje tiene que ser un
# diálogo del sistema. El texto y el título viajan como ARGUMENTOS de osascript, jamás
# interpolados en el guion de AppleScript — una comilla en una ruta rompería el script y el
# aviso se perdería justo en el caso que existe para avisar.
avisar() {
  if [ -n "$DIALOGO" ]; then "$DIALOGO" "$1"; return; fi
  /usr/bin/osascript - "$1" "$NOMBRE" >/dev/null 2>&1 <<'APPLESCRIPT' || printf '%s\n' "$1" >&2
on run argv
  display dialog (item 1 of argv) with title (item 2 of argv) buttons {"Cerrar"} default button "Cerrar" with icon caution
end run
APPLESCRIPT
}

if [ ! -f "$RAIZ/$GUION_APP" ]; then
  avisar "No encuentro el repo donde estaba al instalar el icono:

$RAIZ

Se movió o se borró. Corre de nuevo ops/instalar-icono.sh desde la ruta nueva."
  exit 1
fi

# node está en la carpeta que se horneó al instalar. Si ya no (se actualizó o se movió), se DICE
# acá, en un diálogo, y no como «command not found» enterrado en el log.
if [ ! -x "$DIR_NODE/node" ]; then
  avisar "No encuentro node donde estaba al instalar el icono:

$DIR_NODE

Corre de nuevo ops/instalar-icono.sh desde la terminal."
  exit 1
fi

# UNA SOLA INSTANCIA — requisito (a). La decisión NO se toma acá: el `abrir` del guion de la app
# ya reconoce la app viva preguntándole al PROCESO y en ese caso sólo abre el navegador. Un
# chequeo propio sería una segunda definición del mismo hecho.
: > "$LOG"
nohup sh "$RAIZ/$GUION_APP" abrir >>"$LOG" 2>&1 &
HIJO=$!

# Esperar a que ESCUCHE, preguntándole a `estado` (otra vez, la misma definición y no una
# copia). Un `open` disparado antes de tiempo deja al capitán con una página en blanco.
# Y se sale APENAS se sabe: si el proceso que lanzamos ya murió y nadie escucha, esperar los
# 15 s completos es hacerle creer al capitán que todavía está cargando.
i=0
ESTADO=""
while [ "$i" -lt 150 ]; do
  ESTADO="$(sh "$RAIZ/$GUION_APP" estado 2>/dev/null || true)"
  case "$ESTADO" in
    ENCENDIDA*) exit 0 ;;
    "OCUPADO POR OTRO"*) break ;;
  esac
  kill -0 "$HIJO" 2>/dev/null || break
  sleep 0.1
  i=$((i + 1))
done

# EL ESTADO VA EN EL AVISO, no sólo el log. Cuando el puerto lo tiene un tercero se sale del
# bucle en la PRIMERA vuelta —antes de que el hijo alcance a escribir una línea—, así que un
# aviso hecho sólo de `tail` saldría vacío justo en ese caso.
avisar "No se pudo levantar «${NOMBRE}».

$ESTADO

$(tail -n 8 "$LOG" 2>/dev/null)

El detalle entero está en:
$LOG"
exit 1
CUERPO
  } > "$LANZADOR"
  chmod 755 "$LANZADOR"
}

instalarUno() { # instalarUno <icono>
  elegir "$1"
  local base="$TMP/$1"
  CONT="$base/$NOMBRE.app/Contents"
  mkdir -p "$CONT/MacOS" "$CONT/Resources"

  # ── el icono: fuente → maestro → los diez tamaños → .icns ──────────────────────────────
  node "scripts/$FUENTE.mjs" --salida "$base/maestro.png" >/dev/null
  SET="$base/$ICONO.iconset"
  mkdir -p "$SET"
  # La lista la declara `TAMANOS_ICONSET` en la fuente; acá se la pedimos en vez de
  # copiarla: `iconutil` aborta si falta uno y también si sobra uno.
  node -e '
    import("./scripts/lib/icono-base.mjs").then(({ TAMANOS_ICONSET }) => {
      for (const [archivo, lado] of TAMANOS_ICONSET) console.log(`${archivo} ${lado}`);
    });
  ' | while read -r ARCHIVO LADO; do
    sips -z "$LADO" "$LADO" "$base/maestro.png" --out "$SET/$ARCHIVO" >/dev/null
  done
  iconutil -c icns "$SET" -o "$CONT/Resources/$ICONO.icns"

  # ── la versión que declara el paquete: la INSTALADA (data/version-instalada.json), no un «1.0» ──
  VERSION_PAQUETE="$(node scripts/lib/version-paquete.mjs "${FC_DATOS:-$RAIZ/data}")"
  VERSION_CORTA="${VERSION_PAQUETE% *}"
  COMPILACION="${VERSION_PAQUETE#* }"

  # ── la ventana: scripts/ventana-mac compilada para ESTA arquitectura, macOS 12+ ──────────
  # Sin swiftc (o si no compila) se instala el lanzador de siempre, y se DICE: un icono que
  # cambia de comportamiento en silencio es el que luego nadie sabe explicar.
  VENTANA=0
  SIN_VENTANA=""
  if [ -n "${FC_SIN_SWIFTC:-}" ] || ! command -v swiftc >/dev/null 2>&1; then
    SIN_VENTANA="no encuentro swiftc"
  elif swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos12.0" scripts/ventana-mac/*.swift \
      -o "$CONT/MacOS/$EJECUTABLE"; then
    VENTANA=1
  else
    rm -f "$CONT/MacOS/$EJECUTABLE"
    SIN_VENTANA="no pude compilar la ventana de scripts/ventana-mac"
  fi
  if [ -n "$SIN_VENTANA" ]; then
    # `reinstalar` se va ANTES de tocar el paquete: la persona se queda con la ventana que tenía.
    if [ -n "${EXIGIR_VENTANA:-}" ]; then
      echo "$SIN_VENTANA: no rehago $APP, se queda el que hay." >&2
      exit 1
    fi
    echo "$SIN_VENTANA: dejo el lanzador de siempre (abre el navegador)." >&2
    [ "$SIN_VENTANA" != "no encuentro swiftc" ] ||
      echo "  para la ventana propia: xcode-select --install y vuelve a correr este guion." >&2
  fi

  # ── Info.plist ───────────────────────────────────────────────────────────────────────
  cat > "$CONT/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NOMBRE</string>
  <key>CFBundleDisplayName</key><string>$NOMBRE</string>
  <key>CFBundleIdentifier</key><string>$IDENTIFICADOR</string>
  <key>CFBundleExecutable</key><string>$EJECUTABLE</string>
  <key>CFBundleIconFile</key><string>$ICONO</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleShortVersionString</key><string>$VERSION_CORTA</string>
  <key>CFBundleVersion</key><string>$COMPILACION</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

  # ── el lanzador ──────────────────────────────────────────────────────────────────────
  # Se hornean la raíz, el nombre y el guion de SU app (`printf %q`, así que un espacio en la
  # ruta no parte el guion).
  if [ "$VENTANA" = 1 ]; then
    # Con ventana: `servidor` enciende la app y le entrega la entrada, `apagar` es `cerrar`.
    { cabecera_horneada; cat "$RAIZ/scripts/ventana-mac/servidor.sh"; } > "$CONT/MacOS/servidor"
    # `cerrar` mata lo que escuche en el puerto sin preguntar quién es: solo corre si `estado` dice que es finco.
    { cabecera_horneada; printf '%s\n' \
      'if sh "$RAIZ/$GUION_APP" estado 2>/dev/null | grep -q "^ENCENDIDA"; then exec sh "$RAIZ/$GUION_APP" cerrar; fi' \
      'exit 0'; } > "$CONT/MacOS/apagar"
    # `ofertas` lee la fuente local de versiones (sin red), `cambiar` es `ops/version.sh instalar|volver` y
    # `reinstalar` rehace este paquete con la versión que quedó instalada.
    { cabecera_horneada; cat "$RAIZ/scripts/ventana-mac/ofertas.sh"; } > "$CONT/MacOS/ofertas"
    { cabecera_horneada; cat "$RAIZ/scripts/ventana-mac/cambiar.sh"; } > "$CONT/MacOS/cambiar"
    { cabecera_horneada; cat "$RAIZ/scripts/ventana-mac/reinstalar.sh"; } > "$CONT/MacOS/reinstalar"
    # `datos` es `scripts/datos.mjs`: exportar e importar los datos desde «Tu registro».
    { cabecera_horneada; cat "$RAIZ/scripts/ventana-mac/datos.sh"; } > "$CONT/MacOS/datos"
    chmod 755 "$CONT/MacOS/servidor" "$CONT/MacOS/apagar" "$CONT/MacOS/ofertas" "$CONT/MacOS/cambiar" "$CONT/MacOS/reinstalar" "$CONT/MacOS/datos"
  else
    lanzador_navegador
  fi

  # Se cambia con dos renombres, no con `rm -rf`: el de antes sale ENTERO a `$base` (que se borra al salir) y, si
  # el nuevo no puede entrar, vuelve. Un borrado que la Mac corte a medias (sin permiso sobre la carpeta, con la
  # ventana corriendo desde ese paquete) dejaría un finco.app roto.
  [ ! -e "$APP" ] || mv "$APP" "$base/anterior.app"
  if ! mv "$base/$NOMBRE.app" "$APP"; then
    [ ! -e "$base/anterior.app" ] || mv "$base/anterior.app" "$APP"
    echo "no pude poner el $NOMBRE.app nuevo en $(dirname "$APP"): se queda el que había." >&2
    exit 1
  fi
  # Empujón a LaunchServices para que tome el icono nuevo sin esperar a que se le ocurra.
  touch "$APP"
  quitarViejos

  echo "LISTO: $APP (versión $VERSION_CORTA)"
  if [ "$VENTANA" = 1 ]; then
    echo "  doble clic abre «${NOMBRE}» en su propia ventana."
    echo "  para apagarla: ⌘Q (o el botón de la propia página)."
  else
    echo "  doble clic para abrir «${NOMBRE}» en el navegador."
    echo "  para apagarla: el botón de la propia página."
  fi
}

# EL NOMBRE DE ANTES: el bundle viejo (`Finanzas.app`) lleva el MISMO identificador, así que se
# reconoce con `esNuestro` y se quita; lo que coincide de nombre y no es nuestro no se toca.
quitarViejos() { # quitarViejos — sobre el icono ya elegido
  local n viejo
  for n in $NOMBRES_VIEJOS; do
    viejo="$ESCRITORIO/$n.app"
    [ -e "$viejo" ] || continue
    if esNuestro "$viejo"; then
      rm -rf "$viejo"
      echo "QUITADO (nombre de antes): $viejo"
    else
      echo "lo que hay en $viejo NO es este icono. No lo toco." >&2
    fi
  done
}

quitarUno() { # quitarUno <icono>
  elegir "$1"
  quitarViejos
  if [ ! -e "$APP" ]; then
    echo "no hay nada que quitar en $APP"
    return 0
  fi
  if ! esNuestro "$APP"; then
    echo "lo que hay en $APP NO es este icono. No lo toco." >&2
    return 1
  fi
  rm -rf "$APP"
  echo "QUITADO: $APP"
}

# ¿Cuáles? Sin nombre, los DOS; con nombre, sólo ése. Un nombre que no está en la tabla se
# rechaza ANTES de tocar nada (y en ESTE shell: dentro de un `$(…)` el uso se lo tragaría).
cuales() { # cuales <todos> [icono] → deja la lista en LISTA
  if [ -z "${2:-}" ]; then LISTA="$1"; return; fi
  elegir "$2" || uso
  LISTA="$2"
}

ACCION="${1:-instalar}"
case "$ACCION" in
  finanzas) cuales "$ICONOS" finanzas; ACCION=instalar; SOBRA="${2:-}" ;;
  huecos) retirado ;;
  instalar) [ "${2:-}" = huecos ] && retirado; cuales "$ICONOS" "${2:-}"; SOBRA="${3:-}" ;;
  quitar) cuales "$CONOCIDOS" "${2:-}"; SOBRA="${3:-}" ;;
  reinstalar) [ -n "${2:-}" ] || uso; PAQUETE="$2"; SOBRA="${3:-}" ;;
  *) uso ;;
esac
[ -z "$SOBRA" ] || uso

case "$ACCION" in
  instalar)
    exigir_version
    faltan_herramientas
    [ -d "$ESCRITORIO" ] || { echo "no existe el Escritorio: $ESCRITORIO" >&2; exit 1; }
    for c in $LISTA; do puedeInstalar "$c" || exit 1; done

    TMP="$(mktemp -d)"
    trap 'rm -rf "$TMP"' EXIT
    for c in $LISTA; do instalarUno "$c"; done
    echo "para sacar un icono: sh ops/instalar-icono.sh quitar"
    # El icono VIEJO de «Los Huecos» no se toca sin que se pida: se dice que sigue ahí y qué hace.
    elegir huecos
    if [ -e "$APP" ] && esNuestro "$APP"; then
      echo "sigue el icono viejo «Los Huecos»: ya abre"
      echo "«finco» en Tu registro. Para sacarlo:"
      echo "  sh ops/instalar-icono.sh quitar huecos"
    fi
    ;;

  quitar)
    FALLO=0
    for c in $LISTA; do quitarUno "$c" || FALLO=1; done
    exit "$FALLO"
    ;;

  reinstalar)
    # El destino es la carpeta donde ESTÁ el paquete (la persona pudo moverlo del Escritorio), y sólo se
    # rehace uno que ya es nuestro y se llama como el icono: `reinstalar` no pone uno nuevo.
    ESCRITORIO="$(dirname "$PAQUETE")"
    elegir finanzas
    if [ "$APP" != "$PAQUETE" ] || [ ! -d "$APP" ] || ! esNuestro "$APP"; then
      echo "no rehago $PAQUETE: no es un $NOMBRE.app de este icono." >&2
      exit 1
    fi
    EXIGIR_VENTANA=1
    exigir_version
    faltan_herramientas
    TMP="$(mktemp -d)"
    trap 'rm -rf "$TMP"' EXIT
    instalarUno finanzas
    ;;
esac
