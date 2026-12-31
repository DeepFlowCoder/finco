// I1: un armado de sólo lectura, sin defaults al libro o a los archivos del capitán.
import { abrirLedgerLectura, tablaExiste, LECTOR_DE_ENTIDAD, leerParticipantes, leerVerificaciones, leerDocumentos, datosDeResolucion, leerSolicitudesDato } from "./ledger.mjs";
import { solicitudAbierta } from "./dato-resolucion.mjs";
import { leerSaldos, rutaDeSaldos } from "./saldo-hoy-disco.mjs";
import { pendientesDeSaldos } from "./saldo-hoy.mjs";
import { casadoDisponible, leerCasado, registroDeAnotacionesDelDb } from './casado-gastos-disco.mjs';
import { mapaDesdeDisco } from "./cobertura-disco.mjs";
import { leerCategorizacion } from "./presupuesto-disco.mjs";
import { armarInsumos, leerLedger, componer } from "./acciones/comun.mjs";
import { componerPendientesDatos, esperaPapel } from "./pendientes-datos.mjs";
import { agruparPorTarea, etapaDePendiente, viaDePendiente } from "./puesta-a-punto.mjs";
import { pendientesDeClasificacion } from "./pendientes-clasificacion.mjs";
const intentar = (f) => { try { return f(); } catch { return null; } };

/** PP1: lectura independiente; fallar aquí no vuelve desconocida la puesta a punto. */
export function clasificacionDelLibro(db, rutas, hoy) {
  return intentar(() => {
    if (!rutas.taxonomia || !rutas.local || !rutas.reclasificaciones) return null;
    const cat = leerCategorizacion({ taxonomyPath: rutas.taxonomia, localPath: rutas.local, storePath: rutas.reclasificaciones });
    if (!cat.ok || !tablaExiste(db, "transaccion")) return null;
    const { filas } = componer(armarInsumos({ ...cat, ledger: leerLedger(db), hoy }));
    return pendientesDeClasificacion({ filas, sinCategoria: cat.tax.sin_categoria });
  });
}

/** I5: cada alcance resuelto (estado, solicitud abierta) y las huellas de los documentos ya leídos. Sin valores. */
export function datosDelLibro(db, rutas = null) {
  const saldos = rutas?.db ? leerSaldos(rutaDeSaldos(rutas)) : { ok: true, registro: { observaciones: [] } };
  if (!saldos.ok) throw new Error('saldo-ilegible');
  const d = datosDeResolucion(db);
  const compras = [];
  if (casadoDisponible(db)) {
    const c = leerCasado(db, { registro: registroDeAnotacionesDelDb(db) });
    const medios = ['tarjeta', 'cuenta'].flatMap((entidad) => db.prepare(`SELECT etiqueta, institucion FROM ${entidad}`).all().map((f) => ({ ...f, entidad })));
    for (const o of c.observaciones.filter((o) => c.estados.get(o.id).estado === 'en-revision')) {
      const m = medios.filter((m) => m.institucion === o.cuenta);
      compras.push({ entidad: o.anotacion?.medio ?? (m.length === 1 ? m[0].entidad : 'documental'),
        clave: o.anotacion?.clave ?? (m.length === 1 ? m[0].etiqueta : o.cuenta), ref: o.id });
    }
  }
  const solicitudes = leerSolicitudesDato(db);
  const delAlcance = (xs, r) => xs.filter((x) => x.entidad === r.entidad && x.clave === r.clave && x.campo === r.campo);
  const claves = new Map([...d.porAlcance.values()].map((r) => [`${r.entidad}|${r.clave}|${r.campo}`, r]));
  for (const s of solicitudes) {
    const k = `${s.entidad}|${s.clave}|${s.campo}`;
    if (!claves.has(k)) claves.set(k, { entidad: s.entidad, clave: s.clave, campo: s.campo, estado: "sin-observaciones" });
  }
  return {
    compras,
    saldos: pendientesDeSaldos(saldos.registro),
    alcances: [...claves.values()].map((r) => ({ entidad: r.entidad, clave: r.clave, campo: r.campo, estado: r.estado,
      solicitud: Boolean(solicitudAbierta(delAlcance(solicitudes, r), delAlcance(d.observaciones, r))) })),
    evidencias: [...new Set(d.observaciones.map((o) => o.evidencia).filter(Boolean))],
  };
}

