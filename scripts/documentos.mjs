#!/usr/bin/env node
// documentos — el REGISTRO de pólizas y contratos (SPEC-finanzas§documentos-2; PR 3 de
// §documentos-PR). El atajo del capitán es `sh ops/documentos.sh`.
//
// EL TRATO, el mismo de los estados de cuenta: el capitán tira TODO en `data/documentos/_bandeja/`
// sin renombrar. `ordenar` PROPONE el tipo de cada uno por el vocabulario público del papel (en
// TODAS sus páginas), pregunta, y si el capitán confirma tipo Y sujeto lo MUEVE a la carpeta del
// sujeto y lo registra por su huella. Lo que no clasifica con certeza SE QUEDA en la bandeja y lo
// dice: dos tipos o ninguno, sin capa de texto, sin sujeto. Mueve, no copia ni borra; nunca
// sobrescribe (sufija ante colisión).
//
// Subcomandos:
//   plan       qué hay en la bandeja, en las carpetas y en el registro (NO escribe; default)
//   ordenar    bandeja → carpeta del sujeto → registro, preguntando tipo y sujeto
//   registrar  registra lo que el capitán YA puso en la carpeta de un sujeto (la carpeta ES el sujeto)
//   retirar <#> saca un documento del registro: deja huella y BORRA las marcas que lo citan
//   vencidos   las vigencias por sujeto: vencido · por-vencer · vigente · sin-vigencia (NO escribe)
//   leer <#>   LEE un documento registrado (PR 4): propone cada campo desde el papel, el capitán
//              confirma en su terminal, y escribe por las puertas de siempre (`set-*` sin fuente +
//              `verificar marcar --fecha <del documento> --nota <huella>`, D-C (a))
//
// PRIVACIDAD (§documentos-7): el NOMBRE de un archivo puede llevar un folio o un número de póliza.
// Por eso sale SÓLO por `/dev/tty` (`escribirEnPantalla`), nunca por stdout ni stderr: un `> log`,
// un `| tee` o el agente no lo ven. `ordenar` y `registrar` muestran el nombre para que el capitán
// sepa QUÉ confirma, así que sin terminal se NIEGAN (exit 3) antes de tocar nada; `plan` y
// `retirar` lo muestran si hay pantalla y si no, siguen con conteos. Por stdout salen conteos,
// tipos, sujetos (`entidad|etiqueta`), legibilidad y motivos. El texto del documento se usa para
// proponer un tipo y se descarta.
//
// `leer` es más estricto todavía (§documentos-7): el VALOR de cada campo y el CONTEXTO de su fila
// (que en una carátula puede llevar un nombre) salen SÓLO por `/dev/tty`; por stdout salen campos,
// fuentes, fechas de marca, conteos y motivos. Al agente vuelve «listo · campo · fuente · fecha de
// la marca», nunca el valor. Ningún ancla se aprende ni se escribe en `perfiles.json` (D-D (a)):
// los rótulos viven en `lib/documento-campos.mjs`, vocabulario público.
//
// Uso:
//   node scripts/documentos.mjs [plan] [--raiz <dir>] [--db <ruta>]
//   node scripts/documentos.mjs ordenar [--raiz <dir>] [--db <ruta> --store <ruta>]
//   node scripts/documentos.mjs registrar [--raiz <dir>] [--db <ruta>]
//   node scripts/documentos.mjs retirar <#> [--motivo "<texto>"] [--db <ruta>]
//   node scripts/documentos.mjs vencidos [--db <ruta>] [--hoy AAAA-MM-DD]
//   node scripts/documentos.mjs leer <#> [--ocr] [--dpi N] [--raiz <dir>] [--db <ruta> --store <ruta>]
//
// Exit: 0 ok · 1 algo se quedó (ordenar/registrar) o rechazo · 2 uso · 3 sin terminal · 4 hay vencidos

