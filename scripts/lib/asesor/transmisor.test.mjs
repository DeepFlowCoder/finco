// El TRANSMISOR ÚNICO (`SPEC-finanzas§asesor`, `§frontera-R5`): el servidor del asesor es la
// única salida de nivel B del repo, y lo dice una constante propia (`TRANSMISOR_EXENTO`). Este
// barrido lo sostiene contra el ÁRBOL, no contra una lista escrita a mano: un segundo archivo que
// produzca sobres, o un archivo nuevo que transmita, pone esto en rojo nombrándolo.

import test from "node:test";
import { importsDe } from "../fronteras.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  auditarImports, ARNES_EXENTO, RECEPTOR_EXENTO, TRANSMISOR_EXENTO, LANZADOR_DE_CLAUDE, SONDA_EXENTA, ACTUALIZADOR_EXENTO, EXENTOS,
} from "../onboarding-privacy.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");
const LIB_ASESOR = "scripts/lib/asesor";

function fuentes(sub, filtro) {
  const out = [];
  const recorrer = (rel) => {
    for (const e of readdirSync(join(RAIZ, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) recorrer(r);
      else if (filtro(e.name)) out.push(r);
    }
  };
  recorrer(sub);
  return out;
}
const mjs = (n) => n.endsWith(".mjs") && !n.includes(".test.");
const leer = (rel) => readFileSync(join(RAIZ, rel), "utf8");
const sinComentarios = (t) => t.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");

test("TRANSMISOR_EXENTO nombra UN archivo, NO está en EXENTOS y no se solapa con ninguna otra lista", () => {
  assert.deepEqual(TRANSMISOR_EXENTO, ["scripts/asesor-mcp.mjs"]);
  for (const t of TRANSMISOR_EXENTO) {
    assert.equal(EXENTOS.includes(t), false, "el transmisor NO se exime de la auditoría de red");
    for (const otra of [ARNES_EXENTO, RECEPTOR_EXENTO, SONDA_EXENTA, ACTUALIZADOR_EXENTO]) assert.equal(otra.includes(t), false);
  }
  assert.deepEqual(SONDA_EXENTA, ["scripts/self-audit.mjs"]);
  assert.equal(EXENTOS.includes(SONDA_EXENTA[0]), false, "la sonda tampoco entra al barrido de onboarding-*");
  assert.deepEqual(ACTUALIZADOR_EXENTO, ["scripts/lib/actualizar-paquete.mjs"]);
  assert.equal(EXENTOS.includes(ACTUALIZADOR_EXENTO[0]), false, "el actualizador tampoco entra al barrido de onboarding-*");
});

test("FUERA de lib/asesor, sólo el transmisor produce sobres (corre las herramientas o la compuerta)", () => {
  const productores = fuentes("scripts", mjs)
    .filter((r) => !r.startsWith(`${LIB_ASESOR}/`))
    .filter((r) => /asesor\/(?:herramientas|compuerta)\.mjs['"]/.test(sinComentarios(leer(r))));
  assert.deepEqual(productores, TRANSMISOR_EXENTO, "un segundo productor de sobres es una segunda salida de nivel B");
  // y nadie fuera del asesor llama a sus símbolos por otro camino
  for (const r of fuentes("scripts", mjs).filter((x) => !x.startsWith(`${LIB_ASESOR}/`) && !TRANSMISOR_EXENTO.includes(x))) {
    assert.doesNotMatch(sinComentarios(leer(r)), /\b(?:filtrarSalida|HERRAMIENTAS)\b/, `${r} toca el sobre`);
  }
});

test("el transmisor y TODA su clausura de imports pasan la auditoría de red en las cinco categorías", () => {
  const vistos = new Set();
  const pendientes = [...TRANSMISOR_EXENTO];
  while (pendientes.length) {
    const rel = pendientes.pop();
    if (vistos.has(rel)) continue;
    vistos.add(rel);
    const codigo = leer(rel);
    for (const m of codigo.matchAll(/\bfrom\s+["'](\.{1,2}\/[^"']+)["']|\bimport\s+["'](\.{1,2}\/[^"']+)["']/g)) {
      pendientes.push(relative(RAIZ, resolve(RAIZ, dirname(rel), m[1] ?? m[2])));
    }
  }
  assert.ok(vistos.size >= 10, `la clausura medida es sospechosamente chica (${vistos.size})`);
  assert.ok([...vistos].some((r) => r.endsWith("asesor/bitacora-disco.mjs")), "la bitácora es parte del transmisor");
  const sucios = [...vistos].map((r) => [r, auditarImports(leer(r)).violaciones]).filter(([, v]) => v.length);
  assert.deepEqual(sucios, [], "el transmisor no toca la red: transmite el cliente, no el repo");
});

test("en todo scripts/, las formas de transmitir aparecen SÓLO en archivos declarados", () => {
  const declarados = [...ARNES_EXENTO, ...RECEPTOR_EXENTO, ...SONDA_EXENTA, ...ACTUALIZADOR_EXENTO].sort();
  const conRed = fuentes("scripts", mjs).filter((r) => !auditarImports(leer(r)).ok).sort();
  assert.deepEqual(conRed, declarados, "un archivo nuevo que transmite tiene que doler hasta que se declare");
});

test("ningún guion de ops/ trae un cliente de red (curl, wget, nc)", () => {
  // Las URLs que imprimen `formulario.sh`/`pagos.sh` son las de las pantallas que el capitán abre
  // (SPEC-tablero§14), no una transmisión: por eso se miran los CLIENTES, no las URLs.
  for (const r of fuentes("ops", (n) => n.endsWith(".sh"))) {
    assert.doesNotMatch(sinComentarios(leer(r).replace(/^\s*#.*$/gm, "")), /\b(?:curl|wget|nc)\s/, r);
  }
});

test("ANTES de transmitir se anota: en el servidor, la línea `emitido` precede al único return con datos", () => {
  const s = leer("scripts/asesor-mcp.mjs");
  const anota = s.indexOf('if (!anotar({ herramienta: name, resultado: "emitido"');
  const sale = s.indexOf("return { content: [{ type: \"text\", text: filtrada.texto }] };");
  assert.ok(anota > 0 && sale > anota, "el sobre sale antes de quedar anotado");
  // Lo único que puede ir entre la negativa de la bitácora y su `return` es BORRAR las propuestas
  // de esa llamada (§asesor-A8.5): un id que el sobre no va a nombrar no se queda en disco.
  assert.match(s.slice(anota, sale), /if \(!anotar\([\s\S]*?\)\) \{\s*(?:for \(const id of escritas\) \{[^\n]*\}\s*)?return negativa\("bitacora-no-escrita"\);/,
    "si la línea no se escribe, el sobre no puede salir");
  assert.equal((s.match(/filtrada\.texto/g) ?? []).length, 2, "el texto del sobre se usa sólo para la huella y para salir");
});

// Neither durable audit/proposal writes nor the optional temporary receipt may write the ledger.
test("ningún archivo de lib/asesor importa una escritura del ledger (openLedger, DatabaseSync, persistirModelo, guardarDeclaracion)", () => {
  // `ledger-sintetico.mjs` es el arnés que FABRICA el ledger sintético de las pruebas (en un
  // temporal); no está en la clausura del transmisor, y eso se afirma abajo.
  const ARNES = `${LIB_ASESOR}/ledger-sintetico.mjs`;
  const prohibido = /\b(?:openLedger|DatabaseSync|persistirModelo|guardarDeclaracion|migrate)\b/;
  const sucios = fuentes(LIB_ASESOR, mjs).filter((r) => r !== ARNES && prohibido.test(sinComentarios(leer(r))));
  assert.deepEqual(sucios, [], "un archivo del asesor puede escribir el ledger");
  assert.ok(prohibido.test(leer(ARNES)), "control: el detector ve el arnés que sí abre el ledger");
});

test("The transmitter reaches proposal storage but never the synthetic ledger writer", () => {
  const vistos = new Set();
  const pendientes = [...TRANSMISOR_EXENTO];
  while (pendientes.length) {
    const rel = pendientes.pop();
    if (vistos.has(rel)) continue;
    vistos.add(rel);
    for (const m of leer(rel).matchAll(/\bfrom\s+["'](\.{1,2}\/[^"']+)["']/g)) pendientes.push(relative(RAIZ, resolve(RAIZ, dirname(rel), m[1])));
  }
  assert.ok(vistos.has(`${LIB_ASESOR}/propuestas-disco.mjs`), "las propuestas no son parte del transmisor");
  assert.equal(vistos.has(`${LIB_ASESOR}/ledger-sintetico.mjs`), false, "el arnés sintético entró al transmisor");
});

// §asesor-A9 (FC-Entry 078): finco lanza `claude`, que a su vez levanta al transmisor. El lanzador vive
// en lib/asesor (exento del barrido de productores) y un spawn no lo ve `auditarImports`, así que se
// fija aquí: qué importa, y que nadie más arma el comando.
test("LANZADOR_DE_CLAUDE nombra UN archivo, sin acceso a sobres, compuerta, modelo ni libro, y es el único que arma `claude -p`", () => {
  assert.deepEqual(LANZADOR_DE_CLAUDE, [`${LIB_ASESOR}/consulta-cfo.mjs`]);
  assert.equal(LANZADOR_DE_CLAUDE.some((t) => TRANSMISOR_EXENTO.includes(t) || EXENTOS.includes(t)), false);
  const codigo = sinComentarios(leer(LANZADOR_DE_CLAUDE[0]));
  const leidos = importsDe(leer(LANZADOR_DE_CLAUDE[0]));
  assert.equal(leidos.some((i) => i.dinamico), false, "an import() would bypass the list below");
  const imports = leidos.map((i) => i.especificador);
  assert.deepEqual(imports.filter((x) => x.startsWith(".")).sort(), [
    "../buscar-claude.mjs", "../fecha-local.mjs", "../finance-recognizers.mjs", "./bitacora-disco.mjs", "./bitacora.mjs", "./candado-consulta.mjs", "./cfo-model.mjs", "./junta.mjs",
  ], "un import nuevo del lanzador es una puerta nueva hacia el sobre o el libro");
  // The program lookup the launcher shares with the weekly agent only walks folders: it reaches no other module.
  assert.deepEqual(importsDe(leer("scripts/lib/buscar-claude.mjs")).map((i) => i.especificador).filter((x) => x === null || x.startsWith(".")), []);
  assert.doesNotMatch(codigo, /\b(?:filtrarSalida|HERRAMIENTAS|openLedger|abrirLedgerLectura|DatabaseSync|leerModeloAsesor)\b/);
  // «Lo que corre solo» only looks the program up (the PATH, then the install folders) before it turns the weekly meeting on (as `ops/cfo-junta.sh`
  // does): that one mention, now in the shared lookup, is allowed and nothing else of the launcher's command may appear there.
  const BUSCADOR_DE_CLAUDE = "scripts/lib/buscar-claude.mjs";
  const buscador = sinComentarios(leer(BUSCADOR_DE_CLAUDE));
  assert.doesNotMatch(buscador, /--strict-mcp-config|--mcp-config/);
  assert.equal(buscador.match(/["']claude["']/g).length, 1);
  assert.match(buscador, /join\(carpeta, "claude"\)/);
  const armadores = fuentes("scripts", mjs).filter((r) => r !== BUSCADOR_DE_CLAUDE && /--strict-mcp-config|--mcp-config|["']claude["']/.test(sinComentarios(leer(r))));
  assert.deepEqual(armadores, LANZADOR_DE_CLAUDE, "otro archivo arma el comando de claude");
});
