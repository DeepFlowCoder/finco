#!/usr/bin/env node
// perfiles — ¿los lectores de estado de cuenta están calibrados? (SPEC-finanzas§señalar)
//
// SÓLO LECTURA sobre tus datos: abre PDFs para PROBAR reglas, nunca escribe el modelo y
// nunca imprime un valor extraído. Lo único que toca es `perfiles.json` (reglas y marcas
// de validación: texto de anclas, conteos y booleanos — cero cifras tuyas).
//
// POR QUÉ EXISTE: `señalar` re-resuelve la regla contra EL MISMO documento del que la
// aprendió. Eso prueba consistencia, no correctitud — es corregir el examen con la hoja
// que usaste para escribirlo. La prueba real es que resuelva sobre documentos que nunca
// vio, y que dé SIEMPRE EL MISMO VALOR: tasa, corte y pago son contractuales.
//
// VALIDÁ HACIA ATRÁS. Los estados de meses pasados ya existen; el del mes que viene hay
// que esperarlo. Hacia atrás no sólo es antes: es mejor prueba — N documentos en vez de
// uno, y detecta rediseños de formato a mitad del rango.
//
// APRENDER SIN MIRAR (SPEC-finanzas§señalar-A2). `señalar` elige por NÚMERO DE UNA LISTA que
// imprime el valor de cada candidato: es la puerta del capitán, y confirmar un número exige
// verlo. Acá el mismo candidato se elige por su ANCLA —el texto que el banco imprime—, que es
// lo único de un documento que este repo ya considera publicable: pasa por `anclaEsSegura` y
// por `normalizarAncla`, que BORRA los dígitos. `--anclas` las lista; `--aprender` elige una.
// Los guards no se aflojan: el elegido pasa por el MISMO `planDeSenalamiento`.
//
// Y `--aprender` NO ESCRIBE EL MODELO, a diferencia de `señalar`. Aprender a leer un banco es
// un hecho del LECTOR; meter el número al ledger es un hecho del DATO, y ése sigue siendo un
// acto del capitán con el estado delante.
//
// Uso:
//   node scripts/perfiles.mjs --estado
//   node scripts/perfiles.mjs --anclas --campo <c> --file <a.pdf> [--file <b.pdf> …] [--ocr]
//   node scripts/perfiles.mjs --aprender --emisor <id> --campo <c> --ancla "<texto>" --file <a.pdf> [--ocr]
//   node scripts/perfiles.mjs --validar --emisor <id> --file <a.pdf> --file <b.pdf> [...] [--ocr]
//   node scripts/perfiles.mjs --sin-ancla --emisor <id> --campo <c> --file <a.pdf> --file <b.pdf>
//   node scripts/perfiles.mjs --no-aplica --emisor <id> --campo <c>
//   (los campos válidos salen de lib/campos-senalables.mjs; el CLI los lista al fallar)
//
// Exit: 0 ok · 1 hay reglas sin calibrar / validación falló / no se pudo aprender · 2 uso · 3 pdftotext ausente

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { extraerPaginas, LANG_OCR } from "./lib/extraer-paginas.mjs";
import {
  resolverRegla, valorParaModelo, RE_EMISOR, candidatos, anclaEsSegura, planDeSenalamiento,
} from "./lib/pdf-anclas.mjs";
import { tipoDeCampoSenalable } from "./lib/campos-senalables.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import {
  CAMPOS_PERFIL, SIMBOLO, matrizDeCobertura, consolidarValidacion,
  marcarNoAplica, marcarSinAncla, anotarValidacion, DOCS_PARA_CALIBRAR,
  anclasCandidatas, elegirPorAncla, censoDeAnclabilidad,
} from "./lib/perfiles.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PERFILES = join(HERE, "..", "perfiles.json");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["ancla", "anclas", "aprender", "campo", "emisor", "estado", "file", "lang", "no-aplica", "ocr", "perfiles", "sin-ancla", "validar"]);

