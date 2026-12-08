// acciones/registro — «Tu registro» y la ficha como ACTO de la app local (Altas PR 2, recibo 0311;
// dirección A «La ficha» del informe `finanzas-ux-diseno-altas`, §6 fila 2).
//
// UN ACTO = `{ver, simular, aplicar}`, como todo acto de la app (`comun.mjs`), y la terminal y la
// pantalla llaman a las MISMAS funciones:
//   · `leer(rutas, {hoy})`  — abre el libro en SÓLO LECTURA (`pagos-disco`) y arma el estado del
//     acto: las filas de tarjeta, préstamo y cuenta, los participantes, las marcas y el
//     `ModeloPagos`. No es una vista: lleva cifras de todo el hogar y no se dibuja.
//   · `ver(est)`            — PURO. Las entidades con cada campo y su ORIGEN (✓ papel y fecha,
//     declarado, nunca verificado, o «no lleva papel»), los participantes (para «¿De quién es?») y
//     lo que el tablero PIDE (`loQueElTableroPide`). Ninguna cifra fuera de los campos de la ficha.
//   · `simular(est, pedido)` — PURO. Juzga el pedido con `juzgarSet` (el juicio de la CLI, recibo
//     0310) MÁS las guardas que sólo una ficha necesita (`GLOSAS_DE_REGISTRO`), arma el
//     `ModeloPagos` EN MEMORIA con la fila resultante (y sus marcas) y enseña el antes/después
//     (`fotoDelRegistro`). Devuelve el plan —los actos de escritura— y su TOKEN. No escribe.
//   · `aplicar(plan, {token})` — compara el token (distinto ⇒ `simulacion-caducada`, nada escrito) y
//     escribe por los CLI HIJOS de siempre: `onboarding-mantenimiento set-* --json` SIN fuente, con
//     los importes por STDIN, y un `verificar marcar --fuente --fecha` por campo con papel (la forma
//     de `actosDeEscritura` de la lectura de documentos). La acción no reimplementa un juez ni abre
//     el libro para escribir: los hijos vuelven a juzgar.
//
// POR QUÉ `set-*` SIN FUENTE + UNA MARCA POR CAMPO: `set-* --fuente` admite UNA fuente por acto y
// fecha la marca con hoy. Una ficha lleva varios papeles (el contrato y el portal) y cada papel
// tiene SU fecha («¿De cuándo son tus papeles?»): por eso el valor entra sin sello y cada sello
// después, con su fuente y su fecha. Si un `marcar` falla tras el `set`, el valor queda SIN ✓ (el
// lado que no presume) y el acuse lo dice (`marca-no-escrita`, `escrito: true`).
//
// LO QUE NO CAMBIÓ NO SE REESCRIBE: un `set-*` sin fuente BORRA la marca de cada campo que toca, así
// que un valor igual al guardado no viaja al `set` (perdería su ✓ sin que nadie lo pidiera). Si llega
// con su papel, sólo se ATESTIGUA (la marca, sin el valor), como `ops/verificar.sh`.
//
// CERO ESTADO EN RAM: cada petición relee el libro. Nada de acá imprime.

import { componerPendientesDatos, datosDeFicha, titularDeDato } from "../pendientes-datos.mjs";
import { insumosDePendientesDatos } from "../pendientes-datos-disco.mjs";
import { componerPuestaAPunto, coincideTitular, etapaDePendiente, viaDePendiente, filtroDePersona, esClaveDePendiente, puertaDePersona, ETAPAS, titularParaFiltrar } from "../puesta-a-punto.mjs";
export { esClaveDePendiente, puertaDePersona };
import { componerPasosDeCuenta, elegirSigue, esperaPapel } from "../pasos-de-cuenta.mjs";
import { primerEstadoATraer, historiaDeCuenta, tiraDeCuenta } from "../cobertura.mjs";
import { MESES_MEDICION_POR_DEFECTO } from "../presupuesto-modelo.mjs";
import { resolverPerfil } from "../perfil-de-artefacto.mjs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerDeLectura, insumosDePagos } from "../pagos-disco.mjs";
import { tablaExiste, leerTarjetas, leerPrestamos, leerCuentas, leerParticipantes } from "../ledger.mjs";
import { construirModeloPagos } from "../pagos-modelo.mjs";
import { validarModeloPagos } from "../pagos-contrato.mjs";
import { juzgarSet, BANDERAS_DE_SET, IMPORTES_POR_STDIN, normalizarImporte } from "../juzgar-set.mjs";
import { campoDeBandera } from "../perfil-laboral.mjs";
import { convertirCampo } from "../onboarding-proyeccion.mjs";
import { CAMPOS, FUENTES, FUENTES_QUE_VERIFICAN, estadoDeEntidad, estadoDeCampo, indexar, motivoSinValor } from "../verificacion.mjs";
import { fuentesDeCampo } from "../plan-verificacion.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";
import { personaDeParticipante } from "../tablero-modelo.mjs";
import { deudaPorCuentaTrasPagos, nivelDelTablero, completarDe, completarDeMeta, COMPLETAR_POR_MOTIVO } from "../tablero-hogar-modelo.mjs";
import { progresoDeHorizonte } from "../progreso-horizonte.mjs";
import { totalDeuda } from "../tarjetas.mjs";
import { correr } from "../verificar-receptor.mjs";
import { datosDeResolucion, leerSolicitudesDato } from "../ledger.mjs";
import { soloDiferencia, esCampoMigrado, resolverTodo, cortesDeFichas, marcaDeDato, observacionHistorica, canalDeFuente, claveDeAlcance, textoDeColumna, valorDeColumna, solicitudAbierta, NOMBRES_DE_ESTADO } from "../dato-resolucion.mjs";
import { estable, negativa } from "./comun.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
export const CLI_VERIFICAR = join(RAIZ, "scripts", "verificar.mjs");
export const ESPERA_REGISTRO_MS = 30000;

/** Las tres cosas que tienen ficha. El gasto fijo y el seguro quedan para después (§6 del informe). */
export const ENTIDADES_DE_REGISTRO = Object.freeze(["tarjeta", "prestamo", "cuenta"]);
export const MODOS = Object.freeze(["alta", "editar"]);
/** El titular que no es una persona del hogar: la deuda de los dos (columna NULL). */
export const MANCOMUNADA = "mancomunada";
/**
 * Los papeles que llevan SU fecha. El portal y lo de memoria llevan la de hoy (lo que se ve hoy en
 * el portal es de hoy; lo que se declara, se declara hoy): una fecha para ellos se NIEGA, porque se
 * cambiaría callada por la de hoy.
 */
export const PAPELES_CON_FECHA = Object.freeze(["estado-de-cuenta", "contrato"]);

/**
 * Las guardas que la ficha agrega al juicio de la CLI, con su glosa. Vocabulario CERRADO: la misma
 * categoría para la terminal y la pantalla; el valor jamás viaja. (Las de `juzgarSet` llegan con su
 * categoría de siempre y la CLI las glosa con su `ARREGLO`.)
 */
export const GLOSAS_DE_REGISTRO = Object.freeze({
  "entidad-invalida": "el registro tiene fichas de tarjeta, préstamo y cuenta",
  "modo-invalido": "una ficha se da de alta o se edita",
  "etiqueta-requerida": "una ficha necesita su nombre",
  "campo-desconocido": "ese dato no es de esta ficha",
  "nombre-ya-existe": "ya hay una ficha con ese nombre (el nombre no distingue mayúsculas): edítala en vez de darla de alta otra vez",
  "entidad-inexistente": "no hay una ficha con ese nombre: se da de alta, no se edita",
  "sin-cambios": "nada cambió y ningún dato trae su papel: no hay nada que guardar",
  "fuente-obligatoria": "cambiaste un dato que un papel confirma y no dijiste de dónde sale: elige el papel (o «lo sé de memoria»)",
  "fuente-fuera-de-campo": "ese papel no trae este dato: elige uno de los que lo confirman",
  "fuente-no-aplica": "este dato no se confirma con un papel",
  "fecha-de-papel-ausente": "falta la fecha del papel: la marca se fecha con el papel, no con hoy",
  "fecha-de-papel-invalida": "la fecha del papel se escribe AAAA-MM-DD y tiene que existir",
  "fecha-de-papel-futura": "la fecha del papel es posterior a hoy: un papel de mañana no existe todavía",
  "fecha-no-aplica": "el portal y lo que sabes de memoria llevan la fecha de hoy: no se les pone otra",
  "sin-valor-que-confirmar": "un papel no confirma un dato vacío (o un límite en cero): escribe el valor primero",
  "segunda-prioritaria": "ya hay otro préstamo que va primero: dos marcados dejan al plan sin orden (quítale la marca al otro antes)",
  "titular-no-es-participante": "«¿De quién es?» es una persona del hogar o «de los dos»: un nombre que no está se guardaría como «de los dos» sin aviso",
});

