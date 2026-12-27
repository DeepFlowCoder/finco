// acciones/corregir - el carril manual como acto de clase B (SPEC-app-local§2-§4, PR 4).
//
// La autoridad sobre los bytes sigue siendo `scripts/ingesta-pdf.mjs`. Esta acción sólo arma
// sus argumentos, manda las correcciones por stdin y lee una línea JSON de stdout. Nunca imprime
// el detalle: `ver` lo devuelve como dato a la futura pantalla.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { correr } from "../verificar-receptor.mjs";
import { copiarBytesPrivado, shaDeArchivo } from "./json-privado.mjs";
import { abrirLedgerLectura, leerSinCuadrar } from "../ledger.mjs";
import { armarPlan, negativa } from "./comun.mjs";
import { CAMPOS_ASERCION, MODOS_DE_FALLO } from "../correccion-manual.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_INGESTA = join(RAIZ, "scripts", "ingesta-pdf.mjs");
export const ESPERA_INGESTA_MS = 120000;
export const ESPERA_VISION_MS = 600000;
export const CAUSAS_DE_CORRECCION = Object.freeze([...MODOS_DE_FALLO]);
export const COMPONENTES_DE_ASERCION = Object.freeze([...CAMPOS_ASERCION]);

const VALOR = new Map([
  ["archivo", "--file"], ["institucion", "--institucion"], ["periodo", "--periodo"],
  ["db", "--db"], ["perfil", "--perfil"], ["corte", "--corte"],
  ["mesInicio", "--mes-inicio"], ["csv", "--csv"], ["lang", "--lang"], ["dpi", "--dpi"], ["motor", "--motor"],
]);
const BOOLEANAS = new Map([
  ["ocr", "--ocr"], ["baseRefuerzo", "--base-refuerzo"],
  ["dobleLectura", "--doble-lectura"], ["tercerLector", "--tercer-lector"],
  ["reconstruir", "--reconstruir"],
]);

function comunes(entrada = {}) {
  const out = [CLI_INGESTA];
  for (const [campo, bandera] of VALOR) if (entrada[campo] != null) out.push(bandera, String(entrada[campo]));
  for (const [campo, bandera] of BOOLEANAS) if (entrada[campo] === true) out.push(bandera);
  return out;
}

const esperaDe = (entrada) => entrada?.motor === "vision" || entrada?.baseRefuerzo === true
  ? ESPERA_VISION_MS : ESPERA_INGESTA_MS;

export function argumentosDeDetalle(entrada = {}) {
  return [...comunes(entrada), "--dry-run", "--detalle-json"];
}

export function argumentosDePlan(entrada = {}, { escribir = false } = {}) {
  return [...comunes(entrada), "--manual", "--plan-json", ...(escribir ? ["--escribir"] : [])];
}

export function argumentosDeAuto(entrada = {}) {
  return [...comunes(entrada), "--doble-lectura", "--tercer-lector", "--reconstruir"];
}

/** La causa se elige con un botón; esta tabla arma la MISMA forma que recibe el juez del CLI. */
export function correccionDeFormulario(cuerpo = {}) {
  const modo = String(cuerpo.modo ?? "");
  if (!MODOS_DE_FALLO.has(modo)) return negativa("modo-desconocido");
  if (modo === "fila-ausente") return { ok: true, correccion: {
    modo, fecha: cuerpo.fecha ?? "", descripcion: cuerpo.descripcion ?? "",
    importe: cuerpo.importe ?? "", direccion: cuerpo.direccion ?? "",
  } };
  if (modo === "importe-mal-leido") return { ok: true, correccion: {
    modo, ref: cuerpo.ref ?? "", importe: cuerpo.importe ?? "",
  } };
  if (modo === "fecha-mal-leida") return { ok: true, correccion: {
    modo, ref: cuerpo.ref ?? "", fecha: cuerpo.fecha ?? "",
  } };
  if (modo === "direccion-mal-leida") return { ok: true, correccion: { modo, ref: cuerpo.ref ?? "" } };
  return { ok: true, correccion: { modo, campo: cuerpo.campo ?? "", valor: cuerpo.valor ?? "" } };
}

function jsonDeSalida(r) {
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  const lineas = String(r?.stdout ?? "").trim().split("\n").filter(Boolean);
  if (lineas.length !== 1) {
    // Sin JSON, el CLI dijo por qué rechazó en stderr (`RECHAZADO — [motivo]`): sólo el motivo cerrado viaja.
    const rechazo = /(?:RECHAZADO|ABORTA) — \[([a-z0-9-]+)\]/.exec(String(r?.stderr ?? ""))?.[1] ?? null;
    return negativa("acuse-ilegible", { codigo: r?.codigo ?? null, ...(rechazo ? { rechazo } : {}) });
  }
  let dato;
  try { dato = JSON.parse(lineas[0]); } catch { return negativa("acuse-ilegible", { codigo: r?.codigo ?? null }); }
  if (!dato || typeof dato !== "object" || dato.version !== 1 || typeof dato.ok !== "boolean") {
    return negativa("acuse-ilegible", { codigo: r?.codigo ?? null });
  }
  return dato.ok ? { ok: true, dato } : negativa(dato.motivo ?? "ingesta-rechazo", { dato });
}

