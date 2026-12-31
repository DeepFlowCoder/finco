-- 0056_fondo_comun.sql — the common fund of a shared book (FC-Entry 150). The fund is one row of lc_persona marked
-- es_fondo = 1: a contribution is a payment to it, an expense it paid names it as payer, money it gives back is a
-- payment from it. Its balance is derived like everyone's (libro-cuentas.mjs) and never stored.
-- The database itself keeps the fund apart from the people: one per book, never linked, weight 1, never in a split,
-- never turned into a person or back, and outside the 12-person cap. The judge (libro-juez.mjs) refuses all of this
-- first; these guards stop a code error from writing it anyway.
ALTER TABLE lc_persona ADD COLUMN es_fondo INTEGER NOT NULL DEFAULT 0
  CHECK (es_fondo IN (0, 1) AND (es_fondo = 0 OR (persona_hogar IS NULL AND peso = 1)));
CREATE UNIQUE INDEX IF NOT EXISTS lc_persona_un_fondo ON lc_persona(es_fondo) WHERE es_fondo = 1;

-- INSERT OR REPLACE would settle a second fund by deleting the first without firing its delete trigger.
CREATE TRIGGER IF NOT EXISTS lc_persona_fondo_sin_reemplazo BEFORE INSERT ON lc_persona
WHEN NEW.es_fondo = 1 AND EXISTS (SELECT 1 FROM lc_persona WHERE es_fondo = 1)
BEGIN SELECT RAISE(ABORT, 'lc_persona: un solo fondo'); END;
CREATE TRIGGER IF NOT EXISTS lc_persona_fondo_fijo BEFORE UPDATE OF es_fondo ON lc_persona
WHEN NEW.es_fondo IS NOT OLD.es_fondo
BEGIN SELECT RAISE(ABORT, 'lc_persona: es_fondo no cambia'); END;

-- The fund pays; it never owes a share of an expense or a template.
CREATE TRIGGER IF NOT EXISTS lc_gasto_parte_sin_fondo BEFORE INSERT ON lc_gasto_parte
WHEN EXISTS (SELECT 1 FROM lc_persona WHERE id = NEW.persona_id AND es_fondo = 1)
BEGIN SELECT RAISE(ABORT, 'lc_gasto_parte: el fondo no se reparte'); END;
CREATE TRIGGER IF NOT EXISTS lc_gasto_parte_sin_fondo_al_cambiar BEFORE UPDATE OF persona_id ON lc_gasto_parte
WHEN EXISTS (SELECT 1 FROM lc_persona WHERE id = NEW.persona_id AND es_fondo = 1)
BEGIN SELECT RAISE(ABORT, 'lc_gasto_parte: el fondo no se reparte'); END;
CREATE TRIGGER IF NOT EXISTS lc_plantilla_parte_sin_fondo BEFORE INSERT ON lc_plantilla_parte
WHEN EXISTS (SELECT 1 FROM lc_persona WHERE id = NEW.persona_id AND es_fondo = 1)
BEGIN SELECT RAISE(ABORT, 'lc_plantilla_parte: el fondo no se reparte'); END;
CREATE TRIGGER IF NOT EXISTS lc_plantilla_parte_sin_fondo_al_cambiar BEFORE UPDATE OF persona_id ON lc_plantilla_parte
WHEN EXISTS (SELECT 1 FROM lc_persona WHERE id = NEW.persona_id AND es_fondo = 1)
BEGIN SELECT RAISE(ABORT, 'lc_plantilla_parte: el fondo no se reparte'); END;

-- The cap of 12 counts people, not the fund: the two guards of 0055 are replaced by the same ones over people only.
DROP TRIGGER IF EXISTS lc_persona_tope;
CREATE TRIGGER lc_persona_tope BEFORE INSERT ON lc_persona
WHEN NEW.retirada_en IS NULL AND NEW.es_fondo = 0
  AND (SELECT count(*) FROM lc_persona WHERE retirada_en IS NULL AND es_fondo = 0) >= 12
BEGIN SELECT RAISE(ABORT, 'lc_persona: mas de 12 personas'); END;
DROP TRIGGER IF EXISTS lc_persona_tope_reactivar;
CREATE TRIGGER lc_persona_tope_reactivar BEFORE UPDATE OF retirada_en ON lc_persona
WHEN OLD.retirada_en IS NOT NULL AND NEW.retirada_en IS NULL AND NEW.es_fondo = 0
  AND (SELECT count(*) FROM lc_persona WHERE retirada_en IS NULL AND es_fondo = 0) >= 12
BEGIN SELECT RAISE(ABORT, 'lc_persona: mas de 12 personas'); END;
