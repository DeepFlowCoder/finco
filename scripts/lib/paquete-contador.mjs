// paquete-contador — the year-end package for the accountant (FC-Entry 100): which movements enter, what stays out
// (counted, never listed) and the CSV it carries. PURE: rows, entities and the coverage map come in already read
// (`paquete-contador-disco.mjs`); nothing here touches the disk or the clock. The sheet is `paquete-contador-hoja.mjs`.
//
// What enters (the captain's answers on the plan, FINC-107): one person's package holds the year's STATEMENT movements
// from the folders whose every registered account and card declares that person as holder, in six categories, as the
// live categorization decides; this module adds no rule. Never cash, never a hand-noted or provisional row, never the
// statement PDFs. A joint account, an account without a declared holder, uncategorized and cash movements stay out and
// are counted. Another person's accounts are neither listed nor counted: what is theirs does not leave in this package.
//
// It is a DATA EXIT. Every text that travels is cleaned first (`limpiarTexto`), and both files are judged afterwards by
// the same detector as a commit (`revisarPrivacidad`): a file it flags is not written at all.
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { nombreDeCarpeta } from "./nombres-del-hogar.mjs";
import { declararCobertura } from "./cobertura-declarada.mjs";
import { aniosDeCuenta, MESES } from "./cobertura-pagina.mjs";
import { scanLine } from "./finance-recognizers.mjs";

/** The six sections, in the order the sheet lists them. `lado` says whether the section adds what was paid or received. */
export const SECCIONES = Object.freeze([
  Object.freeze({ categoria: "gasto.salud", seccion: "Salud", lado: "pagado" }),
  Object.freeze({ categoria: "gasto.educacion", seccion: "Educación", lado: "pagado" }),
  Object.freeze({ categoria: "gasto.seguros", seccion: "Seguros", lado: "pagado" }),
  Object.freeze({ categoria: "ingreso.rendimientos", seccion: "Intereses recibidos", lado: "recibido" }),
  Object.freeze({ categoria: "ingreso.nomina", seccion: "Nómina neta depositada", lado: "recibido" }),
  Object.freeze({ categoria: "gasto.impuestos", seccion: "Impuestos pagados", lado: "pagado" }),
]);
export const CATEGORIA_EFECTIVO = "gasto.efectivo";
export const ARCHIVO_LEEME = "LEEME.html";
export const ARCHIVO_CSV = "movimientos.csv";

/** The name the save panel proposes (FINC-107): `finco-contador-AAAA.zip`. */
export const nombreDelPaquete = (anio) => `finco-contador-${anio}.zip`;

/** A calendar year as the package takes it: four digits, as text. */
export const esAnio = (x) => typeof x === "string" && /^(19|20)\d\d$/.test(x);

/** The year a person most likely wants: the last one already closed on their local calendar. */
export const ultimoAnioCerrado = (hoy) => String(Number(String(hoy).slice(0, 4)) - 1);

// ── what each folder's holder is ────────────────────────────────────────────────────────────────

/**
 * The holder of a statement folder, from EVERY account and card registered on it (retired ones too: a closed account's
 * past year still counts). One declared person → that person; all joint → `de-los-dos`; nothing registered, a holder
 * left undeclared or two different holders on one folder → `sin-titular` (the package does not guess whose it is).
 * @param {Array<{titular:string|null}>} entidades
 */
export function titularDeCarpeta(entidades = []) {
  const titulares = new Set(entidades.map((e) => (e.titular == null || String(e.titular).trim() === "" ? null : normalizarEtiqueta(e.titular))));
  if (titulares.size !== 1) return { tipo: "sin-titular" };
  const [t] = titulares;
  if (t == null) return { tipo: "sin-titular" };
  if (t === "mancomunada") return { tipo: "de-los-dos" };
  return { tipo: "persona", clave: t };
}

/** The folders whose holder is `persona` (by `normalizarEtiqueta`, the household's identity rule). */
export function carpetasDe(persona, entidadesPorCarpeta) {
  const clave = normalizarEtiqueta(persona);
  return [...entidadesPorCarpeta.keys()].filter((c) => {
    const t = titularDeCarpeta(entidadesPorCarpeta.get(c));
    return t.tipo === "persona" && t.clave === clave;
  }).sort();
}

// ── what enters and what stays out ──────────────────────────────────────────────────────────────

