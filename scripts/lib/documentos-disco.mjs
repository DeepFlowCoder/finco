// documentos-disco — el armado IMPURO del registro de documentos, en UN lugar
// (SPEC-finanzas§documentos-2; PR 3 de §documentos-PR).
//
// Camina `data/documentos/`, hashea cada PDF, mide su capa de texto con la MISMA regla del mapa de
// cobertura (`legibilidadDeTexto`), cuenta sus páginas y le pide a `proponerTipo` un tipo sobre el
// texto de TODAS sus páginas; del libro lee el registro, los retiros, las marcas y las entidades que
// pueden ser sujeto. Lo consumen el CLI (`scripts/documentos.mjs`), el checklist y el self-audit: tres
// lectores del mismo árbol que no pueden contar tres cosas distintas.
//
// LEAK-SAFE HACIA AFUERA: el texto del documento se usa para proponer un tipo y se DESCARTA; lo que
// sale es `{ruta, dir, archivo, sha, legible, paginas, propuesta}`. `ruta` y `archivo` existen para
// que el CLI pueda mover el archivo y mostrar su nombre en `/dev/tty`; ningún llamador los imprime
// por stdout.

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, relative, dirname, basename, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { sha256 } from "./custodia.mjs";
import { legibilidadDeTexto } from "./cobertura-disco.mjs";
import {
  abrirLedgerLectura, leerSeguros, leerPrestamos, leerGastosFijos, leerTarjetas, leerIngresos,
  leerVerificaciones, leerDocumentos, leerDocumentosRetirados,
} from "./ledger.mjs";
import { proponerTipo, planDeDocumentos, vencimientosDeDocumentos, resumenDeDocumentos } from "./documentos.mjs";

/** Todos los PDF bajo `dir` (sin ocultos), en orden estable. */
export function pdfsBajo(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) pdfsBajo(p, acc);
    else if (e.isFile() && e.name.toLowerCase().endsWith(".pdf")) acc.push(p);
  }
  return acc;
}

function hayBinario(bin, arg) {
  try { execFileSync(bin, [arg], { stdio: "ignore" }); return true; } catch { return false; }
}

/**
 * Lo que un PDF dice de sí mismo, sin que su texto salga de acá: huella, legibilidad, páginas y el
 * tipo que propone su vocabulario. Sin `pdftotext` la legibilidad es `?` y la propuesta
 * `sin-texto`: no se adivina.
 */
export function medirPdf(ruta, { pdftotext = true, pdfinfo = true } = {}) {
  const sha = sha256(readFileSync(ruta));
  let texto = "";
  let legible = "?";
  if (pdftotext) {
    try {
      texto = execFileSync("pdftotext", [ruta, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
      legible = legibilidadDeTexto(texto);
    } catch { legible = "?"; }
  }
  let paginas = null;
  if (pdfinfo) {
    try {
      const info = execFileSync("pdfinfo", [ruta], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      const m = /^Pages:\s+(\d+)/m.exec(info);
      paginas = m ? Number(m[1]) : null;
    } catch { paginas = null; }
  }
  const propuesta = legible === "texto" ? proponerTipo(texto) : { ok: false, motivo: "sin-texto" };
  return { sha, legible, paginas, propuesta };
}

/** Los PDF del árbol, medidos. `dir` relativo a la raíz de documentos, con `/`. */
export function archivosDeDocumentos(raiz) {
  const herramientas = { pdftotext: hayBinario("pdftotext", "-v"), pdfinfo: hayBinario("pdfinfo", "-v") };
  return pdfsBajo(raiz).map((ruta) => ({
    ruta,
    archivo: basename(ruta),
    dir: relative(raiz, dirname(ruta)).split(sep).join("/"),
    ...medirPdf(ruta, herramientas),
  }));
}

const intentar = (f) => { try { return f(); } catch { return []; } };

/** Las entidades que pueden ser SUJETO de un documento, por entidad (filas del modelo vigente). */
export function modeloDeSujetos(db) {
  return {
    seguro: intentar(() => leerSeguros(db)),
    prestamo: intentar(() => leerPrestamos(db)),
    gasto_fijo: intentar(() => leerGastosFijos(db)),
    tarjeta: intentar(() => leerTarjetas(db)),
    ingreso: intentar(() => leerIngresos(db)),
  };
}

/** El registro del libro ya abierto: documentos, retiros, marcas y sujetos. */
export function registroDelLibro(db) {
  return {
    documentos: leerDocumentos(db),
    retirados: leerDocumentosRetirados(db),
    verificaciones: leerVerificaciones(db),
    modelo: modeloDeSujetos(db),
  };
}

/**
 * EL ARMADO ÚNICO para los lectores (checklist, self-audit, `plan`, `vencidos`): árbol + libro en
 * SÓLO LECTURA. Sin libro, `ledger:false` y el registro vacío: el llamador lo DICE (ciego ≠ verde),
 * no lo pinta como «cero documentos».
 */
export function leerDocumentosDeDisco({ raiz, dbPath, hoy }) {
  const archivos = archivosDeDocumentos(raiz);
  let registro = { documentos: [], retirados: [], verificaciones: [], modelo: {} };
  let ledger = false;
  if (dbPath && existsSync(dbPath)) {
    const db = abrirLedgerLectura(dbPath);
    try { registro = registroDelLibro(db); ledger = true; } finally { db.close(); }
  }
  const plan = planDeDocumentos({ archivos, ...registro });
  const vencimientos = vencimientosDeDocumentos(registro.documentos, hoy);
  return {
    ledger,
    arbol: existsSync(raiz) && statSync(raiz).isDirectory(),
    archivos,
    plan,
    vencimientos,
    resumen: resumenDeDocumentos(plan, vencimientos),
  };
}
