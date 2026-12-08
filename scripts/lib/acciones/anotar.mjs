// I8 · Anotar un gasto: registro local append-only, privado y restaurable. I9 anexa vínculos al
// libro sin tocar movimientos/aserciones. Corregir SUSTITUYE; retirar es un evento.
import { readFileSync } from 'node:fs';
import { abrirLedgerLectura, openLedger, exigirEscrituraSegura, leerTarjetas, leerCuentas, leerRetiradas, leerActividadProvisional } from '../ledger.mjs';
import { sincronizarCasado } from '../casado-gastos-disco.mjs';
import { normalizarEtiqueta } from '../identidad-entidad.mjs';
import { RUTA_TAXONOMIA } from '../presupuesto-disco.mjs';
import { nombreDeCategoria } from '../nombres-del-hogar.mjs';
import { capturaDeAnotacion, anotacionesVigentes, posiblesDuplicados, estadoDeAnotacion, validarRegistroAnotaciones } from '../gasto-anotado.mjs';
import { leerAnotaciones, rutaDeAnotaciones, contextoDeAnotaciones, rutaDeLineas, rutaDeApodos, leerPorRevisar, leerApodos } from '../gasto-anotado-disco.mjs';
import { leerLineas } from '../linea-de-gasto.mjs';
import { lineasPorRevisar, validarRegistroLineas } from '../linea-por-revisar.mjs';
import { escribirJsonPrivado, shaDeTexto } from './json-privado.mjs';
import { armarPlan, negativa, estable } from './comun.mjs';
import { conEscritura, autorDeEscritura } from '../escritura-real.mjs';
import { hoyLocal } from '../fecha-local.mjs';
export { MEDIOS_DE_GASTO, ESTADOS_DE_ANOTACION, GLOSAS_ANOTAR, pedidoDeAnotacion, estadoDeAnotacion } from '../gasto-anotado.mjs';
export { leerAnotaciones, rutaDeAnotaciones, rutaDeLineas, rutaDeApodos } from '../gasto-anotado-disco.mjs';
export { MOTIVOS_DE_LINEA } from '../linea-de-gasto.mjs';
export { pedidoDeLinea } from '../linea-por-revisar.mjs';

