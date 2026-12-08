// acciones/huecos — «Los Huecos» como ACTO de la app local (D-8 del capitán 2026-10-08, recibo 0319).
//
// UN ACTO = `{ver, simular, aplicar}`, como todo acto de la app, más los DOS pasos de lectura que el
// carril de señalar necesita antes de simular (`documentos`, `candidatos`):
//   · `ver(rutas, {hoy})`       — el estado de los huecos (`leerEstado`, el MISMO que imprime
//     `verificar listar --json`) con los valores a la vista (la cookie de la app es el permiso, D2) y
//     el modelo leído (`estadoDelModelo`), del que sale el plan y la huella del token.
//   · `documentos(est, pedido)` — los PDFs donde puede estar el dato (`documentosDeHueco`).
//   · `candidatos(est, pedido)` — los renglones de un documento, pedidos al MISMO script que los
//     escribe (`señalar --listar`), con la HUELLA de los bytes de los que salieron.
//   · `simular(est, pedido)`    — arma el plan de cierre (`planDeCierre`, el juez de las dos
//     pantallas y de `ops/verificar.sh`) y su TOKEN, sin escribir. Para señalar vuelve a medir la
//     huella del documento: si cambió desde que se eligió, `documento-cambio`.
//   · `aplicar(plan, {token})`  — compara el token (distinto ⇒ `simulacion-caducada`, nada escrito) y
//     escribe por el carril de siempre (`ejecutarCierre`: `verificar marcar`, `set-*`, `señalar
//     --elegir`). El antes/después se MIDE releyendo el ledger, jamás simulando.
//
// LO QUE ESTE ACTO NO DECIDE: qué vía cierra un dato, qué papel puede confirmarlo, si un valor
// entra, si un supuesto hace falta, qué bandera lleva cada campo. Todo eso es `planDeCierre` y los
// CLI hijos; acá sólo se arma el pedido, se firma y se entrega. Si alguna vez hace falta un `if`
// sobre un campo en este archivo, la decisión está mal puesta.
//
// EL TOKEN ATA TRES COSAS: los pasos del plan (con el valor tecleado, el papel y la fecha), la huella
// del modelo leído (si el ledger cambió en el medio, el token cambia) y la huella del documento
// (señalar). Es el token de revisión del recibo 0112 y la huella del documento de 0171/0172 juntos.
//
// CERO ESTADO EN RAM: cada petición relee el ledger. Nada de acá imprime (los CLI hijos sí, por su
// contrato leak-safe: `ejecutarCierre`).

import { createHash } from "node:crypto";
import {
  estadoDelModelo, ejecutarCierre, correr, huellaDeArchivo, nombreDeArchivo, RAIZ_ESTADOS,
  documentosDe, listarCandidatosConHuella,
} from "../verificar-receptor.mjs";
import { control, planDeCierre, conAcompanante } from "../cierre-de-huecos.mjs";
import { estadoEstructurado } from "../huecos-estado.mjs";
import { hoyLocal } from "../fecha-local.mjs";
import {
  filtrarPorTablero, huecosSinTablero, tablerosDeHueco, agruparPorEntidad, vacioDeLista, TABLERO_TODOS,
} from "../huecos-lista.mjs";
import {
  rastroDeContador, rastroDeSinValor, rastroDeFaltantes, desgloseDeResumen, proporcionDeVida, rastroDeOrigen,
  ordenarPorEdadDeMarca, ordenarPorDistanciaAlVerde, marcasDeHuecos, contadoresDeHuecos, TABLERO_SIN_TABLERO,
} from "../huecos-estado.mjs";
import { camposVerificados, glosaDeMotivoDeCierre } from "../cierre-de-huecos.mjs";
import {
  estadoDeConfianza, FUENTES_QUE_VERIFICAN, resumen, ESTADOS_DE_CAMPO, SIMBOLO_DE_ESTADO, SIMBOLO_DE_CONFIANZA,
} from "../verificacion.mjs";
import { ROTULO_DE_ESTADO, GLOSA_DE_ESTADO } from "../huecos-estado.mjs";
import { ROTULO_DE_CONFIANZA, GLOSA_DE_CONFIANZA } from "../huecos-lista.mjs";
import { banderaDeCampo } from "../perfil-laboral.mjs";
import { estable, negativa } from "./comun.mjs";

