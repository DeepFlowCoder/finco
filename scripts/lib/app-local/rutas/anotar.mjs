import { RUTAS } from "../contrato.mjs";
import { nombres } from "../../acciones/nombres.mjs";
import { nombreDeCategoria } from "../pantallas/marco.mjs";
import { anotar as actoAnotar, ESTADOS_DE_ANOTACION, GLOSAS_ANOTAR, MOTIVOS_DE_LINEA, pedidoDeAnotacion, pedidoDeLinea } from "../../acciones/anotar.mjs";
import { confirmarGastos, paresDeRevision } from "../../acciones/confirmar-gastos.mjs";
import { limites as actoLimites } from "../../acciones/limites.mjs";
import { atajoGasto } from "../../acciones/atajo-gasto.mjs";
import { base, dibujar, glosa, rechazo } from "./comun.mjs";
import { manejarActividad } from "./actividad.mjs";

// I8: anotar un gasto provisional. Abrir y «Corregir» sólo leen; revisar no escribe; guardar compara el token.
const autorVisible = (autor, personas) => nombres.de(autor.split(":")[0], personas) ?? "autor no documentado";
const GRUPOS_DE_ANOTACION = Object.freeze([["Cuentan", ["cuenta"]], ["Se conservan sin sumarse", ["cubierta-por-estado", "cubierta-por-actividad", "fuera-de-ventana", "sin-carpeta"]],
  ["Coinciden con el banco", ["confirmada"]], ["Por revisar", ["en-revision", "no-encontrada"]],
  ["En efectivo", ["efectivo"]], ["En otra moneda", ["otra-moneda"]]]);
const nombreDeMedio = (a) => (a.medio === "efectivo" ? "Efectivo" : `${a.medio === "tarjeta" ? "Tarjeta" : "Cuenta"} · ${a.etiqueta}`);
export const vistaDeAnotacion = (a, estado = a.estado, personas = []) => ({ ...a, estado, glosa_estado: ESTADOS_DE_ANOTACION[estado], nombre_medio: nombreDeMedio(a),
  nombre_categoria: a.categoria ? nombreDeCategoria(a.categoria) : "Sin categoría",
  autor: a.autor ? autorVisible(a.autor, personas) : "ti" });

/** Lo que la franja «Por revisar» dice de una línea: qué falta, en las glosas cerradas del lector. */
const vistaDeLinea = (l, hoy, personas) => ({ id: l.id, texto: l.texto, autor: autorVisible(l.autor, personas),
  falta: l.motivos.length ? l.motivos.map((m) => MOTIVOS_DE_LINEA[m]) : ["Se leyó completa; revísala antes de guardar."], pedido: pedidoDeLinea(l, hoy) });

/** El estado de la pantalla «Anota un gasto»; también lo arma «Escríbelo en una línea» (`anotar-linea.mjs`). */
export function estadoDeAnotar(e, { hoy, pedido, via, personas = [] }, extra = {}, resultado = null) {
  // El botón de conectar el atajo sólo existe donde el servidor puede abrir la ventana (la puerta del hogar, no la app de la Mac)
  // y lo llevan TODAS las vistas de «Anota un gasto», no sólo las de este archivo.
  return base("anotar", { hoy, pedido, ...(via === "hogar" ? { conectarAtajo: { ofrecer: true } } : {}), anotar: {
    medios: [...e.medios.map((m) => ({ valor: `${m.entidad}|${m.etiqueta}`, nombre: nombreDeMedio({ medio: m.entidad, etiqueta: m.etiqueta }) })), { valor: "efectivo", nombre: "Efectivo" }],
    categorias: e.categorias, vigentes: [...e.vigentes].reverse().map((a) => vistaDeAnotacion(a, undefined, personas)),
    estados: GRUPOS_DE_ANOTACION.map(([nombre, claves]) => ({ nombre, n: e.vigentes.filter((a) => claves.includes(a.estado)).length })),
    casados: paresDeRevision(e), por_revisar: [...e.porRevisar].reverse().map((l) => vistaDeLinea(l, hoy, personas)),
    resultado }, ...extra });
}
const GLOSAS_DE_CONECTAR = Object.freeze({
  "solo-desde-el-iphone": "Esto se hace desde finco abierto en el iPhone que va a usar el atajo. En la Mac, usa «Aparatos».",
  "persona-en-lectura": "Estás en modo lectura: el atajo anota gastos y eso lo hace quien escribe.",
  "ventana-no-abierta": "No se pudo abrir el emparejamiento. Toca «Conectar el atajo «Gasto»» otra vez.",
});

/** Abre la ventana del atajo para el iPhone de esta sesión y pone en la página el enlace que corre «Gasto emparejar». */
function conectarAtajo(e, estado, ctx) {
  const r = ctx.nodo ? atajoGasto.conectar({ nodo: ctx.nodo, puerta: ctx.puerta }) : { ok: false, motivo: "solo-desde-el-iphone" };
  if (!r.ok) return dibujar(estado(e, { huecos: [{ clase: "respuesta-invalida", glosa: GLOSAS_DE_CONECTAR[r.motivo] ?? GLOSAS_DE_CONECTAR["ventana-no-abierta"] }] }), r.motivo === "persona-en-lectura" ? 403 : 409);
  return dibujar(estado(e, { conectarAtajo: { enlace: r.enlace, vence: r.vence } }));
}