import { createInterface } from "node:readline";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { openLedger, abrirLedgerLectura, migrate, exigirEscrituraSegura, insertDocumento, retirarDocumento, leerDocumentos, fijarVigenciaDeDocumento, filaDeEntidad } from "./lib/ledger.mjs";
import { escribirEnPantalla } from "./lib/pantalla.mjs";
import { nombreLibre } from "./lib/clasificar-estado.mjs";
import { exigirDbStoreParejos, registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { lineasQueExceden } from "./lib/plan-verificacion.mjs";
import {
  BANDEJA, ENTIDAD_DE_TIPO, tiposDeEntidad, carpetaDeSujeto, planDeDocumentos, vencimientosDeDocumentos,
  lineasPlanDocumentos, comandosDePlanDocumentos, motivoLegible, INVOCACION_DOCUMENTOS,
} from "./lib/documentos.mjs";
import { archivosDeDocumentos, registroDelLibro, leerDocumentosDeDisco, pdfsBajo } from "./lib/documentos-disco.mjs";
import { tipoSeLee, planDeLectura, valorDeToken, igualAlModelo, actosDeEscritura } from "./lib/documento-campos.mjs";
import { NOMBRES_DE_ESTADO, soloDiferencia } from "./lib/dato-resolucion.mjs";
import { extraerPaginas, LANG_OCR } from "./lib/extraer-paginas.mjs";
import { UMBRAL_DUDA } from "./lib/ocr-tsv.mjs";
import { sha256 } from "./lib/custodia.mjs";
import { columnaDeCampo } from "./lib/verificacion.mjs";
import { acompananteDeCampo } from "./lib/plan-verificacion.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const MIGRATIONS = join(ROOT, "db", "migrations");

// LISTA BLANCA (AGENTS.md): lo que no está acá se RECHAZA nombrado, exit 2.
const BANDERAS = new Set(["db", "store", "raiz", "hoy", "motivo", "ocr", "dpi"]);
const BOOLEANAS = new Set(["ocr"]);
const SUBCOMANDOS = ["plan", "ordenar", "registrar", "retirar", "vencidos", "leer"];

const args = parseArgsCLI("documentos", process.argv.slice(2), BOOLEANAS, BANDERAS);
const sub = args._[0] ?? "plan";
if (!SUBCOMANDOS.includes(sub)) {
  console.error(`documentos: subcomando no reconocido '${sub}' (${SUBCOMANDOS.join(" | ")})`);
  process.exit(2);
}
const raiz = args.raiz ?? rutaHogar(join("data", "documentos"), ROOT);
const dbPath = args.db ?? rutaHogar(join("data", "base_datos", "ledger.sqlite"), ROOT);
const storePath = args.store ?? rutaHogar(join("data", "onboarding", "sesiones.jsonl"), ROOT);
const HOY = args.hoy ?? hoyLocal();
if (!/^\d{4}-\d{2}-\d{2}$/.test(HOY)) { console.error("documentos: --hoy debe ser AAAA-MM-DD"); process.exit(2); }
const AHORA = new Date().toISOString();

/** Un lector de renglones de stdin que entiende EOF: una pregunta sin respuesta es un NO. */
function lectorDeLineas() {
  const rl = createInterface({ input: process.stdin, terminal: false });
  const cola = [];
  const esperan = [];
  let fin = false;
  rl.on("line", (l) => (esperan.length ? esperan.shift()(l) : cola.push(l)));
  rl.on("close", () => { fin = true; while (esperan.length) esperan.shift()(null); });
  return {
    preguntar(texto) {
      process.stdout.write(texto);
      if (cola.length) return Promise.resolve(cola.shift());
      if (fin) return Promise.resolve(null);
      return new Promise((r) => esperan.push(r));
    },
    cerrar() { rl.close(); },
  };
}
const esSi = (r) => ["s", "si", "sí"].includes(String(r ?? "").trim().toLowerCase());

/** El nombre de un archivo, en la pantalla del capitán y en ningún otro lado. */
const enPantalla = (texto) => escribirEnPantalla(texto);

/** Los subcomandos que muestran nombres para que el capitán confirme exigen terminal. */
function exigirPantalla(quien) {
  const que = quien === "leer" ? "los valores" : "los nombres de archivo";
  const r = enPantalla(`documentos ${quien} — ${que} salen sólo en esta pantalla`);
  if (r.ok) return;
  if (quien === "leer") {
    console.error(`documentos leer: ABORTA — [${r.motivo}] hay que VER el valor de cada campo para confirmarlo,`);
    console.error("  y el valor no sale por stdout. No se leyó ni se escribió nada.");
  } else {
    console.error(`documentos ${quien}: ABORTA — [${r.motivo}] hay que VER el nombre de cada archivo para confirmarlo,`);
    console.error("  y el nombre no sale por stdout (puede llevar un folio). No se tocó nada.");
  }
  process.exit(3);
}

function abrirEscritura() {
  exigirEscrituraSegura(dbPath, "documentos");
  const db = openLedger(dbPath);
  migrate(db, MIGRATIONS);
  return db;
}

// ─── plan (NO escribe) ──────────────────────────────────────────────────────────────────────
if (sub === "plan") {
  if (!existsSync(raiz)) {
    console.log("documentos: todavía no existe el árbol de documentos.");
    console.log("  la bandeja nace con: sh ops/documentos.sh ordenar");
  }
  const d = leerDocumentosDeDisco({ raiz, dbPath, hoy: HOY });
  const exceden = lineasQueExceden(comandosDePlanDocumentos(d.plan));
  if (exceden.length) {
    console.error(`documentos plan: ABORTA — ${exceden.length} línea(s) pegable(s) pasan de 40 columnas.`);
    process.exit(2);
  }
  if (!d.ledger) console.log("⊘ sin libro: el registro no se pudo leer (ciego ≠ vacío)\n");
  for (const l of lineasPlanDocumentos(d.plan)) console.log(l);
  // Los NOMBRES, con el mismo número que el plan les puso, sólo si hay pantalla.
  const nombres = [
    ...d.plan.bandeja.map((b, i) => `  bandeja ${i + 1}: ${b.archivo}`),
    ...d.plan.sinRegistrar.map((s, i) => `  sin registrar ${i + 1}: ${s.dir}/${s.archivo}`),
    ...d.plan.registrados.map((r) => `  #${r.id}: ${r.archivo}`),
  ];
  if (nombres.length && enPantalla(["los nombres (sólo en esta pantalla):", ...nombres].join("\n")).ok) {
    console.log("\n(los nombres de archivo salieron sólo en tu pantalla)");
  }
  process.exit(0);
}

// ─── vencidos (NO escribe) ──────────────────────────────────────────────────────────────────
if (sub === "vencidos") {
  if (!existsSync(dbPath)) { console.log("⊘ sin libro: no puedo decir qué venció (ciego ≠ vigente)"); process.exit(0); }
  const db = abrirLedgerLectura(dbPath);
  const vs = vencimientosDeDocumentos(leerDocumentos(db), HOY);
  db.close();
  console.log(`documentos vencidos — al ${HOY} (de cada sujeto manda su documento más nuevo)`);
  if (!vs.length) console.log("  ningún documento con vigencia registrado");
  for (const v of vs) {
    const cuando = v.hasta ? ` · hasta ${v.hasta.slice(0, 7)}` : "";
    console.log(`  ${v.estado.padEnd(12)} ${v.entidad}|${v.etiqueta}${cuando}`);
    console.log(`               ${v.tipos.join(", ")} · ${v.documentos} documento(s)`);
  }
  const sinVig = vs.filter((v) => v.estado === "sin-vigencia").length;
  if (sinVig) console.log(`\n  ${sinVig} sin vigencia leída: no sé si vencieron (la vigencia la escribe la lectura del documento)`);
  process.exit(vs.some((v) => v.estado === "vencido") ? 4 : 0);
}

// ─── retirar ────────────────────────────────────────────────────────────────────────────────
if (sub === "retirar") {
  registrarInvocacionEscritura("documentos retirar", { entidad: "documento", recursos: [dbPath] });
  const id = Number(args._[1]);
  if (!Number.isInteger(id) || id < 1) { console.error("documentos retirar: uso — retirar <#> (el # que imprime el plan)"); process.exit(2); }
  const db = abrirEscritura();
  const doc = leerDocumentos(db).find((x) => x.id === id);
  if (!doc) { console.error(`documentos retirar: RECHAZADO — [no-encontrado] #${id}`); process.exit(1); }
  const io = lectorDeLineas();
  console.log(`retirar #${doc.id} · ${doc.tipo} · ${doc.sujeto_entidad}|${doc.sujeto_etiqueta}`);
  enPantalla(`  #${doc.id}: ${doc.archivo}`);
  const motivo = String(args.motivo ?? (await io.preguntar("  motivo del retiro: ")) ?? "").trim();
  if (!motivo) { io.cerrar(); console.error("documentos retirar: RECHAZADO — [motivo-obligatorio] la huella no nace vacía"); process.exit(1); }
  const ok = esSi(await io.preguntar("  ¿retirarlo del registro? (el archivo se queda en disco) [s/N]: "));
  io.cerrar();
  if (!ok) { console.log("documentos retirar: cancelado. No se tocó nada."); process.exit(0); }
  const r = retirarDocumento(db, { id, motivo, retirado_en: AHORA });
  if (!r.ok) { console.error(`documentos retirar: RECHAZADO — [${r.motivo}] #${id}`); process.exit(1); }
  console.log(`✓ retirado #${r.id} · ${r.tipo} · ${r.sujeto_entidad}|${r.sujeto_etiqueta} · ${r.marcas_borradas} marca(s) que lo citaban, borrada(s)`);
  console.log("  el archivo sigue en su carpeta: retirar del registro no es borrar del disco.");
  process.exit(0);
}

// ─── leer <#> (escribe por las puertas de siempre; exige pantalla) ──────────────────────────
// SPEC-finanzas§documentos-3: leer el PDF, PROPONER un valor por campo, CONFIRMAR en la terminal
// del capitán. Una pregunta por campo, sin bucle de reintentos: lo que no se confirma queda como
// hueco nombrado (`campo-no-leido`) y el plan de verificación ya sabe mandarlo a teclear.
if (sub === "leer") {
  registrarInvocacionEscritura("documentos leer", { entidad: "documento", recursos: [dbPath, storePath] });
  const id = Number(args._[1]);
  if (!Number.isInteger(id) || id < 1) { console.error("documentos leer: uso — leer <#> [--ocr] [--dpi N] (el # que imprime el plan)"); process.exit(2); }
  if (args.dpi != null && !(Number.isInteger(Number(args.dpi)) && Number(args.dpi) >= 72 && Number(args.dpi) <= 1200)) {
    console.error("documentos leer: --dpi debe ser un entero entre 72 y 1200"); process.exit(2);
  }
  exigirDbStoreParejos(args, { quien: "documentos leer" });
  exigirPantalla("leer");
  const db = abrirEscritura();
  const doc = leerDocumentos(db).find((x) => x.id === id);
  if (!doc) { console.error(`documentos leer: RECHAZADO — [no-encontrado] #${id}`); process.exit(1); }
  if (!tipoSeLee(doc.tipo)) {
    console.error(`documentos leer: RECHAZADO — [solo-registro] #${id} es ${doc.tipo}: en v1 sólo se registra (su lectura es otro acto)`);
    process.exit(1);
  }
  const reg = registroDelLibro(db);
  const c = carpetaDeSujeto(doc.sujeto_entidad, doc.sujeto_etiqueta, reg.modelo);
  // EL ARCHIVO SE ENCUENTRA POR SU HUELLA, no por su nombre: se lee exactamente lo que se registró.
  // Primero en la carpeta de su sujeto; si se movió, en todo el árbol.
  const porHuella = (dir) => pdfsBajo(dir).find((r) => sha256(readFileSync(r)) === doc.origen_sha256) ?? null;
  const ruta = (c.ok ? porHuella(join(raiz, c.carpeta)) : null) ?? porHuella(raiz);
  if (!ruta) {
    console.error(`documentos leer: RECHAZADO — [sin-archivo] #${id}: ningún PDF del árbol tiene su huella`);
    process.exit(1);
  }
  let paginas;
  try {
    paginas = extraerPaginas(ruta, { ocr: args.ocr === true, lang: LANG_OCR, dpi: args.dpi ? Number(args.dpi) : undefined });
  } catch (e) {
    console.error(`documentos leer: ABORTA — [${e.codigo || "extraccion"}] #${id}`);
    if (e.codigo === "sin-capa-de-texto") console.error(`  es un PDF de imagen: pide el OCR a propósito — ${INVOCACION_DOCUMENTOS} leer ${id} ocr`);
    if (e.codigo === "pdftotext-ausente") console.error("  brew install poppler");
    if (e.codigo === "ocr-ausente") console.error("  brew install tesseract poppler");
    if (e.codigo === "ocr-idioma-ausente") console.error("  brew install tesseract-lang   (trae 'spa')");
    process.exit(1);
  }
  const plan = planDeLectura(paginas, doc.tipo);
  console.log(`documentos leer #${doc.id} · ${doc.tipo} · ${doc.sujeto_entidad}|${doc.sujeto_etiqueta} · ${plan.campos.length} campo(s)`);
  if (args.ocr === true) console.log("  leído por OCR: los valores son una LECTURA, no el documento. Mira el papel antes de aceptar.");
  console.log("  el valor de cada campo sale SÓLO en tu pantalla; acá contestas.");
  const io = lectorDeLineas();
  const dudosa = (cand) => cand.conf != null && cand.conf < UMBRAL_DUDA;
  const confirmados = {};
  const noLeidos = [];
  for (const [k, p] of plan.campos.entries()) {
    const def = p.def;
    console.log(`\n[${k + 1}/${plan.campos.length}] ${def.campo}`);
    if (p.estado === "ninguno") { noLeidos.push({ campo: def.campo, motivo: "sin-candidatos" }); console.log("  · el documento no trae ningún valor de esa forma"); continue; }
    // Lo que el modelo YA tiene, para decir `≠ modelo` (en la pantalla: ni el valor ni la diferencia
    // salen por acá).
    const fila = def.entidad ? filaDeEntidad(db, def.entidad, doc.sujeto_etiqueta) : null;
    const delModelo = fila ? fila[columnaDeCampo(def.entidad, def.campo)] : null;
    const nota = (cand) => {
      const igual = igualAlModelo(def.tipo, valorDeToken(def.tipo, cand.valor), delModelo);
      return `${dudosa(cand) ? ` ⚠ OCR ${Math.round(cand.conf)}%` : ""}${igual === false ? "  ≠ modelo (escribir lo reemplaza)" : igual === true ? "  = modelo" : ""}`;
    };
    let elegido = null;
    if (p.estado === "unico") {
      const ctx = p.propuesta.contexto.length > 70 ? `${p.propuesta.contexto.slice(0, 67)}…` : p.propuesta.contexto;
      enPantalla(`  ${def.campo}: ${p.propuesta.valor}${nota(p.propuesta)}\n     ← ${ctx}`);
      if (esSi(await io.preguntar("  ¿es ése el valor impreso? [s/N]: "))) elegido = p.propuesta;
      else { noLeidos.push({ campo: def.campo, motivo: "no-confirmado" }); continue; }
    } else {
      enPantalla([`  ${def.campo}: ${p.lista.length} candidato(s), ninguno es EL del rótulo`,
        ...p.lista.map((cand, i) => {
          const ctx = cand.contexto.length > 60 ? `${cand.contexto.slice(0, 57)}…` : cand.contexto;
          return `  ${String(i + 1).padStart(3)}. ${cand.valor}${nota(cand)}  ← ${ctx || "(sin texto)"}`;
        })].join("\n"));
      console.log(`  ${p.lista.length} candidato(s) en tu pantalla [${p.motivo}]`);
      const n = Number(String((await io.preguntar(`  número de la lista [1-${p.lista.length}], o 0 si el documento no lo trae: `)) ?? "").trim());
      if (!Number.isInteger(n) || n < 1 || n > p.lista.length) { noLeidos.push({ campo: def.campo, motivo: n === 0 ? "no-lo-trae" : "sin-eleccion" }); continue; }
      elegido = p.lista[n - 1];
    }
    // La confianza del OCR deja de ser un dato interno JUSTO acá (la regla de `señalar`): un valor
    // dudoso pide una segunda respuesta, y Enter o EOF son NO.
    if (dudosa(elegido) && !esSi(await io.preguntar(`  ⚠ el OCR dudó (< ${UMBRAL_DUDA}%): ¿coincide EXACTO con lo impreso? [s/N]: `))) {
      noLeidos.push({ campo: def.campo, motivo: "lectura-dudosa-no-confirmada" }); continue;
    }
    const valor = valorDeToken(def.tipo, elegido.valor);
    if (valor == null) { noLeidos.push({ campo: def.campo, motivo: "valor-no-convertible" }); console.log("  · no lo pude convertir al modelo"); continue; }
    confirmados[def.campo] = valor;
    console.log("  ✓ confirmado");
  }
  // EL ACOMPAÑANTE (§CAT-4): un CAT no se escribe sin su supuesto. Lo TECLEA el capitán (no sale del
  // papel: §documentos-7, ninguna cadena leída llega al ledger); vacío si la tarjeta ya lo tiene.
  const acompanantes = {};
  for (const campo of Object.keys(confirmados)) {
    const def = plan.campos.find((x) => x.def.campo === campo).def;
    const comp = def.entidad ? acompananteDeCampo(def.entidad, campo) : null;
    if (!comp) continue;
    const r = String((await io.preguntar(`\n  ${campo} no se escribe solo — ${comp.pregunta} (vacío si ya lo tiene): `)) ?? "").trim();
    if (r) acompanantes[campo] = r;
  }
  io.cerrar();

  const a = actosDeEscritura({ tipo: doc.tipo, etiqueta: doc.sujeto_etiqueta, confirmados, sha: doc.origen_sha256, acompanantes });
  if (!a.ok) { console.error(`documentos leer: RECHAZADO — [${a.motivo}] #${id}`); process.exit(1); }
  const par = args.db ? ["--db", dbPath, "--store", storePath] : [];
  const correr = (script, argv, input) => spawnSync(process.execPath, [join(HERE, script), ...argv], {
    encoding: "utf8", input: input ?? "", stdio: ["pipe", "pipe", "pipe"],
  });
  // Del hijo sólo se repite su RECHAZO (categorías entre corchetes): su stdout no se reenvía.
  const motivoDe = (r) => (String(r.stderr ?? "").match(/\[([a-z0-9,:-]+)\]/)?.[1]) ?? `exit ${r.status}`;
  console.log("\nescribiendo por las puertas de siempre (set-* sin fuente + verificar marcar):");
  let fallos = 0;
  let sinFecha = 0;
  for (const acto of a.actos) {
    if (!acto.set) { sinFecha++; console.log(`  · no escrito · ${acto.campo} · [${acto.sin_marca}] el papel no dio su fecha: contéstalo en la ficha`); continue; }
    const entreFuentes = acto.sin_marca === "resuelto-entre-fuentes";
    const r = correr("onboarding-mantenimiento.mjs", [...acto.set, ...(entreFuentes ? ["--json"] : []), ...par], acto.stdin);
    let acuse = null;
    if (entreFuentes) try { acuse = JSON.parse(String(r.stdout).trim().split("\n").at(-1)); } catch { /* acuse ilegible: se dice «?» */ }
    // I6: un papel que deja su dato en diferencia sale ≠ 0 (el dato no cambió), pero SÍ se guardó.
    if (r.status !== 0 && !soloDiferencia(acuse)) { fallos++; console.log(`  ✗ ${acto.campo} · ${acto.entidad} · la puerta lo rechazó [${motivoDe(r)}]`); continue; }
    if (entreFuentes) {
      const dato = acuse?.datos?.find((d) => d.campo === acto.campo) ?? null;
      console.log(`  ✓ observado · ${acto.campo} · ${a.fuente} · ${a.fecha_de_marca} → ${dato ? NOMBRES_DE_ESTADO[dato.estado] : "?"}`);
      continue;
    }
    if (!acto.marca) { console.log(`  ✓ escrito · ${acto.campo} · sin marca [${acto.sin_marca}]`); continue; }
    const m = correr("verificar.mjs", [...acto.marca, ...(args.db ? ["--db", dbPath] : [])]);
    if (m.status !== 0) { fallos++; console.log(`  ✗ ${acto.campo} · escrito, pero la marca se rechazó [${motivoDe(m)}]`); continue; }
    console.log(`  ✓ listo · ${acto.campo} · ${a.fuente} · marca ${a.fecha_de_marca}`);
  }
  for (const n of noLeidos) console.log(`  · no leído · ${n.campo} · [campo-no-leido: ${n.motivo}]`);
  // La vigencia del REGISTRO (la que juzga `vencidos`): sólo lo confirmado, nunca un hueco pisado.
  const vig = {};
  if (a.vigencia.desde) vig.vigencia_desde = a.vigencia.desde;
  if (a.vigencia.hasta) vig.vigencia_hasta = a.vigencia.hasta;
  if (Object.keys(vig).length && fijarVigenciaDeDocumento(db, { id, ...vig })) {
    console.log(`  ✓ vigencia del registro #${id}: ${Object.keys(vig).map((x) => x.replace("vigencia_", "")).join(" y ")}`);
  }
  if (!a.fecha_de_marca && a.actos.some((x) => x.sin_marca === "sin-fecha-del-documento")) {
    console.log("  sin la fecha del documento no hay marca: el valor quedó escrito y SIN verificar (sellar con hoy mentiría).");
  }
  console.log(`\ndocumentos leer #${id}: ${a.actos.length - fallos - sinFecha} escrito(s) · ${noLeidos.length} no leído(s) · ${fallos} rechazado(s)`);
  if (noLeidos.length) console.log("  lo no leído se cierra tecleándolo del papel: sh ops/verificar.sh");
  process.exit(fallos ? 1 : 0);
}

// ─── ordenar · registrar (escriben; exigen pantalla) ────────────────────────────────────────
registrarInvocacionEscritura(`documentos ${sub}`, { entidad: "documento", recursos: [dbPath] });
if (sub === "ordenar") exigirDbStoreParejos(args, { quien: "documentos ordenar" });
exigirPantalla(sub);
const db = abrirEscritura();
const io = lectorDeLineas();
let registro = registroDelLibro(db);

/** Alta de un seguro en el acto, por la MISMA puerta de siempre (`set-seguro`). */
function altaDeSeguro(etiqueta, tipo) {
  const r = spawnSync(process.execPath, [
    join(HERE, "onboarding-mantenimiento.mjs"), "set-seguro",
    "--etiqueta", etiqueta, "--tipo", tipo.replace(/^poliza-/, ""), "--estado", "contratado",
    "--fuente", "declarado",
    ...(args.db ? ["--db", dbPath, "--store", storePath] : []),
  ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (r.status !== 0) {
    console.log(`  ✗ el alta del seguro se rechazó (exit ${r.status}):`);
    for (const l of String(r.stderr ?? "").split("\n").filter(Boolean).slice(0, 4)) console.log(`    ${l}`);
    return false;
  }
  registro = registroDelLibro(db);
  return true;
}

/** El sujeto, elegido de las etiquetas del modelo (o dado de alta, si es un seguro). */
async function elegirSujeto(entidad, tipo) {
  const filas = registro.modelo[entidad] ?? [];
  if (!filas.length && entidad !== "seguro") {
    console.log(`  no hay ningún ${entidad} en el modelo: dalo de alta y vuelve a correr esto`);
    return null;
  }
  console.log(`  ¿de qué ${entidad} es?`);
  filas.forEach((f, i) => console.log(`    ${i + 1}) ${f.etiqueta}`));
  if (entidad === "seguro") console.log("    a) dar de alta uno nuevo");
  console.log("    0) ninguno: se queda");
  const r = String((await io.preguntar("  número: ")) ?? "").trim();
  if (entidad === "seguro" && r.toLowerCase() === "a") {
    const etq = String((await io.preguntar("  etiqueta del seguro nuevo (corta, sin datos): ")) ?? "").trim();
    if (!etq || etq.includes("/")) { console.log("  etiqueta vacía o con «/»: se queda"); return null; }
    return altaDeSeguro(etq, tipo) ? etq : null;
  }
  const n = Number(r);
  return Number.isInteger(n) && n >= 1 && n <= filas.length ? filas[n - 1].etiqueta : null;
}

/** El tipo de un archivo cuya carpeta YA dice la entidad: se confirma la propuesta o se elige. */
async function elegirTipo(entidad, propuesta) {
  const posibles = tiposDeEntidad(entidad);
  if (propuesta?.ok && posibles.includes(propuesta.tipo)) {
    return esSi(await io.preguntar(`  el vocabulario propone ${propuesta.tipo}. ¿es eso? [s/N]: `)) ? propuesta.tipo : null;
  }
  console.log(`  el vocabulario no propone un tipo de ${entidad}${propuesta?.ok ? ` (propone ${propuesta.tipo})` : ""}; elige:`);
  posibles.forEach((t, i) => console.log(`    ${i + 1}) ${t}`));
  console.log("    0) ninguno: se queda");
  const n = Number(String((await io.preguntar("  número: ")) ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= posibles.length ? posibles[n - 1] : null;
}

function registrar(a, tipo, entidad, etiqueta, archivo) {
  return insertDocumento(db, {
    tipo, sujeto_entidad: entidad, sujeto_etiqueta: etiqueta, archivo,
    origen_sha256: a.sha, legible: a.legible, paginas: a.paginas, registrado_en: AHORA,
  });
}

let hechos = 0;
let quedan = 0;
const queda = (motivo) => { quedan++; console.log(`  · se queda: ${motivo}`); };

if (sub === "ordenar") {
  const bandeja = join(raiz, BANDEJA);
  if (!existsSync(bandeja)) mkdirSync(bandeja, { recursive: true });
  const archivos = archivosDeDocumentos(raiz).filter((a) => a.dir === BANDEJA);
  if (!archivos.length) {
    io.cerrar();
    console.log("documentos ordenar: la bandeja está vacía.");
    console.log("  tira los PDF en data/documentos/_bandeja/ y vuelve a correr esto.");
    process.exit(0);
  }
  const registrados = new Map(registro.documentos.map((d) => [d.origen_sha256, d]));
  for (const [i, a] of archivos.entries()) {
    console.log(`\n[${i + 1}/${archivos.length}] ${a.legible} · ${a.paginas ?? "?"} página(s)`);
    enPantalla(`  [${i + 1}/${archivos.length}] archivo: ${a.archivo}`);
    if (registrados.has(a.sha)) { queda(`ya registrado como #${registrados.get(a.sha).id} (es un duplicado; bórralo tú si sobra)`); continue; }
    if (!a.propuesta.ok) {
      queda(`${motivoLegible(a.propuesta.motivo)}${a.propuesta.candidatos ? ` (${a.propuesta.candidatos.join(", ")})` : ""}`);
      continue;
    }
    const tipo = a.propuesta.tipo;
    if (!esSi(await io.preguntar(`  el vocabulario propone ${tipo}. ¿es eso? [s/N]: `))) { queda("no confirmaste el tipo"); continue; }
    const entidad = ENTIDAD_DE_TIPO[tipo];
    const etiqueta = await elegirSujeto(entidad, tipo);
    if (!etiqueta) { queda("sin sujeto"); continue; }
    const c = carpetaDeSujeto(entidad, etiqueta, registro.modelo);
    if (!c.ok) { queda(motivoLegible(c.motivo)); continue; }
    const destino = join(raiz, c.carpeta);
    mkdirSync(destino, { recursive: true });
    const nombre = nombreLibre(a.archivo, readdirSync(destino));
    renameSync(a.ruta, join(destino, nombre));
    let id;
    try { id = registrar(a, tipo, entidad, etiqueta, nombre); }
    catch (e) {
      renameSync(join(destino, nombre), a.ruta);
      queda(`el registro falló (${e?.code ?? "error"}); el archivo volvió a la bandeja`);
      continue;
    }
    registrados.set(a.sha, { id });
    hechos++;
    if (nombre !== a.archivo) enPantalla(`  (colisión en la carpeta → ${nombre})`);
    console.log(`  ✓ registrado #${id} · ${tipo} · ${entidad}|${etiqueta} → ${c.carpeta}/`);
  }
  io.cerrar();
  console.log(`\ndocumentos ordenar: ${archivos.length} en la bandeja · ${hechos} registrado(s) · ${quedan} se queda(n)`);
  process.exit(quedan ? 1 : 0);
}

// registrar: lo que el capitán ya puso en su carpeta
{
  const plan = planDeDocumentos({ archivos: archivosDeDocumentos(raiz), ...registro });
  if (!plan.sinRegistrar.length) {
    io.cerrar();
    console.log("documentos registrar: no hay archivos sin registrar en las carpetas de sujeto.");
    process.exit(0);
  }
  for (const [i, s] of plan.sinRegistrar.entries()) {
    console.log(`\n[${i + 1}/${plan.sinRegistrar.length}] ${s.legible} · ${s.paginas ?? "?"} página(s)`);
    enPantalla(`  [${i + 1}/${plan.sinRegistrar.length}] archivo: ${s.dir}/${s.archivo}`);
    if (!s.sujeto.ok) { queda(motivoLegible(s.sujeto.motivo)); continue; }
    console.log(`  sujeto (por su carpeta): ${s.sujeto.entidad}|${s.sujeto.etiqueta}`);
    const tipo = await elegirTipo(s.sujeto.entidad, s.propuesta);
    if (!tipo) { queda("sin tipo confirmado"); continue; }
    let id;
    try { id = registrar(s, tipo, s.sujeto.entidad, s.sujeto.etiqueta, s.archivo); }
    catch (e) { queda(`el registro falló (${e?.code ?? "error"})`); continue; }
    hechos++;
    console.log(`  ✓ registrado #${id} · ${tipo} · ${s.sujeto.entidad}|${s.sujeto.etiqueta}`);
  }
  io.cerrar();
  console.log(`\ndocumentos registrar: ${plan.sinRegistrar.length} sin registrar · ${hechos} registrado(s) · ${quedan} se queda(n)`);
  process.exit(quedan ? 1 : 0);
}
