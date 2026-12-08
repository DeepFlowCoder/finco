-- 0002_tickets_init.sql — DDL de tickets/recibos a nivel ítem (SPEC-finanzas§ingesta-tickets).
--
-- PROVISIONAL (mismo criterio que 0001 / D4): SPEC-finanzas§2 sigue 🔄 (read-verify
-- de headers reales, C4-gated). Schema-driven; una migración futura reconcilia sin
-- reescribir el pipeline. Schema NO sensible → trackeado.
--
-- Grano distinto al de estado_cuenta/transaccion: ÍTEMS de despensa (no movimientos
-- bancarios). `comercio` y `fecha` los DECLARA la persona al ingreso — no se extraen del
-- header del ticket, que puede portar nombre/dirección del comprador (PII semántica
-- que el gate de forma no ataja). Solo líneas de ítem entran acá.

CREATE TABLE IF NOT EXISTS ticket (
  id             INTEGER PRIMARY KEY,
  comercio       TEXT NOT NULL,          -- declarado al ingreso (no extraído del header)
  fecha          TEXT NOT NULL,          -- YYYY-MM-DD declarada
  origen_sha256  TEXT NOT NULL,          -- huella del archivo/texto fuente (NO unique: re-foto difiere)
  ticket_hash    TEXT NOT NULL UNIQUE,   -- sha256(comercio|fecha|items normalizados): dedup de re-foto
  formato        TEXT NOT NULL,          -- 'texto' (vision/foto pendiente, Fase 2+)
  ingerido_en    TEXT NOT NULL,          -- ISO timestamp
  items          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ticket_item (
  id               INTEGER PRIMARY KEY,
  ticket_id        INTEGER NOT NULL REFERENCES ticket(id),
  descripcion      TEXT NOT NULL,        -- texto de la línea de ítem (ya filtrado por gramática)
  cantidad         INTEGER NOT NULL DEFAULT 1,
  importe_centavos INTEGER NOT NULL,     -- precio impreso de la línea (unidad-vs-total: diferido)
  moneda           TEXT NOT NULL DEFAULT 'MXN',
  linea_hash       TEXT NOT NULL,        -- sha256(origen|desc|cantidad|importe): idempotencia
  UNIQUE(ticket_id, linea_hash)
);

CREATE INDEX IF NOT EXISTS ix_ticket_item_ticket ON ticket_item(ticket_id);
