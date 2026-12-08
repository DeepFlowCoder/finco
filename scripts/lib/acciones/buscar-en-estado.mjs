// acciones/buscar-en-estado — «Búscalo en tu estado de <mes>» (D4 del capitán 2026-12-01, recibo 0427,
// `SPEC-onboarding§buscar-en-estado`).
//
// El paso «estados» de una tarjeta cuyo último estado ya está cargado y a la que le falta el pago mínimo
// (P4) abre ESE estado: la persona señala el número una vez y el lector aprende la regla de su banco
// (`señalar`, `perfiles.json`); los meses siguientes los llena la ingesta (`minimo-del-estado.mjs`).
//
// NO ES UN CARRIL NUEVO: compone el acto de «Los Huecos» (`acciones/huecos.mjs`), que ya sabe listar los
// renglones de un documento con su huella, simular el señalamiento con su token y escribirlo por
// `señalar --elegir`. Lo que este acto agrega es lo que el paso necesita y Huecos no:
//   · EL DOCUMENTO NO SE ELIGE: es el estado CARGADO más reciente de su carpeta, reconocido por la
//     huella de sus bytes en el libro (jamás por el nombre del archivo, jamás por una ruta del formulario);
//   · EL BANCO NO SE TECLEA: es el de su carpeta, la misma bolsa en la que la ingesta buscará la regla;
//   · EL ANCLA SE PRUEBA AL SIMULAR (`señalar --dry-run`): un renglón que no deja aprender la regla se
//     dice ANTES de guardar, con la salida de respaldo (la app del banco), y no escribe nada.

import { huecos as actoHuecos } from "./huecos.mjs";
import { correr, huellaDeArchivo, CLI_SENALAR, nombreDeArchivo } from "../verificar-receptor.mjs";
import { abrirLedgerLectura, estadoCargadoPorSha } from "../ledger.mjs";
import { negativa } from "./comun.mjs";

/** Lo que se busca en tu estado desde el paso. Cerrada: el alcance de D4 es el pago mínimo. */
export const CAMPOS_BUSCABLES = Object.freeze(["pago_minimo"]);

const RE_MOTIVO = /RECHAZADO — \[([a-z-]+)/;
const identidad = (p = {}) => ({ entidad: p.entidad, etiqueta: p.etiqueta, campo: p.campo, via: "señalar" });

/**
 * EL ESTADO CARGADO más reciente de la carpeta de esta tarjeta: entre los PDFs que Huecos ofrecería,
 * los que el libro tiene ingeridos (por huella), el de periodo mayor. Sin carpeta o sin ninguno cargado:
 * `sin-estado-cargado`, con el motivo de la carpeta si lo hay.
 */
export function estadoCargadoDe(est, pedido = {}) {
  const d = actoHuecos.documentos(est, identidad(pedido));
  if (!d.ok) return d;
  if (!d.archivos.length) return negativa("sin-estado-cargado", d.motivo ? { detalle: d.motivo } : {});
  let db = null;
  try {
    db = abrirLedgerLectura(est.rutas.db);
    const cargados = d.archivos.map((a) => {
      const h = huellaDeArchivo(a.ruta);
      const e = h.ok ? estadoCargadoPorSha(db, h.huella) : null;
      return e ? { archivo: a.ruta, nombre: a.nombre, periodo: e.periodo } : null;
    }).filter(Boolean).sort((a, b) => a.periodo.localeCompare(b.periodo) || a.archivo.localeCompare(b.archivo));
    const ultimo = cargados.at(-1);
    if (!ultimo) return negativa("sin-estado-cargado");
    return { ok: true, hueco: d.hueco, ...ultimo, emisor: d.emisor };
  } catch {
    return negativa("sin-estado-cargado");
  } finally {
    db?.close();
  }
}

/** VER: los renglones de ese estado (los de `señalar --listar`, con la huella de sus bytes). */
export async function ver(est, pedido = {}, ejecutar = correr) {
  if (!CAMPOS_BUSCABLES.includes(pedido.campo)) return negativa("campo-no-buscable");
  const e = estadoCargadoDe(est, pedido);
  if (!e.ok) return e;
  const c = await actoHuecos.candidatos(est, { ...identidad(pedido), archivo: e.archivo }, ejecutar);
  if (!c.ok) return c;
  return {
    ok: true, hueco: c.hueco, periodo: e.periodo, nombre_archivo: nombreDeArchivo(e.archivo), huella: c.huella, ocr: c.ocr,
    emisor: e.emisor, candidatos: c.candidatos,
  };
}

/**
 * SIMULAR: el renglón elegido, PROBADO como ancla (`señalar --dry-run`, que corre los mismos guards que
 * al escribir y no escribe nada) y firmado por el acto de Huecos (token: pasos + modelo + documento).
 * `pedido` = {entidad, etiqueta, campo, indice, huella, ocr, dudoso, acepto}.
 */
export async function simular(est, pedido = {}, ejecutar = correr) {
  if (!CAMPOS_BUSCABLES.includes(pedido.campo)) return negativa("campo-no-buscable");
  const indice = Number(pedido.indice);
  if (!Number.isInteger(indice) || indice < 1) return negativa("senalar-sin-documento");
  const e = estadoCargadoDe(est, pedido);
  if (!e.ok) return e;
  const hoyDelDoc = huellaDeArchivo(e.archivo);
  if (!hoyDelDoc.ok) return negativa("documento-ilegible");
  if (!pedido.huella) return negativa("senalar-sin-huella");
  if (hoyDelDoc.huella !== pedido.huella) return negativa("documento-cambio");
  if (pedido.dudoso === true && pedido.acepto !== true) return negativa("lectura-dudosa-no-confirmada");
  const prueba = [CLI_SENALAR, "--file", e.archivo, "--etiqueta", pedido.etiqueta, "--campo", pedido.campo,
    "--emisor", e.emisor, "--elegir", String(indice), "--dry-run"];
  if (pedido.ocr === true) prueba.push("--ocr");
  if (pedido.dudoso === true) prueba.push("--acepto-dudoso");
  if (est.rutas.perfiles) prueba.push("--perfiles", est.rutas.perfiles);
  const r = await ejecutar(prueba, { esperaMs: 120000 });
  // Del hijo viaja SÓLO la categoría del rechazo: su salida trae renglones del documento.
  if (!r.ok) return negativa("sin-ancla", { detalle: RE_MOTIVO.exec(r.salida ?? "")?.[1] ?? (r.motivo ?? "senalar-fallido") });
  const plan = actoHuecos.simular(est, {
    ...identidad(pedido),
    senalado: { archivo: e.archivo, indice, emisor: e.emisor, huella: pedido.huella, ocr: pedido.ocr === true, dudoso: pedido.dudoso === true, acepto: pedido.acepto === true },
  });
  if (!plan.ok) return plan;
  return { ...plan, periodo: e.periodo, emisor: e.emisor };
}

/** APLICAR: el carril de Huecos tal cual (compara el token, escribe por `señalar --elegir`, relee el libro). */
export function aplicar(plan, { token } = {}, ejecutar = correr) {
  return actoHuecos.aplicar(plan, { token }, ejecutar);
}

export const buscarEnEstado = Object.freeze({ estadoCargadoDe, ver, simular, aplicar });
