// acciones/nombres-propios — DECLARAR tu nombre completo como lo imprime un banco (recibo 0329; D3 del
// capitán: lo que te mandas a ti mismo vuelve o se ahorra, es traspaso, no gasto ni ingreso).
//
// Una transferencia de salida cuyo BENEFICIARIO eres tú, o una entrada cuya DESCRIPCIÓN —o cuyo
// REMITENTE en el detalle que el estado imprime debajo (recibo 0332)— te nombra como
// quien manda, es `mecanica.traspaso-propio`. El nombre vive SÓLO en `nombres_propios` de
// `data/categorizacion-local.json` (gitignored), atado a un participante del modelo por su etiqueta: no
// entra al modelo, al store ni al sobre del asesor. Varios por participante (cada banco lo escribe a su
// modo).
//
//   · `declarar` — `simular` ata el nombre a un participante (el único, o el que se dice), lo juzga
//                  (`erroresDeNombresPropios` sobre la lista que quedaría), cuenta con cuántas
//                  transferencias casa y recompone el ledger CON él (conteos `antes→después`);
//                  `aplicar` lo escribe.
//   · `quitar`   — por número (desde 1), con la misma medición.
//
// LEAK-SAFE en lo que devuelve: conteos, categorías y el NÚMERO del participante en el modelo. El nombre
// y la etiqueta entran y se escriben; no vuelven en ningún error ni en ningún resumen.

import { erroresDeNombresPropios, ponerNombrePropio, quitarNombrePropio } from "../categorizacion-local.mjs";
import { compararNombre, nombreEnTexto, nombresDelHogar } from "../destino-transferencia.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";
import { componer, cambiosDeComposicion, armarPlan, negativa, aplicarPlan } from "./comun.mjs";

/** VER: los nombres declarados y los participantes del modelo (sin medir nada). */
export function ver(insumos) {
  return { insumos, nombres: insumos.nombresPropios ?? [], participantes: insumos.ledger?.participantes ?? [] };
}

/** El número (desde 1) del participante con esa etiqueta en el modelo, o null. */
export function numeroDeParticipante(participantes, etiqueta) {
  const i = participantes.findIndex((p) => normalizarEtiqueta(p) === normalizarEtiqueta(etiqueta ?? ""));
  return i >= 0 ? i + 1 : null;
}

/** Con cuántas filas del ledger casa UN nombre: salidas por su beneficiario, entradas por su descripción o por su REMITENTE (la cola de la entrada, recibo 0332). */
function coincidencias(base, nombre) {
  const nombres = nombresDelHogar({ declarados: [nombre] });
  const r = { salidas: 0, entradas: 0, parecidos: 0 };
  for (const f of base) {
    const como = f.monto_centavos < 0 ? (f.beneficiario ? compararNombre(f.beneficiario, nombres) : null)
      : f.monto_centavos > 0 ? (nombreEnTexto(f.descripcion, nombres) ?? (f.remitente ? compararNombre(f.remitente, nombres) : null)) : null;
    if (como === "propio") r[f.monto_centavos < 0 ? "salidas" : "entradas"] += 1;
    else if (como === "parecido") r.parecidos += 1;
  }
  return r;
}

/** Lo que cambia en el ledger con estos nombres en vez de los de hoy (o null sin ledger). */
function cambios(insumos, nombresPropios) {
  if (!insumos.ledger) return null;
  return cambiosDeComposicion(componer(insumos).filas, componer(insumos, { nombresPropios }).filas);
}

/** SIMULAR declarar un nombre: `entrada` = {nombre, participante?, nota?}. */
function simularDeclarar(estado, entrada = {}) {
  const { insumos, participantes } = estado;
  if (!participantes.length) return negativa("sin-participantes");
  let n;
  if (entrada.participante == null || String(entrada.participante).trim() === "") {
    if (participantes.length > 1) return negativa("participante-requerido", { total: participantes.length });
    n = 1;
  } else {
    n = numeroDeParticipante(participantes, entrada.participante);
    if (n == null) return negativa("participante-inexistente");
  }
  const nombre = {
    participante: participantes[n - 1],
    nombre: typeof entrada.nombre === "string" ? entrada.nombre.trim() : entrada.nombre,
    ...(entrada.nota ? { nota: entrada.nota } : {}),
    declarada_en: insumos.hoy,
  };
  const lista = [...estado.nombres, nombre];
  const errores = erroresDeNombresPropios(lista).filter((e) => e.startsWith(`nombre#${lista.length}:`)).map((e) => e.split(":").slice(1).join(":"));
  if (errores.length) return negativa("regla-invalida", { errores });
  const efecto = cambios(insumos, lista);
  const local = ponerNombrePropio(insumos.local, nombre);
  return armarPlan({
    accion: "nombres-propios.declarar",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    firma: { efecto: efecto?.firma ?? null, conteo: efecto?.conteo ?? null },
    despues: { local },
    numero: lista.length,
    participante: n,
    casa: insumos.ledger ? coincidencias(insumos.ledger.base, nombre) : null,
    efecto: efecto ? efecto.conteo : null,
  });
}

/** SIMULAR quitar el nombre `n` (desde 1). */
function simularQuitar(estado, { n }) {
  const { insumos } = estado;
  const total = estado.nombres.length;
  if (!Number.isInteger(n) || n < 1 || n > total) return negativa("regla-fuera-de-rango", { total });
  const lista = estado.nombres.filter((_, i) => i !== n - 1);
  const efecto = cambios(insumos, lista);
  const local = quitarNombrePropio(insumos.local, n);
  return armarPlan({
    accion: "nombres-propios.quitar",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    firma: { n, efecto: efecto?.firma ?? null },
    despues: { local },
    n,
    efecto: efecto ? efecto.conteo : null,
  });
}

export const declarar = Object.freeze({ ver, simular: simularDeclarar, aplicar: aplicarPlan });
export const quitar = Object.freeze({ ver, simular: simularQuitar, aplicar: aplicarPlan });
