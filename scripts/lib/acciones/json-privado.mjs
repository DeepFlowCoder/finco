// json-privado — la ÚNICA escritura de los archivos del capitán (SPEC-app-local§2, PR 1).
//
// POR QUÉ EXISTE. Los tres archivos que la categorización escribe —`data/categorizacion-local.json`
// (reglas e importes del capitán), `data/reclasificaciones.json` (sus overrides) y
// `data/categorizacion-grupos.json` (la sesión de grupos)— se escribían con TRES copias de la misma
// función (`escribirLocal`, `escribirPrivado`, `escribirStore`), y la tercera ni siquiera era 0600
// ni atómica. Una pantalla habría sido la cuarta copia. Acá vive UNA: el contenido es el JSON con
// dos espacios y un salto final (los bytes de siempre), el archivo nace 0600 dentro de un
// directorio 0700 y se REEMPLAZA de un golpe (`renameSync` sobre un temporal del mismo directorio),
// así que un lector concurrente ve el archivo viejo o el nuevo, jamás uno a medias.
//
// LA HUELLA. `shaDeArchivo` es la huella de lo que está en disco; las acciones la guardan al leer y
// la vuelven a medir antes de escribir: si alguien escribió el archivo en el medio, el plan se
// simuló sobre otro contenido y se NIEGA (`simulacion-caducada`, `comun.mjs`). Un archivo ausente
// tiene huella `null` — «no existe» es un estado que también se puede comprobar.
//
// IMPURO (toca disco). No imprime nada: los valores que viajan acá son del capitán.

import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, chmodSync, linkSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";

/** Los bytes de un JSON del capitán: dos espacios de sangría y un salto de línea final. */
export function textoDeJson(valor) {
  return `${JSON.stringify(valor, null, 2)}\n`;
}

/** sha256 (hex) de un texto o un buffer. */
export function shaDeTexto(texto) {
  return createHash("sha256").update(texto).digest("hex");
}

/** La huella de lo que hay en disco: sha256 de sus bytes, o `null` si el archivo no existe. */
export function shaDeArchivo(ruta) {
  try {
    return shaDeTexto(readFileSync(ruta));
  } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw e;
  }
}

/**
 * Lee un JSON del capitán SIN juzgarlo (eso es de cada validador).
 * @returns {{existe:false, sha:null} | {existe:true, ok:true, valor:any, sha:string} | {existe:true, ok:false, sha:string}}
 */
export function leerJsonPrivado(ruta) {
  if (!existsSync(ruta)) return { existe: false, sha: null };
  const bytes = readFileSync(ruta);
  const sha = shaDeTexto(bytes);
  try {
    return { existe: true, ok: true, valor: JSON.parse(bytes.toString("utf8")), sha };
  } catch {
    return { existe: true, ok: false, sha };
  }
}

/**
 * Escribe `valor` como JSON privado: directorio 0700, archivo 0600, reemplazo atómico.
 * @returns {string} la huella (sha256) de lo que quedó en disco.
 */
export function escribirJsonPrivado(ruta, valor) {
  const dir = dirname(ruta);
  if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const texto = textoDeJson(valor);
  const tmp = `${ruta}.tmp-${process.pid}`;
  writeFileSync(tmp, texto, { mode: 0o600 });
  renameSync(tmp, ruta);
  chmodSync(ruta, 0o600);
  return shaDeTexto(texto);
}

/**
 * I4 (recibo 0392): copia los bytes de un PDF recibido a `ruta`, 0600, SIN pisar nunca (`wx`: si el
 * nombre ya existe, lanza). El directorio lo crea quien recibe, 0700. Verifica lo escrito.
 * @returns {string} la huella (sha256) de lo que quedó en disco.
 */
export function copiarBytesPrivado(ruta, bytes) {
  writeFileSync(ruta, bytes, { flag: "wx", mode: 0o600 });
  return shaDeArchivo(ruta);
}

/** Re-elegir un PDF con mes: mismo directorio y bytes, sin pisar un destino concurrente. */
export function renombrarBytesPrivado(origen, destino, sha) {
  if (shaDeArchivo(origen) !== sha) return null;
  linkSync(origen, destino); // EEXIST se niega; jamás reemplaza otro PDF.
  if (shaDeArchivo(destino) !== sha) return null;
  unlinkSync(origen);
  return shaDeArchivo(destino);
}