export { TABLERO_TODOS, TABLERO_SIN_TABLERO };
// Lo que un `<form>` manda, leído de vuelta como pedido: la MISMA traducción que «Los Huecos» de su
// puerto (los `name=` son los mismos), para que no haya dos definiciones del mismo par.
export { peticionDeFormulario as pedidoDeFormulario } from "../huecos-lista.mjs";

const sha = (t) => createHash("sha256").update(t).digest("hex");

// ── LO QUE VENÍA DEL SERVIDOR DE «LOS HUECOS» (`huecos-app.mjs`, retirado en el recibo 0319) ───────
//
// La lectura del estado, la identidad de un hueco y los dos pasos del documento nacieron en el
// servidor de su puerto (recibos 0166-0201) y se mudan acá enteros: la pantalla de la app es hoy su
// único consumidor. Sin un byte de red; los valores salen a la vista (la cookie de la app es el permiso).

/** Las vías que se saben cerrar. Cerrada a propósito: lo que no está, se NIEGA. */
export const VIAS = new Set(["atestiguar", "teclear", "señalar"]);

/** La identidad de un hueco, que es como se lo nombra en toda la pantalla (jamás por su número). */
export function claveDeHueco({ entidad, etiqueta, campo } = {}) {
  return `${entidad}|${etiqueta}|${campo}`;
}

/**
 * TODO lo que la pantalla necesita, leído del ledger EN ESTA PETICIÓN (`estadoEstructurado`, lo mismo
 * que imprime `verificar listar --json`), con el valor guardado de cada atestiguable indexado por su
 * IDENTIDAD: una segunda indexación sería la oportunidad de mostrar el valor del campo de al lado.
 */
export function leerEstado({ dbPath, hoy = null } = {}) {
  const m = estadoDelModelo(dbPath);
  const e = estadoEstructurado({ porEntidad: m.porEntidad, todos: m.todos, retiradas: m.retiradas ?? [], hoy: hoy ?? hoyLocal(), montos: true });
  const valores = {};
  for (const h of e.plan.huecos) {
    if (h.via !== "atestiguar") continue;
    const texto = m.valores[h.n];
    if (texto != null) valores[claveDeHueco(h)] = { valor_visible: true, valor: texto };
  }
  return { ...e, montos: true, valores };
}

/**
 * Encuentra el hueco por IDENTIDAD contra el modelo recién leído y cruza la vía que la pantalla
 * creía: el guard de la foto caducada, hecho sin guardar una foto. La vía es opcional al preguntar
 * y obligatoria al escribir (un atestiguable que pasó a teclear sellaría un campo vacío).
 */
export function resolverHueco(lista, peticion) {
  const { entidad, etiqueta, campo, via } = peticion ?? {};
  if (!entidad || !etiqueta || !campo) return { ok: false, motivo: "identidad-incompleta" };
  if (via != null && !VIAS.has(via)) return { ok: false, motivo: "via-desconocida" };
  const h = lista.find((x) => claveDeHueco(x) === claveDeHueco({ entidad, etiqueta, campo }));
  if (!h) return { ok: false, motivo: "hueco-no-esta-abierto" };
  if (via != null && h.via !== via) return { ok: false, motivo: "via-cambio", via_actual: h.via };
  return { ok: true, hueco: h };
}

/** Los PDFs de la carpeta de ESTA cosa: sólo nombres de archivo y la carpeta, jamás un valor. */
function documentosDeHueco({ dbPath, raizEstados, peticion = {} } = {}) {
  const m = estadoDelModelo(dbPath);
  const r = resolverHueco(m.huecos, peticion);
  if (!r.ok) return { ok: false, motivo: r.motivo };
  const h = r.hueco;
  const d = documentosDe(raizEstados, m.filas[`${h.entidad}|${h.etiqueta}`]?.institucion ?? "", h.etiqueta);
  if (!d.ok) return { ok: false, motivo: d.motivo, carpetas: d.carpetas ?? [] };
  return { ok: true, carpeta: d.carpeta, emisor: d.emisor, archivos: d.archivos.map((a) => ({ ruta: a.ruta, nombre: nombreDeArchivo(a.nombre) })) };
}