/**
 * Lo que la pantalla dice de cada categoría de `juzgarSet` que una ficha puede provocar (la CLI dice
 * las suyas con su `ARREGLO`, que nombra banderas; la pantalla no tiene banderas que nombrar). Una
 * categoría que no está acá se dice con la glosa genérica de su forma (`glosaDeRegistro`).
 */
export const GLOSAS_DEL_JUICIO = Object.freeze({
  "institucion-requerida-para-alta": "una tarjeta nueva necesita la carpeta de sus estados de cuenta: es lo que los ata a ella",
  "cat-sin-supuesto": "el CAT va con lo que el banco dice junto a él (por ejemplo «sin IVA»): sin eso no se compara bien",
  "saldo-negativo-sin-marca": "un saldo negativo es un saldo a favor: desde la ficha no se registra (se declara en la Mac, dicho a propósito)",
  "valor-invalido-para-prioritaria": "«va primero» es sí o no",
});

/**
 * La glosa de una categoría del acto, en «tú»: la de la ficha (`GLOSAS_DE_REGISTRO`), la del juicio
 * (`GLOSAS_DEL_JUICIO`), la genérica de un valor sin forma (`valor-invalido-para-<campo>`), o la
 * categoría tal cual (nunca un blanco).
 */
export function glosaDeRegistro(cat) {
  if (Object.hasOwn(GLOSAS_DE_REGISTRO, cat)) return GLOSAS_DE_REGISTRO[cat];
  if (Object.hasOwn(GLOSAS_DEL_JUICIO, cat)) return GLOSAS_DEL_JUICIO[cat];
  if (/^valor-invalido-para-/.test(cat)) return "este valor no tiene la forma que el dato pide (un día va del 1 al 31; un porcentaje, sin el signo; un importe, en pesos)";
  return cat;
}

