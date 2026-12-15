// acciones/revision — la revisión EN ESPERA de un documento, como acto de la app (I3, recibo 0389).
//
// El despacho no abre archivos ni juzga: este acto resuelve DÓNDE vive el registro (bajo la raíz de
// la cobertura, como la geometría del recorte), mide la versión de la lectura y la huella del libro,
// y compone la lib PURA (`revision-documento.mjs`) con su armado en disco
// (`revision-documento-disco.mjs`). Cada escritura va bajo el candado A1 con autor y acto.

import { join } from "node:path";
import { firmaDeLectura } from "../fill-rate-disco.mjs";
import { shaDeArchivo } from "./json-privado.mjs";
import {
  errorDeCorreccion, ponerRevision, quitarRevision, revisionDe, revisionesDeOtroArchivo,
  vigenciaDeRevision, resumenDeEsperas,
} from "../revision-documento.mjs";
import { leerRevisiones, mutarRevisiones, RUTA_REVISIONES_DEFAULT } from "../revision-documento-disco.mjs";
import { rutaHogar } from "../hogar-unidad.mjs";

export { errorDeCorreccion };

/** Con `--raiz` de descarte (pruebas, falsadores), nada cae en el `data/` real. */
export const rutaDeRevisiones = ({ rutas = {}, raiz = null } = {}) =>
  rutas.revisiones ?? (raiz ? rutaHogar(join("data", "revisiones-documento.json"), raiz) : RUTA_REVISIONES_DEFAULT);

/** La versión de la lectura de un documento del plan: la firma del perfil (cambia ⇒ otras `ref`). */
export const lecturaDe = ({ carpeta, ocr }) => firmaDeLectura({ institucion: carpeta, ocr });

const huellaDelLibro = (db) => (db ? shaDeArchivo(db) : null);

/** La lista «En espera», sin valores tecleados, o `null` si el registro no se lee. */
export function esperas(ctx) {
  const l = leerRevisiones(rutaDeRevisiones(ctx));
  return l.ok ? resumenDeEsperas(l.registro) : null;
}

/**
 * La revisión de un documento abierto y lo que la pantalla puede decir de ella. `correcciones`
 * sólo trae las de una revisión VIGENTE: una atada a otra lectura o base se nombra y no se aplica.
 */
export function deDocumento(ctx, documento) {
  const l = leerRevisiones(rutaDeRevisiones(ctx));
  if (!l.ok) return l;
  const r = revisionDe(l.registro, documento.sha);
  const otras = revisionesDeOtroArchivo(l.registro, documento).map((x) => ({ sha: x.sha, rev: x.rev, n_correcciones: x.correcciones.length, base: x.base }));
  if (!r) return { ok: true, guardada: null, vista: null, correcciones: [], otras };
  const v = vigenciaDeRevision(r, { ...documento, libro: huellaDelLibro(ctx.rutas?.db) });
  const vista = {
    rev: r.rev, estado: r.estado, intento: r.intento, vigente: v.vigente, cambios: v.cambios,
    libro_cambio: v.libro_cambio, base: r.base, causas: r.correcciones.map((c) => c.modo),
    actualizada_en: r.actualizada_en, actualizada_por: r.actualizada_por,
  };
  return { ok: true, guardada: r, vista, correcciones: v.vigente ? r.correcciones : [], otras };
}

function mutar(ctx, acto, decidir) {
  try {
    return mutarRevisiones(rutaDeRevisiones(ctx), decidir, { db: ctx.rutas?.db, quien: ctx.quien ?? "titular:mac", via: ctx.via ?? "app-local", acto, entidad: "documento" });
  } catch (e) {
    if (e.codigo === "escritura-en-curso" || e.codigo === "libro-mas-nuevo-que-el-codigo") return { ok: false, motivo: e.codigo };
    throw e;
  }
}

/**
 * Pone la revisión de un documento con la `rev` que la pantalla vio. Lo que se guarda lleva la
 * versión de la lectura y la huella del libro de AHORA (la de la prueba que se acaba de correr).
 */
export function guardar(ctx, documento, { revVista, estado, intento, correcciones, libro = undefined, acto = "corregir.borrador" }) {
  return mutar(ctx, acto, (reg) => ponerRevision(reg, {
    sha: documento.sha, institucion: documento.institucion, periodo: documento.periodo,
    carpeta: documento.carpeta, base: documento.base, lectura: documento.lectura,
    libro: libro === undefined ? huellaDelLibro(ctx.rutas?.db) : libro, estado, intento, correcciones,
    revVista, ahora: (ctx.ahora ?? new Date()).toISOString(), quien: ctx.quien ?? "titular:mac",
  }));
}

/** Descarta una revisión por su sha y la `rev` vista, SIN leer el documento. */
export const descartar = (ctx, { sha, revVista }) => mutar(ctx, "corregir.descartar", (reg) => quitarRevision(reg, { sha, revVista }));

/** Cierra la revisión de un documento que ya entró al libro (si no había, no es un error). */
export function cerrar(ctx, sha) {
  const w = mutar(ctx, "corregir.cerrar", (reg) => (revisionDe(reg, sha) ? quitarRevision(reg, { sha }) : { ok: false, motivo: "revision-documento-no-esta" }));
  return w.ok || w.motivo === "revision-documento-no-esta" ? { ok: true } : w;
}

export const revision = Object.freeze({ rutaDeRevisiones, lecturaDe, esperas, deDocumento, guardar, descartar, cerrar, errorDeCorreccion });
