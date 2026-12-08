-- I5 (recibo 0400, SPEC-onboarding§dato-documento-usuario): un dato del hogar entre dos fuentes.
-- Fuera de TABLAS_MODELO: sobrevive a la re-proyección y viaja con el libro en los puntos de
-- restauración. APPEND-ONLY las dos: una observación no se corrige ni se borra (se observa otra) y
-- una resolución es un acto fechado. Los valores viven sólo en el libro (gitignored).
--
-- observacion_dato: lo que dijo una fuente sobre UN campo de UNA entidad, a su fecha.
--   canal        documento (la evidencia es un papel: contrato, estado, portal) · usuario (una
--                respuesta, de memoria o sin fuente) · no-documentado (importada de antes, sin
--                procedencia conocida: jamás se fabrica una).
--   fuente       la de FUENTES (verificacion.mjs) o NULL; canal y fuente no se contradicen.
--   valor        el valor YA convertido como lo guarda la columna del modelo (texto).
--   efectivo_en  la fecha del HECHO (la del papel; la del día de la respuesta), jamás la de carga.
--   evidencia    la huella sha256 del documento leído, o NULL.
--   autor        quién capturó (identidad de la sesión, FC_QUIEN), o NULL = no documentado.
--   origen       respuesta · lectura · historico.
CREATE TABLE IF NOT EXISTS observacion_dato (
  id           INTEGER PRIMARY KEY,
  entidad      TEXT NOT NULL,
  etiqueta     TEXT NOT NULL,
  clave        TEXT NOT NULL,
  campo        TEXT NOT NULL,
  valor        TEXT NOT NULL,
  canal        TEXT NOT NULL CHECK (canal IN ('documento', 'usuario', 'no-documentado')),
  fuente       TEXT,
  efectivo_en  TEXT,
  evidencia    TEXT,
  autor        TEXT,
  capturado_en TEXT NOT NULL,
  origen       TEXT NOT NULL CHECK (origen IN ('respuesta', 'lectura', 'historico')),
  CHECK (canal <> 'documento' OR (fuente IS NOT NULL AND efectivo_en IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_observacion_dato_alcance ON observacion_dato (entidad, clave, campo);

-- resolucion_dato: el acto explícito que contesta una diferencia (C06): usar el documento o
-- mantener la respuesta en revisión. Nombra la observación elegida y quién resolvió.
CREATE TABLE IF NOT EXISTS resolucion_dato (
  id             INTEGER PRIMARY KEY,
  entidad        TEXT NOT NULL,
  clave          TEXT NOT NULL,
  campo          TEXT NOT NULL,
  acto           TEXT NOT NULL CHECK (acto IN ('usar-documento', 'mantener-respuesta')),
  observacion_id INTEGER NOT NULL REFERENCES observacion_dato(id),
  autor          TEXT,
  resuelto_en    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_resolucion_dato_alcance ON resolucion_dato (entidad, clave, campo);

-- solicitud_dato: «búscalo en un documento». Pedir no lee nada ni promete un lector: deja la
-- pregunta esperando un papel (en la Mac, H8). Se cumple —se DERIVA, no se actualiza— cuando llega
-- una observación de canal documento para ese alcance después de pedirla.
CREATE TABLE IF NOT EXISTS solicitud_dato (
  id        INTEGER PRIMARY KEY,
  entidad   TEXT NOT NULL,
  clave     TEXT NOT NULL,
  campo     TEXT NOT NULL,
  autor     TEXT,
  pedido_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_solicitud_dato_alcance ON solicitud_dato (entidad, clave, campo);

CREATE TRIGGER IF NOT EXISTS observacion_dato_inmutable_u BEFORE UPDATE ON observacion_dato
BEGIN SELECT RAISE(ABORT, 'observacion_dato es append-only'); END;
CREATE TRIGGER IF NOT EXISTS observacion_dato_inmutable_d BEFORE DELETE ON observacion_dato
BEGIN SELECT RAISE(ABORT, 'observacion_dato es append-only'); END;
CREATE TRIGGER IF NOT EXISTS resolucion_dato_inmutable_u BEFORE UPDATE ON resolucion_dato
BEGIN SELECT RAISE(ABORT, 'resolucion_dato es append-only'); END;
CREATE TRIGGER IF NOT EXISTS solicitud_dato_inmutable_u BEFORE UPDATE ON solicitud_dato
BEGIN SELECT RAISE(ABORT, 'solicitud_dato es append-only'); END;
CREATE TRIGGER IF NOT EXISTS solicitud_dato_inmutable_d BEFORE DELETE ON solicitud_dato
BEGIN SELECT RAISE(ABORT, 'solicitud_dato es append-only'); END;
CREATE TRIGGER IF NOT EXISTS resolucion_dato_inmutable_d BEFORE DELETE ON resolucion_dato
BEGIN SELECT RAISE(ABORT, 'resolucion_dato es append-only'); END;
