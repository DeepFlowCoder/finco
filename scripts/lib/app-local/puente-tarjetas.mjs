// The bridge's cards in «Tus tarjetas» (FC-Entry 153): «Mandar al hogar de tus padres», «¿Es su pago?» and «Tu parte cambió».
// They exist only for the household's administrator, the one person linked in both households; the partner's page never
// asks the other installation, so the book's names and positions never reach it. The same rule reads the book for the
// board's «Con tus hermanos» (`libroDelPuente`).
import { RUTAS } from "./contrato.mjs";
import { personaDePeticion } from "./hogar-de-tarjetas.mjs";
import { dirDelHogar } from "../acciones/aparatos.mjs";
import { ver as verPuente, leer as leerPuente } from "../acciones/puente.mjs";
import { palabrasDelPuente } from "../puente-contrato.mjs";
import { pesos } from "../pesos.mjs";
import { fechaCorta } from "../fecha-palabras.mjs";

const JUEZ = "Puente al hogar de tus padres";
const monto = (c) => pesos(c, { formato: "pago" });
const CORTADO = "Un toque anterior no recibió respuesta: tocar de nuevo no lo anota dos veces.";

/** What the bridge acts and cards receive besides the household and today: the test's list and spawn ride in `ctx.puente`. */
export const opcionesDelPuente = (ctx, insumos, hoy) => ({
  rutaDb: ctx.rutas.db, hogarDir: ctx.hogarDir || ctx.raiz ? dirDelHogar({ raiz: ctx.raiz, hogarDir: ctx.hogarDir }) : null, insumos, hoy, ...ctx.puente,
});

const cabeza = (id, fila) => ({ id, fuente: "puente", etiqueta: "Te espera", juez: JUEZ, soloAdmin: true, ...(fila?.fecha ? { fecha: fila.fecha } : {}) });
const linea = (texto, ruta, linea_hash) => ({ tipo: "linea", texto, ruta, campos: { linea_hash } });

function tarjetaDeMandar(m, leida) {
  const { fila, destino } = m;
  const hermanos = leida.ok ? leida.vista.personas : null;
  const reparto = destino === "padres" ? "Para mis padres: se reparte entre las personas del libro." : "Lo hizo tu hermano: va solo a quien elijas.";
  const aviso = !leida.ok ? palabrasDelPuente(leida.motivo) : destino === "hermano" && !hermanos.length ? "El libro de tus padres no tiene a nadie más a quien mandarlo." : null;
  const puede = destino === "padres" || (hermanos?.length ?? 0) > 0;
  return {
    ...cabeza(`puente|gasto|${fila.linea_hash}`, fila), titulo: "Mandar al hogar de tus padres", importe: -fila.monto_centavos,
    detalle: [`«${fila.descripcion}»`, reparto, "Viajan el monto, la fecha, la categoría y lo que escribas; el texto del banco se queda aquí.", m.cortado ? CORTADO : null, aviso].filter(Boolean).join(" "),
    acciones: puede ? [{ tipo: "puente", texto: "Mandar", ruta: RUTAS.puenteMandarGuardar, campos: { linea_hash: fila.linea_hash }, concepto: m.categoria,
      ...(destino === "hermano" ? { hermanos: hermanos.map((p) => ({ id: String(p.id), nombre: p.nombre })) } : {}) }] : [],
  };
}

function tarjetaDePago(p) {
  const { fila, persona, pago, otro } = p;
  const que = otro
    ? `${persona.nombre} anotó en el libro de tus padres un pago de ${monto(otro.centavos)} del ${fechaCorta(otro.fecha)}, no de este monto: revísalo allá.`
    : pago ? `${persona.nombre} anotó en el libro de tus padres que te pagó esto. Si es su pago, se confirma allá y aquí no cuenta como ingreso.`
      : `${persona.nombre} no anotó este pago en el libro de tus padres. Si es su pago, allá queda «Ya me pagó» y aquí no cuenta como ingreso.`;
  return {
    ...cabeza(`puente|pago|${fila.linea_hash}`, fila), titulo: `¿Es su pago? Te entró una transferencia de ${persona.nombre}`, importe: fila.monto_centavos,
    detalle: [`«${fila.descripcion}»`, que, p.cortado ? CORTADO : null].filter(Boolean).join(" "),
    acciones: [
      ...(otro ? [] : [linea("Sí, es su pago", RUTAS.puentePagoGuardar, fila.linea_hash)]),
      ...(p.cortado ? [] : [linea("No es su pago", RUTAS.puenteNoEsPagoGuardar, fila.linea_hash)]),
    ],
  };
}

