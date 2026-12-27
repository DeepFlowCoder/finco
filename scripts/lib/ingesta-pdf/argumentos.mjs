// @ts-check
// ingesta-pdf/argumentos — the command's flags: the allowlist, the parser, and the usage checks that
// run before a byte of the statement is read.

import { existsSync } from "node:fs";
import { mensajeBanderaDesconocida } from "../cli-args.mjs";
import { registrarInvocacionEscritura } from "../escritura-real.mjs";

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["base-refuerzo", "cadena", "cargar-sin-cuadrar", "corregir", "corte", "csv", "db", "declarado", "descongelar", "detalle-json", "diferencia", "doble-lectura", "dpi", "dry-run", "escribir", "file", "fuente", "inspeccionar", "institucion", "lang", "leer-corte", "manual", "manual-modo", "mes-inicio", "montos", "motivo", "motor", "ocr", "perfil", "perfiles", "periodo", "plan-json", "reconstruir", "rellenar-alcance", "sin-asercion", "tercer-lector", "tol"]);

// `--corregir` es la ÚNICA bandera REPETIBLE del CLI: un mes puede tener más de una fila mal
// leída (medido: uno con tres), y corregirlas de a una nunca cuadraría — el arbitraje es TODO O
// NADA sobre el conjunto. Las demás siguen quedándose con el último valor, como siempre.
const REPETIBLES = new Set(["corregir"]);

