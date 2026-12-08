// I8 · El armado impuro de los gastos anotados, UNA vez: la ruta, la lectura y el contexto del libro
// con que `estadoDeAnotacion` juzga. Lo usan el acto y la composición del seguimiento.
import { basename, dirname, join } from 'node:path';
import { leerJsonPrivado } from './acciones/json-privado.mjs';
import { leerTarjetas, leerCuentas, cortesProvisionales } from './ledger.mjs';
import { normalizarEtiqueta } from './identidad-entidad.mjs';
import { validarRegistroAnotaciones, registroAnotacionesVacio } from './gasto-anotado.mjs';
import { validarRegistroLineas, registroLineasVacio, validarApodos, apodosVacios } from './linea-por-revisar.mjs';
import { casadoDisponible, leerCasado, observacionDeAnotacion } from './casado-gastos-disco.mjs';
import { casarGastos } from './casado-gastos.mjs';

export const rutaDeAnotaciones = (rutas) => rutas.gastosAnotados
  ?? join(dirname(rutas.db), basename(dirname(rutas.db)) === 'base_datos' ? '..' : '.', 'gastos-anotados.json');

export function leerAnotaciones(ruta) {
  try {
    const l = leerJsonPrivado(ruta);
    if (!l.existe) return { ok: true, registro: registroAnotacionesVacio(), sha: null };
    return l.ok && validarRegistroAnotaciones(l.valor) ? { ok: true, registro: l.valor, sha: l.sha } : { ok: false, motivo: 'anotaciones-ilegibles' };
  } catch { return { ok: false, motivo: 'anotaciones-ilegibles' }; }
}

const juntoAlRegistro = (rutas, nombre) => join(dirname(rutaDeAnotaciones(rutas)), nombre);
export const rutaDeLineas = (rutas) => rutas.lineasPorRevisar ?? juntoAlRegistro(rutas, 'lineas-por-revisar.json');
export const rutaDeApodos = (rutas) => rutas.apodosMedios ?? juntoAlRegistro(rutas, 'apodos-medios.json');

function leerArchivo(ruta, vacio, valido, motivo) {
  try {
    const l = leerJsonPrivado(ruta);
    if (!l.existe) return { ok: true, valor: vacio(), sha: null };
    return l.ok && valido(l.valor) ? { ok: true, valor: l.valor, sha: l.sha } : { ok: false, motivo };
  } catch { return { ok: false, motivo }; }
}
export const leerPorRevisar = (ruta) => leerArchivo(ruta, registroLineasVacio, validarRegistroLineas, 'lineas-ilegibles');
export const leerApodos = (ruta) => leerArchivo(ruta, apodosVacios, validarApodos, 'apodos-ilegibles');

/** Para la composición: el registro o una excepción nombrada. Ilegible no se compone «sin ellas» en silencio. */
export function anotacionesDelLibro(dbPath) {
  const l = leerAnotaciones(rutaDeAnotaciones({ db: dbPath }));
  if (!l.ok) throw new Error('anotaciones-ilegibles');
  return l.registro;
}

/**
 * Lo que el libro sabe para juzgar una anotación: carpeta de cada medio (también los retirados:
 * una anotación vieja conserva su medio), último corte por carpeta y última fecha de la foto CSV.
 * `actividad` es la lectura de `leerActividadProvisional` ya hecha por quien compone.
 */
export function contextoDeAnotaciones(db, { actividad, hoy, registro = registroAnotacionesVacio(), casado = null }) {
  const carpetas = new Map();
  for (const t of leerTarjetas(db, { incluirRetiradas: true })) carpetas.set(`tarjeta|${normalizarEtiqueta(t.etiqueta)}`, t.institucion ?? null);
  for (const c of leerCuentas(db)) carpetas.set(`cuenta|${normalizarEtiqueta(c.etiqueta)}`, c.institucion ?? null);
  const fotos = {};
  for (const m of actividad?.movimientos ?? []) if (!fotos[m.institucion] || m.fecha > fotos[m.institucion]) fotos[m.institucion] = m.fecha;
  const base = { institucionDe: (medio, clave) => carpetas.get(`${medio}|${clave}`) ?? null, cortes: cortesProvisionales(db), fotos, hoy };
  if (!casadoDisponible(db)) return base;
  const r = casado ?? leerCasado(db, { registro, hoy });
  return { ...base, institucionDe: r.institucionDe, casado: r, juzgar(a) {
    const o = r.observaciones.find((o) => o.fuente === 'anotacion' && o.anotacion.id === a.id);
    if (o) return r.estados.get(o.id).estado;
    const nueva = observacionDeAnotacion(a, r.institucionDe);
    const entrada = { ...r, observaciones: [...r.observaciones.filter((x) => x.anotacion?.id !== a.sustituye), nueva] };
    return casarGastos(entrada).estados.get(nueva.id).estado;
  } };
}