/**
 * The year's movements of one person, sorted by date. A row enters only if it came from a statement (an integer id:
 * a hand-noted `a:` or a provisional `p:` row never does), falls in `anio`, sits in a folder of that person and is in one
 * of the six categories. `fuera` counts what stayed out; another person's rows are skipped without a count.
 * @param {object} p
 * @param {Array<object>} p.filas  the live composition's rows (`componerLedger(...).filas`), each with `terminacion` when known
 * @param {Map<string, Array<{titular:string|null}>>} p.entidadesPorCarpeta
 * @param {string} p.sinCategoria  the taxonomy's own id for «no category»
 */
export function seleccionar({ filas, anio, persona, entidadesPorCarpeta, sinCategoria }) {
  const clave = normalizarEtiqueta(persona);
  const porCategoria = new Map(SECCIONES.map((s) => [s.categoria, s]));
  const fuera = { sinCategoria: 0, efectivo: 0, sinTitular: { cuentas: new Set(), movimientos: 0 }, deLosDos: { cuentas: new Set(), movimientos: 0 } };
  const titulares = new Map();
  const titularDe = (carpeta) => {
    if (!titulares.has(carpeta)) titulares.set(carpeta, titularDeCarpeta(entidadesPorCarpeta.get(carpeta) ?? []));
    return titulares.get(carpeta);
  };
  const entran = [];
  for (const f of filas) {
    if (!Number.isInteger(f.id) || f.provisional === true || f.anotada === true) continue;
    if (String(f.fecha ?? "").slice(0, 4) !== anio) continue;
    const t = titularDe(f.institucion ?? "");
    const s = porCategoria.get(f.categoria);
    // An account left out is counted once if it moved in the year; its movements, only those a section would have taken.
    if (t.tipo !== "persona") {
      const de = t.tipo === "sin-titular" ? fuera.sinTitular : fuera.deLosDos;
      de.cuentas.add(f.institucion ?? "");
      if (s) de.movimientos++;
      continue;
    }
    if (t.clave !== clave) continue;
    if (f.categoria === CATEGORIA_EFECTIVO) { fuera.efectivo++; continue; }
    if (f.categoria === sinCategoria) { fuera.sinCategoria++; continue; }
    if (s) entran.push({ id: f.id, fecha: f.fecha, descripcion: f.descripcion ?? "", monto_centavos: f.monto_centavos, institucion: f.institucion, terminacion: f.terminacion ?? null, categoria: f.categoria, seccion: s.seccion, lado: s.lado });
  }
  entran.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id - b.id));
  return {
    entran,
    fuera: {
      sinCategoria: fuera.sinCategoria, efectivo: fuera.efectivo,
      sinTitular: { cuentas: fuera.sinTitular.cuentas.size, movimientos: fuera.sinTitular.movimientos },
      deLosDos: { cuentas: fuera.deLosDos.cuentas.size, movimientos: fuera.deLosDos.movimientos },
    },
  };
}

/** Per section: how many movements and their signed sum in centavos (what the CSV adds up to). */
export function totalesPorSeccion(entran) {
  return SECCIONES.map((s) => {
    const de = entran.filter((f) => f.categoria === s.categoria);
    return { seccion: s.seccion, categoria: s.categoria, lado: s.lado, n: de.length, centavos: de.reduce((t, f) => t + f.monto_centavos, 0) };
  });
}

// ── what a text may carry out ───────────────────────────────────────────────────────────────────

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
// The detector's RFC and CURP shapes, without its word boundaries and in either case: a bank glues them to the next word.
const CURP = /[A-Z][AEIOUX][A-Z]{2}\d{6}[HM][A-Z]{5}[A-Z0-9]\d/gi;
const RFC = /[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}/gi;
// Six digits or more, with the spaces, dots or dashes a card or a CLABE is printed with (a run of up to three, as in
// «0123 - 4567», once spaces are collapsed): what can be an account, card, CLABE, policy or reference number keeps only
// its last four, the same four the account column shows.
const NUMERO_LARGO = /\d(?:[ .\p{Pd}]{0,3}\d){5,}/gu;

/**
 * A description as printed, cleaned to leave: control characters and runs of spaces become one space, an e-mail
 * address becomes «[correo]», an RFC «[RFC]» and a CURP «[CURP]» (CURP first: an RFC's shape is a CURP's start), and a
 * long number «••» plus its last four digits. Short numbers (an amount, a day, a branch) stay as printed. Spaces are
 * collapsed FIRST: a number printed with wide gaps is then one long number, not short pieces that each stay whole.
 */
