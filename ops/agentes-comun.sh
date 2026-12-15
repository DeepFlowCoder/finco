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
# Info.plist is read as text and counts only when it is a whole plist (one root dict, balanced) whose ROOT dict holds a string
# `CFBundleIdentifier` equal to the identity `ops/dev/empaquetar.sh` writes. Anything this reader does not understand (binary,
# comments, fragments) is not finco's.
is_finco_node() {
  plist="${1%/Resources/bin/node}/Info.plist"
  [ -f "$plist" ] && ! grep -q '<!--' "$plist" 2>/dev/null || return 1
  [ "$(awk -v RS='<' '
    { tag = $0; sub(/>.*/, "", tag); text = $0; sub(/^[^>]*>/, "", text); sub(/[ \t\r\n]+$/, "", text) }
    tag ~ /^plist([ \t\r\n]|$)/ { inplist = 1; next }
    tag == "/plist" { closed = 1; next }
    tag == "dict" { if (!inplist || closed || (depth == 0 && roots++)) bad = 1; depth++; next }
    tag == "/dict" { depth--; next }
    depth == 1 && tag == "key" { want = (text == "CFBundleIdentifier"); next }
    depth == 1 && tag == "/key" { next }
    depth == 1 && want && tag == "string" { if (id == "") id = text; want = 0; next }
    depth == 1 { want = 0 }
    END { if (!bad && inplist && closed && roots == 1 && depth == 0) print id }
  ' "$plist" 2>/dev/null)" = "local.finco.instalable" ]
}

run_agent() {
  agent="$1"; shift
  case "${1:-}" in
    instalar|cambiar|estado|quitar|plist) ;;
    *) echo "uso: sh ops/$(basename "$0") instalar [días] | cambiar [días] | estado | quitar" >&2; return 2 ;;
  esac
  finco_node=""; plain_node=""
  # Every node on the PATH is looked at, none of them run: the first one that is finco's package wins, the first ordinary one is
  # kept for the commands that may use it, and a bundle that is not finco's is skipped.
  rest="$PATH:"
  while [ -n "$rest" ] && [ -z "$finco_node" ]; do
    dir="${rest%%:*}"; rest="${rest#*:}"
    [ -n "$dir" ] && [ -x "$dir/node" ] || continue
    case "$dir/node" in
      */Contents/Resources/bin/node) is_finco_node "$dir/node" && finco_node="$dir/node" ;;
      *) [ -n "$plain_node" ] || plain_node="$dir/node" ;;
    esac
  done
  if [ -z "$finco_node" ]; then
    folders="${FINCO_APLICACIONES:-${HOME:-/nonexistent}/Applications:/Applications}"
    rest="$folders:"
    while [ -n "$rest" ]; do
      folder="${rest%%:*}"; rest="${rest#*:}"
      if [ -n "$folder" ] && [ -x "$folder/finco.app/Contents/Resources/bin/node" ] && is_finco_node "$folder/finco.app/Contents/Resources/bin/node"; then finco_node="$folder/finco.app/Contents/Resources/bin/node"; break; fi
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
