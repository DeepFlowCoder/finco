// paquete-contador-disco — builds and saves the accountant's package (FC-Entry 100), and reads what the page offers.
// The build follows «Exportar mis datos» (`datos-exportar.mjs`) step by step: the destination outside finco's folders and
// classified as the person approved, the household's locks, the ledger copied through descriptors and checked, the .zip
// written and READ BACK in a private temporary folder of this process, and only then published into the approved folder
// by `publicarEnCarpeta`. The package holds two files, LEEME.html and movimientos.csv; never a statement PDF. Nothing
// here opens a connection or offers to send: the person hands the file over.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { tomarHogar } from "./hogar-copia.mjs";
import { mapaDesdeDisco } from "./cobertura-disco.mjs";
import { LIBRO, abrirCopiaDeLibro, carpetaSincronizada, copiarLibroFijo, falloDatos, huellaDelLibro, libroSano } from "./datos-hogar.mjs";
import { exigirDestinoFuera, publicarEnCarpeta } from "./datos-exportar.mjs";
import { abrirZip, escribirZip } from "./datos-zip.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { anotacionesDelLibro } from "./gasto-anotado-disco.mjs";
import { raizHogar } from "./hogar-unidad.mjs";
import { volumeWorkRoot } from "./volumen-estado.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { abrirLedgerLectura, leerCuentas, leerParticipantes, leerPrestamos, leerSeguros, leerTarjetas } from "./ledger.mjs";
import { nombreDeCategoria } from "./nombres-del-hogar.mjs";
import { composicionDelLedger } from "./presupuesto-disco.mjs";
import { resolverCuenta } from "./resolver-cuenta.mjs";
import {
  ARCHIVO_CSV, ARCHIVO_LEEME, carpetasDe, coberturaDelAnio, constanciasQuePedir, csvDelPaquete, esAnio, etiquetaDeCuenta, etiquetaDeFila,
  revisarPrivacidad, seleccionar, totalesPorSeccion, ultimoAnioCerrado,
} from "./paquete-contador.mjs";
import { leemeDelPaquete } from "./paquete-contador-hoja.mjs";

const NOMBRES_DE_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** `2026-12-22` → «22 de diciembre de 2026». */
const diaEnPalabras = (dia) => `${Number(dia.slice(8, 10))} de ${NOMBRES_DE_MES[Number(dia.slice(5, 7)) - 1]} de ${dia.slice(0, 4)}`;

const tablaExiste = (db, nombre) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nombre) !== undefined;

/**
 * Everything the package needs from one open ledger, read once: the live composition's rows (each statement row with the
 * holder's last four of ITS statement, when that statement printed exactly one), the accounts and cards by folder, the
 * people, the policies and loans, and each folder's coverage accounts. `categorizacion` carries the app's own
 * category files; without it, the household's defaults under `raiz`.
 */
