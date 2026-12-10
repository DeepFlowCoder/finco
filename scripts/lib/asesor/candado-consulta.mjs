// El candado de archivo de las consultas al CFO (`SPEC-finanzas§asesor-A4`, FC-Entry 080): la junta de los
// lunes y una consulta de «Tu semana» pueden salir de procesos distintos, y dos servidores del asesor sobre la
// misma bitácora podrían pasarse del tope por uno. `enCurso` de `consulta-cfo.mjs` sólo cubre UN proceso.
//
// Un archivo `consulta.lock` junto a la bitácora, creado con O_EXCL, que dice el pid y la hora. Lo de un
// proceso muerto o pasado de SU vencimiento no bloquea: el candado lleva el vencimiento de quien lo tomó, porque
// la junta vive más que una consulta de «Tu semana» y quien llega no puede juzgarlo con su propia vida. HUECOS DECLARADOS: dos procesos que recojan
// a la vez el mismo candado huérfano pueden pasar los dos, y Claude Desktop está fuera del candado; con dos
// servidores vivos sobre la bitácora el mes puede pasarse por uno (§asesor-A4). El tope de corrida sólo acota
// lo que gasta UNA junta; no cubre esa carrera.

import { closeSync, constants, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { join } from "node:path";
import { permisoDeLibro } from "../confinamiento.mjs";

export const ARCHIVO_DEL_CANDADO = "consulta.lock";
const { O_WRONLY, O_RDONLY, O_CREAT, O_EXCL, O_NOFOLLOW } = constants;

function vivo(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

function leer(ruta) {
  try {
    const fd = openSync(ruta, O_RDONLY | O_NOFOLLOW);
    try { return readFileSync(fd, "utf8"); } finally { closeSync(fd); }
  } catch { return null; }
}

function ocupado(texto, ahora) {
  const m = /^(\d+) (\d+) (\d+)$/.exec(texto ?? "");
  if (!m) return false;
  return vivo(Number(m[1])) && ahora < Number(m[3]);
}

/**
 * @returns {{ok:true, soltar:()=>void}|{ok:false, motivo:"consulta-en-curso"|"bitacora-ilegible"}}
 * `vidaMaxMs`: lo que dura a lo más la consulta de quien toma; el candado vence a ese plazo y, pasado, se toma por huérfano.
 */
export function tomarCandado(dir, { vidaMaxMs, ahora = Date.now(), pid = process.pid } = {}) {
  const p = permisoDeLibro(dir);
  if (!p.ok) return { ok: false, motivo: "bitacora-ilegible" };
  const ruta = join(p.resuelta, ARCHIVO_DEL_CANDADO);
  const mio = `${pid} ${ahora} ${ahora + vidaMaxMs}`;
  try { mkdirSync(p.resuelta, { recursive: true, mode: 0o700 }); } catch { return { ok: false, motivo: "bitacora-ilegible" }; }
  for (let intento = 0; intento < 2; intento++) {
    try {
      const fd = openSync(ruta, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600);
      try { writeSync(fd, mio); } finally { closeSync(fd); }
      return { ok: true, soltar() { if (leer(ruta) === mio) { try { unlinkSync(ruta); } catch { /* ya no está */ } } } };
    } catch (e) {
      if (e.code !== "EEXIST") return { ok: false, motivo: "bitacora-ilegible" };
      const hay = leer(ruta);
      if (ocupado(hay, ahora)) return { ok: false, motivo: "consulta-en-curso" };
      if (leer(ruta) === hay) { try { unlinkSync(ruta); } catch { /* otro lo quitó */ } }
    }
  }
  return { ok: false, motivo: "consulta-en-curso" };
}
