-- 0035_actividad_provisional_por_corte.sql — el descarte de lo provisional es por CORTE, no por mes.
--
-- Decisión del capitán 2026-10-07 («sí a las dos recomendadas»): lo provisional cuenta desde el
-- ÚLTIMO CORTE ingerido de esa tarjeta hasta hoy, sin importar el mes calendario. El trigger de la
-- 0034 borraba la foto entera de (institución, periodo) al insertar `estado_cuenta`, así que un
-- emisor que corta DENTRO del mes (amex) perdía los días posteriores a su corte hasta el mes
-- siguiente.
--
-- El estado no guarda una fecha de corte: la que el LIBRO conoce es la de su último movimiento
-- (la misma derivación de `ultimasFechasDeEstados`). Todo lo que el estado CUBRE tiene fecha ≤ ese
-- movimiento; lo posterior no está en el estado y sigue siendo provisional. Por eso el descarte
-- cuelga de `transaccion`: cada movimiento ingerido borra lo provisional de SU institución con
-- fecha ≤ la suya, y al terminar la ingesta queda borrado exactamente lo cubierto. La regla sigue
-- viviendo en la base: ningún CLI de ingesta tiene que acordarse.
--
-- Aditiva: no se edita la 0034; se retira su trigger y se instala el nuevo.

DROP TRIGGER IF EXISTS descartar_actividad_al_ingerir_estado;

CREATE TRIGGER descartar_actividad_cubierta_por_estado
AFTER INSERT ON transaccion
BEGIN
  DELETE FROM actividad_provisional
   WHERE institucion = (SELECT institucion FROM estado_cuenta WHERE id = NEW.estado_id)
     AND fecha <= NEW.fecha;
END;
