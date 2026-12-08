-- 0031_declaracion.sql — las DECLARACIONES del capitán se GUARDAN, fechadas (SPEC-tablero§14-H, D2).
--
-- POR QUÉ EXISTE. «Pagos y deuda» necesita tres números que ningún documento imprime: lo
-- DISPONIBLE para deuda en un mes, el ABONO extra mensual (el supuesto de la línea de tiempo) y,
-- en las tarjetas cuyo perfil no lee a-meses, el DIFERIDO (y la parcialidad del corte siguiente).
-- Hasta hoy vivían sólo en argv de `calendario-pagos --cortes` (efímeros: cada corrida nacía
-- `sin-disponible-declarado`) y el modelo de pagos los recibía vacíos. Esta tabla es la palabra
-- del capitán CON SU FECHA.
--
-- LO QUE ES UNA DECLARACIÓN, y lo que no: es `declarado` SIEMPRE (la columna lo FIJA con un
-- CHECK, no lo supone) — registra, NO verifica, y por eso no entra a `verificacion` ni a
-- `DEPENDENCIAS` (§14-E: gatear por ella cerraría el veredicto para siempre). Un documento que
-- mida el mismo número es otra cosa y vive en su tabla (`asercion_saldo.saldo_a_meses_centavos`).
--
-- VOCABULARIO CERRADO (`clase`), con la FORMA de cada clase fijada acá y en
-- `scripts/lib/declaraciones.mjs` (la misma tabla, un test los cruza):
--   disponible-mes   · mes (AAAA-MM) · sin sujeto  — lo libre PARA DEUDA en ESE mes
--   abono-extra-mes  · mes (AAAA-MM) · sin sujeto  — el abono extra, vigente DESDE ese mes
--   diferido         · sujeto (etiqueta de tarjeta) · sin mes — lo diferido a meses de su saldo
--   parcialidad      · sujeto (etiqueta de tarjeta) · sin mes — la parcialidad del corte SIGUIENTE
-- Una clase nueva es una enmienda de D2 + su migración (SQLite no altera un CHECK).
--
-- UNA DECLARACIÓN POR (clase, sujeto, mes): re-declarar REEMPLAZA y re-fecha (la última palabra
-- gana, como `marcarVerificacion`). El índice único cubre el NULL con COALESCE: en SQLite dos
-- NULL no chocan en un UNIQUE, y sin eso un `disponible-mes` se duplicaría en silencio.
--
-- `centavos` ≥ 0 y NOT NULL: «no lo declaro» es la AUSENCIA de la fila, jamás un cero. Un cero
-- declarado (sin meses, nada disponible) es un hecho y se guarda como tal.
--
-- PRIVACIDAD: los montos viven sólo en el ledger (gitignored). El CLI que escribe aquí los recibe
-- por STDIN, nunca por argv (`ops/pagos.sh declarar` pregunta), y su salida no los imprime.

CREATE TABLE declaracion (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  clase          TEXT NOT NULL
                 CHECK (clase IN ('disponible-mes', 'abono-extra-mes', 'diferido', 'parcialidad')),
  sujeto         TEXT,
  mes            TEXT CHECK (mes IS NULL OR mes GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  centavos       INTEGER NOT NULL CHECK (centavos >= 0),
  fuente         TEXT NOT NULL DEFAULT 'declarado' CHECK (fuente = 'declarado'),
  declarado_en   TEXT NOT NULL CHECK (declarado_en GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  -- La FORMA de cada clase: un mes donde va un sujeto (o al revés) es una declaración que nadie
  -- lee, así que se rechaza en la base además de en el validador.
  CHECK (
    (clase IN ('disponible-mes', 'abono-extra-mes') AND mes IS NOT NULL AND sujeto IS NULL)
    OR (clase IN ('diferido', 'parcialidad') AND sujeto IS NOT NULL AND sujeto <> '' AND mes IS NULL)
  )
);

CREATE UNIQUE INDEX declaracion_una_por_clave
  ON declaracion (clase, COALESCE(sujeto, ''), COALESCE(mes, ''));