/**
 * Los renglones de un documento, pedidos al MISMO script que los escribe (`señalar --listar`), con la
 * huella de los bytes de los que salieron. EL ARCHIVO SE CRUZA CONTRA LOS OFRECIDOS: sin ese cruce, un
 * POST a mano sería una lectura arbitraria de archivos regalada por un servidor local.
 */
async function candidatosDeHueco({ dbPath, raizEstados, peticion = {}, ejecutar = correr } = {}) {
  const docs = documentosDeHueco({ dbPath, raizEstados, peticion });
  if (!docs.ok) return docs;
  const archivo = String(peticion.archivo ?? "");
  if (!docs.archivos.some((a) => a.ruta === archivo)) return { ok: false, motivo: "archivo-fuera-de-la-carpeta" };
  const r = await listarCandidatosConHuella({ archivo, campo: peticion.campo, etiqueta: peticion.etiqueta, ejecutar });
  if (!r.ok) return { ok: false, motivo: r.motivo, ocr: r.ocr };
  return { ok: true, ocr: r.ocr, emisor: docs.emisor, huella: r.huella, candidatos: r.candidatos };
}

/** La huella del modelo LEÍDO (con sus valores, sólo en RAM): si el ledger cambia, cambia el token. */
const huellaDelModelo = (m) => sha(estable({ huecos: m.huecos, resumen: m.resumen, filas: m.filas, retiradas: m.retiradas }));

/** Los conteos que el acuse compara: los MISMOS de `resumen` (verificacion.mjs). */
const conteos = (m) => ({ verificados: m.resumen.verificados, total: m.resumen.total, huecos: m.huecos.length });

/** VER: el estado (con valores) y el modelo. Un ledger sin el modelo del hogar se NOMBRA. */
export function ver(rutasDadas, { hoy } = {}) {
  // La raíz de los estados de cuenta: la del receptor, o la de siempre (relativa al árbol).
  const rutas = { ...rutasDadas, estados: rutasDadas.estados ?? RAIZ_ESTADOS };
  try {
    const modelo = estadoDelModelo(rutas.db);
    const estado = leerEstado({ dbPath: rutas.db, hoy });
    return { ok: true, hoy, rutas, estado, modelo };
  } catch (e) {
    return negativa(e?.codigo === "sin-modelo" ? "sin-modelo" : "huecos-ilegible");
  }
}

// ── LA LISTA: lo que la pantalla dibuja, ya decidido ─────────────────────────────────────────────
//
// Cada pregunta la contesta el MISMO juez que la contestaba en «Los Huecos» de su puerto: el filtro
// (`filtrarPorTablero`, con el cajón), el orden (`ordenarPorEdadDeMarca`, `ordenarPorDistanciaAlVerde`),
// la cara del cero (`vacioDeLista`), la marca y el contador de cada hueco (`marcasDeHuecos`,
// `contadoresDeHuecos`), los verificados (`camposVerificados`). Acá sólo se juntan en un objeto con
// IDS: los NOMBRES los pone la vista (`nombres-del-hogar`), que no puede importar a ninguno de estos.

/** Lo que la vista necesita de una marca para decirla: los hechos declarados, sin un valor. */
const marcaVista = (m) => (m ? {
  fuente: m.fuente ?? null, verificado_en: m.verificado_en ?? null, dias_desde: m.dias_desde ?? null,
  caduca_dias: m.caduca_dias ?? null,
  // De dónde salió la marca, con la MISMA frase de la terminal y del plan (`rastroDeOrigen`).
  origen: rastroDeOrigen(m),
} : null);

