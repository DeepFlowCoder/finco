import { RUTAS, LISTA_DE_LA_BANDEJA } from "../contrato.mjs";
import { leerTablero } from "../insumos.mjs";
import { propuestas } from "../../acciones/propuestas.mjs";
import { tableroCompleto, cabezaDelTablero } from "../../tablero-hogar-pantalla.mjs";
import { registro } from "../../acciones/registro.mjs";
import { nivel as actoNivel } from "../../acciones/nivel.mjs";
import { textoDeNivel } from "../pantallas/tablero.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";
import { rutasDePagos } from "./pagos.mjs";

/** El enlace de un nivel del selector: un FILTRO en la URL (no escribe la declaración). */
export const hrefNivel = (nombre) => `${RUTAS.tablero}?nivel=${encodeURIComponent(nombre)}`;

/**
 * El tablero dibujado al nivel que se MIRA, con lo que traiga de fijar el nivel (su simulación, su
 * acuse o sus huecos). Lo lee su armado único (sólo lectura), entero y con sus montos (la cookie de
 * esta app es el permiso, D2).
 */
function dibujarTablero(ctx, hoy, { mira = null, simulacion = null, acuse = null, huecos = [] } = {}, codigo = 200) {
  const r = leerTablero(ctx.rutas, { hoy, nivel: mira, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora });
  if (!r.ok) return rechazo("No se pudo dibujar el tablero", [hueco("tablero-ilegible", r.motivo)], 500);
  const t = r.tablero;
  // I10: la clave viaja por POST, desde la MISMA foto de I1 que dio el conteo.
  // Sin un pendiente conocido se abre la lista, nunca se inventa un expediente.
  const pendienteEn = (predicado) => {
    const p = r.pendientes?.lista.find(predicado);
    return p ? { ruta: RUTAS.registro, pendiente: p.clave } : RUTAS.registro;
  };
  const camposEn = pendienteEn((p) => p.clase === "dato" && ["dato-por-confirmar", "diferencia-de-fuentes"].includes(p.causa));
  const estadosEn = r.estado_por_bajar ? { ruta: RUTAS.registro, pendiente: r.estado_por_bajar.clave } : RUTAS.registro;
  const cuerpo = tableroCompleto(t, {
    hrefNivel, fijarEn: RUTAS.nivelSimular, montos: true, fichaEn: RUTAS.registro, registroEn: RUTAS.registro,
    enlaces: { pendientes: pendienteEn(() => true), campos: camposEn, propuestas: RUTAS.asesorPropuestas, diferido: `${RUTAS.registro}#pap-diferido`, estados: estadosEn },
    // «La cuenta, paso a paso» (recibo 0390): a dónde lleva cada operando de un plegable.
    vinculos: { gasto: RUTAS.gasto, ficha: RUTAS.registroFicha, bandeja: LISTA_DE_LA_BANDEJA, registro: RUTAS.registro, presupuesto: RUTAS.presupuesto },
  });
  // La cabeza del diseño (recibo 0357): ceja y título; el selector de nivel va en el cuerpo, bajo «Hoy».
  const { ceja } = cabezaDelTablero(t);
  return dibujar(base("tablero", { cuerpo, ceja, acuse, huecos, nivel: simulacion, nivelMirado: t.nivel.elegido, remoto: ctx.via === "hogar" }), codigo);
}

/** `/tablero`: `?nivel=` sólo ELIGE qué nivel se mira. */
function verTablero(_insumos, { consulta, ctx, hoy }) {
  return dibujarTablero(ctx, hoy, { mira: typeof consulta.nivel === "string" ? consulta.nivel : null });
}

// ── D-9 · FIJAR EL NIVEL DESDE EL TABLERO (recibo 0315) ──────────────────────────────────────────
//
// El MISMO acto (`acciones/nivel.mjs`) y la MISMA puerta de escritura que `sh ops/presupuesto.sh
// declarar` (el CLI hijo `set-declaracion --clase nivel-de-ajuste`, el % por STDIN). Simular no
// escribe; guardar vuelve a leer TODO, vuelve a simular el MISMO nivel y compara el token.

/** La simulación como la dibuja el tablero: el plan, o cada error con su glosa (la del acto). */
function simulacionDeNivel(plan) {
  if (!plan.ok) return { ok: false, huecos: [hueco(plan.motivo, plan.detalle ?? null)], errores: plan.glosas?.length ? plan.glosas : [glosa(plan.motivo)] };
  return { ok: true, token: plan.token, nivel: plan.nivel, pct: plan.declaracion.pct, desde: plan.declaracion.mes, antes: plan.antes, despues: plan.despues };
}

function leerNivel(ctx, hoy) {
  const est = actoNivel.leer(rutasDePagos(ctx), { hoy });
  return est.ok ? { est } : { negativa: rechazo("No se pudo dibujar el tablero", [hueco("tablero-ilegible", est.detalle ?? est.motivo)], 500) };
}

function simularNivel(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.nivel) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerNivel(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoNivel.simular(r.est, { nivel: cuerpo.nivel });
  return dibujarTablero(ctx, hoy, { mira: cuerpo.nivel, simulacion: simulacionDeNivel(plan) }, plan.ok ? 200 : codigoDe(plan.motivo));
}

/** GUARDAR: re-simula sobre lo que hay HOY, compara el token y escribe por el hijo. */
async function guardarNivel(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token || !cuerpo.nivel) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerNivel(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoNivel.simular(r.est, { nivel: cuerpo.nivel });
  if (!plan.ok) return dibujarTablero(ctx, hoy, { mira: cuerpo.nivel, simulacion: simulacionDeNivel(plan) }, 409);
  const acuse = await actoNivel.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) {
    const c = codigoDe(acuse.motivo);
    return dibujarTablero(ctx, hoy, { mira: cuerpo.nivel, huecos: [hueco(acuse.motivo, acuse.codigo != null ? `código ${acuse.codigo}` : null)] }, c === 200 ? 409 : c);
  }
  // Guardado: el tablero se relee del disco, ya al nivel fijado (sin `?nivel=`: rige el declarado).
  return dibujarTablero(ctx, hoy, { acuse: textoDeNivel(acuse) });
}

// ── P6 · «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho-4) ──────────────────────────────────────────────
//
// El MISMO acto que la terminal (`acciones/pagos-hechos.mjs`) y la MISMA puerta de escritura (el CLI
// hijo). Simular no escribe; guardar vuelve a leer TODO, vuelve a simular el MISMO pedido y compara
// el token que trajo el formulario: si el ledger cambió en el medio, 409 `simulacion-caducada` y
// nada escrito. Guardar es ASÍNCRONO (el hijo corre con su techo, sin bloquear el receptor).

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_TABLERO = Object.freeze({
  [`GET ${RUTAS.tablero}`]: verTablero,
  [`POST ${RUTAS.nivelSimular}`]: simularNivel,
  [`POST ${RUTAS.nivelGuardar}`]: guardarNivel,
});
