// cobertura-disco — el ARMADO de los insumos de cobertura: la mitad impura de `cobertura.mjs`.
//
// `lib/cobertura.mjs` es puro y recibe `{archivos, shasIngeridos, ingeridosSinArchivo}` ya
// armados. Armarlos es I/O: caminar `data/estados_cuenta/`, hashear cada PDF, medir su capa
// de texto y preguntarle al ledger qué shas ya entraron. Ese armado vivía COPIADO en
// `cargar.mjs` y en `checklist.mjs`, con un comentario en el segundo que dice, textual, que
// tiene que ser la MISMA derivación que el primero — porque si divergen, el ritual cita un
// número y el detalle otro.
//
// Con el tablero y la calculadora declarando cobertura también, iban a ser CUATRO copias. Acá
// vive una sola. `cargar.mjs` se queda con la suya A PROPÓSITO: es el camino de la ingesta y
// esta entrega no lo toca; su copia sigue produciendo los mismos campos (mismas funciones:
// `resolverCuenta`, `periodoDesdeNombre`, `sha256`), así que adoptarla después es mecánico.
//
// PRIVACIDAD: devuelve rutas y nombres de carpeta —metadatos, nunca contenido— y el sha de
// cada archivo. Ni una cifra. Quien imprime decide qué de eso sale a pantalla.

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, relative, dirname, basename } from "node:path";
import { execFileSync } from "node:child_process";
import { sha256 } from "./custodia.mjs";
import { periodoDesdeNombre, mapaDeCobertura, ultimoMesExigible } from "./cobertura.mjs";
import { resolverCuenta } from "./resolver-cuenta.mjs";
import { abrirLedgerLectura, tablaExiste, leerTarjetas, ultimasFechasDeEstados } from "./ledger.mjs";
import { cortesPorInstitucion } from "./descargas.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

/**
 * LA REGLA de legibilidad de un PDF, sobre el texto que `pdftotext` sacó: más de 200 caracteres
 * que no son blanco ⇒ `texto`; si no ⇒ `imagen`. Forma, no contenido. Vive UNA vez: la usan el mapa
 * de cobertura de los estados y el registro de documentos (`documentos-disco.mjs`), y dos umbrales
 * distintos dirían dos cosas del mismo archivo.
 */
export function legibilidadDeTexto(texto) {
  return String(texto ?? "").replace(/\s+/g, "").length > 200 ? "texto" : "imagen";
}

function caminar(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) caminar(p, acc);
    else if (e.isFile() && e.name.toLowerCase().endsWith(".pdf")) acc.push(p);
  }
  return acc;
}

/**
 * Los insumos de `mapaDeCobertura`, leídos del disco y del ledger. SÓLO LECTURA.
 *
 * `_bandeja` queda FUERA (igual que en `cargar.mjs`): lo que está en la bandeja todavía no
 * fue clasificado, así que no se sabe de qué cuenta es. Contarlo como cobertura de una cuenta
 * sería adivinar; contarlo como faltante, mentir. Se devuelve aparte, contado.
 *
 * @param {object} p
 * @param {string} p.raiz  raíz del repo (o del árbol sintético, en pruebas).
 * @param {string} [p.dbPath]  ledger; ausente ⇒ cero shas ingeridos (todo cae a "en-disco").
 * @param {boolean} [p.medirLegibilidad]  correr `pdftotext` por archivo. `false` deja
 *        `legible:"?"` en todos y es MUCHO más rápido: sólo lo pide quien va a rendir el
 *        conteo de ilegibles. Un llamador que no mide NO puede después decir "cero ilegibles".
 * @param {string} [p.rutaRelativaA]  base de `ruta` (default: `raiz`).
 * @returns {{ok:boolean, motivo?:string, archivos:Array, shasIngeridos:Set<string>,
 *            ingeridosSinArchivo:Array, enBandeja:number, legibilidadMedida:boolean,
 *            cortes:Map<string,object>, ventanas:Array}}
 */
