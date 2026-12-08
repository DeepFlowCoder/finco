# `verificar-tarjeta.sh` se movió a `docs/superado/`

El atajo de shell `scripts/verificar-tarjeta.sh` (señalar tasa, corte y pago de una tarjeta en
un solo paso) quedó **superado**: su trabajo lo hace hoy `sh ops/dev/senalar-ocr.sh`
(`tasa` · `corte` · `pago` · `cat` · `pago_minimo`), que pregunta en tu terminal lo que el
agente no puede saber y arma la línea larga de `señalar.mjs` por vos.

El archivo original se conserva en `docs/superado/verificar-tarjeta.sh` (con su entrada en
`docs/superado/README.md`). La regla de esa carpeta: no se borra, se archiva con el "qué lo
reemplazó".