/**
 * La CARA de cada estado de un dato (glifo y palabra, `SIMBOLO_DE_ESTADO` + `ROTULO_DE_ESTADO`) y de
 * cada panel: el MISMO vocabulario de la terminal y de «Los Huecos» de su puerto. Viaja en el estado
 * porque la vista no puede importar a `verificacion` (§VISTA-2): el color solo no sobrevive al sol.
 */
export const CARA_DE_ESTADO = Object.freeze(Object.fromEntries(ESTADOS_DE_CAMPO.map((e) => [e, Object.freeze({ glifo: SIMBOLO_DE_ESTADO[e], rotulo: ROTULO_DE_ESTADO[e], glosa: GLOSA_DE_ESTADO[e] })])));
export const CARA_DE_PANEL = Object.freeze(Object.fromEntries(Object.keys(ROTULO_DE_CONFIANZA).map((e) => [e, Object.freeze({ glifo: SIMBOLO_DE_CONFIANZA[e], rotulo: ROTULO_DE_CONFIANZA[e], glosa: GLOSA_DE_CONFIANZA[e] })])));

function filaDeHueco(h, { valores, marcas, contadores, filas }) {
  const clave = `${h.entidad}|${h.etiqueta}|${h.campo}`;
  const marca = marcas[clave] ?? null;
  const cont = contadores[clave] ?? {};
  const comp = conAcompanante(h, filas);
  const estado = ESTADOS_DE_CAMPO.includes(h.estado ?? h.motivo) ? (h.estado ?? h.motivo) : "nunca-verificado";
  return {
    entidad: h.entidad, etiqueta: h.etiqueta, campo: h.campo, bandera: banderaDeCampo(h.campo), via: h.via,
    estado, cara: CARA_DE_ESTADO[estado], porque: h.porque ?? "",
    marca: marcaVista(marca), vida: marca ? proporcionDeVida(marca) : null,
    contador: rastroDeContador(cont), agotado: cont?.contador?.motivo === "agotado",
    sin_valor: rastroDeSinValor(h), tableros: tablerosDeHueco(h),
    // El valor guardado VIAJA sólo para confirmarlo (atestiguar): confirmar lo que no se ve no es confirmar.
    valor: h.via === "atestiguar" ? (valores[clave]?.valor ?? null) : null,
    fuentes: (h.fuentes ?? []).map((f) => ({ id: f, verifica: FUENTES_QUE_VERIFICAN.has(f) })),
    acompanante: comp.acompanante
      ? { bandera: comp.acompanante.bandera, pregunta: comp.acompanante.pregunta, registrado: comp.acompanante_registrado === true }
      : null,
  };
}

/** UN dato por verificar, como lo dibuja la vista (el de los pasos de documento, renglón y simulación). */
export function dato(est, h) {
  const e = est.estado;
  const igual = (x) => x.entidad === h.entidad && x.etiqueta === h.etiqueta && x.campo === h.campo;
  const delEstado = (e.plan?.huecos ?? []).find(igual) ?? h;
  return filaDeHueco(delEstado, {
    valores: e.valores ?? {}, marcas: marcasDeHuecos([delEstado], e.entidades ?? []),
    contadores: contadoresDeHuecos([delEstado], e.entidades ?? []), filas: est.modelo.filas,
  });
}

/**
 * LA LISTA, filtrada por un panel (`""` = todos; el cajón `(sin tablero)`). Un panel DESCONOCIDO no
 * cae en silencio a «todos»: se dice (`filtro.desconocido`) y se muestran todos.
 */
