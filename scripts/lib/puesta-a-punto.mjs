// I2: la PUESTA A PUNTO ordena y filtra la MISMA lista de I1 (`pendientes-datos.mjs`). PURO: no
// juzga un pendiente, no escribe, no guarda otro saldo. Sólo decide tres cosas de VISTA:
//   · el ORDEN (`ETAPAS`): lo que impide usar un dato hoy → documento recibido sin incorporar →
//     dato necesario → documento por bajar → actualidad;
//   · el FILTRO por titular (`filtroDePersona`): una vista, jamás una identidad ni un permiso;
//   · la VÍA de cada pendiente (`viaDePendiente`): el acto que YA existe detrás (ficha, bandeja,
//     documentos en la terminal). Ninguna vía nueva;
//   · la TAREA (`agruparPorTarea`): una fila por clase + vía, con su conteo (recibo 0399).
// PP1: la clasificación se observa aparte; no es una tarea de esta lista.
import { normalizarEtiqueta } from "./identidad-entidad.mjs";

/** El orden de la lista, de lo que más estorba hoy a lo opcional. Vocabulario CERRADO. */
export const ETAPAS = Object.freeze(["bloquea", "documento-recibido", "dato-necesario", "por-descargar", "actualidad"]);
/** Los filtros que no son una persona. `todo` es el de entrada: el login no es un titular (I0). */
export const FILTROS_FIJOS = Object.freeze(["todo", "los-dos", "por-asignar"]);
export const VIAS = Object.freeze(["ficha", "alta", "bandeja", "portal", "documentos", "huecos", "saldo", "anotar", "perfil"]);
export const ENTIDADES_CON_FICHA = Object.freeze(["tarjeta", "prestamo", "cuenta"]);
const RE_CLAVE = /^p-[a-f0-9]{64}$/;
export const esClaveDePendiente = (k) => typeof k === "string" && RE_CLAVE.test(k);

/** La etapa de un pendiente. `requeridas`: las claves que el tablero pide para dibujar hoy. */
export function etapaDePendiente(p, requeridas = new Set()) {
  if (requeridas.has(p.clave)) return "bloquea";
  if (p.clase === "estado") return ["falta-descargar", "nunca-documentada"].includes(p.motivo) ? "por-descargar" : "documento-recibido";
  if (p.clase === "documento") return p.causa === "documento-sin-leer" ? "documento-recibido" : "actualidad";
  if (p.clase === "titular" || p.clase === "vinculo") return "dato-necesario";
  // I5: una diferencia entre tu respuesta y un documento cierra la confianza del dato: se elige ya.
  if (p.clase === "dato") return p.motivo === "campo-vacio" || p.causa === "diferencia-de-fuentes" || p.causa === "objeto-faltante" ? "dato-necesario" : "actualidad";
  return "actualidad";
}

/** El acto que ya existe para un pendiente. La ficha sólo abre entidades con ficha. */
export function viaDePendiente(p) {
  if (p.causa === 'compra-por-confirmar') return { via: 'anotar' };
  if (p.causa === 'saldo-hoy-en-espera') return { via: 'saldo' };
  // P8 (recibo 0426): un ingreso que no existe no tiene ficha ni hueco que confirmar: se da de alta en
  // la Mac, en la terminal (`ops/perfil.sh ingreso`), la puerta que ya existe.
  if (p.causa === "objeto-faltante") return { via: "perfil" };
  const conFicha = ENTIDADES_CON_FICHA.includes(p.objeto.entidad);
  if (p.clase === "dato") return conFicha ? { via: "ficha", campo: p.alcance } : { via: "huecos" };
  if (p.clase === "titular") return conFicha ? { via: "ficha", campo: "titular" } : { via: "alta" };
  if (p.clase === "vinculo") return conFicha ? { via: "ficha", campo: "institucion" } : { via: "alta" };
  // Una cuenta sin ningún estado no tiene nada en la bandeja que incorporar: su primer estado se baja
  // del portal (tarjeta, cuenta) o, en un préstamo sin lector, se registra su documento (recibo 0421).
  if (p.clase === "estado" && p.motivo === "nunca-documentada") return { via: p.objeto.entidad === "prestamo" ? "documentos" : "portal" };
  if (p.clase === "estado") return { via: p.motivo === "falta-descargar" ? "portal" : "bandeja" };
  if (p.clase === "documento") return { via: "documentos" };
  throw new Error("clase-de-pendiente-desconocida");
}

