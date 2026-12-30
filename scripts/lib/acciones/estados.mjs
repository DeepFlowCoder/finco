// acciones/estados — I4 «Elegir PDF en la Mac» (SPEC-app-local§elegir-pdf, recibo 0392).
//
// TRES PASOS, ningún juez nuevo:
//   · `recibir(entrada, {tipo, cuerpo})` — lo que llegó del selector nativo se juzga con
//     `recepcion-pdf.mjs` (PURO: forma, tamaño, cabecera PDF, sha contra la bandeja y tu archivo,
//     espacio) y lo aceptado se COPIA a `_bandeja` (0600, `wx`, `nombreLibre`: nunca pisa). Es la
//     misma bandeja del Finder: recibir no incorpora nada. Tu original no se toca: el navegador manda
//     una copia. Devuelve, por archivo, si se copió y como qué, o por qué no; el LOTE (los sha) y lo
//     que se REVISA (el lote más lo elegido que ya esperaba en la bandeja, recibo 0421).
//   · `ver/simular(entrada, {lote})` — qué se intentará con cada documento del lote: `ordenar-estados
//     --dry-run --solo` (a qué carpeta, qué mes, por qué vía) y los meses que ya tiene cada carpeta
//     (`planDeLote`, PURO). El TOKEN firma lo visto, la huella de cada PDF y la del libro.
//   · `aplicar(plan, {token})` — compara, vuelve a medir, lleva a su carpeta SÓLO lo que se mueve
//     (`acciones/ordenar` con `--solo`, que vuelve a simular y comparar) y carga cada documento de
//     capa de texto por `acciones/cargar` (plan → `ingesta-pdf`, de a uno, cada uno con su cuadre).
//     Lo de imagen queda en su carpeta, «requiere OCR»: el OCR es otro botón (`acciones/cargar`, vía
//     `ocr`, sin elegir DPI). Un rechazo no frena a los demás y nada se fuerza.
//
// Un mes ocupado, repetido o sin mes NO se mueve: llevar un segundo PDF de un mes a su carpeta
// detendría también al que ya estaba (`dos-archivos-mismo-mes`). Se queda en la bandeja, dicho.
//
// LEAK-SAFE: nombres de archivo, carpetas, meses, conteos y motivos. Ni una línea del documento.

import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, readdirSync, readFileSync, statfsSync } from "node:fs";
import { correr } from "../verificar-receptor.mjs";
import { shaDeArchivo, copiarBytesPrivado, renombrarBytesPrivado } from "./json-privado.mjs";
import { armarPlan, negativa } from "./comun.mjs";
import { ordenar } from "./ordenar.mjs";
import { cargar } from "./cargar.mjs";
import { nombreLibre } from "../clasificar-estado.mjs";
import { periodoDesdeNombre } from "../cobertura.mjs";
import {
  partesDeMultipart, juzgarLote, planDeLote, shaDeBytes, ESTADOS_QUE_SE_MUEVEN, LIMITES_DE_RECEPCION,
} from "../recepcion-pdf.mjs";
import { rutaHogar } from "../hogar-unidad.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const estadosDe = (entrada = {}) => rutaHogar("data/estados_cuenta", entrada.raiz ?? RAIZ);
const BANDEJA = "_bandeja";
const esPdfPorNombre = (f) => !f.startsWith(".") && f.toLowerCase().endsWith(".pdf");

/** Los PDF del árbol de estados con su huella: los de la bandeja y los de cada carpeta. Sin seguir enlaces. */
export function inventario(estados) {
  const out = [];
  const caminar = (dir) => {
    let entradas;
    try { entradas = readdirSync(dir, { withFileTypes: true }); } catch (e) { if (e?.code === "ENOENT") return; throw e; }
    for (const e of entradas) {
      if (e.name.startsWith(".")) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) caminar(p);
      else if (e.isFile() && esPdfPorNombre(e.name)) {
        const rel = relative(estados, p);
        out.push({ rel, archivo: e.name, sha: shaDeBytes(readFileSync(p)), en: rel.split(sep)[0] === BANDEJA && !rel.slice(BANDEJA.length + 1).includes(sep) ? "bandeja" : "archivo" });
      }
    }
  };
  caminar(estados);
  return out;
}

/** El disco real; las pruebas lo sustituyen para medir «sin espacio» sin llenar un disco. */
export const IO_ESTADOS = Object.freeze({
  libres: (dir) => { try { const s = statfsSync(dir); return Number(s.bavail) * Number(s.bsize); } catch { return null; } },
});

/**
 * RECIBIR: juzga el formulario y copia a la bandeja lo aceptado. No pide token: lo que eliges en el
 * selector no existe antes de esta petición, y copiar a la bandeja no incorpora nada (es el trato del
 * Finder). El juicio entero corre ANTES del primer byte escrito.
 */
