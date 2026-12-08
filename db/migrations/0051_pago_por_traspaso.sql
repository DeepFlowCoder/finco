-- 0051_pago_por_traspaso.sql — el REFINANCIAMIENTO: una tarjeta liquidada por traspaso de un préstamo
-- nuevo (recibo 0402, SPEC-finanzas§pago-hecho-6, SPEC-onboarding§refinanciamiento).
--
-- POR QUÉ UNA COLUMNA Y NO OTRA TABLA. Liquidar una tarjeta con el dinero de un préstamo es un PAGO a
-- esa tarjeta: el estado de cuenta lo trae como un abono, se casa con la MISMA regla de «ya lo pagué»
-- (ventana, monto exacto, unicidad mutua) y la REGLA DE LA RESTA impide contarlo dos veces cuando el
-- estado ya lo incluye. Lo único distinto es DE DÓNDE salió el dinero: no de lo disponible del mes
-- (no es gasto ni sale de la caja), sino del préstamo que nació para eso. `traspaso_de` nombra ese
-- préstamo (su etiqueta canónica); NULL = un pago de siempre.
--
-- Sólo una TARJETA se liquida así y sólo con el tipo `otro` (el mínimo y «para no generar intereses»
-- son de un pago de caja). El préstamo se da de alta por su puerta (`set-prestamo`), no acá.
--
-- ADITIVA: las marcas de antes quedan con NULL y nada cambia para ellas. Sigue fuera del modelo del
-- hogar (no la re-proyecta `persistirModelo`) y viaja con el libro en los puntos de restauración.

ALTER TABLE pago_hecho ADD COLUMN traspaso_de TEXT
  CHECK (traspaso_de IS NULL OR (traspaso_de <> '' AND entidad = 'tarjeta' AND tipo = 'otro'));
