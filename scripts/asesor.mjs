#!/usr/bin/env node
// El asesor, del lado del capitán (`SPEC-finanzas§asesor`). Atajo: `sh ops/asesor.sh`.
//
//   conectar  imprime el bloque JSON EXACTO para la configuración de servidores MCP de Claude
//             Desktop y los pasos. NO escribe esa configuración: vive fuera del repo y la pega
//             el capitán. Tampoco abre el ledger (sólo dice si la ruta existe).
//   estado    el contador del mes contra el tope y las últimas líneas de la bitácora. Leak-safe:
//             la bitácora no lleva cifras, y la huella se imprime recortada.
//   probar    levanta el servidor contra un ledger y una bitácora SINTÉTICOS en un temporal y
//             llama una vez a cada herramienta. No toca `data/` ni conecta nada a un modelo.
//   propuestas  la lista de las propuestas de la entrevista (§asesor-A8.6): id · bloque · pregunta ·
//             entidad REAL · estado. Sin respuestas ni cifras.
//   aplicar <id>  UNA propuesta: la muestra ENTERA en `/dev/tty` (sin terminal se niega, exit 3),
//             pide la cifra por stdin si es `por-stdin`, exige `s` y corre la puerta de SIEMPRE
//             (`onboarding-mantenimiento`). No existe «aplicar todas».
//   descartar <id>  la marca `descartada`; no toca el ledger.
//   censo     cuántos huecos hay de cada clase (`§asesor-A8`, PR 1): lo que la entrevista
//             preguntaría, por bloque y por clase, y los campos por vía. SÓLO CONTEOS: abre el
//             ledger en sólo lectura (`leerModeloAsesor`) y no imprime ni un valor ni una etiqueta.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { RAIZ_DEL_ARBOL } from "./lib/confinamiento.mjs";
import { contarDelMes, marcaDeTiempo, TOPE_SOBRES_POR_MES } from "./lib/asesor/bitacora.mjs";
import { DIR_BITACORA_DEFAULT, leerBitacora, leerClave } from "./lib/asesor/bitacora-disco.mjs";
import { abrirPropuestas } from "./lib/asesor/propuestas-disco.mjs";
import { estadoEfectivo, propuestaIntacta, RE_PROPUESTA, GLOSA_DE_PROPUESTA } from "./lib/asesor/propuestas.mjs";
import { aplicarPropuesta, descartarPropuesta, GLOSA_DE_APLICAR } from "./lib/asesor/aplicar-propuesta.mjs";
import { escribirEnPantalla } from "./lib/pantalla.mjs";
import { exigirDbStoreParejos } from "./lib/escritura-real.mjs";
import { abrirLedgerLectura, leerPrestamos, leerTarjetas } from "./lib/ledger.mjs";
import { etiquetasEquivalentes } from "./lib/identidad-entidad.mjs";
import { crearLedgerSintetico, HOY_SINTETICO, LLAMADAS_DE_PRUEBA, rutaEn } from "./lib/asesor/ledger-sintetico.mjs";
import { hablarConServidor } from "./lib/asesor/probar.mjs";
import { censoDeHuecos, lineasDeCenso } from "./lib/asesor/censo.mjs";
import { leerModeloAsesor } from "./lib/asesor/disco.mjs";
import { hoyLocal, mesLocal } from "./lib/fecha-local.mjs";
import { instruccionesDelCFO, juzgarJunta, llamadasDeLaJunta, META_SOBRES_DE_LA_JUNTA, NOMBRE_DEL_PROYECTO } from "./lib/asesor/junta.mjs";
import { lineasDeCondiciones } from "./lib/asesor/condiciones.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const BANDERAS = new Set(["db", "node", "bitacora", "ultimas", "hoy", "store", "junta"]);
const SERVIDOR = fileURLToPath(new URL("./asesor-mcp.mjs", import.meta.url));
const MANTENIMIENTO = fileURLToPath(new URL("./onboarding-mantenimiento.mjs", import.meta.url));
const dbDefault = () => rutaHogar(join("data", "base_datos", "ledger.sqlite"), RAIZ_DEL_ARBOL);
const storeDefault = () => rutaHogar(join("data", "onboarding", "sesiones.jsonl"), RAIZ_DEL_ARBOL);
export const NOMBRE_DEL_SERVIDOR = "finanzas-asesor";
export const MARCA_INICIO = "----- inicio del bloque JSON -----";
export const MARCA_FIN = "----- fin del bloque JSON -----";
export const MARCA_INSTRUCCIONES_INICIO = "----- inicio de las instrucciones del proyecto -----";
export const MARCA_INSTRUCCIONES_FIN = "----- fin de las instrucciones del proyecto -----";