function parseArgs(argv) {
  const out = {};
  for (const k of REPETIBLES) out[k] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--inspeccionar") out.inspeccionar = true;
    else if (a === "--ocr") out.ocr = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--manual") out.manual = true;
    else if (a === "--detalle-json") out["detalle-json"] = true;
    else if (a === "--plan-json") out["plan-json"] = true;
    else if (a === "--base-refuerzo") out["base-refuerzo"] = true;
    else if (a === "--descongelar") out.descongelar = true;
    else if (a === "--sin-asercion") out["sin-asercion"] = true;
    else if (a === "--cargar-sin-cuadrar") out["cargar-sin-cuadrar"] = true;
    else if (a === "--montos") out.montos = true;
    else if (a === "--cadena") out.cadena = true;
    else if (a === "--leer-corte") out["leer-corte"] = true;
    else if (a === "--doble-lectura") out["doble-lectura"] = true;
    else if (a === "--tercer-lector") out["tercer-lector"] = true;
    else if (a === "--reconstruir") out.reconstruir = true;
    else if (a === "--rellenar-alcance") out["rellenar-alcance"] = true;
    else if (a === "--escribir") out.escribir = true;
    else if (a.startsWith("--")) {
      const k = a.slice(2);
      if (!BANDERAS.has(k)) { console.error(`ingesta-pdf: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      if (REPETIBLES.has(k)) out[k].push(argv[++i]);
      else out[k] = argv[++i];
    }
    else { console.error(`ingesta-pdf: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

export function leerArgumentos(argv) {
  const args = parseArgs(argv);

  // Los modos de lectura no dejan registro. La ingesta ordinaria y el relleno explícitamente
  // escrito sí lo dejan desde el inicio; el carril manual espera al «sí» que lo vuelve escritura.
  if (!args.inspeccionar && !args.dryRun && !args.manual
    && (!args.escribir || args["rellenar-alcance"])
    && (!args["rellenar-alcance"] || args.escribir)) {
    registrarInvocacionEscritura(args["rellenar-alcance"]
      ? "ingesta-pdf --rellenar-alcance"
      : "ingesta-pdf");
  }

  if (!args.file) {
    console.error("ingesta-pdf: uso: --file <ruta> --institucion <nombre> --periodo <YYYY-MM> [--corte DD] [--perfil <id>] [--db <ruta>]");
    console.error("               --file <ruta> --inspeccionar   (perfila un emisor nuevo; salida sólo de FORMAS)");
    process.exit(2);
  }
  if (!existsSync(args.file)) { console.error(`ingesta-pdf: archivo no existe: ${args.file}`); process.exit(2); }

  const ext = (/\.([a-z0-9]+)$/i.exec(args.file)?.[1] || "").toLowerCase();
  if (ext !== "pdf") {
    console.error(`ingesta-pdf: formato '${ext || "?"}' no soportado acá. Para CSV usa scripts/ingesta.mjs.`);
    process.exit(3);
  }

  // --rellenar-alcance (migration 0030) has its OWN allowlist, checked before a byte is read: the fill
  // rereads with the PRODUCTION reading to prove the document reproduces, so anything that changes the
  // rows (the §DL and manual lanes) or where the write goes (dry-run, no assertion, unfreeze) would make
  // it something else. It is refused NAMING the flag, before paying for an OCR. `--escribir` means
  // something only in this mode and in the manual lane; the manual lane's own refusal below
  // ([escribir-sin-plan-json]) names what that lane is missing, so this one leaves the lane to it.
  const BANDERAS_DEL_RELLENO = new Set(["file", "institucion", "periodo", "db", "ocr", "dpi", "lang", "motor", "perfil", "corte", "mes-inicio", "rellenar-alcance", "escribir"]);
  if (args.escribir && !args["rellenar-alcance"] && !args.manual) {
    console.error("ingesta-pdf: uso — [escribir-sin-rellenar-alcance] --escribir sólo existe con --rellenar-alcance (la ingesta de siempre escribe sin pedirlo). NADA se escribió.");
    process.exit(2);
  }
  if (args["detalle-json"] && !args.dryRun) {
    console.error("ingesta-pdf: uso — [detalle-json-sin-dry-run] --detalle-json sólo existe con --dry-run. NADA se escribió.");
    process.exit(2);
  }
  if (args["detalle-json"] && (args.manual || args["plan-json"] || args.escribir)) {
    console.error("ingesta-pdf: uso — [contratos-json-mezclados] --detalle-json no va con --manual, --plan-json ni --escribir. NADA se escribió.");
    process.exit(2);
  }
  // The lane judges the reading as the production lanes produced it; a lane that rewrites rows, or the
  // manual and unfreeze doors, would make the decision about a different month than the one shown.
  if (args["cargar-sin-cuadrar"]) {
    const ajena = ["manual", "doble-lectura", "tercer-lector", "reconstruir", "sin-asercion", "descongelar", "plan-json", "detalle-json", "escribir"].find((k) => args[k]) ?? ((args.corregir || []).length ? "corregir" : null);
    if (ajena) {
      console.error(`ingesta-pdf: uso — [sin-cuadrar-con-${ajena}] --cargar-sin-cuadrar no va con --${ajena}. NADA se escribió.`);
      process.exit(2);
    }
  } else if (args.diferencia != null) {
    console.error("ingesta-pdf: uso — [diferencia-sin-sin-cuadrar] --diferencia sólo existe con --cargar-sin-cuadrar. NADA se escribió.");
    process.exit(2);
  }
  if (args["plan-json"] && !args.manual) {
    console.error("ingesta-pdf: uso — [plan-json-sin-manual] --plan-json exige --manual. NADA se escribió.");
    process.exit(2);
  }
  if (args["plan-json"] && args["manual-modo"] != null) {
    console.error("ingesta-pdf: uso — [manual-modo-con-plan-json] --manual-modo es del prompt; --plan-json ya declara cada causa. NADA se escribió.");
    process.exit(2);
  }
  if (args.manual && args.escribir && !args["plan-json"]) {
    console.error("ingesta-pdf: uso — [escribir-sin-plan-json] --escribir en el carril manual exige --plan-json; el modo interactivo conserva su confirmación. NADA se escribió.");
    process.exit(2);
  }
  if (args["rellenar-alcance"]) {
    const ajenas = Object.entries(args).filter(([k, v]) => !BANDERAS_DEL_RELLENO.has(k === "dryRun" ? "dry-run" : k)
      && !(Array.isArray(v) && v.length === 0)).map(([k]) => `--${k === "dryRun" ? "dry-run" : k}`);
    if (ajenas.length) {
      console.error(`ingesta-pdf: uso — [bandera-ajena-al-relleno] ${ajenas.join(" ")} no va con --rellenar-alcance: el relleno relee con la lectura de producción y sólo puede escribir el término de alcance (dry-run por default). NADA se escribió.`);
      process.exit(2);
    }
  }
  return args;
}
