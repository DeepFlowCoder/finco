// emparejar — las dos relaciones de ESTRUCTURA de la categorización (D1 y D3, recibo 0236).
//
// El texto de un movimiento no siempre alcanza para nombrar su categoría, y hay dos casos en que
// lo que falta no es una palabra sino OTRA FILA del ledger:
//
//  · EL PAR (D1). Una DOMICILIACIÓN es la forma con que el banco cobra un servicio: hoy las 17 del
//    ledger pagan tarjetas, mañana una puede ser la luz. Por su forma NO es un traspaso; lo es si
//    tiene PAR — un abono del MISMO importe al centavo en una deuda del ledger, a ≤ 5 días, con
//    UNICIDAD MUTUA (cada lado tiene un solo candidato). Es la forma de la llave de §B2-DESFASE.
//    Medido 2026-10-05: 17 de 17 domiciliaciones tienen par en tarjeta; el placebo (fechas
//    corridas ±30…90 d) da 2.1 pares de 17 — el riesgo de una cuota fija que casa con el mes de
//    al lado, que la unicidad mutua y la ventana corta acotan.
//
//  · LA LIGADURA (D3). Una parcialidad MSI es consumo SÓLO si su compra nunca se contó: cuando el
//    diferimiento de esa compra SÍ está en el ledger (mismo emisor, periodo ≤), la compra ya entró
//    entera a su categoría y la cuota es el pago de esa deuda. La división en N reparte los
//    centavos, así que la tolerancia es (N−1)¢ — medido: al centavo exacto ligan 16 de 62; a
//    ±2¢, 51 de 62 y los 20 diferimientos quedan cubiertos; a ±3¢ no se gana nada (no puede
//    crecer). Cada diferimiento acepta a lo sumo N parcialidades y una por periodo; se liga al más
//    antiguo no saturado.
//
// LO QUE ESTO NO HACE, Y ES SU DECISIÓN CENTRAL: **sólo llena huecos y sólo refina lo que la
// taxonomía ya dijo.** El par sólo se consulta para una fila que ninguna regla reclamó y que lleva
// la forma que la categoría declara (`por_par.reglas`); la ligadura sólo para una fila que la
// taxonomía ya llamó parcialidad. Una fila que el capitán categorizó (regla local, override) no la
// toca nadie. Un traspaso SIN par no se empareja: queda como lo que diga su texto.
//
// PURO: no toca disco ni base. LEAK-SAFE en su SALIDA: ids, categorías, el nombre de la carpeta de
// la contraparte (que ya es la clave del ledger) y conteos — los importes se comparan y jamás
// salen.

import { aplicarDestino } from "./destino-transferencia.mjs";

export const VENTANA_DIAS_PAR = 5;

function diasEntre(a, b) {
  const [ya, ma, da] = String(a).split("-").map(Number);
  const [yb, mb, db] = String(b).split("-").map(Number);
  return Math.round((Date.UTC(ya, ma - 1, da) - Date.UTC(yb, mb - 1, db)) / 86400000);
}

/**
 * EL PAR: salidas de una CUENTA (convención `activo`) contra entradas de OTRA institución, del
 * mismo importe al centavo, a ≤ `ventana` días, aceptadas sólo con unicidad mutua — calculada
 * sobre el universo ENTERO (todas las salidas de cuentas, todas las entradas), no sobre las que
 * interesan: restringir el universo fabricaría unicidad.
 *
 * @param movs [{id, fecha, institucion, monto_centavos}]
 * @param convenciones Map institucion → "activo"|"deuda"|"ambigua"
 * `salidasAmbiguas`/`entradasAmbiguas` son los ids que tuvieron candidato y no par (para un censo que
 * cuenta por fila, `formas-transferencia.mjs`); `ambiguos` sigue siendo el conteo de salidas.
 * @returns {{pares: Array<{salida:number, entrada:number, dias:number}>, ambiguos:number,
 *   salidasAmbiguas:number[], entradasAmbiguas:number[]}}
 */
