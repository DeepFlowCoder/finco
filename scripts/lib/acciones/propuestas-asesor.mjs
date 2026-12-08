// La página de propuestas del ASESOR: relee y valida el archivo en cada paso, y aplica UNA
// propuesta por la puerta de siempre como hijo. No abre el ledger ni reimplementa sus jueces.
// `ver` trae también la junta del CFO: el despacho sólo toma de las acciones (§VISTA-3).

import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirPropuestas } from "../asesor/propuestas-disco.mjs";
import { DIR_BITACORA_DEFAULT, leerClave } from "../asesor/bitacora-disco.mjs";
import { marcaDeTiempo } from "../asesor/bitacora.mjs";
import {
  conEstado, estadoEfectivo, invocacionDePuerta, propuestaIntacta,
} from "../asesor/propuestas.mjs";
import { preguntaPorId } from "../asesor/cuestionario.mjs";
import { instruccionesDelCFO, NOMBRE_DEL_PROYECTO, PASOS_DE_LA_JUNTA } from "../asesor/junta.mjs";
import { correr } from "../verificar-receptor.mjs";
import { estable, negativa } from "./comun.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
export const ESPERA_PROPUESTA_MS = 120000;
export const BITACORA_PROPUESTAS_DEFAULT = DIR_BITACORA_DEFAULT;

const sha = (x) => createHash("sha256").update(estable(x)).digest("hex");

function leerUna({ bitacora, id, ahora = new Date() }) {
  const disco = abrirPropuestas({ dir: bitacora });
  const r = disco.leer(id);
  if (!r.propuesta) return negativa(r.error?.split(":")[0] ?? "propuesta-inexistente");
  const clave = leerClave({ dir: bitacora });
  if (!clave) return negativa("sin-clave");
  if (!propuestaIntacta(r.propuesta, clave)) return negativa("propuesta-alterada");
  const estado = estadoEfectivo(r.propuesta, ahora);
  return { ok: true, disco, clave, propuesta: r.propuesta, estado };
}

export function ver({ bitacora, ahora = new Date() }) {
  const disco = abrirPropuestas({ dir: bitacora });
  const clave = leerClave({ dir: bitacora });
  const filas = disco.listar().flatMap((r) => {
    if (!r.propuesta) return [{ id: r.id, ok: false, motivo: r.error?.split(":")[0] ?? "propuesta-ilegible" }];
    const p = r.propuesta;
    if (!clave || !propuestaIntacta(p, clave)) return [{ id: r.id, ok: false, motivo: clave ? "propuesta-alterada" : "sin-clave" }];
    return [{
      id: p.id, ok: true, estado: estadoEfectivo(p, ahora), pregunta: preguntaPorId(p.pregunta_id)?.texto ?? p.pregunta_id,
      respuesta: p.respuesta, entidad: p.entidad, etiqueta: p.etiqueta, seudonimo: p.seudonimo,
      fuente: p.fuente, creado_en: p.creado_en, campos: p.campos, cifras: Object.keys(p.cifras),
      accion: p.accion, espera: p.espera,
    }];
  });
  const junta = { nombre: NOMBRE_DEL_PROYECTO, instrucciones: instruccionesDelCFO(), sobres: PASOS_DE_LA_JUNTA.length };
  return { ok: true, propuestas: filas, junta };
}

function entradaDeCifras(p, cifras) {
  const salida = {};
  for (const campo of Object.keys(p.cifras)) {
    const valor = typeof cifras?.[campo] === "string" ? cifras[campo].trim() : "";
    if (!valor) return negativa("cifra-vacia", { campo });
    salida[campo] = valor;
  }
  return { ok: true, cifras: salida };
}

function invocacion(p, cifras, rutas, hoy) {
  const inv = invocacionDePuerta(p, { cifras, hoy, db: rutas.db, store: rutas.sesiones });
  if (inv.tipo !== "puerta") return negativa("sin-puerta");
  const argv = [...inv.argv];
  let stdin = inv.stdin;
  // En la app TODA cifra del formulario llega al hijo por stdin. Las puertas de alta aceptan `-`;
  // `slot-set --valor -` usa el mismo contrato para caja chica.
  if (Object.keys(p.cifras).length && p.accion.tipo === "mantenimiento" && stdin == null) {
    const lineas = [];
    for (const campo of Object.keys(p.cifras)) {
      const bandera = `--${campo.replace(/_/g, "-")}`;
      const i = argv.indexOf(bandera);
      if (i < 0) return negativa("plan-invalido");
      argv[i + 1] = "-";
      lineas.push(`${bandera.slice(2)}=${cifras[campo]}`);
    }
    stdin = lineas.length === 1 ? `${cifras[Object.keys(p.cifras)[0]]}\n` : `${lineas.join("\n")}\n`;
  } else if (Object.hasOwn(p.cifras, "valor") && p.accion.tipo === "slot") {
    const i = argv.indexOf("--valor");
    argv[i + 1] = "-";
    stdin = `${cifras.valor}\n`;
  }
  return { ok: true, argv: [CLI_MANTENIMIENTO, ...argv, "--json"], stdin };
}

export function simular({ bitacora, rutas, hoy, ahora = new Date(), id, cifras = {} }) {
  const l = leerUna({ bitacora, id, ahora });
  if (!l.ok) return l;
  if (l.estado !== "pendiente") return negativa(l.estado === "caducada" ? "propuesta-caducada" : "propuesta-no-pendiente");
  const c = entradaDeCifras(l.propuesta, cifras);
  if (!c.ok) return c;
  const inv = invocacion(l.propuesta, c.cifras, rutas, hoy);
  if (!inv.ok) return inv;
  return {
    ok: true, id, propuesta: l.propuesta, cifras: c.cifras, argv: inv.argv, stdin: inv.stdin,
    token: sha({ huella: l.propuesta.huella, cifras: c.cifras, argv: inv.argv, stdin: inv.stdin }),
  };
}

function acuseDeHijo(r) {
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  const linea = String(r?.stdout ?? "").trim().split("\n").at(-1);
  let acuse;
  try { acuse = JSON.parse(linea); } catch { return negativa("acuse-ilegible"); }
  if (!acuse || acuse.version !== 1 || typeof acuse.ok !== "boolean") return negativa("acuse-ilegible");
  return acuse.ok ? { ok: true, acuse } : negativa("puerta-rechazo", { acuse });
}

export async function aplicar(entrada, { token } = {}, ejecutar = correr) {
  const plan = simular(entrada);
  if (!plan.ok) return plan;
  if (token !== plan.token) return negativa("simulacion-caducada");
  const r = acuseDeHijo(await ejecutar(plan.argv, { esperaMs: ESPERA_PROPUESTA_MS, entrada: plan.stdin }));
  if (!r.ok) return r;
  const l = leerUna({ bitacora: entrada.bitacora, id: entrada.id, ahora: entrada.ahora });
  if (!l.ok || l.propuesta.huella !== plan.propuesta.huella) return negativa("simulacion-caducada");
  l.disco.reescribir(conEstado(l.propuesta, "aplicada", { en: marcaDeTiempo(entrada.ahora ?? new Date()), clave: l.clave }));
  return { ok: true, acuse: r.acuse };
}

export const propuestasAsesor = Object.freeze({ ver, simular, aplicar });