/** Lo que el acto acepta de cada ficha: las MISMAS banderas que la CLI (`BANDERAS_DE_SET`). */
const esImporte = (entidad, bandera) => IMPORTES_POR_STDIN[`set-${entidad}`]?.includes(bandera) ?? false;
const esVerificable = (entidad, campo) => Object.hasOwn(CAMPOS[entidad] ?? {}, campo);
const mismo = (a, b) => normalizarEtiqueta(a) === normalizarEtiqueta(b);
const sha = (t) => createHash("sha256").update(t).digest("hex");
const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
function fechaExiste(s) {
  const m = RE_FECHA.exec(String(s ?? ""));
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

// ── LEER ─────────────────────────────────────────────────────────────────────────────────────

/** Las filas de cada ficha (incluidas las retiradas: un alta no puede pisar una de ellas). */
function filasDelLibro(db) {
  return {
    tarjeta: leerTarjetas(db, { incluirRetiradas: true }),
    prestamo: leerPrestamos(db, { incluirRetiradas: true }),
    cuenta: tablaExiste(db, "cuenta") ? leerCuentas(db) : [],
    activas: { tarjeta: leerTarjetas(db), prestamo: leerPrestamos(db) },
  };
}

/**
 * El estado del acto, leído UNA vez y en sólo lectura. `rutas` = {db, store, raiz?}: el `store` es
 * el de las sesiones (la escritura re-proyecta desde él y la puerta exige el par `--db`/`--store`).
 */
export function leer(rutas, { hoy } = {}) {
  const db = abrirLedgerDeLectura(rutas.db, "app-local");
  if (!db) return negativa("modelo-ilegible", { detalle: "libro-ausente" });
  try {
    if (!tablaExiste(db, "tarjeta")) return negativa("modelo-ilegible", { detalle: "sin-modelo-del-hogar" });
    const insumos = insumosDePagos({ db, dbPath: rutas.db, raiz: rutas.raiz ?? null, hoy });
    const modelo = construirModeloPagos(insumos, { hoy });
    if (!validarModeloPagos(modelo).ok) return negativa("modelo-ilegible", { detalle: "modelo-invalido" });
    const filas = filasDelLibro(db);
    const participantes = leerParticipantes(db);
    // I5: los datos entre fuentes (observaciones, resoluciones y solicitudes) se leen en la MISMA apertura.
    const resueltos = datosDeResolucion(db);
    const datos = { observaciones: resueltos.observaciones, resoluciones: resueltos.resoluciones, porAlcance: resueltos.porAlcance,
      retirados: resueltos.retirados, solicitudes: leerSolicitudesDato(db) };
    // LA HUELLA de lo leído: las filas de las tres fichas, las personas, las marcas, los datos entre
    // fuentes y el modelo. Si cualquiera cambia entre simular y aplicar, el token cambia (`simulacion-caducada`).
    const huella = sha(estable({ filas, participantes, verificaciones: insumos.verificaciones, modelo,
      datos: { o: datos.observaciones, r: datos.resoluciones, s: datos.solicitudes } }));
    const pendientesInsumos = insumosDePendientesDatos(db, rutas, { hoy, mapa: insumos.cobertura });
    return { ok: true, hoy, rutas, insumos, modelo, filas, participantes, huella, pendientesInsumos, datos };
  } finally { db.close(); }
}

// ── VER ──────────────────────────────────────────────────────────────────────────────────────

/** El valor de un campo en una fila del libro (la columna que la proyección escribe). */
function valorDeFila(est, entidad, fila, bandera) {
  const campo = campoDeBandera(bandera);
  if (campo === "titular") return titularDeFila(est, fila);
  const col = convertirCampo(entidad, campo, "")?.columna;
  return col ? (fila?.[col] ?? null) : null;
}
/** El titular de una fila, como lo escribió el capitán: el nombre de la persona o «mancomunada». */
function titularDeFila(est, fila) {
  if (!fila) return null;
  const titular = titularDeDato(fila, est.participantes);
  return titular.estado === "compartida" ? MANCOMUNADA : titular.persona;
}

function requerimientosDelTablero(modelo, insumos = null, hoy = null) {
  const compuertas = [
    modelo.veredicto?.compuerta, modelo.agenda?.compuerta, modelo.plan?.compuerta, modelo.plan?.horizonte?.compuerta,
    ...(modelo.fichas ?? []).map((f) => f.compuerta), ...(modelo.prestamos ?? []).map((p) => p.compuerta),
  ].filter(Boolean);
  const vistos = new Map();
  const anotar = (entidad, etiqueta, campo, motivo) => {
    if (!ENTIDADES_DE_REGISTRO.includes(entidad)) return;
    const k = `${entidad}|${normalizarEtiqueta(etiqueta)}|${campo}`;
    if (!vistos.has(k)) vistos.set(k, { entidad, etiqueta, campo, motivo });
  };
  for (const c of compuertas) for (const f of c.faltan ?? []) anotar(f.entidad, f.etiqueta, f.campo, f.motivo);
  for (const p of modelo.prestamos ?? []) if (p.sin_fecha) anotar("prestamo", p.etiqueta, "dia_pago", p.sin_fecha_motivo);
  // El mínimo de una tarjeta que vence en los próximos días (recibo 0324): el MISMO renglón que el
  // tablero dibuja con su «Completar» (fecha límite + compuerta de su ficha abierta).
  const fichaPor = new Map((modelo.fichas ?? []).map((f) => [f.etiqueta, f]));
  for (const e of modelo.agenda?.eventos ?? []) {
    const f = e.entidad === "tarjeta" && e.clase === "limite" ? fichaPor.get(e.etiqueta) : null;
    const minimo = f?.compuerta?.estado === "confiable" ? f.tres_numeros?.minimo : null;
    const c = minimo?.estado === "sin-dato" ? completarDe("tarjeta", f.etiqueta, minimo.motivo) : null;
    if (c) anotar(c.entidad, c.etiqueta, c.campo, minimo.motivo);
  }
  for (const s of modelo.agenda?.sin_fecha ?? []) {
    const c = completarDe(s.entidad, s.etiqueta, s.motivo);
    if (c) anotar(c.entidad, c.etiqueta, c.campo, s.motivo);
  }
  const h = insumos?.horizonte;
  if (h?.metas?.length && hoy) {
    const metas = progresoDeHorizonte({ metas: h.metas, cuentas: h.cuentas ?? [], verificaciones: insumos.verificaciones ?? [], filas: h.filas ?? [], hoy });
    for (const x of metas) {
      const c = completarDeMeta(x);
      if (c) anotar(c.entidad, c.etiqueta, c.campo, x.avance.motivo);
    }
  }
  const pide = [...vistos.values()].sort((a, b) => `${a.entidad}|${a.etiqueta}|${a.campo}`.localeCompare(`${b.entidad}|${b.etiqueta}|${b.campo}`));
  return pide;
}

/** La ficha consume los mismos pendientes de datos que «Campos verificados» y los chips. */
export function pendientesDeRegistro(est) {
  return componerPendientesDatos({ ...(est.pendientesInsumos ?? {}),
    porEntidad: { ...(est.pendientesInsumos?.porEntidad ?? {}), tarjeta: est.filas.activas.tarjeta,
      prestamo: est.filas.activas.prestamo, cuenta: est.filas.cuenta },
    participantes: est.participantes, verificaciones: est.insumos.verificaciones, hoy: est.hoy,
    requeridos: requerimientosDelTablero(est.modelo, est.insumos, est.hoy) });
}
function pedidosDeRegistro(pendientes, filas, requeridos) {
  const seleccion = new Set(requeridos.map((p) => `${p.entidad}|${normalizarEtiqueta(p.etiqueta)}|${p.campo}`));
  const pide = pendientes.lista.filter((p) => p.clase === "dato" && seleccion.has(`${p.objeto.entidad}|${p.objeto.etiqueta}|${p.alcance}`)).map((p) => ({
    clave: p.clave, entidad: p.objeto.entidad,
    etiqueta: filas[p.objeto.entidad].find((f) => mismo(f.etiqueta, p.objeto.etiqueta))?.etiqueta ?? p.objeto.etiqueta,
    campo: p.alcance, motivo: p.motivo,
  }));
  return { n: pide.length, pide };
}

/** Una observación como la ve la ficha: su valor (tipo de la columna), canal, papel, fecha y quién. */
const observacionDeFicha = (entidad, campo, o) => o && ({ id: o.id, valor: valorDeColumna(entidad, campo, o.valor), canal: o.canal,
  fuente: o.fuente, fecha: o.efectivo_en, autor: o.autor ? String(o.autor).split(":")[0] : null, origen: o.origen });

/**
 * I5: cómo está un dato que se resuelve entre fuentes —el estado cerrado, lo elegido y lo que lo
 * contradice o confirma— y si espera un documento. `null` si el campo no se resuelve así.
 */
export function datoDeFicha(est, entidad, etiqueta, campo) {
  if (!esCampoMigrado(entidad, campo) || !etiqueta) return null;
  const k = claveDeAlcance(entidad, etiqueta, campo);
  const [, clave] = k.split("|");
  const r = est.datos?.porAlcance?.get(k) ?? null;
  const del = (xs) => (xs ?? []).filter((x) => x.entidad === entidad && x.clave === clave && x.campo === campo);
  const solicitud = solicitudAbierta(del(est.datos?.solicitudes), del(est.datos?.observaciones));
  return {
    estado: r?.estado ?? "sin-observaciones", nombre: NOMBRES_DE_ESTADO[r?.estado ?? "sin-observaciones"],
    seleccion: observacionDeFicha(entidad, campo, r?.seleccion), contra: observacionDeFicha(entidad, campo, r?.contra),
    base: observacionDeFicha(entidad, campo, r?.base), confirma: observacionDeFicha(entidad, campo, r?.confirma),
    solicitud: solicitud ? { pedido_en: solicitud.pedido_en } : null,
  };
}

/** Un campo de una ficha: su valor, si se confirma con papel (y con cuáles) y su origen. */
function campoDeFicha(est, entidad, bandera, fila, estado) {
  const campo = campoDeBandera(bandera);
  const e = estado?.campos.find((c) => c.campo === campo) ?? null;
  return {
    bandera, campo,
    valor: fila ? valorDeFila(est, entidad, fila, bandera) : null,
    importe: esImporte(entidad, bandera),
    verificable: esVerificable(entidad, campo),
    fuentes: esVerificable(entidad, campo) ? fuentesDeCampo(entidad, campo) : null,
    origen: e ? { estado: estadoDeCampo(e), fuente: e.fuente, fecha: e.verificado_en, sin_valor: e.sin_valor } : null,
    dato: fila ? datoDeFicha(est, entidad, fila.etiqueta, campo) : null,
  };
}

const hayValor = (v) => v != null && String(v).trim() !== "";

/**
 * CÓMO ESTÁ cada dato de una ficha, contado: `papel` (un papel lo confirma, vigente) · `palabra`
 * (lo declaraste de memoria, o es un dato que no lleva papel) · `sin_papel` (tiene valor y ningún
 * papel vigente) · `falta` (el tablero lo pide). Un campo vacío que nadie pide no se cuenta.
 */
function conteoDeFicha(entidad, etiqueta, campos, pide) {
  const pedidos = pide.filter((p) => p.entidad === entidad && mismo(p.etiqueta, etiqueta));
  const c = { papel: 0, palabra: 0, sin_papel: 0, falta: pedidos.length };
  for (const x of campos) {
    if (pedidos.some((p) => p.campo === x.campo)) continue;
    if (!hayValor(x.valor)) continue;
    if (!x.verificable) c.palabra++;
    else if (x.origen?.estado === "verificado") c.papel++;
    else if (x.origen?.estado === "solo-declarado") c.palabra++;
    else c.sin_papel++;
  }
  return { ...c, total: c.papel + c.palabra + c.sin_papel + c.falta };
}

/**
 * 0421: el estado que una tarjeta o cuenta SIN NINGUNO tiene que traer primero (`primerEstadoATraer`,
 * la regla de la cobertura con el día de corte de su ficha). `null` si ya tiene estados o no tiene
 * lector: un préstamo no trae estados, registra un documento. No cambia la clave ni el alcance de
 * su pendiente (`historia`): es un dato DERIVADO para decir cuál.
 */
function primerEstadoDeFicha(entidad, campos, pendientes, hoy) {
  if (entidad === "prestamo" || !pendientes.some((p) => p.clase === "estado" && p.motivo === "nunca-documentada")) return null;
  const corte = Number(campos.find((c) => c.bandera === "corte")?.valor ?? NaN);
  return primerEstadoATraer({ hoy, corte: Number.isInteger(corte) ? corte : null });
}

/**
 * P4 (recibo 0425): el mes del ÚLTIMO estado ya cargado de la carpeta de una ficha (la cobertura en
 * disco), para decir «tu estado de nov ya está» cuando lo que falta es un dato que el lector no leyó.
 * `null` sin cobertura, sin carpeta o sin ninguno cargado: entonces no se nombra un mes.
 */
function ultimoEstadoCargado(cobertura, institucion) {
  const c = institucion ? (cobertura?.cuentas ?? []).find((x) => x.cuenta === institucion) : null;
  return (c?.filas ?? []).filter((f) => f.estado === "cargado" && /^\d{4}-(0[1-9]|1[0-2])$/.test(f.periodo)).map((f) => f.periodo).sort().at(-1) ?? null;
}

/**
 * LA HISTORIA de una ficha (D3 = b del capitán, recibo 0426): de los últimos 6 meses —la ventana que
 * promedia el presupuesto, `MESES_MEDICION_POR_DEFECTO`—, cuántos estados de su carpeta están
 * cargados. Es OPCIONAL: primero se pide el último estado y la historia nunca quita el «al día».
 * `null` sin cobertura, sin carpeta o si la carpeta todavía no tiene ningún estado.
 */
function historiaDeFicha(cobertura, institucion) {
  const c = institucion ? (cobertura?.cuentas ?? []).find((x) => x.cuenta === institucion && !x.sin_estados) : null;
  return historiaDeCuenta(c ?? null, { meses: MESES_MEDICION_POR_DEFECTO });
}

/** LA TIRA de seis meses de una ficha (`tiraDeCuenta`): la misma ventana de la historia, mes por mes. */
function tiraDeFicha(cobertura, institucion) {
  const c = institucion ? (cobertura?.cuentas ?? []).find((x) => x.cuenta === institucion) : null;
  return tiraDeCuenta(c ?? null, { meses: MESES_MEDICION_POR_DEFECTO });
}

/**
 * EL DIFERIDO A MESES de una tarjeta (P8, recibo 0426): nadie lo pregunta porque lo imprime su estado
 * vigente (`saldo_a_meses` de la aserción, la MISMA celda del `ModeloPagos` que cuenta el chip del
 * tablero). `medido`/`declarado` con el mes del que salió; `sin-leer` si su estado ya está pero el
 * lector no lo trajo; `espera-estado` si todavía no hay estado que lo dé. Sin ficha del modelo, null.
 */
export function diferidoDeFicha(ficha) {
  if (!ficha) return null;
  const d = ficha.diferido;
  if (Number.isInteger(d?.centavos)) return { estado: d.estado === "declarado" ? "declarado" : "medido", periodo: d.periodo ?? ficha.union?.periodo ?? null };
  return ficha.union?.ok ? { estado: "sin-leer", periodo: ficha.union.periodo ?? null } : { estado: "espera-estado", periodo: null };
}

/**
 * VER: «Tu registro». Cada ficha con sus campos —el valor que la ficha muestra y su ORIGEN—, cuántos
 * de sus datos confirma un papel (`conteo`), lo que el tablero pide y el mismo conteo de todo el
 * registro (`resumen`). Los campos sin papel posible (de quién es, la carpeta, el día de pago…)
 * llevan `origen: null`: no son huecos, no hay papel que los confirme. `plantillas` es la ficha
 * VACÍA de cada cosa (para darla de alta); `retiradas`, los nombres de lo que ya no cuenta.
 */
export function ver(est) {
  const idx = indexar(est.insumos.verificaciones);
  const pendientes = pendientesDeRegistro(est);
  const pide = pedidosDeRegistro(pendientes, est.filas, requerimientosDelTablero(est.modelo, est.insumos, est.hoy));
  const fichas = {};
  const plantillas = {};
  const resumen = { papel: 0, palabra: 0, sin_papel: 0, falta: pide.n };
  for (const entidad of ENTIDADES_DE_REGISTRO) {
    const filas = entidad === "cuenta" ? est.filas.cuenta : est.filas.activas[entidad];
    const estados = estadoDeEntidad(entidad, filas, idx, est.hoy);
    fichas[entidad] = filas.map((fila, i) => {
      const campos = BANDERAS_DE_SET[entidad].map((b) => campoDeFicha(est, entidad, b, fila, estados[i]));
      const conteo = conteoDeFicha(entidad, fila.etiqueta, campos, pide.pide);
      for (const k of ["papel", "palabra", "sin_papel"]) resumen[k] += conteo[k];
      const propios = datosDeFicha(pendientes, entidad, fila.etiqueta);
      return { entidad, etiqueta: fila.etiqueta, campos, conteo, pendientes: propios,
        primer_estado: primerEstadoDeFicha(entidad, campos, propios, est.hoy),
        ultimo_estado: ultimoEstadoCargado(est.pendientesInsumos?.cobertura, fila.institucion),
        historia: entidad === "prestamo" ? null : historiaDeFicha(est.pendientesInsumos?.cobertura, fila.institucion),
        tira: entidad === "prestamo" ? null : tiraDeFicha(est.pendientesInsumos?.cobertura, fila.institucion),
        diferido: entidad === "tarjeta" ? diferidoDeFicha(est.modelo?.fichas?.find((x) => mismo(x.etiqueta, fila.etiqueta))) : null };
    });
    plantillas[entidad] = BANDERAS_DE_SET[entidad].map((b) => campoDeFicha(est, entidad, b, null, null));
  }
  const retiradas = Object.fromEntries(["tarjeta", "prestamo"].map((entidad) => [entidad,
    est.filas[entidad].filter((f) => !est.filas.activas[entidad].some((a) => mismo(a.etiqueta, f.etiqueta))).map((f) => f.etiqueta)]));
  return {
    ok: true, hoy: est.hoy, fichas, plantillas, retiradas,
    participantes: est.participantes.map((p) => p.nombre),
    pide, pendientes,
    resumen: { ...resumen, total: resumen.papel + resumen.palabra + resumen.sin_papel + resumen.falta },
  };
}

/**
 * La PUESTA A PUNTO (I2) de lo que `ver` ya compuso: la misma lista de I1, ordenada y filtrada por
 * titular. `de` y `foco` vienen de la URL o del formulario: el filtro se valida contra las personas del
 * libro (fail-closed a «todo») y jamás toca sesión, autor ni permiso.
 */
export function puestaDeRegistro(v, { de = null, foco = null } = {}) {
  const filtro = filtroDePersona(de, v.participantes);
  const nombres = new Map(Object.entries(v.fichas).flatMap(([entidad, lista]) => lista.map((f) => [`${entidad}|${normalizarEtiqueta(f.etiqueta)}`, f.etiqueta])));
  const banderas = Object.fromEntries(Object.entries(v.plantillas).map(([entidad, campos]) => [entidad, Object.fromEntries(campos.map((c) => [c.campo, c.bandera]))]));
  const requeridas = new Set(v.pide.pide.map((x) => x.clave));
  const p = componerPuestaAPunto(v.pendientes, { participantes: v.participantes, requeridas, nombres, filtro, foco });
  const primeros = new Map(Object.entries(v.fichas).flatMap(([entidad, lista]) => lista.map((f) => [`${entidad}|${normalizarEtiqueta(f.etiqueta)}`, f.primer_estado ?? null])));
  const primeroDe = (entidad, etiqueta) => primeros.get(`${entidad}|${normalizarEtiqueta(etiqueta)}`) ?? null;
  const ultimos = new Map(Object.entries(v.fichas).flatMap(([entidad, lista]) => lista.map((f) => [`${entidad}|${normalizarEtiqueta(f.etiqueta)}`, f.ultimo_estado ?? null])));
  const deFicha = new Map(Object.entries(v.fichas).flatMap(([entidad, lista]) => lista.map((f) => [`${entidad}|${normalizarEtiqueta(f.etiqueta)}`, f])));
  const conPrimero = (t) => (t.clase === "estado" && t.motivo === "nunca-documentada" ? { ...t, primero: primeroDe(t.entidad, t.etiqueta) } : t);
  const conBandera = (t) => t && conPrimero({ ...t, bandera: banderas[t.entidad]?.[t.campo ?? t.alcance] ?? null });
  // PP4: PP3 recibe I1 entero; se filtra después con el MISMO juez de I2, incluso las
  // cuentas sin pendientes. El perfil existente declara lector; un préstamo no lo hereda.
  const cuentas = Object.entries(v.fichas).flatMap(([entidad, lista]) => lista.map((f) => {
    const titular = f.campos.find((c) => c.bandera === "titular")?.valor;
    const institucion = f.campos.find((c) => c.bandera === "institucion")?.valor;
    const lector = entidad !== "prestamo" && typeof resolverPerfil({ institucion }).perfil.esMovimiento === "function";
    return { entidad, etiqueta: f.etiqueta, lector_estados: lector,
      titular: titularDeDato({ titular, participante_id: null }, v.participantes.map((nombre) => ({ nombre }))) };
  }));
  const modelo = componerPasosDeCuenta(v.pendientes, { cuentas });
  const visible = (x) => coincideTitular(x.titular, filtro);
  const tarea = (x) => conBandera({ ...x, entidad: x.objeto.entidad,
    etiqueta: nombres.get(`${x.objeto.entidad}|${normalizarEtiqueta(x.objeto.etiqueta)}`) ?? x.objeto.etiqueta,
    etapa: etapaDePendiente(x, requeridas), ...viaDePendiente(x) });
  // Todas las cuentas, compuestas UNA vez; la vista muestra las del filtro y «Lo que el tablero te pide»
  // (P6) busca el paso de un pendiente entre todas: el filtro no cambia nada fuera de Poner al día.
  // D3 = b (recibo 0426): la historia se ofrece DESPUÉS del último estado —sin ningún estado por traer
  // o cargar— y sólo donde hay lector; jamás entra a pasos, medidor ni «Sigue».
  const historiaDe = (c) => c.lector_estados === true && !c.pasos.some((s) => s.pendientes.some((p) => p.clase === "estado"))
    ? deFicha.get(`${c.objeto.entidad}|${c.objeto.etiqueta}`)?.historia ?? null : null;
  const todas = modelo.cuentas.map((c) => ({ ...c,
      historia: historiaDe(c), tira: deFicha.get(`${c.objeto.entidad}|${c.objeto.etiqueta}`)?.tira ?? null, diferido: deFicha.get(`${c.objeto.entidad}|${c.objeto.etiqueta}`)?.diferido ?? null,
      clave: createHash("sha256").update(JSON.stringify(c.objeto)).digest("hex"),
      etiqueta: nombres.get(`${c.objeto.entidad}|${c.objeto.etiqueta}`) ?? c.objeto.etiqueta,
      pasos: c.pasos.map((s) => ({ ...s, ...(s.paso === "estados" ? { primero: s.sin_mes ? primeroDe(c.objeto.entidad, c.objeto.etiqueta) : null,
        ultimo: s.corte_sin_leer.length ? ultimos.get(`${c.objeto.entidad}|${c.objeto.etiqueta}`) ?? null : null } : {}),
        pendientes: s.pendientes.map(tarea).sort((a, b) => ETAPAS.indexOf(a.etapa) - ETAPAS.indexOf(b.etapa) || String(a.alcance).localeCompare(String(b.alcance)) || a.clave.localeCompare(b.clave)) })) }));
  const pasos = { ...modelo, cuentas: todas.filter(visible), todas,
    del_hogar: modelo.del_hogar.filter((x) => coincideTitular(titularParaFiltrar(x), filtro)).map(tarea),
    sin_paso: modelo.sin_paso.filter(visible).map(tarea) };
  // D2 = b (recibo 0424): cuántas cuentas visibles están al día y qué SIGUE, lo que puedes hacer hoy.
  // «Te faltan N cosas · M esperan papel»: las dos palabras de `contarPuesta`, sobre lo visible (cuentas,
  // del hogar y por revisar), así que con «todo» coinciden con las del tablero.
  const trabajo = (xs) => xs.filter((x) => !esperaPapel(x)).length;
  const hogar = [...pasos.del_hogar, ...pasos.sin_paso];
  const avance = { al_dia: pasos.cuentas.filter((c) => c.estado === "al-dia").length, total: pasos.cuentas.length,
    por_hacer: pasos.cuentas.reduce((a, c) => a + c.por_hacer, 0) + trabajo(hogar),
    esperan_papel: pasos.cuentas.reduce((a, c) => a + c.esperan_papel, 0) + hogar.length - trabajo(hogar) };
  return { ...p, pasos, avance, sigue: elegirSigue(pasos, { foco: p.foco?.sigue?.clave ?? null }), filtro_invalido: !filtro.valido, siguiente: conBandera(p.siguiente),
    tareas: p.tareas.map((g) => ({ ...g, primera: conBandera(g.primera), por_cosa: g.por_cosa.map((c) => ({ ...c, primera: conBandera(c.primera) })) })), foco: p.foco && { ...p.foco, sigue: conBandera(p.foco.sigue) } };
}

// ── SIMULAR ──────────────────────────────────────────────────────────────────────────────────

/**
 * Lo que la simulación enseña del hogar, antes y después: lo que el tablero diría. Compone, no
 * calcula: la deuda total es la del tablero (`deudaPorCuentaTrasPagos` + `totalDeuda`, tras los
 * pagos marcados), «libre de deudas» la del orden recomendado del nivel del tablero
 * (`nivelDelTablero`), y lo demás se COPIA del `ModeloPagos`.
 */
export function fotoDelRegistro(modelo, insumos = null, hoy = null) {
  const tras = deudaPorCuentaTrasPagos(modelo);
  const fila = (c) => ({ etiqueta: c.etiqueta, saldo_centavos: c.saldo?.centavos ?? null, monto_centavos: c.saldo?.centavos ?? null });
  const total = totalDeuda(tras.cuentas.filter((c) => c.entidad === "tarjeta").map(fila), tras.cuentas.filter((c) => c.entidad === "prestamo").map(fila));
  const deuda = tras.cuentas.length === 0 ? { centavos: null, motivo: "sin-deuda" }
    : total.completo ? { centavos: total.deuda_centavos, motivo: null } : { centavos: null, motivo: "deuda-sin-saldo" };
  const nivel = nivelDelTablero(modelo);
  const esc = modelo.plan.escenarios.find((e) => e.nombre === nivel.elegido) ?? null;
  const rec = esc?.ordenes.find((o) => o.clave === "recomendado") ?? null;
  const requeridos = requerimientosDelTablero(modelo, insumos, hoy);
  const pide = pedidosDeRegistro(componerPendientesDatos({ requeridos, porEntidad: { tarjeta: insumos?.tarjetas ?? [], prestamo: insumos?.prestamos ?? [], cuenta: insumos?.cuentas ?? [] },
    participantes: [], verificaciones: insumos?.verificaciones ?? [], hoy }), { tarjeta: insumos?.tarjetas ?? [], prestamo: insumos?.prestamos ?? [], cuenta: insumos?.cuentas ?? [] }, requeridos);
  return {
    deuda_total: deuda,
    libre_en: { mes: rec?.libre_en ?? null, motivo: rec?.motivo ?? esc?.motivo ?? (esc ? null : "nivel-sin-escenario") },
    mensualidades: modelo.prestamos.map((p) => ({ etiqueta: p.etiqueta, centavos: p.mensualidad?.centavos ?? null, motivo: p.mensualidad?.motivo ?? null })),
    orden: { ok: modelo.plan.orden.ok, motivo: modelo.plan.orden.motivo ?? null, filas: (modelo.plan.orden.filas ?? []).map((f) => ({ entidad: f.entidad, etiqueta: f.etiqueta })) },
    prestamos_sin_fecha: modelo.prestamos.filter((p) => p.sin_fecha).map((p) => p.etiqueta),
    cruces: modelo.prestamos.map((p) => ({ etiqueta: p.etiqueta, cruce: p.cruce_contrato ?? null })),
    pide: { n: pide.n, pide: pide.pide },
  };
}

/** El pedido, recortado: valores vacíos son «no lo toqué»; los importes, sin «$». */
function normalizarPedido(pedido) {
  const limpio = (o) => Object.fromEntries(Object.entries(o ?? {})
    .map(([k, v]) => [k, v == null ? "" : String(v).trim()]).filter(([, v]) => v !== ""));
  return {
    entidad: pedido?.entidad, modo: pedido?.modo,
    etiqueta: String(pedido?.etiqueta ?? "").trim(),
    valores: limpio(pedido?.valores), fuentes: limpio(pedido?.fuentes), fechas: limpio(pedido?.fechas),
  };
}

/** La fila del insumo de pagos que la escritura dejaría, con la conversión de la proyección. */
export function filaResultanteDeInsumo(est, entidad, previa, etiqueta, cambios) {
  const base = previa ? { ...previa } : { etiqueta };
  let participanteId = previa?.participante_id ?? null;
  for (const [bandera, valor] of Object.entries(cambios)) {
    const campo = campoDeBandera(bandera);
    if (campo === "titular") { participanteId = est.participantes.find((p) => p.nombre === valor)?.id ?? null; continue; }
    const c = convertirCampo(entidad, campo, valor);
    if (c) base[c.columna] = c.valor;
  }
  if (entidad === "cuenta") return { titular: cambios.titular ?? previa?.titular ?? null, etiqueta: base.etiqueta, institucion: base.institucion ?? null, saldo_centavos: base.saldo_centavos ?? null, de_gasto: base.de_gasto ?? null };
  if (entidad === "prestamo") {
    return {
      etiqueta: base.etiqueta, monto_centavos: base.monto_centavos ?? null, plazo: base.plazo ?? null, tasa: base.tasa ?? null,
      prioritaria: base.prioritaria ?? null, dia_pago: base.dia_pago ?? null, pago_mensual_centavos: base.pago_mensual_centavos ?? null,
      titular: cambios.titular ?? previa?.titular ?? null, institucion: base.institucion ?? null, participante_id: participanteId,
    };
  }
  return {
    etiqueta: base.etiqueta, institucion: base.institucion ?? null, saldo_centavos: base.saldo_centavos ?? null,
    limite_centavos: base.limite_centavos ?? null, tasa: base.tasa ?? null, corte: base.corte ?? null, pago: base.pago ?? null,
    msi: base.msi ?? null, cat: base.cat ?? null, cat_supuesto: base.cat_supuesto ?? null,
    pago_minimo_centavos: base.pago_minimo_centavos ?? null, titular: cambios.titular ?? previa?.titular ?? null, participante_id: participanteId,
  };
}

/** Los insumos de pagos con la ficha aplicada: la fila y sus marcas, en memoria. */
export function insumosConFicha(est, { entidad, etiqueta, fila, tocados, marcas }) {
  const ins = { ...est.insumos };
  const reemplazar = (lista, nueva) => [...lista.filter((x) => !mismo(x.etiqueta, etiqueta)), nueva]
    .sort((a, b) => (a.etiqueta < b.etiqueta ? -1 : a.etiqueta > b.etiqueta ? 1 : 0));
  // (Una ficha retirada no llega acá: el alta la niega y la edición sólo nombra activas.)
  if (entidad === "tarjeta") {
    const { participante_id, msi, ...resto } = fila;
    ins.tarjetas = reemplazar(est.insumos.tarjetas, { ...resto, persona: personaDeParticipante(est.participantes, participante_id) });
  } else if (entidad === "prestamo") {
    const { participante_id, ...resto } = fila;
    ins.prestamos = reemplazar(est.insumos.prestamos, resto);
  } else if (entidad === "cuenta") {
    // El piso lee cuentas aunque no haya metas. Simular y aplicar deben mirar la misma marca.
    ins.cuentas = reemplazar(est.insumos.cuentas ?? [], fila);
    if (est.insumos.horizonte?.metas?.length) ins.horizonte = { ...est.insumos.horizonte, cuentas: reemplazar(est.insumos.horizonte.cuentas, fila) };
  }
  // Las marcas: un campo que cambió de valor pierde la suya (el `set` sin fuente la borra) y cada
  // campo con papel gana la nueva, con la fecha del papel.
  const fuera = new Set([...tocados, ...marcas.map((m) => m.campo)].map((c) => `${entidad}|${normalizarEtiqueta(etiqueta)}|${c}`));
  ins.verificaciones = [
    ...est.insumos.verificaciones.filter((v) => !fuera.has(`${v.entidad}|${normalizarEtiqueta(v.etiqueta)}|${v.campo}`)),
    ...marcas.map((m) => ({ entidad, etiqueta, campo: m.campo, fuente: m.fuente, verificado_en: m.fecha, nota: null })),
  ];
  return ins;
}

/** Centavos → pesos como se teclean (para atestiguar un importe que no cambió). */
const pesosDeCentavos = (c) => `${Math.trunc(c / 100)}.${String(Math.abs(c % 100)).padStart(2, "0")}`;
/** Una captura simulada va DESPUÉS de todo lo del libro (su orden de llegada es «ahora»). */
const DESPUES_DE_TODO = "9999-12-31T23:59:59.999Z";

/**
 * I5 · LOS DATOS ENTRE FUENTES de una ficha, en memoria y con el MISMO resolvedor que la puerta:
 * lo de antes con su procedencia (si el alcance no tenía observaciones), una observación por dato
 * —su papel y la fecha del papel, o tu respuesta de hoy— y la resolución. Devuelve la fila con los
 * valores resueltos, el ✓ que les toca, el estado antes → después y los actos: UN `set-prestamo`
 * por papel (`--fuente --fecha`), sin un `marcar` aparte.
 */
function simularDatos(est, { entidad, etiqueta, previa, fila, cambios, marcas, campos }) {
  const marcaDe = (campo) => marcas.find((m) => m.campo === campo) ?? null;
  const banderaDe = (campo) => BANDERAS_DE_SET[entidad].find((b) => campoDeBandera(b) === campo);
  let siguiente = (est.datos?.observaciones ?? []).reduce((m, o) => Math.max(m, o.id), 0);
  const tentativas = [];
  const grupos = new Map();
  for (const campo of campos) {
    const k = claveDeAlcance(entidad, etiqueta, campo);
    const col = convertirCampo(entidad, campo, "").columna;
    if (previa && !est.datos?.porAlcance?.has(k)) {
      const marca = est.insumos.verificaciones.find((v) => v.entidad === entidad && v.campo === campo && mismo(v.etiqueta, previa.etiqueta)) ?? null;
      const h = observacionHistorica({ entidad, etiqueta: previa.etiqueta, campo, valor: previa[col], marca, capturado_en: DESPUES_DE_TODO });
      if (h) tentativas.push({ ...h, id: ++siguiente });
    }
    const b = banderaDe(campo);
    const m = marcaDe(campo);
    const crudo = b in cambios ? cambios[b] : esImporte(entidad, b) ? pesosDeCentavos(previa[col]) : String(previa[col]);
    const fecha = m?.fecha ?? est.hoy;
    tentativas.push({ entidad, etiqueta, clave: k.split("|")[1], campo, valor: textoDeColumna(convertirCampo(entidad, campo, crudo).valor),
      canal: canalDeFuente(m?.fuente ?? null), fuente: m?.fuente ?? null, efectivo_en: fecha, evidencia: null, autor: null,
      capturado_en: DESPUES_DE_TODO, origen: "respuesta", id: ++siguiente });
    const g = `${m?.fuente ?? ""}|${m?.fuente ? fecha : ""}`;
    if (!grupos.has(g)) grupos.set(g, { fuente: m?.fuente ?? null, fecha, valores: [] });
    grupos.get(g).valores.push([b, crudo]);
  }
  const porAlcance = resolverTodo({ observaciones: [...(est.datos?.observaciones ?? []), ...tentativas], resoluciones: est.datos?.resoluciones ?? [],
    cortes: cortesDeFichas(est.filas?.tarjeta ?? []) });
  const nueva = { ...fila };
  const resueltas = [];
  const estados = [];
  for (const campo of campos) {
    const k = claveDeAlcance(entidad, etiqueta, campo);
    const r = porAlcance.get(k);
    if (r?.seleccion) nueva[convertirCampo(entidad, campo, "").columna] = valorDeColumna(entidad, campo, r.seleccion.valor);
    const marca = marcaDeDato(r, { retirados: est.datos?.retirados ?? new Set() });
    if (marca) resueltas.push({ campo, fuente: marca.fuente, fecha: marca.verificado_en });
    // `historia`: lo que tecleaste es un papel MÁS VIEJO que el vigente (C09): se guarda, no decide.
    const tecleada = tentativas.findLast((o) => o.campo === campo && o.origen === "respuesta");
    estados.push({ campo, bandera: banderaDe(campo), antes: est.datos?.porAlcance?.get(k)?.estado ?? "sin-observaciones", despues: r?.estado ?? "sin-observaciones",
      historia: Boolean(r?.historia?.some((o) => o.id === tecleada?.id)) });
  }
  const actos = [...grupos.values()].map((g) => {
    const args = [`set-${entidad}`, "--etiqueta", etiqueta];
    const importes = {};
    for (const [b, v] of g.valores) {
      if (esImporte(entidad, b)) { args.push(`--${b}`, "-"); importes[b] = v; } else args.push(`--${b}`, v);
    }
    if (g.fuente) args.push("--fuente", g.fuente);
    if (g.fuente && PAPELES_CON_FECHA.includes(g.fuente)) args.push("--fecha", g.fecha);
    return { args, stdin: stdinDeImportes(importes), campos: g.valores.map(([b]) => campoDeBandera(b)) };
  });
  return { fila: nueva, marcas: resueltas, estados, actos };
}

/** El renglón de STDIN de los importes: uno ⇒ el valor solo; varios ⇒ `bandera=valor` por renglón. */
function stdinDeImportes(importes) {
  const ks = Object.keys(importes);
  if (ks.length === 0) return null;
  if (ks.length === 1) return `${importes[ks[0]]}\n`;
  return ks.map((k) => `${k}=${importes[k]}\n`).join("");
}

/**
 * SIMULAR una ficha. `pedido` = {entidad, modo: alta|editar, etiqueta, valores: {bandera: texto},
 * fuentes: {bandera: fuente}, fechas: {fuente: AAAA-MM-DD}} — las banderas son las de la CLI
 * (`BANDERAS_DE_SET`), los importes en pesos como se teclean («$» y comas valen). Un valor vacío es
 * «no lo toqué». Niega TODO O NADA con `registro-rechazado` y la lista de categorías (`errores`, y
 * por campo en `por_campo`): las guardas de la ficha juntas, más la primera de `juzgarSet`.
 */
export function simular(est, pedidoCrudo = {}) {
  const pedido = normalizarPedido(pedidoCrudo);
  const { entidad, modo, etiqueta, valores, fuentes, fechas } = pedido;
  const errores = [];
  const porCampo = {};
  const niega = (cat, bandera = null) => {
    if (!errores.includes(cat)) errores.push(cat);
    if (bandera) (porCampo[bandera] ??= []).includes(cat) || porCampo[bandera].push(cat);
  };
  const rechazo = () => negativa("registro-rechazado", { errores, por_campo: porCampo });

  // 1 · LA FORMA del pedido: qué ficha, qué modo, qué nombre, qué datos.
  if (!ENTIDADES_DE_REGISTRO.includes(entidad)) { niega("entidad-invalida"); return rechazo(); }
  if (!MODOS.includes(modo)) niega("modo-invalido");
  if (etiqueta === "") niega("etiqueta-requerida");
  for (const b of new Set([...Object.keys(valores), ...Object.keys(fuentes)])) {
    if (!BANDERAS_DE_SET[entidad].includes(b)) niega("campo-desconocido", b);
  }
  if (errores.length) return rechazo();

  // 2 · LA IDENTIDAD: un alta no pisa una ficha que ya existe (tampoco una retirada: la CLI la
  // editaría callada); una edición nombra una que existe y escribe con SU etiqueta canónica.
  const existente = est.filas[entidad].find((x) => mismo(x.etiqueta, etiqueta)) ?? null;
  const activa = (entidad === "cuenta" ? est.filas.cuenta : est.filas.activas[entidad]).find((x) => mismo(x.etiqueta, etiqueta)) ?? null;
  if (modo === "alta" && existente) { niega("nombre-ya-existe"); return rechazo(); }
  if (modo === "editar" && !activa) { niega("entidad-inexistente"); return rechazo(); }
  const previa = modo === "editar" ? activa : null;
  const canonica = previa ? previa.etiqueta : etiqueta;

  // 3 · QUÉ CAMBIA. Un valor igual al guardado no viaja al `set` (le borraría la marca); los
  // importes se comparan ya convertidos (los centavos), como los guardaría la proyección.
  const cambios = {};
  for (const b of BANDERAS_DE_SET[entidad]) {
    if (!(b in valores)) continue;
    const v = esImporte(entidad, b) ? normalizarImporte(valores[b]) : valores[b];
    if (previa) {
      const antes = valorDeFila(est, entidad, previa, b);
      const ahora = campoDeBandera(b) === "titular" ? v : convertirCampo(entidad, campoDeBandera(b), v)?.valor;
      if (ahora !== null && ahora !== undefined && !Number.isNaN(ahora) && ahora === antes) continue;
    }
    cambios[b] = v;
  }

  // 4 · LAS GUARDAS DE LA FICHA (todas juntas: «No se guardó» dice cada error en su lugar).
  // Titular: una persona del hogar, exacta, o «mancomunada» (la proyección compara EXACTO: un nombre
  // mal escrito caería en «de los dos» sin aviso).
  if ("titular" in cambios && cambios.titular !== MANCOMUNADA && !est.participantes.some((p) => p.nombre === cambios.titular)) {
    niega("titular-no-es-participante", "titular");
  }
  // «Va primero»: una sola deuda marcada (dos dejan al plan sin orden: `excepcion-ambigua`).
  if (entidad === "prestamo" && cambios.prioritaria === "si"
    && est.filas.activas.prestamo.some((p) => !mismo(p.etiqueta, canonica) && Number(p.prioritaria) === 1)) {
    niega("segunda-prioritaria", "prioritaria");
  }
  // El papel de cada dato: obligatorio en todo valor verificable que cambia, y uno de los que lo
  // confirman (`fuentesDeCampo`); ningún papel para lo que no se confirma con papeles.
  const marcas = [];
  for (const b of BANDERAS_DE_SET[entidad]) {
    const campo = campoDeBandera(b);
    const f = fuentes[b];
    if (!esVerificable(entidad, campo)) { if (f != null) niega("fuente-no-aplica", b); continue; }
    if (f == null) { if (b in cambios) niega("fuente-obligatoria", b); continue; }
    if (!FUENTES.has(f) || !(fuentesDeCampo(entidad, campo) ?? []).includes(f)) { niega("fuente-fuera-de-campo", b); continue; }
    marcas.push({ bandera: b, campo, fuente: f });
  }
  // La fecha de cada papel usado: la del papel (no futura) o, para el portal y lo de memoria, hoy.
  const usados = [...new Set(marcas.map((m) => m.fuente))];
  const fechaDe = {};
  for (const f of usados) {
    const enCampos = marcas.filter((m) => m.fuente === f).map((m) => m.bandera);
    const dada = fechas[f];
    if (PAPELES_CON_FECHA.includes(f)) {
      if (dada == null) { for (const b of enCampos) niega("fecha-de-papel-ausente", b); continue; }
      if (!fechaExiste(dada)) { for (const b of enCampos) niega("fecha-de-papel-invalida", b); continue; }
      if (dada > est.hoy) { for (const b of enCampos) niega("fecha-de-papel-futura", b); continue; }
      fechaDe[f] = dada;
    } else {
      if (dada != null && dada !== est.hoy) { for (const b of enCampos) niega("fecha-no-aplica", b); continue; }
      fechaDe[f] = est.hoy;
    }
  }
  if (Object.keys(cambios).length === 0 && marcas.length === 0) niega("sin-cambios");

  // 5 · EL JUICIO DE LA CLI (`juzgarSet`), sobre lo que el `set` llevaría y con el libro que la CLI
  // leería. Sin cambios no hay `set` (sólo se atestigua) y no hay nada que juzgar.
  const a = { etiqueta: canonica, ...cambios };
  if (Object.keys(cambios).length) {
    const libro = { previa: previa ?? {}, titulares: est.participantes.map((p) => p.nombre) };
    const j = juzgarSet(entidad, BANDERAS_DE_SET[entidad], a, libro);
    // Cada categoría va a SU dato: el que nombra `juzgarSet`, o el que nombra la forma de la categoría
    // (`valor-invalido-para-<campo>`), para que «No se guardó» la dibuje en su lugar.
    const enSuDato = (c) => {
      const campo = j.campo ?? /^valor-invalido-para-(.+)$/.exec(c)?.[1] ?? null;
      return campo ? Object.keys(cambios).find((b) => campoDeBandera(b) === campo) ?? null : null;
    };
    if (!j.ok) for (const c of j.errores) niega(c, enSuDato(c));
  }

  // Un papel no confirma la nada (la regla de `verificar marcar`, `motivoSinValor`), juzgada sobre
  // la fila RESULTANTE: así lo que `aplicar` intentaría marcar es lo que `marcar` acepta.
  const fila = filaResultanteDeInsumo(est, entidad, previa, canonica, cambios);
  for (const m of marcas) if (motivoSinValor(entidad, m.campo, fila)) niega("sin-valor-que-confirmar", m.bandera);
  if (errores.length) return rechazo();

  // 6 · EL HOGAR CON LA FICHA, en memoria: el mismo constructor, la fila resultante y sus marcas.
  const conFechas = marcas.map((m) => ({ ...m, fecha: fechaDe[m.fuente] }));
  // I5: los datos que se resuelven entre fuentes no se sellan aparte: cada uno es una observación de
  // su papel (o tu respuesta) y su valor y su ✓ los decide la MISMA resolución que escribirá la puerta.
  const migrado = (c) => esCampoMigrado(entidad, c);
  const camposDato = [...new Set([...Object.keys(cambios).map(campoDeBandera), ...conFechas.map((m) => m.campo)].filter(migrado))];
  const sim = camposDato.length ? simularDatos(est, { entidad, etiqueta: canonica, previa, fila, cambios, marcas: conFechas.filter((m) => migrado(m.campo)), campos: camposDato }) : null;
  const filaFinal = sim?.fila ?? fila;
  const marcasFinal = [...conFechas.filter((m) => !migrado(m.campo)), ...(sim?.marcas ?? [])];
  const tocados = [...new Set([...Object.keys(cambios).map(campoDeBandera), ...camposDato])].filter((c) => esVerificable(entidad, c));
  const insumosDespues = insumosConFicha(est, { entidad, etiqueta: canonica, fila: filaFinal, tocados, marcas: marcasFinal });
  const despues = construirModeloPagos(insumosDespues, { hoy: est.hoy });
  if (!validarModeloPagos(despues).ok) return negativa("modelo-ilegible", { detalle: "simulacion-invalida" });

  // 7 · LOS ACTOS DE ESCRITURA: el `set` (si algo cambia) y una marca por papel.
  const importes = {};
  const resto = Object.keys(cambios).filter((b) => !migrado(campoDeBandera(b)));
  const set = resto.length ? [`set-${entidad}`, "--etiqueta", canonica] : null;
  if (set) {
    for (const b of BANDERAS_DE_SET[entidad]) {
      if (!resto.includes(b)) continue;
      if (esImporte(entidad, b)) { set.push(`--${b}`, "-"); importes[b] = cambios[b]; } else set.push(`--${b}`, cambios[b]);
    }
  }
  const actos = {
    set: set ? { args: set, stdin: stdinDeImportes(importes) } : null,
    marcas: conFechas.filter((m) => !migrado(m.campo)).map((m) => ({ campo: m.campo, args: ["marcar", "--entidad", entidad, "--etiqueta", canonica, "--campo", m.campo, "--fuente", m.fuente, "--fecha", m.fecha] })),
    datos: sim?.actos ?? [],
  };
  const firma = { accion: "registro", pedido: { ...pedido, etiqueta: canonica }, actos, base: est.huella };
  // LO QUE PIERDE SU ✓: un dato que HOY confirma un papel y que se guarda con una fuente que no
  // verifica (lo de memoria). No se niega —es tu palabra—: se DICE antes de guardar.
  const marcaDeHoy = (campo) => est.insumos.verificaciones.find((v) => v.entidad === entidad && mismo(v.etiqueta, canonica) && v.campo === campo) ?? null;
  const quedaSin = (campo) => !FUENTES_QUE_VERIFICAN.has(marcasFinal.find((m) => m.campo === campo)?.fuente);
  const pierde = [...new Set([...conFechas.map((m) => m.campo), ...camposDato])]
    .filter((campo) => quedaSin(campo) && FUENTES_QUE_VERIFICAN.has(marcaDeHoy(campo)?.fuente));
  return {
    ok: true, accion: "registro", rutas: est.rutas, entidad, modo, etiqueta: canonica,
    cambios: Object.keys(cambios).map(campoDeBandera),
    // El valor de cada cambio, antes y después, como lo guarda el libro (los importes en centavos).
    detalle: Object.keys(cambios).map((b) => ({
      bandera: b, campo: campoDeBandera(b),
      antes: previa ? valorDeFila(est, entidad, previa, b) : null,
      despues: campoDeBandera(b) === "titular" ? cambios[b]
        : migrado(campoDeBandera(b)) ? (filaFinal[convertirCampo(entidad, campoDeBandera(b), "").columna] ?? null)
          : (convertirCampo(entidad, campoDeBandera(b), cambios[b])?.valor ?? null),
    })),
    // I5: cómo queda cada dato que se resuelve entre fuentes (estado antes → después, sin valores).
    datos: sim?.estados ?? [],
    pierde,
    pedido: firma.pedido,
    atestigua: conFechas.filter((m) => !(m.bandera in cambios)).map((m) => m.campo),
    marcas: marcasFinal.map(({ campo, fuente, fecha }) => ({ campo, fuente, fecha })),
    // Lo que se borra: la marca de un campo verificable que cambia SIN papel no existe (la guarda lo
    // niega), así que una marca vieja sólo se reemplaza, jamás se pierde callada.
    antes: fotoDelRegistro(est.modelo, est.insumos, est.hoy), despues: fotoDelRegistro(despues, insumosDespues, est.hoy),
    // Los insumos del hogar con la ficha aplicada (en memoria): un acto que COMPONE un alta —el
    // refinanciamiento, recibo 0402— arma su simulación encima, sin rehacer este juicio.
    insumosDespues,
    actos, token: sha(estable(firma)),
  };
}

// ── APLICAR ──────────────────────────────────────────────────────────────────────────────────

/** El acuse del `set` hijo: la ÚLTIMA línea de stdout, como JSON (versión 1). */
export function acuseDelSet(r, { diferenciaVista = false } = {}) {
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  let acuse;
  try { acuse = JSON.parse(String(r?.stdout ?? "").trim().split("\n").at(-1)); } catch { return negativa("acuse-ilegible", { codigo: r?.codigo ?? null }); }
  if (!acuse || typeof acuse !== "object" || acuse.version !== 1) return negativa("acuse-ilegible", { codigo: r?.codigo ?? null });
  // I6: un papel que deja su dato en DIFERENCIA se guardó como observación y la puerta sale ≠ 0 (el
  // hueco no se cerró). Para la ficha, que lo SIMULÓ y lo dijo antes de guardar, es el acuse esperado.
  if (acuse.ok !== true && !(diferenciaVista && soloDiferencia(acuse))) return negativa("registro-rechazado", { errores: acuse.errores ?? [acuse.motivo], escrito: acuse.escrito === true });
  return { ok: true, acuse };
}

/** Los argumentos de los hijos: las MISMAS puertas de la terminal, con el par `--db`/`--store`. */
export function argumentosDelSet(plan) {
  return [CLI_MANTENIMIENTO, ...plan.actos.set.args, "--json", "--db", plan.rutas.db, "--store", plan.rutas.store];
}
export function argumentosDeMarca(plan, marca) {
  return [CLI_VERIFICAR, ...marca.args, "--db", plan.rutas.db];
}

/**
 * APLICAR: con el token de lo simulado (el capitán vio ESE plan) y por los CLI hijos. No decide:
 * compara y entrega. Los importes viajan por STDIN, jamás en el argv del hijo. Si el `set` se niega,
 * nada se escribió; si una marca falla después, el valor quedó escrito SIN su ✓ y se dice.
 */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string" || plan.accion !== "registro") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  let acuse = null;
  if (plan.actos.set) {
    const r = acuseDelSet(await ejecutar(argumentosDelSet(plan), { esperaMs: ESPERA_REGISTRO_MS, entrada: plan.actos.set.stdin ?? "" }));
    if (!r.ok) return r;
    acuse = r.acuse;
  }
  // I5: los datos entre fuentes, un `set` por papel con su fuente y su fecha (la puerta resuelve y sella).
  const datos = [];
  for (const d of plan.actos.datos ?? []) {
    const r = acuseDelSet(await ejecutar([CLI_MANTENIMIENTO, ...d.args, "--json", "--db", plan.rutas.db, "--store", plan.rutas.store], { esperaMs: ESPERA_REGISTRO_MS, entrada: d.stdin ?? "" }),
      { diferenciaVista: (plan.datos ?? []).some((x) => x.despues === "diferencia" && d.campos.includes(x.campo)) });
    if (!r.ok) return { ...r, escrito: r.escrito === true || plan.actos.set != null || datos.length > 0 };
    datos.push(...(r.acuse.datos ?? []));
  }
  const marcadas = [];
  const noEscritas = [];
  for (const m of plan.actos.marcas) {
    const r = await ejecutar(argumentosDeMarca(plan, m), { esperaMs: ESPERA_REGISTRO_MS });
    if (r?.codigo === 0 && r?.motivo !== "tiempo-agotado") marcadas.push(m.campo);
    else noEscritas.push({ campo: m.campo, motivo: r?.motivo === "tiempo-agotado" ? "tiempo-agotado" : "marcar-rechazo" });
  }
  const escrito = plan.actos.set != null || (plan.actos.datos ?? []).length > 0;
  if (noEscritas.length) return negativa("marca-no-escrita", { escrito, acuse, marcadas, marcas_no_escritas: noEscritas, datos });
  return { ok: true, escrito, acuse, marcadas, datos };
}

/** PP8: destino cerrado de «Completar»; transporte y editor comparten la tabla del tablero. */
export function pasoParaCompletar({ entidad, campo } = {}) {
  return Object.values(COMPLETAR_POR_MOTIVO).find((c) => c.entidad === entidad && c.campo === campo)?.paso ?? null;
}

export const registro = Object.freeze({ leer, ver, simular, aplicar, pasoParaCompletar });
