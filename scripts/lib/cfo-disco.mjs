// cfo-disco — el CFO de finco en el disco de la Mac: corre los dos actos de `cfo-actos.mjs` y
// deshace lo que hizo. IMPURO. No decide: cada acto pasa por la puerta de siempre —`ingesta-pdf`
// para cargar, `ingesta --retirar` (por documento) para retirar, las acciones de propuestas y de reglas para la
// regla— y sólo anota en su bitácora encadenada lo que esas puertas aceptaron.
//
// FAIL-CLOSED. Una bitácora que no verifica, un plan ilegible o un libro que no se puede leer
// paran al CFO sin hacer nada; jamás se «arregla» una cadena rota ni se salta un juez.
// LEAK-SAFE: lo que sale a pantalla son conteos y kebabs; la bitácora guarda huellas y ids.
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, closeSync, mkdirSync, openSync, readFileSync, existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { acuseDeIngesta, verificacionDeSimulacion } from "./acuse-ingesta.mjs";
import { argumentosDeIngesta, argumentosDePlanJson } from "./acciones/cargar.mjs";
import { shaDeArchivo } from "./acciones/json-privado.mjs";
import { propuestas as actoPropuestas } from "./acciones/propuestas.mjs";
import { quitar as actoQuitar, ver as verReglas } from "./acciones/reglas.mjs";
import { conEscritura, entornoDeEscritura } from "./escritura-real.mjs";
import { abrirLedgerLectura, tablaExiste } from "./ledger.mjs";
import { leerInsumos } from "./app-local/insumos.mjs";
import { RUTA_LOCAL } from "./categorizacion-local.mjs";
import { RUTA_SESION } from "./grupos-residuo.mjs";
import { entrenarMemoria } from "./memoria-categoria.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import {
  ACTO_DESHACER, actosConEstado, entradaEncadenada, huellaDeRegla, juzgarCarga, loDeshecho, reglasQueElCfoAcepta, verificarCadena,
} from "./cfo-actos.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const RUTA_HISTORIAL = "data/cfo-historial.jsonl";
export const QUIEN_DEL_CFO = "cfo:mac";
const ESPERA_MS = 10 * 60 * 1000;
const MOTIVO_DE_RECHAZO = /(?:RECHAZADO|ABORTA) — \[([a-z0-9-]+)\]/;

// The child CLI resolves its own default against ITS folder (the process's), so only that path may be left to it.
const dbPorDefecto = (rutas) => rutas.db === rutaHogar("data/base_datos/ledger.sqlite");

/** Las rutas del CFO; las que no se dan son las del hogar de la instalación `raiz`, cada una resuelta una sola vez contra ella. */
export function rutasDelCfo(o = {}) {
  const raiz = o.raiz ?? RAIZ;
  const hogar = (rel) => rutaHogar(rel, resolve(raiz));
  return {
    raiz, db: o.db ?? hogar("data/base_datos/ledger.sqlite"), local: o.local ?? hogar(RUTA_LOCAL), store: o.store ?? hogar("data/reclasificaciones.json"),
    sesion: o.sesion ?? hogar(RUTA_SESION), etiquetas: o.etiquetas ?? hogar("data/etiquetas.json"), taxonomia: o.taxonomia ?? join(RAIZ, "taxonomy.json"),
    historial: o.historial ?? hogar(RUTA_HISTORIAL),
  };
}

/** Las rutas del CFO vistas desde la app: la bitácora vive junto al archivo de reglas locales (misma carpeta de datos). */
export function rutasDelCfoDeApp(rutas) {
  return rutasDelCfo({ db: rutas.db, local: rutas.local, store: rutas.store, sesion: rutas.sesion, etiquetas: rutas.etiquetas,
    taxonomia: rutas.taxonomia, historial: join(dirname(rutas.local), "cfo-historial.jsonl") });
}

/** La bitácora, leída y verificada. `ok:false` con `motivo` si no se puede confiar en ella. */
export function leerHistorial(ruta = rutaHogar(RUTA_HISTORIAL)) {
  if (!existsSync(ruta)) return { ok: true, entradas: [] };
  let entradas;
  try { entradas = readFileSync(ruta, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)); }
  catch { return { ok: false, motivo: "historial-ilegible" }; }
  const v = verificarCadena(entradas);
  return v.ok ? { ok: true, entradas } : { ok: false, motivo: "historial-roto", n: v.n };
}

