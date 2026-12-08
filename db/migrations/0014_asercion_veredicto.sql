-- 0014_asercion_veredicto — SPEC-F2§B10: la aserción aprende el veredicto `descuadre-explicable`.
--
-- El residuo diagnosticado del trío `falta` (dirección + clase + residual en centavos) se persiste
-- JUNTO a la aserción para que la re-verificación de F1 acepte el tipo ESTABLE (residual que cambia
-- ⇒ ROJO). Columnas NULLABLE: la inmensa mayoría de aserciones son `ok` y no llevan veredicto.
-- El residual es INTERNO (centavos) — se compara y se persiste, jamás se imprime sin --montos.

ALTER TABLE asercion_saldo ADD COLUMN veredicto_tipo TEXT;       -- NULL | 'descuadre-explicable'
ALTER TABLE asercion_saldo ADD COLUMN veredicto_direccion TEXT;  -- NULL | 'sobra' | 'falta'
ALTER TABLE asercion_saldo ADD COLUMN residual_centavos INTEGER; -- NULL salvo tipificada
