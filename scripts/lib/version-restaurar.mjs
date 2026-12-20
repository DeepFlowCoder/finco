// V3: reemplazo del catálogo V2, con servicios detenidos y candados A1 tomados
// por el instalador. Cada reemplazo conserva su inversa hasta verificar TODOS.
import { lstatSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { dirRetenida } from "./hogar-unidad.mjs";
import { verificarPunto, ARCHIVOS_RESTAURABLES } from "./restauracion-disco.mjs";
import { shaDeTexto } from "./acciones/json-privado.mjs";

export const falloVersion = (codigo) => Object.assign(new Error(codigo), { codigo });

// No sigue enlaces, ni siquiera en un padre o en una hoja ausente.
export function archivoSeguro(raiz, relativa) {
  let ruta = raiz;
  const partes = relativa ? relativa.split("/") : [];
  for (const [i, parte] of ["", ...partes].entries()) {
    ruta = parte ? join(ruta, parte) : ruta;
    let s;
    try { s = lstatSync(ruta); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
    if (s.isSymbolicLink() || (i < partes.length && !s.isDirectory())) throw falloVersion("version-ruta-insegura");
  }
  return lstatSync(ruta);
}

export function escribirVerificado(ruta, bytes, flag = "wx") {
  writeFileSync(ruta, bytes, { mode: 0o600, flag });
  if (!readFileSync(ruta).equals(Buffer.from(bytes))) throw falloVersion("version-escritura-no-verificada");
}

export function restaurarParaVersion(raizDatos, id, { renombrar = renameSync } = {}) {
  const m = verificarPunto({ raizDatos, id });
  const libro = ARCHIVOS_RESTAURABLES[0];
  // Los auxiliares WAL no pertenecen al punto autosuficiente. Se conservan para
  // deshacer un fallo, y se retiran junto al libro viejo, nunca se reaplican al nuevo.
  const rutas = [...ARCHIVOS_RESTAURABLES, `${libro}-wal`, `${libro}-shm`];
  for (const r of rutas) {
    const s = archivoSeguro(raizDatos, r);
    if (s && !s.isFile()) throw falloVersion("version-ruta-insegura");
  }
  const temporal = join(raizDatos, `.version-restaurar-${randomUUID()}`);
  mkdirSync(temporal, { mode: 0o700 });
  const pasos = [];
  try {
    // Preparar y verificar todo ANTES del primer reemplazo.
    for (const [i, r] of rutas.entries()) {
      const f = m.archivos.find((f) => f.ruta === r);
      if (f?.sha256) {
        const bytes = readFileSync(join(dirRetenida(raizDatos, "restauracion"), "restauracion", id, "contenido", r));
        if (shaDeTexto(bytes) !== f.sha256) throw falloVersion("version-punto-alterado");
        escribirVerificado(join(temporal, `nuevo-${i}`), bytes);
      }
    }
    for (const [i, r] of rutas.entries()) {
      const destino = join(raizDatos, r);
      const paso = { destino, viejo: join(temporal, `viejo-${i}`), movido: false, nuevo: false };
      pasos.push(paso);
      if (archivoSeguro(raizDatos, r)) {
        renombrar(destino, paso.viejo);
        paso.movido = true;
        if (archivoSeguro(raizDatos, r)) throw falloVersion("version-restauracion-incompleta");
      }
      const f = m.archivos.find((f) => f.ruta === r);
      if (f?.sha256) {
        mkdirSync(dirname(destino), { recursive: true, mode: 0o700 });
        renombrar(join(temporal, `nuevo-${i}`), destino);
        paso.nuevo = true;
        if (shaDeTexto(readFileSync(destino)) !== f.sha256) throw falloVersion("version-restauracion-incompleta");
      }
    }
  } catch (e) {
    try {
      for (const p of pasos.reverse()) {
        if (p.nuevo) { rmSync(p.destino); if (archivoSeguro(dirname(p.destino), p.destino.split("/").at(-1))) throw falloVersion("version-restauracion-incompleta"); }
        if (p.movido) { renombrar(p.viejo, p.destino); if (!lstatSync(p.destino).isFile()) throw falloVersion("version-restauracion-incompleta"); }
      }
    } catch { throw falloVersion("version-recuperacion-pendiente"); }
    // Sólo se limpia tras recuperar la inversa completa. Un fallo de la inversa
    // conserva el material para el operador y sale por la negativa de arriba.
    rmSync(temporal, { recursive: true });
    if (archivoSeguro(raizDatos, temporal.split("/").at(-1))) throw falloVersion("version-limpieza-incompleta");
    throw e;
  }
  // Los archivos viejos sólo se descartan cuando el conjunto quedó verificado.
  rmSync(temporal, { recursive: true });
  if (archivoSeguro(raizDatos, temporal.split("/").at(-1))) throw falloVersion("version-limpieza-incompleta");
}
