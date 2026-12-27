-- 0054_estado_sin_cuadrar.sql — a statement the person loaded by their own decision although its
-- movements do not add up to the totals it prints (FINC-322, plan card plan-marca-sin-cuadrar).
-- One row per statement, written only by the load lane `--cargar-sin-cuadrar`; `decidido_por` admits
-- nothing but 'persona', so no other writer (the CFO, an automatic lane) can sign it.
CREATE TABLE IF NOT EXISTS estado_sin_cuadrar (
  id                  INTEGER PRIMARY KEY,
  estado_id           INTEGER NOT NULL UNIQUE REFERENCES estado_cuenta(id) ON DELETE CASCADE,
  diferencia_centavos INTEGER NOT NULL CHECK (diferencia_centavos <> 0),  -- sum read minus total printed, signed
  motivo              TEXT    NOT NULL CHECK (length(trim(motivo)) >= 10),
  csv_intentado       INTEGER NOT NULL CHECK (csv_intentado IN (0, 1)),   -- 1: the bank's CSV was tried and did not reconcile
  decidido_por        TEXT    NOT NULL CHECK (decidido_por = 'persona'),
  decidido_en         TEXT    NOT NULL                                    -- ISO, UTC
);
