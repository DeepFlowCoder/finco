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
# Info.plist is read as text and only the ROOT dict's `CFBundleIdentifier` counts (the identity `ops/dev/empaquetar.sh` writes,
# the same judgment `scripts/agentes.mjs` makes). A plist this reader does not understand (binary, comments) is not finco's.
is_finco_node() {
  plist="${1%/Resources/bin/node}/Info.plist"
  [ -f "$plist" ] && ! grep -q '<!--' "$plist" 2>/dev/null || return 1
  [ "$(awk -v RS='<' '
    { tag = $0; sub(/>.*/, "", tag); text = $0; sub(/^[^>]*>/, "", text); sub(/[ \t\r\n]+$/, "", text) }
    tag == "dict" { depth++; next }
    tag == "/dict" { depth--; next }
    depth == 1 && tag == "key" { want = (text == "CFBundleIdentifier"); next }
    depth == 1 && tag == "/key" { next }
    depth == 1 && want && tag == "string" { print text; exit }
    depth == 1 { want = 0 }
  ' "$plist" 2>/dev/null)" = "local.finco.instalable" ]
}

run_agent() {
  agent="$1"; shift
  finco_node=""
  case "$(command -v node 2>/dev/null || true)" in */Contents/Resources/bin/node) is_finco_node "$(command -v node)" && finco_node="$(command -v node)" ;; esac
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
  [ -n "$finco_node" ] || finco_node="$(command -v node 2>/dev/null || true)"
  [ -n "$finco_node" ] || { echo 'no encuentro node: instala finco.app en Aplicaciones, o pon la carpeta Contents/Resources/bin de finco.app al inicio del PATH' >&2; return 1; }
  FINCO_CARPETA="${FINCO_CARPETA:-$RAIZ}" exec "$finco_node" "$RAIZ/scripts/agentes.mjs" "$agent" "$@"
}