/** PURA: el bloque que se pega, con rutas ABSOLUTAS (Claude Desktop no hereda el PATH ni el cwd). */
export function bloqueDeConfiguracion({ node, servidor, db }) {
  return { mcpServers: { [NOMBRE_DEL_SERVIDOR]: { command: node, args: [servidor, "--db", db] } } };
}

function conectar(args) {
  const db = resolve(args.db ?? dbDefault());
  // El `node` del PATH (p. ej. el enlace estable de Homebrew) sobrevive a una actualización;
  // `process.execPath` es la ruta versionada a la que apunta. Sólo se acepta una ruta absoluta.
  const node = typeof args.node === "string" && isAbsolute(args.node) ? args.node : process.execPath;
  const bloque = bloqueDeConfiguracion({ node, servidor: SERVIDOR, db });
  const lineas = [
    "ASESOR — conectar a Claude Desktop (lo haces tú, a mano)",
    "",
    "Este comando NO escribe la configuración de Claude Desktop.",
    "",
    "1. En Claude Desktop: Configuración > Privacidad.",
    "   APAGA «Ayudar a mejorar Claude». Es condición",
    "   de SPEC-finanzas§asesor: sin eso no conectes.",
    "   Para el asesor usa chats sin historial, o",
    "   borra la conversación al terminar. Lo que sale y",
    "   quién lo guarda (las mismas condiciones que dice la app):",
    ...lineasDeCondiciones().map((l) => `   - ${l}`),
    "2. Configuración > Desarrollador > Editar config.",
    "   Se abre claude_desktop_config.json.",
    "3. Pega el bloque de abajo. Si ya hay \"mcpServers\",",
    `   agrega sólo la entrada "${NOMBRE_DEL_SERVIDOR}" adentro.`,
    "4. Guarda y reinicia Claude Desktop.",
    "5. Verifica: sh ops/asesor.sh estado",
    "",
    `Tope: ${TOPE_SOBRES_POR_MES} sobres por mes. Bitácora sin cifras en`,
    `  ${DIR_BITACORA_DEFAULT}`,
  ];
  if (!existsSync(db)) lineas.push("", `⚠ no existe el ledger en ${db}`, "  el servidor negará cada llamada hasta que exista.");
  console.log(lineas.join("\n"));
  console.log(`\n${MARCA_INICIO}`);
  console.log(JSON.stringify(bloque, null, 2));
  console.log(MARCA_FIN);
  console.log(`\n6. En Claude Desktop crea un proyecto «${NOMBRE_DEL_PROYECTO}» y pega como sus`);
  console.log("   instrucciones el texto de abajo (la junta semanal).");
  console.log(`\n${MARCA_INSTRUCCIONES_INICIO}`);
  console.log(instruccionesDelCFO());
  console.log(MARCA_INSTRUCCIONES_FIN);
}