/** Lo que nombra una mecánica del banco, no una compra: el retiro, la comisión, la parcialidad a meses. */
const NO_SON_COMPRAS = new Set(['gasto.efectivo', 'gasto.comisiones', 'gasto.msi-parcialidad']);
/** Las categorías que una compra puede llevar: las de gasto que se cargan, con su nombre del hogar. */
export function categoriasDeGasto(tax) {
  return (tax?.categorias ?? []).filter((c) => c.tipo === 'gasto' && ['cargo', 'ambos'].includes(c.lado) && !NO_SON_COMPRAS.has(c.id))
    .map((c) => ({ id: c.id, nombre: nombreDeCategoria(c.id) })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export function ver(rutas, { hoy = hoyLocal() } = {}) {
  const l = leerAnotaciones(rutaDeAnotaciones(rutas));
  if (!l.ok) return l;
  const pr = leerPorRevisar(rutaDeLineas(rutas));
  if (!pr.ok) return pr;
  // Un archivo de apodos ilegible no cierra la pantalla: sólo la línea se niega (`apodos: null`).
  const ap = leerApodos(rutaDeApodos(rutas));
  let categorias;
  try { categorias = categoriasDeGasto(JSON.parse(readFileSync(rutas.taxonomia ?? RUTA_TAXONOMIA, 'utf8'))); } catch { return negativa('anotaciones-ilegibles'); }
  let db;
  try {
    db = abrirLedgerLectura(rutas.db);
    const cuentasFuera = new Set(leerRetiradas(db, 'cuenta').map((r) => normalizarEtiqueta(r.etiqueta)));
    const medios = [
      ...leerTarjetas(db).map((t) => ({ entidad: 'tarjeta', etiqueta: t.etiqueta, institucion: t.institucion ?? null })),
      ...leerCuentas(db).filter((c) => !cuentasFuera.has(normalizarEtiqueta(c.etiqueta))).map((c) => ({ entidad: 'cuenta', etiqueta: c.etiqueta, institucion: c.institucion ?? null })),
    ];
    const ctx = contextoDeAnotaciones(db, { actividad: leerActividadProvisional(db), hoy, registro: l.registro });
    const vigentes = anotacionesVigentes(l.registro).map((a) => ({ ...a, estado: estadoDeAnotacion(a, ctx) }));
    // Foto lógica de lo que decide el estado: si cambia (un estado nuevo, otra foto), el plan caduca.
    const base = shaDeTexto(estable({ medios, cortes: ctx.cortes, fotos: ctx.fotos, vigentes: vigentes.map((a) => [a.id, a.estado]),
      casado: ctx.casado ? { observaciones: ctx.casado.observaciones.map((o) => [o.id, o.evidencia]), eventos: ctx.casado.eventos } : null }));
    return { ok: true, rutas, hoy, medios, categorias, registro: l.registro, sha: l.sha, vigentes, ctx, base,
      porRevisar: lineasPorRevisar(pr.valor), apodos: ap.ok ? ap.valor.apodos : null };
  } catch { return negativa('anotaciones-ilegibles'); }
  finally { db?.close(); }
}

/** `op`: `anotar` (con `sustituye` para corregir) o `retirar` (con `id`). */
export function simular(est, pedido = {}) {
  if (!est?.ok) return negativa('anotaciones-ilegibles');
  const vigente = (n) => est.vigentes.find((a) => a.id === Number(n)) ?? null;
  if (pedido.op === 'retirar') {
    const a = vigente(pedido.id);
    if (!a) return negativa('no-vigente');
    return armarPlan({ accion: 'gasto.retirar', firma: { retira: a.id, base: est.base, registro: est.sha }, est, evento: { tipo: 'retiro', retira: a.id }, anotacion: a, duplicados: [] });
  }
  const c = capturaDeAnotacion(pedido, { medios: est.medios, categorias: est.categorias.map((x) => x.id), hoy: est.hoy });
  if (!c.ok) return c;
  if (c.anotacion.sustituye !== null && !vigente(c.anotacion.sustituye)) return negativa('no-vigente');
  const duplicados = posiblesDuplicados(est.vigentes, c.anotacion);
  const anotacion = { ...c.anotacion, estado: estadoDeAnotacion(c.anotacion, est.ctx) };
  return armarPlan({ accion: 'gasto.anotar', firma: { anotacion: c.anotacion, duplicados, base: est.base, registro: est.sha },
    est, evento: c.anotacion, anotacion, duplicados });
}

/** `linea`: el id de la línea por revisar que este formulario completa; al guardar la anotación queda `resuelta`. */
export function aplicar(plan, { token, otra = false, quien = 'titular:mac', via = 'app-local', linea = null } = {}) {
  if (!plan?.ok || !['gasto.anotar', 'gasto.retirar'].includes(plan.accion)) return negativa('plan-invalido');
  if (token !== plan.token) return negativa('simulacion-caducada');
  // La misma compra dos veces se guarda sólo con un «sí, es otra» explícito: no se adivina cuál sobra.
  if (plan.duplicados.length && otra !== true) return negativa('falta-segundo-si');
  const rutas = plan.est.rutas;
  const ruta = rutaDeAnotaciones(rutas);
  return conEscritura([ruta, rutaDeLineas(rutas), rutas.db], { db: rutas.db, quien, via, acto: plan.accion, entidad: 'actividad' }, () => {
    const actual = ver(rutas, { hoy: plan.est.hoy });
    if (!actual.ok) return actual;
    if (actual.sha !== plan.est.sha || actual.base !== plan.est.base) return negativa('simulacion-caducada');
    const autor = autorDeEscritura({ quien, via, acto: plan.accion, entidad: 'actividad' });
    const eventos = actual.registro.eventos;
    const evento = { id: eventos.length + 1, ...plan.evento, autor: `${autor.quien}:${autor.dispositivo}`, capturado_en: new Date().toISOString() };
    const registro = { formato: 1, eventos: [...eventos, evento] };
    if (!validarRegistroAnotaciones(registro)) return negativa('anotacion-invalida');
    const esperado = escribirJsonPrivado(ruta, registro);
    const post = leerAnotaciones(ruta);
    if (!post.ok || post.sha !== esperado) return negativa('anotaciones-ilegibles');
    const db = openLedger(rutas.db);
    try {
      exigirEscrituraSegura(db, 'gasto.anotar');
      db.exec('BEGIN');
      try { sincronizarCasado(db, { registro, autor: evento.autor }); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    } finally { db.close(); }
    if (plan.accion === 'gasto.anotar' && linea) resolverLinea(rutas, Number(linea), evento.id, autor);
    return { ok: true, evento, anotacion: plan.anotacion };
  });
}

/** Dentro de una escritura que ya tiene el candado de `lineas-por-revisar.json`. Lo ya cerrado se ignora: la anotación ya se guardó. */
function resolverLinea(rutas, id, anotacion, autor) {
  const ruta = rutaDeLineas(rutas);
  const l = leerPorRevisar(ruta);
  if (!l.ok || !lineasPorRevisar(l.valor).some((x) => x.id === id)) return;
  agregarEventos(ruta, l.valor, [{ tipo: 'resuelta', retira: id, anotacion }], autor);
}

function agregarEventos(ruta, registro, nuevos, autor) {
  const ahora = new Date().toISOString();
  const eventos = nuevos.reduce((acc, e) => [...acc, { id: acc.length + 1, ...e, autor: `${autor.quien}:${autor.dispositivo}`, capturado_en: ahora }], registro.eventos);
  const siguiente = { formato: 1, eventos };
  if (!validarRegistroLineas(siguiente)) return negativa('anotacion-invalida');
  const esperado = escribirJsonPrivado(ruta, siguiente);
  const post = leerPorRevisar(ruta);
  return post.ok && post.sha === esperado ? { ok: true, eventos: eventos.slice(registro.eventos.length) } : negativa('lineas-ilegibles');
}

/** Guarda en «Por revisar» lo que no se leyó completo: `{texto, motivos, parcial}` por línea. No cuenta en nada. */
export function guardarPorRevisar(rutas, entradas, { quien = 'titular:mac', via = 'app-local' } = {}) {
  if (!entradas.length) return { ok: true, eventos: [] };
  const acto = 'gasto.revisar';
  return conEscritura([rutaDeLineas(rutas), rutas.db], { db: rutas.db, quien, via, acto, entidad: 'actividad' }, () => {
    const l = leerPorRevisar(rutaDeLineas(rutas));
    if (!l.ok) return l;
    return agregarEventos(rutaDeLineas(rutas), l.valor, entradas.map((e) => ({ tipo: 'linea', texto: e.texto, motivos: e.motivos, parcial: e.parcial })),
      autorDeEscritura({ quien, via, acto, entidad: 'actividad' }));
  });
}

/** «Descartar» es un evento: la línea queda en el historial y sale de la franja. */
export function descartarLinea(rutas, id, { quien = 'titular:mac', via = 'app-local' } = {}) {
  const acto = 'gasto.revisar';
  return conEscritura([rutaDeLineas(rutas), rutas.db], { db: rutas.db, quien, via, acto, entidad: 'actividad' }, () => {
    const l = leerPorRevisar(rutaDeLineas(rutas));
    if (!l.ok) return l;
    if (!lineasPorRevisar(l.valor).some((x) => x.id === Number(id))) return negativa('no-vigente');
    return agregarEventos(rutaDeLineas(rutas), l.valor, [{ tipo: 'descarte', retira: Number(id) }], autorDeEscritura({ quien, via, acto, entidad: 'actividad' }));
  });
}

/**
 * «Escríbelo en una línea». `modo`: `directo` (la respuesta 3 del plan) simula y aplica en la MISMA
 * petición la línea completa y sin posible duplicado; todo lo demás va a «Por revisar». `revisar`
 * guarda nada: una sola línea completa vuelve para mostrarse antes de guardar, y varias quedan por revisar.
 * Cada línea se lee contra lo que ya guardaron las anteriores, así que dos iguales en el mismo texto avisan.
 */
export function lineas(rutas, textoLibre, { hoy = hoyLocal(), modo = 'directo', quien = 'titular:mac', via = 'app-local' } = {}) {
  let est = ver(rutas, { hoy });
  if (!est.ok) return est;
  if (est.apodos === null) return negativa('apodos-ilegibles');
  const lecturas = leerLineas(textoLibre, { hoy, medios: est.medios, categorias: est.categorias, apodos: est.apodos });
  if (!lecturas.length) return negativa('linea-vacia');
  if (modo === 'revisar' && lecturas.length === 1 && lecturas[0].ok) return { ok: true, resultados: [{ texto: lecturas[0].texto, estado: 'para-confirmar', pedido: lecturas[0].pedido }] };
  const resultados = [];
  const aRevisar = [];
  const parar = (l, motivos, parcial) => { aRevisar.push({ texto: l.texto, motivos, parcial }); resultados.push({ texto: l.texto, estado: 'por-revisar', motivos }); };
  for (const l of lecturas) {
    if (!l.ok) { parar(l, l.motivos, l.parcial); continue; }
    if (modo === 'revisar') { parar(l, [], parcialDePedido(l.pedido)); continue; }
    const plan = simular(est, l.pedido);
    if (!plan.ok) { parar(l, ['no-valida'], parcialDePedido(l.pedido)); continue; }
    if (plan.duplicados.length) { parar(l, ['posible-duplicado'], parcialDePedido(l.pedido)); continue; }
    const r = aplicar(plan, { token: plan.token, quien, via });
    if (!r.ok) return r;
    resultados.push({ texto: l.texto, estado: 'anotada', anotacion: r.anotacion, evento: r.evento });
    est = ver(rutas, { hoy });
    if (!est.ok) return est;
  }
  const g = guardarPorRevisar(rutas, aRevisar, { quien, via });
  return g.ok ? { ok: true, resultados } : g;
}

/** Del pedido completo, sólo los campos que el registro de «Por revisar» admite (sin vacíos). */
export const parcialDePedido = (p) => Object.fromEntries(['importe', 'medio', 'fecha', 'concepto', 'categoria', 'moneda'].filter((k) => p[k]).map((k) => [k, p[k]]));

export const anotar = Object.freeze({ ver, simular, aplicar, lineas, guardarPorRevisar, descartarLinea });