const QUE_CAMBIO = Object.freeze({ anotado: "cambió tu parte", "en-duda": "el gasto quedó en duda", retirado: "el gasto se retiró" });
const contado = (estado, parte, centavos) => (estado === "anotado" ? parte : centavos);

function tarjetaDeCambio(c, fila) {
  const { guardado: g, libro } = c;
  return {
    ...cabeza(`puente|parte|${g.linea_hash}`, fila), titulo: "Tu parte cambió", importe: contado(libro.estado, libro.parte, g.centavos),
    detalle: [fila ? `«${fila.descripcion}»` : null, `En el libro de tus padres ${QUE_CAMBIO[libro.estado]}.`,
      `En tu gasto cuenta ${monto(contado(g.estado, g.parte, g.centavos))}; con «Actualizar» pasa a ${monto(contado(libro.estado, libro.parte, g.centavos))}.`].filter(Boolean).join(" "),
    acciones: [linea("Actualizar", RUTAS.puenteParteGuardar, g.linea_hash)],
  };
}

const ACUSES = Object.freeze({
  mandar: (r) => `Lo mandé al hogar de tus padres${r.hermano ? ` a nombre de ${r.hermano}` : ""}: tu parte es ${monto(r.parte)} de ${monto(r.centavos)}, y es lo que cuenta en tu gasto.`,
  pago: (r) => `Confirmado: es el pago de ${r.nombre} por ${monto(r.centavos)}. Queda como «Pago de un familiar» y no cuenta como ingreso.`,
  noEsPago: (r) => `Anotado aquí: no es un pago de ${r.nombre}. No se mandó nada al hogar de tus padres.`,
  parte: (r) => `Actualizado: en tu gasto ahora cuenta ${monto(contado(r.estado, r.parte, r.centavos))}.`,
});

/** What tap `toque` (a key of ACUSES) says on the cards: what was done, or the closed reason in words when nothing was. */
export const acuseDelPuente = (toque, r) => (r.ok ? ACUSES[toque](r) : palabrasDelPuente(r.motivo));

/** The cards of the book's reading `e` (acciones/puente.mjs `ver`). */
function tarjetasDe(e, filas) {
  if (!e) return [];
  const porHash = new Map(filas.map((f) => [f.linea_hash, f]));
  return [...e.mandar.map((m) => tarjetaDeMandar(m, e.leida)), ...e.pagos.map(tarjetaDePago), ...e.cambios.map((c) => tarjetaDeCambio(c, porHash.get(c.guardado.linea_hash)))];
}

/**
 * The bridge's cards for whoever asks: `[]` at once for anyone but the administrator, or when this Mac holds no bridge or
 * nothing waits; otherwise a promise, because reading the book runs the other installation's command.
 */
export function tarjetasDelPuente(ctx, insumos, hoy) {
  if (!insumos || personaDePeticion(ctx) !== "titular") return [];
  const e = verPuente(opcionesDelPuente(ctx, insumos, hoy));
  return e ? e.then((x) => tarjetasDe(x, insumos.ledger?.base ?? [])) : [];
}

/**
 * The parents' book for the board's «Con tus hermanos»: null at once for anyone but the administrator, or when this Mac
 * holds no bridge; otherwise a promise of its reading (a refusal too), read now and kept nowhere.
 */
export function libroDelPuente(ctx) {
  if (personaDePeticion(ctx) !== "titular") return null;
  const o = opcionesDelPuente(ctx, null);
  return o.hogarDir ? leerPuente(o) : null;
}