export function recibir(entrada = {}, { tipo, cuerpo, excedido = false } = {}, io = IO_ESTADOS) {
  // El receptor dejó de guardar bytes pasado el techo del lote: se dice, no se lee a medias.
  if (excedido) return negativa("lote-muy-grande");
  const f = partesDeMultipart(cuerpo, tipo);
  if (!f.ok) return negativa(f.motivo);
  const estados = estadosDe(entrada);
  const bandeja = join(estados, BANDEJA);
  const existentes = new Map();
  const inv = inventario(estados);
  for (const x of inv) if (!existentes.has(x.sha) || x.en === "archivo") existentes.set(x.sha, x.en);
  const juicio = juzgarLote({ archivos: f.archivos, existentes, libres: io.libres(estados) });
  if (juicio.aceptados) mkdirSync(bandeja, { recursive: true, mode: 0o700 });
  const bytesDe = new Map(f.archivos.filter((a) => a.bytes).map((a) => [shaDeBytes(a.bytes), a.bytes]));
  const resultados = juicio.resultados.map((r) => {
    // 0421: el que ya está en la bandeja conserva su sha para volver a revisarlo (no se copia otra vez).
    if (!r.ok) {
      // Re-elegir el mismo PDF con su mes en el nombre resuelve «sin mes», sin otra copia.
      const previo = r.motivo === "ya-en-la-bandeja" ? inv.find((x) => x.sha === r.sha && x.en === "bandeja") : null;
      if (previo && !periodoDesdeNombre(previo.archivo) && periodoDesdeNombre(r.nombre)) {
        const como = nombreLibre(r.nombre, readdirSync(bandeja));
        let renombrado = null;
        try { renombrado = renombrarBytesPrivado(join(bandeja, previo.archivo), join(bandeja, como), r.sha); } catch { /* se conserva el original */ }
        if (renombrado !== r.sha) return { nombre: r.nombre, ok: false, motivo: "no-se-copio", guardado_como: null };
      }
      return { nombre: r.nombre, ok: false, motivo: r.motivo, guardado_como: null, ...(previo ? { sha: r.sha } : {}) };
    }
    const como = nombreLibre(r.nombre, readdirSync(bandeja));
    // Verificar lo escrito: lo que quedó en la bandeja es exactamente lo que llegó.
    let escrito = null;
    try { escrito = copiarBytesPrivado(join(bandeja, como), bytesDe.get(r.sha)); } catch { escrito = null; }
    if (escrito !== r.sha) return { nombre: r.nombre, ok: false, motivo: "no-se-copio", guardado_como: null };
    // La nota viaja con el PDF: un archivo oculto junto a él en la bandeja (el inventario no lo cuenta como PDF).
    let nota = null;
    if (f.nota) { try { copiarBytesPrivado(join(bandeja, `.${como}.nota`), Buffer.from(f.nota, "utf8")); nota = f.nota; } catch { nota = null; } }
    return { nombre: r.nombre, ok: true, motivo: null, guardado_como: como, sha: r.sha, nota };
  });
  // `revisar`: lo copiado MÁS lo que ya esperaba en la bandeja (recibo 0421). Elegir otra vez un PDF
  // que se quedó sin incorporar no es un callejón: vuelve a «Revisa antes de incorporar» con su botón.
  const lote = resultados.filter((r) => r.ok).map((r) => r.sha);
  const yaEnBandeja = resultados.filter((r) => r.motivo === "ya-en-la-bandeja").map((r) => r.sha);
  return { ok: true, resultados, lote, revisar: [...lote, ...yaEnBandeja] };
}

const RE_SHA = /^[0-9a-f]{64}$/;

/** El LOTE de un formulario: sha separados por coma, sin repetir, a lo más los de un lote. */
export function loteDeFormulario(texto) {
  const lote = String(texto ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!lote.length || lote.length > LIMITES_DE_RECEPCION.archivos || !lote.every((s) => RE_SHA.test(s)) || new Set(lote).size !== lote.length) {
    return negativa("peticion-incompleta");
  }
  return { ok: true, lote };
}

/** Los meses que ya tiene una carpeta (sus PDF directos, por el nombre: la regla del plan). */
function mesesDeCarpeta(estados, destino) {
  try {
    return readdirSync(join(estados, destino), { withFileTypes: true })
      .filter((e) => e.isFile() && esPdfPorNombre(e.name)).map((e) => periodoDesdeNombre(e.name)).filter(Boolean);
  } catch (e) { if (e?.code === "ENOENT") return []; throw e; }
}

/** VER: qué se intentará con cada documento del lote. */
export async function ver(entrada = {}, { lote = [], cuenta = null } = {}, ejecutar = correr) {
  const estados = estadosDe(entrada);
  const inv = inventario(estados);
  const miembros = lote.map((sha) => {
    const enBandeja = inv.find((x) => x.sha === sha && x.en === "bandeja");
    if (enBandeja) return { sha, archivo: enBandeja.archivo, en: "bandeja" };
    const enArchivo = inv.find((x) => x.sha === sha);
    return enArchivo ? { sha, archivo: enArchivo.archivo, en: "archivo" } : { sha, archivo: null, en: null };
  });
  const solo = miembros.filter((m) => m.en === "bandeja").map((m) => m.archivo);
  let clasificados = [];
  let pendientes = [];
  if (solo.length) {
    const o = await ordenar.ver({ raiz: entrada.raiz ?? null, solo, cuenta }, ejecutar);
    if (!o.ok) return o;
    ({ clasificados, pendientes } = o.dato);
  }
  const mesesPorCarpeta = Object.fromEntries([...new Set(clasificados.map((c) => c.destino))].map((d) => [d, mesesDeCarpeta(estados, d)]));
  const docs = planDeLote({ miembros, clasificados, pendientes, mesesPorCarpeta, cuenta });
  const otros = inv.filter((x) => x.en === "bandeja" && !lote.includes(x.sha)).length;
  return { ok: true, docs, en_bandeja_otros: otros };
}