function manejarAnotar(_ins, { metodo, ruta, consulta, cuerpo, ctx, hoy }) {
  if (metodo === "GET" && consulta.via === "csv") return manejarActividad(_ins, { metodo, ruta, cuerpo, ctx, hoy });
  const leer = () => actoAnotar.ver({ ...ctx.rutas }, { hoy });
  const est = leer();
  const error = (a, codigo = 400) => rechazo("Revisa la anotación", [{ clase: "respuesta-invalida", glosa: GLOSAS_ANOTAR[a.motivo] ?? "No se pudo guardar la anotación." }], codigo);
  if (!est.ok) return error(est, 500);
  const llaves = ["medio", "fecha", "importe", "moneda", "concepto", "categoria", "sustituye", "linea"];
  const pedido = Object.fromEntries(llaves.map((k) => [k, typeof cuerpo[k] === "string" ? cuerpo[k] : ""]));
  const vacio = { medio: "", importe: "", concepto: "", categoria: "", sustituye: "", linea: "", fecha: hoy, moneda: "MXN" };
  const personas = nombres.conLibro(ctx.rutas);
  const verAnotacion = (a) => vistaDeAnotacion(a, undefined, personas);
  const estado = (e, extra = {}, resultado = null) => estadoDeAnotar(e, { hoy, pedido, via: ctx.via, personas }, extra, resultado);
  if (ruta === RUTAS.atajoConectar) return conectarAtajo(est, estado, ctx);
  if (["vincular", "distintos", "revertir"].includes(cuerpo.op)) {
    const plan = confirmarGastos.simular(est, cuerpo);
    if (!plan.ok) return error(plan, 409);
    if (ruta === RUTAS.anotarGuardar) {
      const r = confirmarGastos.aplicar(plan, { token: cuerpo.token, quien: ctx.quien ?? 'titular:mac', via: ctx.via ?? 'app-local' });
      return r.ok ? dibujar(estado(leer(), { acuse: 'Revisión guardada. El seguimiento usa una sola versión de cada compra.' })) : error(r, 409);
    }
    const par = estado(est).anotar.casados.find((p) => p.izquierda === plan.a.id && p.derecha === plan.b.id);
    return dibujar(estado(est, { revisionCasado: { ...par, op: cuerpo.op, token: plan.token } }));
  }
  if (metodo === "GET" || ruta === RUTAS.anotar) {
    const corregir = est.vigentes.find((a) => a.id === Number(cuerpo.corregir));
    if (cuerpo.corregir && !corregir) return error({ motivo: "no-vigente" }, 409);
    Object.assign(pedido, corregir ? { ...pedidoDeAnotacion(corregir), linea: "" } : vacio);
    return dibujar(estado(est));
  }
  const plan = actoAnotar.simular(est, { ...pedido, op: cuerpo.op, id: cuerpo.id });
  if (!plan.ok) return dibujar(estado(est, { huecos: [{ clase: "respuesta-invalida", glosa: GLOSAS_ANOTAR[plan.motivo] ?? "Revisa la anotación." }] }), plan.motivo === "no-vigente" ? 409 : 400);
  const op = plan.accion === "gasto.retirar" ? "retirar" : "anotar";
  const duplicados = plan.duplicados.map((id) => verAnotacion(est.vigentes.find((a) => a.id === id)));
  if (ruta === RUTAS.anotarSimular) return dibujar(estado(est, { simulacion: { token: plan.token } }, { op, anotacion: verAnotacion({ ...plan.anotacion, autor: op === "retirar" ? plan.anotacion.autor : null }), duplicados }));
  const a = actoAnotar.aplicar(plan, { token: cuerpo.token, otra: cuerpo.otra === "si", linea: pedido.linea || null, quien: ctx.quien ?? "titular:mac", via: ctx.via ?? "app-local" });
  if (!a.ok) return error(a, a.motivo === "simulacion-caducada" || a.motivo === "falta-segundo-si" ? 409 : 400);
  const despues = leer();
  if (!despues.ok) return error(despues, 500);
  Object.assign(pedido, vacio);
  const autor = op === "retirar" ? plan.anotacion.autor : a.evento.autor;
  // Con un límite que rija este mes, el resultado dice cómo van (pieza 2 del plan del presupuesto).
  const avisos = actoLimites.avisos({ ...ctx.rutas, raiz: ctx.raiz ?? null }, { hoy });
  return dibujar(estado(despues, { acuse: op === "retirar" ? "Anotación retirada de tu seguimiento provisional. Queda en el historial." : "Gasto anotado como provisional. No entra al estado ni a su cuadre.", ...(avisos ? { avisos_de_limite: avisos } : {}) },
    { op, anotacion: verAnotacion({ ...plan.anotacion, autor }), duplicados: [] }));
}

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_ANOTAR = Object.freeze({
  [`GET ${RUTAS.anotar}`]: manejarAnotar,
  [`POST ${RUTAS.anotar}`]: manejarAnotar,
  [`POST ${RUTAS.anotarSimular}`]: manejarAnotar,
  [`POST ${RUTAS.anotarGuardar}`]: manejarAnotar,
  [`POST ${RUTAS.atajoConectar}`]: manejarAnotar,
});