/** Anexa UNA entrada; la cadena se vuelve a verificar bajo el candado, y la lectura es la que firma. */
function anexar(rutas, datos, quien) {
  return conEscritura([rutas.historial], { db: rutas.db, quien, acto: "cfo.historial", entidad: "modelo" }, () => {
    const h = leerHistorial(rutas.historial);
    if (!h.ok) throw new Error(h.motivo);
    const e = entradaEncadenada(h.entradas.at(-1) ?? null, { ...datos, inicio: new Date().toISOString() });
    mkdirSync(dirname(resolve(rutas.historial)), { recursive: true, mode: 0o700 });
    closeSync(openSync(rutas.historial, "a", 0o600));
    chmodSync(rutas.historial, 0o600);
    appendFileSync(rutas.historial, `${JSON.stringify(e)}\n`, { mode: 0o600 });
    return e;
  });
}

const dentroDe = (dir, ruta) => { const r = relative(dir, ruta); return r !== "" && !r.startsWith("..") && !isAbsolute(r); };
// Dentro de `conEscritura` el hijo hereda el candado del padre (autor y permisos); si no, no se espera a sí mismo.
const hijo = (args, env = {}) => spawnSync(process.execPath, args, { cwd: RAIZ, input: "", encoding: "utf8", timeout: ESPERA_MS, env: { ...process.env, ...entornoDeEscritura(), ...env } });
const texto = (r) => `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
const motivoDe = (r) => texto(r).match(MOTIVO_DE_RECHAZO)?.[1] ?? "rechazado";

/** ¿Sigue en el libro el documento de esa huella, de esa cuenta y mes? Dos estados en un mes no lo confunden. */
function estadoDeLaHuella(rutas, huella, institucion, periodo) {
  if (!existsSync(rutas.db)) return false;
  const db = abrirLedgerLectura(rutas.db);
  try {
    if (!tablaExiste(db, "estado_cuenta")) return false;
    return db.prepare("SELECT COUNT(*) n FROM estado_cuenta WHERE substr(origen_sha256, 1, 16) = ? AND institucion = ? AND periodo = ?").get(huella, institucion, periodo).n === 1;
  } finally { db.close(); }
}

/** ¿Está este documento (sha completo) en el libro, y cuál es su huella? */
function huellaEnElLibro(rutas, sha) {
  if (!existsSync(rutas.db)) return null;
  const db = abrirLedgerLectura(rutas.db);
  try {
    if (!tablaExiste(db, "estado_cuenta")) return null;
    return db.prepare("SELECT 1 FROM estado_cuenta WHERE origen_sha256 = ?").get(sha) ? sha.slice(0, 16) : null;
  } finally { db.close(); }
}

/** Los documentos que el capitán retiró (`retirar-estado` o `ingesta --retirar`: las dos dejan huella) y que siguen en su carpeta: no se vuelven a cargar. */
function shasRetirados(rutas) {
  if (!existsSync(rutas.db)) return new Set();
  const db = abrirLedgerLectura(rutas.db);
  try {
    if (!tablaExiste(db, "estado_retirado")) return new Set();
    return new Set(db.prepare("SELECT origen_sha256 sha FROM estado_retirado").all().map((r) => r.sha));
  } finally { db.close(); }
}

/** ACTO 1: cargar de la bandeja lo que cuadra exacto. Todo lo demás se cuenta y espera. */
function cargarLoQueCuadra(rutas, deshechos) {
  const out = { hechas: 0, esperan: {} };
  const espera = (m) => { out.esperan[m] = (out.esperan[m] ?? 0) + 1; };
  const p = hijo(argumentosDePlanJson({ raiz: rutas.raiz, db: rutas.db }));
  let plan = null;
  try { plan = p.status === 0 ? JSON.parse(p.stdout.trim().split("\n").filter(Boolean).at(-1)) : null; } catch { plan = null; }
  if (plan?.version !== 1 || plan.ok !== true || !Array.isArray(plan.listos)) return { ...out, error: "plan-ilegible" };
  const estados = rutaHogar(join("data", "estados_cuenta"), resolve(rutas.raiz));
  const retirados = shasRetirados(rutas);
  for (const i of plan.listos) {
    const archivo = resolve(RAIZ, String(i.ruta ?? ""));
    const sha = dentroDe(estados, archivo) ? shaDeArchivo(archivo) : null;
    if (!sha) { espera("rechazada"); continue; }
    const huella = sha.slice(0, 16);
    if (i.via !== "pegar") { espera("por-ocr"); continue; }
    if (retirados.has(sha)) { espera("ya-deshecha"); continue; }
    const args = argumentosDeIngesta({ ...i, ruta: archivo }, { db: dbPorDefecto(rutas) ? null : rutas.db });
    const seco = hijo([...args, "--dry-run"], { FC_QUIEN: QUIEN_DEL_CFO });
    const juicio = juzgarCarga({ via: i.via, simulacion: { salio: seco.status === 0, verificacion: verificacionDeSimulacion(texto(seco)) }, yaDeshecha: deshechos.archivos.has(huella) });
    if (!juicio.hace) { espera(juicio.motivo); continue; }
    const ref = { institucion: i.institucion, periodo: i.periodo, estado: huella, archivo: huella };
    try { entradaEncadenada(null, { acto: "cargar", ref, inicio: new Date().toISOString() }); } catch { espera("rechazada"); continue; }
    // Cargar y anotar bajo UN candado: una carga sin anotación no tendría «Deshacer».
    const hecha = conEscritura([rutas.historial], { db: rutas.db, quien: QUIEN_DEL_CFO, acto: "cfo.carga", entidad: "documento" }, () => {
      const real = hijo(args);
      if (!acuseDeIngesta(texto(real), real.status).ok || huellaEnElLibro(rutas, sha) !== huella) return false;
      anexar(rutas, { acto: "cargar", ref }, QUIEN_DEL_CFO);
      return true;
    });
    if (hecha) out.hechas += 1; else espera("rechazada");
  }
  return out;
}

function leerParaReglas(rutas, hoy) {
  const r = leerInsumos({ db: rutas.db, local: rutas.local, store: rutas.store, sesion: rutas.sesion, taxonomia: rutas.taxonomia, etiquetas: rutas.etiquetas }, { hoy });
  return r.ok ? r.insumos : null;
}

/** ACTO 2: volver regla lo confirmado cinco veces sin corregir; de a una, releyendo tras cada escritura. */
function volverReglaLoConfirmado(rutas, hoy, deshechos) {
  const out = { hechas: 0, esperan: {} };
  const espera = (m, n = 1) => { out.esperan[m] = (out.esperan[m] ?? 0) + n; };
  const intentadas = new Set();
  for (;;) {
    const insumos = leerParaReglas(rutas, hoy);
    if (!insumos) return { ...out, error: "libro-ilegible" };
    const e = actoPropuestas.ver(insumos);
    const j = reglasQueElCfoAcepta({ propuestas: e.propuestas, filas: e.filas, filasPorId: e.filasPorId, store: insumos.store,
      memoria: entrenarMemoria(e.filas, insumos.tax), deshechas: deshechos.reglas });
    const siguiente = j.aceptables.find((p) => !intentadas.has(p.id));
    if (!siguiente) {
      for (const x of j.esperan) espera(x.motivo);
      return out;
    }
    intentadas.add(siguiente.id);
    const plan = actoPropuestas.simular(e, { propuesta: siguiente.id });
    if (!plan.ok) { espera("regla-invalida"); continue; }
    if (plan.huecos.length) { espera("quitaria-a-otra-categoria"); continue; }
    const hecho = conEscritura([rutas.local, rutas.historial], { db: rutas.db, quien: QUIEN_DEL_CFO, acto: "cfo.regla", entidad: "regla" }, () => {
      const r = actoPropuestas.aplicar(plan, { token: plan.token });
      if (!r.ok) return false;
      anexar(rutas, { acto: "regla", ref: { huella: huellaDeRegla(plan.regla), categoria: plan.regla.categoria } }, QUIEN_DEL_CFO);
      return true;
    });
    if (hecho) out.hechas += 1; else espera("regla-invalida");
  }
}

/**
 * Una pasada del CFO. Devuelve conteos y motivos; `ok:false` si no pudo ni empezar.
 * @returns {{ok:true, cargas:{hechas:number, esperan:object}, reglas:{hechas:number, esperan:object}} | {ok:false, motivo:string}}
 */
export function correrCfo(o = {}) {
  const rutas = rutasDelCfo(o);
  const hoy = o.hoy ?? hoyLocal();
  const h = leerHistorial(rutas.historial);
  if (!h.ok) return { ok: false, motivo: h.motivo };
  const cargas = cargarLoQueCuadra(rutas, loDeshecho(h.entradas));
  const despues = leerHistorial(rutas.historial);
  if (!despues.ok) return { ok: false, motivo: despues.motivo };
  const reglas = volverReglaLoConfirmado(rutas, hoy, loDeshecho(despues.entradas));
  return { ok: true, cargas, reglas };
}

/**
 * «Deshacer»: retira el estado o quita la regla que el CFO hizo, y lo anota en la misma cadena.
 * Se niega, sin cambios, si lo hecho ya no es lo que la bitácora recuerda.
 */
export function deshacerCfo(n, o = {}) {
  const rutas = rutasDelCfo(o);
  const quien = o.quien ?? "titular:mac";
  const anotar = () => anexar(rutas, { acto: ACTO_DESHACER, por: "capitan", ref: { de: n } }, quien);
  // Comprobar, deshacer y anotar bajo UN candado: un acto mostrado como hecho siempre conserva su «Deshacer».
  return conEscritura([rutas.local, rutas.historial], { db: rutas.db, quien, acto: "cfo.deshacer", entidad: "modelo" }, () => {
    const h = leerHistorial(rutas.historial);
    if (!h.ok) return { ok: false, motivo: h.motivo };
    const acto = actosConEstado(h.entradas).find((e) => e.n === n);
    if (!acto) return { ok: false, motivo: "acto-no-esta" };
    if (acto.estado === "deshecho") return { ok: false, motivo: "ya-deshecho" };
    if (acto.acto === "cargar") {
      if (!estadoDeLaHuella(rutas, acto.ref.estado, acto.ref.institucion, acto.ref.periodo)) return { ok: false, motivo: "estado-cambio" };
      // Por el documento exacto, no por cuenta y mes: un mes con dos estados no lo vuelve irreversible.
      const r = hijo([join(RAIZ, "scripts", "ingesta.mjs"), "--retirar", acto.ref.estado,
        "--motivo", "deshecho desde Tu semana (acto del CFO)", "--confirmar", ...(dbPorDefecto(rutas) ? [] : ["--db", rutas.db])]);
      if (r.status !== 0) return { ok: false, motivo: motivoDe(r) };
      anotar();
      return { ok: true, acto: "cargar" };
    }
    const insumos = leerParaReglas(rutas, o.hoy ?? hoyLocal());
    if (!insumos) return { ok: false, motivo: "libro-ilegible" };
    const i = insumos.reglasLocales.findIndex((r) => huellaDeRegla(r) === acto.ref.huella);
    if (i < 0) return { ok: false, motivo: "regla-ya-no-esta" };
    const plan = actoQuitar.simular(verReglas(insumos), { n: i + 1 });
    if (!plan.ok) return { ok: false, motivo: plan.motivo };
    const r = actoQuitar.aplicar(plan, { token: plan.token });
    if (!r.ok) return { ok: false, motivo: r.motivo };
    anotar();
    return { ok: true, acto: "regla" };
  });
}

/** Lo que «Tu semana» dibuja: los actos del CFO con su estado, o la razón de no poder confiar. */
export function leerCfoParaTablero(o = {}) {
  const rutas = rutasDelCfo(o);
  const h = leerHistorial(rutas.historial);
  return h.ok ? { ok: true, actos: actosConEstado(h.entradas).reverse() } : { ok: false, motivo: h.motivo };
}
