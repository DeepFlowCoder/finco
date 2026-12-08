-- Número reclamado para los apartados anuales de la etapa 3 del asesor.
-- GO del capitán 2026-11-05, D-R3; recibo 0342.
-- Aditiva: NULL conserva el contrato mensual previo; no se inventa un mes anual.
ALTER TABLE gasto_fijo ADD COLUMN periodicidad TEXT
  CHECK (periodicidad IS NULL OR periodicidad IN ('mensual', 'anual'));
ALTER TABLE gasto_fijo ADD COLUMN mes_de_pago INTEGER
  CHECK (mes_de_pago IS NULL OR (mes_de_pago BETWEEN 1 AND 12));
