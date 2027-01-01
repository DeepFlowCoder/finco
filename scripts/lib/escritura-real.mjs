// escritura-real — D3 (a)+(c) de la auditoría (recibo 0277): el guard del par `--db`/`--store`
// y el registro append-only de las invocaciones de escritura.
//
// (a) GUARD DEL PAR. Una puerta de escritura que RE-PROYECTA el modelo entero escribe en DOS
// archivos —el ledger (`--db`) y el store de sesiones (`--store`)— y los dos tienen default REAL
// e INDEPENDIENTE. Pasar `--db` a una copia sin `--store` (o al revés) deja el otro cayendo al
// archivo REAL, con exit 0: es la forma exacta de los incidentes del recibo 0252 (una copia de
// `--db` escribió el store real, dos veces). Por eso, si llega EXACTAMENTE uno de los dos, se
// NIEGA con motivo nombrado. Sin ninguno, los dos caen a lo real — el acto deliberado del
// capitán en su propia máquina, y el default que usan los atajos de `ops/`.
//
// (c) REGISTRO APPEND-ONLY. Cada invocación de escritura anexa un renglón a
// `data/invocaciones-escritura.log` conserva `{comando, inicio, exit}` y añade identidad,
// dispositivo, vía, acto, clase de entidad y huellas opacas de los recursos MODIFICADOS.
// SIN argumentos, etiquetas, rutas ni cifras:
// el nombre del comando no lleva banderas ni montos (los montos no entran jamás). `data/` está
// gitignored, así que el registro nunca se trackea. `FC_REGISTRO_ESCRITURA` es la costura del
// falsador (misma convención que `FC_DB`/`FC_STORE`): redirige el archivo a un temporal y no se
// documenta en ningún `Uso:`. Bajo `node --test` (`NODE_TEST_CONTEXT`, que el runner hereda a los
// CLI que las pruebas lanzan) el default es un temporal: una corrida de la suite en el clon del
// capitán no puede mezclar sus escrituras de descarte con las suyas.

import { appendFileSync, mkdirSync, readFileSync, openSync, closeSync, statSync, chmodSync, existsSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tomarCandados, claveDeRecurso } from "./candado-escritura.mjs";
import { nombreDePersonaEnDisco } from "./nombre-de-persona-disco.mjs";
import { NOMBRES_DE_QUIEN_GUARDA, NOMBRES_DEL_HISTORIAL, nombreDeQuienNoEsPersona, desdeDondeGuarda } from "./nombres-del-hogar.mjs";
import { exigirEsquemaDeRuta, MOTIVO_ESQUEMA, GLOSA_ESQUEMA } from "./guardia-esquema.mjs";
import { rutaAnterior, rutaHogar } from "./hogar-unidad.mjs";
import { retainedPath } from "./volumen-estado.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const RUTA_REGISTRO = process.env.FC_REGISTRO_ESCRITURA
  ?? (process.env.NODE_TEST_CONTEXT
    ? join(tmpdir(), "invocaciones-escritura-de-prueba.log")
    : join(HERE, "..", "..", "data", "invocaciones-escritura.log"));

export const MOTIVO_DB_SIN_STORE = "db-sin-store";
export const MOTIVO_STORE_SIN_DB = "store-sin-db";

/** La compuerta pura: `null` si el par viaja parejo, o el motivo del desempareje. */
export function motivoDePar(a) {
  const tieneDb = a != null && a.db != null && String(a.db) !== "";
  const tieneStore = a != null && a.store != null && String(a.store) !== "";
  if (tieneDb && !tieneStore) return MOTIVO_DB_SIN_STORE;
  if (tieneStore && !tieneDb) return MOTIVO_STORE_SIN_DB;
  return null;
}

/** Guard (a): `--db` y `--store` viajan juntos o ninguno. NIEGA con exit 1 si llega uno solo. */
export function exigirDbStoreParejos(a, { quien = "este comando" } = {}) {
  const motivo = motivoDePar(a);
  if (!motivo) return;
  console.error(`${quien}: RECHAZADO — [${motivo}] --db y --store viajan juntos: pasa los DOS o ninguno.`);
  console.error(`  El que falta cae al default REAL y una escritura a medias es el incidente del recibo 0252.`);
  process.exit(1);
}