function estado(args) {
  const dir = args.bitacora ?? DIR_BITACORA_DEFAULT;
  const ultimas = args.ultimas === undefined ? 10 : Number(args.ultimas);
  if (!Number.isInteger(ultimas) || ultimas < 0) {
    console.error("asesor: --ultimas tiene que ser un entero ≥ 0");
    process.exit(2);
  }
  const mes = mesLocal();
  const b = leerBitacora({ dir });
  console.log(`ASESOR — estado del mes ${mes}`);
  if (!b.existe) {
    console.log(`0 de ${TOPE_SOBRES_POR_MES} sobres (todavía no hay bitácora)`);
    return;
  }
  if (!b.ok) {
    console.log(`⚠ BITÁCORA ILEGIBLE [${b.motivo}] renglón ${b.renglon}`);
    console.log("  el servidor niega toda llamada mientras siga así");
    process.exit(1);
  }
  const n = contarDelMes(b.lineas, mes);
  console.log(`${n} de ${TOPE_SOBRES_POR_MES} sobres · quedan ${Math.max(0, TOPE_SOBRES_POR_MES - n)}`);
  const cola = ultimas === 0 ? [] : b.lineas.slice(-ultimas);
  if (cola.length) console.log(`\núltimas ${cola.length} línea(s):`);
  for (const l of cola) {
    const huella = l.huella ? l.huella.slice("hmac-sha256:".length, "hmac-sha256:".length + 12) : "—";
    console.log([l.ts, l.herramienta ?? "(desconocida)", l.nivel ?? "—", l.resultado, l.motivo ?? "", huella, `#${l.n_mes}`]
      .filter((x) => x !== "").join("  "));
  }
}

