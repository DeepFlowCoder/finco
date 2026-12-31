# Lo comparten los programas de finco.app (`servidor`, `apagar`): ponen el entorno del paquete y,
# la primera vez o cuando el paquete trae otra versión, copian el código a la carpeta de uso.
# Se lee con `.`; antes de leerlo el programa fija PAQUETE (la carpeta finco.app).
#
# EL PAQUETE NUNCA SE ESCRIBE (lección de HUNT-77): una app arrastrada a Aplicaciones puede estar en un
# volumen de sólo lectura o quedar firmada, y escribir dentro la invalida. Todo lo que cambia (el libro,
# los estados, las sesiones, el caché de fuentes) vive en la carpeta de uso. El libro tiene que estar
# dentro del árbol del código que corre (scripts/lib/confinamiento.mjs): por eso el código se copia
# allí y se corre desde allí, no desde el paquete.
RES="$PAQUETE/Contents/Resources"
# A household made by «Crear otro hogar» carries its own finco.app inside its folder, so each household keeps the version it
# installed: that package opens its folder and no other. The package in Aplicaciones opens FINCO_CARPETA or ~/finco, and never
# a folder that has a finco.app of its own (it would copy its code over that household's version).
PADRE="$(dirname "$PAQUETE")"
PAQUETE_AJENO=""
if [ "$(basename "$PAQUETE")" = finco.app ] && { [ -f "$PADRE/.finco-instalado" ] || [ -f "$PADRE/.finco-hogar-nuevo" ]; }; then
  USO="$PADRE"
  if [ -n "${FINCO_CARPETA:-}" ] && [ "$(cd "$FINCO_CARPETA" 2>/dev/null && pwd -P)" != "$PADRE" ]; then
    PAQUETE_AJENO="este finco.app es el del hogar de $PADRE y no abre otra carpeta."
  fi
else
  USO="${FINCO_CARPETA:-$HOME/finco}"
  if [ -d "$USO/finco.app" ]; then PAQUETE_AJENO="el hogar de $USO se abre con su propio finco.app, el de su carpeta."; fi
fi
MARCA="$USO/.finco-instalado"

# Only what the package and the system bring: no Homebrew, nothing else the person installed. Tailscale is the one
# exception, since no package can carry it: `bin/tailscale` (instalador/tailscale.sh) runs the person's own.
export PATH="$RES/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export TESSDATA_PREFIX="$RES/tessdata"
export FC_VISION_BIN="$RES/bin/vision-ocr"
export FC_LLAVE_BIN="$RES/bin/llave-chip"
export FONTCONFIG_FILE="$USO/.finco-fuentes/fonts.conf"

# Returns 0 when this package may open its folder of use; otherwise says why on stderr.
carpeta_valida() {
  [ -z "$PAQUETE_AJENO" ] || { echo "$PAQUETE_AJENO" >&2; return 1; }
}

# Devuelve 0 con la carpeta de uso lista; si no, dice por qué en la salida de error.
preparar_uso() {
  carpeta_valida || return 1
  # A household still being made has no volume or kind yet: opening it would make an empty household in clear.
  [ ! -f "$USO/.finco-hogar-nuevo" ] || { echo "este hogar todavía se está creando: termínalo con «Terminar de crear» en «Tus hogares»." >&2; return 1; }
  copiar_codigo || return 1
  abrir_hogar
}

