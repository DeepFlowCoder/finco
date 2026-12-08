// comisiones-modelo — las COMISIONES del banco clasificadas (`SPEC-app-local§suscripciones`, PR 2,
// recibo 0388). PURO: sin `fs`, sin libro, sin reloj (`hoy` llega de quien arma).
//
// EL UNIVERSO ES EL DE `loDelBanco`: lo de `gasto.comisiones` que `clasificarCostoExplicito` no
// reconoce como interés ni IVA, por la MISMA función (`mesDeComision`). Así cada peso se cuenta UNA
// vez: Σ de este bloque = las comisiones de «Lo que le pagas al banco», mes por mes y al centavo; y
// el detector de suscripciones (`detectarRecurrentes`) las deja fuera.
//
//   · CLASE: `clasificarComision`, catálogo cerrado `CLASES_DE_COMISION`; el vocabulario de cada
//     clase es una lista cerrada de este módulo y lo que no casa queda `otra`, nombrado.
//   · GRUPO `(carpeta, clase)`: con cadencia entra al MISMO detector (`patronDe`); si no, «a tu
//     ritmo» = lo cobrado en los meses OBSERVADOS completos ÷ esos meses, con su denominador.
//   · CONFIANZA: segura (el texto nombra la clase) · probable (`otra` o a medias) · posible (una fila
//     FUERA de Comisiones cuyo texto parece comisión: se ofrece a la cola de categorizar, jamás se
//     recategoriza sola, y no entra a ninguna suma).
//   · Intereses e IVA NO son una decisión: viajan como CONTEXTO, copiados de `loDelBanco` intactos.

import { filasDeGasto, mesDeComision } from "./gasto-modelo.mjs";
import { observacionDelGasto } from "./gasto-observacion.mjs";
import { clasificarCostoExplicito } from "./costo-tarjetas.mjs";
import { patronDe, costoDe, CICLOS_SEGURA } from "./recurrentes-modelo.mjs";
import { fechaCorta, mesCorto } from "./nombres-del-hogar.mjs";

export const CLASES_DE_COMISION = Object.freeze([
  "anualidad", "pago-tardio", "manejo-de-cuenta", "cajero", "disposicion-de-efectivo", "sobregiro", "otra",
]);
/** Lo que el texto dice de su clase: la NOMBRA, la sugiere A MEDIAS, o nada (`otra`). */
export const CERTEZAS_DE_CLASE = Object.freeze(["nombra", "a-medias", "ninguna"]);
/** Cómo se lee lo que cuesta un grupo: con cadencia (el detector) o a tu ritmo. */
export const RITMOS_DE_COMISION = Object.freeze(["cadencia", "a-tu-ritmo"]);
export const CONFIANZAS_DE_COMISION = Object.freeze(["segura", "probable", "posible"]);
export const CATEGORIA_COMISIONES = "gasto.comisiones";

const normalizar = (s) => String(s ?? "")
  .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\s+/g, " ").trim();

/**
 * El vocabulario, CERRADO y en orden: la primera clase que casa gana (la disposición de efectivo
 * antes que el cajero: «disposición de efectivo en cajero» es disposición). `nombra` = el texto
 * dice la clase; `a_medias` = la sugiere sin decirla («comisión retiro» no dice si fue en otro
 * banco).
 */
const VOCABULARIO = Object.freeze([
  { clase: "disposicion-de-efectivo", nombra: [/\bdisposicion(es)? (de )?efectivo\b/, /\bdisp\.? (de )?efectivo\b/, /\badelanto de efectivo\b/, /\bcash advance\b/], a_medias: [] },
  { clase: "sobregiro", nombra: [/\bsobregiro\b/, /\b(in)?suficiencia de fondos\b/, /\bsin fondos\b/], a_medias: [/\bcheque devuelto\b/] },
  { clase: "pago-tardio", nombra: [/\bpago tardio\b/, /\bpago extemporaneo\b/, /\bfalta de pago\b/, /\bpago fuera de (tiempo|fecha)\b/, /\bgastos? de cobranza\b/], a_medias: [/\bpenalizacion\b/, /\bmoratori[oa]s?\b/] },
  { clase: "anualidad", nombra: [/\banualidad\b/, /\bcuota anual\b/, /\bmembresia anual\b/], a_medias: [] },
  { clase: "manejo-de-cuenta", nombra: [/\bmanejo de cuenta\b/, /\bcuota de manejo\b/, /\bsaldo (promedio )?minimo\b/, /\bmantenimiento de cuenta\b/], a_medias: [/\bcomision mensual\b/, /\bmantenimiento\b/] },
  { clase: "cajero", nombra: [/\bcajero\b/, /\batm\b/, /\bretiro (en )?otro banco\b/, /\bconsulta de saldo\b/], a_medias: [/\bretiro\b/, /\bconsulta\b/] },
]);

