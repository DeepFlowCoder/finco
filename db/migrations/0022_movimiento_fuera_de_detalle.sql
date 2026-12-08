-- 0022_movimiento_fuera_de_detalle.sql — EL CAJÓN APARTE: el renglón que el pie NO totaliza,
-- conservado sin clasificar (SPEC-F2§D1).
--
-- POR QUÉ EXISTE. Hay documentos en los que el pie de totales no cierra el ARCHIVO: cierra UNA
-- TABLA. En bbva, tres de los ocho estados medidos imprimen DESPUÉS del pie una sección de
-- aclaraciones, con sus PROPIOS encabezados de columna, que el pie no cuenta. Nuestro lector sí
-- la sumaba y esos tres meses salían `sobra` — un descuadre que durante dos recibos se persiguió
-- como si fuera daño de lectura del detalle. Acotar el alcance en el pie los hace cuadrar
-- EXACTO, pero acotar SOLO TIRA el renglón, y el recibo 0095 había decidido explícitamente
-- conservarlo por ser un crédito real. Esta tabla es la tercera salida: el CUADRE deja de
-- sumarlo Y el renglón se conserva, con su procedencia, disponible para quien lo necesite.
--
-- NO ES UNA `transaccion`, Y POR ESO NO VIVE EN ESA TABLA. Una fila en `transaccion` es un
-- movimiento del periodo: entra a los saldos, a la categorización, a los reportes y al cuadre.
-- Este renglón no es (todavía) ninguna de esas cosas — es un renglón del documento que el propio
-- banco dejó fuera de su total. Meterlo ahí con una bandera sería exactamente el defecto que este
-- repo persigue: el dato que se cuela en las sumas porque estaba al lado de los que sí van.
--
-- LO QUE ESTA TABLA NO GUARDA, Y ES LA DECISIÓN CENTRAL: EL SIGNO. El renglón se lee con el mapa
-- de columnas de OTRA tabla —medido: ni el importe ni el token que el lector toma por signo caen
-- donde caen en la tabla regular—, así que llamarlo ABONO es una coincidencia de POSICIÓN y no
-- una lectura del signo. `importe_centavos` es una MAGNITUD (≥ 0) y `clasificacion` dice
-- `no-establecida` con todas las letras, jamás por ausencia. Resolver qué es ese renglón es una
-- pregunta abierta, con ficha propia (`finanzas-bbva-mapa-columnas`); el día que se conteste,
-- se contesta CON estos renglones delante, que es justo lo que acotar a secas habría impedido.
--
-- `texto` ES LA FILA COMO SE IMPRIMIÓ, no una `descripcion` parseada: sus tokens en orden, con
-- su fecha y su importe adentro. Parsearla exigiría el mapa de columnas que no tenemos, y una
-- descripción "limpia" sería ese mapa aplicado en silencio. Contiene texto del documento (igual
-- que `transaccion.descripcion`), así que vive donde vive todo lo sensible: el ledger gitignored.
--
-- ADITIVA. Ninguna tabla existente cambia, ningún backfill, ninguna lectura previa se mueve.
-- Reversión = ignorarla. El vocabulario de `clasificacion` y de los motivos vive en
-- `scripts/lib/fuera-del-detalle.mjs`, no en un CHECK: misma razón que 0018/0020/0021 — un
-- rechazo de sqlite dice "constraint failed" y no puede nombrar qué sí se puede escribir.

CREATE TABLE IF NOT EXISTS movimiento_fuera_de_detalle (
  id                   INTEGER PRIMARY KEY,
  estado_id            INTEGER NOT NULL REFERENCES estado_cuenta(id),
  -- DÓNDE está la fila en el documento: su ref (`pNN:MM`) y su banda vertical. Es la
  -- procedencia que permite volver a ella — la misma coordenada con la que el repo empareja
  -- dos lecturas del mismo renglón, y no el TEXTO, que es lo que puede estar mal leído.
  ref                  TEXT    NOT NULL,
  pagina               INTEGER,
  y0                   REAL,
  y1                   REAL,
  -- La fila como se imprimió (tokens en orden). Ver arriba: NO es una descripción parseada.
  texto                TEXT    NOT NULL,
  -- MAGNITUD, nunca con signo. NULL cuando no se pudo derivar sin el mapa de columnas
  -- (`importe_motivo` lo nombra: varios importes en la fila, o ninguno legible).
  importe_centavos     INTEGER,
  importe_motivo       TEXT,
  -- Por qué quedó fuera del detalle cuadrable. Hoy siempre `fuera-del-detalle-cuadrable`: es el
  -- MISMO motivo con el que la fila viaja en `omitidas`, no un segundo nombre del mismo hecho.
  motivo               TEXT    NOT NULL,
  -- Qué es este renglón. Hoy SIEMPRE `no-establecida`, con su porqué al lado.
  clasificacion        TEXT    NOT NULL,
  clasificacion_motivo TEXT,
  capturado_en         TEXT    NOT NULL,
  -- Re-ingerir el mismo estado no duplica el cajón, igual que `transaccion` con su linea_hash.
  UNIQUE (estado_id, ref)
);

-- LA PREGUNTA QUE ESTA TABLA EXISTE PARA CONTESTAR: ¿qué renglones quedaron fuera del total del
-- banco y siguen sin clasificar? Se pregunta por `clasificacion`, así que ahí va el índice.
CREATE INDEX IF NOT EXISTS ix_fuera_de_detalle_clasificacion
  ON movimiento_fuera_de_detalle(clasificacion);
