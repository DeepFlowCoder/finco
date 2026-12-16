#!/usr/bin/env node
// señalar — vos señalás dónde está el dato en tu estado de cuenta; el sistema aprende la regla.
//
// EL AGENTE NUNCA VE NADA DE ESTO. La lista de candidatos se imprime en TU terminal, vos
// elegís un número, y el script escribe solo. Lo único que vuelve al agente es "listo".
//
// Lo que se aprende NO es una coordenada: es ANCLA + RELACIÓN (ver lib/pdf-anclas.mjs),
// para que la regla siga resolviendo el mes que viene aunque el banco mueva la tabla.
//
// Uso:
//   node scripts/señalar.mjs --file <estado.pdf> --etiqueta "<tarjeta|cuenta>" --campo <ver lib/campos-senalables.mjs>
//        [--emisor <id>] [--perfiles <ruta>] [--db <ruta>] [--dry-run] [--ocr] [--lang spa] [--dpi 300]
//        [--listar] [--elegir <n>] [--acepto-dudoso] [--acompanante "<texto>"]
//
// --acompanante: para los campos que NO se pueden escribir solos (hoy `cat`, que exige su
// supuesto — SPEC-finanzas§CAT-4). En el modo interactivo se PREGUNTA; con `--elegir` hay que
// pasarlo, porque ahí no hay nadie a quien preguntarle.
//
// LOS DOS MODOS SIN PREGUNTA (`--listar` y `--elegir`), y por qué NO son un segundo carril.
// La pantalla «Los Huecos» de la app (`sh ops/huecos.sh abrir`) le muestra al capitán los mismos
// candidatos en su pantalla y él elige ahí. Para que la lista que ve y la que se escribe sean
// LA MISMA, la página no calcula candidatos por su cuenta: le pide ésta a este mismo script
// (`--listar`, TSV por stdout) y después le pasa el número (`--elegir <n>`). Dos listas
// calculadas aparte se desalinean, y desalineadas escriben el valor de otra fila.
//   · `--listar` imprime `indice⇥valor⇥confianza⇥contexto` y NO escribe nada. Es la misma
//     lista que el modo interactivo imprime en la terminal: mismo filtro de anclabilidad,
//     mismo orden. La captura el receptor en memoria; no va a ningún archivo.
//   · `--elegir <n>` hace lo que haría teclear `n`, sin readline. Un candidato marcado ⚠ por
//     el OCR EXIGE `--acepto-dudoso` (el default sigue siendo NO): sin la bandera se rechaza,
//     igual que un EOF en el prompt.
//
// --ocr: para los PDFs de IMAGEN (Santander, HSBC). Rasteriza y lee con tesseract, y entrega
// las MISMAS páginas con palabras posicionadas que la capa de texto — así la regla que
// aprendas acá resuelve igual después. No se activa sola: ver lib/extraer-paginas.mjs.
// Por ese camino cada valor viene con la CONFIANZA de la lectura: los dudosos se marcan ⚠ en
// la lista y, si elegís uno, se te pregunta antes de guardarlo. `--dpi` (default 300) es la
// palanca cuando la lectura sale dudosa: más resolución, menos adivinanza.
//
// Exit: 0 aprendido · 1 rechazado · 2 uso · 3 extractor/idioma ausente · 5 volumen no apto.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extraerPaginas, LANG_OCR } from "./lib/extraer-paginas.mjs";
import { UMBRAL_DUDA } from "./lib/ocr-tsv.mjs";
import { candidatos, anclaEsSegura, planDeSenalamiento, RE_EMISOR } from "./lib/pdf-anclas.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { LECTURA_POR_CAMPO, senalablesPorEntidad, seFechaConElEstado } from "./lib/campos-senalables.mjs";
import { abrirLedgerLectura, estadoCargadoPorSha, leerTarjetas } from "./lib/ledger.mjs";
import { etiquetasEquivalentes } from "./lib/identidad-entidad.mjs";
import { fechaDelMinimo } from "./lib/minimo-del-estado.mjs";
import { sha256 } from "./lib/custodia.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { acompananteDeCampo } from "./lib/plan-verificacion.mjs";
import { exigirDbStoreParejos } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PERFILES = join(HERE, "..", "perfiles.json");
const dbDefault = () => rutaHogar("data/base_datos/ledger.sqlite", join(HERE, ".."));

