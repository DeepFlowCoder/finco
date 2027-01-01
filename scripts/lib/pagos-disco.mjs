// pagos-disco — la CÁSCARA IMPURA de «Pagos y deuda» (SPEC-tablero§14-B): la ÚNICA frontera de
// esta vista con el ledger y con el disco. LEE; NO JUZGA.
//
// Es el espejo de `lib/cobertura-disco.mjs` y de `lib/fill-rate-disco.mjs`: el armado impuro vive
// UNA vez, devuelve un objeto plano, y quien decide es el constructor PURO (`pagos-modelo.mjs`).
// Acá no hay un `if` sobre un valor: cada clave es la salida de un lector que ya existe.
//
// SÓLO LECTURA, por construcción y no por disciplina: el libro se abre con `readOnly: true` (no
// con `openLedger`, que abre en lectura-escritura y CREA el archivo si falta) y pasa ANTES por
// `exigirLibroDelArbol` — un CLI que abre sqlite por su cuenta llama a la guarda o no entra
// (confinamiento, recibo 0157). Nada se migra ni se escribe.
//
// PRIVACIDAD: lo que devuelve CONTIENE montos y descripciones reales (los movimientos para el
// costo del periodo). Vive en memoria; el constructor no copia una sola descripción al modelo.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import {
  tablaExiste,
  leerTarjetas, leerPrestamos, leerGastosFijos, leerEventos, leerSeguros, leerVerificaciones, leerAserciones,
  leerParticipantes, leerMovimientosParaCostoTarjetas, leerLedgerCategorizado, shasDeEstadosVigentes,
  leerDeclaraciones, leerIngresos, leerPrestaciones, leerPagosHechos, evidenciaDePagosHechos,
  leerMetasModelo, leerCuentas, ultimasFechasDeEstados,
} from "./ledger.mjs";
import { composicionDelLedger } from "./presupuesto-disco.mjs";
import { anotacionesDelLibro } from "./gasto-anotado-disco.mjs";
import { historialConBajas } from "./presupuesto-modelo.mjs";
import { leerBajasConfirmadas } from "./bajas-confirmadas-disco.mjs";
import { intervalosDeEstados } from "./gasto-observacion.mjs";
import { extraerPaginas } from "./extraer-paginas.mjs";
import { leerPromos, perfilesDeEstadoConMsi } from "./msi.mjs";
import { claveDePerfil } from "./perfil-de-artefacto.mjs";
import { periodoDesdeNombre } from "./cobertura.mjs";
import { declaracionesVigentes } from "./declaraciones.mjs";
import { personaDeParticipante } from "./tablero-modelo.mjs";
import { mapaDesdeDisco } from "./cobertura-disco.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { validarModeloPagos } from "./pagos-contrato.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

/**
 * Abre el libro en SÓLO LECTURA. `null` si el archivo no existe (abrir en sólo lectura un archivo
 * que no existe no lo crea: falla, y acá eso se dice como ausencia, no como un libro vacío).
 * La guarda de confinamiento corre PRIMERO: un libro fuera del árbol se niega antes de tocarlo.
 */
export function abrirLedgerDeLectura(dbPath, quien = "pagos") {
  exigirLibroDelArbol(dbPath, quien);
  if (!existsSync(dbPath)) return null;
  return new DatabaseSync(dbPath, { readOnly: true });
}

/**
 * LAS PROMOCIONES A MESES de cada carpeta con LECTOR (hoy sólo `amex`, `perfilesDeEstadoConMsi`):
 * la tabla del ÚLTIMO estado de la carpeta que declara cada tarjeta, por `leerPromos` — el MISMO
 * lector de `msi.mjs`, `compromisos` y `abono-deuda`. Es el PR 7 v2 de §14 adelantado por el plan
 * de salida de deudas (PR-2): los tramos a 0 % entran al plan con su parcialidad MEDIDA.
 *
 * Por CARPETA, no por tarjeta: a qué tarjeta se le asigna la decide el constructor PURO, que se
 * NIEGA cuando dos tarjetas declaran la misma carpeta (la regla de la unión: fail-closed, medido en
 * la primera corrida real del plan, donde las dos tarjetas amex recibían la misma tabla).
 *
 * LEAK-SAFE HACIA EL MODELO: de cada promo viajan sólo los números (saldo, mensualidad, plazo,
 * parcialidad, restantes) — jamás la DESCRIPCIÓN, que es el nombre de un comercio. Sin lectura se
 * dice el motivo (`sin-pdf`, el de `leerPromos`, o `lectura-fallo`), jamás una lista vacía.
 * `extraer` es inyectable SÓLO para las pruebas (parámetro, no bandera).
 */