export function emparejarTraspasos(movs, convenciones, { ventana = VENTANA_DIAS_PAR } = {}) {
  const salidas = movs.filter((m) => m.monto_centavos < 0 && convenciones.get(m.institucion) === "activo" && m.fecha);
  const entradas = movs.filter((m) => m.monto_centavos > 0 && m.fecha);
  const porImporte = new Map();
  for (const e of entradas) (porImporte.get(e.monto_centavos) || porImporte.set(e.monto_centavos, []).get(e.monto_centavos)).push(e);
  const candS = new Map();
  const candE = new Map();
  for (const s of salidas) {
    for (const e of porImporte.get(-s.monto_centavos) || []) {
      if (e.institucion === s.institucion) continue;
      const d = diasEntre(e.fecha, s.fecha);
      if (Math.abs(d) > ventana) continue;
      (candS.get(s.id) || candS.set(s.id, []).get(s.id)).push({ e, d });
      (candE.get(e.id) || candE.set(e.id, []).get(e.id)).push(s);
    }
  }
  const pares = [];
  const salidasAmbiguas = [];
  for (const s of salidas) {
    const c = candS.get(s.id) || [];
    if (c.length === 0) continue;
    if (c.length === 1 && (candE.get(c[0].e.id) || []).length === 1) pares.push({ salida: s.id, entrada: c[0].e.id, dias: c[0].d });
    else salidasAmbiguas.push(s.id);
  }
  const conPar = new Set(pares.map((p) => p.entrada));
  const entradasAmbiguas = [...candE.keys()].filter((id) => !conPar.has(id));
  return { pares, ambiguos: salidasAmbiguas.length, salidasAmbiguas, entradasAmbiguas };
}

/**
 * LA LIGADURA: cada parcialidad (en orden periodo → fecha → id) contra los diferimientos de la
 * MISMA institución con periodo ≤ el suyo y |diferimiento − N·parcialidad| ≤ (N−1)¢ para algún N
 * de `plazos`. Se liga al más antiguo con capacidad (< N ligadas y ninguna en ese periodo).
 *
 * @param parcialidades [{id, fecha, periodo, institucion, monto_centavos}]
 * @param diferimientos [{id, fecha, periodo, institucion, monto_centavos}]
 * @returns {{ligas: Array<{parcialidad:number, diferimiento:number, plazo:number}>, sinLigar:number[], cubiertos:number}}
 */
export function ligarParcialidades(parcialidades, diferimientos, plazos) {
  const clave = (m) => `${m.periodo ?? ""}|${m.fecha ?? ""}|${String(m.id).padStart(12, "0")}`;
  const ps = [...parcialidades].sort((a, b) => clave(a).localeCompare(clave(b)));
  const ds = [...diferimientos].sort((a, b) => clave(a).localeCompare(clave(b)));
  const usadas = new Map(); // id dif → {n, periodos:Set, plazo}
  const ligas = [];
  const sinLigar = [];
  for (const p of ps) {
    const imp = Math.abs(p.monto_centavos);
    let elegido = null;
    for (const d of ds) {
      if (d.institucion !== p.institucion || !(String(d.periodo) <= String(p.periodo))) continue;
      const u = usadas.get(d.id);
      const dif = Math.abs(d.monto_centavos);
      const n = u ? u.plazo : plazos.find((N) => Math.abs(dif - N * imp) <= N - 1);
      if (!n || Math.abs(dif - n * imp) > n - 1) continue;
      if (u && (u.n >= n || u.periodos.has(p.periodo))) continue;
      elegido = { d, n };
      break;
    }
    if (!elegido) { sinLigar.push(p.id); continue; }
    const u = usadas.get(elegido.d.id) || { n: 0, periodos: new Set(), plazo: elegido.n };
    u.n += 1; u.periodos.add(p.periodo);
    usadas.set(elegido.d.id, u);
    ligas.push({ parcialidad: p.id, diferimiento: elegido.d.id, plazo: elegido.n });
  }
  return { ligas, sinLigar, cubiertos: usadas.size };
}

/** ¿El texto lleva una de las formas que la categoría sólo acepta CON par? */
function llevaForma(descripcion, reglas) {
  const d = String(descripcion || "").toLowerCase();
  return reglas.some((r) => d.includes(String(r).toLowerCase()));
}

