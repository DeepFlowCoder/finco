#!/usr/bin/env bash
# self-audit-cron.sh — corre el harness self-audit periódicamente (launchd/cron).
# Materializa el "periódico" de SPEC-finanzas§self-audit. Append-log en _audit/
# (gitignored). LOUD on failure: notificación macOS + exit 1 (para que una
# degradación silenciosa del gate o un recibo inválido NO pase desapercibido).
#
# node: $FC_NODE, o el primero que aparezca en /opt/homebrew/bin, /usr/local/bin o el PATH
# (launchd no hereda el PATH del shell). Sin ninguno, ALARMA: el silencio sería la falla.
# PATH: launchd da /usr/bin:/bin:...; self-audit lanza `node` y `pdfinfo` por nombre
# y sin esto cada hijo falla con ENOENT y cuenta como rojo.
# Args extra a node: $FC_SELF_AUDIT_ARGS (solo para probar el camino de fallo).
set -uo pipefail
cd "$(dirname "$0")/.." || exit 3
mkdir -p _audit
ts="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
NODE="${FC_NODE:-}"
if [ -z "$NODE" ]; then
  for c in /opt/homebrew/bin/node /usr/local/bin/node "$(command -v node 2>/dev/null)"; do
    if [ -n "$c" ] && [ -x "$c" ]; then NODE="$c"; break; fi
  done
fi
if [ -z "$NODE" ] || [ ! -x "$NODE" ]; then
  echo "$ts  self-audit ALARMA (no encuentro node: fija FC_NODE)" >> _audit/self-audit.log
  osascript -e 'display notification "self-audit FALLÓ — no encuentro node" with title "finco"' 2>/dev/null || true
  exit 1
fi
export PATH="$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

if "$NODE" scripts/self-audit.mjs --quiet ${FC_SELF_AUDIT_ARGS:-} >> _audit/self-audit.log 2>&1; then
  echo "$ts  self-audit OK" >> _audit/self-audit.log
  exit 0
else
  code=$?
  echo "$ts  self-audit ALARMA (exit $code)" >> _audit/self-audit.log
  osascript -e 'display notification "self-audit FALLÓ — revisa _audit/self-audit.log" with title "finco"' 2>/dev/null || true
  exit 1
fi
