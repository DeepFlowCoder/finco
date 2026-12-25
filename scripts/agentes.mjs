#!/usr/bin/env node
// The terminal side of «Lo que corre solo»: `ops/avisos.sh`, `ops/cfo.sh` and `ops/cfo-junta.sh` run this, and it calls the same
// library the app does (`lib/agentes-disco.mjs`), so the guards, the confirmation, the switch from another folder, the write
// lock and the recovery are one thing. Nothing here turns an agent on by itself: only the explicit `instalar` / `cambiar` does,
// after saying what it does and asking for a yes (`cambiar` insists on one even without a terminal).
//   node scripts/agentes.mjs <avisos|cfo|junta> instalar [días] | cambiar [días] | estado | quitar   (junta also: plist)
// The folder is `FINCO_CARPETA` (an ops script keeps one that is already set, else uses its own) and the job runs on the
// package's node, as in the app.
import { readSync } from "node:fs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { GLOSAS_DE_AGENTES } from "./lib/agentes-glosas.mjs";
import { NAMES, WITH_ARTICLE, WHAT_IT_DOES, savedScheduleSentence, unloadedOnlySentence, removedUnprovenSentence, when } from "./lib/agentes-texto.mjs";
import { TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from "./lib/asesor/bitacora.mjs";
import { DIAS_DE_AVISO, IDS_DE_AGENTES, apagar, encender, leer, mostrar, preguntar } from "./lib/agentes-disco.mjs";

const BANDERAS = new Set([]);
const args = parseArgsCLI("agentes", process.argv.slice(2), new Set(), BANDERAS);
const [id, sub, ...extra] = args._;
const USO = "uso: sh ops/avisos.sh instalar [días] | cambiar [días] | estado | quitar   (igual para ops/cfo.sh y ops/cfo-junta.sh; la junta también acepta plist)";
const usage = () => { console.error(USO); process.exit(2); };

if (!IDS_DE_AGENTES.includes(id) || !["instalar", "cambiar", "estado", "quitar", "plist"].includes(sub) || (sub === "plist" && id !== "junta")) usage();
const takesDays = id === "avisos" && ["instalar", "cambiar"].includes(sub);
if (extra.length > (takesDays ? 1 : 0)) usage();
let dias;
if (takesDays && extra.length) {
  dias = Number(extra[0]);
  if (!/^\d{1,2}$/.test(extra[0]) || dias < DIAS_DE_AVISO.min || dias > DIAS_DE_AVISO.max) { console.error("anticipación: de 1 a 14 días"); process.exit(2); }
}

// The same selection as the app: the folder is FINCO_CARPETA and the job runs on the package's node (the `bin` of finco.app on the
// PATH, or the node running this command when it is that one); a node of any other install is refused as `node-ajeno`. Only
// `claude` is looked for on this terminal's own PATH, which is the one the person sees.
const carpeta = process.env.FINCO_CARPETA;
if (!carpeta) { console.error("falta FINCO_CARPETA: corre este comando con sh ops/avisos.sh, sh ops/cfo.sh o sh ops/cfo-junta.sh"); process.exit(2); }
const deps = { carpeta, via: "terminal", sitiosDeClaude: [] };

// No acknowledgement states a schedule: the one that was shown is the one in the template, and it is not read again here.
const DONE = Object.freeze({
  avisos: { instalar: "Avisos instalados. Permite notificaciones a osascript en macOS.", quitar: "Avisos retirados" },
  cfo: { instalar: "CFO instalado. Cada acto suyo se deshace desde Tu semana.", quitar: "CFO retirado" },
  junta: { instalar: `Junta del CFO instalada. Gasta hasta ${TOPE_MAX_POR_CORRIDA} de tus ${TOPE_SOBRES_POR_MES} sobres al mes por junta.`, quitar: "Junta del CFO retirada" },
});

// Without a terminal `instalar` and `quitar` keep their old behaviour (they go on); a switch never does: it needs a typed yes.
function confirm(question, { strict = false } = {}) {
  if (!process.stdin.isTTY && !strict) return true;
  console.log(question);
  const b = Buffer.alloc(1), bytes = [];
  while (readSync(0, b, 0, 1, null) && b[0] !== 10) { if (bytes.length > 20) return false; bytes.push(b[0]); }
  return ["sí", "si"].includes(Buffer.from(bytes).toString("utf8").trim().toLowerCase());
}

// Everything said here comes from the one read the confirmation token was signed over (`asked.info`), never from a second one.
function describe(accion, { info }) {
  if (accion === "apagar") {
    if (info.suelto) return [`Quitar el archivo suelto de ${WITH_ARTICLE[id]}: no corre, sólo se borra el archivo.`];
    const lines = [`Apagar ${WITH_ARTICLE[id]}.`, savedScheduleSentence(id, info)];
    if (id === "junta") lines.push(`Deja de pedirle a Claude estas consultas: ${info.totalesAClaude.join("; ")}.`);
    return lines;
  }
  const lines = [WHAT_IT_DOES[id], `Correrá solo ${when(info)}${info.dias ? `, con ${info.dias} días de anticipación` : ""}.`];
  lines.push(accion === "cambiar" ? `Ahora corre desde ${info.carpetaIlegible ? "una carpeta que no pude leer" : info.carpetaActual}; pasará a correr desde ${info.carpetaDestino}.` : `Correrá desde ${info.carpetaDestino}.`);
  if (id === "junta") lines.push(`Le pide a Claude estas consultas: ${info.totalesAClaude.join("; ")}. Sólo viajan agregados, nunca tus movimientos ni tus estados de cuenta. Gasta hasta ${info.sobresPorJunta} de tus ${info.sobresAlMes} consultas al mes por junta.`);
  else lines.push("No manda nada a Claude: todo ocurre en esta Mac.");
  return lines;
}

const refuse = (r) => {
  console.error(GLOSAS_DE_AGENTES[`agentes-${r.motivo}`] ?? r.motivo);
  if (r.motivo === "node-ajeno") console.error("Desde la terminal: pon la carpeta Contents/Resources/bin de finco.app al inicio del PATH y vuelve a correr el comando.");
  if (r.motivo === "candado-huerfano") console.error("Para verlo: sh ops/candados.sh listar. Para retirarlo, con tu sí: sh ops/candados.sh limpiar.");
  process.exit(1);
};

if (sub === "plist") {
  const r = await mostrar(id, { dias }, deps);
  if (!r.ok) refuse(r);
  process.stdout.write(r.text);
} else if (sub === "estado") {
  const { agentes: lista } = await leer(deps);
  const x = lista.find((y) => y.id === id);
  console.log(x.archivo ? "plantilla instalada" : "plantilla ausente");
  if (x.dias) console.log(`anticipación (según el archivo guardado): ${x.dias} días`);
  console.log(x.estado === "desconocido" ? "launchd: ⊘ no pude mirar" : x.estado === "encendido" ? "launchd: cargado" : "launchd: no cargado");
  if (x.divergen) console.log(`⊘ launchd lo corre desde ${x.carpetaLaunchd} y el archivo guardado dice ${x.carpetaArchivo}`);
  else if (x.sinIdentificar) console.log(`⊘ launchd: ${x.carpetaLaunchd ?? "no pude leer desde qué carpeta lo corre"}; archivo guardado: ${x.carpetaArchivo ?? "no pude leer qué carpeta dice"}`);
  else if (x.deOtraCarpeta && x.carpeta) console.log(`corre desde otra carpeta: ${x.carpeta}`);
} else {
  const accion = sub === "quitar" ? "apagar" : sub === "cambiar" ? "cambiar" : "encender";
  const asked = await preguntar(id, accion, deps, { dias });
  if (accion === "cambiar" && asked.info.carpetasDistintas) refuse({ motivo: "carpetas-distintas" });
  if (accion === "cambiar" && asked.info.carpetaSinIdentificar) refuse({ motivo: "carpeta-sin-identificar" });
  if (accion === "cambiar" && !asked.info.puedeCambiar) refuse({ motivo: "cambio" });
  // A stop is only described for a state that can be stopped: launchd unreadable is refused before any yes, and an agent already
  // off with no file has nothing to remove.
  if (accion === "apagar" && asked.info.estadoVisto === "desconocido") refuse({ motivo: "estado-incierto" });
  if (accion === "apagar" && asked.info.estadoVisto === "apagado" && !asked.info.restoVisto) { console.log(`${NAMES[id]} ya está apagado y no encontré un archivo guardado en la ruta que consulté: no quité nada.`); process.exit(0); }
  console.log(`${NAMES[id]}:`);
  for (const l of describe(accion, asked)) console.log(`  ${l}`);
  if (!confirm("¿Seguir? Escribe sí:", { strict: accion === "cambiar" })) { console.log("Cancelado; no cambió nada."); process.exit(1); }
  const r = accion === "apagar" ? await apagar(id, deps, { visto: asked.visto }) : await encender(id, { dias, cambiar: accion === "cambiar", visto: asked.visto }, deps);
  if (!r.ok) refuse(r);
  console.log(r.soloDescargado ? unloadedOnlySentence(id, r.archivo) : r.persistenciaSinComprobar ? removedUnprovenSentence(id, r.archivo) : DONE[id][accion === "apagar" ? "quitar" : "instalar"]);
}