/**
 * Las tareas de una lista de pendientes ya con `clase`, `via` y `etapa` (en el orden de la lista):
 * una por `tarea` (`tareaDePendiente`: `clase|via`, y la diferencia entre fuentes de I5 aparte,
 * porque se ELIGE, no se completa), en el orden de su primer pendiente. `n` cuenta pendientes; `cosas`, las
 * distintas entidad+etiqueta; `bloquean`, los que el tablero necesita hoy; `primera` es el acto;
 * `por_cosa`, el mismo desglose por entidad+etiqueta (una tarea de ficha abre UNA ficha por botón).
 * Agrupa, no juzga: Σ n = la lista, y ninguna clave se pierde ni se duplica.
 */
export const tareaDePendiente = (t) => (t.causa === "diferencia-de-fuentes" ? `diferencia|${t.via}` : `${t.clase}|${t.via}`);
export function agruparPorTarea(lista) {
  const tareas = new Map();
  for (const t of lista) {
    const k = tareaDePendiente(t);
    const cosa = `${t.entidad ?? t.objeto?.entidad}|${normalizarEtiqueta(t.etiqueta ?? t.objeto?.etiqueta ?? "")}`;
    if (!tareas.has(k)) tareas.set(k, { tarea: k, clase: t.clase, via: t.via, n: 0, bloquean: 0, cosas: new Map(), primera: t });
    const g = tareas.get(k);
    g.n++;
    if (t.etapa === "bloquea") g.bloquean++;
    if (!g.cosas.has(cosa)) g.cosas.set(cosa, { n: 0, primera: t, periodos: [] });
    g.cosas.get(cosa).n++;
    if (t.clase === "estado" && /^\d{4}-(0[1-9]|1[0-2])$/.test(t.alcance)) g.cosas.get(cosa).periodos.push(t.alcance);
  }
  return [...tareas.values()].map((g) => ({ ...g, cosas: g.cosas.size, por_cosa: [...g.cosas.values()] }));
}

/**
 * The statements the tasks ask for, as «Tus tarjetas» splits them into cards: per account whose statement is fetched from its
 * portal, its missing months newest first (none: it has no statement yet, and its card asks for the first one); and how many
 * statements the other ways still wait for (a received file to load, a loan's document), which «Tus tarjetas» draws as one card
 * per way with that count. `tareas` is `agruparPorTarea`'s output; `null` (the coverage could not be read) stays `null`, never an
 * empty list.
 * @returns {{porBajar: {entidad: string, etiqueta: string, meses: string[]}[], porIncorporar: number}|null}
 */
export function estadosPorTraer(tareas) {
  if (!Array.isArray(tareas)) return null;
  const porBajar = [];
  let porIncorporar = 0;
  for (const tarea of tareas) {
    if (tarea.clase !== "estado") continue;
    if (tarea.via !== "portal") { porIncorporar += tarea.n; continue; }
    for (const cosa of tarea.por_cosa ?? []) {
      const { entidad, etiqueta } = cosa.primera ?? {};
      if (typeof etiqueta !== "string" || !etiqueta) continue;
      porBajar.push({ entidad, etiqueta, meses: [...new Set(cosa.periodos ?? [])].sort().reverse() });
    }
  }
  return { porBajar, porIncorporar };
}

/**
 * El filtro de la URL, fail-closed: lo que no es una opción cae en `todo` y se DICE (`valido:false`).
 * Una persona viaja como `persona-N` (su lugar en la lista del libro), JAMÁS por su nombre: un
 * nombre en una URL queda en el historial (la identidad va en el cuerpo, §REG-1).
 */
export const tokenDePersona = (i) => `persona-${i + 1}`;
export function filtroDePersona(valor, participantes = []) {
  const pedido = typeof valor === "string" && valor !== "" ? valor : null;
  if (pedido === null) return { valor: "todo", persona: null, valido: true };
  if (FILTROS_FIJOS.includes(pedido)) return { valor: pedido, persona: null, valido: true };
  const i = participantes.findIndex((_, j) => tokenDePersona(j) === pedido);
  return i >= 0 ? { valor: pedido, persona: participantes[i], valido: true } : { valor: "todo", persona: null, valido: false };
}

/**
 * LA PUERTA PROPIA (recibo 0396): el token de la persona del libro cuyo nombre ES el de quien eligió
 * en la Mac, por la identidad de siempre (`normalizarEtiqueta`). Exacta y única, o `null`: lo parcial
 * no se adivina, y sin coincidencia la lista abre en «todo» como siempre.
 */