/** ¿El texto PARECE comisión aunque la fila esté en otra categoría? (lista cerrada; un retiro a secas no). */
const PARECE_COMISION = /\bcomision(es)?\b|\banualidad\b|\bsobregiro\b|\bcuota de manejo\b|\bmanejo de cuenta\b|\bpago tardio\b|\bpenalizacion\b/;

/** La clase de una comisión por su texto: `{clase, certeza}` (`otra` + `ninguna` si nada casa). */
export function clasificarComision(descripcion) {
  const d = normalizar(descripcion);
  for (const v of VOCABULARIO) if (v.nombra.some((re) => re.test(d))) return { clase: v.clase, certeza: "nombra" };
  for (const v of VOCABULARIO) if (v.a_medias.some((re) => re.test(d))) return { clase: v.clase, certeza: "a-medias" };
  return { clase: "otra", certeza: "ninguna" };
}

/** ¿Una fila FUERA de Comisiones tiene texto de comisión? (y no es interés ni IVA). */
export function pareceComision(descripcion) {
  return clasificarCostoExplicito(descripcion) === null && PARECE_COMISION.test(normalizar(descripcion));
}

/**
 * «Cómo se evita», catálogo cerrado de tú y sin enlaces externos (cero `://`). `lleva_a` son
 * destinos de la app, en palabras de un catálogo cerrado (`LUGARES_DE_LA_APP`); la vista los traduce.
 */
export const LUGARES_DE_LA_APP = Object.freeze(["plan", "semana"]);
export const COMO_SE_EVITA = Object.freeze({
  "anualidad": { texto: "Pide al banco que te la quite o te la bonifique: muchas tarjetas la perdonan si las usas cierto monto al año. Si ya no usas la tarjeta, cancelarla también la quita.", lleva_a: [] },
  "pago-tardio": { texto: "Paga al menos el mínimo antes de la fecha límite: tu plan y «Tu semana» te dicen cuándo vence cada tarjeta.", lleva_a: ["plan", "semana"] },
  "manejo-de-cuenta": { texto: "Suele cobrarse cuando el saldo promedio baja del mínimo de la cuenta. Mantener ese mínimo, o cambiar a una cuenta sin comisión, la quita.", lleva_a: [] },
  "cajero": { texto: "Retira en cajeros de tu propio banco: en otro banco se cobra por retiro y a veces por consulta.", lleva_a: [] },
  "disposicion-de-efectivo": { texto: "Sacar efectivo con la tarjeta de crédito cobra comisión e interés desde ese día; para el efectivo usa tu tarjeta de débito.", lleva_a: [] },
  "sobregiro": { texto: "Se cobra cuando un cargo pasa sin fondos en la cuenta. Revisa tu saldo antes de tus cargos fijos, o pide que te desactiven el sobregiro.", lleva_a: [] },
  "otra": { texto: "Su texto no dice qué comisión es: revisa tu estado de cuenta o pregúntale al banco qué la genera.", lleva_a: [] },
});
/** Intereses e IVA: contexto, no decisión. */
export const DICHO_INTERESES = "No se cancelan: los baja tu plan de pagos.";

const porNombre = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const importe = (f) => -f.monto_centavos;
const veces = (n) => `${n} ${n === 1 ? "vez" : "veces"}`;
const meses = (n) => `${n} ${n === 1 ? "mes observado" : "meses observados"}`;

/**
 * ¿Hay cadencia? El detector junta dos cobros; aquí se exige además lo que el detector llama
 * «el patrón se cumple»: mensual con ≥ `CICLOS_SEGURA` ciclos, anual con 2; importe fijo o acotado;
 * un solo cobro por ciclo. Si no, el grupo se lee a tu ritmo (un pago tardío no es un servicio).
 */
