// vivienda-mensual — la VIVIENDA como un TOTAL por mes (instrucción del capitán 2026-10-05, recibo 0237).
//
// POR QUÉ EXISTE. El capitán paga la vivienda cada mes en tres piezas: dos (a veces tres) retiros
// sin tarjeta para la renta y UNA transferencia para el mantenimiento. Ninguna pieza tiene importe
// fijo —los retiros van redondeados a múltiplos de 100 y el mantenimiento varía unos 50 pesos— pero
// las tres juntas suman, «al rededor», un TOTAL MENSUAL que él conoce. Las reglas por importe exacto
// del recibo 0236 (`renta`, `manten`) capturan las tandas de importe repetido y se pierden los meses
// en que el importe cambió; el banco no imprime al beneficiario de la transferencia, así que la única
// evidencia que reconoce las tres piezas a la vez es su SUMA.
//
// QUÉ HACE: por mes calendario busca el subconjunto de {retiros sin tarjeta} + UNA {transferencia de
// salida} cuya suma cae dentro de `total ± tolerancia`. El total y la tolerancia los DECLARA el
// capitán en `data/categorizacion-local.json` (gitignored): el repo no contiene ni una cifra suya.
//
// TRES REGLAS DURAS, y la primera es la que no se negocia
//
// 1. UNICIDAD. Si dos combinaciones DISTINTAS caben en la tolerancia, el mes es AMBIGUO y no se
//    clasifica nada: se REPORTA, con qué tienen en común las combinaciones. Elegir «la más cercana al
//    total» sería adivinar dentro de una tolerancia que el capitán declaró justamente porque no hay
//    exactitud. Medido sobre una copia del ledger (recibo 0237): en TODOS los meses ambiguos los
//    retiros coinciden y lo que difiere es la transferencia — hay varias del mismo tamaño en el mes.
// 2. NUNCA MÁS DE UNA TRANSFERENCIA, y entre `min_retiros` y `max_retiros` retiros (2 y 3 por
//    default, tope `TOPE_RETIROS`). Más piezas = más coincidencias: con UN retiro la medición
//    encontró totales falsos que «cuadran» lejos del verdadero.
// 3. SÓLO DECIDE LO QUE RESUELVE. Un mes sin combinación o ambiguo queda como está (lo deciden las
//    reglas por importe y la taxonomía, como hoy). En un mes RESUELTO manda ella sobre sus
//    candidatas: lo elegido es `gasto.vivienda`, los retiros no elegidos son `gasto.efectivo` (dinero
//    para gastar) y ninguna regla por importe puede sumar otra pieza de vivienda en ese mes.
//
// LOS HECHOS DEL CAPITÁN RESTRINGEN LA BÚSQUEDA (`fijas` / `excluidas`, los arma quien compone): una
// fila que él marcó a mano como vivienda TIENE que estar en la combinación; una que marcó (o mandó
// por una regla suya) a otra categoría NO puede estar. Así un mes ambiguo se resuelve con UN acto:
// marcar cuál de las transferencias es el mantenimiento.
//
// PURO: no toca disco ni base. LEAK-SAFE en lo que el CLI imprime: estados, conteos, carpetas y la
// cercanía en CUBETAS. Los ids viajan para que quien compone aplique; un importe no sale nunca.

export const CATEGORIA_VIVIENDA = "gasto.vivienda";
export const CATEGORIA_RESTO = "gasto.efectivo";
export const MARCADOR = "vivienda-mensual";
export const MARCADOR_RESTO = "vivienda-mensual:resto";
// Default MEDIDO (recibo 0237): ±50 pesos es la mitad del paso con que se redondean los retiros y la
// variación declarada del mantenimiento. A ±100 la mayoría de los meses se vuelve AMBIGUA (hay varias
// transferencias del mismo tamaño a menos de 100 pesos entre sí); a ±25 no se gana nada.
export const TOLERANCIA_DEFAULT_CENTAVOS = 5000;
export const MIN_RETIROS_DEFAULT = 2;
export const MAX_RETIROS_DEFAULT = 3;
export const TOPE_RETIROS = 4;
export const TEXTO_RETIRO_DEFAULT = "sin tarjeta";
export const TEXTO_TRANSFERENCIA_DEFAULT = "pago transf";
export const ESTADOS_DE_MES = ["resuelto", "ambiguo", "sin-combinacion"];

