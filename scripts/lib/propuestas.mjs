// propuestas — las DOS generalizaciones que el sistema PROPONE y jamás escribe (paso 5, D2).
//
// La MEMORIA nunca escribe. Lo automático sigue siendo determinista: una REGLA local que el capitán
// aprueba, nunca una predicción auto-aplicada (D2 del informe de clasificación, 2026-10-06). Única
// excepción: el CFO convierte solo, y reversible, lo confirmado cinco veces sin corregir (FC-Entry 064).
// Estas son las dos formas en que una regla puede nacer de lo ya confirmado sin adivinar nada:
//
//  · AMPLIAR A OTRA TARJETA. Una regla local vive sólo en las carpetas donde nació; el comercio
//    repetido en OTRA tarjeta no la alcanza (14.6% de los cargos de comercio repetido, medido).
//    Cuando la memoria sugiere la MISMA categoría sobre una fila de una tarjeta que la regla no
//    nombra —porque en la otra tarjeta sí lo confirmó— se propone agregar esa institución a la
//    regla (98.7% medido en esa vía). La memoria es la compuerta: si el texto de la regla casara
//    con un comercio DISTINTO, la memoria no lo confirmaría y no se propone nada.
//  · CONVERTIR CORRECCIONES EN REGLA. Con ≥ 2 correcciones aceptadas (overrides por fila) del MISMO
//    comercio y la MISMA categoría, se propone la regla local acotada. «override ≠ regla»
//    (reclasificacion.mjs): acá se guarda un hecho sobre UNA fila; la generalización la PROPONE el
//    sistema y la acepta el capitán (o, con cinco confirmaciones sin corregir, el CFO: FC-Entry 064).
//
// Las dos pasan por `simular` (`efectoDeRegla`; el robo pide el segundo «sí») y `aplicarPlan` con
// el token de #138, en `acciones/propuestas.mjs`. Acá sólo se DERIVAN las propuestas.
//
// PURO. LEAK-SAFE en lo que DEVUELVE para la medición (`medirPropuestas`: conteos); los ids y las
// carpetas de institución son de la clase que el informe ya publica. El TEXTO de la regla (un
// comercio, a veces un nombre) no se devuelve en un error ni en el resumen de la medición: vive en
// la propuesta y llega a la terminal y a la pantalla del capitán, que es su frontera.

import { palabrasSignificativas, reglaDeGrupo } from "./grupos-residuo.mjs";
import { ladoAdmite } from "./categorizar.mjs";

export const TIPO_AMPLIAR = "ampliar";
export const TIPO_CONVERTIR = "convertir";
/** La nota de una regla nacida de correcciones repetidas (sin nombres ni cifras). */
export const NOTA_CONVERTIR = "propuesta: correcciones repetidas";

/**
 * ¿La regla casa por TEXTO y LADO con esta fila, SIN mirar su alcance (instituciones)? Es la mitad
 * de `reglaCasa` que falta para preguntar «¿qué filas alcanzaría esta regla si nombrara OTRA
 * carpeta?». Sin la fila, sin lado o sin el texto de la regla, no casa.
 */
export function reglaCasaSinInstitucion(r, f) {
  if (!r || !f || f.lado == null) return false;
  if (!ladoAdmite(r.lado, f.lado)) return false;
  if (!String(f.descripcion || "").toLowerCase().includes(String(r.texto || "").trim().toLowerCase())) return false;
  if (Array.isArray(r.importes_centavos) && !r.importes_centavos.includes(Math.abs(f.monto_centavos))) return false;
  return true;
}

/**
 * AMPLIAR A OTRA TARJETA. Por cada regla local y cada fila SIN categoría de una tarjeta que la
 * regla NO nombra pero cuyo texto (y lado) casarían, si la memoria sugiere la MISMA categoría de
 * la regla, hay propuesta: agregar esa institución a la regla. Una propuesta por (regla,
 * institución); las filas que la disparan se agrupan y la sugerencia guardada es la de mayor
 * similitud (la evidencia que la terminal y la pantalla muestran).
 *
 * @param filas          la composición de `componer` (con `categoria` y `origen`).
 * @param reglasLocales  las reglas YA validadas del archivo local.
 * @param tax            la taxonomía ya validada.
 * @param memoria        `entrenarMemoria(filas, tax)`.
 * @param esTarjeta      (institución) => boolean (convención `deuda`).
 */
