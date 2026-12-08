#!/bin/sh
# El CFO de finco hace solo DOS actos reversibles (cargar lo que cuadra exacto, volver regla lo confirmado
# cinco veces) cuando este agente de launchd corre. Sólo el capitán lo instala y lo quita. No hay comando
# «correr» ni efecto al instalar: la primera pasada es a la hora puesta. Se deshace desde «Tu semana».
set -eu
ETIQUETA=com.finanzas-control.cfo
DOMINIO="gui/$(id -u)"
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
DESTINO="$HOME/Library/LaunchAgents/$ETIQUETA.plist"
case "${1:-}" in
  instalar)
    [ "$#" -eq 1 ] || { echo 'uso: sh ops/cfo.sh instalar | estado | quitar' >&2; exit 2; }
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1 || [ -e "$DESTINO" ]; then
      echo 'ya existe: revisa estado; para cambiarlo, quita primero' >&2; exit 1
    fi
    NODE="$(command -v node)"
    [ -f "$RAIZ/scripts/cfo.mjs" ] || exit 1
    mkdir -p "$(dirname "$DESTINO")"
    node --input-type=module - "$RAIZ" "$NODE" "$DESTINO" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const [raiz, node, destino] = process.argv.slice(2);
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const plantilla = readFileSync(`${raiz}/ops/com.finanzas-control.cfo.plist.plantilla`, 'utf8');
const texto = plantilla.replaceAll('@@RAIZ@@', xml(raiz)).replaceAll('@@NODE@@', xml(node));
writeFileSync(destino, texto, { mode: 0o600, flag: 'wx' });
if (readFileSync(destino, 'utf8') !== texto) throw new Error('plist-no-verificado');
JS
    plutil -lint "$DESTINO"
    launchctl bootstrap "$DOMINIO" "$DESTINO"
    launchctl print "$DOMINIO/$ETIQUETA" >/dev/null
    echo 'CFO instalado; primera pasada a las siete y media. Cada acto suyo se deshace desde Tu semana.'
    ;;
  estado)
    if [ -f "$DESTINO" ]; then echo 'plantilla instalada'; else echo 'plantilla ausente'; fi
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then echo 'launchd: cargado'; else echo 'launchd: no cargado'; fi
    ;;
  quitar)
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then
      launchctl bootout "$DOMINIO/$ETIQUETA"
    fi
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then echo 'no se pudo descargar' >&2; exit 1; fi
    if [ -f "$DESTINO" ]; then rm "$DESTINO"; fi
    [ ! -e "$DESTINO" ]
    echo 'CFO retirado'
    ;;
  *) echo 'uso: sh ops/cfo.sh instalar | estado | quitar' >&2; exit 2;;
esac
