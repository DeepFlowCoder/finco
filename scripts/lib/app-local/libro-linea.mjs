// app-local/libro-linea — what the shared book's message box reads in a line: «monto qué [quién pagó]». PURE, no model.
//
// A line that starts with an amount is an expense among the book's people; its last words name who paid when they name ONE
// person of the book or its common fund (the whole name, or a first name nobody else has), and otherwise the person writing
// paid. Anything else is not an expense, and the box sends it nowhere: this household has no CFO.
//
// Both functions are served to the browser as source text (`tarjetas-cliente.mjs`), so the line the person reads under the
// box before sending is the reading the server saves. That is why neither closes over anything: every helper is declared
// inside, and the money formatter arrives as a parameter.
import { pesos } from "../pesos.mjs";

/**
 * `personas` = `[{id, nombre, peso}]`, the book's active people (never the common fund); `yo` = the writer's own book person, or
 * null; `fondo` = `{id, nombre}` of the book's common fund, which can have paid but owes no share, or null. Returns `{tipo}`:
 * «vacio», «nada», «largo», «sin-quien», «ambiguo» (with the `nombre` typed) or «gasto» with `centavos`, `concepto` and `pagador_id`.
 */
export function leerLineaDelLibro(texto, personas, yo, fondo = null) {
  const normal = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const crudo = String(texto ?? "").trim();
  if (!crudo) return { tipo: "vacio" };
  const m = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s+(\S.*)$/.exec(crudo);
  if (!m) return { tipo: "nada" };
  const centavos = Number(m[1].replace(/,/g, "")) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
  if (!Number.isSafeInteger(centavos) || centavos < 1) return { tipo: "nada" };
  const palabras = m[3].split(/\s+/);
  const quienes = fondo ? [...personas, fondo] : personas;
  let pagador = null;
  // At least one word stays as what it was; a name of up to four words is looked for, the longest first.
  for (let n = Math.min(palabras.length - 1, 4); n >= 1 && pagador === null; n--) {
    const dicho = palabras.slice(-n).join(" "), cola = normal(dicho);
    const completos = quienes.filter((p) => normal(p.nombre) === cola);
    const hallados = completos.length || n > 1 ? completos : quienes.filter((p) => normal(p.nombre).split(" ")[0] === cola);
    if (hallados.length > 1) return { tipo: "ambiguo", nombre: dicho };
    if (hallados.length === 1) { pagador = hallados[0].id; palabras.splice(-n); }
  }
  const que = palabras.join(" ");
  if (que.length > 120) return { tipo: "largo" };
  if (pagador === null && yo === null) return { tipo: "sin-quien" };
  return { tipo: "gasto", centavos, concepto: que.charAt(0).toUpperCase() + que.slice(1), pagador_id: pagador ?? yo };
}

/**
 * The line under the box for what `leerLineaDelLibro` read: where the expense goes, who paid and how it is split among
 * `personas` (the same people the box sends as the split), before anything is saved. `pesos` is the project's formatter.
 */
export function destinoDelLibro(l, { hogar, personas, conRecibo, fondo = null }, pesos) {
  if (l.tipo === "vacio") return "Escribe monto, qué fue y, si no pagaste tú, quién pagó.";
  if (l.tipo === "nada") return "No lo reconozco como gasto: escribe monto y qué fue.";
  if (l.tipo === "largo") return "Qué fue cabe en 120 letras: escríbelo más corto.";
  if (l.tipo === "ambiguo") return `Hay más de una persona que se llama «${l.nombre}»: escribe su nombre completo.`;
  if (l.tipo === "sin-quien") return "No estás en el libro de este hogar: termina con el nombre de quien pagó.";
  const n = personas.length;
  const pago = personas.find((p) => p.id === l.pagador_id);
  const delFondo = fondo !== null && l.pagador_id === fondo.id;
  const iguales = personas.every((p) => p.peso === personas[0].peso);
  // The fund owes no share, so the cents left over go to the person with the lowest id, as the book splits them.
  const sobran = delFondo && n ? personas.reduce((a, p) => (p.id < a.id ? p : a)).nombre : "quien pagó";
  const reparto = n === 1 ? `le toca todo a ${personas[0].nombre}`
    : !iguales ? `entre los ${n} según su peso`
      : l.centavos % n === 0 ? `${pesos(l.centavos / n, { formato: "pago" })} a cada uno`
        : `entre los ${n}; los centavos que sobran, a ${sobran}`;
  return `Gasto compartido en ${hogar} · pagó ${delFondo ? "el fondo común" : pago ? pago.nombre : "alguien que ya no está"} · ${reparto}${conRecibo ? " · con recibo" : ""}`;
}

/** Whole cents of an amount typed alone («500», «1,250.50», «$80»), as the box reads one; null when it is not one. */
export function centavosDeMonto(texto) {
  const m = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(String(texto ?? "").trim());
  const centavos = m ? Number(m[1].replace(/,/g, "")) * 100 + Number((m[2] ?? "0").padEnd(2, "0")) : 0;
  return Number.isSafeInteger(centavos) && centavos >= 1 ? centavos : null;
}

/** `destinoDelLibro` with the server's own money formatter, for a line the server answers itself. */
export const destinoEnElServidor = (linea, datos) => destinoDelLibro(linea, datos, pesos);