export function msiDesdeDisco({ raiz, tarjetas = [], extraer = extraerPaginas } = {}) {
  const out = {};
  if (!raiz) return out;
  const conLector = new Set(perfilesDeEstadoConMsi());
  for (const t of tarjetas) {
    const inst = String(t.institucion ?? "").trim();
    if (!inst || inst in out || !conLector.has(claveDePerfil(inst))) continue;
    const carpeta = rutaHogar(join("data", "estados_cuenta", inst), raiz);
    const pdfs = existsSync(carpeta) ? readdirSync(carpeta).filter((f) => f.toLowerCase().endsWith(".pdf")).sort() : [];
    const ultimo = pdfs[pdfs.length - 1];
    if (!ultimo) { out[inst] = { ok: false, motivo: "sin-pdf", periodo: null, promos: [] }; continue; }
    const periodo = periodoDesdeNombre(ultimo);
    try {
      const r = leerPromos(extraer(join(carpeta, ultimo)));
      out[inst] = r.ok
        ? { ok: true, motivo: null, periodo, promos: r.promos.map((p) => ({ saldo_centavos: p.saldo_centavos, mensualidad_centavos: p.mensualidad_centavos, plazo: p.plazo, parcialidad: p.parcialidad, restantes: p.restantes })) }
        : { ok: false, motivo: r.errores[0]?.motivo ?? "lectura-fallo", periodo, promos: [] };
    } catch {
      out[inst] = { ok: false, motivo: "lectura-fallo", periodo, promos: [] };
    }
  }
  return out;
}

/**
 * Lo que el PRESUPUESTO necesita del disco (PR-2): el gasto AGREGADO por mes y cubeta de la
 * categorización viva (`presupuesto-disco`, el mismo armado de `scripts/presupuesto.mjs`) y las
 * filas del REGISTRO (ingresos, prestaciones, participantes). Sin `raiz` no hay reglas locales ni
 * overrides que leer, así que el gasto NO se compone (sería otra categorización que la del capitán):
 * `gasto_por_mes: null` con su motivo.
 *
 * D3 = b (PR 8 de `SPEC-app-local§suscripciones`): con cancelaciones CONFIRMADAS, además viaja
 * `gasto_por_mes_plan` — la MISMA composición con esas bajas restadas de la ventana
 * (`historialConBajas`), que es la que leen el plan (`pagos-modelo`) y la base del escenario.
 * `gasto_por_mes` queda CRUDO: lo observado no se ajusta, y «Tu gasto», el teléfono y los paneles
 * observados del tablero siguen leyéndolo a él. Sin confirmadas la clave NO está (el modelo sale
 * idéntico byte a byte); sin `raiz` no hay stores que leer y tampoco está.
 */
function insumosDelPresupuesto(db, { raiz, hoy, categorizacion = null, dbPath = null }) {
  let gasto = { gasto_por_mes: null, motivo: "gasto-no-medido", cobertura_categorizacion: null };
  if (raiz || categorizacion) {
    try {
      // I8: el seguimiento provisional también lleva lo anotado que cuenta; ilegible ⇒ gasto no medido.
      const anotaciones = dbPath ? anotacionesDelLibro(dbPath) : null;
      const g = composicionDelLedger(db, { raiz, hoy, anotaciones, ...(categorizacion ?? {}) });
      gasto = g.ok
        ? { gasto_por_mes: g.porMes, motivo: null, cobertura_categorizacion: g.cobertura, tax: g.tax }
        : { gasto_por_mes: null, motivo: "gasto-no-medido", cobertura_categorizacion: null, motivo_lectura: g.motivo };
      if (g.ok && raiz) {
        // Su propio try: un fallo derivando bajas deja el plan como está (sin bajas), jamás ciego.
        try {
          const { bajas } = leerBajasConfirmadas({ raiz, hoy, filas: g.filas.filter((f) => !f.anotada), tax: g.tax, intervalos: intervalosDeEstados(ultimasFechasDeEstados(db)) });
          if (Object.keys(bajas).length) gasto.gasto_por_mes_plan = historialConBajas({ porMes: g.porMes, tax: g.tax, hoy, bajas }).porMes;
        } catch { /* sin bajas: la reducción sólo se aplica con evidencia positiva */ }
      }
    } catch {
      gasto = { gasto_por_mes: null, motivo: "gasto-no-medido", cobertura_categorizacion: null };
    }
  }
  return {
    ...gasto,
    ingresos: leerIngresos(db),
    prestaciones: leerPrestaciones(db),
    participantes: leerParticipantes(db).map((p) => ({ nombre: p.nombre })),
  };
}

