-- 0042_pago_mensual_prestamo.sql — la MENSUALIDAD que el CONTRATO de un préstamo imprime
-- (SPEC-finanzas§documentos-6, PR 5 de §documentos-PR; GO del capitán 2026-10-08,
-- «pago-contractual-donde» = (a)).
--
-- Hasta acá el modelo no guardaba la mensualidad: la ÚNICA que existía era la DERIVADA
-- (`pagoMensualPrestamo`, cuota fija sobre saldo, tasa y plazo restante). La letra pide CRUZARLA
-- contra la del contrato y decir la discrepancia («distinto del contrato»), NUNCA reemplazarla
-- sola: la derivada sigue siendo la que entra a los compromisos, a las ventanas y a la simulación.
-- Esta columna es la otra mitad del cruce, y nada más.
--
-- ADITIVA y NULLABLE: ninguna fila cambia y no hay backfill. NULL = el contrato no se leyó (o no
-- se tecleó), y no hay cruce que decir. Reversión = la columna se ignora.
--
-- `prestamo` está en TABLAS_MODELO: el valor entra por el INSERT de la proyección (criterio de
-- 0016/0024/0026/0040), NO por un UPDATE suelto que moriría en el próximo set-*.

ALTER TABLE prestamo ADD COLUMN pago_mensual_centavos INTEGER;
