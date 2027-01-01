// The shared book's message box as an HTTP body: one multipart form with the typed line (`texto`) and at most one receipt
// (`recibo`), or a card's «Adjuntar recibo» with the expense, its token and the card's place (`gasto`, `token`, `n`). PURE. It reads parts and sizes only: what the receipt is (a PDF, PNG or JPEG) is judged by the book
// (libro-disco.mjs) from its bytes, never from a file name or a declared type.
import { fronteraDe } from "./recepcion-pdf.mjs";
import { MAX_RECIBO_BYTES } from "./recibos-hogar.mjs";

/** The body cap of the box's route: one receipt plus the line and the parts' headers. The door keeps no byte past it. */
export const TOPE_DE_LA_CAJA = MAX_RECIBO_BYTES + 64 * 1024;
const LARGO_DEL_TEXTO = 1000;
const MAX_CABECERA = 8 * 1024;
// The forms have at most four fields and the browser may add a submit button's: more parts than this is not these forms.
const MAX_PARTES = 8;
// A card's small fields: ids, a token and the card's place. Longer values are not these fields, and the route refuses them.
const CAMPOS_CORTOS = Object.freeze(["gasto", "token", "n"]);
const LARGO_CORTO = 80;

const parametro = (disposicion, nombre) => {
  const m = new RegExp(`;\\s*${nombre}="([^"]*)"|;\\s*${nombre}=([^;\\s"]*)`, "i").exec(disposicion);
  return m ? (m[1] ?? m[2]) : null;
};

/**
 * `{ok:true, texto, recibo, campos}` (`recibo` is a Buffer or null; `campos` holds the card's small fields that came) or
 * `{ok:false, motivo}`: «caja-ilegible» for a body that is not this form or carries two receipts, «recibo-muy-grande» for a
 * receipt past `MAX_RECIBO_BYTES`.
 */
export function leerCaja(cuerpo, tipo) {
  const frontera = fronteraDe(tipo);
  if (!frontera || !Buffer.isBuffer(cuerpo)) return { ok: false, motivo: "caja-ilegible" };
  if (cuerpo.length > TOPE_DE_LA_CAJA) return { ok: false, motivo: "recibo-muy-grande" };
  const delim = Buffer.from(`--${frontera}`, "latin1"), siguiente = Buffer.from(`\r\n--${frontera}`, "latin1");
  let i = cuerpo.indexOf(delim);
  if (i < 0) return { ok: false, motivo: "caja-ilegible" };
  i += delim.length;
  let texto = "", recibo = null, partes = 0;
  const campos = {};
  for (;;) {
    const cola = cuerpo.subarray(i, i + 2).toString("latin1");
    if (cola === "--") break;
    if (cola !== "\r\n" || ++partes > MAX_PARTES) return { ok: false, motivo: "caja-ilegible" };
    i += 2;
    const finCabeza = cuerpo.indexOf("\r\n\r\n", i, "latin1");
    if (finCabeza < 0 || finCabeza - i > MAX_CABECERA) return { ok: false, motivo: "caja-ilegible" };
    const disposicion = cuerpo.subarray(i, finCabeza).toString("utf8").split("\r\n").find((l) => /^content-disposition\s*:\s*form-data\s*(;|$)/i.test(l));
    const finParte = cuerpo.indexOf(siguiente, finCabeza + 4);
    if (!disposicion || finParte < 0) return { ok: false, motivo: "caja-ilegible" };
    const datos = cuerpo.subarray(finCabeza + 4, finParte);
    i = finParte + siguiente.length;
    const nombre = parametro(disposicion, "name"), archivo = parametro(disposicion, "filename");
    if (nombre === "texto" && archivo === null) texto = datos.subarray(0, LARGO_DEL_TEXTO * 4).toString("utf8").replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, LARGO_DEL_TEXTO);
    if (CAMPOS_CORTOS.includes(nombre) && archivo === null) campos[nombre] = datos.length > LARGO_CORTO ? "" : datos.toString("latin1");
    if (nombre !== "recibo" || archivo === null) continue;
    // A file picker left empty sends a part with no name and no bytes: that is no receipt.
    if (archivo === "" && datos.length === 0) continue;
    if (recibo) return { ok: false, motivo: "caja-ilegible" };
    if (datos.length > MAX_RECIBO_BYTES) return { ok: false, motivo: "recibo-muy-grande" };
    recibo = Buffer.from(datos);
  }
  return { ok: true, texto, recibo, campos };
}
