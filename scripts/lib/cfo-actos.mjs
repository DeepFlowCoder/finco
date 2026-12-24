// @ts-check
// cfo-actos — lo que el CFO de finco puede hacer SIN el clic del capitán, y nada más.
// PURO: no abre disco, ni ledger, ni procesos. SPEC-finanzas§1-D2 (enmienda FIC-91, FC-Entry 064):
// la delegación cero de §1-D2 se abre SÓLO para estos dos actos, ambos reversibles y anotados.
//
//   1. CARGAR un estado de la bandeja cuando el cuadre contra sus propios totales da EXACTO
//      (`cuadra`). «Casi cuadra», descuadre explicable, no verificable, rechazo o lectura por OCR
//      esperan al capitán. Se deshace RETIRANDO el estado; el PDF se queda.
//   2. VOLVER REGLA una categoría que el capitán confirmó cinco veces sin corregirla (la
//      propuesta «convertir» de `propuestas.mjs`, con la memoria de `memoria-categoria.mjs` de
//      segundo juez). Se deshace QUITANDO la regla.
//
// El juez de cada acto es el que ya existía; esta lib sólo decide si el CFO puede pasar sin
// preguntar, y lleva la bitácora ENCADENADA de lo que hizo (cada entrada firma a la anterior).
import { createHash } from "node:crypto";
import { TIPO_CONVERTIR } from "./propuestas.mjs";
import { indexar } from "./reclasificacion.mjs";
import { palabrasSignificativas } from "./grupos-residuo.mjs";
import { NOTA_CAMBIADA } from "./memoria-categoria.mjs";

/** Lista CERRADA: un acto que no esté acá no lo hace el CFO. Ampliarla es una decisión del capitán. */
export const ACTOS_DEL_CFO = Object.freeze(["cargar", "regla"]);
/** El acto que sólo el capitán dispara (botón «Deshacer»); queda en la misma cadena. */
export const ACTO_DESHACER = "deshacer";
/** Lo que el CFO NUNCA hace, dicho en el vocabulario de la visión; la prueba lo cruza con la lista cerrada. */
export const NUNCA_DEL_CFO = Object.freeze(["pagar", "mover-dinero", "quitar-cuentas-o-deudas", "corregir-importes", "borrar-filas", "instalar-versiones", "contestar-en-tu-semana"]);
/** Confirmaciones del capitán, sin una sola corrección, para volver regla una categoría. */
export const UMBRAL_CONFIRMACIONES = 5;
/** La ÚNICA verificación de un dry-run de ingesta que deja pasar al CFO sin preguntar (`verificacionDeSimulacion`). */
export const VERIFICACION_QUE_PASA = "cuadra";

/**
 * ¿Puede el CFO cargar este estado sin preguntar? `simulacion` = {salio:boolean, verificacion} de un
 * DRY-RUN de la ingesta (`salio`: terminó sin rechazo). Sólo `cuadra` pasa; todo lo demás espera con
 * su motivo (kebab, sin cifras).
 */
export function juzgarCarga({ via, simulacion, yaDeshecha = false }) {
  if (via !== "pegar") return { hace: false, motivo: "por-ocr" };
  if (yaDeshecha) return { hace: false, motivo: "ya-deshecha" };
  if (!simulacion?.salio) return { hace: false, motivo: "rechazada" };
  if (simulacion.verificacion === VERIFICACION_QUE_PASA) return { hace: true, motivo: null };
  return { hace: false, motivo: simulacion.verificacion === "descuadre" ? "casi-cuadra" : "sin-verificar" };
}

/** La huella de una regla (sin fecha ni nota): con ella se la encuentra aunque cambie su número. */
export function huellaDeRegla(r) {
  const cuerpo = JSON.stringify([r.texto, r.categoria, r.lado, [...r.instituciones].sort(), r.importes_centavos ?? null]);
  return createHash("sha256").update(cuerpo).digest("hex").slice(0, 16);
}

/**
 * De las propuestas «convertir», cuáles puede aceptar el CFO sin preguntar. `memoria` es
 * `entrenarMemoria(filas, tax)`. Una confirmación es una fila que el capitán marcó a mano (origen
 * `manual`); una CORRECCIÓN es otra fila manual con el mismo comercio y OTRA categoría, o una
 * elegida contra la sugerencia (`sugerida-cambiada`).
 * @returns {{aceptables:Array, esperan:Array<{id:string, motivo:string}>}}
 */
export function reglasQueElCfoAcepta({ propuestas, filas, filasPorId, store, memoria, deshechas = new Set() }) {
  const porLinea = indexar(store);
  const aceptables = [];
  const esperan = [];
  for (const p of propuestas) {
    if (p.tipo !== TIPO_CONVERTIR) continue;
    const espera = (motivo) => esperan.push({ id: p.id, motivo });
    if (deshechas.has(huellaDeRegla(p.regla))) { espera("ya-deshecha"); continue; }
    if (p.filas.length < UMBRAL_CONFIRMACIONES) { espera("pocas-confirmaciones"); continue; }
    const cabeza = p.id.split("|").slice(2).join("|");
    const enContra = filas.some((f) => f.origen === "manual" && f.lado === p.regla.lado && f.categoria !== p.categoria
      && palabrasSignificativas(f.descripcion)[0] === cabeza);
    const cambiada = p.filas.some((id) => porLinea.get(filasPorId.get(id)?.linea_hash)?.nota === NOTA_CAMBIADA);
    if (enContra || cambiada) { espera("corregida"); continue; }
    const sug = memoria.sugerirGrupo(p.filas.map((id) => filasPorId.get(id)));
    if (!sug.ok || sug.categoria !== p.categoria) { espera("sin-acuerdo-de-la-memoria"); continue; }
    aceptables.push(p);
  }
  return { aceptables, esperan };
}

