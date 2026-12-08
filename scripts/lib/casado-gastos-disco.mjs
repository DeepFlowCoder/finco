// Armado único del casado; no abre libros ni inicia transacciones. El escritor es su dueño.
import { createHash } from 'node:crypto';
import { dirname, basename, join } from 'node:path';
import { leerJsonPrivado } from './acciones/json-privado.mjs';
import { anotacionesVigentes, validarRegistroAnotaciones, registroAnotacionesVacio } from './gasto-anotado.mjs';
import { normalizarEtiqueta } from './identidad-entidad.mjs';
import { casarGastos } from './casado-gastos.mjs';

const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const existe = (db, tabla) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(tabla));
export const casadoDisponible = (db) => existe(db, 'casado_gasto');

export function registroDeAnotacionesDelDb(db) {
  const ruta = db.prepare('PRAGMA database_list').all().find((r) => r.name === 'main')?.file;
  if (!ruta) return registroAnotacionesVacio();
  const dir = dirname(ruta);
  const l = leerJsonPrivado(join(dir, basename(dir) === 'base_datos' ? '..' : '.', 'gastos-anotados.json'));
  if (!l.existe) return registroAnotacionesVacio();
  if (!l.ok || !validarRegistroAnotaciones(l.valor)) throw new Error('anotaciones-ilegibles');
  return l.valor;
}

export function mediosDelCasado(db) {
  const medios = [];
  for (const entidad of ['tarjeta', 'cuenta']) if (existe(db, entidad))
    for (const m of db.prepare(`SELECT etiqueta, institucion FROM ${entidad}`).all())
      medios.push({ entidad, clave: normalizarEtiqueta(m.etiqueta), institucion: m.institucion });
  return (medio, clave) => {
    const m = medios.find((x) => x.entidad === medio && x.clave === clave);
    // Una carpeta compartida por dos entidades no identifica una cuenta estable.
    return m?.institucion && medios.filter((x) => x.institucion === m.institucion).length === 1 ? m.institucion : null;
  };
}

export function observacionDeAnotacion(a, institucionDe) {
  return { id: `a:${a.id ?? 'nueva'}:${hash(a)}`, fuente: 'anotacion', cuenta: institucionDe(a.medio, a.clave),
    moneda: a.moneda, fecha: a.fecha, monto_centavos: -a.centavos, descripcion: a.concepto ?? 'Gasto anotado',
    evidencia: hash(a), anotacion: a };
}

/** La identidad del CSV es una fila exacta + ocurrencia DENTRO de cada export (no el orden global).
 * Exportar otra vez conserva la multiplicidad, sin borrar observaciones ausentes en la foto nueva.
 * Se conserva CADA evidencia cruda, incluso cuando dos fotos aportan la misma observación.
 */
export function observacionesCsv(db) {
  if (!existe(db, 'actividad_observada')) return [];
  const filas = db.prepare('SELECT * FROM actividad_observada ORDER BY id, linea_hash').all();
  const ocurrencias = new Map(), unicas = new Map();
  for (const f of filas) {
    const forma = [f.institucion, f.fecha, f.moneda, f.monto_centavos, f.descripcion];
    const llave = JSON.stringify([f.origen_sha256, forma]);
    const n = ocurrencias.get(llave) ?? 0;
    ocurrencias.set(llave, n + 1);
    const id = `c:${hash([...forma, n])}`;
    const evidencia = `${f.origen_sha256}:${f.linea_hash}`;
    const anterior = unicas.get(id);
    if (anterior) anterior.evidencias.push(evidencia);
    else unicas.set(id, { id, fuente: 'csv', cuenta: f.institucion, moneda: f.moneda, fecha: f.fecha,
      monto_centavos: f.monto_centavos, descripcion: f.descripcion, evidencias: [evidencia], fila: f });
  }
  return [...unicas.values()].map((o) => ({ ...o, evidencia: JSON.stringify(o.evidencias.sort()) }));
}

export function leerCasado(db, { registro = registroAnotacionesVacio(), hoy } = {}) {
  const institucionDe = mediosDelCasado(db);
  const estados = db.prepare(`SELECT t.*, e.institucion, e.origen_sha256 FROM transaccion t
    JOIN estado_cuenta e ON e.id=t.estado_id WHERE t.estado='liquidada'`).all().map((f) => ({
    id: `e:${f.origen_sha256}:${f.linea_hash}`, fuente: 'estado', cuenta: f.institucion, fecha: f.fecha,
    moneda: f.moneda, monto_centavos: f.monto_centavos, descripcion: f.descripcion,
    evidencia: `${f.origen_sha256}:${f.linea_hash}`, fila: f,
  }));
  const csv = observacionesCsv(db);
  const anotadas = anotacionesVigentes(registro).filter((a) => a.medio !== 'efectivo' && a.moneda === 'MXN')
    .map((a) => observacionDeAnotacion(a, institucionDe));
  const eventos = casadoDisponible(db) ? db.prepare('SELECT * FROM casado_gasto ORDER BY id').all() : [];
  const observaciones = [...estados, ...csv, ...anotadas];
  // El último movimiento no demuestra un intervalo documental completo. Sin una declaración
  // de cobertura completa NO se deriva «no encontrada», aunque haya pasado el corte.
  const entrada = { observaciones, eventos, hoy };
  return { ...casarGastos(entrada), ...entrada, institucionDe };
}

export function guardarVinculo(db, acto, a, b, autor, creado_en, automatico = false) {
  const info = db.prepare(`INSERT INTO casado_gasto
    (acto, izquierda, derecha, evidencia_izquierda, evidencia_derecha, autor, creado_en, automatico) VALUES (?,?,?,?,?,?,?,?)`)
    .run(acto, a.id, b.id, a.evidencia, b.evidencia, autor, creado_en, automatico ? 1 : 0);
  const id = Number(info.lastInsertRowid);
  if (!db.prepare('SELECT 1 FROM casado_gasto WHERE id=? AND acto=? AND izquierda=? AND derecha=?').get(id, acto, a.id, b.id))
    throw new Error('casado-no-guardado');
  return id;
}

/** Dentro de la MISMA transacción de la ingesta; reingestar/casar otra vez no agrega vínculos. */
export function sincronizarCasado(db, { registro, autor = 'sistema:ingesta', ahora = new Date().toISOString() } = {}) {
  if (!casadoDisponible(db)) return;
  const r = leerCasado(db, { registro: registro ?? registroDeAnotacionesDelDb(db) });
  const porId = new Map(r.observaciones.map((o) => [o.id, o]));
  for (const v of r.vinculos.filter((v) => !v.guardado))
    guardarVinculo(db, 'vincular', porId.get(v.izquierda), porId.get(v.derecha), autor, ahora, true);
}

/** Sólo filas que cuentan, con la forma bancaria que ya consume el presupuesto. */
export function actividadDelCasado(r) {
  const base = r.observaciones.filter((o) => o.fuente === 'csv' && r.estados.get(o.id).cuenta).map((o) => ({
    id: `p:${o.id}`, linea_hash: o.fila.linea_hash, fecha: o.fecha, periodo: o.fecha.slice(0, 7),
    monto_centavos: o.monto_centavos, moneda: o.moneda, institucion: o.cuenta, descripcion: o.descripcion,
    lado: o.monto_centavos < 0 ? 'cargo' : 'abono', provisional: true,
  }));
  return { base, movimientos: base, texto: base, n: base.length };
}