export function propuestasDeAmpliacion({ filas, reglasLocales, tax, memoria, esTarjeta }) {
  const porClave = new Map();
  reglasLocales.forEach((r, i) => {
    for (const f of filas) {
      if (f.categoria !== tax.sin_categoria) continue;
      if (r.instituciones.includes(f.institucion)) continue;
      if (!esTarjeta(f.institucion)) continue;
      if (!reglaCasaSinInstitucion(r, f)) continue;
      const sug = memoria.sugerir(f);
      if (!sug.ok || sug.categoria !== r.categoria) continue;
      const clave = `a|${i}|${f.institucion}`;
      let p = porClave.get(clave);
      if (!p) {
        p = { id: clave, tipo: TIPO_AMPLIAR, regla: i, categoria: r.categoria, institucion: f.institucion, filas: [], sugerencia: null };
        porClave.set(clave, p);
      }
      p.filas.push(f.id);
      if (!p.sugerencia || sug.similitud > p.sugerencia.similitud) {
        p.sugerencia = { categoria: sug.categoria, similitud: sug.similitud, vecinos: sug.vecinos, delCapitan: sug.delCapitan };
      }
    }
  });
  return [...porClave.values()].sort((a, b) => a.regla - b.regla || a.institucion.localeCompare(b.institucion));
}

/**
 * CONVERTIR CORRECCIONES EN REGLA. Agrupa las filas de la composición cuyo origen es `manual` (un
 * override del capitán) por (categoría, cabeza del descriptor) y, con ≥ 2 filas del mismo lado,
 * arma la regla local acotada con el MISMO `reglaDeGrupo` de la sesión de grupos. Una categoría
 * `solo_override` o de ligadura no admite regla y se salta (es la distinción «override ≠ regla»).
 *
 * @param filas         la composición (con `origen`).
 * @param filasPorId    Map id → fila (para `reglaDeGrupo`).
 * @param reglasLocales las reglas YA validadas (para no re-proponer lo ya generalizado).
 * @param tax           la taxonomía ya validada.
 * @param hoy           AAAA-MM-DD (para `declarada_en`).
 */
export function propuestasDeCorrecciones({ filas, filasPorId, reglasLocales, tax, hoy }) {
  const porClave = new Map();
  for (const f of filas) {
    if (f.origen !== "manual") continue;
    if (f.lado == null) continue;
    const cat = (tax?.categorias ?? []).find((c) => c.id === f.categoria);
    if (!cat || cat.solo_override === true || cat.por_ligadura != null) continue;
    const palabras = palabrasSignificativas(f.descripcion);
    if (!palabras.length) continue;
    const cabeza = palabras[0];
    const clave = `${f.categoria}|${cabeza}`;
    let g = porClave.get(clave);
    if (!g) {
      g = { categoria: f.categoria, cabeza, lado: f.lado, instituciones: new Set(), filas: [] };
      porClave.set(clave, g);
    }
    // Un grupo de dos lados distintos no es una regla (fail-closed, no se promedia el lado).
    if (g.lado !== f.lado) g.lado = null;
    g.instituciones.add(f.institucion);
    g.filas.push(f.id);
  }
  const out = [];
  for (const g of porClave.values()) {
    if (g.lado == null) continue;
    if (g.filas.length < 2) continue;
    // Si YA hay una regla local de la MISMA categoría cuyo texto casa con TODAS estas filas, la
    // corrección ya está generalizada (la regla cubrirá los meses que vengan): no se re-propone.
    if (reglasLocales.some((r) => r.categoria === g.categoria && g.filas.every((id) => reglaCasaSinInstitucion(r, filasPorId.get(id))))) continue;
    const grupo = {
      via: "cabeza", lado: g.lado, clave: g.cabeza, importe: null, institucion: null,
      filas: g.filas, instituciones: [...g.instituciones].sort(),
    };
    const r = reglaDeGrupo(grupo, filasPorId, { categoria: g.categoria, hoy });
    if (!r.ok) continue;
    out.push({ id: `c|${g.categoria}|${g.cabeza}`, tipo: TIPO_CONVERTIR, categoria: g.categoria, regla: { ...r.regla, nota: NOTA_CONVERTIR }, filas: g.filas });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Las dos propuestas, juntas: primero las de ampliar, después las de convertir (un orden estable).
 * @returns {Array}  cada propuesta: `{id, tipo, categoria, …}` — ampliar lleva `{regla, institucion,
 *   filas, sugerencia}`; convertir lleva `{regla, filas}`.
 */
export function propuestasDe({ filas, filasPorId, reglasLocales, tax, memoria, convenciones, hoy }) {
  const esTarjeta = (inst) => (convenciones?.get(inst) ?? null) === "deuda";
  return [
    ...propuestasDeAmpliacion({ filas, reglasLocales, tax, memoria, esTarjeta }),
    ...propuestasDeCorrecciones({ filas, filasPorId, reglasLocales, tax, hoy }),
  ];
}

/**
 * La MEDICIÓN leak-safe (sólo lectura): cuántas propuestas de cada tipo saldrían HOY. Sin un monto,
 * sin un nombre y sin una descripción: dos conteos. Es lo que el capitán (y un agente) pueden ver
 * de un ledger real.
 */
export function medirPropuestas({ filas, filasPorId, reglasLocales, tax, memoria, convenciones, hoy }) {
  const p = propuestasDe({ filas, filasPorId, reglasLocales, tax, memoria, convenciones, hoy });
  return {
    ampliar: p.filter((x) => x.tipo === TIPO_AMPLIAR).length,
    convertir: p.filter((x) => x.tipo === TIPO_CONVERTIR).length,
  };
}