const contexto = new AsyncLocalStorage();
const ENTIDADES = new Set(["tarjeta", "prestamo", "cuenta", "ingreso", "prestacion", "gasto_fijo", "evento", "meta", "seguro", "regla", "etiqueta", "modelo", "documento", "pago", "declaracion", "categorizacion", "semana", "actividad", "comentario", "suscripcion"]);
const ENTIDAD_DE_ACTO = Object.freeze({ grupos: "categorizacion", cola: "categorizacion", reclasificar: "categorizacion", categorizar: "categorizacion", propuestas: "regla", reglas: "regla", vivienda: "regla", "nombres-propios": "regla", etiquetas: "etiqueta", pagos: "pago", nivel: "declaracion", escenario: "declaracion", presupuesto: "declaracion", documentos: "documento", "ingesta-pdf": "documento", ingesta: "documento", "ordenar-estados": "documento", "actividad-provisional": "actividad", recurrentes: "suscripcion", suscripciones: "suscripcion" });
const slug = (s) => typeof s === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(s);

/** FC_QUIEN es una identidad del receptor, nunca un nombre tomado del formulario. */
export function autorDeEscritura({ quien = process.env.FC_QUIEN ?? "titular:mac", via = process.env.FC_VIA ?? "terminal", acto = "escritura", entidad = null } = {}) {
  const partes = String(quien).split(":");
  if (partes.length !== 2 || !partes.every(slug)) throw new Error("autor-invalido");
  if (!["terminal", "app-local", "hogar"].includes(via)) throw new Error("via-invalida");
  if (typeof acto !== "string" || !/^[a-z][a-z ._-]{0,99}$/.test(acto)) throw new Error("acto-invalido");
  const inferida = acto.replaceAll("-", "_").split(/[ .]/).findLast((p) => ENTIDADES.has(p.replace(/^set_/, "")))?.replace(/^set_/, "");
  return { quien: partes[0], dispositivo: partes[1], via, acto, entidad: ENTIDADES.has(entidad) ? entidad : inferida ?? ENTIDAD_DE_ACTO[acto.split(/[ .]/)[0]] ?? "modelo" };
}

function prepararRegistro(ruta = RUTA_REGISTRO) {
  const path = retainedPath(ruta);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  closeSync(openSync(path, "a", 0o600));
  chmodSync(path, 0o600);
}
function anotar(autor, inicio, claves, exit, escrito, ruta = RUTA_REGISTRO) {
  appendFileSync(retainedPath(ruta), `${JSON.stringify({ comando: autor.acto, inicio, ...autor, recursos: claves, exit, escrito })}\n`, { mode: 0o600 });
}

/**
 * Writes down one effect that was already made under locks the caller holds, with the effect's real author and path: used by the
 * household's own recovery, which changes files the resource snapshot of `conEscritura` cannot see. `escrito` is true by definition.
 */
export function anotarEfecto(datos, rutas) {
  const autor = autorDeEscritura(datos);
  prepararRegistro(datos.registro);
  anotar(autor, new Date().toISOString(), rutas.map(claveDeRecurso), 0, true, datos.registro);
}

function firmaDeArchivo(ruta) {
  try { const s = statSync(ruta, { bigint: true }); return `${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`; }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
}
const fotoDeRecursos = (rutas) => rutas.filter(Boolean).map((ruta) => ({ ruta, clave: claveDeRecurso(ruta), firma: firmaDeArchivo(ruta) }));
const recursosModificados = (foto) => foto.filter((r) => firmaDeArchivo(r.ruta) !== r.firma).map((r) => r.clave);

