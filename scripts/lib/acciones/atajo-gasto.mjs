// El acto del atajo «Gasto» (FIC-65): recibe un lote de líneas con id y contesta por línea. No lee ni
// decide nada propio: el lector es `linea-de-gasto.mjs` y escribir es SÓLO `acciones/anotar.mjs`.
//
// IDEMPOTENTE POR ID. El atajo guarda cada línea en el iPhone y la reenvía hasta que finco contesta,
// así que el mismo id llega más de una vez (la respuesta se perdió en la red, la Mac estaba dormida).
// Un id ya contestado devuelve SU respuesta sin escribir. Un id con otro texto se niega: es otra línea
// que reusa el id, y adivinar cuál vale duplicaría o perdería un gasto.
//
// EL HUECO ENTRE ESCRIBIR Y RECORDAR: antes de leer una línea se deja el id «en curso», y se cierra
// con su respuesta. Si el proceso cae en medio, el id queda en curso: el reenvío ya no sabe si se anotó,
// así que NO lo vuelve a anotar; lo manda a «Por revisar» como `posible-duplicado` y una persona decide.
import { createHash } from "node:crypto";
import { anotar as actoAnotar, parcialDePedido } from "./anotar.mjs";
import { leerLinea } from "../linea-de-gasto.mjs";
import { conLlave, emparejarAtajo, abrirEmparejamientoAtajo } from "../atajo-disco.mjs";
import { sortearCodigo } from "../pagos-app.mjs";
import { RUTAS_APARATOS } from "../app-local/contrato-aparatos.mjs";
import { VENTANA_SEGUNDOS } from "../sesiones-telefono.mjs";

export const MAX_LINEAS_POR_LOTE = 50;
export const MAX_TEXTO = 300;
/** Cuánto puede esperar una línea en el iPhone con su fecha de captura: pasado esto el día dictado ya no es de fiar. */
export const MAX_DIAS_DE_ESPERA = 7;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_ID = /^[A-Za-z0-9-]{8,64}$/;
const RE_CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/;

/** El vocabulario CERRADO de lo que el atajo niega por su cuenta (lo del lector viene de `MOTIVOS_DE_LINEA`). */
export const MOTIVOS_DE_ATAJO = Object.freeze({
  "lote-invalido": "El envío no trae una lista de líneas entre 1 y 50.",
  "id-invalido": "La línea no trae un id válido (8 a 64 letras, números o guiones).",
  "texto-invalido": "La línea no trae texto, o es demasiado larga.",
  "varias-lineas": "El texto trae saltos de línea: manda un renglón por línea, cada uno con su id.",
  "id-reusado": "Ese id ya se usó con otro texto. Se conserva lo que ya se contestó.",
});

const shaDe = (t) => createHash("sha256").update(t).digest("hex");
const negada = (id, motivo) => ({ id, estado: "negada", motivo });
/** Reintentable: el atajo CONSERVA la línea en el iPhone (a diferencia de `negada`, que la quita). */
const pendiente = (id, motivo) => ({ id, estado: "pendiente", motivo });
/** Motivos con que `anotar.lineas` se niega ANTES de tocar nada; cualquier otro puede venir de después de escribir. */
const NEGATIVAS_ANTES_DE_ESCRIBIR = new Set(["apodos-ilegibles", "linea-vacia", "simulacion-caducada", "plan-invalido", "falta-segundo-si", "escritura-en-curso"]);

/** Una línea del atajo es UNA línea: el lector parte un texto por renglón y daría varios gastos con un solo id. */
function textoDe(v) {
  if (typeof v !== "string") return { motivo: "texto-invalido" };
  const t = v.trim();
  if (/[\r\n]/.test(t)) return { motivo: "varias-lineas" };
  return t && t.length <= MAX_TEXTO && !RE_CONTROL.test(t) ? { texto: t } : { motivo: "texto-invalido" };
}

/**
 * El «hoy» de una línea es el día en que se dictó, no el en que llegó: una línea que esperó sin red conserva su fecha
 * («ayer» sigue siendo el día anterior al dictado). Una fecha mal formada o futura (reloj del iPhone adelantado) se ignora.
 * @returns {{hoy:string} | {viejo:true, capturada:string}}
 */