function leerDelLibro(db, { raiz, dbVivo, hoy, categorizacion = {} }) {
  // The accountant gets what the bank moved, not the administrator's share in the parents' book.
  const comp = composicionDelLedger(db, { raiz, hoy, anotaciones: anotacionesDelLibro(dbVivo), conPuente: false, ...categorizacion });
  if (!comp.ok) throw falloDatos("contador-categorias", "No pude leer tus categorías, así que no sé qué movimiento va en cada sección. No armé el paquete.");
  const titularDeEstado = new Map();
  if (tablaExiste(db, "terminacion_de_estado")) {
    const porEstado = new Map();
    for (const r of db.prepare("SELECT estado_id, terminacion FROM terminacion_de_estado WHERE rol = 'titular'").all()) {
      if (!porEstado.has(r.estado_id)) porEstado.set(r.estado_id, new Set());
      porEstado.get(r.estado_id).add(r.terminacion);
    }
    for (const [id, s] of porEstado) if (s.size === 1) titularDeEstado.set(id, [...s][0]);
  }
  const estadoDe = new Map(db.prepare("SELECT id, estado_id FROM transaccion").all().map((r) => [r.id, r.estado_id]));
  const filas = comp.filas.map((f) => (Number.isInteger(f.id) ? { ...f, terminacion: titularDeEstado.get(estadoDe.get(f.id)) ?? null } : f));
  const entidadesPorCarpeta = new Map();
  for (const e of [...leerCuentas(db), ...leerTarjetas(db, { incluirRetiradas: true })]) {
    if (!e.institucion) continue;
    if (!entidadesPorCarpeta.has(e.institucion)) entidadesPorCarpeta.set(e.institucion, []);
    entidadesPorCarpeta.get(e.institucion).push({ titular: e.titular ?? null });
  }
  // Per folder: the coverage accounts its statements resolve to, and the last four of its latest statement's holder.
  const porCarpeta = new Map();
  for (const e of db.prepare("SELECT id, institucion, archivo FROM estado_cuenta ORDER BY periodo, id").all()) {
    const c = porCarpeta.get(e.institucion) ?? { claves: new Set([e.institucion]), terminacion: null };
    c.claves.add(resolverCuenta({ carpeta: e.institucion, archivo: e.archivo }).cuenta);
    c.terminacion = titularDeEstado.get(e.id) ?? c.terminacion;
    porCarpeta.set(e.institucion, c);
  }
  const participantes = leerParticipantes(db);
  const nombreDe = new Map(participantes.map((p) => [p.id, p.nombre]));
  return {
    filas, sinCategoria: comp.tax.sin_categoria, entidadesPorCarpeta, porCarpeta, personas: participantes.map((p) => p.nombre),
    seguros: leerSeguros(db).map((s) => ({ ...s, participante: nombreDe.get(s.participante_id) ?? null })),
    prestamos: leerPrestamos(db, { incluirRetiradas: true }),
  };
}

/** The declared name `persona` stands for, by the household's identity rule, or null. */
const personaDeclarada = (personas, persona) => personas.find((p) => normalizarEtiqueta(p) === normalizarEtiqueta(persona ?? "")) ?? null;

/** The years that hold statement movements, newest first. */
const aniosConMovimientos = (filas) => [...new Set(filas.filter((f) => Number.isInteger(f.id) && /^\d{4}-/.test(f.fecha ?? "")).map((f) => f.fecha.slice(0, 4)))].sort().reverse();

/** One person's package from a reading: what enters, what stays out, the coverage, the totals and the certificates. */
function paqueteDe(lectura, { anio, persona, cobertura }) {
  const sel = seleccionar({ filas: lectura.filas, anio, persona, entidadesPorCarpeta: lectura.entidadesPorCarpeta, sinCategoria: lectura.sinCategoria });
  const cuentas = carpetasDe(persona, lectura.entidadesPorCarpeta).map((carpeta) => ({
    etiqueta: etiquetaDeCuenta(carpeta, lectura.porCarpeta.get(carpeta)?.terminacion ?? null),
    claves: [...(lectura.porCarpeta.get(carpeta)?.claves ?? [carpeta])],
  }));
  return {
    ...sel, cuentas,
    cobertura: coberturaDelAnio({ cobertura, cuentas, anio }),
    totales: totalesPorSeccion(sel.entran),
    constancias: constanciasQuePedir({ entran: sel.entran, persona, seguros: lectura.seguros, prestamos: lectura.prestamos, etiquetaDe: etiquetaDeFila }),
  };
}

/**
 * What the package page shows before anything is saved: the household's people and years, the year and person chosen
 * (the last closed year and `persona` by default), and for that choice how many movements would enter and what would
 * stay out. Counts only: a description never reaches the page. Reads the live ledger read-only.
 * @returns {{ok:true, personas:string[], anios:string[], anio:string|null, persona:string|null, anioPedido:string|null, personaPedida:string|null, resumen:object|null} | {ok:false, motivo:string}}
 */