function parseArgs(argv) {
  const out = { file: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // `--anclas` es BOOLEANA y `--ancla` lleva valor. Un carácter de diferencia y efectos
    // opuestos: si `--anclas` no estuviera acá se comería el token siguiente, y el `--campo`
    // de atrás desaparecería en silencio.
    if (a === "--estado" || a === "--validar" || a === "--no-aplica" || a === "--anclas" || a === "--aprender" || a === "--sin-ancla") out[a.slice(2)] = true;
    else if (a === "--ocr") out.ocr = true;
    else if (a === "--file") out.file.push(argv[++i]);          // repetible
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`perfiles: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`perfiles: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const perfilesPath = args.perfiles || PERFILES;
const cargar = () => (existsSync(perfilesPath)
  ? JSON.parse(readFileSync(perfilesPath, "utf8"))
  : { version: 1, emisores: {} });

// ── --estado ───────────────────────────────────────────────────────────────────
if (args.estado) {
  const perfiles = cargar();
  const m = matrizDeCobertura(perfiles);
  if (m.n_emisores === 0) {
    console.log("perfiles: (vacío) — todavía no hay ningún lector aprendido.");
    console.log(`  ${existsSync(perfilesPath) ? "el archivo existe pero no tiene emisores" : `no existe ${perfilesPath}`}`);
    console.log("  empieza señalando un campo en un estado real:");
    console.log('    node scripts/señalar.mjs --file <estado.pdf> --etiqueta "<tarjeta>" --emisor <id> --campo tasa');
    process.exit(1);
  }
  console.log(`perfiles: ${m.calibradas}/${m.relevantes} celdas calibradas (${m.pct}%)`);
  console.log(`${SIMBOLO.calibrado} calibrado (probado en ≥${DOCS_PARA_CALIBRAR} documentos que NO son el de aprendizaje, mismo valor en todos)`);
  console.log(`${SIMBOLO["sin-validar"]} regla aprendida pero SIN VALIDAR — puede estar leyendo otra cosa`);
  console.log(`${SIMBOLO["sin-regla"]} nunca lo señalaste  ·  n/a este emisor no imprime ese campo`);
  console.log(`${SIMBOLO["sin-ancla"]} SE MIDIÓ y no hay ancla que IDENTIFIQUE el dato — el banco SÍ lo imprime; sigue siendo hueco\n`);

  const anchoEm = Math.max(8, ...m.filas.map((f) => f.emisor.length));
  console.log("  " + "emisor".padEnd(anchoEm) + "  " + m.campos.map((c) => c.padEnd(6)).join(""));
  for (const f of m.filas) {
    console.log("  " + f.emisor.padEnd(anchoEm) + "  " + f.celdas.map((c) => SIMBOLO[c.estado].padEnd(6)).join(""));
  }
  if (m.sin_validar) {
    console.log(`\n⚠ ${m.sin_validar} regla(s) SIN VALIDAR. Una regla que nunca se probó contra otro documento`);
    console.log("  es exactamente la que puede leer el número equivocado sin que nadie se entere.");
    console.log("  Valídalas HACIA ATRÁS, con estados de meses que ya tienes:");
    console.log("    node scripts/perfiles.mjs --validar --emisor <id> --file <mes-a>.pdf --file <mes-b>.pdf");
  }
  if (m.sin_ancla) {
    console.log(`\n⊘ ${m.sin_ancla} campo(s) MEDIDOS sin ancla posible. No es trabajo pendiente del capitán:`);
    console.log("  se probó contra documentos reales y ninguna de las anclas que existen cae en");
    console.log("  UNA sola fila, así que ninguna puede volverse regla (o no había filas seguras).");
    console.log("  El motivo y los conteos quedaron en perfiles.json, bajo `sin_ancla`.");
    console.log("    node scripts/perfiles.mjs --anclas --campo <c> --file <a.pdf>   (para re-medirlo)");
  }
  console.log(m.completo ? "\n✓ COMPLETO — todos los lectores relevantes están calibrados." : "");
  process.exit(m.completo ? 0 : 1);
}

/**
 * La extracción, UNA vez, con el mismo diagnóstico para los tres caminos que abren PDFs.
 * Aborta con exit 3 igual que antes: los motivos del extractor son de herramienta ausente
 * o documento ilegible, y los dos se arreglan afuera del repo.
 */
function leerPaginas(rutas) {
  try {
    return rutas.map((f) => ({ nombre: basename(f), paginas: extraerPaginas(f, { ocr: !!args.ocr, lang: args.lang || LANG_OCR }) }));
  } catch (e) {
    console.error(`perfiles: ABORTA — [${e.codigo || "extraccion"}] ${e.message}`);
    if (e.codigo === "sin-capa-de-texto") console.error("  Es un PDF de imagen (así los manda Santander). Vuelve a correr con --ocr.");
    if (e.codigo === "pdftotext-ausente") console.error("  brew install poppler");
    if (e.codigo === "ocr-ausente") console.error("  brew install tesseract poppler");
    if (e.codigo === "ocr-idioma-ausente") console.error("  brew install tesseract-lang   (trae 'spa'; o pasa --lang <instalado>)");
    process.exit(3);
  }
}

/**
 * Los candidatos ANCLABLES de un campo — el MISMO filtro que imprime `señalar`.
 * Que sea el mismo importa: si acá se ofreciera un ancla que allá se oculta, se aprendería
 * una regla sobre una fila que el otro camino considera insegura.
 */
function candidatosAnclables(paginas, tipo) {
  return candidatos(paginas, tipo).filter((c) => anclaEsSegura(c.contexto).ok && anclaEsSegura(c.ancla).ok);
}

/** Uso compartido: el campo tiene que ser uno que el LECTOR sepa leer de un PDF. */
function tipoDeCampoOAborta(campo, quien) {
  const tipo = tipoDeCampoSenalable(campo);
  if (!tipo) {
    console.error(`perfiles: ${quien} exige --campo de los que el lector sabe leer (${CAMPOS_PERFIL.join("|")})`);
    console.error(`  '${campo ?? "(ausente)"}' no es uno de ellos.`);
    process.exit(2);
  }
  return tipo;
}

// ── --anclas ───────────────────────────────────────────────────────────────────
// QUÉ SE PUEDE IMPRIMIR ACÁ, y por qué no es una grieta en la regla de fuga: un ANCLA es
// texto ya normalizado por `normalizarAncla` (que BORRA los dígitos) y pasado por
// `anclaEsSegura` (que corre los recognizers del gate). Es exactamente lo que este repo ya
// commitea en `perfiles.json`. Lo que NO sale de acá: el valor del candidato, su confianza,
// el contexto crudo de la fila y la página. Ni uno.
if (args.anclas) {
  const tipo = tipoDeCampoOAborta(args.campo, "--anclas");
  if (args.file.length === 0) { console.error("perfiles: --anclas exige --file <a.pdf> (repetible)"); process.exit(2); }
  for (const f of args.file) if (!existsSync(f)) { console.error(`perfiles: archivo no existe: ${f}`); process.exit(2); }

  const docs = leerPaginas(args.file);
  // Los DOS conteos, separados. «No hay tokens de esa forma» y «los hay y ninguno es
  // anclable» son diagnósticos DISTINTOS y piden trabajos distintos: el primero dice que el
  // dato no está impreso (o está sin su símbolo) y el segundo que está en una fila con
  // identificadores. Un solo cero los confunde, que es el error de siempre (`ciego`/`vacia`).
  // El censo es PURO (`censoDeAnclabilidad`) y devuelve categorías y conteos, nunca una fila.
  const censos = [];
  const porDocumento = docs.map((d) => {
    const todos = candidatos(d.paginas, tipo);
    censos.push(censoDeAnclabilidad(todos));
    return { nombre: d.nombre, candidatos: candidatosAnclables(d.paginas, tipo) };
  });
  const anclas = anclasCandidatas(porDocumento);
  const suma = (k) => censos.reduce((a, c) => a + c[k], 0);
  const tokens = suma("tokens");
  const anclables = suma("anclables");
  const soloPorElAnio = suma("solo_por_el_anio");
  const motivos = {};
  for (const c of censos) for (const [k, n] of Object.entries(c.motivos)) motivos[k] = (motivos[k] || 0) + n;
  const porQue = Object.entries(motivos).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}=${n}`).join(" ") || "ninguno";

  console.log(`perfiles --anclas: campo=${args.campo} tipo=${tipo} · ${docs.length} documento(s)`);
  console.log("  salida leak-safe: anclas y conteos. Ni un valor del documento.");
  console.log(`  tokens ${tipo}: ${tokens} · en fila anclable: ${anclables} · anclas distintas: ${anclas.length}`);
  console.log(`  por qué se descartan filas: ${porQue}`);
  if (soloPorElAnio > 0) {
    console.log(`  ⚠ de las descartadas, ${soloPorElAnio} lo son SÓLO por el AÑO de otra fecha de la misma fila.`);
    console.log("    `anclaEsSegura` rechaza toda corrida de 4+ dígitos (la defensa contra folios y");
    console.log("    números de cuenta) y un año ES una corrida de 4 dígitos. El motivo que sale");
    console.log("    dice 'esa fila lleva un identificador', y para esas filas eso es FALSO.");
    console.log("    No se afloja desde acá: el ancla va a un archivo trackeado. Es decisión del capitán.");
  }
  console.log("");
  if (anclas.length === 0) {
    if (tokens === 0) {
      console.log(`  NO HAY NINGÚN TOKEN ${tipo} en estos documentos.`);
      console.log("  El dato no está impreso con la forma que el lector reconoce — p.ej. una fecha");
      console.log("  escrita 'al 19 de julio de 2026' no es un token FECHA, y una tasa sin '%' no se");
      console.log("  distingue de un monto. Este campo NO se puede aprender de este emisor.");
    } else {
      console.log(`  Hay ${tokens} token(s) ${tipo}, pero NINGUNO cae en una fila anclable:`);
      console.log("  todas llevan identificadores (encabezado, número de cuenta, folio). Anclar ahí");
      console.log("  metería ese identificador en perfiles.json, que es un archivo trackeado.");
    }
    process.exit(1);
  }
  // HUECO DECLARADO, medido el 2026-09-16 (§señalar-A5). Un ancla pasó `anclaEsSegura`, o sea
  // los recognizers del gate — y ESA LISTA NO TIENE CLASE DE NOMBRE DE PERSONA. Sobre los 9
  // estados de amex, 10 de las 11 anclas de FECHA traen el nombre del titular, porque esas
  // filas son la cabecera que el banco repite. Hasta que el gate tenga clase de nombre, «un
  // ancla es publicable» NO es automático: se mira antes de aprenderla. Se DICE acá, donde se
  // están mirando, en vez de dejarlo en un comentario que nadie abre.
  console.log("  ⚠ ESTAS ANCLAS NO ESTÁN FILTRADAS CONTRA NOMBRES DE PERSONA: el gate no tiene");
  console.log("    esa clase de recognizer. Un ancla que traiga el nombre del titular NO se");
  console.log("    aprende — iría a perfiles.json, que se commitea. Ver SPEC-finanzas§señalar-A5.\n");
  console.log("  LA SEÑAL ES 'docs', NO 'filas': lo que el banco imprime TODOS los meses es");
  console.log("  boilerplate; lo que aparece en un mes solo es ruido, y anclar ahí aprende una");
  console.log("  regla que no resuelve el mes que viene.\n");
  console.log("  docs  filas  única  ancla");
  for (const a of anclas) {
    console.log(`  ${String(a.documentos).padStart(2)}/${String(docs.length).padEnd(2)}  ${String(a.filas).padStart(5)}  ` +
      `${a.unica ? "sí   " : "NO   "}  ${a.ancla}`);
  }
  console.log("\n  'única' = en cada documento donde aparece, cae en UNA sola fila. Un 'NO' lo");
  console.log("  rechaza `resolverRegla` después: un ancla que aparece dos veces no identifica nada.");
  console.log(`\n  para aprenderla:\n    node scripts/perfiles.mjs --aprender --emisor <id> --campo ${args.campo} --ancla "<ancla>" --file <a.pdf>`);
  process.exit(0);
}

// ── --aprender ─────────────────────────────────────────────────────────────────
// NO ES UNA SEGUNDA PUERTA NI UN JUEZ MÁS FLOJO. El candidato elegido pasa por el MISMO
// `planDeSenalamiento` que usa `señalar` — los cuatro guards, en el mismo orden. Lo único
// distinto es CÓMO se nombra el candidato: por el texto que el banco imprime, en vez de por
// un número de renglón que sólo se puede saber habiendo visto la lista con los valores.
//
// Y NO ESCRIBE EL MODELO. `señalar` termina llamando a `set-tarjeta`, porque allá el acto es
// del capitán con el estado delante y el valor nace verificado POR ESO. Acá no hay nadie
// mirando: aprender a leer un banco es un hecho del LECTOR, y meter el número al ledger es
// un hecho del DATO. Confundirlos metería un valor con sello de verificado que nadie vio.
if (args.aprender) {
  const tipo = tipoDeCampoOAborta(args.campo, "--aprender");
  if (!args.emisor || !RE_EMISOR.test(args.emisor)) {
    console.error("perfiles: --aprender exige --emisor <id> (minúsculas, dígitos y guiones)");
    console.error("  Es la bolsa donde vive la regla: sin él, la de un banco pisa la de otro.");
    process.exit(2);
  }
  if (!args.ancla) { console.error('perfiles: --aprender exige --ancla "<texto>" (míralas con --anclas)'); process.exit(2); }
  if (args.file.length !== 1) {
    console.error("perfiles: --aprender exige UN --file: se aprende de un documento y se VALIDA contra los otros.");
    console.error("  node scripts/perfiles.mjs --validar --emisor <id> --file <b.pdf> --file <c.pdf>");
    process.exit(2);
  }
  if (!existsSync(args.file[0])) { console.error(`perfiles: archivo no existe: ${args.file[0]}`); process.exit(2); }

  const [doc] = leerPaginas(args.file);
  const cands = candidatosAnclables(doc.paginas, tipo);
  const el = elegirPorAncla(cands, args.ancla);
  if (!el.ok) {
    console.error(`perfiles: RECHAZADO — [${el.motivo}${el.n ? `: ${el.n} candidatos` : ""}]`);
    if (el.motivo === "ancla-sin-candidato") {
      console.error(`  Ninguna fila anclable con un ${tipo} contiene ese texto en este documento.`);
      console.error(`  Mira las que hay:  node scripts/perfiles.mjs --anclas --campo ${args.campo} --file ${args.file[0]}`);
    }
    if (el.motivo === "ancla-ambigua-en-el-documento") {
      console.error("  Ese texto empareja varias filas. Acá NO se desempata: elegir una al azar");
      console.error("  aprende una regla sobre la fila equivocada. Pasa un ancla más larga.");
    }
    if (el.motivo === "ancla-pedida-demasiado-corta") console.error("  Menos de 4 caracteres útiles empareja media hoja.");
    process.exit(1);
  }

  const previos = cargar();
  const plan = planDeSenalamiento({ campo: args.campo, elegido: el.elegido, paginas: doc.paginas, perfiles: previos, emisor: args.emisor });
  if (!plan.ok) {
    console.error(`perfiles: RECHAZADO — [${plan.motivo}${plan.n ? `: ${plan.n} coincidencias` : ""}${plan.motivos ? ` ${plan.motivos.join(",")}` : ""}]`);
    if (plan.motivo === "ancla-no-trackeable") console.error("  Esa fila contiene algo que parece un identificador. Elige otra que diga lo mismo.");
    if (plan.motivo === "ancla-no-encontrada" || plan.motivo === "ancla-ambigua") console.error("  El ancla de esa fila no la identifica de forma única en el documento.");
    if (plan.motivo === "regla-cae-en-otro-valor") console.error("  La regla re-resuelta cae en otro valor del documento. No se guarda.");
    if (plan.motivo === "valor-no-convertible") console.error("  El valor de esa fila no se puede convertir al modelo.");
    process.exit(1);
  }

  writeFileSync(perfilesPath, `${JSON.stringify(plan.perfiles, null, 2)}\n`);
  console.log(`perfiles: REGLA APRENDIDA — campo=${args.campo} emisor=${args.emisor}   (de ${doc.nombre})`);
  console.log(`  ancla    : "${plan.regla.ancla}"`);
  console.log(`  relacion : ${plan.regla.relacion}  ·  tipo: ${plan.regla.tipo}`);
  console.log("  (se re-resolvió sobre este mismo documento y cayó en la fila del ancla ✓)");
  if (plan.reemplazada) {
    console.log(`  ⚠ REEMPLAZA la regla anterior de ${args.emisor}.${args.campo}:`);
    console.log(`      antes: "${plan.reemplazada.ancla}"  (${plan.reemplazada.relacion})`);
  }
  if (plan.otros_emisores_con_el_campo.length) {
    console.log(`  (otros emisores con regla de ${args.campo}, intactos: ${plan.otros_emisores_con_el_campo.join(", ")})`);
  }
  console.log(`\n  guardado en ${perfilesPath} (ancla, relación y tipo; ningún valor tuyo)`);
  console.log("  NO se escribió el modelo: esto enseña a LEER el banco, no mete el dato al ledger.");
  console.log("  Todavía NO está calibrada — se re-resolvió contra el documento del que salió,");
  console.log("  que es corregir el examen con la hoja del examen. La prueba es contra OTROS meses:");
  console.log(`    node scripts/perfiles.mjs --validar --emisor ${args.emisor} --file <b.pdf> --file <c.pdf>`);
  process.exit(0);
}

// ── --sin-ancla ────────────────────────────────────────────────────────────────
// REGISTRA UNA IMPOSIBILIDAD MEDIDA, y es el estado que faltaba. `sin-regla` dice «nunca lo
// señalaste» y `n/a` dice «este emisor no imprime ese campo»: los dos son FALSOS para un
// campo que el banco sí imprime y que no tiene dónde anclarse. El primero manda al capitán a
// intentar algo que se va a rechazar; el segundo cierra el hueco afirmando lo contrario de
// lo que dice el documento.
//
// NO SE DECLARA, SE MIDE: el censo corre acá, sobre los documentos que se pasan, y
// `marcarSinAncla` RECHAZA si aparece aunque sea una fila anclable. No hay forma de escribir
// esta marca sin haber mirado.
if (args["sin-ancla"]) {
  const tipo = tipoDeCampoOAborta(args.campo, "--sin-ancla");
  if (!args.emisor || !RE_EMISOR.test(args.emisor)) { console.error("perfiles: --sin-ancla exige --emisor <id>"); process.exit(2); }
  if (args.file.length < DOCS_PARA_CALIBRAR) {
    console.error(`perfiles: --sin-ancla exige al menos ${DOCS_PARA_CALIBRAR} --file: con uno solo, «no hay ancla»`);
    console.error("  puede ser un mes raro y no una propiedad del emisor.");
    process.exit(2);
  }
  for (const f of args.file) if (!existsSync(f)) { console.error(`perfiles: archivo no existe: ${f}`); process.exit(2); }

  const docs = leerPaginas(args.file);
  const censos = docs.map((d) => censoDeAnclabilidad(candidatos(d.paginas, tipo)));
  const suma = (k) => censos.reduce((a, c) => a + c[k], 0);
  const motivos = {};
  for (const c of censos) for (const [k, n] of Object.entries(c.motivos)) motivos[k] = (motivos[k] || 0) + n;
  // LA SEGUNDA MEDICIÓN (§señalar-A4): cuántas de las anclas que SÍ existen podrían volverse
  // regla. `unica` = en cada documento donde aparece, cae en UNA sola fila; si ninguna lo
  // cumple, `resolverRegla` las rechazaría a TODAS por `ancla-ambigua` y el campo es
  // inanclable aunque haya filas seguras. Se mide acá y la JUZGA `marcarSinAncla`: el CLI
  // cuenta, la función pura decide.
  const anclas = anclasCandidatas(docs.map((d) => ({ nombre: d.nombre, candidatos: candidatosAnclables(d.paginas, tipo) })));
  const censo = {
    documentos_probados: docs.length,
    tokens: suma("tokens"),
    anclables: suma("anclables"),
    descartadas: suma("descartadas"),
    motivos,
    solo_por_el_anio: suma("solo_por_el_anio"),
    // CONTEOS, no anclas: el censo va a `perfiles.json`. Un ancla es texto del documento y
    // acá no hace falta ninguna para sostener la marca — alcanza con cuántas identifican.
    anclas_distintas: anclas.length,
    anclas_identificadoras: anclas.filter((a) => a.unica).length,
    tipo,
  };

  const r = marcarSinAncla(cargar(), args.emisor, args.campo, censo, hoyLocal());
  if (!r.ok) {
    console.error(`perfiles: RECHAZADO — [${r.motivo}]`);
    if (r.motivo === "hay-anclas-que-identifican") {
      console.error(`  Hay ${censo.anclas_identificadoras} ancla(s) que caen en UNA sola fila: este campo SÍ se`);
      console.error("  puede intentar aprender, así que no se puede declarar imposible.");
      console.error(`  node scripts/perfiles.mjs --anclas --campo ${args.campo} --file <a.pdf>`);
    }
    if (r.motivo === "censo-sin-anclas-identificadoras") {
      console.error("  Hay filas anclables y no se midió si alguna IDENTIFICA el dato. Censo incompleto.");
    }
    if (r.motivo === "el-campo-ya-tiene-regla") console.error("  No se puede afirmar que no hay ancla mientras una regla lee el dato.");
    process.exit(1);
  }
  writeFileSync(perfilesPath, `${JSON.stringify(r.perfiles, null, 2)}\n`);
  console.log(`perfiles: ${args.emisor}.${args.campo} marcado ⊘ SIN ANCLA — medido sobre ${docs.length} documento(s).`);
  console.log(`  tokens ${tipo}: ${censo.tokens} · en fila anclable: ${censo.anclables}`);
  console.log(`  anclas distintas: ${censo.anclas_distintas} · de ellas, identifican UNA fila: ${censo.anclas_identificadoras}`);
  console.log(`  motivos: ${Object.entries(motivos).map(([k, n]) => `${k}=${n}`).join(" ") || "ninguno"}`);
  if (censo.solo_por_el_anio) console.log(`  de esas, ${censo.solo_por_el_anio} lo son por un token con FORMA de fecha que no es una fecha`);
  if (censo.anclables > 0) {
    console.log("  LA IMPOSIBILIDAD NO ES «no hay dónde anclar»: hay filas seguras, y NINGUNA de sus");
    console.log("  anclas cae en una sola fila por documento, así que ninguna puede volverse regla.");
  }
  console.log("\n  ⊘ NO es ✓ y NO es n/a: el campo sigue sin lector y sigue contando como hueco.");
  console.log("  Lo que cambia es que ahora el hueco dice POR QUÉ, y con qué se midió.");
  process.exit(0);
}

// ── --no-aplica ────────────────────────────────────────────────────────────────
if (args["no-aplica"]) {
  if (!args.emisor || !args.campo) { console.error(`perfiles: uso: --no-aplica --emisor <id> --campo ${CAMPOS_PERFIL.join("|")}`); process.exit(2); }
  const r = marcarNoAplica(cargar(), args.emisor, args.campo);
  if (!r.ok) { console.error(`perfiles: RECHAZADO — [${r.motivo}]`); process.exit(1); }
  writeFileSync(perfilesPath, `${JSON.stringify(r.perfiles, null, 2)}\n`);
  console.log(`perfiles: ${args.emisor}.${args.campo} marcado n/a — ese emisor no imprime ese campo.`);
  console.log("  (si había una regla para ese campo, se retiró: no puede estar leyendo lo correcto)");
  process.exit(0);
}

// ── --validar ──────────────────────────────────────────────────────────────────
if (args.validar) {
  if (!args.emisor || !RE_EMISOR.test(args.emisor) || args.file.length === 0) {
    console.error("perfiles: uso: --validar --emisor <id> --file <a.pdf> --file <b.pdf> [...]");
    console.error("  --file es REPETIBLE. Pasa estados de MESES DISTINTOS, y que ninguno sea");
    console.error("  el que usaste para aprender la regla: validarse contra sí misma no prueba nada.");
    process.exit(2);
  }
  const perfiles = cargar();
  const cfg = perfiles.emisores?.[args.emisor];
  if (!cfg || !(cfg.reglas || []).length) { console.error(`perfiles: el emisor '${args.emisor}' no tiene reglas.`); process.exit(1); }
  for (const f of args.file) if (!existsSync(f)) { console.error(`perfiles: archivo no existe: ${f}`); process.exit(2); }
  if (args.file.length < DOCS_PARA_CALIBRAR) {
    console.log(`⚠ pasaste ${args.file.length} documento(s). Con menos de ${DOCS_PARA_CALIBRAR} no hay con qué comparar,`);
    console.log("  así que se puede reportar una falla pero NUNCA promover a calibrado.\n");
  }

  // Parsear cada PDF una sola vez y probar TODAS las reglas contra él.
  //
  // La extracción pasa por la MISMA puerta que `señalar` e `ingesta-pdf`. Tenía su propia
  // copia, y eso hacía imposible validar un emisor de PDFs de imagen: la regla se podía
  // aprender con `señalar --ocr` y después acá nunca resolvía, así que Santander jamás
  // iba a llegar a CALIBRADO. Un validador que no puede leer lo que el aprendiz sí leyó
  // no valida: reprueba por no saber mirar.
  const docs = leerPaginas(args.file);
  if (args.ocr) {
    // Y acá importa el doble: validar por OCR prueba que la regla resuelve sobre una
    // LECTURA reproducible, no sobre el documento. Que dé el mismo valor en N documentos
    // sigue siendo la prueba — y ahora además prueba que el OCR es estable entre meses.
    console.log("perfiles: validando sobre lectura por OCR, no sobre capa de texto.\n");
  }
  console.log(`perfiles: validando '${args.emisor}' contra ${docs.length} documento(s)\n`);

  let out = perfiles;
  let algoFalla = false;
  const hoy = hoyLocal();

  for (const regla of cfg.reglas) {
    const resultados = docs.map((d) => {
      const r = resolverRegla(d.paginas, regla);
      if (!r.ok) return { documento: d.nombre, ok: false, motivo: r.motivo };
      const v = valorParaModelo(regla.campo, r.valor);
      if (v == null) return { documento: d.nombre, ok: false, motivo: "valor-no-convertible" };
      return { documento: d.nombre, ok: true, valor: v };
    });
    // consolidar recibe los valores y devuelve SÓLO agregados: acá abajo ya no existen.
    const c = consolidarValidacion(resultados, regla.campo);

    const sello = c.calibrado ? "✓ CALIBRADO" : "~ NO CALIBRADO";
    console.log(`  ${regla.campo.padEnd(6)} ${sello}   [campo ${c.semantica}]`);
    console.log(`         resolvió en ${c.resolvieron}/${c.documentos_probados} · valores distintos: ${c.valores_distintos}`);
    if (c.semantica === "variable" && c.resolvieron > 1 && !c.coinciden && c.plausible) {
      console.log("         el valor cambia entre meses, y para este campo eso es NORMAL:");
      console.log("         una tasa variable se mueve. Los valores son plausibles y del mismo orden.");
    }
    if (c.semantica === "estable" && c.resolvieron > 1 && !c.coinciden) {
      console.log("         ⚠ el valor CAMBIA entre meses y este campo NO puede cambiar.");
      console.log("           La regla está leyendo otra cosa. Vuelve a señalarla con otra ancla.");
    }
    if (c.semantica === "variable" && !c.plausible && c.resolvieron > 0) {
      if (!c.en_rango) console.log("         ⚠ algún valor cae FUERA del rango plausible del campo (¿el ancla se deslizó a una promoción de 0%?).");
      if (!c.mismo_orden) console.log("         ⚠ los valores difieren en más del doble. Una tasa variable se mueve en puntos, no se duplica.");
      console.log("           Vuelve a señalarla con otra ancla.");
    }
    for (const f of c.documentos_que_fallaron) {
      const ayuda = f.motivo === "ancla-ambigua" ? "el ancla aparece varias veces en esa hoja → elige un ancla más específica"
        : f.motivo === "ancla-no-encontrada" ? "el banco cambió ese texto (¿rediseño del estado?) → señala de nuevo sobre ese mes"
        : "el valor no se pudo convertir al modelo";
      console.log(`         ✗ ${f.documento}: ${f.motivo} — ${ayuda}`);
    }
    if (!c.calibrado) algoFalla = true;

    const a = anotarValidacion(out, args.emisor, regla.campo, c, hoy);
    if (a.ok) out = a.perfiles;
  }

  writeFileSync(perfilesPath, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`\n  resultado guardado en ${perfilesPath} (anclas, conteos y booleanos; ningún valor tuyo)`);
  console.log("  vista general: node scripts/perfiles.mjs --estado");
  process.exit(algoFalla ? 1 : 0);
}

console.error("perfiles: uso:");
console.error("  --estado");
console.error("  --anclas   --campo <c> --file <a.pdf> [--file <b.pdf> …]");
console.error('  --aprender --emisor <id> --campo <c> --ancla "<texto>" --file <a.pdf>');
console.error("  --validar  --emisor <id> --file <a.pdf> --file <b.pdf> [...]");
console.error("  --sin-ancla --emisor <id> --campo <c> --file <a.pdf> --file <b.pdf>");
console.error("  --no-aplica --emisor <id> --campo <c>");
console.error(`  campos: ${CAMPOS_PERFIL.join(" | ")}`);
process.exit(2);