export function lista(est, { tablero = TABLERO_TODOS } = {}) {
  const e = est.estado;
  const m = est.modelo;
  const r = e.resumen ?? { total: 0, verificados: 0, huecos: 0 };
  const f = filtrarPorTablero(e.plan?.huecos ?? [], tablero);
  const puesto = f.ok ? f.tablero : TABLERO_TODOS;
  const marcas = marcasDeHuecos(f.huecos, e.entidades ?? []);
  const contadores = contadoresDeHuecos(f.huecos, e.entidades ?? []);
  const ctx = { valores: e.valores ?? {}, marcas, contadores, filas: m.filas };
  const grupos = agruparPorEntidad(ordenarPorEdadDeMarca(f.huecos, marcas))
    .map((g) => ({ entidad: g.entidad, etiqueta: g.etiqueta, huecos: g.huecos.map((h) => filaDeHueco(h, ctx)) }));
  const vacio = f.huecos.length ? null : vacioDeLista({ tablero: puesto, confianza: e.confianza ?? [] });
  const verificadosAqui = camposVerificados(e.entidades ?? [], puesto);
  // LAS DEUDAS, con su alcance: el MISMO conteo del tablero («de N campos de deuda»: tarjetas y
  // préstamos, `confianza_global` de `pagos-modelo`), para que dos pantallas no digan dos
  // denominadores sin decir cuál es cuál (H2 de la auditoría UX).
  const deudas = resumen([...(m.porEntidad.tarjeta ?? []), ...(m.porEntidad.prestamo ?? [])]);
  return {
    filtro: { tablero: puesto, desconocido: f.ok ? null : String(tablero) },
    sin_modelo: Number(r.total) === 0,
    resumen: { verificados: Number(r.verificados ?? 0), total: Number(r.total ?? 0), huecos: Number(r.huecos ?? 0), desglose: desgloseDeResumen(r) },
    deudas: { verificados: deudas.verificados, total: deudas.total },
    aqui: puesto ? { huecos: f.huecos.length, verificados: verificadosAqui.length } : null,
    confianza: ordenarPorDistanciaAlVerde(e.confianza ?? [], estadoDeConfianza).map((c) => ({
      salida: c.salida, estado: estadoDeConfianza(c), cara: CARA_DE_PANEL[estadoDeConfianza(c)],
      n_faltan: Number(c.n_faltan ?? 0), n_evaluados: Number(c.n_evaluados ?? 0), faltan_de: rastroDeFaltantes(c),
    })),
    leyenda: ESTADOS_DE_CAMPO.map((x) => ({ estado: x, ...CARA_DE_ESTADO[x] })),
    cajon: huecosSinTablero(e.plan?.huecos ?? []).length,
    grupos,
    vacio: vacio ? { caso: vacio.caso, alarma: vacio.alarma, sin_datos: vacio.sin_datos, n_faltan: (e.confianza ?? []).find((c) => c.salida === puesto)?.n_faltan ?? null } : null,
    verificados: verificadosAqui.map((v) => ({
      entidad: v.entidad, etiqueta: v.etiqueta, campo: v.campo, bandera: banderaDeCampo(v.campo), cara: CARA_DE_ESTADO.verificado,
      marca: marcaVista(v), contador: rastroDeContador(v), sin_valor: rastroDeSinValor(v),
    })),
    retiradas: (e.retiradas ?? []).map((x) => ({ entidad: x.entidad ?? null, etiqueta: x.etiqueta ?? "", motivo: x.motivo ?? null, retirada_en: x.retirada_en ?? null })),
  };
}

/**
 * Por qué no hay documento que ofrecer, y QUÉ LO DESTRABA (P7 de «Los Huecos»). La carpeta de una
 * tarjeta o una cuenta se completa en su ficha (el dato «Carpeta…» / «Banco»); lo demás se dice en palabras (la carpeta que falta). Un motivo que no está acá se dice por su nombre.
 */
export const GLOSAS_DE_DOCUMENTO = Object.freeze({
  "sin-institucion": "esta cosa no dice de qué banco es, y la carpeta de sus estados de cuenta se busca por ahí",
  "sin-carpeta": "no encuentro la carpeta de estados de cuenta de su banco",
  "varias-candidatas": "hay varias carpetas que podrían ser la suya, y no elijo una en silencio",
  "sin-pdfs": "la carpeta existe y todavía no tiene ningún estado de cuenta",
  "sin-coincidencia-tarjeta": "ninguna carpeta de ese banco coincide con esta tarjeta",
});
const CON_FICHA = new Set(["tarjeta", "cuenta"]);