export function insumosDeCobertura({ raiz, dbPath = null, medirLegibilidad = true, rutaRelativaA = null } = {}) {
  const vacio = {
    archivos: [], shasIngeridos: new Set(), ingeridosSinArchivo: [],
    enBandeja: 0, legibilidadMedida: false, cortes: new Map(), ventanas: [], registradas: [],
  };
  const dirEstados = rutaHogar(join("data", "estados_cuenta"), raiz);
  if (!existsSync(dirEstados)) return { ok: false, motivo: "sin-directorio-de-estados", ...vacio };

  // Forma, no contenido: cuántos caracteres tiene la capa de texto. Cero = imagen, y un PDF de
  // imagen es un faltante disfrazado — está en disco y no se puede leer. Idéntico a `cargar.mjs`.
  let hayPdftotext = medirLegibilidad;
  if (medirLegibilidad) {
    try { execFileSync("pdftotext", ["-v"], { stdio: "ignore" }); } catch { hayPdftotext = false; }
  }
  const legibilidad = (ruta) => {
    if (!hayPdftotext) return "?";
    try {
      return legibilidadDeTexto(execFileSync("pdftotext", [ruta, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
    } catch { return "?"; }
  };

  const base = rutaRelativaA || raiz;
  const bandejaDir = join(dirEstados, "_bandeja");
  const enBandeja = existsSync(bandejaDir) ? caminar(bandejaDir).length : 0;

  const archivos = caminar(dirEstados)
    .filter((p) => !p.startsWith(bandejaDir))
    .map((p) => ({
      // `resolverCuenta` es la ÚNICA derivación de identidad de cuenta del sistema. La carpeta
      // sola no alcanza: `_cuentas/santander` llegó a guardar DOS cuentas de débito.
      cuenta: resolverCuenta({ carpeta: relative(dirEstados, dirname(p)), archivo: basename(p) }).cuenta,
      // La INSTITUCIÓN no es la cuenta: es la CARPETA, que es lo que `--institucion` espera.
      institucion: relative(dirEstados, dirname(p)),
      ruta: relative(base, p),
      periodo: periodoDesdeNombre(basename(p)),
      sha: sha256(readFileSync(p)),
      legible: legibilidad(p),
    }));

  let shasIngeridos = new Set();
  let ingeridos = [];
  // Los DÍAS DE CORTE salen del MISMO ledger y por el MISMO join que la vista de descargas
  // (`cortesPorInstitucion`): el exigible de cada cuenta no puede usar otro corte que el que esa
  // vista imprime. Sin ledger o sin tabla `tarjeta` no hay corte, y toda cuenta cae al respaldo
  // del calendario — que es lo que el mapa hacía antes, y lo dice (`via`).
  let cortes = new Map();
  // La CONVENCIÓN DE ETIQUETA de cada cuenta se mide en sus estados ya ingeridos (la fecha del
  // último movimiento de cada uno, `ultimasFechasDeEstados`): el mismo lector que usa `cargar.mjs`.
  let ventanas = [];
  // D3 = b (recibo 0426): las tarjetas y cuentas ACTIVAS del registro, por carpeta, para que el mapa
  // exija también a las que todavía no tienen ningún estado. Un préstamo no trae estados de cuenta.
  let registradas = [];
  if (dbPath && existsSync(dbPath)) {
    const db = abrirLedgerLectura(dbPath);
    if (tablaExiste(db, "estado_cuenta")) {
      ingeridos = db.prepare("SELECT institucion, periodo, origen_sha256 FROM estado_cuenta").all();
      shasIngeridos = new Set(ingeridos.map((r) => r.origen_sha256));
      ventanas = ultimasFechasDeEstados(db);
    }
    if (tablaExiste(db, "tarjeta")) {
      cortes = cortesPorInstitucion(leerTarjetas(db));
    }
    registradas = cuentasRegistradas(db);
  }
  const shasEnDisco = new Set(archivos.map((a) => a.sha));
  const ingeridosSinArchivo = ingeridos
    .filter((r) => !shasEnDisco.has(r.origen_sha256))
    .map((r) => ({ institucion: r.institucion, periodo: r.periodo }));

  return { ok: true, archivos, shasIngeridos, ingeridosSinArchivo, enBandeja, legibilidadMedida: hayPdftotext, cortes, ventanas, registradas };
}

/** Tarjetas y cuentas activas con carpeta: `[{cuenta: institucion, etiquetas}]`. Sin tabla, ninguna. */
function cuentasRegistradas(db) {
  const retiradas = tablaExiste(db, "entidad_retirada") ? db.prepare("SELECT entidad, etiqueta FROM entidad_retirada").all() : [];
  return ["tarjeta", "cuenta"].filter((t) => tablaExiste(db, t)).flatMap((entidad) => db.prepare(`SELECT etiqueta, institucion FROM ${entidad} WHERE institucion IS NOT NULL AND institucion <> ''`).all()
    .filter((f) => !retiradas.some((r) => r.entidad === entidad && r.etiqueta === f.etiqueta))
    .map((f) => ({ cuenta: f.institucion, etiquetas: [f.etiqueta] })));
}

/**
 * El mapa listo para declarar. Cada cuenta exige hasta su propio corte (en el mes que dice su
 * convención de etiqueta) + el margen de publicación; `hasta` es lo que exige una cuenta SIN corte
 * ligado: el cierre de mes + el margen (`ultimoMesExigible` sin corte), para que la salida lo diga.
 * Cualquier fallo devuelve `cobertura: null` — que es lo que
 * `declararCobertura` traduce a la declaración de CEGUERA. Reventar acá dejaría a la página
 * sin generar; devolver un mapa a medias la dejaría afirmando de más. Ninguna de las dos.
 *
 * @returns {{cobertura:object|null, hasta:string, legibilidadMedida:boolean, motivo:string|null, insumos:object|null}}
 */
export function mapaDesdeDisco({ raiz, dbPath = null, hoy, medirLegibilidad = true, rutaRelativaA = null } = {}) {
  const hasta = ultimoMesExigible({ hoy }).hasta;
  try {
    const ins = insumosDeCobertura({ raiz, dbPath, medirLegibilidad, rutaRelativaA });
    if (!ins.ok) return { cobertura: null, hasta, legibilidadMedida: false, motivo: ins.motivo, insumos: null };
    const cobertura = mapaDeCobertura({
      archivos: ins.archivos,
      shasIngeridos: ins.shasIngeridos,
      ingeridosSinArchivo: ins.ingeridosSinArchivo,
      hasta,
      cortes: ins.cortes,
      ventanas: ins.ventanas,
      registradas: ins.registradas,
      hoy,
    });
    return { cobertura, hasta, legibilidadMedida: ins.legibilidadMedida, motivo: null, insumos: ins };
  } catch (e) {
    return { cobertura: null, hasta, legibilidadMedida: false, motivo: `error-de-lectura: ${e?.code || e?.name || "desconocido"}`, insumos: null };
  }
}
