// Lectores y escrituras de la bitácora local. No conoce ni transmite el sobre del asesor.
import { tablaExiste } from './ledger.mjs';
import { diasEntre } from './tarjetas.mjs';
export const RESPUESTAS_SEMANALES = Object.freeze(['hecho', 'despues', 'no']);
export function validarRespuesta({ respuesta, porque, fecha } = {}) {
  const d = typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? new Date(`${fecha}T12:00:00Z`) : null;
  const fechaValida = d && !Number.isNaN(d.valueOf()) && `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}` === fecha;
  return { ok: Boolean(RESPUESTAS_SEMANALES.includes(respuesta) && typeof porque === 'string' && porque.trim().length > 0 && porque.length <= 280 && !/[\r\n\p{Cc}]/u.test(porque) && fechaValida) };
}
export function guardarRevision(db, { foto, recomendacion, huella }) {
  db.prepare('INSERT INTO revision_semanal (fecha, foto, recomendacion, huella, creado_en) VALUES (?, ?, ?, ?, ?) ON CONFLICT(huella) DO NOTHING')
    .run(foto.hoy, JSON.stringify(foto), JSON.stringify(recomendacion), huella, new Date().toISOString());
  return db.prepare('SELECT id FROM revision_semanal WHERE huella = ?').get(huella).id;
}
export function responderDecision(db, { revision, respuesta, porque, fecha }) {
  if (!validarRespuesta({ respuesta, porque, fecha }).ok) throw new Error('respuesta-invalida');
  const r = db.prepare('SELECT id, fecha FROM revision_semanal WHERE id = ?').get(revision);
  if (!r || fecha < r.fecha) throw new Error('revision-no-esta');
  // Reenviar el mismo formulario es idempotente; cambiar la respuesta agrega otro evento.
  const ultima = db.prepare('SELECT respuesta, porque, fecha FROM decision WHERE revision_id = ? ORDER BY id DESC LIMIT 1').get(revision);
  if (ultima?.respuesta === respuesta && ultima.porque === porque.trim() && ultima.fecha === fecha) return;
  db.prepare('INSERT INTO decision (revision_id, fecha, respuesta, porque, creado_en) VALUES (?, ?, ?, ?, ?)')
    .run(revision, fecha, respuesta, porque.trim(), new Date().toISOString());
}
export function leerHistoriaSemanal(db, hoy) {
  if (!tablaExiste(db, 'revision_semanal')) return { anterior: null, revisiones: [], pendientes: [], sin_migracion: true };
  const revisiones = db.prepare(`SELECT r.*, d.respuesta, d.porque, d.fecha AS respondida_en FROM revision_semanal r
    LEFT JOIN decision d ON d.id = (SELECT MAX(x.id) FROM decision x WHERE x.revision_id = r.id)
    WHERE r.fecha <= ? ORDER BY r.fecha DESC, r.id DESC`).all(hoy)
    .map((r) => ({ id: r.id, fecha: r.fecha, foto: JSON.parse(r.foto), recomendacion: JSON.parse(r.recomendacion), respuesta: r.respuesta, porque: r.porque, respondida_en: r.respondida_en }));
  return { anterior: revisiones.find((r) => diasEntre(r.fecha, hoy) >= 7) ?? null, revisiones,
    pendientes: revisiones.filter((r) => r.respuesta === 'despues' || r.respuesta == null), sin_migracion: false };
}
