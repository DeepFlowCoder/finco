// nombre-de-persona-disco — LEE los nombres que las personas escribieron al registrarse (FIC-149). IMPURO: es la frontera.
//
// Primero la lista de la puerta del teléfono (`ops/hogar.sh persona`, `data/hogar/personas.json`), si no la etiqueta
// de su alta en el libro (el primer participante es `titular`, el segundo `pareja`, como en `tablero-modelo`).
// Las vistas puras (`tablero.mjs`, `pantallas/*`) no importan esto: reciben la lista ya leída (`nombre-de-persona.mjs`).

import { retainedPath } from "./volumen-estado.mjs";
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validarPersonas } from "./personas-hogar.mjs";
import { nombreDePersona } from "./nombre-de-persona.mjs";
import { abrirLedgerLectura, leerParticipantes } from "./ledger.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const PERSONAS_POR_POSICION = ["titular", "pareja"];
const marca = (ruta) => { try { const e = statSync(ruta); return `${e.mtimeMs}:${e.size}`; } catch { return "-"; } };
let memo = null;

/**
 * Las personas con nombre: la lista de la puerta del teléfono (`FC_HOGAR_DIR`, la misma carpeta de `ops/hogar.sh`)
 * y, para quien ahí no esté, la etiqueta de su alta en el libro `db` (`FC_DB` si no se dice). Ausente o ilegible ⇒ `[]`.
 * Se relee sólo si cambió alguno de los dos archivos: una pantalla pide el nombre varias veces.
 */
export function personasDelHogar(dir = process.env.FC_HOGAR_DIR ?? join(RAIZ, "data", "hogar"), db = process.env.FC_DB ?? rutaHogar(join("data", "base_datos", "ledger.sqlite"), RAIZ)) {
  const archivo = retainedPath(join(dir, "personas.json"));
  const llave = `${archivo}|${db}|${marca(archivo)}|${marca(db)}`;
  if (memo?.llave === llave) return memo.personas;
  const personas = [];
  try {
    const lista = JSON.parse(readFileSync(archivo, "utf8"));
    if (!validarPersonas(lista).length) personas.push(...lista);
  } catch { /* sin lista: sólo el libro */ }
  try {
    const lec = abrirLedgerLectura(db);
    try {
      leerParticipantes(lec).slice(0, PERSONAS_POR_POSICION.length).forEach((p, i) => {
        const persona = PERSONAS_POR_POSICION[i];
        if (!personas.some((x) => x.persona === persona) && typeof p.nombre === "string" && p.nombre.trim()) personas.push({ persona, nombre: p.nombre });
      });
    } finally { lec.close(); }
  } catch { /* sin libro legible: el neutro */ }
  memo = { llave, personas };
  return personas;
}

/** El nombre de una persona leyendo la lista del hogar y el libro `db` que la frontera tiene en la mano (sin él, el de esta copia). */
export const nombreDePersonaEnDisco = (persona, db) => nombreDePersona(persona, personasDelHogar(undefined, db));