export function limpiarTexto(texto) {
  return String(texto ?? "").normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/\s+/g, " ").trim()
    .replace(EMAIL, "[correo]")
    .replace(CURP, "[CURP]")
    .replace(RFC, "[RFC]")
    .replace(NUMERO_LARGO, (m) => `••${m.replace(/\D/g, "").slice(-4)}`);
}

/**
 * The detector's findings over a whole text, one name per kind found (never the value). The package is written only
 * when this is empty: the same recognizers that guard a commit (`finance-recognizers.mjs`) guard this exit.
 */
export function revisarPrivacidad(texto) {
  const tipos = new Set();
  for (const linea of String(texto).split(/\r?\n/)) for (const t of scanLine(linea)) tipos.add(t);
  return [...tipos].sort();
}

/** «Banco · Producto ··1234»: the folder in words (digits never travel) and the last four of the holder's card or account. */
export function etiquetaDeCuenta(carpeta, terminacion = null) {
  const cuatro = terminacion ? String(terminacion).replace(/\D/g, "").slice(-4) : "";
  return `${nombreDeCarpeta(carpeta)}${cuatro.length === 4 ? ` ··${cuatro}` : ""}`;
}

// ── movimientos.csv ─────────────────────────────────────────────────────────────────────────────

export const COLUMNAS_CSV = Object.freeze(["fecha", "descripción", "monto", "cuenta", "sección", "categoría", "¿factura?"]);

/** Centavos → `-1234.56`: a dot for decimals and no thousands separator, so a spreadsheet reads it as a number. */
export const montoCsv = (c) => `${c < 0 ? "-" : ""}${Math.trunc(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;

// A text cell that starts like a formula would run as one in a spreadsheet: it is quoted and led by an apostrophe.
const celdaDeTexto = (s) => `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;

/**
 * movimientos.csv, as text: a BOM so a spreadsheet reads it as UTF-8, a header, one row per movement and CRLF line
 * ends (RFC 4180). The «¿factura?» column goes empty: finco stores no CFDI; the person and the accountant fill it in.
 * @param {Array<object>} entran  from `seleccionar`
 * @param {(f:object) => string} etiquetaDe  the account column of a row
 * @param {(categoria:string) => string} nombreDeCategoria
 */
export function csvDelPaquete(entran, etiquetaDe, nombreDeCategoria) {
  const filas = entran.map((f) => [
    f.fecha, celdaDeTexto(limpiarTexto(f.descripcion)), montoCsv(f.monto_centavos), celdaDeTexto(etiquetaDe(f)),
    celdaDeTexto(f.seccion), celdaDeTexto(nombreDeCategoria(f.categoria)), "",
  ].join(","));
  return `﻿${[COLUMNAS_CSV.map(celdaDeTexto).join(","), ...filas].join("\r\n")}\r\n`;
}

// ── coverage of the year ────────────────────────────────────────────────────────────────────────

/**
 * Each of the person's folders, month by month in `anio`, from the coverage map (`mapaDeCobertura`). A month before the
 * folder's first statement, or after the map's last month, is blank (`null`: nothing says it was owed), never a gap. A
 * folder the map does not know (no statement file on disk) comes back `sinMapa`. Its declaration is `declararCobertura`
 * over those months, so the sheet says the same sentence, levels and «100 % only when every month is loaded» as every
 * other view.
 * @param {object|null} cobertura  `mapaDeCobertura`'s map, or null when it could not be read: the declaration is then
 *   blind and every folder still comes back, `sinMapa` and `ciega`, since the CSV carries their movements all the same
 * @param {Array<{etiqueta:string, claves:Array<string>}>} cuentas  each folder's sheet label and its coverage accounts:
 *   the folder itself and what `resolverCuenta` names for each of its statements (a debit folder may hold two)
 */
