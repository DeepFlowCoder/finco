// I9 · Juez PURO del casado. Cada grupo tiene a lo sumo un estado, un CSV y una anotación.
// El texto ayuda a revisar; jamás certifica una compra. No comparte efectos con «Ya lo pagué».
import { diasEntre } from './tarjetas.mjs';
import { TOLERANCIA_DIAS_DUP } from './dedup-estados.mjs';

export const FUENTES_DE_COMPRA = Object.freeze(['estado', 'csv', 'anotacion']);
export const claveDePar = (a, b) => [a, b].sort().join('|');
export const cercanas = (a, b) => a.cuenta != null && a.cuenta === b.cuenta
  && a.moneda === b.moneda && Math.sign(a.monto_centavos) === Math.sign(b.monto_centavos)
  && Math.abs(diasEntre(a.fecha, b.fecha)) <= TOLERANCIA_DIAS_DUP;
export const compatibles = (a, b) => a.fuente !== b.fuente && cercanas(a, b)
  && a.monto_centavos === b.monto_centavos;

/** Ventana expresamente completa, sin esperas, y margen de aplicación transcurrido. */
export function ausenciaProbada(a, ventanas, hoy) {
  return ventanas.some((v) => v.cuenta === a.cuenta && v.moneda === a.moneda && v.completa === true
    && v.sin_huecos === true && v.en_espera === false && v.desde <= a.fecha && v.hasta >= a.fecha
    && diasEntre(a.fecha, v.hasta) >= TOLERANCIA_DIAS_DUP
    && diasEntre(a.fecha, hoy) > TOLERANCIA_DIAS_DUP);
}

/**
 * La resolución se revalida contra las observaciones VIGENTES. Una referencia no se reutiliza
 * para otro documento. Los vínculos guardados ganan a las propuestas; un rechazo no se olvida.
 * La unicidad se mide ANTES de consumir candidatos: nunca se desambigua por orden de filas.
 */
export function casarGastos({ observaciones = [], eventos = [], ventanas = [], hoy } = {}) {
  const porId = new Map(observaciones.map((o) => [o.id, o]));
  if (porId.size !== observaciones.length) throw new Error('observacion-repetida');
  const clave = (o) => JSON.stringify([o.cuenta, o.moneda, Math.sign(o.monto_centavos)]);
  const porAlcance = new Map(), porImporte = new Map(), hastaPorFuente = new Map();
  for (const o of observaciones) {
    const alcance = clave(o), exacta = `${alcance}:${o.monto_centavos}`;
    const fuente = `${o.fuente}:${alcance}`;
    if (!hastaPorFuente.has(fuente) || o.fecha > hastaPorFuente.get(fuente)) hastaPorFuente.set(fuente, o.fecha);
    for (const [mapa, k] of [[porAlcance, alcance], [porImporte, exacta]]) {
      if (!mapa.has(k)) mapa.set(k, []);
      mapa.get(k).push(o);
    }
  }
  const decisiones = new Map();
  const guardados = new Set(eventos.filter((e) => e.automatico).map((e) => claveDePar(e.izquierda, e.derecha)));
  for (const e of eventos.filter((e) => !e.automatico)) decisiones.set(claveDePar(e.izquierda, e.derecha), e);
  const grupos = new Map(observaciones.map((o) => [o.id, new Set([o.id])]));
  const vinculos = [];
  const permitido = (a, b) => decisiones.get(claveDePar(a.id, b.id))?.acto !== 'distintos';
  const unir = (a, b, guardado) => {
    const ga = grupos.get(a.id), gb = grupos.get(b.id);
    if (ga === gb) return true;
    const juntas = [...ga, ...gb].map((id) => porId.get(id));
    if (new Set(juntas.map((o) => o.fuente)).size !== juntas.length) return false;
    if (juntas.some((x) => juntas.some((y) => !permitido(x, y)))) return false;
    const g = new Set([...ga, ...gb]);
    for (const id of g) grupos.set(id, g);
    vinculos.push({ izquierda: a.id, derecha: b.id, guardado: guardado || guardados.has(claveDePar(a.id, b.id)) });
    return true;
  };
  for (const e of decisiones.values()) {
    const a = porId.get(e.izquierda), b = porId.get(e.derecha);
    if (e.acto === 'vincular' && a && b && compatibles(a, b)) unir(a, b, true);
  }
  const candidatos = [];
  for (const [alta, baja] of [['estado', 'csv'], ['estado', 'anotacion'], ['csv', 'anotacion']]) {
    const pares = [];
    for (const b of observaciones.filter((o) => o.fuente === baja)) {
      for (const a of porImporte.get(`${clave(b)}:${b.monto_centavos}`) ?? []) {
        if (a.fuente === alta && compatibles(a, b) && permitido(a, b)) pares.push([a, b]);
      }
    }
    const grado = new Map();
    for (const [a, b] of pares) for (const o of [a, b]) grado.set(o.id, (grado.get(o.id) ?? 0) + 1);
    for (const [a, b] of pares) {
      const unica = grado.get(a.id) === 1 && grado.get(b.id) === 1;
      const decision = decisiones.get(claveDePar(a.id, b.id));
      if (unica && !decision && unir(a, b, false)) continue;
      if (grupos.get(a.id) !== grupos.get(b.id)) candidatos.push({ izquierda: a.id, derecha: b.id, motivo: unica ? 'por-revisar' : 'ambiguo' });
    }
  }
  const rango = (o) => FUENTES_DE_COMPRA.indexOf(o.fuente);
  const estados = new Map();
  for (const o of observaciones) {
    const grupo = [...grupos.get(o.id)].map((id) => porId.get(id)).sort((a, b) => rango(a) - rango(b));
    if (grupo[0].id !== o.id) {
      estados.set(o.id, { estado: 'confirmada', cuenta: false, principal: grupo[0].id });
      continue;
    }
    // Un importe distinto o dividido requiere revisión, nunca una suma forzada de renglones.
    const posibles = (porAlcance.get(clave(o)) ?? []).filter((a) => rango(a) < rango(o) && cercanas(a, o) && permitido(a, o)
      // Un importe distinto no suspende compras posteriores al tramo observado por esa fuente.
      // La fecha sólo acota una pregunta: jamás certifica ni borra una observación.
      && (compatibles(a, o) || o.fecha <= hastaPorFuente.get(`${a.fuente}:${clave(o)}`))
      && grupos.get(a.id) !== grupos.get(o.id));
    for (const a of posibles) if (!candidatos.some((p) => p.izquierda === a.id && p.derecha === o.id))
      candidatos.push({ izquierda: a.id, derecha: o.id, motivo: 'importe-distinto' });
    const revision = posibles.length > 0 || candidatos.some((p) => p.derecha === o.id);
    const ausente = !revision && o.fuente !== 'estado' && ausenciaProbada(o, ventanas, hoy);
    estados.set(o.id, { estado: revision ? 'en-revision' : ausente ? 'no-encontrada' : 'cuenta', cuenta: !revision && !ausente, principal: o.id });
  }
  const rechazados = [...decisiones.values()].filter((e) => e.acto === 'distintos' && porId.has(e.izquierda) && porId.has(e.derecha));
  return { estados, vinculos, candidatos, rechazados, grupos };
}
