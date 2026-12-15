# Sourced by ops/avisos.sh, ops/cfo.sh and ops/cfo-junta.sh; never run on its own. It runs `scripts/agentes.mjs`, the terminal
# entry of the library «Lo que corre solo» in Tu registro also uses (`scripts/lib/agentes-disco.mjs`), so the guards, the write
# lock and the recovery are the same in both. A `FINCO_CARPETA` that is already set is kept (it names the folder of use);
# otherwise the checkout that holds the wrapper is the folder.
#
# The node is finco's own, found without asking the terminal to have one on its PATH: the package's when the PATH already
# leads to it, else the one in the installed app (`finco.app` under `~/Applications` or `/Applications`; `FINCO_APLICACIONES`, a
# colon-separated list of folders, replaces that search), else whichever `node` the PATH has
# (which `scripts/agentes.mjs` accepts for `estado` and `quitar` but refuses for an install, naming the way out).

# Whether a package node (`.../finco.app/Contents/Resources/bin/node`) is finco's. The candidate is never run to ask: its
# Info.plist is read with macOS's own reader (`plutil`, at its system path or `FINCO_PLUTIL`, never looked up on the PATH), and
# it counts only when the ROOT dict holds a STRING `CFBundleIdentifier` equal to the identity `ops/dev/empaquetar.sh` writes.
# The reader's whole output is compared (`raw` prints a value and one newline, and `-expect string` refuses a dict or a number),
# so a value with a newline of its own never matches. A plist the reader cannot parse, a key that is not at the root, or a Mac
# without the reader is not finco's. `FINCO_PLUTIL` must be an absolute path: a bare name would be checked in the current folder
# and then looked up on the PATH, so the tool tested would not be the tool run.
is_finco_node() {
  plist="${1%/Resources/bin/node}/Info.plist"
  plutil="${FINCO_PLUTIL:-/usr/bin/plutil}"
  case "$plutil" in /*) ;; *) return 1 ;; esac
  [ -f "$plist" ] && [ -x "$plutil" ] || return 1
  got="$("$plutil" -extract CFBundleIdentifier raw -expect string -o - "$plist" 2>/dev/null && printf x)" || return 1
  [ "$got" = "local.finco.instalable
x" ]
}

# The caller has checked the subcommand against its own usage line (`instalar`, `cambiar`, `estado`, `quitar`, and `plist` for the
# meeting only), before any program is looked for.
run_agent() {
  agent="$1"; shift
  finco_node=""; plain_node=""
  # Every node on the PATH is looked at, none of them run. A folder is resolved first (`pwd -P`), so a link or a `..` cannot hide
  # which application it is in, and only a regular executable file counts. The first node of a finco package wins; a bundle that
  # is not finco's is skipped and never kept as an ordinary node; the first ordinary one is kept for the commands that may use it.
  rest="$PATH:"
  while [ -n "$rest" ] && [ -z "$finco_node" ]; do
    dir="${rest%%:*}"; rest="${rest#*:}"
    [ -n "$dir" ] && dir="$(cd "$dir" 2>/dev/null && pwd -P)" || continue
    [ -f "$dir/node" ] && [ -x "$dir/node" ] || continue
    case "$dir" in
      *.app/Contents/Resources/bin) is_finco_node "$dir/node" && finco_node="$dir/node" ;;
      *) [ -n "$plain_node" ] || plain_node="$dir/node" ;;
    esac
  done
  if [ -z "$finco_node" ]; then
    folders="${FINCO_APLICACIONES:-${HOME:-/nonexistent}/Applications:/Applications}"
    rest="$folders:"
    while [ -n "$rest" ]; do
      folder="${rest%%:*}"; rest="${rest#*:}"
      if [ -n "$folder" ] && [ -f "$folder/finco.app/Contents/Resources/bin/node" ] && [ -x "$folder/finco.app/Contents/Resources/bin/node" ] && is_finco_node "$folder/finco.app/Contents/Resources/bin/node"; then finco_node="$folder/finco.app/Contents/Resources/bin/node"; break; fi
    done
  fi
  # The package's folder first on the PATH: the job gets the statement readers that live beside its node.
  case "$finco_node" in */Contents/Resources/bin/node) PATH="${finco_node%/*}:$PATH"; export PATH ;; esac
  # No finco package found: an install or a switch needs the package's node; the other commands may use an ordinary one.
  if [ -z "$finco_node" ]; then
    case "$1" in
      estado|quitar|plist) finco_node="$plain_node" ;;
      *) echo "instalar y cambiar necesitan el node de finco.app: instálala en Aplicaciones, o pon la carpeta Contents/Resources/bin de finco.app al inicio del PATH" >&2; return 1 ;;
    esac
  fi
  [ -n "$finco_node" ] || { echo 'no encuentro node: instala finco.app en Aplicaciones, o pon la carpeta Contents/Resources/bin de finco.app al inicio del PATH' >&2; return 1; }
  FINCO_CARPETA="${FINCO_CARPETA:-$RAIZ}" exec "$finco_node" "$RAIZ/scripts/agentes.mjs" "$agent" "$@"
}
