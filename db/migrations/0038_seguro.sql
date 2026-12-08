-- 0038_seguro.sql — entidad de póliza del hogar (SPEC-finanzas§documentos-5).
--
-- La prima es POR OCURRENCIA: la periodicidad viaja aparte y `primaMensualizada` es el
-- único lugar que obtiene un promedio mensual. La tabla es parte del modelo reconstruible:
-- `persistirModelo` la borra y repuebla desde los slots, nunca se actualiza suelta.
-- No guarda número de póliza, RFC, domicilio, beneficiarios ni fecha de nacimiento.

CREATE TABLE seguro (
  id                         INTEGER PRIMARY KEY,
  etiqueta                   TEXT NOT NULL UNIQUE,
  tipo                       TEXT,
  estado                     TEXT NOT NULL CHECK (estado IN ('contratado', 'no-contratado', 'cancelado')),
  aseguradora                TEXT,
  participante_id            INTEGER REFERENCES participante(id),
  prima_centavos             INTEGER,
  periodicidad_pago          TEXT,
  vigencia_desde             TEXT,
  vigencia_hasta             TEXT,
  suma_asegurada_centavos    INTEGER,
  deducible_centavos         INTEGER,
  coaseguro_pct              REAL,
  carpeta                    TEXT,
  sesion_id                  TEXT
);

CREATE INDEX ix_seguro_participante ON seguro(participante_id);