const CLAVES = new Set(["total_centavos", "tolerancia_centavos", "instituciones", "texto_retiro", "texto_transferencia", "min_retiros", "max_retiros", "nota", "declarada_en"]);
const MIN_TEXTO = 3;

const esEntero = (n, min) => Number.isInteger(n) && n >= min;

/** Errores de la declaración (motivos kebab). No devuelve ni el total ni un texto. */
export function erroresDeViviendaMensual(v, tax) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return ["vivienda-no-objeto"];
  const e = [];
  for (const k of Object.keys(v)) if (!CLAVES.has(k)) e.push(`clave-desconocida:${k}`);
  if (!esEntero(v.total_centavos, 1)) e.push("total-invalido");
  if (!esEntero(v.tolerancia_centavos, 0)) e.push("tolerancia-invalida");
  else if (esEntero(v.total_centavos, 1) && v.tolerancia_centavos >= v.total_centavos) e.push("tolerancia-mayor-que-el-total");
  if (!Array.isArray(v.instituciones) || v.instituciones.length === 0
    || !v.instituciones.every((i) => typeof i === "string" && i.trim() !== "")) e.push("instituciones-invalidas");
  const tr = typeof v.texto_retiro === "string" ? v.texto_retiro.trim().toLowerCase() : "";
  const tt = typeof v.texto_transferencia === "string" ? v.texto_transferencia.trim().toLowerCase() : "";
  if (tr.length < MIN_TEXTO) e.push("texto-retiro-corto");
  if (tt.length < MIN_TEXTO) e.push("texto-transferencia-corto");
  // Un texto dentro del otro haría que la misma fila fuera retiro Y transferencia.
  if (tr.length >= MIN_TEXTO && tt.length >= MIN_TEXTO && (tr.includes(tt) || tt.includes(tr))) e.push("textos-se-solapan");
  if (!esEntero(v.min_retiros, 1) || !esEntero(v.max_retiros, 1) || v.min_retiros > v.max_retiros || v.max_retiros > TOPE_RETIROS) e.push("retiros-fuera-de-rango");
  if (v.nota != null && typeof v.nota !== "string") e.push("nota-invalida");
  if (v.declarada_en != null && !/^\d{4}-\d{2}-\d{2}$/.test(v.declarada_en)) e.push("declarada_en-invalida");
  // Las dos categorías que escribe tienen que existir y admitir un cargo: si la taxonomía cambia, la
  // declaración se rechaza nombrada en vez de escribir una categoría que ya no está.
  const cats = new Map((tax?.categorias || []).map((c) => [c.id, c]));
  for (const [id, motivo] of [[CATEGORIA_VIVIENDA, "categoria-vivienda-ausente"], [CATEGORIA_RESTO, "categoria-resto-ausente"]]) {
    const c = cats.get(id);
    if (!c || !["cargo", "ambos"].includes(c.lado ?? "ambos")) e.push(motivo);
  }
  return e;
}

/** La declaración que arma el CLI: lo no tecleado toma su default (el archivo lleva TODO explícito). */
export function declaracionDeVivienda({ total_centavos, tolerancia_centavos = TOLERANCIA_DEFAULT_CENTAVOS, instituciones, texto_retiro = TEXTO_RETIRO_DEFAULT,
  texto_transferencia = TEXTO_TRANSFERENCIA_DEFAULT, min_retiros = MIN_RETIROS_DEFAULT, max_retiros = MAX_RETIROS_DEFAULT, nota, declarada_en }) {
  return {
    total_centavos, tolerancia_centavos, instituciones, texto_retiro, texto_transferencia, min_retiros, max_retiros,
    ...(nota ? { nota } : {}), ...(declarada_en ? { declarada_en } : {}),
  };
}

/** ¿Es esta fila candidata, y de qué forma? `retiro` gana si llevara los dos textos (no puede: se rechazan solapados). */
export function formaDeCandidata(f, v) {
  if (!f || f.lado !== "cargo" || !v.instituciones.includes(f.institucion)) return null;
  if (!Number.isFinite(f.monto_centavos) || f.monto_centavos >= 0 || !/^\d{4}-\d{2}/.test(String(f.fecha || ""))) return null;
  const d = String(f.descripcion || "").toLowerCase();
  if (d.includes(v.texto_retiro.trim().toLowerCase())) return "retiro";
  if (d.includes(v.texto_transferencia.trim().toLowerCase())) return "transferencia";
  return null;
}

