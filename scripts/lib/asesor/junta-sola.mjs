// The scheduled meeting uses the same launcher as «Tu CFO», with a per-run cap (FC-Entry 080).

import { hoyLocal } from "../fecha-local.mjs";
import { decidirSalida, TOPE_SOBRES_POR_MES } from "./bitacora.mjs";
import { DIR_BITACORA_DEFAULT, leerBitacora, leerClave } from "./bitacora-disco.mjs";
import { consultarAlCFO, JUNTA_COMPLETA, TIEMPO_MAX_MS } from "./consulta-cfo.mjs";
import { guardarJunta, registroDeJunta } from "./junta-guardada.mjs";
import { META_SOBRES_DE_LA_JUNTA } from "./junta.mjs";
import { huellaDelMapa, mapaDelLibro } from "./nombres-en-pantalla.mjs";

// Background scheduling can delay the first lookup beyond the interactive chat timeout.
export const TIEMPO_DE_LA_JUNTA_MS = 3 * TIEMPO_MAX_MS;

/**
 * @returns {Promise<{ok:boolean, motivo?:string, registro:object}>} lo guardado: la junta o el motivo por el que no salió.
 * Una junta que no sale también se guarda: «Tu semana» dice por qué no hay junta esta semana. `junta.json` va
 * SIEMPRE junto a la bitácora que se lee, para que una bitácora de descarte nunca escriba en el `data/asesor` real.
 */
export async function correrJuntaSola({ db, bitacora = DIR_BITACORA_DEFAULT, hoy = hoyLocal(), ahora = new Date(), tiempoMs = TIEMPO_DE_LA_JUNTA_MS }) {
  // El mapa de seudónimos de hoy, en huella, para que «Tu semana» sólo ponga nombres si siguen siendo los mismos.
  const huellaDeLosNombres = () => {
    try { const mapa = mapaDelLibro({ db, hoy }), clave = leerClave({ dir: bitacora }); return mapa && clave ? huellaDelMapa(mapa, clave) : null; } catch { return null; }
  };
  const registrar = (resultado) => {
    const registro = registroDeJunta({ fecha: hoy, resultado, mapa: resultado.ok ? huellaDeLosNombres() : null });
    guardarJunta(bitacora, registro);
    return { ok: registro.ok, ...(registro.ok ? {} : { motivo: registro.motivo }), registro };
  };
  // Menos de una junta de sobres libres: ni se lanza `claude`; cada llamada que sobrara toparía a media junta.
  const b = leerBitacora({ dir: bitacora });
  if (b.existe && !b.ok) return registrar({ ok: false, motivo: "bitacora-ilegible" });
  const gastados = decidirSalida(b.existe ? b.lineas : [], ahora).n_mes;
  if (TOPE_SOBRES_POR_MES - gastados < META_SOBRES_DE_LA_JUNTA) return registrar({ ok: false, motivo: "sin-sobres-libres" });
  return registrar(await consultarAlCFO({ junta: JUNTA_COMPLETA, db, bitacora, hoy, ahora, tiempoMs }));
}
