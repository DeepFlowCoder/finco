-- 0012_cuenta_saldo — el lado del ACTIVO entra al modelo (SPEC-F1§B1).
--
-- `cuenta` está en TABLAS_MODELO: persistirModelo la borra y re-inserta en cada
-- re-proyección. Por eso el valor entra POR LA PROYECCIÓN (INSERT de persistirModelo),
-- NO por un UPDATE suelto — un UPDATE moriría en el siguiente set-* (la trampa que la
-- migración 0009 resolvió para `retirada` sobre `tarjeta`). Esta columna sólo declara
-- el slot; el valor lo escribe la proyección.

ALTER TABLE cuenta ADD COLUMN saldo_centavos INTEGER;