/** SIMULAR: el plan del lote con su token. Sin nada que mover no hay botón. */
export async function simular(entrada = {}, { lote = [], cuenta = null } = {}, ejecutar = correr) {
  const v = await ver(entrada, { lote, cuenta }, ejecutar);
  if (!v.ok) return v;
  const mueven = v.docs.filter((d) => ESTADOS_QUE_SE_MUEVEN.includes(d.estado));
  if (!mueven.length) return negativa("nada-que-incorporar", { docs: v.docs, en_bandeja_otros: v.en_bandeja_otros });
  const ledger = entrada.db ? shaDeArchivo(entrada.db) : null;
  return armarPlan({
    accion: "estados.incorporar",
    firma: { lote, cuenta, docs: v.docs, ledger },
    entrada: { raiz: entrada.raiz ?? null, db: entrada.db ?? null }, cuenta, lote, docs: v.docs, mueven, ledger, en_bandeja_otros: v.en_bandeja_otros,
  });
}

/** Lo que dice el resultado de un documento, sin la ruta. */
const resultado = (d, extra) => ({ archivo: d.nombre ?? d.archivo, destino: d.destino, periodo: d.periodo, alias: null, filas_nuevas: null, motivo: null, ...extra });

/** APLICAR: con el token de lo visto; mover lo que se mueve y cargar, de a uno, lo de capa de texto. */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || plan.accion !== "estados.incorporar" || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const estados = estadosDe(plan.entrada);
  for (const d of plan.mueven) if (shaDeArchivo(join(estados, BANDEJA, d.archivo)) !== d.sha) return negativa("simulacion-caducada", { archivo: d.archivo });
  if (plan.entrada.db && shaDeArchivo(plan.entrada.db) !== plan.ledger) return negativa("simulacion-caducada");
  // 1 · A su carpeta, por el juez de siempre; lo que diga ahora debe ser lo que se vio.
  const entradaOrdenar = { raiz: plan.entrada.raiz, solo: plan.mueven.map((d) => d.archivo), cuenta: plan.cuenta };
  const o = await ordenar.simular(entradaOrdenar, ejecutar);
  if (!o.ok) return o;
  const visto = (d) => o.dato.clasificados.find((c) => c.archivo === d.archivo && c.destino === d.destino && c.nombre === d.nombre);
  if (o.dato.clasificados.length !== plan.mueven.length || !plan.mueven.every(visto)) return negativa("simulacion-caducada");
  const movido = await ordenar.aplicar(o, { token: o.token }, ejecutar);
  if (!movido.ok) return movido;
  // 2 · Cargar lo que el PLAN ofrece de cada uno, por su vía (jamás por una ruta de la petición).
  const p = await cargar.ver({ raiz: plan.entrada.raiz, db: plan.entrada.db }, ejecutar);
  const resultados = [];
  for (const d of plan.mueven) {
    const es = (i) => i.institucion === d.destino && i.archivo === d.nombre;
    const texto = p.ok ? p.ingeribles.find(es) : null;
    const ocr = p.ok ? p.por_ocr.find(es) : null;
    if (ocr) { resultados.push(resultado(d, { estado: "requiere-ocr", alias: ocr.alias, periodo: ocr.periodo })); continue; }
    if (!texto) { resultados.push(resultado(d, { estado: "detenido", motivo: p.ok ? "no-esta-en-el-plan" : "plan-ilegible" })); continue; }
    const c = await cargar.simular({ raiz: plan.entrada.raiz, db: plan.entrada.db }, { alias: texto.alias, periodo: texto.periodo, via: "pegar" }, ejecutar);
    const a = c.ok ? await cargar.aplicar(c, { token: c.token }, ejecutar) : c;
    const r = a.ok ? a.resultados[0] : null;
    resultados.push(resultado(d, r?.ok
      ? { estado: "entro", alias: texto.alias, periodo: texto.periodo, filas_nuevas: r.filas_nuevas, verificacion: r.verificacion ?? null }
      : { estado: "no-entro", alias: texto.alias, periodo: texto.periodo, motivo: r?.motivo ?? a.motivo ?? "rechazado" }));
  }
  return { ok: true, resultados, movidos: movido.acuse.movidos };
}

export const estados = Object.freeze({ recibir, ver, simular, aplicar, loteDeFormulario });

// La pantalla dice los topes y las glosas de recepción con las MISMAS tablas del juez.
export { LIMITES_DE_RECEPCION, GLOSAS_DE_RECEPCION, GLOSAS_DE_FORMULARIO } from "../recepcion-pdf.mjs";