/** La puerta de un motivo de documento: la ficha (dato `institucion`) o la carpeta que falta; null si no hay. */
export function puertaDeDocumento(motivo, h) {
  if (["sin-institucion", "sin-carpeta", "sin-coincidencia-tarjeta"].includes(motivo) && CON_FICHA.has(h?.entidad)) {
    return { tipo: "ficha", entidad: h.entidad, etiqueta: h.etiqueta, bandera: "institucion" };
  }
  if (motivo === "sin-pdfs" || motivo === "sin-carpeta") return { tipo: "carpeta" };
  return null;
}

/** Los errores de un plan rechazado (`motivo:n`), cada uno con su glosa; el número no le sirve a una persona. */
export function erroresDeCierre(errores = []) {
  return errores.map((x) => {
    const motivo = String(x).split(":")[0];
    return { motivo, glosa: glosaDeMotivoDeCierre(motivo) };
  });
}

/** El hueco que el pedido nombra, contra el modelo recién leído (con su acompañante resuelto). */
export function hueco(est, pedido = {}) {
  const r = resolverHueco(est.modelo.huecos, pedido);
  if (!r.ok) return negativa(r.motivo, r.via_actual ? { via_actual: r.via_actual } : {});
  return { ok: true, hueco: conAcompanante(r.hueco, est.modelo.filas) };
}

/** DOCUMENTOS: dónde puede estar el dato. Que no haya ninguno NO es un error: es un hecho del árbol. */
export function documentos(est, pedido = {}) {
  const h = hueco(est, pedido);
  if (!h.ok) return h;
  const d = documentosDeHueco({ dbPath: est.rutas.db, raizEstados: est.rutas.estados, peticion: pedido });
  return {
    ok: true, hueco: h.hueco,
    archivos: d.archivos ?? [], carpeta: d.carpeta ?? null, emisor: d.emisor ?? "", motivo: d.ok ? null : d.motivo,
  };
}

/**
 * CANDIDATOS: los renglones de ESE documento, con la huella de sus bytes. `sin-candidatos` no es un
 * error (el documento no trae algo con la forma del dato): sale como lista vacía, dicha.
 */
export async function candidatos(est, pedido = {}, ejecutar = correr) {
  const h = hueco(est, pedido);
  if (!h.ok) return h;
  const c = await candidatosDeHueco({ dbPath: est.rutas.db, raizEstados: est.rutas.estados, peticion: pedido, ejecutar });
  if (!c.ok && c.motivo !== "sin-candidatos") {
    return c.motivo === "archivo-fuera-de-la-carpeta" || c.motivo === "documento-cambio" || c.motivo === "documento-ilegible"
      ? negativa(c.motivo)
      : negativa("documento-sin-lectura", { detalle: c.motivo });
  }
  return {
    ok: true, hueco: h.hueco, archivo: String(pedido.archivo ?? ""), nombre_archivo: nombreDeArchivo(pedido.archivo), huella: c.huella ?? "", ocr: c.ocr === true,
    emisor: c.emisor ?? "", candidatos: c.ok ? c.candidatos : [],
  };
}

/**
 * SIMULAR un cierre. `pedido` = {entidad, etiqueta, campo, via, fuente?, valor?, acompanante?,
 * senalado?} — `senalado` = {archivo, indice, emisor, huella, ocr, dudoso, acepto}. La vía es
 * OBLIGATORIA: quien va a escribir tiene que haber visto la misma partición que el modelo dice hoy.
 */
