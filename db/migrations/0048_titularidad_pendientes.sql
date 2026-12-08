-- I1: declaración explícita, independiente del autor y del responsable de una tarea.
-- NULL no significa compartida. No se infiere titularidad ni vínculo documental.
ALTER TABLE cuenta ADD COLUMN titular TEXT;
ALTER TABLE tarjeta ADD COLUMN titular TEXT;
ALTER TABLE prestamo ADD COLUMN titular TEXT;
ALTER TABLE prestamo ADD COLUMN institucion TEXT;
