-- Número reclamado para el piso de caja de la etapa 3 del asesor.
-- Capitán 2026-11-11, «piso b», decisión piso-caja-cuentas; recibo 0342.
ALTER TABLE cuenta ADD COLUMN de_gasto INTEGER CHECK (de_gasto IS NULL OR de_gasto IN (0, 1));