/** VER: detalle sensible, como dato y sin imprimirlo. */
export async function ver(entrada = {}, ejecutar = correr) {
  return jsonDeSalida(await ejecutar(argumentosDeDetalle(entrada), { esperaMs: esperaDe(entrada) }));
}

/** SIMULAR: el hijo juzga el conjunto; la acción firma documento, ledger y acuse. */
export async function simular(entrada = {}, correcciones = [], ejecutar = correr) {
  const stdin = JSON.stringify({ correcciones });
  const r = jsonDeSalida(await ejecutar(argumentosDePlan(entrada), { esperaMs: esperaDe(entrada), entrada: stdin }));
  if (!r.ok) return r;
  const shas = { documento: shaDeArchivo(entrada.archivo), ledger: entrada.db ? shaDeArchivo(entrada.db) : null };
  return armarPlan({
    accion: "corregir.manual",
    firma: { entrada, correcciones, acuse: r.dato, shas },
    entrada, correcciones, shas, acuse: r.dato,
  });
}

/** APLICAR: compara el plan visto y deja que el mismo hijo escriba su transacción única. */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  if (shaDeArchivo(plan.entrada.archivo) !== plan.shas?.documento) return negativa("simulacion-caducada");
  if (plan.entrada.db && shaDeArchivo(plan.entrada.db) !== plan.shas?.ledger) return negativa("simulacion-caducada");
  const stdin = JSON.stringify({ correcciones: plan.correcciones });
  const r = jsonDeSalida(await ejecutar(argumentosDePlan(plan.entrada, { escribir: true }), { esperaMs: esperaDe(plan.entrada), entrada: stdin }));
  if (!r.ok) return r;
  return { ok: true, acuse: r.dato };
}

/** AUTO también es ver → simular → aplicar: el dry-run visible se firma antes de intentar escribir. */
export async function simularAuto(entrada = {}, ejecutar = correr) {
  const detalle = await ver({ ...entrada, dobleLectura: true, tercerLector: true, reconstruir: true }, ejecutar);
  if (!detalle.ok) return detalle;
  const shas = { documento: shaDeArchivo(entrada.archivo), ledger: entrada.db ? shaDeArchivo(entrada.db) : null };
  return armarPlan({
    accion: "corregir.auto", firma: { entrada, detalle: detalle.dato, shas },
    entrada, shas, detalle: detalle.dato,
  });
}

export async function aplicarAuto(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || plan.accion !== "corregir.auto") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  if (shaDeArchivo(plan.entrada.archivo) !== plan.shas?.documento) return negativa("simulacion-caducada");
  if (plan.entrada.db && shaDeArchivo(plan.entrada.db) !== plan.shas?.ledger) return negativa("simulacion-caducada");
  const r = await ejecutar(argumentosDeAuto(plan.entrada), { esperaMs: esperaDe(plan.entrada) });
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  return r?.codigo === 0 ? { ok: true, acuse: { automatico: true } } : negativa("ingesta-rechazo", { codigo: r?.codigo ?? null });
}

