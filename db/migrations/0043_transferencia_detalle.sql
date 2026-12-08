-- 0043_transferencia_detalle.sql — A DÓNDE fue una transferencia de SALIDA, leído de los renglones
-- que el estado de `santander-débito` imprime DEBAJO del movimiento (recibo 0327; PR-4 del informe
-- del lado contradicho, D4 = (a) del capitán, 2026-10-09).
--
-- El texto del movimiento dice POR DÓNDE salió el dinero (`PAGO TRANSFERENCIA SPEI HORA …`); el
-- destino lo imprime el banco en renglones sin fecha ni importe que la ingesta tiraba (recibo 0325
-- lo midió). Esta tabla los guarda APARTE: `transaccion.descripcion` y `linea_hash` NO cambian
-- (cambiarlos dejaría huérfanos los overrides, que van por `linea_hash`, y rompería la idempotencia
-- de re-ingerir).
--
-- MINIMIZADA POR CONSTRUCCIÓN, NO POR DISCIPLINA DEL LLAMADOR:
--   · de la cuenta destino, SÓLO la TERMINACIÓN de 4 dígitos (CHECK; el mismo criterio que 0036);
--   · el RFC no tiene columna; la clave de rastreo tampoco: sólo si el estado la imprimió (0/1);
--   · el beneficiario es un nombre de persona o empresa: vive sólo aquí, en el libro local, y
--     ninguna superficie lo imprime (las CLI dicen conteos).
-- `lectura` dice si se leyó de la capa de texto o por OCR (un dígito de OCR puede estar mal leído:
-- quien la consuma decide cuánto le cree). `fuente`: la ingesta o el relleno de lo ya ingerido.
--
-- La fila cuelga de SU movimiento por la identidad que el libro ya tiene, `(estado_id, linea_hash)`
-- (UNIQUE en `transaccion`), con ON DELETE CASCADE; `borrarEstado` además la borra explícita (la
-- lección de §D1: no depender de que la base tenga las FK encendidas). Aditiva: ninguna fila de
-- otra tabla cambia.

CREATE TABLE transferencia_detalle (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  estado_id     INTEGER NOT NULL,
  linea_hash    TEXT NOT NULL,
  banco         TEXT CHECK (banco IS NULL OR length(banco) > 0),
  terminacion   TEXT CHECK (terminacion IS NULL OR (length(terminacion) = 4 AND terminacion NOT GLOB '*[^0-9]*')),
  beneficiario  TEXT CHECK (beneficiario IS NULL OR length(beneficiario) > 0),
  concepto      TEXT CHECK (concepto IS NULL OR length(concepto) > 0),
  con_rastreo   INTEGER NOT NULL CHECK (con_rastreo IN (0, 1)),
  lectura       TEXT NOT NULL CHECK (lectura IN ('texto', 'ocr')),
  fuente        TEXT NOT NULL CHECK (fuente IN ('ingesta', 'relleno')),
  -- Un detalle sin ningún dato no es un detalle: no se guarda una fila vacía.
  CHECK (banco IS NOT NULL OR terminacion IS NOT NULL OR beneficiario IS NOT NULL OR concepto IS NOT NULL),
  UNIQUE (estado_id, linea_hash),
  FOREIGN KEY (estado_id, linea_hash) REFERENCES transaccion (estado_id, linea_hash) ON DELETE CASCADE
);

CREATE INDEX transferencia_detalle_por_terminacion ON transferencia_detalle (terminacion);
