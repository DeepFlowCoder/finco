// El CENSO de huecos (`SPEC-finanzas§asesor-A8.9`, PR 1): cuántos huecos hay de cada clase, en
// UNA salida, para que el capitán sepa qué le va a preguntar la entrevista sin correr nueve
// comandos. PURO: recibe el modelo ya leído (`leerModeloAsesor`) y devuelve CONTEOS.
//
// COMPONE, NO CALCULA. Los conteos salen de los MISMOS jueces que imprimen los CLI del inventario
// del diseño (§3.3): `estadoDeEntidad` + `planDeHuecos` (verificar listar --plan), el ingreso de
// `construirPresupuesto` (presupuesto), `ordenPayoff` (estrategia-deuda), `declaracionesVigentes`
// (pagos), `claseDeGastoFijo` (compromisos) y la categoría persistida (categorizar). Y la parte
// de la entrevista sale de `huecosDeLaEntrevista`, la MISMA función que arma `siguiente-pregunta`:
// el censo y la herramienta no pueden contar dos cosas distintas del mismo hueco.
//
// LEAK-SAFE POR CONSTRUCCIÓN: ni una etiqueta (la entrevista corre SIN seudónimos ni huellas), ni
// un valor, ni una fecha. Sólo nombres de clase, de bloque y de vía, y enteros que cuentan filas.
//
// LA COBERTURA DOCUMENTAL NO SE CUENTA ACÁ (D7, §asesor-A8.10): el censo no lee
// `data/estados_cuenta/`. Se dice «ciego» y se da el comando que sí la mide; un cero ahí afirmaría
// que no falta ningún estado.
//
// LOS DOCUMENTOS SÍ (`SPEC-finanzas§documentos-6`, PR 6): pólizas por estado de cobertura (el MISMO
// juez de `seguros:cobertura`), contratos registrados y documentos sin leer. Salen del REGISTRO del
// libro (la tabla `documento`), no del árbol de `data/documentos/`; sin el registro, se dice ciego.

import { documentosSinLeer } from "../documentos.mjs";
import { planDeHuecos } from "../plan-verificacion.mjs";
import { BLOQUES, CLASES_DE_HUECO } from "./cuestionario.mjs";
import { coberturaDeSeguros, conteosDeLaEntrevista, ESTADOS_DE_COBERTURA, estadosDelModelo, huecosDeLaEntrevista } from "./entrevista.mjs";

/** Dónde se mira cada clase en detalle (el CLI que ya la imprime). */
export const DONDE_SE_MIRA = Object.freeze({
  campos: "node scripts/verificar.mjs listar --plan",
  pagos: "node scripts/pagos.mjs",
  presupuesto: "node scripts/presupuesto.mjs",
  categorizacion: "node scripts/categorizar.mjs --dry-run --json",
  estructura: "node scripts/verificar.mjs listar",
  metas: "node scripts/reconciliar.mjs --dry-run",
  hogar: "sh ops/perfil.sh ver",
  documentos: "sh ops/documentos.sh",
});

/** Los conteos de documentos, o null sin el registro (ciego ≠ cero). Sólo enteros. */
export function censoDeDocumentos(modelo) {
  const cobertura = coberturaDeSeguros(modelo);
  if (!cobertura) return null;
  const polizas = Object.fromEntries(ESTADOS_DE_COBERTURA.map((e) => [e, 0]));
  for (const f of cobertura.filas) polizas[f.estado]++;
  return {
    polizas,
    contratos: modelo.documentos.filter((d) => String(d.tipo).startsWith("contrato-")).length,
    sin_leer: documentosSinLeer(modelo.documentos, modelo.verificaciones ?? []).length,
  };
}

/** @returns {{entrevista:object, n_bloques:number, campos:{total:number, huecos:number, senalar:number, atestiguar:number, teclear:number}, documentos:object|null}} */
export function censoDeHuecos(modelo) {
  const instancias = huecosDeLaEntrevista(modelo);
  const plan = planDeHuecos(Object.values(estadosDelModelo(modelo)).flat());
  const entrevista = conteosDeLaEntrevista(instancias);
  return {
    entrevista,
    n_bloques: Object.values(entrevista.por_bloque).filter((n) => n > 0).length,
    campos: {
      total: plan.total_slots, huecos: plan.huecos.length,
      senalar: plan.senalables.length, atestiguar: plan.atestiguables.length, teclear: plan.tecleables.length,
    },
    documentos: censoDeDocumentos(modelo),
  };
}

const col = (t, n) => String(t).padEnd(n);

/** Las líneas que imprime `sh ops/asesor.sh censo`. Sólo conteos. */
export function lineasDeCenso(c) {
  const lineas = [
    "ASESOR — censo de huecos (sólo conteos: ni un peso, ni una etiqueta)",
    "",
    `lo que preguntaría la entrevista: ${c.entrevista.n_pendientes} en ${c.n_bloques} bloque(s)`,
    "por bloque:",
    ...BLOQUES.map((b) => `  ${col(b, 15)}${c.entrevista.por_bloque[b]}`),
    "por clase de hueco (dónde se mira):",
    ...CLASES_DE_HUECO.map((k) => `  ${col(k, 15)}${col(c.entrevista.por_clase[k], 4)}${DONDE_SE_MIRA[k]}`),
    "",
    `campos del modelo: ${c.campos.huecos} hueco(s) de ${c.campos.total}`,
    `  señalar ${c.campos.senalar} · atestiguar ${c.campos.atestiguar} · teclear ${c.campos.teclear}`,
    "cobertura documental: ciega en este censo (no lee data/estados_cuenta/)",
    "  la mide: sh ops/cargar.sh",
    "",
    ...(c.documentos
      ? [
        `documentos registrados: ${c.documentos.contratos} contrato(s) · ${c.documentos.sin_leer} sin leer`,
        "pólizas por estado (vigencia o lo que falta):",
        ...ESTADOS_DE_COBERTURA.map((e) => `  ${col(e, 15)}${c.documentos.polizas[e]}`),
        `  los ve: ${DONDE_SE_MIRA.documentos}`,
      ]
      : ["documentos: ciego (el libro no trae el registro de documentos)", `  los ve: ${DONDE_SE_MIRA.documentos}`]),
  ];
  return lineas;
}
