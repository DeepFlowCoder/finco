-- 0040_dia_de_pago.sql — el DÍA DE PAGO de un préstamo y de un gasto fijo (SPEC-tablero§14-H D4,
-- E6 del asesor; PR 2 de SPEC-finanzas§documentos-PR, que lo ordena ANTES de la lectura).
--
-- Hasta acá el modelo no guardaba cuándo se paga un préstamo ni un gasto fijo: el calendario de
-- cortes los nombraba «sin fecha» (`prestamo-sin-dia-de-pago`, `gasto-fijo-sin-dia`) y ningún
-- veredicto del mes salía completo mientras existiera un préstamo. D4 decidió la forma: una
-- columna NULLABLE en cada tabla, un día del mes 1..31 (un 31 cae al último día real del mes por
-- `proximoDiaDelMes`, la ÚNICA definición de «cuándo cae ese día»).
--
-- ADITIVA y NULLABLE a propósito: ninguna fila cambia de valor y no hay backfill. NULL = el día no
-- se declaró, y el préstamo sigue nombrado «sin fecha» — jamás un día inventado. Reversión = la
-- columna se ignora.
--
-- `prestamo` y `gasto_fijo` están en TABLAS_MODELO: persistirModelo las BORRA y re-inserta en cada
-- re-proyección. Por eso el valor entra por el INSERT de la proyección (mismo criterio que
-- 0016/0024/0026), NO por un UPDATE suelto que moriría en el próximo set-*.

ALTER TABLE prestamo ADD COLUMN dia_pago INTEGER;
ALTER TABLE gasto_fijo ADD COLUMN dia_pago INTEGER;