function hoyDeLinea(capturada, hoy) {
  if (typeof capturada !== "string" || !RE_FECHA.test(capturada) || capturada >= hoy) return { hoy };
  const dias = Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${capturada}T00:00:00Z`)) / 86400000);
  return Number.isNaN(dias) ? { hoy } : dias > MAX_DIAS_DE_ESPERA ? { viejo: true, capturada } : { hoy: capturada };
}

/** Lo que se lee de la línea con SU día como «hoy», para que «Completar» proponga ese día y no el de hoy. */
function leidoEnSuDia(rutas, texto, capturada) {
  const est = actoAnotar.ver(rutas, { hoy: capturada });
  if (!est.ok || est.apodos === null) return { fecha: capturada };
  const l = leerLinea(texto, { hoy: capturada, medios: est.medios, categorias: est.categorias, apodos: est.apodos });
  return l.ok ? parcialDePedido(l.pedido) : l.parcial;
}

/**
 * @param lineas  lo que llegó: `[{id, texto}]`
 * @param almacen `{leer(), escribir(v)}` de lo ya contestado (`atajo-disco.mjs`)
 * @returns {{ok:true, resultados:object[]} | {ok:false, motivo:string}} cada resultado:
 *   `{id, estado: "anotada", anotacion, evento}` · `{id, estado: "por-revisar", motivos}` · `{id, estado: "negada", motivo}`
 *   · `{id, estado: "pendiente", motivo}` (reintentable: el atajo la conserva)
 */
export function recibirLote({ rutas, almacen, lineas, hoy, quien, via }) {
  if (!Array.isArray(lineas) || lineas.length < 1 || lineas.length > MAX_LINEAS_POR_LOTE) return { ok: false, motivo: "lote-invalido" };
  const resultados = [];
  const recordar = (id, huella, respuesta) => {
    const vigente = almacen.leer();
    almacen.escribir({ formato: 1, ids: { ...vigente.ids, [id]: { sha: huella, en: new Date().toISOString(), respuesta } } });
  };
  for (const entrada of lineas) {
    const id = typeof entrada?.id === "string" && RE_ID.test(entrada.id) ? entrada.id : null;
    const t = textoDe(entrada?.texto);
    if (id === null) { resultados.push(negada(null, "id-invalido")); continue; }
    if (t.motivo) { resultados.push(negada(id, t.motivo)); continue; }
    const { texto } = t;
    const huella = shaDe(texto);
    const registro = almacen.leer();
    const previo = Object.hasOwn(registro.ids, id) ? registro.ids[id] : null;
    if (previo && previo.sha !== huella) { resultados.push(negada(id, "id-reusado")); continue; }
    if (previo?.respuesta) { resultados.push(previo.respuesta); continue; }
    const fecha = hoyDeLinea(entrada.capturada, hoy);
    // Lo que no se puede fechar con confianza, o que ya pudo escribirse, lo decide una persona en «Por revisar».
    const porRevisar = (motivos, parcial = {}) => {
      const g = actoAnotar.guardarPorRevisar(rutas, [{ texto, motivos, parcial }], { quien, via });
      return g.ok ? { respuesta: { id, estado: "por-revisar", motivos } } : { fallo: g.motivo };
    };
    let r;
    let conMarca = false;
    try {
      if (previo) r = porRevisar(["posible-duplicado"]);
      else if (fecha.viejo) r = porRevisar(["espero-en-el-iphone"], leidoEnSuDia(rutas, texto, fecha.capturada));
      else {
        almacen.escribir({ formato: 1, ids: { ...registro.ids, [id]: { sha: huella, en: new Date().toISOString(), respuesta: null } } });
        conMarca = true;
        const l = actoAnotar.lineas(rutas, texto, { hoy: fecha.hoy, modo: "directo", quien, via });
        if (l.ok) {
          const [una] = l.resultados;
          r = { respuesta: una.estado === "anotada" ? { id, estado: "anotada", anotacion: una.anotacion, evento: una.evento.id }
            : { id, estado: "por-revisar", motivos: una.motivos } };
        } else r = { fallo: l.motivo };
      }
    } catch (e) {
      r = { fallo: e?.codigo ?? "escritura-fallida" };
    }
    if (r.fallo) {
      // Una línea que no se pudo guardar se contesta `pendiente`: el atajo la conserva y la reenvía. La marca «en curso» sólo
      // se quita si nada pudo escribirse; si pudo, queda y el reenvío manda la línea a «Por revisar» en vez de duplicarla.
      if (conMarca && NEGATIVAS_ANTES_DE_ESCRIBIR.has(r.fallo)) {
        const { [id]: _ocupado, ...resto } = almacen.leer().ids;
        almacen.escribir({ formato: 1, ids: resto });
      }
      resultados.push(pendiente(id, r.fallo));
      continue;
    }
    recordar(id, huella, r.respuesta);
    resultados.push(r.respuesta);
  }
  return { ok: true, resultados };
}

/**
 * Juzga la llave y recibe el lote bajo el candado de la persona. `atajo` es lo que arma el receptor
 * (`{dir, persona, ip, quienEs, ahora, llave}`). Sin llave válida no se lee ni se escribe nada.
 * @returns {{ok:false, motivo:string} | {ok:true, resultados:object[]}}
 */
export function enviar({ atajo, rutas, lineas, hoy, via = "hogar" }) {
  const j = conLlave(atajo, ({ id, almacen }) => recibirLote({ rutas, almacen, lineas, hoy, quien: `${atajo.persona}:d-${id}`, via }));
  return j.ok ? j.resultado : { ok: false, motivo: j.motivo, llave: false };
}

/** Los motivos con que el atajo oye un emparejamiento fallido: los del juez de sesión, sin reflejar nada del cuerpo. */
const MOTIVOS_DE_EMPAREJAR = new Set(["sin-ventana", "codigo-incorrecto", "ventana-cerrada", "nodo-desconocido", "otro-nodo"]);

/** El atajo teclea el código del QR: se gasta y sale la llave, que viaja UNA vez. */
export function canjear({ atajo, codigo }) {
  const r = emparejarAtajo({ dir: atajo.dir, persona: atajo.persona, codigo, ip: atajo.ip, quienEs: atajo.quienEs, ahora: atajo.ahora });
  return r.ok ? r : { ok: false, motivo: MOTIVOS_DE_EMPAREJAR.has(r.motivo) ? r.motivo : "ventana-no-abierta" };
}

/**
 * «Conectar el atajo “Gasto”» desde finco abierto en el iPhone de una persona que escribe (la sesión del navegador ya
 * pasó el juez del receptor). Abre la ventana del atajo atada al nodo de ESA sesión (`nodo.nodo_id`); el enlace corre
 * «Gasto emparejar» con el enlace de emparejar como entrada de texto.
 * @param nodo `{dir, persona, nodo_id, ahora}`; `puerta` la dirección de la puerta (`http://<mac>:8094`)
 * @returns {{ok:true, enlace:string, vence:string} | {ok:false, motivo:string}}
 */
export function conectar({ nodo, puerta }) {
  const codigo = sortearCodigo();
  try { abrirEmparejamientoAtajo(nodo.dir, nodo.persona, codigo, nodo.ahora, nodo.nodo_id); } catch (e) {
    return { ok: false, motivo: e.motivo === "persona-en-lectura" ? e.motivo : "ventana-no-abierta" };
  }
  const emparejar = `${puerta}${RUTAS_APARATOS.atajoEmparejar}?codigo=${codigo.toLowerCase()}`;
  return { ok: true, enlace: `shortcuts://run-shortcut?name=Gasto%20emparejar&input=text&text=${encodeURIComponent(emparejar)}`,
    vence: new Date(nodo.ahora.getTime() + VENTANA_SEGUNDOS * 1000).toISOString() };
}

export const atajoGasto = Object.freeze({ enviar, canjear, conectar });