/** Puede compartir la apertura del tablero/registro; una tabla ausente no equivale a []. */
export function insumosDePendientesDatos(db, rutas, { hoy, mapa = undefined } = {}) {
  const registro = intentar(() => {
    for (const ent of [...Object.keys(LECTOR_DE_ENTIDAD), "participante", "entidad_retirada"]) {
      if (!tablaExiste(db, ent)) throw new Error("fuente-ausente");
      db.prepare(`SELECT * FROM ${ent} LIMIT 0`).all();
    }
    return { porEntidad: Object.fromEntries(Object.entries(LECTOR_DE_ENTIDAD).map(([e, f]) => [e, f(db)])), participantes: leerParticipantes(db) };
  });
  const datos = intentar(() => datosDelLibro(db, rutas));
  // Las marcas y los datos entre fuentes se leen del MISMO libro: si uno no se lee, la verificación es desconocida.
  const verificaciones = datos ? intentar(() => tablaExiste(db, "verificacion") ? leerVerificaciones(db) : null) : null;
  const documentos = intentar(() => tablaExiste(db, "documento") ? leerDocumentos(db) : null);
  const cobertura = (mapa === undefined ? rutas.raiz ? mapaDesdeDisco({ raiz: rutas.raiz, dbPath: rutas.db, hoy, medirLegibilidad: false }) : null : mapa)?.cobertura ?? null;
  // Conservar la historia no vuelve a exigir los documentos de una cuenta retirada.
  const retiradas = intentar(() => db.prepare(`SELECT entidad, etiqueta FROM entidad_retirada`).all());
  const filasRetiradas = intentar(() => [...db.prepare("SELECT 'tarjeta' AS entidad, etiqueta, institucion FROM tarjeta").all(),
    ...db.prepare("SELECT 'prestamo' AS entidad, etiqueta, institucion FROM prestamo").all()].filter((f) => retiradas?.some((r) => r.entidad === f.entidad && r.etiqueta === f.etiqueta)));
  return { porEntidad: registro?.porEntidad ?? null, participantes: registro?.participantes ?? null, verificaciones, datos,
    documentos: documentos?.filter((d) => !retiradas?.some((r) => r.entidad === d.sujeto_entidad && r.etiqueta === d.sujeto_etiqueta)) ?? null,
    cobertura: cobertura ? { ...cobertura, cuentas: cobertura.cuentas.map((c) => ({ ...c,
      retirada: filasRetiradas?.some((f) => f.institucion === c.cuenta) && !Object.values(registro?.porEntidad ?? {}).flat().some((f) => f.institucion === c.cuenta) })) } : null,
    hoy };
}

export function leerPendientesDatos(rutas, { hoy, mapa, requeridos = [] } = {}) {
  const insumos = intentar(() => {
    const db = abrirLedgerLectura(rutas.db);
    try { return insumosDePendientesDatos(db, rutas, { hoy, mapa }); } finally { db.close(); }
  });
  return componerPendientesDatos({ ...(insumos ?? { hoy }), requeridos });
}

/**
 * The setup and coverage tasks as «Tu semana», «Tus tarjetas» and the CFO's `tus-tarjetas` read them: the same list as «Tu
 * registro», without what only waits for paper, grouped by task. `mapa` is the coverage map it was judged on (null without a
 * household root). A reading that fails gives `tareas: null`, never an empty list («todo al día» is never invented).
 */
export function leerTareasDePuesta(rutas, { raiz = null, hoy } = {}) {
  let mapa = null;
  try {
    mapa = raiz ? mapaDesdeDisco({ raiz, dbPath: rutas.db, hoy, medirLegibilidad: false }) : null;
    const p = leerPendientesDatos({ ...rutas, reclasificaciones: rutas.store }, { hoy, mapa });
    const tareas = agruparPorTarea(p.lista.filter((x) => !esperaPapel(x)).map((x) => ({ ...x, entidad: x.objeto.entidad, etiqueta: x.objeto.etiqueta, etapa: etapaDePendiente(x), ...viaDePendiente(x) })));
    return { mapa, tareas };
  } catch { return { mapa, tareas: null }; }
}