async function probar(args) {
  if (args.junta) return probarJunta();
  const dir = mkdtempSync(join(tmpdir(), "asesor-probar-"));
  try {
    const db = crearLedgerSintetico(rutaEn(dir));
    const huella = () => createHash("sha256").update(readFileSync(db)).digest("hex");
    const antes = huella();
    const bit = join(dir, "bitacora");
    const { codigo, respuestas } = await hablarConServidor({ dbPath: db, bitacora: bit, hoy: HOY_SINTETICO, llamadas: LLAMADAS_DE_PRUEBA });
    console.log("ASESOR — prueba con ledger SINTÉTICO en un temporal");
    let fallas = codigo === 0 ? 0 : 1;
    const lista = respuestas.find((r) => r.id === 2)?.result?.tools?.length ?? 0;
    console.log(`tools/list: ${lista} herramienta(s)`);
    if (lista !== LLAMADAS_DE_PRUEBA.length) fallas++;
    LLAMADAS_DE_PRUEBA.forEach(([nombre], i) => {
      const r = respuestas.find((x) => x.id === 3 + i)?.result;
      const ok = r && !r.isError;
      if (!ok) fallas++;
      console.log(`${ok ? "✓" : "✗"} ${nombre}${ok ? "" : `  ${r?.content?.[0]?.text ?? "sin respuesta"}`}`);
    });
    const b = leerBitacora({ dir: bit });
    const n = b.existe && b.ok ? contarDelMes(b.lineas, mesLocal()) : -1;
    console.log(`bitácora temporal: ${n} sobre(s) anotado(s)`);
    if (n !== LLAMADAS_DE_PRUEBA.length) fallas++;
    const intacto = huella() === antes;
    console.log(`ledger sintético ${intacto ? "intacto" : "MODIFICADO"}`);
    if (!intacto) fallas++;
    console.log(fallas === 0 ? "OK" : `FALLÓ (${fallas})`);
    process.exitCode = fallas === 0 ? 0 : 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Una junta COMPLETA contra el ledger sintético: las llamadas salen del mismo guion que las instrucciones. */
async function probarJunta() {
  const dir = mkdtempSync(join(tmpdir(), "asesor-junta-"));
  try {
    const db = crearLedgerSintetico(rutaEn(dir));
    const huella = () => createHash("sha256").update(readFileSync(db)).digest("hex");
    const antes = huella();
    const bit = join(dir, "bitacora");
    const llamadas = llamadasDeLaJunta({ mes: "2031-03", abonoMensualCentavos: 50000 });
    const { codigo, respuestas } = await hablarConServidor({ dbPath: db, bitacora: bit, hoy: HOY_SINTETICO, llamadas });
    console.log("ASESOR — junta del CFO con ledger SINTÉTICO en un temporal");
    let fallas = (codigo === 0 ? 0 : 1) + juzgarJunta().length;
    llamadas.forEach(([nombre], i) => {
      const r = respuestas.find((x) => x.id === 3 + i)?.result;
      const ok = r && !r.isError;
      if (!ok) fallas++;
      console.log(`${ok ? "✓" : "✗"} ${nombre}${ok ? "" : `  ${r?.content?.[0]?.text ?? "sin respuesta"}`}`);
    });
    const b = leerBitacora({ dir: bit });
    const n = b.existe && b.ok ? contarDelMes(b.lineas, mesLocal()) : -1;
    const dentro = n >= 0 && n <= META_SOBRES_DE_LA_JUNTA;
    if (!dentro) fallas++;
    console.log(`la junta gastó ${n} sobre(s) (meta: ${META_SOBRES_DE_LA_JUNTA} o menos) · de ${TOPE_SOBRES_POR_MES} al mes`);
    const intacto = huella() === antes;
    console.log(`ledger sintético ${intacto ? "intacto" : "MODIFICADO"}`);
    if (!intacto) fallas++;
    console.log(fallas === 0 ? "OK" : `FALLÓ (${fallas})`);
    process.exitCode = fallas === 0 ? 0 : 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function censo(args) {
  const dbPath = resolve(args.db ?? dbDefault());
  const hoy = args.hoy ?? hoyLocal();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hoy)) {
    console.error("asesor: --hoy es AAAA-MM-DD");
    process.exit(2);
  }
  let modelo;
  try {
    modelo = leerModeloAsesor({ dbPath, hoy });
  } catch (e) {
    // El motivo, jamás el contenido: el error de apertura sólo nombra la ruta que se pidió.
    console.error(`asesor: censo — no se pudo leer el ledger [${e.codigo ?? e.code ?? "ledger-ilegible"}]`);
    process.exit(1);
  }
  console.log(lineasDeCenso(censoDeHuecos(modelo)).join("\n"));
}

// ── las propuestas de la entrevista (§asesor-A8.6) ─────────────────────────────────────────

function negar(sub, motivo, exit) {
  // El MOTIVO y su glosa, jamás un valor (vocabulario cerrado).
  const base = motivo.split(":")[0];
  console.error(`asesor: ${sub} — NADA ESCRITO [${motivo}]`);
  const g = GLOSA_DE_APLICAR[base] ?? GLOSA_DE_PROPUESTA[base];
  if (g) console.error(`  ${g}`);
  process.exit(exit);
}

function listarPropuestas(args) {
  const disco = abrirPropuestas({ dir: args.bitacora ?? DIR_BITACORA_DEFAULT });
  const clave = leerClave({ dir: args.bitacora ?? DIR_BITACORA_DEFAULT });
  const ahora = new Date();
  const todas = disco.listar();
  console.log(`ASESOR — propuestas de la entrevista (${todas.length})`);
  if (!todas.length) { console.log("ninguna todavía"); return; }
  for (const x of todas) {
    if (!x.propuesta) { console.log(`⚠ ${x.id}  [${x.error}]`); continue; }
    const p = x.propuesta;
    if (!clave || !propuestaIntacta(p, clave)) { console.log(`⚠ ${p.id}  [propuesta-alterada]`); continue; }
    const sujeto = p.etiqueta ? `${p.entidad ?? ""} «${p.etiqueta}»` : (p.entidad ?? "hogar");
    console.log([p.id, p.bloque, p.pregunta_id, sujeto, estadoEfectivo(p, ahora), p.espera ? `espera ${p.espera}` : ""].filter(Boolean).join(" · "));
  }
  console.log("\naplicar: sh ops/asesor.sh aplicar <id>");
}

function leerUna(sub, args, id) {
  if (!RE_PROPUESTA.test(String(id ?? ""))) {
    console.error(`asesor: ${sub} — uso: ${sub} <id> (una por vez; no existe «${sub} todas»)`);
    process.exit(2);
  }
  const dir = args.bitacora ?? DIR_BITACORA_DEFAULT;
  const clave = leerClave({ dir });
  if (!clave) negar(sub, "sin-clave", 1);
  const x = abrirPropuestas({ dir }).leer(id);
  if (!x.propuesta) negar(sub, x.error, 1);
  return { dir, clave, propuesta: x.propuesta };
}

function existeEntidad(dbPath) {
  return (entidad, etiqueta) => {
    const db = abrirLedgerLectura(dbPath);
    try {
      const filas = entidad === "tarjeta" ? leerTarjetas(db) : entidad === "prestamo" ? leerPrestamos(db) : [];
      return filas.some((f) => etiquetasEquivalentes(f.etiqueta, etiqueta));
    } finally { db.close(); }
  };
}

async function aplicar(args, id) {
  exigirDbStoreParejos(args, { quien: "asesor" });
  const { dir, clave, propuesta } = leerUna("aplicar", args, id);
  const dbPath = resolve(args.db ?? dbDefault());
  const store = resolve(args.store ?? storeDefault());
  // Las respuestas por el ITERADOR de líneas (con tubería `rl.question` pierde líneas: AGENTS.md).
  const rl = createInterface({ input: process.stdin, terminal: false });
  const lineas = rl[Symbol.asyncIterator]();
  const preguntar = async (texto) => {
    process.stdout.write(`${texto}: `);
    const sig = await lineas.next();
    if (sig.done) { process.stdout.write("\n"); return null; }
    return String(sig.value);
  };
  const ahora = new Date();
  let r;
  try {
    r = await aplicarPropuesta({
      propuesta, clave, ahora, en: marcaDeTiempo(ahora), hoy: hoyLocal(ahora),
      db: dbPath, store,
      mostrar: (texto) => escribirEnPantalla(texto),
      preguntar,
      existeEntidad: existeEntidad(dbPath),
      // La puerta de SIEMPRE, como hijo: imprime su propio acuse (leak-safe) tal cual.
      correrPuerta: ({ argv, stdin }) => spawnSync(process.execPath, [MANTENIMIENTO, ...argv], {
        stdio: ["pipe", "inherit", "inherit"], input: stdin ?? "",
      }).status ?? 1,
    });
  } finally {
    rl.close();
  }
  if (r.nueva) abrirPropuestas({ dir }).reescribir(r.nueva);
  if (r.ok) {
    console.log(`asesor: aplicar — ${propuesta.id} APLICADA · fuente=declarado (registra, no verifica)`);
    process.exit(0);
  }
  negar("aplicar", r.motivo, r.exit);
}

function descartar(args, id) {
  const { dir, clave, propuesta } = leerUna("descartar", args, id);
  const ahora = new Date();
  const r = descartarPropuesta({ propuesta, clave, ahora, en: marcaDeTiempo(ahora) });
  if (!r.ok) negar("descartar", r.motivo, 1);
  abrirPropuestas({ dir }).reescribir(r.nueva);
  console.log(`asesor: descartar — ${propuesta.id} DESCARTADA (el ledger no se tocó)`);
}

const esPrincipal = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esPrincipal) {
  const args = parseArgsCLI("asesor", process.argv.slice(2), new Set(["junta"]), BANDERAS);
  const [sub, ...resto] = args._;
  const conId = sub === "aplicar" || sub === "descartar";
  // UNA propuesta por vez: un segundo argumento no es un lote, es un error (§asesor-A8.6).
  if (resto.length > (conId ? 1 : 0)) {
    console.error(`asesor: argumento no reconocido: ${resto[conId ? 1 : 0]}`);
    process.exit(2);
  }
  if (sub === "aplicar") await aplicar(args, resto[0]);
  else if (sub === "descartar") descartar(args, resto[0]);
  else if (sub === "propuestas") listarPropuestas(args);
  else if (sub === "conectar") conectar(args);
  else if (sub === "estado") estado(args);
  else if (sub === "probar") await probar(args);
  else if (sub === "censo") censo(args);
  else {
    console.error("uso: node scripts/asesor.mjs conectar|estado|probar|censo|propuestas|aplicar <id>|descartar <id>");
    process.exit(2);
  }
}