# The package's code in the folder of use, the first time or when the package brings another version. The household is not opened.
copiar_codigo() {
  carpeta_valida || return 1
  [ -d "$RES/codigo" ] && [ -f "$RES/version" ] || { echo "finco.app está incompleto: falta el código del paquete." >&2; return 1; }
  VERSION="$(cat "$RES/version")"
  # Which household of this Mac the folder is, asked of the package's own program BEFORE anything is created, replaced or opened:
  # a reserved or nested folder, or a package that knows rows but cannot run its program, stops here without touching the folder.
  VENTANA=""
  if [ -f "$RES/codigo/scripts/instalacion.mjs" ]; then
    IDENT_NODO="$RES/bin/node"; [ -x "$IDENT_NODO" ] || IDENT_NODO="$(command -v node 2>/dev/null || true)"
    [ -n "$IDENT_NODO" ] || { echo "no pude saber a qué hogar de esta Mac pertenece $USO: falta node; no se abre." >&2; return 1; }
    # The window's log name rides out of here: the folder's own copy of the program may be missing even though the package knows rows.
    VENTANA="$("$IDENT_NODO" "$RES/codigo/scripts/instalacion.mjs" campo ventana --raiz "$USO")" && [ -n "$VENTANA" ] || { echo "no pude saber a qué hogar de esta Mac pertenece $USO; no se abre." >&2; return 1; }
  fi
  mkdir -p "$USO" 2>/dev/null || { echo "no pude crear la carpeta de uso: $USO" >&2; return 1; }

  if [ ! -f "$MARCA" ] || [ "$(sed -n 1p "$MARCA")" != "$VERSION" ] || [ ! -d "$USO/scripts" ]; then
    NUEVO="$USO/.nuevo-$$"
    rm -rf "$NUEVO"
    mkdir "$NUEVO" && cp -R "$RES/codigo/." "$NUEVO/" || { rm -rf "$NUEVO"; echo "no pude copiar el código a $USO" >&2; return 1; }
    # A household in the single-unit layout (`hogar-actual`) opens only with code that knows it: older code would
    # find no ledger where it looks and create an empty one.
    if [ -f "$USO/hogar-actual" ] && [ ! -f "$NUEVO/scripts/lib/hogar-unidad.mjs" ]; then
      rm -rf "$NUEVO"; echo "este finco.app es anterior al formato del hogar de $USO y no lo abriría: usa uno más nuevo." >&2; return 1
    fi
    ENVIADO="$(shasum -a 256 "$NUEVO/perfiles.json" | cut -d' ' -f1)"
    HUELLA="$ENVIADO"
    # Lo que la persona le enseñó a perfiles.json se conserva: sólo se reemplaza si sigue siendo el de la versión anterior.
    if [ -f "$MARCA" ] && [ -f "$USO/perfiles.json" ]; then
      ANTERIOR="$(sed -n 2p "$MARCA")"
      if [ "$(shasum -a 256 "$USO/perfiles.json" | cut -d' ' -f1)" != "$ANTERIOR" ]; then
        cp "$USO/perfiles.json" "$NUEVO/perfiles.json"
        HUELLA="$ANTERIOR"
      fi
    fi
    # data/, config/, output/ y lo demás de la persona no se tocan: sólo se cambian estas raíces de código.
    for r in scripts db ops onboarding releases; do
      rm -rf "$USO/$r"
      # Las notas de versión (releases/) pueden faltar; el código, no.
      [ -d "$NUEVO/$r" ] || [ "$r" = releases ] || { echo "no pude poner $r en $USO" >&2; return 1; }
      [ -d "$NUEVO/$r" ] || continue
      mv "$NUEVO/$r" "$USO/$r" || { echo "no pude poner $r en $USO" >&2; return 1; }
    done
    mv -f "$NUEVO/perfiles.json" "$USO/perfiles.json"
    mv -f "$NUEVO/taxonomy.json" "$USO/taxonomy.json"
    # The code manifest goes with the code it describes, before the mark: the phone door reads it to prove the
    # version here, where there is no git. One left by another version names another tag and commit, so the
    # door refuses it; a package without one needs no cleanup.
    if [ -f "$RES/code-manifest.json" ]; then
      cp "$RES/code-manifest.json" "$USO/.finco-code-manifest.json" || { echo "no pude poner el manifiesto del código en $USO" >&2; return 1; }
    fi
    rm -rf "$NUEVO"
    printf '%s\n%s\n' "$VERSION" "$HUELLA" > "$MARCA"
  fi
}

# The household itself: its encrypted volume opened with a touch when it has one, and the folders its first use needs.
abrir_hogar() {
  # Donde la persona deja sus estados de cuenta; sin la carpeta, «Tu registro» avisa que no pudo leerlos.
  # An interrupted household migration is finished BEFORE anything creates a folder in data/ (`ruta` recovers first),
  # and the folder is made where the household lives now: a stray `data/estados_cuenta` beside a moved one would
  # make the next reopening refuse to mix the two.
  NODO="$RES/bin/node"; [ -x "$NODO" ] || NODO="$(command -v node 2>/dev/null || true)"
  # With the household in the encrypted volume, the window's launch is where the fingerprint is asked: before the first
  # household path is read, because a closed volume refuses it. Nothing here runs on its own (no agent calls this).
  if [ -n "$NODO" ] && [ -f "$USO/scripts/volumen.mjs" ]; then
    (cd "$USO" && "$NODO" scripts/volumen.mjs abrir --si-hace-falta) || { echo "no pude abrir el hogar cifrado en $USO" >&2; return 1; }
  fi
  if [ -n "$NODO" ] && [ -f "$USO/scripts/hogar-unidad.mjs" ]; then
    ESTADOS="$(cd "$USO" && "$NODO" scripts/hogar-unidad.mjs ruta data/estados_cuenta)" || { echo "no pude abrir el hogar en $USO" >&2; return 1; }
    case "$ESTADOS" in /*) ;; *) ESTADOS="$USO/$ESTADOS" ;; esac
    mkdir -p "$ESTADOS" || { echo "no pude crear la bandeja de estados en $USO" >&2; return 1; }
  elif [ -e "$USO/hogar-actual" ] || [ -e "$USO/hogar-migracion.json" ]; then
    echo "no pude abrir el hogar en $USO: falta el programa que lo recupera" >&2; return 1
  else
    mkdir -p "$USO/data/estados_cuenta"
  fi
  # El caché de fuentes de poppler va a la carpeta de uso: el paquete no se escribe.
  mkdir -p "$USO/.finco-fuentes"
  sed "s#@CACHE@#$USO/.finco-fuentes/cache#" "$RES/fonts.conf" > "$USO/.finco-fuentes/fonts.conf"
  cd "$USO" || return 1
}
