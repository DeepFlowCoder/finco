#!/usr/bin/env node
// recibo — acuñar y auditar el número de recibo (`receipts/registro/`).
//
// El número NO se teclea: sale de `siguienteNumero` sobre los números ya RECLAMADOS. `nuevo`
// escribe el recibo y su marcador en el MISMO acto, para que no puedan nacer separados — que
// es justo lo que hace fusionable en silencio a un número duplicado.
//
// DOS MITADES, y las dos hacen falta (medido en el recibo 0159; el porqué largo está en
// `scripts/lib/registro-recibos.mjs` y `scripts/lib/registro-disco.mjs`):
//   PREVENCIÓN — el número se deriva de los marcadores del árbol local MÁS los de las ramas
//     hermanas que el repo ya conoce, así que dos entregas vivas a la vez acuñan DISTINTO.
//   FORMATO — un marcador por número (`receipts/registro/NNNN`), así que dos números distintos
//     fusionan LIMPIO y el mismo número choca con un `add/add` que nombra el número exacto.
//
// Uso:
//   node scripts/recibo.mjs siguiente            # el próximo número libre, derivado
//   node scripts/recibo.mjs nuevo <slug>         # crea receipts/NNNN-<slug>.md + su marcador
//   node scripts/recibo.mjs auditar              # exit 0 verde / 1 incoherente
//
// Exit: 0 = ok · 1 = registro incoherente (o `nuevo` sobre un árbol ya roto) · 2 = uso.

import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import {
  DIR_MARCADORES,
  auditarRegistro,
  motivosDeAlarma,
  siguienteNumero,
  nombreDeMarcador,
  contenidoDeMarcador,
  slugValido,
  stubDeRecibo,
} from "./lib/registro-recibos.mjs";
import { insumosDeAuditoria, numerosLocales, numerosDeRefsHermanas } from "./lib/registro-disco.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

// Lista blanca obligatoria (AGENTS.md). `--receipts` existe para que los tests puedan
// apuntar a un árbol de prueba sin tocar el real; no tiene otro uso.
const BANDERAS = new Set(["receipts"]);
const BOOLEANAS = new Set();

const args = parseArgsCLI("recibo", process.argv.slice(2), BOOLEANAS, BANDERAS);
const [sub, ...resto] = args._;
const dir = args.receipts ? join(process.cwd(), args.receipts) : join(ROOT, "receipts");

function leer() {
  if (!existsSync(dir)) {
    console.error(`recibo: no existe ${dir}`);
    process.exit(1);
  }
  const insumos = insumosDeAuditoria(dir);
  return { insumos, aud: auditarRegistro(insumos) };
}

function reportar(aud) {
  const motivos = motivosDeAlarma(aud);
  console.log(`recibo: registro con ${aud.total} marcadores — ${aud.ok ? "OK" : "ALARMA"}`);
  for (const m of motivos) console.log(`  ${m}`);
  return aud.ok;
}

/**
 * Los números reclamados: los del árbol local UNIDOS a los de las ramas hermanas.
 * La consulta a git se ANUNCIA siempre, incluida su negativa — ciego no es verde.
 */
function reclamados(insumos) {
  const propios = numerosLocales(insumos.marcadores);
  const ajenas = numerosDeRefsHermanas(dir);
  if (ajenas.consultado) {
    const nuevos = ajenas.numeros.filter((n) => !propios.includes(n));
    console.log(
      `recibo: ${ajenas.refs} rama(s) hermana(s) consultada(s) — ` +
        (nuevos.length ? `reclaman ${nuevos.length} número(s) que este árbol no tiene` : "ninguna reclama un número nuevo"),
    );
  } else {
    console.log(`recibo: ramas hermanas NO consultadas (${ajenas.motivo}) — el número sale sólo del árbol local`);
  }
  // Una copia que nace sin recibos parte del último número del registro de donde sale.
  return [...propios, ...(insumos.inicio === null ? [] : [insumos.inicio]), ...ajenas.numeros];
}

if (sub === "auditar") {
  const { aud } = leer();
  process.exit(reportar(aud) ? 0 : 1);
}

if (sub === "siguiente") {
  const { insumos } = leer();
  console.log(siguienteNumero(reclamados(insumos)));
  process.exit(0);
}

if (sub === "nuevo") {
  const slug = resto[0];
  if (!slugValido(slug)) {
    console.error(`recibo: slug inválido: ${slug ?? "(falta)"}\n  forma: minúsculas, dígitos y guiones (ej: numero-de-recibo-choca)`);
    process.exit(2);
  }
  const { insumos, aud } = leer();
  // Acuñar sobre un registro ya incoherente propaga la incoherencia: primero se arregla.
  if (!aud.ok) {
    console.error("recibo: el registro está incoherente; no se acuña encima. Motivos:");
    for (const m of motivosDeAlarma(aud)) console.error(`  ${m}`);
    process.exit(1);
  }
  const numero = siguienteNumero(reclamados(insumos));
  const archivo = `${numero}-${slug}.md`;
  const destino = join(dir, archivo);
  const marcador = join(dir, DIR_MARCADORES, nombreDeMarcador(numero));
  if (existsSync(destino)) {
    console.error(`recibo: ya existe ${archivo}`);
    process.exit(1);
  }
  if (existsSync(marcador)) {
    console.error(`recibo: el número ${numero} ya está reclamado en receipts/${DIR_MARCADORES}/`);
    process.exit(1);
  }
  mkdirSync(join(dir, DIR_MARCADORES), { recursive: true });
  writeFileSync(destino, stubDeRecibo(numero, slug));
  writeFileSync(marcador, contenidoDeMarcador(archivo));
  // Re-auditar en el acto: si esto no queda verde, el CLI acaba de romper el registro.
  const post = auditarRegistro(insumosDeAuditoria(dir));
  if (!post.ok) {
    console.error("recibo: el registro quedó incoherente DESPUÉS de acuñar (bug del CLI):");
    for (const m of motivosDeAlarma(post)) console.error(`  ${m}`);
    process.exit(1);
  }
  console.log(`recibo: acuñado ${archivo} (+ su marcador receipts/${DIR_MARCADORES}/${numero})`);
  process.exit(0);
}

console.error(
  `recibo: subcomando no reconocido: ${sub ?? "(falta)"}\n` +
    "  subcomandos: siguiente | nuevo <slug> | auditar",
);
process.exit(2);
