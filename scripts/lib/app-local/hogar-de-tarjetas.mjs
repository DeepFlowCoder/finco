// The household as «Tus tarjetas» says it: its name, its people and the role each has, and who is asking. IMPURE: it reads the
// household's own folder (`personas.json`, the same list the phone door judges) and writes the card journal beside it.
// It opens the ledger only to read, to know who holds each account.
import { leerPersonas } from "../hogar-disco.mjs";
import { dirDelHogar } from "../acciones/aparatos.mjs";
import { anotarHecha, leerHechas, quitarHecha } from "../tarjetas-hechas.mjs";
import { hoyLocal } from "../fecha-local.mjs";
import { abrirLedgerLectura, leerTarjetas, leerPrestamos, leerParticipantes, leerCuentas } from "../ledger.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";
import { mapaDeTitulares } from "./tarjetas.mjs";
import { nombreDelHogarEnLaMac } from "../hogares-mac.mjs";

/** Every installation holds ONE household; what people call it is the owner's name, because nothing else is recorded. */
const NOMBRE_SIN_PERSONAS = "Tu hogar";

/** The folder that holds `personas.json`, or null when this request has no household folder (a test, a bare dispatch). */
const carpetaDelHogar = (ctx) => (ctx.hogarDir || ctx.raiz ? dirDelHogar({ raiz: ctx.raiz, hogarDir: ctx.hogarDir }) : null);

/** `{legible, personas:[{nombre, rol, persona}]}`; an unreadable list says so instead of passing for an empty household. */
export function personasDelHogar(ctx) {
  const dir = carpetaDelHogar(ctx);
  if (!dir) return { legible: false, personas: [] };
  try { return { legible: true, personas: leerPersonas(dir).map((p) => ({ nombre: p.nombre, rol: p.rol, persona: p.persona })) }; } catch { return { legible: false, personas: [] }; }
}

export const nombreDelHogar = (personas) => { const t = personas.find((p) => p.persona === "titular"); return t ? `Hogar de ${t.nombre}` : NOMBRE_SIN_PERSONAS; };

/** The name this household's pages say, at the Mac and on the phone alike: the one on the Mac's list of households, or, before it is listed, «Hogar de <owner>». */
export const nombreEnEstaPuerta = (ctx, personas) => (ctx?.raiz ? nombreDelHogarEnLaMac(ctx.raiz) : null) ?? nombreDelHogar(personas);

/** The person behind this request: `titular:mac`, `hijo:d-3` → `titular` / `hijo` (any id the household lists). A request with no identity is the Mac's owner. */
export const personaDePeticion = (ctx) => /^([a-z][a-z0-9-]{0,31}):/.exec(ctx.quien ?? "")?.[1] ?? "titular";

/** The role of whoever asks, from the SAME list the door judges; a person missing from it reads only. */
export function rolDePeticion(ctx, { personas }) {
  const persona = personaDePeticion(ctx);
  if (persona === "titular") return "capitan";
  return personas.find((p) => p.persona === persona)?.rol ?? "lectura";
}

const ETIQUETA_DE_PERSONA = Object.freeze({ titular: "El titular", pareja: "Tu pareja" });

/** Records that the person who asked resolved a card, in the household's folder. False when there is nowhere to write it. */
export function anotarResuelta(ctx, { tipo, id, titulo, marca, regla }) {
  const dir = carpetaDelHogar(ctx);
  if (!dir) return false;
  const persona = personaDePeticion(ctx);
  const { personas } = personasDelHogar(ctx);
  const nombre = personas.find((p) => p.persona === persona)?.nombre ?? (Object.hasOwn(ETIQUETA_DE_PERSONA, persona) ? ETIQUETA_DE_PERSONA[persona] : undefined);
  const ahora = ctx.ahora instanceof Date ? ctx.ahora : new Date();
  return anotarHecha(dir, { tipo, id, titulo, quien: nombre, persona, en: ahora.toISOString().replace(/\.\d+Z$/, "Z"), dia: ctx.hoy ?? hoyLocal(), ...(marca !== undefined ? { marca } : {}), ...(regla !== undefined ? { regla } : {}) });
}

/** Takes a card's entry off «Hechas» when its answer was undone. */
export function retirarResuelta(ctx, { tipo, id }) {
  const dir = carpetaDelHogar(ctx);
  return dir ? quitarHecha(dir, { tipo, id }) : false;
}

export const hechasDelHogar = (ctx) => { const dir = carpetaDelHogar(ctx); return dir ? leerHechas(dir) : { ok: false }; };

/** The declared holder of each card and loan, or null when the ledger cannot be read: then every payment says it has no declared holder. */
export function titularesDe(rutaDb) {
  let db;
  try {
    db = abrirLedgerLectura(rutaDb);
    return mapaDeTitulares({ tarjetas: leerTarjetas(db), prestamos: leerPrestamos(db), participantes: leerParticipantes(db) });
  } catch { return null; } finally { db?.close(); }
}


/**
 * How each account is written on the ledger, by `entidad|etiqueta normalizada`: the coverage judge names an account by its
 * identity (lowercase), and a person reads the name they gave it. An unreadable ledger gives an empty map and the identity is said.
 */
export function nombresDeCuentas(rutaDb) {
  let db;
  try {
    db = abrirLedgerLectura(rutaDb);
    const m = new Map();
    for (const [entidad, filas] of [["tarjeta", leerTarjetas(db)], ["prestamo", leerPrestamos(db)], ["cuenta", leerCuentas(db)]]) {
      for (const f of filas ?? []) m.set(`${entidad}|${normalizarEtiqueta(f.etiqueta)}`, f.etiqueta);
    }
    return m;
  } catch { return new Map(); } finally { db?.close(); }
}