/** Cuán lejos quedó la combinación más cercana, en CUBETAS de pesos (jamás la cifra). */
export function cubetaDeCercania(centavos) {
  if (!Number.isFinite(centavos)) return null;
  if (centavos <= 5000) return "≤50";
  if (centavos <= 10000) return "≤100";
  if (centavos <= 20000) return "≤200";
  if (centavos <= 50000) return "≤500";
  return ">500";
}

function subconjuntos(arr, kmin, kmax) {
  const out = [];
  const rec = (i, cur) => {
    if (cur.length >= kmin) out.push([...cur]);
    if (cur.length === kmax) return;
    for (let j = i; j < arr.length; j++) { cur.push(arr[j]); rec(j + 1, cur); cur.pop(); }
  };
  rec(0, []);
  return out;
}

/**
 * Resuelve UN mes. `retiros`/`transferencias` = filas candidatas del mes (ya sin las excluidas).
 * @returns {{estado, motivo, n_combinaciones, n_aciertos, elegidas:number[], resto:number[], otras:number[],
 *   solo_transferencia:boolean|null, candidatas_transferencia:number, cercania:string|null}}
 */
export function resolverMes({ retiros, transferencias, v, fijas = new Set() }) {
  const total = v.total_centavos;
  const tol = v.tolerancia_centavos;
  const fr = retiros.filter((f) => fijas.has(f.id));
  const ft = transferencias.filter((f) => fijas.has(f.id));
  const base = { n_combinaciones: 0, n_aciertos: 0, elegidas: [], resto: [], otras: [], candidatas: [], solo_transferencia: null, candidatas_transferencia: 0, cercania: null };
  const sin = (motivo, extra = {}) => ({ estado: "sin-combinacion", motivo, ...base, ...extra });
  if (retiros.length < v.min_retiros) return sin(retiros.length === 0 ? "sin-retiros" : "pocos-retiros");
  if (transferencias.length === 0) return sin("sin-transferencias");
  if (ft.length > 1 || fr.length > v.max_retiros) return sin("fijadas-incompatibles");
  const trs = ft.length === 1 ? ft : transferencias;
  const aciertos = [];
  let n = 0;
  let cerca = Infinity;
  for (const s of subconjuntos(retiros, v.min_retiros, v.max_retiros)) {
    if (fr.length && !fr.every((f) => s.includes(f))) continue;
    const sr = s.reduce((a, f) => a + Math.abs(f.monto_centavos), 0);
    for (const t of trs) {
      n += 1;
      const dif = Math.abs(sr + Math.abs(t.monto_centavos) - total);
      if (dif < cerca) cerca = dif;
      if (dif <= tol) aciertos.push({ s, t });
    }
  }
  if (aciertos.length === 0) return sin("fuera-de-tolerancia", { n_combinaciones: n, cercania: cubetaDeCercania(cerca) });
  if (aciertos.length >= 2) {
    const firmas = new Set(aciertos.map((a) => a.s.map((f) => f.id).sort((x, y) => x - y).join(",")));
    return {
      estado: "ambiguo", motivo: "mas-de-una-combinacion", ...base, n_combinaciones: n, n_aciertos: aciertos.length,
      candidatas: [...new Set(aciertos.map((a) => a.t.id))],
      solo_transferencia: firmas.size === 1,
      candidatas_transferencia: new Set(aciertos.map((a) => a.t.id)).size,
    };
  }
  const [{ s, t }] = aciertos;
  const elegidas = [...s.map((f) => f.id), t.id];
  return {
    estado: "resuelto", motivo: null, ...base, n_combinaciones: n, n_aciertos: 1, elegidas,
    resto: retiros.filter((f) => !s.includes(f)).map((f) => f.id),
    otras: transferencias.filter((f) => f !== t).map((f) => f.id),
  };
}

