-- 0041_documento.sql — el REGISTRO de documentos que no son estados de cuenta
-- (SPEC-finanzas§documentos-2; PR 3 de §documentos-PR).
--
-- Una fila por ARCHIVO, identificada por su huella (el patrón de `estado_cuenta`): pólizas y
-- contratos que el capitán tira en `data/documentos/_bandeja/` y que `scripts/documentos.mjs`
-- ordena a la carpeta de su sujeto. La carpeta ES el vínculo con la entidad del modelo, y el
-- sujeto se guarda como el `entidad|etiqueta` de siempre.
--
-- NO ES TABLA DEL MODELO: no entra a `TABLAS_MODELO` y `persistirModelo` no la borra ni la
-- re-proyecta (§VAC-8). Un documento registrado es un HECHO de custodia, no una declaración que
-- se re-materializa desde el store.
--
-- `archivo` es el basename y puede llevar un folio o un número de póliza: por eso esta tabla vive
-- en el libro (gitignored, bajo `data/`) y ninguna superficie la imprime fuera de `/dev/tty`. El
-- sha256 es un digest: no es sensible y es la llave del dedup.
--
-- `vigencia_desde`/`vigencia_hasta` nacen NULL: las llena la LECTURA (PR 4), jamás este registro.
-- Un documento sin vigencia leída se dice `sin-vigencia`, nunca «vigente».

CREATE TABLE IF NOT EXISTS documento (
  id              INTEGER PRIMARY KEY,
  tipo            TEXT NOT NULL CHECK (tipo IN ('poliza-vida','poliza-gmm','poliza-auto','poliza-hogar',
                    'poliza-otro','contrato-credito','contrato-renta','contrato-tarjeta','recibo-nomina','carta-oferta')),
  sujeto_entidad  TEXT NOT NULL CHECK (sujeto_entidad IN ('seguro','prestamo','gasto_fijo','tarjeta','ingreso')),
  sujeto_etiqueta TEXT NOT NULL,
  archivo         TEXT NOT NULL,
  origen_sha256   TEXT NOT NULL UNIQUE,
  legible         TEXT NOT NULL CHECK (legible IN ('texto','imagen','?')),
  paginas         INTEGER,
  vigencia_desde  TEXT,
  vigencia_hasta  TEXT,
  registrado_en   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_documento_sujeto ON documento(sujeto_entidad, sujeto_etiqueta);

-- documento_retirado — retirar un documento deja HUELLA, no hueco (el patrón de
-- `estado_retirado`, 0015). APPEND-ONLY y SIN UNIQUE: cada retiro es una fila. Guarda el sha,
-- el tipo, el sujeto y CUÁNTAS marcas de verificación lo citaban y se borraron con él (una marca
-- que sobrevive a su documento es un sello sin papel). Nunca el nombre del archivo.
CREATE TABLE IF NOT EXISTS documento_retirado (
  id               INTEGER PRIMARY KEY,
  origen_sha256    TEXT NOT NULL,
  tipo             TEXT NOT NULL,
  sujeto_entidad   TEXT NOT NULL,
  sujeto_etiqueta  TEXT NOT NULL,
  marcas_borradas  INTEGER NOT NULL,
  motivo           TEXT NOT NULL,
  retirado_en      TEXT NOT NULL
);