export function coberturaDelAnio({ cobertura, cuentas, anio }) {
  if (!cobertura) {
    return { decl: declararCobertura({ cobertura: null }), cuentas: cuentas.map(({ etiqueta }) => ({ etiqueta, sinMapa: true, ciega: true, celdas: [], cargados: 0, enDisco: 0, faltan: 0 })) };
  }
  // Two coverage accounts in one folder share one row: a month is only as loaded as the worse of the two.
  const PEOR = { falta: 3, "en-disco": 2, cargado: 1 };
  const filas = cuentas.map(({ etiqueta, claves }) => {
    const suyas = (cobertura.cuentas ?? []).filter((c) => claves.includes(c.cuenta));
    if (!suyas.length) return { etiqueta, sinMapa: true, celdas: [], cargados: 0, enDisco: 0, faltan: 0 };
    const porMes = new Map();
    for (const c of suyas) {
      for (const celda of aniosDeCuenta(c.filas).find((a) => a.anio === anio)?.celdas ?? []) {
        if (celda.estado == null) continue;
        const antes = porMes.get(celda.periodo);
        if (!antes || PEOR[celda.estado] > PEOR[antes]) porMes.set(celda.periodo, celda.estado);
      }
    }
    const celdas = MESES.map((mes) => ({ mes, periodo: `${anio}-${mes}`, estado: porMes.get(`${anio}-${mes}`) ?? null }));
    const de = (e) => celdas.filter((m) => m.estado === e).length;
    return { etiqueta, sinMapa: false, celdas, cargados: de("cargado"), enDisco: de("en-disco"), faltan: de("falta") };
  });
  const conMapa = filas.filter((f) => !f.sinMapa);
  const suma = (k) => conMapa.reduce((s, f) => s + f[k], 0);
  const mapa = {
    cuentas: conMapa.map((f) => ({ cuenta: f.etiqueta, cargados: f.cargados, enDisco: f.enDisco, faltan: f.faltan,
      filas: f.celdas.filter((c) => c.estado != null).map(({ periodo, estado }) => ({ periodo, estado })) })),
    total: { cargados: suma("cargados"), enDisco: suma("enDisco"), faltan: suma("faltan"), exigibles: suma("cargados") + suma("enDisco") + suma("faltan") },
    ingeridosSinArchivo: [], sinPeriodo: [],
  };
  return { decl: declararCobertura({ cobertura: mapa }), cuentas: filas };
}

// ── certificates to ask for ─────────────────────────────────────────────────────────────────────

const HIPOTECA = /hipotec|infonavit|fovissste/i;

/**
 * Which certificates the sheet tells the person to ask for, as sentences (FINC-107): the interest certificate of each
 * account that received interest, the invoice of each medical-expense policy of this person, the real-interest
 * certificate of each mortgage loan of this person, and the employer line. Insurer and lender names pass `limpiarTexto`.
 * A loan counts as a mortgage only when its own label or folder says so; the sheet also says what to do with one finco
 * does not know as such.
 */
export function constanciasQuePedir({ entran, persona, seguros = [], prestamos = [], etiquetaDe }) {
  const clave = normalizarEtiqueta(persona);
  const bancos = [...new Set(entran.filter((f) => f.categoria === "ingreso.rendimientos").map((f) => etiquetaDe(f)))].sort();
  const aseguradoras = seguros.filter((s) => s.tipo === "gmm" && s.estado !== "no-contratado" && s.participante != null && normalizarEtiqueta(s.participante) === clave)
    .map((s) => limpiarTexto(s.aseguradora ?? ""));
  const hipotecas = prestamos.filter((p) => p.titular != null && normalizarEtiqueta(p.titular) === clave && (HIPOTECA.test(p.etiqueta ?? "") || HIPOTECA.test(p.institucion ?? "")))
    .map((p) => (p.institucion ? nombreDeCarpeta(p.institucion) : limpiarTexto(p.etiqueta)));
  return [
    ...bancos.map((b) => `La constancia anual de intereses de ${b}.`),
    ...[...new Set(aseguradoras)].map((a) => `La factura de la prima de tu seguro de gastos médicos${a ? ` con ${a}` : ""}.`),
    ...[...new Set(hipotecas)].map((h) => `La constancia de intereses reales de tu crédito hipotecario con ${h}.`),
    "Si otro banco te pagó intereses, otra aseguradora te cobró gastos médicos o tienes un crédito hipotecario que finco no conoce como tal, pide también su constancia.",
    "Tu empleador: el SAT ya tiene tu nómina; aquí va sólo lo que llegó a tu cuenta.",
  ];
}

export const etiquetaDeFila = (f) => etiquetaDeCuenta(f.institucion, f.terminacion);
