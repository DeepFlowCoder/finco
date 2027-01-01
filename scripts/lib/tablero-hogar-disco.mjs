// tablero-hogar-disco — el ARMADO IMPURO del «Tablero del hogar». UNA frontera, como
// `pagos-disco.mjs`: abre el libro en SÓLO LECTURA (por `leerModeloPagos`, con su guarda de
// confinamiento), lee lo que el tablero compone y lo CIERRA en el mismo acto.
//
// UNA APERTURA PARA TODO LO DEL LIBRO. El `ModeloPagos`, la serie medida de la deuda, el registro
// de ingresos, el gasto por mes y las metas de ahorro salen de la MISMA apertura (`extra` de `leerModeloPagos`): dos
// aperturas son dos fotos, y un estado ingerido entre las dos haría que la deuda total de arriba
// y la del orden de abajo contaran cosas distintas.
//
// LO DEL ASESOR ES OTRA FUENTE y se lee aparte: las propuestas viven en su directorio (no en el
// libro) y el censo es el MISMO `censoDeHuecos` que imprime `sh ops/asesor.sh censo`. Sólo
// CONTEOS: ni una etiqueta, ni un valor. Una lectura que falla no tumba el tablero: sale como
// conteo desconocido con su motivo (un `?`, jamás un cero).
//
// Nada de acá imprime. El reloj (`hoy`) lo pone el llamador.

import { insumosDePendientesDatos } from "./pendientes-datos-disco.mjs";
import { componerPendientesDatos } from "./pendientes-datos.mjs";
import { leerModeloPagos } from "./pagos-disco.mjs";
import { leerVistaDelPuente } from "./puente-cliente.mjs";
import {
  leerIngresos, leerParticipantes, leerTrayectoriaDeuda, leerHistorialHitosDeuda, leerMetasModelo, leerCuentas, leerVerificaciones, leerLedgerCategorizado,
} from "./ledger.mjs";
import { progresoDeHorizonte } from "./progreso-horizonte.mjs";
import { construirTableroHogar } from "./tablero-hogar-modelo.mjs";
import { DIR_BITACORA_DEFAULT } from "./asesor/bitacora-disco.mjs";
import { abrirPropuestas } from "./asesor/propuestas-disco.mjs";
import { conteosDePropuestas } from "./asesor/propuestas.mjs";
import { leerModeloAsesor } from "./asesor/disco.mjs";
import { censoDeHuecos } from "./asesor/censo.mjs";

/**
 * Los CONTEOS del asesor: propuestas pendientes y preguntas abiertas de la entrevista.
 * @returns {{propuestas:{ok:boolean, pendientes?:number, motivo?:string}, censo:{ok:boolean, preguntas?:number, motivo?:string}}}
 */
export function conteosDelAsesor({ dbPath, hoy, bitacora = DIR_BITACORA_DEFAULT, ahora = new Date() } = {}) {
  let propuestas;
  try {
    const lista = abrirPropuestas({ dir: bitacora }).listar();
    const legibles = lista.filter((x) => x.propuesta).map((x) => x.propuesta);
    propuestas = { ok: true, pendientes: conteosDePropuestas(legibles, ahora).por_estado.pendiente };
  } catch (e) {
    propuestas = { ok: false, motivo: e?.code ?? "propuestas-ilegibles" };
  }
  let censo;
  try {
    censo = { ok: true, preguntas: censoDeHuecos(leerModeloAsesor({ dbPath, hoy })).entrevista.n_pendientes };
  } catch (e) {
    censo = { ok: false, motivo: e?.codigo ?? e?.code ?? "censo-ilegible" };
  }
  return { propuestas, censo };
}

/**
 * Las METAS con su avance y su veredicto: `progresoDeHorizonte` (M2) sobre las filas enteras de
 * `meta` (con su cadena), las cuentas y sus marcas (el avance de una meta con cuenta es el saldo, en
 * cascada) y —sólo si alguna meta no nombra cuenta— la historia categorizada (`progresoDeMetas`,
 * adentro de M2). Misma apertura que el resto del tablero. Sin metas no se lee nada más; una
 * lectura que falla es un motivo, no un avance en cero.
 */
export function metasDelLibro(db, hoy) {
  try {
    const metas = leerMetasModelo(db);
    if (!metas.length) return { ok: true, lista: [] };
    const porFlujos = metas.some((m) => m.cuenta == null || String(m.cuenta).trim() === "");
    return {
      ok: true,
      lista: progresoDeHorizonte({
        metas, cuentas: leerCuentas(db), verificaciones: leerVerificaciones(db),
        filas: porFlujos ? leerLedgerCategorizado(db) : [], hoy,
      }),
    };
  } catch {
    return { ok: false, motivo: "metas-ilegibles" };
  }
}

