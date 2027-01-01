#!/usr/bin/env node
// Runs the CFO's evaluation set (tests/fixtures/evaluacion-cfo/frases.json) against the REAL model, over the invented household.
// Only the maintainer runs this: it spends the allowance of their Claude Code plan (one run per phrase) and CI never does (it
// refuses under CI). It reads no real ledger and prints only each phrase's verdict, never the model's text.
//   node scripts/evaluar-cfo.mjs --modelo-real [--frase <texto exacto>]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { calificar, frasesDeEvaluacion } from "./lib/asesor/evaluacion-cfo.mjs";
import { consultarAlCFO } from "./lib/asesor/consulta-cfo.mjs";
import { crearEstadosSinteticos, crearLedgerSintetico, HOY_SINTETICO, rutaEn } from "./lib/asesor/ledger-sintetico.mjs";
import { abrirPreparados } from "./lib/asesor/preparados-disco.mjs";
import { leerBitacora, leerClave } from "./lib/asesor/bitacora-disco.mjs";
import { bindAliases, mapaDelLibro } from "./lib/asesor/nombres-en-pantalla.mjs";

const BANDERAS = new Set(["modelo-real", "frase"]);
const BOOLEANAS = new Set(["modelo-real"]);
const args = parseArgsCLI("evaluar-cfo", process.argv.slice(2), BOOLEANAS, BANDERAS);

if (process.env.CI) { console.error("evaluar-cfo: no corre en CI; sólo el mantenedor lo corre contra el modelo real."); process.exit(3); }
if (!args["modelo-real"]) { console.error("evaluar-cfo: gasta tu plan de Claude Code (una consulta por frase). Corre con --modelo-real si es lo que quieres."); process.exit(2); }

const frases = frasesDeEvaluacion().filter((f) => args.frase === undefined || f.frase === args.frase);
if (!frases.length) { console.error("evaluar-cfo: ninguna frase coincide."); process.exit(2); }

let fallidas = 0;
for (const f of frases) {
  const dir = mkdtempSync(join(tmpdir(), "finco-eval-"));
  try {
    crearLedgerSintetico(rutaEn(dir));
    const raiz = crearEstadosSinteticos(join(dir, "hogar"));
    const bitacora = join(dir, "bitacora");
    const r = await consultarAlCFO({ pregunta: f.frase, db: rutaEn(dir), raiz, bitacora, hoy: HOY_SINTETICO, bind: bindAliases(mapaDelLibro({ db: rutaEn(dir), hoy: HOY_SINTETICO }), bitacora) });
    if (!r.ok) { fallidas++; console.log(`✖ ${f.frase}\n    el modelo no contestó: ${r.motivo}`); continue; }
    const clave = leerClave({ dir: bitacora });
    const visto = {
      herramientas: leerBitacora({ dir: bitacora }).lineas.filter((l) => l.resultado === "emitido").map((l) => l.herramienta),
      actos: clave ? abrirPreparados({ dir: bitacora }).intactos(clave).map((p) => p.acto) : [],
      destinos: r.destinos ?? [],
    };
    const v = calificar(f, visto);
    if (!v.ok) fallidas++;
    console.log(`${v.ok ? "✔" : "✖"} ${f.frase}${v.fallas.map((x) => `\n    ${x}`).join("")}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
console.log(`${frases.length - fallidas} de ${frases.length} frases como se esperaba.`);
process.exit(fallidas ? 1 : 0);