export function simular(est, pedido = {}) {
  if (!pedido.via) return negativa("identidad-incompleta");
  const h = hueco(est, pedido);
  if (!h.ok) return h;
  const m = est.modelo;
  const n = h.hueco.n;
  // El cuerpo es el que armaría el formulario de la página hermana, con el número que el modelo
  // dice AHORA: `planDeCierre` es el único juez (fuente obligatoria y de la tabla de ESE campo,
  // `planAtestiguar`, valor negativo, acompañante, lectura dudosa, campo→bandera).
  const cuerpo = { [control(n, "confirmo")]: "1" };
  if (pedido.fuente != null) cuerpo[control(n, "fuente")] = String(pedido.fuente);
  if (pedido.valor != null) cuerpo[control(n, "valor")] = String(pedido.valor);
  if (pedido.acompanante != null) cuerpo[control(n, "acompanante")] = String(pedido.acompanante);
  const senalados = {};
  const s = pedido.senalado ?? null;
  if (h.hueco.via === "señalar") {
    if (!s || !s.archivo || s.indice == null || !Number.isInteger(Number(s.indice))) return negativa("senalar-sin-documento");
    senalados[n] = {
      archivo: String(s.archivo), indice: Number(s.indice), emisor: String(s.emisor ?? ""),
      ocr: s.ocr === true, dudoso: s.dudoso === true, acepto: s.acepto === true,
    };
  }
  const plan = planDeCierre({
    cuerpo, huecos: m.huecos, senalados, filas: m.filas,
    opts: { db: est.rutas.db, store: est.rutas.store ?? null, perfiles: est.rutas.perfiles ?? null, fecha: est.hoy },
  });
  if (!plan.ok) return negativa("cierre-rechazado", { errores: plan.errores });
  // LA HUELLA SE VUELVE A MEDIR DESPUÉS DEL PLAN, a propósito: a un CAT sin supuesto se le dice ESO,
  // no que falta un hash. Sin huella no se escribe: la ausencia es el default inseguro.
  let huella = null;
  if (h.hueco.via === "señalar") {
    if (!s.huella) return negativa("senalar-sin-huella");
    const hoyDelDoc = huellaDeArchivo(s.archivo);
    if (!hoyDelDoc.ok) return negativa("documento-ilegible");
    if (hoyDelDoc.huella !== s.huella) return negativa("documento-cambio");
    huella = s.huella;
  }
  const paso = plan.pasos[0];
  const antes = conteos(m);
  // LO QUE QUEDARÍA, dicho del plan y no adivinado: un papel que VERIFICA cierra el hueco (si el
  // carril lo acepta: el acuse lo mide de verdad); `declarado` lo registra y lo deja abierto.
  const despues = paso.verifica
    ? { verificados: antes.verificados + 1, total: antes.total, huecos: antes.huecos - 1 }
    : antes;
  const firma = { accion: "huecos.cerrar", pasos: plan.pasos, modelo: huellaDelModelo(m), documento: huella };
  return {
    ok: true, accion: "cerrar", hueco: h.hueco, plan, rutas: est.rutas,
    paso: { tipo: paso.tipo, fuente: paso.fuente, verifica: paso.verifica === true },
    antes, despues, token: sha(estable(firma)),
  };
}

/**
 * APLICAR: con el token de lo simulado (el capitán vio ESE plan) y por el carril de siempre. No
 * decide: compara y entrega. Un paso que el CLI rechaza no es un 500: es el juez de siempre.
 */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const antes = plan.antes;
  const r = await ejecutarCierre(plan.plan, ejecutar);
  // EL DESPUÉS SE MIDE RELEYENDO EL LEDGER: afirmar que un hueco se cerró porque el CLI salió con 0
  // es creerle al instrumento en vez de mirar el resultado.
  let despues = null;
  let sigueAbierto = null;
  try {
    const m = estadoDelModelo(plan.rutas.db);
    despues = conteos(m);
    const h = plan.hueco;
    sigueAbierto = m.huecos.some((x) => x.entidad === h.entidad && x.etiqueta === h.etiqueta && x.campo === h.campo);
  } catch { /* se escribió y no se pudo releer: el acuse lo dice (`despues: null`) */ }
  return {
    ok: r.fallidos.length === 0, escritos: r.escritos.length, fallidos: r.fallidos.length,
    antes, despues, sigue_abierto: sigueAbierto,
    ...(r.fallidos.length ? { motivo: "cierre-fallido" } : {}),
  };
}

export const huecos = Object.freeze({ ver, lista, dato, hueco, documentos, candidatos, simular, aplicar });
