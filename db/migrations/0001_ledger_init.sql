-- 0001_ledger_init.sql — DDL del ledger normalizado (SPEC-finanzas§ingesta).
--
-- PROVISIONAL (no congelado). SPEC-finanzas§2 sigue 🔄: su condición de cierre es
-- el read-verify de los headers de columna REALES (hoy CORROBORADO), y C4 lo
-- bloquea (finanzas-datos read-only hasta backup verificado). Este schema se
-- deriva de fixtures SINTÉTICOS; cuando C4 abra y §2 cierre, una migración 000N
-- futura reconcilia columnas SIN reescribir el pipeline (ingesta es schema-driven).
-- El schema NO es sensible (nombres de campo, no valores) → trackeado.

-- Provenance del estado de cuenta ingerido (un archivo = una fila).
CREATE TABLE IF NOT EXISTS estado_cuenta (
  id             INTEGER PRIMARY KEY,
  institucion    TEXT NOT NULL,
  periodo        TEXT NOT NULL,                 -- YYYY-MM (declarado en custodia)
  archivo        TEXT NOT NULL,                 -- basename del fuente
  origen_sha256  TEXT NOT NULL UNIQUE,          -- huella del archivo (dedup a nivel estado)
  formato        TEXT NOT NULL,                 -- 'csv' (pdf pendiente, Fase 1+)
  ingerido_en    TEXT NOT NULL,                 -- ISO timestamp
  filas          INTEGER NOT NULL DEFAULT 0     -- conteo de transacciones cargadas
);

-- Ledger de transacciones normalizadas (una fila = un movimiento).
CREATE TABLE IF NOT EXISTS transaccion (
  id             INTEGER PRIMARY KEY,
  estado_id      INTEGER NOT NULL REFERENCES estado_cuenta(id),
  fecha          TEXT NOT NULL,                 -- YYYY-MM-DD (fecha de operación)
  descripcion    TEXT NOT NULL,                 -- texto crudo del movimiento
  monto_centavos INTEGER NOT NULL,              -- entero con signo: (-) cargo / (+) abono
  moneda         TEXT NOT NULL DEFAULT 'MXN',
  saldo_centavos INTEGER,                       -- opcional (si el estado lo trae)
  estado         TEXT NOT NULL DEFAULT 'liquidada', -- 'pendiente'/'recibida' → cláusulas futuras
  linea_hash     TEXT NOT NULL,                 -- sha256(origen|fecha|desc|monto): idempotencia
  UNIQUE(estado_id, linea_hash)                 -- re-ingerir el mismo estado no duplica
);

CREATE INDEX IF NOT EXISTS ix_transaccion_estado ON transaccion(estado_id);
CREATE INDEX IF NOT EXISTS ix_transaccion_fecha  ON transaccion(fecha);
