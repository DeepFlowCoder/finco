-- 0003_categorizacion.sql — capa derivada de categorización (SPEC-finanzas§categorización).
--
-- PROVISIONAL (§2 sigue 🔄, C4-gated; mismo criterio que 0001/0002). Capa DERIVADA:
-- NO altera `transaccion` (provisional) — una fila por transacción categorizada,
-- re-ejecutable (INSERT OR REPLACE). Schema no sensible (categorías, no valores).

CREATE TABLE IF NOT EXISTS categorizacion (
  transaccion_id INTEGER PRIMARY KEY REFERENCES transaccion(id),
  categoria      TEXT NOT NULL,   -- id de taxonomy.json, o 'sin-categoria'
  meta           TEXT,            -- meta/proyecto mapeado (abstracto, sin monto)
  regla          TEXT             -- la regla que hizo match (trazabilidad)
);

CREATE INDEX IF NOT EXISTS ix_categorizacion_categoria ON categorizacion(categoria);
