# Sourced by ops/avisos.sh, ops/cfo.sh and ops/cfo-junta.sh; never run on its own. It runs `scripts/agentes.mjs`, the terminal
# entry of the library «Lo que corre solo» in Tu registro also uses (`scripts/lib/agentes-disco.mjs`), so the guards, the write
# lock and the recovery are the same in both. A `FINCO_CARPETA` that is already set is kept (it names the folder of use);
# otherwise the checkout that holds the wrapper is the folder.
#
# The node is finco's own, found without asking the terminal to have one on its PATH: the package's when the PATH already
# leads to it, else the one in the installed app (`finco.app` under `~/Applications` or `/Applications`; `FINCO_APLICACIONES`, a
# colon-separated list of folders, replaces that search), else whichever `node` the PATH has
# (which `scripts/agentes.mjs` accepts for `estado` and `quitar` but refuses for an install, naming the way out).
correr_agente() {
  agente="$1"; shift
  node_de_finco=""
  case "$(command -v node 2>/dev/null || true)" in */Contents/Resources/bin/node) node_de_finco="$(command -v node)" ;; esac
  if [ -z "$node_de_finco" ]; then
    carpetas="${FINCO_APLICACIONES:-${HOME:-/nonexistent}/Applications:/Applications}"
    resto="$carpetas:"
    while [ -n "$resto" ]; do
      carpeta="${resto%%:*}"; resto="${resto#*:}"
      if [ -n "$carpeta" ] && [ -x "$carpeta/finco.app/Contents/Resources/bin/node" ]; then node_de_finco="$carpeta/finco.app/Contents/Resources/bin/node"; break; fi
    done
  fi
  # The package's folder first on the PATH: the job gets the statement readers that live beside its node.
  case "$node_de_finco" in */Contents/Resources/bin/node) PATH="${node_de_finco%/*}:$PATH"; export PATH ;; esac
  [ -n "$node_de_finco" ] || node_de_finco="$(command -v node 2>/dev/null || true)"
  [ -n "$node_de_finco" ] || { echo 'no encuentro node: instala finco.app en Aplicaciones, o pon la carpeta Contents/Resources/bin de finco.app al inicio del PATH' >&2; return 1; }
  FINCO_CARPETA="${FINCO_CARPETA:-$RAIZ}" exec "$node_de_finco" "$RAIZ/scripts/agentes.mjs" "$agente" "$@"
}
