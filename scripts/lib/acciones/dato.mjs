// acciones/dato — contestar UN dato entre dos fuentes desde la ficha (I5, recibo 0400; tarjeta y
// cuenta desde I6, recibo 0401;
// SPEC-onboarding§dato-documento-usuario C06, D1 = a; D2 = a).
//
// UN ACTO = `{simular, aplicar}` sobre el MISMO estado que `registro.leer` (las observaciones, las
// resoluciones y las solicitudes se leen en esa apertura y entran a su huella):
//   · usar-documento      la diferencia se resuelve con el papel (su valor pasa a ser el dato).
//   · mantener-respuesta  tu respuesta sigue, en revisión y sin ✓ (no oculta la diferencia).
//   · solicitar           «búscalo en un documento»: la pregunta espera un papel. Pedir no lee
//                         nada ni promete un lector: el PDF se lee en la Mac (H8).
// El acto NO decide: compara. Nombra la observación que la ficha mostró; si el dato ya no está en
// esa diferencia, `resolucion-caducada` y nada se escribe. Escribe por el CLI hijo de siempre
// (`onboarding-mantenimiento resolver-dato|solicitar-dato --json`), que vuelve a juzgar.

import { createHash } from "node:crypto";
import { datoDeFicha, CLI_MANTENIMIENTO, ESPERA_REGISTRO_MS, acuseDelSet, ENTIDADES_DE_REGISTRO } from "./registro.mjs";
import { esCampoMigrado } from "../dato-resolucion.mjs";
import { campoDeBandera } from "../perfil-laboral.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";
import { correr } from "../verificar-receptor.mjs";
import { estable, negativa } from "./comun.mjs";

export const ACTOS_DE_DATO = Object.freeze(["usar-documento", "mantener-respuesta", "solicitar"]);
const sha = (t) => createHash("sha256").update(t).digest("hex");

/**
 * SIMULAR: `pedido` = {entidad, etiqueta, bandera, acto, observacion}. Devuelve el antes → después del
 * dato (estado cerrado y valor de la columna) y los argumentos del hijo, con su token.
 */
export function simular(est, pedido = {}) {
  const entidad = pedido.entidad;
  const campo = campoDeBandera(String(pedido.bandera ?? ""));
  if (!ACTOS_DE_DATO.includes(pedido.acto)) return negativa("acto-invalido");
  if (!ENTIDADES_DE_REGISTRO.includes(entidad) || !esCampoMigrado(entidad, campo)) return negativa("dato-no-resoluble");
  const fila = (est.filas?.activas?.[entidad] ?? []).find((f) => normalizarEtiqueta(f.etiqueta) === normalizarEtiqueta(pedido.etiqueta ?? ""));
  if (!fila) return negativa("ficha-no-esta");
  const d = datoDeFicha(est, entidad, fila.etiqueta, campo);
  let args;
  let despues;
  if (pedido.acto === "solicitar") {
    if (d.solicitud) return negativa("solicitud-ya-pedida");
    args = ["solicitar-dato", "--entidad", entidad, "--etiqueta", fila.etiqueta, "--campo", campo];
    despues = { estado: d.estado, valor: d.seleccion?.valor ?? null, espera: true };
  } else {
    if (d.estado !== "diferencia") return negativa("resolucion-caducada");
    const elegida = pedido.acto === "usar-documento" ? d.contra : d.seleccion;
    if (!elegida || String(elegida.id) !== String(pedido.observacion)) return negativa("resolucion-caducada");
    args = ["resolver-dato", "--entidad", entidad, "--etiqueta", fila.etiqueta, "--campo", campo, "--acto", pedido.acto, "--observacion", String(elegida.id)];
    despues = pedido.acto === "usar-documento" ? { estado: "documento", valor: elegida.valor, espera: false } : { estado: "en-revision", valor: d.seleccion.valor, espera: false };
  }
  const firma = { accion: "dato", args, base: est.huella };
  return {
    ok: true, accion: "dato", acto: pedido.acto, rutas: est.rutas, entidad, etiqueta: fila.etiqueta, campo, bandera: pedido.bandera,
    observacion: pedido.observacion ?? null, dato: d, antes: { estado: d.estado, valor: d.seleccion?.valor ?? null }, despues,
    args, token: sha(estable(firma)),
  };
}

/** APLICAR: con el token de lo simulado y por el CLI hijo (el que escribe y re-proyecta). */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || plan.accion !== "dato" || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const par = plan.acto === "solicitar" ? ["--db", plan.rutas.db] : ["--db", plan.rutas.db, "--store", plan.rutas.store];
  return acuseDelSet(await ejecutar([CLI_MANTENIMIENTO, ...plan.args, "--json", ...par], { esperaMs: ESPERA_REGISTRO_MS }));
}

export const dato = Object.freeze({ simular, aplicar });
