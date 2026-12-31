#!/bin/sh
# `datos` for the window harness: runs the REAL `scripts/datos.mjs` of a synthetic tree (a copy of the code with made-up
# data, built by `preparar-datos.mjs`), so the window is exercised against the program's true answers.
# It logs the subcommand and whether the fake server was still listening in $FC_ESTADO_VERSION/datos.log. Flags there:
#   en-uso      the synthetic tree holds data (otherwise it is emptied before each run, except `aviso-destino`)
#   primera-vez the tree holds only the empty ledger a fresh install's first open makes; it is made before the look
#               (`inspeccionar`) and the import finds it as the look left it
#   aviso-falla `aviso-destino` fails (the one stand-in: the real program has no cheap way to fail there)
#   recuperacion-activo / recuperacion-indeterminado
#               `importar` runs the real importer stopped after the pointer changed, or with a pointer that cannot be told
#               (`importar-a-medias.mjs`): the two answers of a recovery that stays pending
#   copias-falsas  `copias` lists two invented copies and `borrar-copia` answers done (logging its id): the window's button flow
#               is what is observed, the real deletion is the Node suite's
#   contador    the tree holds the invented household of the accountant's package (two people, a year of statements)
# Two stand-ins, both only about the surroundings: HOME is the synthetic one (so a folder under it can «sync»), and
# `lsof` answers «nobody listens on 8096» (the harness's fake server listens elsewhere; a real finco on this Mac must
# not make the harness refuse to import).
E="${FC_ESTADO_VERSION:?}"
A="$E/arbol"
vivo=1; lsof -nP -tiTCP:"${PUERTO_FALSO:?}" -sTCP:LISTEN >/dev/null 2>&1 && vivo=0
[ "$1" = exportar ] && echo "exportar ${3:-?}" >>"$E/argumentos.log"
[ "$1" = contador ] && echo "contador ${3:-?} ${4:-?} ${5:-?}" >>"$E/argumentos.log"
echo "sub=$1 servidor-escuchando=$([ $vivo = 0 ] && echo si || echo no)" >>"$E/datos.log"
if [ "$1" = aviso-destino ] && [ -f "$E/aviso-falla" ]; then echo '{"ok":false,"codigo":"datos-fallo","texto":"No se pudo completar."}'; exit 1; fi
if [ -f "$E/copias-falsas" ]; then
  case "$1" in
    copias) echo '{"ok":true,"copias":2,"lista":[{"id":"00000000-0000-4000-8000-0000000000a1","fecha":"3 mar 2026"},{"id":"00000000-0000-4000-8000-0000000000b2","fecha":"9 abr 2026"}]}'; exit 0 ;;
    borrar-copia) echo "borrar-copia $2" >>"$E/argumentos.log"; echo '{"ok":true,"limpieza":true}'; exit 0 ;;
  esac
fi
# A tree that could not be prepared stops the chain: nothing after it may run on whatever the tree was left as.
preparar() { node "$E/preparar-datos.mjs" "$@" >/dev/null || { echo '{"ok":false,"codigo":"datos-fallo","texto":"El arnés no pudo preparar el árbol sintético."}'; exit 1; }; }
if [ "$1" != aviso-destino ]; then
  if [ -f "$E/contador" ]; then preparar contador "$A"
  elif [ -f "$E/en-uso" ]; then preparar poblar "$A"
  elif [ -f "$E/primera-vez" ]; then [ "$1" = inspeccionar ] && preparar primera-vez "$A"
  else preparar vaciar "$A"; fi
fi
mkdir -p "$E/shim"
cat >"$E/shim/lsof" <<'SHIM'
#!/bin/sh
case "$*" in *:8096*) exit 1 ;; esac
exec /usr/sbin/lsof "$@"
SHIM
chmod +x "$E/shim/lsof"
for caso in activo indeterminado; do
  if [ "$1" = importar ] && [ -f "$E/recuperacion-$caso" ]; then
    # What the importer printed is kept apart: the harness compares what the window shows with it, not with a copy typed in the test.
    salida=$(HOME="$E/casa" PATH="$E/shim:$PATH" node "$E/importar-a-medias.mjs" "$caso" "$A" "$2" "$3"); rc=$?
    printf '%s\n' "$salida" >"$E/salida-recuperacion.json"
    printf '%s\n' "$salida"
    exit $rc
  fi
done
HOME="$E/casa" PATH="$E/shim:$PATH" exec node "$A/scripts/datos.mjs" "$@"
