// acciones/cuentas-propias — DECLARAR una cuenta tuya por su terminación (recibo 0328; D3 del capitán).
//
// Una transferencia de salida cuyo estado imprime debajo una terminación que es de una cuenta TUYA es un
// traspaso (`mecanica.traspaso-propio`), no un gasto: el dinero vuelve o se ahorra. La cuenta se declara
// en `cuentas_propias` de `data/categorizacion-local.json` (clase A, en-proceso), con la carpeta del
// ledger donde vive si vive ahí (entonces también se mueve la entrada del mismo traspaso).
//
//   · `declarar` — `simular` juzga la cuenta (`erroresDeCuentasPropias` sobre la lista que quedaría) y
//                  recompone el ledger CON ella (la composición de `categorizar`) para decir qué
//                  cambiaría, en conteos `antes→después`; `aplicar` la escribe.
//   · `quitar`   — por número (desde 1), con la misma medición.
//
// LEAK-SAFE en lo que devuelve para la terminal: conteos y categorías. La terminación entra y se
// escribe; no vuelve en ningún error ni en ningún resumen.

import { erroresDeCuentasPropias, ponerCuentaPropia, quitarCuentaPropia } from "../categorizacion-local.mjs";
import { componer, cambiosDeComposicion, armarPlan, negativa, aplicarPlan } from "./comun.mjs";

/** VER: las cuentas declaradas (sin medir nada). */
export function ver(insumos) {
  return { insumos, cuentas: insumos.cuentasPropias ?? [] };
}

/** Lo que cambia en el ledger con estas cuentas en vez de las de hoy (o null sin ledger). */
function cambios(insumos, cuentasPropias) {
  if (!insumos.ledger) return null;
  return cambiosDeComposicion(componer(insumos).filas, componer(insumos, { cuentasPropias }).filas);
}

/** SIMULAR declarar una cuenta: `entrada` = {terminacion, institucion?, nota?}. */
function simularDeclarar(estado, entrada = {}) {
  const { insumos } = estado;
  const cuenta = {
    terminacion: entrada.terminacion,
    ...(entrada.institucion ? { institucion: entrada.institucion } : {}),
    ...(entrada.nota ? { nota: entrada.nota } : {}),
    declarada_en: insumos.hoy,
  };
  const lista = [...estado.cuentas, cuenta];
  const errores = erroresDeCuentasPropias(lista).filter((e) => e.startsWith(`cuenta#${lista.length}:`)).map((e) => e.split(":").slice(1).join(":"));
  if (errores.length) return negativa("regla-invalida", { errores });
  const efecto = cambios(insumos, lista);
  const local = ponerCuentaPropia(insumos.local, cuenta);
  return armarPlan({
    accion: "cuentas-propias.declarar",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    firma: { efecto: efecto?.firma ?? null, conteo: efecto?.conteo ?? null },
    despues: { local },
    numero: lista.length,
    conCarpeta: Boolean(cuenta.institucion),
    efecto: efecto ? efecto.conteo : null,
  });
}

/** SIMULAR quitar la cuenta `n` (desde 1). */
function simularQuitar(estado, { n }) {
  const { insumos } = estado;
  const total = estado.cuentas.length;
  if (!Number.isInteger(n) || n < 1 || n > total) return negativa("regla-fuera-de-rango", { total });
  const lista = estado.cuentas.filter((_, i) => i !== n - 1);
  const efecto = cambios(insumos, lista);
  const local = quitarCuentaPropia(insumos.local, n);
  return armarPlan({
    accion: "cuentas-propias.quitar",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    firma: { n, efecto: efecto?.firma ?? null },
    despues: { local },
    n,
    efecto: efecto ? efecto.conteo : null,
  });
}

export const declarar = Object.freeze({ ver, simular: simularDeclarar, aplicar: aplicarPlan });
export const quitar = Object.freeze({ ver, simular: simularQuitar, aplicar: aplicarPlan });