export function vistaPreviaDelPaquete({ db: dbVivo, raiz, hoy, anio = null, persona = null, porDefecto = null, categorizacion = {} }) {
  let db;
  try { db = abrirLedgerLectura(dbVivo); }
  catch (e) { if (e.codigo === "ledger-ausente") return { ok: false, motivo: "sin-libro" }; throw e; }
  try {
    let lectura;
    try { lectura = leerDelLibro(db, { raiz, dbVivo, hoy, categorizacion }); }
    catch (e) { if (e.codigo === "contador-categorias") return { ok: false, motivo: "sin-categorias" }; throw e; }
    const anios = aniosConMovimientos(lectura.filas);
    const cerrado = ultimoAnioCerrado(hoy);
    const anioElegido = anio == null ? (anios.includes(cerrado) ? cerrado : anios[0] ?? null) : (esAnio(anio) && anios.includes(anio) ? anio : null);
    const personaElegida = persona == null
      ? personaDeclarada(lectura.personas, porDefecto) ?? lectura.personas[0] ?? null
      : personaDeclarada(lectura.personas, persona);
    let resumen = null;
    if (anioElegido && personaElegida) {
      const p = paqueteDe(lectura, { anio: anioElegido, persona: personaElegida, cobertura: null });
      resumen = { movimientos: p.entran.length, fuera: p.fuera, cuentas: p.cuentas.length, totales: p.totales.map(({ seccion, n }) => ({ seccion, n })) };
    }
    return { ok: true, personas: lectura.personas, anios, anio: anioElegido, persona: personaElegida, anioPedido: anio, personaPedida: persona, resumen };
  } finally { db.close(); }
}

const DISTINTO = () => falloDatos("contador-zip-distinto", "El paquete no quedó igual a lo que armé. No lo guardé.");
const CAMBIO_DEL_LIBRO = () => falloDatos("datos-cambio-en-curso", "Tu libro cambió mientras se armaba el paquete: vuelve a armarlo.");

/**
 * Builds the package of `persona` for calendar year `anio` and saves it as `destino` (a .zip path the person chose).
 * `autorizada` is the cloud service (or null) the person approved for that folder: if it now classifies differently,
 * nothing is written. Returns `{ok, destino, sincronizada, movimientos, texto}`; it prints nothing and names no file.
 * `ahora`, `antesDeRelear` and `ganchos` exist for tests, as in `exportarDatos`. Nothing in it awaits:
 * `publicarEnCarpeta` moves the working directory.
 */
