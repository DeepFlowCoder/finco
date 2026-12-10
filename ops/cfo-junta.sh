#!/bin/sh
# La junta semanal del CFO de finco se hace sola cuando este agente de launchd corre: los lunes a las 8:00,
# después de la pasada de las 7:30 del CFO de reglas (`ops/cfo.sh`). Corre `scripts/cfo-junta.mjs`, que lanza
# `claude` por el mismo camino de «Tu semana» y deja la última junta en data/asesor/ (SPEC-finanzas§asesor-A9,
# FC-Entry 080). Sólo el capitán lo instala y lo quita. No hay comando «correr» ni efecto al instalar: la
# primera junta es a la hora puesta, y gasta de sus 60 sobres al mes (a lo más 8 por junta).
set -eu
ETIQUETA=com.finanzas-control.cfo-junta
DOMINIO="gui/$(id -u)"
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
DESTINO="$HOME/Library/LaunchAgents/$ETIQUETA.plist"
USO='uso: sh ops/cfo-junta.sh instalar | estado | quitar'

# EL PATH SE HORNEA, como el del icono (ops/instalar-icono.sh, recibo 0304): launchd da el mínimo
# (/usr/bin:/bin:/usr/sbin:/sbin), donde ni node ni claude están. La carpeta de cada uno, tal como la ve
# ESTA terminal al instalar, y después las del sistema.
path_de_la_junta() {
  out=""
  for c in node claude; do
    d="$(command -v "$c" 2>/dev/null)" || continue
    d="$(dirname "$d")"
    case ":$out:" in *":$d:"*) ;; *) out="${out:+$out:}$d" ;; esac
  done
  for d in /usr/bin /bin /usr/sbin /sbin; do
    case ":$out:" in *":$d:"*) ;; *) out="${out:+$out:}$d" ;; esac
  done
  printf '%s' "$out"
}

# Con $1 escribe el plist ahí (exclusivo, 0600); sin $1 lo imprime. Lo que se imprime es lo que se instalaría.
renderizar() {
  NODE="$(command -v node)"
  node --input-type=module - "$RAIZ" "$NODE" "$(path_de_la_junta)" "${1:-}" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const [raiz, node, path, destino] = process.argv.slice(2);
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const plantilla = readFileSync(`${raiz}/ops/com.finanzas-control.cfo-junta.plist.plantilla`, 'utf8');
const texto = plantilla.replaceAll('@@RAIZ@@', xml(raiz)).replaceAll('@@NODE@@', xml(node)).replaceAll('@@PATH@@', xml(path));
if (!destino) { process.stdout.write(texto); process.exit(0); }
writeFileSync(destino, texto, { mode: 0o600, flag: 'wx' });
if (readFileSync(destino, 'utf8') !== texto) throw new Error('plist-no-verificado');
JS
}

case "${1:-}" in
  instalar)
    [ "$#" -eq 1 ] || { echo "$USO" >&2; exit 2; }
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1 || [ -e "$DESTINO" ]; then
      echo 'ya existe: revisa estado; para cambiarlo, quita primero' >&2; exit 1
    fi
    command -v node >/dev/null 2>&1 || { echo 'no encuentro node' >&2; exit 1; }
    # Sin claude en el PATH, la junta moriría cada lunes sin que nadie lo viera.
    command -v claude >/dev/null 2>&1 || { echo 'no encuentro el programa claude: instálalo e inicia sesión, y vuelve a instalar' >&2; exit 1; }
    [ -f "$RAIZ/scripts/cfo-junta.mjs" ] || exit 1
    mkdir -p "$(dirname "$DESTINO")"
    renderizar "$DESTINO"
    plutil -lint "$DESTINO"
    launchctl bootstrap "$DOMINIO" "$DESTINO"
    launchctl print "$DOMINIO/$ETIQUETA" >/dev/null
    echo 'Junta del CFO instalada; la primera, el lunes a las ocho. Gasta hasta 8 de tus 60 sobres al mes por junta.'
    ;;
  estado)
    [ "$#" -eq 1 ] || { echo "$USO" >&2; exit 2; }
    if [ -f "$DESTINO" ]; then echo 'plantilla instalada'; else echo 'plantilla ausente'; fi
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then echo 'launchd: cargado'; else echo 'launchd: no cargado'; fi
    ;;
  quitar)
    [ "$#" -eq 1 ] || { echo "$USO" >&2; exit 2; }
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then
      launchctl bootout "$DOMINIO/$ETIQUETA"
    fi
    if launchctl print "$DOMINIO/$ETIQUETA" >/dev/null 2>&1; then echo 'no se pudo descargar' >&2; exit 1; fi
    if [ -f "$DESTINO" ]; then rm "$DESTINO"; fi
    [ ! -e "$DESTINO" ]
    echo 'Junta del CFO retirada'
    ;;
  plist)
    [ "$#" -eq 1 ] || { echo "$USO" >&2; exit 2; }
    renderizar
    ;;
  *) echo "$USO" >&2; exit 2;;
esac