/** The bank's CSV text goes to a 0700 temp file only for the one child that reads it, then it is gone. */
const RE_RECHAZO = /RECHAZADO — \[([a-z0-9-]+)\]/;
async function conCsv(entrada, texto, ejecutar, extra) {
  const dir = mkdtempSync(join(tmpdir(), "finco-csv-"));
  try {
    const ruta = join(dir, "banco.csv");
    copiarBytesPrivado(ruta, texto);
    return await ejecutar([...comunes({ ...entrada, csv: ruta }), ...extra], { esperaMs: esperaDe(entrada) });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const textoDeCsvValido = (t) => typeof t === "string" && t.trim() !== "";

/** SIMULAR con el CSV del banco: el hijo corre en seco y dice si el mes cuadra EXACTO con sus importes. */
async function simularCsv(entrada = {}, { csv } = {}, ejecutar = correr) {
  if (!textoDeCsvValido(csv)) return negativa("csv-vacio");
  const r = await conCsv(entrada, csv, ejecutar, ["--dry-run"]);
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  if (r?.codigo !== 0 || !/csv del banco: \d+ importe/.test(String(r.stdout ?? ""))) {
    return negativa("csv-no-resuelve", { rechazo: RE_RECHAZO.exec(String(r?.stderr ?? ""))?.[1] ?? null });
  }
  const shas = { documento: shaDeArchivo(entrada.archivo), ledger: entrada.db ? shaDeArchivo(entrada.db) : null,
    csv: createHash("sha256").update(csv).digest("hex") };
  return armarPlan({ accion: "corregir.csv", firma: { entrada, shas }, entrada, shas });
}

async function aplicarCsv(plan, { token, csv } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || plan.accion !== "corregir.csv") return negativa("plan-invalido");
  if (token !== plan.token || !textoDeCsvValido(csv)) return negativa("simulacion-caducada");
  if (createHash("sha256").update(csv).digest("hex") !== plan.shas?.csv) return negativa("simulacion-caducada");
  if (shaDeArchivo(plan.entrada.archivo) !== plan.shas?.documento) return negativa("simulacion-caducada");
  if (plan.entrada.db && shaDeArchivo(plan.entrada.db) !== plan.shas?.ledger) return negativa("simulacion-caducada");
  const r = await conCsv(plan.entrada, csv, ejecutar, []);
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  return r?.codigo === 0 ? { ok: true } : negativa("csv-no-resuelve", { rechazo: RE_RECHAZO.exec(String(r?.stderr ?? ""))?.[1] ?? null });
}

// ── Cargarlo sin cuadrar, por decisión de la persona (FINC-322) ──────────────────────────────────
// Solo esta acción (y el CLI a mano) lleva `--cargar-sin-cuadrar`; el CFO no tiene puerta a ella. El plan
// firma la diferencia que el hijo midió: lo que la persona aceptó es esa cifra, no otra lectura.
const MOTIVO_MINIMO_DE_PANTALLA = 10;
const motivoValido = (m) => typeof m === "string" && m.trim().length >= MOTIVO_MINIMO_DE_PANTALLA;

async function conCsvOpcional(entrada, csv, ejecutar, extra) {
  if (textoDeCsvValido(csv)) return conCsv(entrada, csv, ejecutar, extra);
  return ejecutar([...comunes(entrada), ...extra], { esperaMs: esperaDe(entrada) });
}

/** SIMULAR: el hijo corre en seco y dice qué diferencia quedaría; la persona la ve antes de decidir. */
async function simularSinCuadrar(entrada = {}, { motivo, csv } = {}, ejecutar = correr) {
  if (!motivoValido(motivo)) return negativa("sin-cuadrar-sin-motivo");
  const r = await conCsvOpcional(entrada, csv, ejecutar, ["--dry-run", "--montos", "--cargar-sin-cuadrar", "--motivo", motivo.trim()]);
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  const m = /sin-cuadrar: diferencia_centavos=(-?\d+)/.exec(String(r?.stdout ?? ""));
  if (r?.codigo !== 0 || !m) return negativa("sin-cuadrar-no-aplica", { rechazo: RE_RECHAZO.exec(String(r?.stderr ?? ""))?.[1] ?? null });
  const diferencia = Number(m[1]);
  const shas = { documento: shaDeArchivo(entrada.archivo), ledger: entrada.db ? shaDeArchivo(entrada.db) : null,
    csv: textoDeCsvValido(csv) ? createHash("sha256").update(csv).digest("hex") : null };
  return armarPlan({ accion: "corregir.sin-cuadrar", firma: { entrada, shas, diferencia, motivo: motivo.trim() }, entrada, shas, diferencia, motivo: motivo.trim() });
}

async function aplicarSinCuadrar(plan, { token, csv } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || plan.accion !== "corregir.sin-cuadrar") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  if ((textoDeCsvValido(csv) ? createHash("sha256").update(csv).digest("hex") : null) !== plan.shas?.csv) return negativa("simulacion-caducada");
  if (shaDeArchivo(plan.entrada.archivo) !== plan.shas?.documento) return negativa("simulacion-caducada");
  if (plan.entrada.db && shaDeArchivo(plan.entrada.db) !== plan.shas?.ledger) return negativa("simulacion-caducada");
  const r = await conCsvOpcional(plan.entrada, csv, ejecutar, ["--cargar-sin-cuadrar", "--motivo", plan.motivo, "--diferencia", String(plan.diferencia)]);
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  return r?.codigo === 0 ? { ok: true } : negativa("sin-cuadrar-no-aplica", { rechazo: RE_RECHAZO.exec(String(r?.stderr ?? ""))?.[1] ?? null });
}

/** Los meses cargados sin cuadrar, para la pantalla; un libro ausente o sin la tabla da una lista vacía. */
function marcados(rutaDb) {
  try {
    const db = abrirLedgerLectura(rutaDb);
    try { return leerSinCuadrar(db); } finally { db.close(); }
  } catch { return []; }
}

export const corregir = Object.freeze({ marcados, ver, simular, aplicar, simularAuto, aplicarAuto, simularCsv, aplicarCsv, simularSinCuadrar, aplicarSinCuadrar });
