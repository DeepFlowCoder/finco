-- 0037_pago_hecho.sql — «ya lo pagué»: el pago que el capitán marca (SPEC-finanzas§pago-hecho, D-P1).
--
-- POR QUÉ EXISTE. Entre un pago y el siguiente corte el modelo mira el último estado ingerido: la
-- tarjeta pagada sigue «por pagar», su deuda sigue entera y el veredicto cuenta un dinero que ya
-- salió. Esta tabla guarda la PALABRA del capitán sobre ese pago, con DOS fechas: cuándo se pagó
-- (`fecha`, la que casa con el banco) y cuándo se dijo (`declarado_en`).
--
-- POR QUÉ UNA TABLA Y NO UNA CLASE DE `declaracion` (§pago-hecho-1): una declaración es UNA fila
-- por (clase, sujeto, mes) y re-declarar REEMPLAZA — dos pagos a la misma tarjeta en un mes se
-- pisarían; una declaración tiene una sola fecha; es un parámetro hacia adelante y un pago es un
-- hecho pasado; y agregar una clase exige reconstruir aquella tabla por su CHECK. Ésta es ADITIVA.
--
-- NO ES TABLA DEL MODELO DEL HOGAR: no la re-proyecta `persistirModelo` y no entra a
-- `DEPENDENCIAS`. Su fuente es SIEMPRE `declarado` (registra, no verifica).
--
-- EL ESTADO NO SE GUARDA. `declarado` · `confirmado` · `monto-distinto` · `no-encontrado` ·
-- `ambiguo` · `sin-carril` se DERIVAN cada vez contra la evidencia que el ledger tenga hoy
-- (`scripts/lib/pago-hecho.mjs`): una re-ingesta o un retiro de estado re-evalúan solos y la
-- ingesta no escribe acá. Un test fija que la tabla no tenga columna de estado.
--
-- NO SE BORRA: SE RETIRA (`retirado_en` + `retiro_motivo`, los dos o ninguno). Corregir un monto es
-- retirar y marcar de nuevo: dos actos, los dos con huella.
--
-- PRIVACIDAD: los montos viven sólo en el ledger (gitignored). El CLI que escribe acá los recibe
-- por STDIN o los toma del modelo, nunca por argv, y su salida no los imprime.

CREATE TABLE pago_hecho (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  entidad        TEXT NOT NULL CHECK (entidad IN ('tarjeta', 'prestamo', 'gasto_fijo')),
  etiqueta       TEXT NOT NULL CHECK (etiqueta <> ''),
  fecha          TEXT NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  centavos       INTEGER NOT NULL CHECK (centavos > 0),
  tipo           TEXT NOT NULL CHECK (tipo IN ('minimo', 'pngi', 'previsto', 'otro')),
  fuente         TEXT NOT NULL DEFAULT 'declarado' CHECK (fuente = 'declarado'),
  declarado_en   TEXT NOT NULL CHECK (declarado_en GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  retirado_en    TEXT CHECK (retirado_en IS NULL OR retirado_en GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  retiro_motivo  TEXT CHECK (retiro_motivo IS NULL OR retiro_motivo IN ('error-de-captura', 'duplicado', 'no-se-hizo')),
  -- Un pago es un HECHO: se dice el día que se hizo o después, jamás antes.
  CHECK (fecha <= declarado_en),
  -- `minimo` y «para no generar intereses» sólo existen en una tarjeta; `previsto` (la mensualidad
  -- o el monto del gasto fijo que el modelo prevé) no existe en una tarjeta.
  CHECK ((entidad = 'tarjeta' AND tipo IN ('minimo', 'pngi', 'otro'))
      OR (entidad IN ('prestamo', 'gasto_fijo') AND tipo IN ('previsto', 'otro'))),
  -- El retiro va entero o no va.
  CHECK ((retirado_en IS NULL) = (retiro_motivo IS NULL))
);

-- Dos marcas VIVAS idénticas no existen: volver a correr la misma marca no cuenta el pago dos veces.
CREATE UNIQUE INDEX pago_hecho_una_viva
  ON pago_hecho (entidad, etiqueta, fecha, centavos) WHERE retirado_en IS NULL;
