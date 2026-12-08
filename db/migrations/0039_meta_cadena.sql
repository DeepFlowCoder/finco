-- 0039_meta_cadena.sql — la entidad `meta` se EXTIENDE para poder expresar la cadena de horizontes
-- (SPEC-finanzas§horizontes-H2, enmienda 2026-10-08; GO del capitán 2026-10-08 a D3 y D4 del
-- diseño de metas, «con las recomendadas»).
--
-- POR QUÉ. `meta` existía desde la 0005 con `descripcion`, `target_centavos` y `deadline`, sin
-- puerta (`set-meta` no existía) y sin forma de decir la cadena: H1 libera capacidad → esa capacidad
-- compra H2 → la renta de H2 alimenta H3. Las cuatro columnas nuevas son lo que H2 nombra:
--   · `orden`      la cadena es una SECUENCIA: una secuencia que se deduce del `id` o de la fecha de
--                  captura cambia sola. Entero ≥ 1 y ÚNICO entre las metas (dos metas en el mismo
--                  lugar de la secuencia no dicen cuál va primero; NULL = sin lugar, se permiten varias).
--   · `depende_de` la ETIQUETA de otra meta, fail-closed contra una que EXISTA (`validarMeta`,
--                  scripts/lib/meta.mjs), como `gasto_fijo.cuenta_destino` desde la 0020. No puede
--                  ser ella misma (lo dice también la base) ni cerrar un ciclo (lo dice el validador:
--                  una cadena no se puede juzgar fila por fila).
--   · `estado`     vocabulario CERRADO `activa · pausada · cerrada` (D3). Un estado abierto es texto
--                  libre con otro nombre, y §frontera-R4 no lo dejaría cruzar. NULL = no declarado
--                  (las metas sembradas por la entrevista vieja): no se lee como `activa` en silencio.
--   · `cuenta`     D4 = (a): el avance de una meta de AHORRO es el saldo de esa `cuenta`, en cascada
--                  por `orden` si varias la comparten. Fail-closed contra `cuenta.etiqueta`. El
--                  lector de ese avance es `progresoDeHorizonte` (M2); esta migración sólo da la casa.
--
-- Y UN CAMBIO DE REGLA: `descripcion` deja de ser NOT NULL (D3, «descripción opcional»). Una meta
-- que nace de la entrevista del asesor no puede traer descripción —es texto libre, y ni el sobre ni
-- la propuesta lo admiten (§frontera-R4, §asesor-A8.4)—; el nombre de una meta es su ETIQUETA. Con
-- el NOT NULL, `set-meta` sin descripción revienta en el DDL (el mismo choque de H-1, recibo 0282).
--
-- POR QUÉ UNA RECONSTRUCCIÓN (la forma de la 0033). SQLite no quita un NOT NULL ni agrega un CHECK
-- con ALTER: se crea la tabla nueva, se COPIAN las filas con su `id`, se borra la vieja y se
-- renombra. Nada referencia a `meta` (ninguna FK), así que el rename no toca otra tabla. Las
-- columnas nuevas nacen en NULL: ningún valor existente cambia, y ninguno se inventa.
--
-- `meta` está en TABLAS_MODELO: `persistirModelo` la BORRA y re-inserta en cada re-proyección, así
-- que los valores nuevos entran por el INSERT de la proyección, NUNCA por un UPDATE suelto.
--
-- Las mismas reglas viven en el validador (que NOMBRA la categoría y lista lo válido) y acá (que
-- ataja cualquier puerta lateral). `target_centavos` NO gana CHECK: su forma la decide
-- `VALIDADORES_CAMPO.target` (monto ≥ 0) y un CHECK más acá sería una segunda copia de la regla.

CREATE TABLE meta_0039 (
  id              INTEGER PRIMARY KEY,
  descripcion     TEXT,
  target_centavos INTEGER,
  deadline        TEXT,
  sesion_id       TEXT NOT NULL,
  etiqueta        TEXT,
  orden           INTEGER CHECK (orden IS NULL OR orden >= 1),
  depende_de      TEXT CHECK (depende_de IS NULL OR (depende_de <> '' AND depende_de IS NOT etiqueta)),
  estado          TEXT CHECK (estado IS NULL OR estado IN ('activa', 'pausada', 'cerrada')),
  cuenta          TEXT CHECK (cuenta IS NULL OR cuenta <> '')
);

INSERT INTO meta_0039 (id, descripcion, target_centavos, deadline, sesion_id, etiqueta)
  SELECT id, descripcion, target_centavos, deadline, sesion_id, etiqueta FROM meta;

DROP TABLE meta;
ALTER TABLE meta_0039 RENAME TO meta;

CREATE UNIQUE INDEX IF NOT EXISTS ux_meta_etiqueta ON meta(etiqueta);
CREATE UNIQUE INDEX IF NOT EXISTS ux_meta_orden    ON meta(orden);
