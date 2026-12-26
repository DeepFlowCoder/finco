#!/bin/sh
# Harness `servidor` whose household is in the encrypted volume and opens with a slow touch: it prints the lines
# `scripts/volumen.mjs abrir` prints when the open starts and once the household is open (given by the test, which reads
# them from `LINEAS_DE_APERTURA`), with the touch's seconds between them. Then it serves like `servidor-falso.sh`, or, with
# FC_TRAS_HUELLA=nada, prints no entry link and ends after FC_HUELLA_S more seconds.
echo "${FC_LINEA_EMPIEZA:?}"
sleep "${FC_HUELLA_S:?}"
echo "${FC_LINEA_ABIERTO:?}"
if [ "${FC_TRAS_HUELLA:-}" = nada ]; then
  sleep "$FC_HUELLA_S"
  exit 1
fi
exec sh "$(dirname "$0")/servidor-falso.sh"