function cadenciaDe(p) {
  if (!p || p.importe.clase === "variable" || p.fuera > 0) return null;
  return p.racha.cobros.length >= (p.cadencia === "mensual" ? CICLOS_SEGURA : 2) ? p : null;
}

/**
 * EL BLOQUE. `filas`: las del libro compuesto; `tax`: la taxonomía; `intervalos`: los de
 * `intervalosDeEstados`; `meses`: la MISMA ventana que recibe `loDelBanco` (la suma cruzada se
 * hace sobre ella); `banco`: lo que `loDelBanco` devolvió, del que se COPIAN intereses e IVA.
 *
 * @returns {{grupos:Array, posibles:Array, total_centavos:number, por_mes:Object, se_cobra:Object, contexto:Object|null}}
 */
export function comisionesDelBanco({ filas = [], tax, hoy, intervalos = [], meses: ventana = [], banco = null }) {
  const gasto = filasDeGasto(filas, tax);
  const enVentana = new Set(ventana);
  const observadores = new Map();
  const observacionEn = (institucion) => {
    if (!observadores.has(institucion)) observadores.set(institucion, observacionDelGasto({ filas, instituciones: [institucion], intervalos, hoy }));
    return observadores.get(institucion);
  };

  const grupos = new Map();
  const posibles = [];
  for (const f of gasto) {
    const mes = mesDeComision(f);
    if (mes === null) {
      // Fuera de Comisiones y con texto de comisión: «Posible», listado y fuera de toda suma.
      const m = String(f.fecha).slice(0, 7);
      if (f.categoria !== CATEGORIA_COMISIONES && enVentana.has(m) && pareceComision(f.descripcion)) {
        posibles.push({ linea_hash: f.linea_hash ?? null, fecha: f.fecha, institucion: f.institucion ?? null, categoria: f.categoria ?? null, clase: clasificarComision(f.descripcion).clase, importe_centavos: importe(f), confianza: "posible" });
      }
      continue;
    }
    const { clase, certeza } = clasificarComision(f.descripcion);
    const institucion = f.institucion ?? null;
    const id = `${institucion ?? ""}|${clase}`;
    const g = grupos.get(id) ?? grupos.set(id, { id, institucion, clase, filas: [], certezas: new Set() }).get(id);
    g.filas.push({ ...f, _mes: mes });
    g.certezas.add(certeza);
  }

  const lista = [];
  for (const g of [...grupos.values()].sort((a, b) => porNombre(a.id, b.id))) {
    const cobros = [...g.filas].sort((a, b) => porNombre(a.fecha, b.fecha) || a.monto_centavos - b.monto_centavos);
    const deVentana = cobros.filter((f) => enVentana.has(f._mes));
    const por_mes = Object.fromEntries(ventana.map((m) => [m, 0]));
    for (const f of deVentana) por_mes[f._mes] += importe(f);
    const total = deVentana.reduce((a, f) => a + importe(f), 0);
    // Un grupo con cobros sólo fuera de la ventana no es de este periodo.
    if (!deVentana.length) continue;

    const obs = observacionEn(g.institucion);
    const p = cadenciaDe(patronDe(cobros, obs.observado, hoy));
    let ritmo;
    if (p) {
      const ultimo = p.racha.cobros.at(-1);
      const ya = p.vida.estado === "ya-no-cobra";
      ritmo = {
        tipo: "cadencia", cadencia: p.cadencia, ciclos: p.racha.cobros.length, importe: p.importe, vida: p.vida,
        costo: ya ? null : costoDe({ cadencia: p.cadencia, ultimo: { importe_centavos: importe(ultimo) } }),
        dicho: `${p.racha.cobros.length} cobros ${p.cadencia === "mensual" ? "mensuales" : "anuales"} seguidos (desde ${mesCorto(p.racha.cobros[0].fecha.slice(0, 7))})`
          + (ya ? `; no cobró hacia el ${fechaCorta(p.vida.esperado)}, y esos días están en tus estados` : ""),
      };
    } else {
      // A tu ritmo: sólo los meses de la ventana que la carpeta tiene COMPLETOS. Un mes sin estado
      // no es un mes sin comisión: no entra al denominador ni a la suma.
      const observados = ventana.filter((m) => obs.completo(m));
      const enObservados = deVentana.filter((f) => observados.includes(f._mes));
      const suma = enObservados.reduce((a, f) => a + importe(f), 0);
      const al_mes = observados.length ? Math.round(suma / observados.length) : null;
      ritmo = {
        tipo: "a-tu-ritmo", veces: enObservados.length, meses_observados: observados.length, suma_centavos: suma,
        costo: al_mes === null ? null : { al_mes_centavos: al_mes, al_anio_centavos: 12 * al_mes, aproximado: true, a_tu_ritmo: true },
        dicho: observados.length
          ? `${veces(enObservados.length)} en ${meses(observados.length)}`
          : "ningún mes completo observado en esta carpeta: sin ritmo que decir",
      };
    }
    const certeza = g.certezas.has("ninguna") ? "ninguna" : g.certezas.has("a-medias") ? "a-medias" : "nombra";
    const confianza = g.clase !== "otra" && certeza === "nombra" ? "segura" : "probable";
    const ultimo = cobros.at(-1);
    lista.push({
      id: g.id, institucion: g.institucion, clase: g.clase, confianza,
      n: deVentana.length, total_centavos: total, por_mes,
      ritmo,
      ultimo: { fecha: ultimo.fecha, importe_centavos: importe(ultimo), linea_hash: ultimo.linea_hash ?? null },
      // Todos los cobros del grupo: la decisión del capitán se ancla en uno y su estado se deriva
      // contra los que siguen (`decisiones-recurrentes`, el acto de PR 5).
      cobros: cobros.map((f) => ({ fecha: f.fecha, importe_centavos: importe(f), linea_hash: f.linea_hash ?? null })),
      evidencia: [
        { criterio: "clase", cumple: certeza === "nombra" ? "si" : "no", dicho: certeza === "nombra" ? "el texto nombra la comisión" : certeza === "a-medias" ? "el texto la sugiere, sin nombrarla" : "el texto no dice qué comisión es" },
        { criterio: "categoria", cumple: "si", dicho: "está en Comisiones" },
        { criterio: "ritmo", cumple: ritmo.costo ? "si" : "sin-observar", dicho: ritmo.dicho },
      ],
      como_se_evita: COMO_SE_EVITA[g.clase],
    });
  }

  const orden = (a, b) => (b.ritmo.costo?.al_anio_centavos ?? -1) - (a.ritmo.costo?.al_anio_centavos ?? -1) || b.total_centavos - a.total_centavos || porNombre(a.id, b.id);
  lista.sort(orden);
  posibles.sort((a, b) => porNombre(b.fecha, a.fecha) || porNombre(a.linea_hash ?? "", b.linea_hash ?? ""));

  const por_mes = Object.fromEntries(ventana.map((m) => [m, lista.reduce((a, g) => a + g.por_mes[m], 0)]));
  const suman = lista.filter((g) => g.ritmo.costo);
  return {
    grupos: lista,
    posibles,
    total_centavos: lista.reduce((a, g) => a + g.total_centavos, 0),
    por_mes,
    // Lo que se cobra solo, AL MES: los grupos con costo (con cadencia vigente o con ritmo medido).
    se_cobra: {
      al_mes_centavos: suman.reduce((a, g) => a + g.ritmo.costo.al_mes_centavos, 0),
      al_anio_centavos: suman.reduce((a, g) => a + g.ritmo.costo.al_anio_centavos, 0),
      n: suman.length,
      fuera: { sin_ritmo: lista.length - suman.length, posibles: posibles.length },
    },
    contexto: banco ? contextoDelBanco(banco) : null,
  };
}

/** Intereses e IVA, COPIADOS de `loDelBanco` (no se recalculan): contexto, no decisión. */
function contextoDelBanco(banco) {
  const medidos = (banco.meses ?? []).filter((m) => m.estados > 0);
  return {
    intereses_centavos: medidos.reduce((a, m) => a + m.intereses_centavos, 0),
    iva_centavos: medidos.reduce((a, m) => a + m.iva_centavos, 0),
    n_meses_medidos: banco.n_meses_medidos,
    n_mixtos: banco.n_mixtos,
    dicho: DICHO_INTERESES,
    lleva_a: ["plan"],
  };
}
