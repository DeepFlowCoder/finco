// «Importar una carpeta o un .zip»: fills a household from what `datos-exportar.mjs` wrote, from an
// exported folder, or from a finco folder that has a data/. Two steps with a hard line between them:
//   · `inspeccionarOrigen` judges the source and WRITES NOTHING in the household (only scratch files in the
//     system temporary folder, for the ledger checks). It refuses with a code and a plain reason.
//   · `importarDatos` re-judges, saves a zip of what is there now when there is something, builds the new
//     household next to the old one on the same volume, compares it with the source, swaps the folders by
//     rename and puts the old ones back if any step fails.
// It takes only data/, config/ and output/, minus `excluida` (sessions and pairing, the advisor key, restore
// points, the installed-version record, locks, logs, temporaries): those stay with THIS installation.
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { copiarYCotejar, inventario, tomarHogar } from "./carpeta-de-uso.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { S_IFDIR, S_IFLNK, S_IFMT, S_IFREG, abrirZip } from "./datos-zip.mjs";
import {
  CARPETAS_DEL_HOGAR, CARPETA_DE_ANTES, FORMATO, LIBRO, MANIFIESTO, REGISTRO_DE_IMPORTACION, abrirCopiaDeLibro, conteosDelLibro, excluida,
  falloDatos, huellaDeArchivo, libroSano, listarHogar, migracionesDelCodigo, migracionesDelLibro, versionDeFinco,
} from "./datos-hogar.mjs";
import { exigirAppCerrada } from "./instalar-version.mjs";
import { migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { crearPunto } from "./restauracion-disco.mjs";
import { hoyLocal, horaLocal } from "./fecha-local.mjs";

const RECHAZOS = {
  "datos-ruta-absoluta": "trae rutas absolutas, que podrían escribir fuera de finco",
  "datos-ruta-fuera": "trae rutas con «..», que podrían escribir fuera de finco",
  "datos-enlace": "trae enlaces simbólicos, que pueden apuntar fuera de la carpeta",
  "datos-archivo-especial": "trae algo que no es un archivo común (un socket, una tubería o un dispositivo)",
};

/** Un nombre de archivo de un .zip o de la lista de huellas: relativo, sin `..`, sin barras invertidas ni caracteres de control. */
export function juzgarNombre(nombre) {
  if (/[\0\\]/.test(nombre) || nombre.includes("�") || /[\x01-\x1f]/.test(nombre)) throw falloDatos("datos-ruta-fuera", `El origen ${RECHAZOS["datos-ruta-fuera"]}. No se importó nada.`);
  if (nombre.startsWith("/") || /^[A-Za-z]:/.test(nombre)) throw falloDatos("datos-ruta-absoluta", `El origen ${RECHAZOS["datos-ruta-absoluta"]}. No se importó nada.`);
  if (nombre.split("/").some((p) => p === "..")) throw falloDatos("datos-ruta-fuera", `El origen ${RECHAZOS["datos-ruta-fuera"]}. No se importó nada.`);
}

const dosPartes = (ruta) => { const [n, ...resto] = ruta.split("/"); return [n, resto.join("/")]; };
const delHogar = (ruta) => CARPETAS_DEL_HOGAR.includes(dosPartes(ruta)[0]) && ruta.includes("/");

function leerManifiesto(bytes) {
  let m;
  try { m = JSON.parse(bytes.toString("utf8")); } catch { throw falloDatos("datos-formato-invalido", "La lista de huellas (finco-datos.json) no se puede leer. No se importó nada."); }
  if (!m || typeof m !== "object" || !Number.isInteger(m.formato)) throw falloDatos("datos-formato-invalido", "La lista de huellas (finco-datos.json) no tiene la forma de finco. No se importó nada.");
  if (m.formato > FORMATO) throw falloDatos("datos-formato-nuevo", "Estos datos se exportaron con una versión de finco más nueva que ésta: actualiza finco y repite. No se importó nada.");
  if (m.formato !== FORMATO || !Array.isArray(m.archivos)) throw falloDatos("datos-formato-invalido", "La lista de huellas (finco-datos.json) no tiene la forma de finco. No se importó nada.");
  for (const a of m.archivos) {
    if (typeof a?.ruta !== "string" || !Number.isSafeInteger(a.bytes) || !/^[0-9a-f]{64}$/.test(a.sha256 ?? "")) throw falloDatos("datos-formato-invalido", "La lista de huellas (finco-datos.json) no tiene la forma de finco. No se importó nada.");
    juzgarNombre(a.ruta);
  }
  return m;
}

/**
 * Lee el origen sin escribir en el hogar. `origen` es un .zip o una carpeta. Devuelve la fuente: sus archivos
 * (ruta → {bytes, leer}), la lista de huellas si trae una, y cómo extraerla. Lanza `falloDatos` ante lo que se rechaza.
 */
function abrirOrigen(origen) {
  let st;
  try { st = lstatSync(origen); } catch { throw falloDatos("datos-origen-invalido", "No encuentro lo que elegiste. No se importó nada."); }
  if (st.isSymbolicLink()) throw falloDatos("datos-enlace", `El origen ${RECHAZOS["datos-enlace"]}. No se importó nada.`);
  return st.isDirectory() ? abrirCarpeta(origen) : abrirArchivoZip(origen);
}

function abrirArchivoZip(ruta) {
  let z;
  try { z = abrirZip(ruta); }
  catch (e) { throw falloDatos(e.codigo === "zip-cifrado" ? "datos-zip-cifrado" : "datos-zip-invalido", `${e.codigo?.startsWith("zip-") ? e.message : "El archivo no es un .zip de finco."} No se importó nada.`); }
  try {
    const vistos = new Set();
    for (const e of z.entradas) {
      juzgarNombre(e.nombre);
      if (vistos.has(e.nombre)) throw falloDatos("datos-zip-invalido", "El .zip repite un nombre de archivo. No se importó nada.");
      vistos.add(e.nombre);
      const tipo = e.modo === null ? (e.dosDir ? S_IFDIR : S_IFREG) : ((e.modo & S_IFMT) || S_IFREG);
      if (tipo === S_IFLNK) throw falloDatos("datos-enlace", `El .zip ${RECHAZOS["datos-enlace"]}. No se importó nada.`);
      if (tipo !== S_IFREG && tipo !== S_IFDIR) throw falloDatos("datos-archivo-especial", `El .zip ${RECHAZOS["datos-archivo-especial"]}. No se importó nada.`);
    }
    // Un .zip hecho a mano con el Finder envuelve todo en una carpeta y añade __MACOSX: se entra a la carpeta.
    const nombres = z.entradas.map((e) => e.nombre).filter((n) => !n.startsWith("__MACOSX/"));
    let prefijo = "";
    if (!nombres.some((n) => n.startsWith("data/") || n === MANIFIESTO)) {
      const tops = new Set(nombres.map((n) => n.split("/")[0]));
      if (tops.size === 1) { const t = [...tops][0]; if (nombres.some((n) => n.startsWith(`${t}/data/`))) prefijo = `${t}/`; }
    }
    const archivos = new Map();
    let manifiesto = null;
    for (const e of z.entradas) {
      if (e.nombre.endsWith("/") || !e.nombre.startsWith(prefijo) || e.nombre.startsWith("__MACOSX/")) continue;
      const ruta = e.nombre.slice(prefijo.length);
      if (ruta === MANIFIESTO) manifiesto = leerManifiesto(z.leer(e));
      else if ((delHogar(ruta) && !excluida(ruta)) || ruta === "perfiles.json") archivos.set(ruta, { bytes: e.bytes, modo: e.modo === null ? 0o600 : e.modo & 0o777, leer: () => z.leer(e) });
    }
    return { tipo: "zip", manifiesto, archivos, cerrar: () => z.cerrar(), ruta, libroLateral: null };
  } catch (e) { z.cerrar(); throw e; }
}

function abrirCarpeta(ruta) {
  const base = realpathSync(ruta);
  for (const n of CARPETAS_DEL_HOGAR) {
    if (existsSync(join(base, n)) && lstatSync(join(base, n)).isSymbolicLink()) throw falloDatos("datos-enlace", `La carpeta ${RECHAZOS["datos-enlace"]}. No se importó nada.`);
  }
  const archivos = new Map();
  for (const n of CARPETAS_DEL_HOGAR.filter((c) => existsSync(join(base, c)))) {
    if (!lstatSync(join(base, n)).isDirectory()) throw falloDatos("datos-archivo-especial", `La carpeta ${RECHAZOS["datos-archivo-especial"]}. No se importó nada.`);
    let lista;
    try { lista = inventario(join(base, n), (s) => s.mode & 0o777, (rel) => excluida(`${n}/${rel}`)); }
    catch (e) {
      const c = e.codigo === "carpeta-enlace" ? "datos-enlace" : "datos-archivo-especial";
      throw falloDatos(c, `La carpeta ${RECHAZOS[c]}. No se importó nada.`);
    }
    for (const [r, modo] of lista) {
      const rr = `${n}/${r}`.split(sep).join("/");
      const p = join(base, rr);
      archivos.set(rr, { bytes: statSync(p).size, modo, leer: () => readFileSync(p) });
    }
  }
  let manifiesto = null;
  if (existsSync(join(base, MANIFIESTO))) manifiesto = leerManifiesto(readFileSync(join(base, MANIFIESTO)));
  if (existsSync(join(base, "perfiles.json")) && manifiesto?.archivos.some((a) => a.ruta === "perfiles.json")) {
    const p = join(base, "perfiles.json");
    archivos.set("perfiles.json", { bytes: statSync(p).size, modo: 0o644, leer: () => readFileSync(p) });
  }
  return { tipo: manifiesto ? "carpeta-exportada" : "carpeta-finco", manifiesto, archivos, cerrar: () => {}, ruta: base, base };
}

/** Compara cada archivo con su huella y rechaza lo que sobra o falta. Sin lista de huellas no hay nada que comparar. */
function cotejarHuellas(fuente) {
  const m = fuente.manifiesto;
  if (!m) return;
  const distinto = () => falloDatos("datos-huella-distinta", "Algún archivo no coincide con su huella: el origen cambió o se dañó después de exportarse. No se importó nada.");
  const listados = new Map(m.archivos.map((a) => [a.ruta, a]));
  if (listados.size !== m.archivos.length) throw distinto();
  for (const ruta of fuente.archivos.keys()) if (!listados.has(ruta)) throw distinto();
  for (const [ruta, a] of listados) {
    const f = fuente.archivos.get(ruta);
    if (!f || f.bytes !== a.bytes || huellaDeArchivo(f.leer()) !== a.sha256) throw distinto();
  }
}

/** Revisa el libro del origen en una copia de descarte del temporal: sano y no más nuevo que este código. */
function juzgarLibro(fuente) {
  const f = fuente.archivos.get(LIBRO);
  if (!f) return null;
  const descarte = mkdtempSync(join(tmpdir(), "finco-importar-"));
  try {
    const copia = join(descarte, "ledger.sqlite");
    writeFileSync(copia, f.leer(), { mode: 0o600 });
    if (fuente.base) {
      const lateral = join(fuente.base, `${LIBRO}-wal`);
      if (existsSync(lateral)) copyFileSync(lateral, `${copia}-wal`);
    }
    let db;
    try { db = abrirCopiaDeLibro(copia); } catch { throw falloDatos("datos-libro-invalido", "El libro de ese origen no se puede abrir. No se importó nada."); }
    try {
      let sano = false;
      try { sano = libroSano(db); } catch { sano = false; }
      if (!sano) throw falloDatos("datos-libro-invalido", "El libro de ese origen no pasa la comprobación de integridad. No se importó nada.");
      const m = migracionesDelLibro(db);
      const conocidas = new Set(migracionesDelCodigo());
      if (m.nombres.some((n) => !conocidas.has(n))) throw falloDatos("datos-libro-nuevo", "El libro de ese origen es de una versión de finco más nueva que ésta: actualiza finco y repite. No se importó nada.");
      return { migraciones: m.n, ultima: m.ultima, numero: m.ultima ? m.ultima.slice(0, 4) : null, pendientes: migracionesDelCodigo().filter((n) => !m.nombres.includes(n)).length, conteos: conteosDelLibro(db) };
    } finally { db.close(); }
  } finally { rmSync(descarte, { recursive: true, force: true }); }
}

function resumenDe(fuente, libro) {
  let bytes = 0, archivos = 0;
  for (const [ruta, f] of fuente.archivos) { if (ruta === "perfiles.json") continue; archivos++; bytes += f.bytes; }
  if (!archivos || !fuente.archivos.size || ![...fuente.archivos.keys()].some((r) => r.startsWith("data/"))) {
    throw falloDatos("datos-sin-datos", "No encontré una carpeta data/ con datos de finco. No se importó nada.");
  }
  let version = fuente.manifiesto?.finco?.version ?? null;
  if (!fuente.manifiesto && fuente.base) version = versionDeFinco(fuente.base);
  let fecha = fuente.manifiesto?.creado_en ?? null;
  if (!fecha && fuente.base && fuente.archivos.has(LIBRO)) fecha = statSync(join(fuente.base, LIBRO)).mtime.toISOString();
  return {
    origen: fuente.tipo, archivos, bytes, version, fecha, conHuellas: !!fuente.manifiesto,
    libro: libro ? { numero: libro.numero, migraciones: libro.migraciones, pendientes: libro.pendientes } : null,
    reglasAprendidas: fuente.archivos.has("perfiles.json"),
  };
}

function exigirFuera(raiz, origen) {
  let real;
  try { real = realpathSync(origen); } catch { throw falloDatos("datos-origen-invalido", "No encuentro lo que elegiste. No se importó nada."); }
  const r = realpathSync(raiz);
  if (real === r || real.startsWith(r + sep) && CARPETAS_DEL_HOGAR.some((n) => real === join(r, n) || real.startsWith(join(r, n) + sep))) {
    throw falloDatos("datos-origen-dentro", "Elegiste los datos que finco ya usa: no hay nada que importar de ahí. No se importó nada.");
  }
}

/** ¿Hay algo del hogar en uso? Sirve para pedir el segundo «sí» y guardar antes un .zip. */
export function hogarEnUso(raiz) {
  return { libro: existsSync(join(raiz, LIBRO)), archivos: listarHogar(raiz, inventario).size };
}

/** El juicio del origen, sin escribir en el hogar. Devuelve el resumen (conteo, bytes, versión y fecha del libro; sin contenidos). */
export function inspeccionarOrigen({ origen, raiz }) {
  exigirFuera(raiz, origen);
  const fuente = abrirOrigen(origen);
  try {
    cotejarHuellas(fuente);
    const libro = juzgarLibro(fuente);
    return { ...resumenDe(fuente, libro), enUso: hogarEnUso(raiz) };
  } finally { fuente.cerrar(); }
}

// ── armar, cotejar y cambiar ───────────────────────────────────────────────────────────────────────

const LO_QUE_SE_QUEDA = ["data/tablero", "data/asesor/clave", "data/restauracion", "data/version-instalada.json"];

function extraer(fuente, hogar) {
  for (const [ruta, f] of fuente.archivos) {
    if (ruta === "perfiles.json") continue;
    const destino = join(hogar, ruta);
    mkdirSync(dirname(destino), { recursive: true, mode: 0o700 });
    writeFileSync(destino, f.leer(), { mode: f.modo & 0o777 || 0o600, flag: "wx" });
  }
}

/** Lo que este hogar no tiene tras importar y la persona debe saber. Sin nombres de archivos. */
function loQueFalta(fuente, hogar) {
  const falta = [];
  if (!existsSync(join(hogar, "data", "tablero"))) falta.push("Tus teléfonos: las sesiones y los emparejamientos no viajan. Vuelve a emparejarlos en «Aparatos del hogar».");
  if (fuente.archivos.has("perfiles.json")) falta.push("Las reglas de lectura que aprendiste (perfiles.json) vienen en el origen, pero finco no las aplica solo.");
  if (!fuente.archivos.has(LIBRO)) falta.push("El origen no trae un libro: finco abre con uno vacío.");
  return falta;
}

/**
 * Importa `origen` a `raiz`. Con algo en uso, guarda antes un .zip en `antes-de-importar/`. Devuelve
 * `{archivos, bytes, texto, migrado, antes, falta}`. `ganchos` existe para las pruebas: `alCambiar(paso)` corre entre
 * los renames, y lo que lance ahí obliga a devolver las carpetas de antes.
 */
export async function importarDatos({ origen, raiz, ahora = new Date(), ganchos = {}, comprobarApp = exigirAppCerrada }) {
  raiz = realpathSync(raiz);
  try { comprobarApp(raiz); }
  catch (e) { throw falloDatos("datos-app-abierta", e.codigo === "version-cierra-app-local" ? "finco sigue abierto: ciérralo antes de importar." : "No pude comprobar que finco esté cerrado: no importo."); }
  const resumen = inspeccionarOrigen({ origen, raiz });
  const fuente = abrirOrigen(origen);
  let antes = null;
  const enUso = resumen.enUso.archivos > 0 || resumen.enUso.libro;
  if (enUso) {
    const carpeta = join(raiz, CARPETA_DE_ANTES);
    mkdirSync(carpeta, { recursive: true, mode: 0o700 });
    chmodSync(carpeta, 0o700);
    const nombre = `finco-antes-${hoyLocal(ahora)}-${horaLocal(ahora).replace(/\D/g, "")}.zip`;
    antes = (await exportarDatos({ raiz, destino: join(carpeta, nombre), ahora })).destino;
  }
  let candado = null, desarmar = () => {};
  const prep = mkdtempSync(join(raiz, ".finco-importar-"));
  chmodSync(prep, 0o700);
  const hogar = join(prep, "hogar");
  const viejo = join(prep, "anterior");
  const hechos = [];
  try {
    try { ({ candado, desarmar } = tomarHogar([raiz], "datos.importar")); }
    catch (e) { throw e.codigo === "carpeta-escritura-en-curso" ? falloDatos("datos-escritura-en-curso", "Otro proceso está escribiendo tus datos: espera a que termine y repite.") : e; }
    mkdirSync(hogar, { mode: 0o700 });
    mkdirSync(viejo, { mode: 0o700 });

    // 1 · armar: el .zip se extrae directo a la carpeta nueva y se coteja con sus huellas; una carpeta se copia y se coteja.
    if (fuente.tipo === "zip") extraer(fuente, hogar);
    else {
      const nombres = CARPETAS_DEL_HOGAR.filter((n) => existsSync(join(fuente.base, n)));
      const total = copiarYCotejar(fuente.base, hogar, nombres, excluida);
      if (total.archivos !== resumen.archivos) throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
    }
    const ledgerNuevo = join(hogar, LIBRO);
    if (fuente.base && existsSync(join(fuente.base, `${LIBRO}-wal`)) && existsSync(ledgerNuevo)) copyFileSync(join(fuente.base, `${LIBRO}-wal`), `${ledgerNuevo}-wal`);
    for (const [ruta, f] of fuente.archivos) {
      if (ruta === "perfiles.json" || ruta === LIBRO) continue;
      const p = join(hogar, ruta);
      if (!existsSync(p) || statSync(p).size !== f.bytes || (fuente.manifiesto && huellaDeArchivo(readFileSync(p)) !== fuente.manifiesto.archivos.find((a) => a.ruta === ruta)?.sha256)) {
        throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
      }
    }

    // 2 · lo que se queda en esta instalación pasa de la carpeta de ahora a la nueva
    for (const r of LO_QUE_SE_QUEDA) {
      if (!existsSync(join(raiz, r))) continue;
      mkdirSync(dirname(join(hogar, r)), { recursive: true, mode: 0o700 });
      cpSync(join(raiz, r), join(hogar, r), { recursive: true, errorOnExist: false, force: true, preserveTimestamps: true });
    }

    // 3 · el libro: consolidado, sano y al día; uno más viejo se migra con su punto de restauración
    let migrado = null;
    if (existsSync(ledgerNuevo)) {
      const db = abrirCopiaDeLibro(ledgerNuevo);
      try {
        if (db.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete") throw falloDatos("datos-libro-invalido", "No pude dejar el libro en un solo archivo. No se cambió nada.");
      } finally { db.close(); }
      rmSync(`${ledgerNuevo}-wal`, { force: true });
      rmSync(`${ledgerNuevo}-shm`, { force: true });
      const antesDeMigrar = abrirCopiaDeLibro(ledgerNuevo);
      let pendientes, conteos, de;
      try { const m = migracionesDelLibro(antesDeMigrar); pendientes = migracionesDelCodigo().filter((n) => !m.nombres.includes(n)); conteos = conteosDelLibro(antesDeMigrar); de = m.ultima; } finally { antesDeMigrar.close(); }
      if (pendientes.length) {
        await crearPunto({ raizDatos: join(hogar, "data"), motivo: "manual", ahora });
        const d = abrirCopiaDeLibro(ledgerNuevo);
        try {
          migrate(d, MIGRACIONES_DEL_CODIGO);
          if (d.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete" || !libroSano(d)) throw falloDatos("datos-libro-invalido", "El libro migrado no pasa la comprobación. No se cambió nada.");
          const despues = conteosDelLibro(d);
          // Una migración puede sembrar filas, jamás quitarlas.
          for (const [t, n] of Object.entries(conteos)) if (!(despues[t] >= n)) throw falloDatos("datos-no-coincide", "La migración quitó filas del libro: no la uso. No se cambió nada.");
          migrado = { de: de?.slice(0, 4) ?? null, a: migracionesDelLibro(d).ultima?.slice(0, 4) ?? null };
        } finally { d.close(); }
      }
    }

    // 4 · el registro de lo que pasó, que la app muestra al abrir
    const falta = loQueFalta(fuente, hogar);
    const registro = {
      formato: 1, importado_en: ahora.toISOString(), origen: fuente.tipo === "zip" ? "zip" : "carpeta", archivos: resumen.archivos, bytes: resumen.bytes,
      iguales: true, con_huellas: resumen.conHuellas, migrado, antes: antes ? antes.slice(raiz.length + 1) : null, falta,
    };
    writeFileSync(join(hogar, REGISTRO_DE_IMPORTACION), `${JSON.stringify(registro, null, 2)}\n`, { mode: 0o600 });

    // 5 · cambiar por renames, uno por carpeta; si algo falla, cada una vuelve a su sitio
    try {
      for (const n of CARPETAS_DEL_HOGAR) {
        if (existsSync(join(raiz, n))) { renameSync(join(raiz, n), join(viejo, n)); hechos.push(["fuera", n]); }
        ganchos.alCambiar?.(`${n}-fuera`);
        if (existsSync(join(hogar, n))) { renameSync(join(hogar, n), join(raiz, n)); hechos.push(["dentro", n]); }
        ganchos.alCambiar?.(`${n}-dentro`);
      }
    } catch (e) {
      for (const [lado, n] of hechos.reverse()) {
        try { if (lado === "dentro") renameSync(join(raiz, n), join(hogar, n)); else renameSync(join(viejo, n), join(raiz, n)); } catch { /* queda donde está: el aviso lo dice */ }
      }
      throw e.codigo ? e : falloDatos("datos-cambio-fallido", "No pude cambiar las carpetas: dejé tus datos como estaban.");
    }
    const sujeto = fuente.tipo === "zip" ? "al .zip" : "a la carpeta";
    return { ok: true, archivos: resumen.archivos, bytes: resumen.bytes, texto: `${resumen.archivos} archivos, iguales ${sujeto}`, migrado, antes, falta };
  } finally {
    fuente.cerrar();
    rmSync(prep, { recursive: true, force: true });
    desarmar();
    candado?.liberar();
  }
}