/**
 * Resuelve todos los meses que tienen al menos una candidata.
 * @param filas [{id, descripcion, lado, institucion, fecha, monto_centavos}]
 * @param opts.fijas ids que el capitán marcó vivienda (TIENEN que estar) · opts.excluidas ids que no pueden estar
 * @returns {{meses: Array<{mes, estado, motivo, n_retiros, n_transferencias, n_fijadas, ...resolverMes}>,
 *   resueltos:number, ambiguos:number, sinCombinacion:number}}
 */
export function resolverViviendaMensual(filas, v, { fijas = new Set(), excluidas = new Set() } = {}) {
  const porMes = new Map();
  for (const f of filas) {
    if (excluidas.has(f.id)) continue;
    const forma = formaDeCandidata(f, v);
    if (!forma) continue;
    const mes = String(f.fecha).slice(0, 7);
    const m = porMes.get(mes) || porMes.set(mes, { retiros: [], transferencias: [] }).get(mes);
    (forma === "retiro" ? m.retiros : m.transferencias).push(f);
  }
  const meses = [...porMes.keys()].sort().map((mes) => {
    const { retiros, transferencias } = porMes.get(mes);
    const r = resolverMes({ retiros, transferencias, v, fijas });
    const n_fijadas = [...retiros, ...transferencias].filter((f) => fijas.has(f.id)).length;
    return { mes, n_retiros: retiros.length, n_transferencias: transferencias.length, n_fijadas, ...r };
  });
  const cuenta = (e) => meses.filter((m) => m.estado === e).length;
  return { meses, resueltos: cuenta("resuelto"), ambiguos: cuenta("ambiguo"), sinCombinacion: cuenta("sin-combinacion") };
}

/** Lo que de un mes viaja hacia afuera: estados y conteos, SIN los ids (ésos son para aplicar). */
export function mesPublico(m) {
  const { elegidas, resto, otras, candidatas, ...publico } = m;
  return { ...publico, retiros_elegidos: m.estado === "resuelto" ? elegidas.length - 1 : 0, retiros_resto: resto.length, transferencias_otras: otras.length };
}

const GLIFO = { resuelto: "✓", ambiguo: "?", "sin-combinacion": "·" };
const ROTULO = { resuelto: "resuelto", ambiguo: "AMBIGUO", "sin-combinacion": "sin combinación" };
const GLOSA_SIN = {
  "sin-retiros": "no hay retiros en el mes",
  "pocos-retiros": "menos retiros que el mínimo declarado",
  "sin-transferencias": "no hay transferencias de salida en el mes",
  "fijadas-incompatibles": "lo que marcaste a mano no cabe en una combinación (¿dos transferencias marcadas, o más retiros que el máximo?)",
  "fuera-de-tolerancia": "ninguna combinación cabe en la tolerancia",
};

/**
 * Un renglón por mes, para TU terminal y para cualquier otra: estados, conteos y la cercanía en
 * cubetas. Recibe los meses YA sin ids (`mesPublico`, o `categorizarLedger(...).vivienda.meses`).
 */
/** `nombreDelMes` lets a screen say the month in words; the terminal keeps `YYYY-MM`. */
export function lineasDeMeses(meses, nombreDelMes = (mes) => mes) {
  return meses.map((m) => {
    const cab = `${nombreDelMes(m.mes)}  ${GLIFO[m.estado] ?? "·"} ${ROTULO[m.estado] ?? m.estado}`;
    const fij = m.n_fijadas ? ` · ${m.n_fijadas} marcada(s) a mano` : "";
    if (m.estado === "resuelto") {
      const resto = m.retiros_resto ? ` · ${m.retiros_resto} retiro(s) siguen efectivo` : "";
      return `${cab}  ${m.retiros_elegidos} retiro(s) + 1 transferencia → vivienda${resto}${fij}`;
    }
    if (m.estado === "ambiguo") {
      const que = m.solo_transferencia
        ? `los retiros son los mismos en todas; difieren en la transferencia (${m.candidatas_transferencia} candidatas)`
        : "difieren también en los retiros";
      return `${cab}  ${m.n_aciertos} combinaciones caben: ${que}${fij}`;
    }
    const cerca = m.cercania ? ` — la más cercana queda a ${m.cercania} pesos del total` : "";
    return `${cab}  ${GLOSA_SIN[m.motivo] ?? m.motivo}${cerca} (${m.n_retiros} retiro(s), ${m.n_transferencias} transferencia(s))${fij}`;
  });
}
