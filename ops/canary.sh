#!/bin/sh
# canary — instalar / verificar / desinstalar el canary diario de self-audit (launchd).
#
# POR QUÉ EXISTE. La plantilla trackeada (`ops/com.finanzas-control.self-audit.plist.plantilla`)
# no se instala sola: llenarla, copiarla a ~/Library y cargarla en launchd es una acción del capitán. El
# README lo documentaba a mano (cp + bootstrap) y nadie lo corrió: el canary llevó un mes
# sin ejecutarse y el silencio se leyó como salud. Esto lo reduce a UNA línea que cabe en
# una terminal angosta, y `estado` contesta si está vivo.
#
# Uso (una línea, sin variables):
#   sh ops/canary.sh instalar      # escribe el plist con la ruta de ESTA carpeta y lo carga
#   sh ops/canary.sh estado        # ¿cargado? + última línea del log (leak-safe)
#   sh ops/canary.sh correr        # corre ahora, sin esperar a las 09:00
#   sh ops/canary.sh desinstalar   # lo descarga y borra el plist
#
# `instalar` es fail-closed: si no hay wrapper ejecutable en esta carpeta, NO instala
# (un job cargado que falla a las 09:00 es el mismo silencio de antes, con plist puesto).

set -u

DOMAIN="gui/$(id -u)"
HERE="$(cd "$(dirname "$0")" && pwd -P)"
# The label and the program come from the same installation: this checkout (self-audit.mjs reads its own root the same way).
LABEL="$(node "$HERE/../scripts/instalacion.mjs" campo etiqueta-self-audit --raiz "$(cd "$HERE/.." && pwd -P)")" || exit 2
PLIST_SRC="$HERE/com.finanzas-control.self-audit.plist.plantilla"
PLIST_DST="$HOME/Library/LaunchAgents/$LABEL.plist"

# Ruta del wrapper dentro de un plist (el único `<string>…self-audit-cron.sh</string>`).
cron_de_plist() {
  sed -n 's|.*<string>\(.*self-audit-cron\.sh\)</string>.*|\1|p' "${1:-$PLIST_SRC}"
}

# Resolve @@RAIZ@@ at install time so the canary follows the active copy, not a previous one.
CRON_AQUI="$(cd "$HERE/.." && pwd -P)/scripts/self-audit-cron.sh"

# El wrapper hace `cd "$(dirname "$0")/.."`, así que loguea en el checkout AL QUE APUNTA EL
# PLIST (no necesariamente el checkout desde el que corre este script). El plist es la verdad:
# el instalado si lo hay; sin instalar, la carpeta de este script (la plantilla no nombra ninguna).
log_del_canary() {
  cron=""
  if [ -f "$PLIST_DST" ]; then cron="$(cron_de_plist "$PLIST_DST")"; fi
  if [ -n "$cron" ]; then
    echo "$(dirname "$(dirname "$cron")")/_audit/self-audit.log"
  else
    echo "$HERE/../_audit/self-audit.log"
  fi
}

esta_cargado() {
  launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1
}

uso() {
  cat <<'EOF'
uso: sh ops/canary.sh <instalar|estado|correr|desinstalar>
  instalar     escribe el plist en ~/Library/LaunchAgents con la ruta de ESTA carpeta y lo carga
               (si ya estaba cargado, lo recarga)
  estado       ¿está cargado? + última línea del log (leak-safe)
  correr       corre ahora (sin esperar al schedule de las 09:00)
  desinstalar  lo descarga y borra el plist
EOF
}

case "${1:-}" in
  instalar)
    if ! [ -f "$PLIST_SRC" ]; then echo "no existe la plantilla del plist: $PLIST_SRC"; exit 2; fi
    cron="$(cron_de_plist)"
    if [ -z "$cron" ] || ! [ -x "$CRON_AQUI" ]; then
      echo "no hay wrapper ejecutable en $CRON_AQUI (o el plist no nombra uno)."
      echo "corre esto desde el checkout que debe quedar vigilado (ahí tiene que existir scripts/self-audit-cron.sh)."
      exit 2
    fi
    mkdir -p "$HOME/Library/LaunchAgents"
    CRON_XML="$(printf '%s' "$CRON_AQUI" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g')"
    { while IFS= read -r linea; do
        case "$linea" in
          *@@RAIZ@@/scripts/self-audit-cron.sh\</string\>*) printf '    <string>%s</string>\n' "$CRON_XML" ;;
          *"<string>com.finanzas-control.self-audit</string>"*) printf '  <string>%s</string>\n' "$LABEL" ;;
          *) printf '%s\n' "$linea" ;;
        esac
      done < "$PLIST_SRC"; } > "$PLIST_DST.tmp" \
      && [ "$(cron_de_plist "$PLIST_DST.tmp")" = "$CRON_AQUI" ] && mv "$PLIST_DST.tmp" "$PLIST_DST" \
      || { rm -f "$PLIST_DST.tmp"; echo "no se pudo escribir el plist en $PLIST_DST"; exit 1; }
    # Un job ya cargado conserva la ruta con la que se cargó: se recarga para que tome la nueva.
    if esta_cargado; then
      launchctl bootout "$DOMAIN/$LABEL" || { echo "bootout FALLÓ al recargarlo."; exit 1; }
    fi
    if launchctl bootstrap "$DOMAIN" "$PLIST_DST"; then
      if esta_cargado; then
        echo "cargado OK: $DOMAIN/$LABEL"
      else
        echo "bootstrap salió bien pero no lo veo cargado; corre 'sh ops/canary.sh estado'."
        exit 1
      fi
    else
      echo "bootstrap FALLÓ (mira el error de launchd de arriba)."
      exit 1
    fi
    echo "corre a diario a las 09:00. Para verlo YA: sh ops/canary.sh correr"
    ;;
  estado)
    if [ -f "$PLIST_DST" ]; then
      echo "plist instalado: $PLIST_DST"
    else
      echo "plist NO instalado (falta $PLIST_DST)"
    fi
    if esta_cargado; then
      echo "launchd: CARGADO ($DOMAIN/$LABEL)"
    else
      echo "launchd: NO cargado"
    fi
    LOG="$(log_del_canary)"
    if [ -f "$LOG" ]; then
      echo "última corrida: $(tail -n 1 "$LOG")"
    else
      echo "última corrida: nunca (no hay $LOG)"
    fi
    ;;
  correr)
    if ! esta_cargado; then
      echo "NO está cargado; instálalo primero: sh ops/canary.sh instalar"
      exit 1
    fi
    if launchctl kickstart -p "$DOMAIN/$LABEL"; then
      LOG="$(log_del_canary)"
      echo "disparado. La línea nueva cae en $LOG (mírala con: sh ops/canary.sh estado)."
    else
      echo "kickstart FALLÓ (mira el error de launchd de arriba)."
      exit 1
    fi
    ;;
  desinstalar)
    if esta_cargado; then
      if launchctl bootout "$DOMAIN/$LABEL"; then
        echo "descargado de launchd."
      else
        echo "bootout FALLÓ (mira el error de launchd de arriba)."
        exit 1
      fi
    else
      echo "no estaba cargado en launchd."
    fi
    if [ -f "$PLIST_DST" ]; then
      rm "$PLIST_DST" && echo "plist borrado: $PLIST_DST"
    fi
    ;;
  *)
    uso
    exit 2
    ;;
esac