/**
 * Aplica las relaciones de estructura sobre lo que ya dijeron la taxonomía y las reglas locales: el
 * PAR, el DESTINO de una transferencia de salida (`destino-transferencia.mjs`, sólo si llega
 * `destino`) y la LIGADURA.
 *
 * @param filas [{id, descripcion, fecha, periodo, institucion, monto_centavos}]
 * @param base Map id → {categoria, meta, regla, origen}  (origen: taxonomia|local|null…)
 * @param destino null, o {detalles: Map id → detalle, tarjetas, cuentasPropias, nombresPropios, participantes, correccion} (recibos 0328, 0329, 0330)
 * @returns {{porId: Map, pares:number, paresAplicados:number, ambiguos:number, ligadas:number, sinLigar:number, cubiertos:number, diferimientos:number, destino:Object|null}}
 */
export function aplicarEstructura({ filas, base, tax, convenciones, destino = null }) {
  const porId = new Map();
  const cats = tax?.categorias || [];
  const sin = tax?.sin_categoria;
  const porIdFila = new Map(filas.map((f) => [f.id, f]));
  // Sólo se toca lo que dijo la TAXONOMÍA (o que nadie reclamó). Lo del capitán no se mueve.
  const editable = (id) => { const a = base.get(id); return !a || a.origen == null || a.origen === "taxonomia" || a.origen === "lado"; };

  // --- EL PAR ---
  const { pares, ambiguos } = emparejarTraspasos(filas, convenciones);
  let paresAplicados = 0;
  for (const c of cats.filter((x) => x.por_par)) {
    for (const { salida, entrada } of pares) {
      const s = porIdFila.get(salida);
      const e = porIdFila.get(entrada);
      if (!s || !e) continue;
      if (convenciones.get(e.institucion) !== c.por_par.contraparte) continue;
      if (!llevaForma(s.descripcion, c.por_par.reglas)) continue;
      const aS = base.get(salida);
      if (!editable(salida) || (aS && aS.categoria !== sin)) continue;
      porId.set(salida, { categoria: c.id, meta: c.meta ?? null, regla: `par:${e.institucion}`, origen: "par" });
      paresAplicados += 1;
      // La contraparte, si nadie la reclamó, es el otro lado del MISMO hecho.
      const aE = base.get(entrada);
      if (editable(entrada) && (!aE || aE.categoria === sin)) {
        porId.set(entrada, { categoria: c.id, meta: c.meta ?? null, regla: `par:${s.institucion}`, origen: "par" });
      }
    }
  }

  // --- EL DESTINO de una transferencia de salida: sólo llena lo que el par dejó vacío ---
  let resumenDestino = null;
  if (destino) {
    const d = aplicarDestino({
      filas, tax, convenciones, pares, ...destino,
      actual: (id) => porId.get(id) ?? base.get(id),
      editable: (id) => editable(id) && !porId.has(id),
    });
    for (const [id, a] of d.porId) porId.set(id, a);
    resumenDestino = d.resumen;
  }

  // --- LA LIGADURA ---
  let ligadas = 0, sinLigar = 0, cubiertos = 0, diferimientos = 0;
  for (const c of cats.filter((x) => x.por_ligadura)) {
    const { parcialidad, diferimiento, plazos } = c.por_ligadura;
    const ps = filas.filter((f) => editable(f.id) && base.get(f.id)?.categoria === parcialidad);
    const ds = filas.filter((f) => base.get(f.id)?.categoria === diferimiento);
    const r = ligarParcialidades(ps, ds, plazos);
    for (const l of r.ligas) porId.set(l.parcialidad, { categoria: c.id, meta: c.meta ?? null, regla: `liga:${l.plazo}`, origen: "ligadura" });
    ligadas += r.ligas.length; sinLigar += r.sinLigar.length; cubiertos += r.cubiertos; diferimientos += ds.length;
  }
  return { porId, pares: pares.length, paresAplicados, ambiguos, ligadas, sinLigar, cubiertos, diferimientos, destino: resumenDestino };
}
