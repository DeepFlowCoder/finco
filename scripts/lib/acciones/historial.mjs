// A2: sólo lee el registro de A1. Esta acción no abre el libro (la ruta pide los nombres a `acciones/nombres.mjs`, FC-Entry 075) ni escribe un registro de su propia lectura.
import { readFileSync } from "node:fs";
import { retainedPath } from "../volumen-estado.mjs";
import { RUTA_REGISTRO } from "../escritura-real.mjs";
import { componerHistorial } from "../historial-cambios.mjs";

function ver({ ruta = RUTA_REGISTRO, pagina = "1" } = {}) {
  const pedido = componerHistorial("", pagina);
  if (!pedido.ok) return pedido;
  let texto;
  try { texto = readFileSync(retainedPath(ruta), "utf8"); }
  catch (e) {
    return e.code === "ENOENT" ? { ...pedido, estado: "ausente" }
      : { ok: false, motivo: "historial-ilegible" };
  }
  return { ...componerHistorial(texto, pagina), estado: "disponible" };
}

export const historial = Object.freeze({ ver });