/**
 * EL TABLERO, leído. Mismo armado que la puerta de pagos más lo que el tablero suma.
 *
 * @param {object} p
 * @param {string} p.dbPath
 * @param {string|null} [p.raiz]  la raíz de `data/estados_cuenta/` (cobertura, MSI); sin ella, ciega
 * @param {string} p.hoy
 * @param {string|null} [p.nivel]  el `?nivel=` de la pantalla (no se escribe)
 * @param {object|null} [p.categorizacion]  las rutas de la categorización viva (la app las trae)
 * @param {boolean} [p.asesor]  si se leen los conteos del asesor (la app sí; el teléfono no)
 * @param {string} [p.bitacora]  el directorio de la bitácora del asesor (las pruebas pasan uno de descarte)
 * @param {object|null} [p.puente]  the parents' shared book already read for the administrator (`leerTableroConPuente`)
 * @returns {{ok:true, tablero:object|null, tablero_motivo?:string, modelo:object} | {ok:false, motivo:string, errores?:object[]}}
 */
export function leerTableroHogar({ dbPath, raiz = null, hoy, nivel = null, categorizacion = null, asesor = true, bitacora = DIR_BITACORA_DEFAULT, quien = "tablero", ventanaDias = 7, extra = null, tambienVentanas = [], puente = null } = {}) {
  const leido = leerModeloPagos({
    dbPath, raiz, hoy, quien, categorizacion, ventanaDias, tambienVentanas, puente,
    extra: (db, insumos) => ({
      adicional: extra ? extra(db, insumos) : null,
      registro: {
        pendientes: componerPendientesDatos(insumosDePendientesDatos(db, {
          db: dbPath, raiz, taxonomia: categorizacion?.taxonomyPath,
          local: categorizacion?.localPath, reclasificaciones: categorizacion?.storePath,
        }, { hoy, mapa: insumos.cobertura })),
        ingresos: leerIngresos(db),
        participantes: leerParticipantes(db),
        trayectoria: leerTrayectoriaDeuda(db),
        historialDeuda: leerHistorialHitosDeuda(db),
        gastoPorMes: insumos.presupuesto?.gasto_por_mes ?? null,
        // D3 = b (PR 8 de §suscripciones): la ventana CON las bajas confirmadas restadas, para el
        // desglose por categoría (su juez es el tope del plan, que ya las cuenta). `null` sin ellas.
        gastoPorMesPlan: insumos.presupuesto?.gasto_por_mes_plan ?? null,
        // La taxonomía con la que se COMPUSO ese gasto, la que `pagos-disco` ya leyó: sin ella no hay
        // cubeta por categoría y el presupuesto por categoría lo dice.
        tax: insumos.presupuesto?.tax ?? null,
        metas: metasDelLibro(db, hoy),
      },
    }),
  });
  if (!leido.ok) return leido;
  // El modelo de pagos YA cumplió su contrato; si el tablero no se puede armar encima, el modelo no
  // se tira (la puerta del teléfono sigue sirviendo «Pagos y deuda»): viaja el MOTIVO, nombrado.
  let tablero;
  try {
    tablero = construirTableroHogar({
      modelo: leido.modelo, nivel, ...leido.registro,
      asesor: asesor ? conteosDelAsesor({ dbPath, hoy, bitacora }) : null,
    });
  } catch (e) {
    return { ok: true, tablero: null, tablero_motivo: /\[([a-z-]+)\]/.exec(String(e?.message))?.[1] ?? "tablero-ilegible", modelo: leido.modelo };
  }
  // The board for each extra window, default level: what a surface that reads another window (weekly view, 14 days) composes on.
  let porVentana;
  try {
    porVentana = Object.fromEntries(Object.entries(leido.modelosPorVentana ?? {}).map(([v, modelo]) => [v, { modelo, tablero: construirTableroHogar({ modelo, nivel: null, ...leido.registro, asesor: null }) }]));
  } catch { porVentana = {}; }
  return { ok: true, tablero, modelo: leido.modelo, adicional: leido.adicional, pendientes: leido.registro.pendientes, ...(leido.modelosPorVentana ? { porVentana } : {}) };
}

/**
 * The phone's board door's reading (onboarding-formulario.mjs): the board above and, when the one account the door serves
 * (`para`) is this household's administrator, the parents' shared book through the bridge (FC-Entry 153), so «Pagos y deuda»
 * says «Por cobrar» and «Por pagar» per sibling. A promise, because reading the book runs the other installation's command;
 * `puente` carries the bridge client's own options (a test's list and runner).
 */
export async function leerTableroConPuente({ hogarDir, para, puente = {}, ...opciones }) {
  return leerTableroHogar({ ...opciones, puente: await leerVistaDelPuente({ hogarDir, para, ...puente }) });
}
