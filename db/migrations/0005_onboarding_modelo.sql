-- 0005_onboarding_modelo.sql — entidades del modelo del hogar (SPEC-onboarding§modelo).
--
-- Cierra el SCHEMA de `SPEC-finanzas§2` (que estaba 🔄 esperando el read-verify de headers):
-- el onboarding por entrevista ES ese read-verify. DDL trackeado (schema no sensible); los
-- DATOS (nombres, saldos, tasas) viven en `ledger.sqlite` (gitignored, on-device).
--
-- PROVISIONAL (mismo criterio que 0001–0004). El intake Fase 1 (texto) siembra participante/
-- meta/perfil (campos simples); el detalle TIPADO por-tarjeta/préstamo (centavos, día de corte)
-- entra por §mantenimiento (`deuda set-tarjeta`, paso 4). `titular` = participante NULLABLE
-- (NULL = mancomunado, §titularidad).

CREATE TABLE IF NOT EXISTS participante (
  id         INTEGER PRIMARY KEY,
  nombre     TEXT NOT NULL,
  laboral    TEXT,
  sesion_id  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS perfil (
  id           INTEGER PRIMARY KEY,
  sesion_id    TEXT NOT NULL UNIQUE,
  dependientes TEXT,
  ingreso_fijo TEXT,            -- capturado como texto en Fase 1; tipado por §mantenimiento
  ingreso_variable TEXT,
  ingreso_variable_cadencia TEXT,
  caja_chica   TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  id             INTEGER PRIMARY KEY,
  descripcion    TEXT NOT NULL,
  target_centavos INTEGER,       -- NULL hasta §mantenimiento (meta update)
  deadline       TEXT,           -- NULL hasta §mantenimiento
  sesion_id      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tarjeta (
  id             INTEGER PRIMARY KEY,
  participante_id INTEGER REFERENCES participante(id), -- NULL = mancomunada (§titularidad)
  saldo_centavos  INTEGER,
  limite_centavos INTEGER,
  tasa            TEXT,
  corte           INTEGER,       -- día de corte
  pago            INTEGER,       -- día de pago
  msi             TEXT,
  sesion_id       TEXT
);

CREATE TABLE IF NOT EXISTS prestamo (
  id             INTEGER PRIMARY KEY,
  participante_id INTEGER REFERENCES participante(id),
  monto_centavos  INTEGER,
  plazo           TEXT,
  tasa            TEXT,
  sesion_id       TEXT
);

CREATE INDEX IF NOT EXISTS ix_tarjeta_titular ON tarjeta(participante_id);