/**
 * Lo que el COLCHÓN del plan necesita para leer la meta `colchon` (D6, `colchonDelPlan`): las metas
 * enteras, las cuentas con su saldo y, para una meta sin cuenta, los movimientos LIGADOS a una meta
 * reducidos a `{meta, monto_centavos}` (sin descripción: lo único que `progresoDeMetas` mira). Una
 * lectura que falla es `null` (nombrado aguas abajo), jamás una lista vacía.
 */
export function insumosDelHorizonte(db, { cuentas = null } = {}) {
  let metas = null;
  try { metas = leerMetasModelo(db); } catch { /* null: «metas-sin-leer» */ }
  let filas = null;
  if (metas?.length) {
    try {
      filas = leerLedgerCategorizado(db).filter((f) => f.meta != null).map((f) => ({ meta: f.meta, monto_centavos: f.monto_centavos }));
    } catch { /* null: «flujos-de-meta-ilegibles» si la meta no nombra cuenta */ }
  }
  return { metas, cuentas: cuentas ?? (metas?.length ? leerCuentas(db) : []), filas };
}

/**
 * Los INSUMOS de la vista, en un objeto plano y serializable (los fixtures de
 * `tests/fixtures/pagos/` tienen esta misma forma).
 *
 * @param {object} p
 * @param {import("node:sqlite").DatabaseSync} p.db  ya abierto (sólo lectura)
 * @param {string|null} [p.dbPath]  la ruta del libro, para el mapa de cobertura (que cruza con él)
 * @param {string|null} [p.raiz]    la raíz bajo la que vive `data/estados_cuenta/`; sin ella, la
 *        cobertura queda CIEGA (y se declara), jamás vacía
 * @param {string} p.hoy  ISO `YYYY-MM-DD` (el reloj lo pone el llamador)
 * @param {{taxonomyPath?:string, localPath?:string, storePath?:string}|null} [p.categorizacion]
 *        las rutas EXPLÍCITAS de la categorización viva (la app local las trae en su contexto);
 *        sin ellas, las de siempre bajo `raiz`. Con ellas el gasto se compone aunque no haya `raiz`.
 */
export function insumosDePagos({ db, dbPath = null, raiz = null, hoy, categorizacion = null } = {}) {
  const participantes = leerParticipantes(db);
  const tarjetas = leerTarjetas(db).map((t) => ({
    etiqueta: t.etiqueta,
    institucion: t.institucion,
    persona: personaDeParticipante(participantes, t.participante_id),
    saldo_centavos: t.saldo_centavos,
    limite_centavos: t.limite_centavos,
    tasa: t.tasa,
    corte: t.corte,
    pago: t.pago,
    cat: t.cat,
    cat_supuesto: t.cat_supuesto,
    // D3 de SPEC-tablero§14 (migración 0032): el tercer número de la ficha.
    pago_minimo_centavos: t.pago_minimo_centavos,
  }));
  const prestamos = leerPrestamos(db).map((p) => ({
    etiqueta: p.etiqueta, monto_centavos: p.monto_centavos, plazo: p.plazo, tasa: p.tasa, prioritaria: p.prioritaria,
    // D4 (migración 0040): con día de pago, sus vencimientos entran al veredicto.
    dia_pago: p.dia_pago ?? null,
    // La mensualidad del CONTRATO (migración 0042): sólo se CRUZA contra la derivada.
    pago_mensual_centavos: p.pago_mensual_centavos ?? null,
  }));
  const gastos_fijos = leerGastosFijos(db);
  const cuentas = leerCuentas(db);
  const eventos = leerEventos(db).map((e) => ({ etiqueta: e.etiqueta, deadline: e.deadline }));

  let cobertura = null;
  if (raiz) {
    // `medirLegibilidad: false` — la vista no rinde «ilegibles», y sin medirlos ese conteo sale
    // `null` (no `0`): quien no midió no puede decir «cero ilegibles».
    const mapa = mapaDesdeDisco({ raiz, dbPath, hoy, medirLegibilidad: false });
    cobertura = { cobertura: mapa.cobertura, hasta: mapa.hasta, legibilidadMedida: mapa.legibilidadMedida, motivo: mapa.motivo };
  }

  return {
    tarjetas,
    prestamos,
    gastos_fijos,
    cuentas,
    eventos,
    // SPEC-finanzas§documentos-6 (PR 5): las pólizas — sus primas van a la agenda con su fecha (sin
    // sumar a lo exigido) y el deducible del GMM es el piso del colchón (D-G).
    seguros: leerSeguros(db),
    verificaciones: leerVerificaciones(db),
    aserciones: leerAserciones(db),
    shas_vigentes: [...shasDeEstadosVigentes(db)],
    movimientos_costo: leerMovimientosParaCostoTarjetas(db),
    cobertura,
    // D2 (PR 2a, recibo 0248): las declaraciones guardadas, traducidas por `declaracionesVigentes`
    // — la MISMA traducción que usa `calendario-pagos --cortes`: dos superficies, un disponible.
    // Sin declaración el modelo lo sigue DICIENDO (`sin-disponible-declarado`, `abono-no-declarado`).
    declaraciones: declaracionesVigentes(leerDeclaraciones(db), { hoy }),
    // El MODO AHORRO (PR-2 del plan de salida de deudas): las promos a meses de las carpetas con
    // lector y lo que el presupuesto compone. Sin `raiz` (o sin categorización legible) el modelo
    // lo DICE con su motivo; jamás un gasto de cero.
    msi_por_institucion: msiDesdeDisco({ raiz, tarjetas }),
    presupuesto: insumosDelPresupuesto(db, { raiz, hoy, categorizacion, dbPath }),
    // «ya lo pagué» (SPEC-finanzas§pago-hecho): las marcas y la EVIDENCIA contra la que se confirman
    // (estados vigentes con su corte y sus movimientos que bajan una deuda; la actividad provisional).
    // Fecha, monto e id: ni una descripción. El estado de cada marca lo deriva el constructor.
    // D6 (M4 de metas): la meta `colchon`, si existe, declara el objetivo del colchón del plan.
    horizonte: insumosDelHorizonte(db, { cuentas }),
    pagos_hechos: leerPagosHechos(db),
    evidencia_pagos: evidenciaDePagosHechos(db),
  };
}