export function puertaDePersona(nombre, participantes = []) {
  const clave = normalizarEtiqueta(nombre);
  const i = clave ? participantes.map(normalizarEtiqueta).flatMap((n, j) => (n === clave ? [j] : [])) : [];
  return i.length === 1 ? tokenDePersona(i[0]) : null;
}

/**
 * El titular para FILTRAR. Gasto fijo, ingreso, seguro… no tienen «¿de quién es?»: si I1 no los ató
 * a una persona son DEL HOGAR (sólo en «todo»), no «por asignar». Una carpeta sin cosa sí es por asignar.
 */
export function titularParaFiltrar(p) {
  if (p.titular?.estado !== "por-asignar" || ENTIDADES_CON_FICHA.includes(p.objeto.entidad) || p.objeto.entidad === "documental") return p.titular;
  return { estado: "hogar", persona: null };
}

/** `filtro` = {valor, persona}: el de `filtroDePersona`. */
export const coincideTitular = (titular, { valor, persona }) => valor === "todo"
  || (valor === "los-dos" ? titular.estado === "compartida"
    : valor === "por-asignar" ? titular.estado === "por-asignar"
      : titular.estado === "persona" && titular.persona === persona);

/**
 * La puesta a punto. `pendientes`: el resultado de `componerPendientesDatos`; `nombres`: la etiqueta
 * VISIBLE de cada objeto (`entidad|etiqueta normalizada` → texto), para que la ficha reciba su nombre
 * exacto; `requeridas`: claves que bloquean el tablero; `foco`: la clave a la que se vuelve.
 */
export function componerPuestaAPunto(pendientes, { participantes = [], requeridas = new Set(), nombres = new Map(), filtro = { valor: "todo", persona: null }, foco = null } = {}) {
  const ordenEtapa = (p) => ETAPAS.indexOf(etapaDePendiente(p, requeridas));
  const llaveObjeto = (o) => `${o.entidad}|${normalizarEtiqueta(o.etiqueta)}`;
  const nombreDe = (o) => nombres.get(llaveObjeto(o)) ?? o.etiqueta;
  const tarea = (p) => ({
    clave: p.clave, clase: p.clase, causa: p.causa, motivo: p.motivo, alcance: p.alcance,
    entidad: p.objeto.entidad, etiqueta: nombreDe(p.objeto), titular: titularParaFiltrar(p),
    etapa: etapaDePendiente(p, requeridas), ...viaDePendiente(p),
  });
  const ordenadas = [...pendientes.lista].sort((a, b) => ordenEtapa(a) - ordenEtapa(b)
    || nombreDe(a.objeto).localeCompare(nombreDe(b.objeto)) || String(a.alcance).localeCompare(String(b.alcance)) || a.clave.localeCompare(b.clave));
  const cuantas = (f) => ordenadas.filter((p) => coincideTitular(titularParaFiltrar(p), f)).length;
  const opciones = [
    { valor: "todo", texto: null, n: ordenadas.length },
    ...participantes.map((nombre, i) => ({ valor: tokenDePersona(i), texto: nombre, n: cuantas({ valor: tokenDePersona(i), persona: nombre }) })),
    ...["los-dos", "por-asignar"].map((valor) => ({ valor, texto: null, n: cuantas({ valor, persona: null }) })),
  ];
  const filtradas = ordenadas.filter((p) => coincideTitular(titularParaFiltrar(p), filtro)).map(tarea);
  const enfocada = esClaveDePendiente(foco) ? ordenadas.find((p) => p.clave === foco) : null;
  return {
    estado: pendientes.estado, desconocidas: pendientes.desconocidas, filtro: filtro.valor, persona: filtro.persona, opciones,
    n: filtradas.length, total: pendientes.n,
    siguiente: filtradas[0] ?? null,
    // Una fila por TAREA: su primer pendiente es su acción; los demás se cuentan con su nombre.
    tareas: agruparPorTarea(filtradas),
    // Volver al MISMO pendiente: sigue (con su acción) o ya no está en la lista. Se vuelve desde la
    // FICHA (dato, titular, vínculo), y esos nacen del registro y la verificación: si esas dos fuentes
    // se leyeron, su ausencia DECIDE; si no, no se afirma «resuelto».
    foco: esClaveDePendiente(foco) ? { clave: foco, sigue: enfocada ? tarea(enfocada) : null,
      decidible: !pendientes.desconocidas.includes("registro") && !pendientes.desconocidas.includes("verificacion") } : null,
  };
}
