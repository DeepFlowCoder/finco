// The CFO's evaluation set: phrases over the invented household with the tool, draft or destination each one should earn
// (FC-Entry 116). The grader is PURE; CI replays the set through the stand-in `claude` (`evaluacion-cfo.test.mjs`) and only the
// maintainer runs it against the real model (`scripts/evaluar-cfo.mjs`). A phrase that fails there is a finding about the model's
// instructions or tool descriptions, not about the plumbing.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RUTA = fileURLToPath(new URL("../../../tests/fixtures/evaluacion-cfo/frases.json", import.meta.url));

export const frasesDeEvaluacion = () => JSON.parse(readFileSync(RUTA, "utf8")).frases;

/**
 * @param {{herramientas:string[], no_herramientas:string[], preparado:string|null, destinos:string[]}} esperado
 * @param {{herramientas:string[], actos:string[], destinos:string[]}} visto what the run did
 * @returns {{ok:boolean, fallas:string[]}}
 */
export function calificar(esperado, visto) {
  const fallas = [];
  for (const h of esperado.herramientas) if (!visto.herramientas.includes(h)) fallas.push(`faltó la herramienta ${h}`);
  for (const h of esperado.no_herramientas) if (visto.herramientas.includes(h)) fallas.push(`no debía usar ${h}`);
  if (esperado.preparado === null && visto.actos.length) fallas.push(`no debía preparar nada y dejó ${visto.actos.join(", ")}`);
  if (esperado.preparado !== null && !visto.actos.includes(esperado.preparado)) fallas.push(`debía preparar ${esperado.preparado} y dejó ${visto.actos.join(", ") || "nada"}`);
  for (const d of esperado.destinos) if (!visto.destinos.includes(d)) fallas.push(`faltó el destino ${d}`);
  return { ok: fallas.length === 0, fallas };
}
