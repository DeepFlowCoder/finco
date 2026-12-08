#!/bin/sh
# Sólo el capitán instala/quita. No hay comando «correr» ni notificación al instalar.
set -eu
ETIQUETA=com.finanzas-control.avisos
DOMINIO="gui/$(id -u)"
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
DESTINO="${FC_LAUNCHAGENTS:-$HOME/Library/LaunchAgents}/$ETIQUETA.plist"
case "${1:-}" in
  instalar)
    DIAS="${2:-3}"
    case "$DIAS" in 1|2|3|4|5|6|7|8|9|10|11|12|13|14) ;; *) echo 'anticipación: de 1 a 14 días' >&2; exit 2;; esac
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1 || [ -e "$DESTINO" ]; then
      echo 'ya existe: revisa estado; para cambiarlo, quita primero' >&2; exit 1
    fi
    NODE="$(command -v node)"
    [ -f "$RAIZ/scripts/avisos.mjs" ] || exit 1
    mkdir -p "$(dirname "$DESTINO")"
    node --input-type=module - "$RAIZ" "$NODE" "$DIAS" "$DESTINO" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const [raiz, node, dias, destino] = process.argv.slice(2);
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const plantilla = readFileSync(`${raiz}/ops/com.finanzas-control.avisos.plist.plantilla`, 'utf8');
const texto = plantilla.replaceAll('@@RAIZ@@', xml(raiz)).replaceAll('@@NODE@@', xml(node)).replaceAll('@@DIAS@@', dias);
writeFileSync(destino, texto, { mode: 0o600, flag: 'wx' });
if (readFileSync(destino, 'utf8') !== texto) throw new Error('plist-no-verificado');
JS
    plutil -lint "$DESTINO"
    launchctl bootstrap "$DOMINIO" "$DESTINO"
    launchctl print "$DOMINIO/$ETIQUETA" >/dev/null
    echo 'Avisos instalados; primera revisión a las nueve. Permite notificaciones a osascript en macOS.'
    ;;
  estado)
    if [ -f "$DESTINO" ]; then echo 'plantilla instalada'; else echo 'plantilla ausente'; fi
    # Los días viven sólo en el plist instalado: se dicen para poder reinstalar con los mismos.
    if [ -f "$DESTINO" ]; then
      DIAS_PUESTOS="$(sed -n 's|.*<string>--dias</string><string>\([0-9]*\)</string>.*|\1|p' "$DESTINO")"
      [ -z "$DIAS_PUESTOS" ] || echo "anticipación: $DIAS_PUESTOS días"
    fi
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then echo 'launchd: cargado'; else echo 'launchd: no cargado'; fi
    ;;
  quitar)
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then
      launchctl bootout "$DOMINIO/$ETIQUETA"
    fi
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then echo 'no se pudo descargar' >&2; exit 1; fi
    if [ -f "$DESTINO" ]; then rm "$DESTINO"; fi
    [ ! -e "$DESTINO" ]
    echo 'Avisos retirados'
    ;;
  *) echo 'uso: sh ops/avisos.sh instalar [días] | estado | quitar' >&2; exit 2;;
esac
