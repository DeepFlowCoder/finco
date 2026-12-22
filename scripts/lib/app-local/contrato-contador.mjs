// «Paquete para tu contador» (FC-Entry 099): the route and the validator of its page. It lives apart because
// `contrato.mjs` cannot grow; like the other parts of the contract, it imports nothing.

/** Only the Mac: the page reads the whole year of one person, and its save link works only in the finco window. */
export const RUTAS_CONTADOR = Object.freeze({ registroContador: "/registro/contador" });

/** Why the page offers nothing to save, when it does not. */
export const MOTIVOS_CONTADOR = Object.freeze(["sin-libro", "sin-categorias", "sin-personas", "sin-movimientos", "anio-desconocido", "persona-desconocida", "sin-cuentas"]);

const conteo = (x) => Number.isSafeInteger(x) && x >= 0;
const texto = (x) => typeof x === "string" && x.length > 0;

/** The page's state: the people and years offered, the choice, and the counts of what the package would carry. */
export function erroresDeContador(estado) {
  if (estado?.pagina !== "contador") return [];
  const c = estado.contador;
  if (!c || typeof c !== "object") return ["contador:sin-forma"];
  const e = [];
  if (c.motivo !== null && !MOTIVOS_CONTADOR.includes(c.motivo)) e.push("contador:motivo");
  if (!Array.isArray(c.personas) || !c.personas.every(texto)) e.push("contador:personas");
  if (!Array.isArray(c.anios) || !c.anios.every((a) => /^\d{4}$/.test(a))) e.push("contador:anios");
  if (c.anio !== null && !(Array.isArray(c.anios) && c.anios.includes(c.anio))) e.push("contador:anio");
  if (c.persona !== null && !(Array.isArray(c.personas) && c.personas.includes(c.persona))) e.push("contador:persona");
  const r = c.resumen;
  if (r !== null) {
    const f = r?.fuera;
    if (!conteo(r?.movimientos) || !conteo(r?.cuentas)) e.push("contador:resumen");
    if (!f || !conteo(f.sinCategoria) || !conteo(f.efectivo) || ![f.sinTitular, f.deLosDos].every((x) => conteo(x?.cuentas) && conteo(x?.movimientos))) e.push("contador:fuera");
    if (!Array.isArray(r?.totales) || !r.totales.every((t) => texto(t?.seccion) && conteo(t?.n))) e.push("contador:totales");
  }
  // A save link needs a year, a person and a package that would hold at least one account of that person.
  if (c.motivo === null && (c.anio === null || c.persona === null || r === null || r.cuentas === 0)) e.push("contador:sin-motivo");
  return e;
}
