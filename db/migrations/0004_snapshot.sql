-- 0004_snapshot.sql — snapshots point-in-time derivados (SPEC-finanzas§reconciliación).
--
-- PROVISIONAL (§2 sigue 🔄, C4-gated; mismo criterio que 0001–0003). Los snapshots son
-- APPEND-ONLY: cada corrida inserta un snapshot inmutable + sus líneas — jamás se
-- actualiza (disciplina de canon aplicada al estado financiero). El schema NO es
-- sensible (nombres de campo); los MONTOS que contiene sí → viven en `ledger.sqlite`
-- (gitignored), nunca trackeados.

CREATE TABLE IF NOT EXISTS snapshot (
  id                   INTEGER PRIMARY KEY,
  fecha                TEXT NOT NULL,   -- point-in-time (as-of) YYYY-MM-DD
  generado_en          TEXT NOT NULL,   -- ISO timestamp
  neto_centavos        INTEGER NOT NULL,
  ingreso_centavos     INTEGER NOT NULL,
  gasto_centavos       INTEGER NOT NULL, -- negativo (suma de cargos)
  recuperable_centavos INTEGER NOT NULL DEFAULT 0,
  n_transacciones      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS snapshot_linea (
  id                   INTEGER PRIMARY KEY,
  snapshot_id          INTEGER NOT NULL REFERENCES snapshot(id),
  categoria            TEXT NOT NULL,
  tipo                 TEXT NOT NULL,   -- ingreso | gasto | (sin-categoria)
  total_centavos       INTEGER NOT NULL,
  presupuesto_centavos INTEGER,         -- target (si la categoría es presupuestable)
  variance_centavos    INTEGER          -- gastado − target (gasto); null si sin presupuesto
);

CREATE INDEX IF NOT EXISTS ix_snapshot_linea_snapshot ON snapshot_linea(snapshot_id);