// LA TABLA DE CAMPOS VIVE EN `lib/campos-senalables.mjs`, no acá. La necesitaban también
// `plan-verificacion` (para partir los huecos) y `perfiles --anclas` (para saber qué forma de
// token buscar), y tres copias de una lista de campos terminan discrepando: la que se queda
// atrás ofrece un campo que otra no sabe escribir.
const CAMPOS = LECTURA_POR_CAMPO;

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set([
  "campo", "db", "dpi", "dry-run", "emisor", "etiqueta", "file", "lang", "ocr", "perfiles",
  "listar", "elegir", "acepto-dudoso", "store", "acompanante",
]);
// Banderas SIN valor. `--listar` y `--acepto-dudoso` se comerían el siguiente token si no
// estuvieran acá, y el argumento de atrás desaparecería en silencio.
const BOOLEANAS = new Set(["listar", "acepto-dudoso"]);

// Debajo de esta confianza, tesseract está adivinando. No se descarta la palabra (eso borraría
// una columna sin decir nada): se marca y se pregunta. El umbral se IMPORTA (ocr-tsv) en vez de
// re-escribirse: la página local también marca ⚠ los dudosos, y dos números son dos umbrales.
const dudosa = (c) => c.conf != null && c.conf < UMBRAL_DUDA;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--ocr") out.ocr = true;
    else if (a.startsWith("--")) {
      const k = a.slice(2);
      if (!BANDERAS.has(k)) { console.error(`señalar: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[k] = BOOLEANAS.has(k) ? true : argv[++i];
    }
    else { console.error(`señalar: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const cfg = CAMPOS[args.campo];
if (!args.file || !args.etiqueta || !cfg) {
  // La lista se DERIVA de la tabla: escrita a mano, el día que se agrega un campo el mensaje
  // de uso sigue nombrando los de antes y el campo nuevo se lee como no soportado.
  console.error(`señalar: uso: --file <estado.pdf> --etiqueta "<tarjeta|cuenta>" --campo ${Object.keys(CAMPOS).join("|")} --emisor <id>`);
  for (const [ent, cs] of Object.entries(senalablesPorEntidad())) console.error(`  ${cs.join("|")} → ${ent}`);
  process.exit(2);
}
// --emisor ES OBLIGATORIO. Antes tenía default `"sin-emisor"`, y esa bolsa compartida
// hacía que la regla de un banco PISARA la del anterior sin avisar (ver upsertRegla).
// Un default que mezcla emisores es peor que pedir el dato: el error no se ve hasta el
// mes siguiente, cuando el estado de un banco se lee con el ancla de otro.
// `--listar` queda FUERA de esta exigencia, y no es una grieta: el emisor es la bolsa donde
// vive la REGLA, y listar no aprende ninguna ni escribe nada. Pedirlo ahí obligaría a la página
// local a inventar un emisor plausible sólo para poder mirar los candidatos — un dato de
// mentira tecleado antes de tiempo, que después nadie vuelve a revisar.
if (!args.listar && (!args.emisor || !RE_EMISOR.test(args.emisor))) {
  console.error("señalar: RECHAZADO — [emisor-invalido|emisor-ausente]");
  console.error("  --emisor es OBLIGATORIO: es la bolsa donde vive la regla aprendida.");
  console.error("  Formato: minúsculas, dígitos y guiones. Ej: --emisor santander");
  console.error("  Dos tarjetas del mismo banco comparten emisor (likeu y Unique Rewards → santander).");
  process.exit(2);
}
if (!existsSync(args.file)) { console.error(`señalar: archivo no existe: ${args.file}`); process.exit(2); }

let paginas;
try {
  paginas = extraerPaginas(args.file, { ocr: !!args.ocr, lang: args.lang || LANG_OCR, dpi: Number(args.dpi) || undefined });
} catch (e) {
  console.error(`señalar: ABORTA — [${e.codigo || "extraccion"}] ${e.message}`);
  if (e.codigo === "sin-capa-de-texto") {
    console.error("  Es un PDF de imagen (así los manda Santander). Vuelve a correr con --ocr.");
  }
  if (e.codigo === "pdftotext-ausente") console.error("  brew install poppler");
  if (e.codigo === "ocr-ausente") console.error("  brew install tesseract poppler");
  if (e.codigo === "ocr-idioma-ausente") console.error("  brew install tesseract-lang   (trae 'spa'; o pasa --lang <instalado>)");
  process.exit(3);
}
// El aviso NO sale en `--listar`: esa salida es un TSV que otro proceso parte por TABs, y una
// línea de prosa en medio lo convertiría en un candidato inventado. El aviso viaja igual — la
// página local lo dibuja ella, con las mismas palabras.
if (args.ocr && !args.listar) {
  // Que quede dicho en la terminal, no sólo en el código: lo que sigue no es lo que el
  // banco imprimió, es lo que una máquina CREE que el banco imprimió. La confianza viaja
  // con cada palabra; el valor que elijas se marca igual que cualquier otro, y la
  // verificación contra el estado sigue siendo tuya.
  console.log("señalar: leído por OCR — los valores son una LECTURA, no el documento. Mira el estado antes de aceptar.");
}
// FILTRO DE ANCLABILIDAD — corre ANTES de imprimir, no después de elegir.
// La versión anterior listaba TODOS los candidatos y recién rechazaba al momento de
// elegir. El encabezado del estado (nombre, domicilio, código postal) se repite en cada
// página y caía en esa lista. Nunca debió ofrecerse: si una fila no sirve como ancla,
// mostrarla sólo expone datos personales a cambio de nada. Mismo criterio que
// `derivarRegla` — fila cruda Y ancla normalizada — para que lo ofrecido sea exactamente
// lo aceptable.
const todos = candidatos(paginas, cfg.tipo);
const cands = todos.filter((c) => anclaEsSegura(c.contexto).ok && anclaEsSegura(c.ancla).ok);
const ocultos = todos.length - cands.length;

if (cands.length === 0) {
  if (todos.length > 0) {
    console.error(`señalar: encontré ${todos.length} ${cfg.tipo}(s), pero ninguno está en una fila anclable.`);
    console.error("  Todas caen en filas con identificadores (encabezado, número de cuenta, folio).");
    console.error("  Carga el valor a mano con onboarding-mantenimiento.");
    process.exit(1);
  }
  console.error(`señalar: no encontré ningún ${cfg.tipo} en el documento.`);
  console.error("  Si el dato está impreso sin su símbolo (p.ej. una tasa sin '%'), no lo puedo distinguir de un monto.");
  process.exit(1);
}

// --- `--listar`: la MISMA lista, en TSV, sin preguntar y sin escribir -----------
// Es lo que consume la página local de verificación para dibujar los candidatos en la pantalla
// del capitán. Sale de `cands` —la misma variable que alimenta la lista interactiva—, así que
// el índice significa lo mismo en los dos modos. Ni `contexto` ni `valor` traen TABs (son
// tokens y un join por espacios), así que la línea no se puede partir de más.
if (args.listar) {
  for (const [i, c] of cands.entries()) {
    process.stdout.write([i + 1, c.valor, c.conf == null ? "-" : Math.round(c.conf), c.contexto].join("\t") + "\n");
  }
  process.exit(0);
}

// LA ELECCIÓN, por prompt o por bandera. `--elegir <n>` existe para que la página local pueda
// escribir lo que el capitán eligió EN SU PANTALLA sin que nadie reimplemente esta secuencia.
let n;
let rl = null;
if (args.elegir != null) {
  n = Number(args.elegir);
  if (!Number.isInteger(n) || n < 1 || n > cands.length) {
    console.error(`señalar: RECHAZADO — [eleccion-fuera-de-lista] '${args.elegir}' (hay ${cands.length} candidato(s))`);
    process.exit(2);
  }
} else {
  console.log(`señalar: ${cands.length} candidato(s) anclable(s) de tipo ${cfg.tipo} en ${paginas.length} página(s)` + (ocultos ? `  ·  ${ocultos} oculto(s) por caer en filas con identificadores` : "") + "\n");
  cands.forEach((c, i) => {
    const ctx = c.contexto.length > 74 ? `${c.contexto.slice(0, 71)}…` : c.contexto;
    const duda = dudosa(c) ? " ⚠" : "";
    console.log(`  ${String(i + 1).padStart(3)}.${duda.padEnd(2)}  ${c.valor.padEnd(12)} p.${c.pagina}  ← ${ctx || "(fila sin texto)"}`);
  });
  if (cands.some(dudosa)) console.log(`\n  ⚠ = el OCR leyó ese valor con confianza < ${UMBRAL_DUDA}%. Se ofrece igual, pero se pregunta antes de guardarlo.`);
  console.log(`\n${cfg.pregunta}`);

  rl = createInterface({ input: stdin, output: stdout });
  const resp = (await rl.question(`número DE LA LISTA (no el día ni el valor) [1-${cands.length}], o 0 si ninguno: `)).trim();
  n = Number(resp);
  if (!Number.isInteger(n) || n < 0 || n > cands.length) { rl.close(); console.error("señalar: respuesta inválida."); process.exit(2); }
  if (n === 0) { rl.close(); console.log("señalar: sin elección. No se aprendió nada y no se escribió nada."); process.exit(0); }
}

const elegido = cands[n - 1];
// La confianza deja de ser un dato interno JUSTO acá, que es donde una lectura se vuelve un
// número del modelo con sello de "salió del documento". `ocr-tsv` lo dice desde que existe:
// una palabra dudosa se MARCA y quien la vaya a convertir en valor PREGUNTA primero. Nadie
// preguntaba. Se pregunta a quien tiene el estado delante, y el default es NO.
//
// SIN PROMPT LA REGLA NO SE AFLOJA: `--elegir` sobre un candidato dudoso exige
// `--acepto-dudoso`, que es la misma respuesta afirmativa dicha por bandera. Sin ella se
// rechaza — exactamente lo que hace un EOF en el prompt.
if (dudosa(elegido)) {
  if (rl == null) {
    if (args["acepto-dudoso"] !== true) {
      console.error(`señalar: RECHAZADO — [lectura-dudosa-no-confirmada] el OCR leyó ese candidato con confianza < ${UMBRAL_DUDA}%.`);
      console.error("  No se aprendió nada y no se escribió nada. Confírmalo mirando el estado (--acepto-dudoso),");
      console.error("  prueba con más resolución (--dpi), o carga el valor a mano con onboarding-mantenimiento.");
      process.exit(1);
    }
  } else {
    console.log(`\n⚠ el OCR leyó "${elegido.valor}" con confianza ${Math.round(elegido.conf)}% (umbral ${UMBRAL_DUDA}%).`);
    console.log("  Un valor mal leído entra al modelo indistinguible de uno verificado: por eso no entra solo.");
    // Si stdin se termina antes de contestar (script, tubería, terminal cerrada), la respuesta
    // es NO. Esperar una confirmación que no puede llegar dejaría el proceso colgado; darla por
    // buena guardaría una lectura dudosa sin que nadie la haya mirado.
    const ok = (await Promise.race([
      rl.question("  ¿coincide EXACTO con lo que ves impreso en el estado? [s/N]: "),
      new Promise((res) => rl.once("close", () => res(""))),
    ])).trim();
    if (!/^s(i|í)?$/i.test(ok)) {
      rl.close();
      console.error("señalar: RECHAZADO — [lectura-dudosa-no-confirmada] no se aprendió nada y no se escribió nada.");
      console.error("  Prueba con más resolución (--dpi) o carga el valor a mano con onboarding-mantenimiento.");
      process.exit(1);
    }
    // La terminal NO se cierra acá: más abajo puede faltar preguntar el ACOMPAÑANTE del campo
    // (SPEC-finanzas§CAT-4). Cerrarla antes dejaba ese prompt hablándole a un readline muerto,
    // y el acompañante se perdía — en silencio, que es el modo en que este repo no falla.
  }
}

// LOS CUATRO GUARDS, EN UNA SOLA FUNCIÓN PURA Y COMPARTIDA (`planDeSenalamiento`). Vivían acá
// escritos a mano; desde que la página local también señala, tenerlos dos veces sería tener dos
// jueces del mismo hecho, y el que se quede atrás acepta una regla que lee el mes que viene en
// el lugar equivocado.
const emisor = args.emisor;
const perfilesPath = args.perfiles || PERFILES;
const previos = existsSync(perfilesPath) ? JSON.parse(readFileSync(perfilesPath, "utf8")) : { version: 1, emisores: {} };
const plan = planDeSenalamiento({ campo: args.campo, elegido, paginas, perfiles: previos, emisor });
if (!plan.ok) {
  console.error(`señalar: RECHAZADO — [${plan.motivo}${plan.n ? `: ${plan.n} coincidencias` : ""}${plan.motivos ? ` ${plan.motivos.join(",")}` : ""}]`);
  if (plan.motivo === "ancla-no-trackeable") {
    console.error("  Esa fila contiene algo que parece un identificador. Elige otra fila que diga lo mismo,");
    console.error("  o carga el valor a mano con onboarding-mantenimiento.");
  }
  if (plan.motivo === "ancla-no-encontrada" || plan.motivo === "ancla-ambigua") {
    console.error("  El ancla de esa fila no la identifica de forma única. Prueba con otra fila.");
  }
  if (plan.motivo === "regla-cae-en-otro-valor") console.error("  La regla cae en otro valor del documento. No se guarda.");
  if (plan.motivo === "valor-no-convertible") console.error("  No pude convertir ese valor al modelo.");
  process.exit(1);
}
const valor = plan.valor;
const perfiles = plan.perfiles;

console.log(`\nseñalar: REGLA APRENDIDA — campo=${args.campo} emisor=${emisor}`);
console.log(`  ancla    : "${plan.regla.ancla}"`);
console.log(`  relacion : ${plan.regla.relacion}  ·  tipo: ${plan.regla.tipo}`);
console.log("  (se re-resolvió sobre este mismo documento y cayó en el valor que elegiste ✓)");
// Reemplazar está bien —así se corrige un ancla mal elegida— pero callarlo no: si el
// ancla anterior era la correcta, esta línea es la única oportunidad de notarlo.
if (plan.reemplazada) {
  console.log(`  ⚠ REEMPLAZA la regla anterior de ${emisor}.${args.campo}:`);
  console.log(`      antes: "${plan.reemplazada.ancla}"  (${plan.reemplazada.relacion})`);
  console.log(`      ahora: "${plan.regla.ancla}"  (${plan.regla.relacion})`);
}
if (plan.otros_emisores_con_el_campo.length) {
  console.log(`  (otros emisores con regla de ${args.campo}, intactos: ${plan.otros_emisores_con_el_campo.join(", ")})`);
}

if (args.dryRun) { console.log("\n  [dry-run] no se escribió el perfil ni el modelo."); process.exit(0); }

// D3 (a) — señalar ESCRIBE en dos sitios: aprende la regla (perfiles.json) e invoca `set-*` con
// `--db`/`--store`. El par viaja junto o el `set-*` de abajo deja el que falta en el archivo REAL
// (recibo 0277). `--listar` y `--dry-run` no escriben y salieron antes de acá.
exigirDbStoreParejos(args, { quien: "señalar" });

writeFileSync(perfilesPath, `${JSON.stringify(perfiles, null, 2)}\n`);
console.log(`  perfil guardado en ${perfilesPath}`);

// EL ACOMPAÑANTE (SPEC-finanzas§CAT-4). Hay campos que NO se pueden escribir solos: un CAT sin
// su supuesto lo rechaza `set-tarjeta`. Sin esto, señalar aprendía la regla, corría el `set-*` y
// moría con `[cat-sin-supuesto]` — la cura que siempre falla, justo la que §CAT-4 prohíbe.
//
// QUÉ campo lo necesita y QUÉ preguntar sale de `acompananteDeCampo`, la MISMA declaración que
// consulta `ops/verificar.sh`. Acá no se escribe una segunda lista.
//
// SE PUEDE DEJAR VACÍO, y es deliberado: si la tarjeta YA tiene su supuesto de un mes anterior,
// exigirlo de nuevo obligaría a reteclear un texto correcto — el defecto que el carril de
// atestiguar existe para no cometer. Quien JUZGA sigue siendo el guard de `set-tarjeta`, que
// mira la fila RESULTANTE; acá sólo se ofrece.
const comp = acompananteDeCampo(cfg.entidad, args.campo);
let compValor = args.acompanante ?? null;
if (comp && compValor == null && rl) {
  console.log(`\n  este campo no se puede escribir solo.`);
  console.log(`  (déjalo vacío si ${args.etiqueta} ya lo tiene registrado)`);
  compValor = (await rl.question(`  ${comp.pregunta}: `)).trim();
}
if (rl) rl.close();

const cmd = [`scripts/onboarding-mantenimiento.mjs`, `set-${cfg.entidad}`, "--etiqueta", args.etiqueta, cfg.flag, String(valor), "--fuente", "estado-de-cuenta"];
// LA FECHA DEL PAPEL (D4, recibo 0427). Un dato DEL CORTE señalado en un estado YA CARGADO se fecha con
// ese estado, como lo fecharía la ingesta: el mes del estado sale del libro por la huella del archivo
// (jamás del nombre) y el día, del corte de la tarjeta. Sin estado cargado, como siempre: hoy.
const fechaDelPapel = seFechaConElEstado(args.campo) ? fechaDelEstadoCargado(args.file, args.db || dbDefault(), args.etiqueta) : null;
if (fechaDelPapel) {
  cmd.push("--fecha", fechaDelPapel);
  console.log(`  fechado con tu estado de ${fechaDelPapel.slice(0, 7)} (el del documento, no hoy)`);
}
if (comp && compValor != null && String(compValor).trim() !== "") cmd.push(`--${comp.bandera}`, String(compValor).trim());
if (args.db) cmd.push("--db", args.db);
// `--store` VIAJA CON `--db`, y no es un lujo de test. `set-*` RE-PROYECTA el modelo entero
// desde el store: con `--db` apuntando a una base y el store cayendo al default, la
// re-proyección materializa en esa base un modelo armado desde OTRO registro de sesiones —
// medido el 2026-09-06 contra un ledger sintético, donde borró la cuenta, el gasto fijo y el
// evento y reportó éxito. Las dos rutas son un par: separarlas es escribir en una base con la
// memoria de otra.
if (args.store) cmd.push("--store", args.store);
try {
  const out = execFileSync(process.execPath, cmd, { encoding: "utf8", cwd: join(HERE, ".."), env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  process.stdout.write(out);
} catch (e) {
  console.error("señalar: la regla se aprendió, pero el guardado al modelo falló:");
  process.stderr.write(String(e.stdout || "") + String(e.stderr || ""));
  process.exit(1);
}
console.log("\nlisto: el valor salió del documento, no de tu teclado — y quedó verificado por eso.");
process.exit(0);

/** La fecha del estado CARGADO de este archivo (por su huella), o null: sin libro, sin estado o ilegible. */
function fechaDelEstadoCargado(archivo, dbPath, etiqueta) {
  let db = null;
  try {
    db = abrirLedgerLectura(dbPath);
    const estado = estadoCargadoPorSha(db, sha256(readFileSync(archivo)));
    if (!estado) return null;
    const tarjeta = leerTarjetas(db).find((t) => etiquetasEquivalentes(t.etiqueta, etiqueta)) ?? null;
    return fechaDelMinimo({ periodo: estado.periodo, corte: Number(tarjeta?.corte), hoy: hoyLocal() });
  } catch {
    return null;
  } finally {
    db?.close();
  }
}