/** Los registros antiguos siguen siendo legibles, pero no se inventa su autor. */
export function ultimoAutor(rutas) {
  // A row written before the household became one unit names the old path of the same file.
  const claves = new Set(rutas.filter(Boolean).flatMap((r) => [claveDeRecurso(r), claveDeRecurso(rutaAnterior(r))]));
  let lineas;
  try { lineas = readFileSync(retainedPath(RUTA_REGISTRO), "utf8").trim().split("\n"); }
  catch { return null; }
  for (let i = lineas.length - 1; i >= 0; i--) {
    try {
      const r = JSON.parse(lineas[i]);
      if (r.escrito === true && r.recursos?.some((k) => claves.has(k))) {
        return autorDeEscritura({ quien: `${r.quien}:${r.dispositivo}`, via: r.via, acto: r.acto, entidad: r.entidad });
      }
    } catch { /* una fila antigua o incompleta no atribuye un cambio */ }
  }
  return null;
}

/**
 * `enPalabras` is for a screen whose person never «simula»: it names the button to press again instead.
 * The default keeps the terminal's and the older screens' words.
 */
export function textoDeConflicto(autor, { enCurso = false, huerfano = false, enPalabras = false } = {}) {
  // The name opens every sentence, so each writer's words are written once, capitalized. As in the change history, a
  // person the list does not hold reads «Otra persona registrada»: the log's id never reaches the notice.
  const quien = autor?.quien;
  const nombre = quien == null ? NOMBRES_DE_QUIEN_GUARDA.desconocido
    : nombreDeQuienNoEsPersona(quien) ?? nombreDePersonaEnDisco(quien) ?? NOMBRES_DEL_HISTORIAL.quien.otra;
  if (huerfano) return `${nombre} dejó un candado sin un proceso verificable. Revisa el proceso en la Mac antes de retirar el candado; no se guardó nada.`;
  if (enPalabras) {
    return enCurso ? `${nombre} está guardando un cambio. Espera a que termine y vuelve a intentarlo.`
      : autor ? `${nombre} guardó un cambio${desdeDondeGuarda(autor.dispositivo)}: pulsa otra vez el botón para ver qué cambiaría antes de guardar.`
        : "No hay autor registrado para el cambio que invalidó lo que viste. Pulsa otra vez el botón.";
  }
  return enCurso
    ? `${nombre} está guardando un cambio. Espera a que termine y vuelve a simular.`
    : autor ? `${nombre} guardó un cambio${desdeDondeGuarda(autor.dispositivo)}: vuelve a simular antes de guardar.`
      : "No hay autor registrado para el cambio que invalidó esta simulación. Vuelve a simular.";
}

/** El entorno se arma por petición; nunca se muta process.env desde el servidor. */
export function entornoDeEscritura() {
  const c = contexto.getStore();
  return c ? { FC_QUIEN: `${c.autor.quien}:${c.autor.dispositivo}`, FC_VIA: c.autor.via, FC_CANDADOS_ESCRITURA: JSON.stringify(c.permisos) } : {};
}

/** Sólo mientras se guarda: la vista conserva el motivo original y añade esta atribución. */
export function atribucionDelConflicto(opciones = {}) {
  const c = contexto.getStore();
  return c ? textoDeConflicto(ultimoAutor(c.rutas), opciones) : null;
}

/** Recursos mutables del receptor; el catálogo de taxonomía sólo se lee. */
export function recursosDeApp(ctx, { documentos = false } = {}) {
  const rutas = Object.entries(ctx.rutas).filter(([k]) => k !== "taxonomia").map(([, v]) => v).filter(Boolean);
  if (documentos) rutas.push(rutaHogar("data/estados_cuenta", ctx.raiz ?? join(HERE, "..", "..")));
  return rutas;
}

