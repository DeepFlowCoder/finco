// The version offer that Novedades reads: what the last check of the release source said, saved in
// data/version-oferta.json. Writing it and reading it back are here; producing it is the package
// engine's job (actualizar-paquete.mjs `ofertas`), which asks GitHub only when the person presses
// «Buscar versión nueva». Nothing here opens a connection or changes the installed version.
import { readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { notasParaPersonas } from "./novedades.mjs";
import { leerEstadoVersion } from "./version-registro.mjs";
import { archivoSeguro, escribirVerificado } from "./version-restaurar.mjs";

export const ARCHIVO_OFERTA = "version-oferta.json";
export const ESTADOS_OFERTA = Object.freeze(["lista", "al-dia", "fuente-no-local", "sin-fuente", "no-leida", "sin-registro", "a-medias", "sin-consultar"]);
const RE_SHA = /^[a-f0-9]{40}$/;
const RE_VERSION = /^v\d+\.\d+(?:\.\d+)?$/;
const MAX_NOTAS = 64 * 1024;

/** Deja la oferta en `data/`: archivo entero y atómico, sin seguir enlaces. */
export function guardarOferta(datos, oferta) {
  const dir = join(datos, "data");
  if (!archivoSeguro(dir, "")) return false;
  archivoSeguro(dir, ARCHIVO_OFERTA);
  const temporal = join(dir, `.oferta-${randomUUID()}`);
  try {
    escribirVerificado(temporal, `${JSON.stringify(oferta, null, 2)}\n`);
    renameSync(temporal, join(dir, ARCHIVO_OFERTA));
  } finally { rmSync(temporal, { force: true }); }
  return true;
}

/**
 * Lo que «Novedades» puede creerle al archivo. `null` si falta, está mal formado o ya no corresponde al
 * registro (cambió la versión instalada por otro camino): una oferta vieja no se muestra.
 */
export function leerOferta(datos) {
  let o;
  try {
    const s = archivoSeguro(join(datos, "data"), ARCHIVO_OFERTA);
    if (!s || !s.isFile() || s.size > 2 * MAX_NOTAS) return null;
    o = JSON.parse(readFileSync(join(datos, "data", ARCHIVO_OFERTA), "utf8"));
  } catch { return null; }
  let registro;
  try { registro = leerEstadoVersion(join(datos, "data")); } catch { return null; }
  if (!registro || o?.formato !== 1 || !ESTADOS_OFERTA.includes(o.estado) || typeof o.puede_volver !== "boolean"
    || !Number.isFinite(Date.parse(o.leida_en)) || !Array.isArray(o.omitidas)
    || o.actual?.commit !== registro.actual.commit || o.actual?.version !== registro.actual.version) return null;
  const omitidas = o.omitidas.filter((x) => RE_VERSION.test(x?.version) && typeof x.motivo === "string").map((x) => ({ version: x.version, motivo: x.motivo }));
  const salida = { estado: o.estado, leida_en: o.leida_en, puede_volver: registro.anterior !== null, omitidas };
  // An offer of the retired git engine (no `modo: "paquete"`) is never shown: the page would draw actions no engine runs.
  if (o.modo !== "paquete") return null;
  // While an install or go-back is pending, the record decides: the offer reads «a medias», whatever it saved.
  if (registro.fase !== "instalada") return { ...salida, estado: "a-medias", omitidas: [] };
  if (o.estado === "a-medias") return null;
  if (o.estado !== "lista") return salida;
  try {
    if (!RE_VERSION.test(o.version) || !RE_SHA.test(o.commit)) return null;
    const notas = notasParaPersonas(o.notas);
    if (notas.version !== o.version) return null;
    return { ...salida, version: o.version, notas };
  } catch { return null; }
}