/**
 * EL ARMADO ENTERO, UNA vez para las DOS superficies que dibujan este modelo: la terminal
 * (`scripts/pagos.mjs`) y la pantalla de sesión (`onboarding-formulario.mjs --pagos`, la puerta de
 * SPEC-tablero§14-G). Abrir en sólo lectura → leer → construir → validar. Si cada superficie armara
 * el suyo, un día una pasaría la raíz de la cobertura y la otra no, y dirían dos cosas del mismo
 * mes. Esta función NO juzga: quien decide sigue siendo el constructor PURO; acá sólo se encadena.
 *
 * @returns {{ok:true, modelo:object} | {ok:false, motivo:"libro-ausente"|"sin-modelo-del-hogar"|"modelo-invalido", errores?:object[]}}
 */
export function leerModeloPagos({ dbPath, raiz = null, hoy, quien = "pagos", categorizacion = null, extra = null, ventanaDias = 7, tambienVentanas = [], puente = null } = {}) {
  const db = abrirLedgerDeLectura(dbPath, quien);
  if (!db) return { ok: false, motivo: "libro-ausente" };
  try {
    if (!tablaExiste(db, "tarjeta")) return { ok: false, motivo: "sin-modelo-del-hogar" };
    // `puente` is the parents' shared book already read for the administrator's own view (pagos-puente.mjs); nobody else passes it.
    const insumos = { ...insumosDePagos({ db, dbPath, raiz, hoy, categorizacion }), ...(puente ? { puente } : {}) };
    const modelo = construirModeloPagos(insumos, { hoy, ventanaDias });
    // EL CONTRATO SE CUMPLE O NO SE DIBUJA NADA: un modelo que no valida no sale «con lo que haya».
    const val = validarModeloPagos(modelo);
    if (!val.ok) return { ok: false, motivo: "modelo-invalido", errores: val.errores };
    // `tambienVentanas`: the same insumos built again for other agenda windows (a pure rebuild, no second read
    // of the ledger), so a surface that needs another window (the weekly view's 14 days) shares this photo.
    const otras = {};
    for (const v of tambienVentanas) {
      // An extra window that does not build or validate is left out: it never takes the main model down with it.
      try {
        const m = construirModeloPagos(insumos, { hoy, ventanaDias: v });
        if (validarModeloPagos(m).ok) otras[v] = m;
      } catch { /* left out */ }
    }
    const aparte = tambienVentanas.length ? { modelosPorVentana: otras } : {};
    // `extra(db, insumos)` deja a quien COMPONE sobre este modelo (el Tablero del hogar) leer lo
    // suyo en la MISMA apertura del libro, en vez de abrirlo dos veces y arriesgar dos fotos.
    return extra ? { ok: true, modelo, ...aparte, ...extra(db, insumos) } : { ok: true, modelo, ...aparte };
  } finally {
    db.close();
  }
}