export function armarPaqueteContador({ raiz, destino, anio, persona, autorizada, ahora = new Date(), sincroniza = carpetaSincronizada, antesDeRelear = () => {}, ganchos = {}, categorizacion = {} }) {
  if (!esAnio(anio)) throw falloDatos("contador-anio-invalido", "Ese año no es un año del calendario.");
  const instalacion = realpathSync(raiz);
  const hogar = raizHogar(instalacion);
  const final = exigirDestinoFuera(hogar, destino);
  const sincronizada = sincroniza(final);
  if (autorizada !== undefined && sincronizada !== autorizada) throw falloDatos("datos-destino-cambio", "Esa carpeta ya no es la que aprobaste (ahora se sincroniza distinto). No guardo el .zip.");
  const carpetaDestino = dirname(final), idDestino = statSync(carpetaDestino);
  const hoy = hoyLocal(ahora);
  let candado = null, desarmar = () => {};
  // finco's own temporary folder (0700), inside the volume when it is active: the ledger copies and the clear .zip live only here until published.
  const descarte = mkdtempSync(join(volumeWorkRoot(instalacion, tmpdir()), "finco-contador-"));
  try {
    try { ({ candado, desarmar } = tomarHogar([instalacion], "datos.contador")); }
    catch (e) { throw e.codigo === "carpeta-escritura-en-curso" ? falloDatos("datos-escritura-en-curso", "Otro proceso está escribiendo tus datos: espera a que termine y repite.") : e; }
    const vivo = join(hogar, LIBRO);
    if (!existsSync(vivo)) throw falloDatos("contador-sin-libro", "Aún no hay movimientos: carga tus estados de cuenta primero.");
    const copiar = (carpeta, alPaso) => {
      mkdirSync(join(descarte, carpeta), { mode: 0o700 });
      return copiarLibroFijo(vivo, hogar, join(descarte, carpeta), { alPaso });
    };
    const fijo = copiar("libro", ganchos.libro);
    let huella, paquete, nombre;
    const c = abrirCopiaDeLibro(fijo.ruta);
    try {
      // The copy brings the ledger's log; journal mode DELETE folds it in, so what is read is the ledger as it stood.
      if (c.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete") throw falloDatos("datos-libro-invalido", "No pude dejar el libro en un solo archivo.");
      if (!libroSano(c)) throw falloDatos("datos-libro-invalido", "Tu libro no pasó la comprobación de integridad: no armo un paquete de una copia dañada.");
      huella = huellaDelLibro(c);
      const lectura = leerDelLibro(c, { raiz: instalacion, dbVivo: vivo, hoy, categorizacion });
      nombre = personaDeclarada(lectura.personas, persona);
      if (!nombre) throw falloDatos("contador-persona-desconocida", "Esa persona no está declarada en tu hogar.");
      if (!carpetasDe(nombre, lectura.entidadesPorCarpeta).length) throw falloDatos("contador-sin-cuentas", "Ninguna cuenta ni tarjeta declara a esa persona como titular: declara el titular en «Tu registro» y vuelve a armarlo.");
      const { cobertura } = mapaDesdeDisco({ raiz: instalacion, dbPath: fijo.ruta, hoy, medirLegibilidad: false });
      paquete = paqueteDe(lectura, { anio, persona: nombre, cobertura });
    } finally { c.close(); }

    const csv = csvDelPaquete(paquete.entran, etiquetaDeFila, nombreDeCategoria);
    const leeme = leemeDelPaquete({ anio, persona: nombre, armadoEl: diaEnPalabras(hoy), cobertura: paquete.cobertura, totales: paquete.totales, constancias: paquete.constancias, fuera: paquete.fuera, nMovimientos: paquete.entran.length });
    // The same recognizers that guard a commit guard this exit: anything they find means nothing is written at all.
    if (revisarPrivacidad(csv).length || revisarPrivacidad(leeme).length) throw falloDatos("contador-dato-sensible", "Un movimiento trae un dato que no debe salir de tu Mac y no supe ocultarlo. No armé el paquete.");
    const archivos = [{ nombre: ARCHIVO_LEEME, bytes: Buffer.from(leeme, "utf8") }, { nombre: ARCHIVO_CSV, bytes: Buffer.from(csv, "utf8") }];
    const zip = join(descarte, "contador.zip");
    escribirZip(zip, archivos.map((a) => ({ ...a, modo: 0o644, mtimeMs: ahora.getTime() })));

    antesDeRelear(zip);
    try {
      const z = abrirZip(zip);
      try {
        if (z.entradas.length !== archivos.length) throw DISTINTO();
        for (const a of archivos) {
          const e = z.entradas.find((x) => x.nombre === a.nombre);
          if (!e || !z.leer(e).equals(a.bytes)) throw DISTINTO();
        }
      } finally { z.cerrar(); }
    } catch (e) {
      // A .zip that no longer reads (a damaged byte fails its CRC) is as wrong as one that reads differently.
      throw /^zip-/.test(e.codigo ?? "") ? DISTINTO() : e;
    }
    // The ledger the package was read from is still the live one, row for row: a write meanwhile means a new package.
    const otra = copiar("relectura");
    if (otra.dev !== fijo.dev || otra.ino !== fijo.ino) throw CAMBIO_DEL_LIBRO();
    const v = abrirCopiaDeLibro(otra.ruta);
    try { if (huellaDelLibro(v) !== huella) throw CAMBIO_DEL_LIBRO(); } finally { v.close(); }

    publicarEnCarpeta({ zip, carpeta: carpetaDestino, id: idDestino, nombre: final.slice(carpetaDestino.length + 1), sincroniza, sincronizada, sinReemplazar: false, alPaso: ganchos.publicando });
    const n = paquete.entran.length;
    return { ok: true, destino: final, sincronizada, movimientos: n, texto: `Guardé el paquete de ${anio} para ${nombre}: ${n === 1 ? "1 movimiento" : `${n} movimientos`} y su LEEME, igual a lo que armé.` };
  } finally {
    rmSync(descarte, { recursive: true, force: true });
    desarmar();
    candado?.liberar();
  }
}
