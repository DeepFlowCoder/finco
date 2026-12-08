// acciones/ingreso — AGREGAR EL INGRESO desde la app (FIC-17 pieza 2). Antes sólo existía en la
// terminal (`ops/perfil.sh ingreso`); este acto usa la MISMA puerta: simula con `juzgarSet` (el juicio
// puro que la CLI corre antes de escribir) y escribe llamando a `set-ingreso` de
// `onboarding-mantenimiento.mjs`, que re-juzga contra el libro (fila previa, referencias) y se niega
// antes de tocar el disco. Simular no escribe; aplicar exige el token de lo simulado.
import { createHash } from "node:crypto";
import { CAMPOS_INGRESO } from "../perfil-laboral.mjs";
import { juzgarSet } from "../juzgar-set.mjs";
import { correr } from "../verificar-receptor.mjs";
import { estable, negativa } from "./comun.mjs";
import { leer, CLI_MANTENIMIENTO, ESPERA_REGISTRO_MS, glosaDeRegistro } from "./registro.mjs";

/** Las banderas del ingreso: salen de la tabla única del lado del ingreso, como en la CLI. */
export const BANDERAS_DE_INGRESO = Object.freeze(Object.values(CAMPOS_INGRESO).map((d) => d.bandera));
/** La fuente del papel que confirma el ingreso (vacía = sin verificar), como en la terminal. */
export const FUENTES_DE_INGRESO = Object.freeze(["recibo-nomina", "carta-oferta", "declarado"]);

const sha = (t) => createHash("sha256").update(t).digest("hex");

/** Lo tecleado, limpio: sólo banderas conocidas, texto recortado, vacío = «no lo declaro». */
export function pedidoDeIngreso(crudo = {}) {
  const valores = {};
  for (const b of BANDERAS_DE_INGRESO) {
    const v = typeof crudo[b] === "string" ? crudo[b].trim() : "";
    if (v !== "") valores[b] = v;
  }
  const fuente = typeof crudo.fuente === "string" && crudo.fuente.trim() !== "" ? crudo.fuente.trim() : null;
  return { etiqueta: typeof crudo.etiqueta === "string" ? crudo.etiqueta.trim() : "", valores, fuente };
}

export { leer };

/** SIMULAR: el juicio de la CLI sobre lo tecleado. No escribe. */
export function simular(est, crudo) {
  const pedido = pedidoDeIngreso(crudo);
  const errores = [];
  if (pedido.etiqueta === "") errores.push("etiqueta-requerida");
  if (pedido.fuente && !FUENTES_DE_INGRESO.includes(pedido.fuente)) errores.push("fuente-fuera-de-campo");
  if (!Object.keys(pedido.valores).length) errores.push("sin-cambios");
  if (!errores.length) {
    const a = { etiqueta: pedido.etiqueta, ...pedido.valores, ...(pedido.fuente ? { fuente: pedido.fuente } : {}) };
    // La fila previa del ingreso la relee la CLI al escribir y es ella la que se niega si no cuadra.
    const j = juzgarSet("ingreso", BANDERAS_DE_INGRESO, a, { previa: {}, ingresos: [] });
    if (!j.ok) errores.push(...j.errores);
  }
  if (errores.length) return negativa("ingreso-rechazado", { errores: [...new Set(errores)].map((cat) => ({ cat, glosa: glosaDeRegistro(cat) })) });
  const args = ["set-ingreso", "--etiqueta", pedido.etiqueta,
    ...Object.entries(pedido.valores).flatMap(([b, v]) => [`--${b}`, v]), ...(pedido.fuente ? ["--fuente", pedido.fuente] : [])];
  return { ok: true, accion: "ingreso", rutas: est.rutas, pedido, args, token: sha(estable({ accion: "ingreso", pedido, base: est.huella })) };
}

/** APLICAR: con el token de lo simulado, por la CLI. Si la CLI se niega, nada se escribió. */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || plan.accion !== "ingreso" || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const r = await ejecutar([CLI_MANTENIMIENTO, ...plan.args, "--db", plan.rutas.db, "--store", plan.rutas.store], { esperaMs: ESPERA_REGISTRO_MS });
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  return r?.codigo === 0 ? { ok: true } : negativa("ingreso-rechazado-por-la-puerta", { codigo: r?.codigo ?? null });
}

export const ingreso = Object.freeze({ leer, simular, aplicar });