/** Mantiene el candado hasta resolver también un callback asíncrono. */
export function conEscritura(rutas, datos, ejecutar) {
  const padre = contexto.getStore();
  const dbExplicita = datos?.db ?? padre?.db;
  const db = dbExplicita ?? dbDelCLI();
  const recursoDb = dbExplicita || (db && existsSync(db)) ? [db] : [];
  rutas = [...new Set([...rutas, ...recursoDb].filter((r) => r && r !== ":memory:"))];
  const autor = padre?.autor ?? autorDeEscritura(datos);
  const candado = tomarCandados(rutas, autor, padre?.permisos);
  const inicio = new Date().toISOString();
  let foto;
  try { exigirEsquemaDeRuta(db); if (!padre) prepararRegistro(datos?.registro); foto = fotoDeRecursos(rutas); }
  catch (e) { candado.liberar(); throw e; }
  const finalizar = (r, error = false) => {
    try {
      if (!padre) {
        const ok = !error && r?.ok !== false && !(r?.codigo >= 400);
        const modificados = recursosModificados(foto);
        anotar(autor, inicio, modificados, ok ? 0 : 1, modificados.length > 0, datos?.registro);
      }
    } finally { candado.liberar(); }
    return r;
  };
  return contexto.run({ autor, db, rutas: [...(padre?.rutas ?? []), ...rutas], permisos: [...(padre?.permisos ?? []), ...candado.permisos] }, () => {
    let r;
    try { r = ejecutar(); }
    catch (e) { finalizar(null, true); throw e; }
    if (r && typeof r.then === "function") return r.then((v) => finalizar(v), (e) => { finalizar(null, true); throw e; });
    return finalizar(r);
  });
}

// Sólo se leen banderas de RUTA; ningún importe, etiqueta, descripción ni argv completo entra al log.
function dbDelCLI() {
  const n = process.argv.lastIndexOf("--db");
  return (n < 0 ? null : process.argv[n + 1]) || rutaHogar("data/base_datos/ledger.sqlite");
}

function recursosDelCLI(comando) {
  const argv = process.argv.slice(2);
  const ruta = (bandera, defecto) => { const n = argv.lastIndexOf(`--${bandera}`); return n < 0 ? rutaHogar(defecto) : argv[n + 1]; };
  const recursos = [ruta("db", "data/base_datos/ledger.sqlite")];
  if (/onboarding|documentos/.test(comando)) recursos.push(ruta("store", "data/onboarding/sesiones.jsonl"));
  if (/reclasificar/.test(comando)) recursos.push(ruta("store", "data/reclasificaciones.json"));
  if (/etiquetas/.test(comando)) recursos.push(ruta("etiquetas", "data/etiquetas.json"));
  return recursos;
}

let registrada = false;

/**
 * Guard (c): anota UNA invocación de escritura en el registro append-only. Se registra el manejador
 * de `exit` para que el renglón lleve el exit code REAL del proceso, sea 0 (escribió) o no (se
 * negó). El registro se prepara ANTES de escribir; un fallo del registro no pasa callado.
 */
export function registrarInvocacionEscritura(comando, { entidad = null, recursos = recursosDelCLI(comando) } = {}) {
  if (registrada) return;
  registrada = true;
  const inicio = new Date().toISOString();
  let candado;
  let autor;
  let foto;
  const db = dbDelCLI();
  recursos = [...new Set([...recursos, db].filter((r) => r && r !== ":memory:"))];
  try {
    autor = autorDeEscritura({ acto: comando, entidad });
    prepararRegistro();
    candado = tomarCandados(recursos, autor);
    exigirEsquemaDeRuta(db);
    foto = fotoDeRecursos(recursos);
  } catch (e) {
    candado?.liberar();
    console.error(`[${e.codigo ?? "registro-escritura-rechazado"}] ${e.codigo === MOTIVO_ESQUEMA ? GLOSA_ESQUEMA : e.codigo === "escritura-en-curso" ? textoDeConflicto(e.autor, { enCurso: true, huerfano: e.huerfano }) : "No se pudo preparar el registro y el candado; nada se escribió."}`);
    process.exit(1);
  }
  process.env.FC_CANDADOS_ESCRITURA = JSON.stringify(candado.permisos);
  contexto.enterWith({ autor, db, rutas: recursos, permisos: candado.permisos });
  process.on("exit", () => {
    try { const modificados = recursosModificados(foto); anotar(autor, inicio, modificados, process.exitCode ?? 0, modificados.length > 0); }
    finally { candado.liberar(); }
  });
  // SIGINT/SIGTERM conservan el exit real y pasan por el mismo finally. SIGKILL falla cerrado.
  for (const [senal, codigo] of [["SIGINT", 130], ["SIGTERM", 143]]) process.once(senal, () => process.exit(codigo));
}