// ── LA BITÁCORA ENCADENADA ───────────────────────────────────────────────────────────────────
export const GENESIS = "0".repeat(64);
const CLAVES_DE_REF = Object.freeze({
  cargar: ["institucion", "periodo", "estado", "archivo"],
  regla: ["huella", "categoria"],
  [ACTO_DESHACER]: ["de"],
});
const RE_HUELLA = /^[0-9a-f]{16}$/;
const RE_KEBAB = /^[\p{L}\p{N}][\p{L}\p{N}._/-]{0,79}$/u;
const canonico = (v) => (Array.isArray(v) ? `[${v.map(canonico).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(",")}}` : JSON.stringify(v));
const firmar = (prev, cuerpo) => createHash("sha256").update(`${prev}\n${canonico(cuerpo)}`).digest("hex");

/** La entrada que sigue a `anterior` (o a nada). `ref` lleva sólo las claves de su acto. */
export function entradaEncadenada(anterior, { acto, ref, inicio, por = "cfo" }) {
  if (acto !== ACTO_DESHACER && !ACTOS_DEL_CFO.includes(acto)) throw new Error("acto-fuera-de-la-lista");
  const claves = CLAVES_DE_REF[acto];
  if (!claves.every((k) => Object.hasOwn(ref ?? {}, k)) || Object.keys(ref).some((k) => !claves.includes(k))) throw new Error("ref-invalida");
  const n = (anterior?.n ?? 0) + 1;
  const prev = anterior?.hash ?? GENESIS;
  const cuerpo = { n, inicio, por, acto, ref };
  // Lo que el lector rechazaría no se firma: una entrada así pararía al CFO en cada pasada siguiente.
  const roto = formaDeEntrada(cuerpo);
  if (roto) throw new Error(roto);
  return { ...cuerpo, prev, hash: firmar(prev, cuerpo) };
}

/** La forma de UNA entrada (acto, autor, fecha y valores de `ref`); `null` si es válida. Escribir y leer la comparten. */
function formaDeEntrada(e) {
  if (e.acto !== ACTO_DESHACER && !ACTOS_DEL_CFO.includes(e.acto)) return "acto-fuera-de-la-lista";
  if (!["cfo", "capitan"].includes(e.por) || !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(e.inicio ?? "")) return "forma-invalida";
  const claves = CLAVES_DE_REF[e.acto];
  if (!e.ref || Object.keys(e.ref).length !== claves.length || !claves.every((k) => Object.hasOwn(e.ref, k))) return "forma-invalida";
  const valido = e.acto === "cargar" ? RE_KEBAB.test(e.ref.institucion) && /^\d{4}-\d\d$/.test(e.ref.periodo) && RE_HUELLA.test(e.ref.estado) && RE_HUELLA.test(e.ref.archivo)
    : e.acto === "regla" ? RE_HUELLA.test(e.ref.huella) && RE_KEBAB.test(e.ref.categoria)
      : Number.isInteger(e.ref.de) && e.ref.de >= 1 && e.ref.de < e.n;
  return valido ? null : "forma-invalida";
}

/** Verifica forma, orden y cadena. `ok:false` dice la PRIMERA entrada rota y por qué. */
export function verificarCadena(entradas) {
  let prev = GENESIS;
  for (const [i, e] of entradas.entries()) {
    const roto = (motivo) => ({ ok: false, n: e?.n ?? i + 1, motivo });
    if (!e || e.n !== i + 1 || e.prev !== prev) return roto("cadena-rota");
    const forma = formaDeEntrada(e);
    if (forma) return roto(forma);
    const { prev: _p, hash, ...cuerpo } = e;
    if (hash !== firmar(prev, cuerpo)) return roto("cadena-rota");
    prev = hash;
  }
  return { ok: true, n: entradas.length };
}

/** Lo hecho, con su estado: `hecho` o `deshecho`. Sólo los actos del CFO; los deshacer los cierran. */
export function actosConEstado(entradas) {
  const deshechos = new Set(entradas.filter((e) => e.acto === ACTO_DESHACER).map((e) => e.ref.de));
  return entradas.filter((e) => e.acto !== ACTO_DESHACER).map((e) => ({ ...e, estado: deshechos.has(e.n) ? "deshecho" : "hecho" }));
}
/** Huellas de lo que el capitán deshizo: el CFO no lo vuelve a hacer. */
export function loDeshecho(entradas) {
  const actos = actosConEstado(entradas).filter((e) => e.estado === "deshecho");
  return {
    archivos: new Set(actos.filter((e) => e.acto === "cargar").map((e) => e.ref.archivo)),
    reglas: new Set(actos.filter((e) => e.acto === "regla").map((e) => e.ref.huella)),
  };
}
