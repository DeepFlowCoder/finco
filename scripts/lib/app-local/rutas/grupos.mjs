import { RUTAS, NOMBRES_DE_COLA } from "../contrato.mjs";
import { grupos, tarjetaDeGrupo } from "../../acciones/grupos.mjs";
import { propuestas } from "../../acciones/propuestas.mjs";
import { reclasificar, validarFiltros, filtrosDeCola } from "../../acciones/reclasificar.mjs";
import { ver as verVivienda } from "../../acciones/vivienda.mjs";
import { nombreDeCategoria } from "../pantallas/marco.mjs";
import { base, codigoDe, dibujar, esTodos, filaVista, glosa, hueco, ordenarConteo, rechazo } from "./comun.mjs";

/** Los CONTEOS de las colas y de la vivienda: los mismos en la portada y al pie de los grupos. */
function conteosDeColas(insumos) {
  const colas = NOMBRES_DE_COLA.map((nombre) => {
    const filtros = filtrosDeCola(nombre);
    const v = reclasificar.ver(insumos, filtros, validarFiltros(filtros, insumos.tax));
    return { nombre, n: v.ok ? v.total : 0 };
  });
  const declarada = Boolean(insumos.viviendaMensual);
  const meses = declarada ? verVivienda(insumos).meses : null;
  return { colas, vivienda: { declarada, ambiguos: meses ? meses.filter((m) => m.estado === "ambiguo").length : null } };
}

function portada(insumos, { acuse = null } = {}) {
  const est = grupos.ver(insumos);
  const propuestasN = propuestas.ver(insumos).propuestas.length;
  return dibujar(base("portada", {
    acuse,
    grupos: { pendientes: est.pendientes.length, saltados: est.saltados, sueltas: est.ag.sueltas.n },
    ...conteosDeColas(insumos),
    propuestas: propuestasN,
    reglas: insumos.reglasLocales.length,
    aplicado: insumos.aplicado,
  }));
}

// ── P1 · LA SESIÓN DE GRUPOS ─────────────────────────────────────────────────────────────────────

/** La clase de una categoría del menú: la `necesidad` de un gasto, o el `tipo` (`mecanica`, `ingreso`). */
function claseDeMenu(tax, id) {
  const c = tax.categorias.find((x) => x.id === id);
  return c?.tipo === "gasto" ? c.necesidad : (c?.tipo ?? null);
}

function tarjetaVista(est, t, simulacion) {
  const g = t.grupo;
  const tot = est.ag.totales[g.lado];
  // La SUGERENCIA ya llega acotada al MENÚ del grupo (`tarjetaDeGrupo`): acá sólo se reenvía, y el
  // contrato la vuelve a guardar (fail-closed).
  return {
    grupo: {
      id: g.id, via: g.via, lado: g.lado, clave: g.clave, importe_centavos: g.importe, institucion: g.institucion,
      filas: g.filas.length, meses: g.meses, instituciones: g.instituciones, peso_centavos: g.peso, partible: g.partible,
      pct_de_lo_que_falta: tot.residuo ? (g.peso / tot.residuo) * 100 : null,
      pts_del_lado: tot.total ? (g.peso / tot.total) * 100 : 0,
      indice: est.pendientes.findIndex((x) => x.id === g.id) + 1,
    },
    ejemplos: t.ejemplos.map((f) => filaVista(f)),
    mas: Math.max(0, g.filas.length - t.ejemplos.length),
    propuesta: t.propuesta
      ? { texto: t.propuesta.texto, lado: t.propuesta.lado, carpetas: t.propuesta.instituciones.length, con_importe: Boolean(t.propuesta.importes_centavos) }
      : null,
    // Un grupo POR DESTINATARIO (recibo 0328) se contesta marcando sus filas, no con una regla.
    marcar: t.marcar ?? null,
    motivo_sin_regla: t.motivo,
    glosa_sin_regla: glosa("sin-regla"),
    sugerencia: t.sugerencia ?? null,
    sugerenciaMotivo: t.sugerenciaMotivo ?? null,
    vista: t.vista ? {
      capturadas: t.vista.capturadas, delGrupo: t.vista.delGrupo, deOtrosGrupos: t.vista.deOtrosGrupos,
      roba: ordenarConteo(t.vista.roba), fueraDelTexto: Math.max(0, g.filas.length - t.vista.delGrupo),
      otros: t.vista.otros.map((f) => filaVista(f)), robo: t.vista.robo.map((x) => filaVista(x.fila)),
    } : null,
    // El menú de la acción, tal cual, con la CLASE de cada categoría (la `necesidad` de un gasto, o
    // su `tipo`): la pantalla lo agrupa por tipo (recibo 0369) sin leer la taxonomía.
    menu: est.menu[g.lado].map((m) => ({ ...m, clase: claseDeMenu(est.insumos.tax, m.id) })),
    // Saltar y partir son planes BARATOS (sólo tocan el archivo de la sesión): se simulan al dibujar
    // y su botón lleva el token de ESE plan. Ningún botón de guardar existe sin su simulación.
    saltar: { token: grupos.simular(est, { grupo: g.id, accion: "saltar" }).token },
    partir: g.partible ? { token: grupos.simular(est, { grupo: g.id, accion: "partir" }).token } : null,
    simulacion,
  };
}

function estadoDeGrupos(insumos, { todos = false, grupo = null, simulacion = null, acuse = null, huecos = [] } = {}) {
  const est = grupos.ver(insumos, { todos });
  const g = grupo ? est.pendientes.find((x) => x.id === grupo) : est.pendientes[0];
  const t = g ? (g === est.pendientes[0] ? est.tarjeta : tarjetaDeGrupo(est, g)) : null;
  return {
    est,
    estado: base("grupos", {
      acuse, huecos, todos,
      cobertura: est.cobertura, pendientes: est.pendientes.length, saltados: est.saltados, sueltas: est.ag.sueltas.n,
      // «Cuando termines» (al pie): las colas plegadas, con los MISMOS conteos de la portada.
      ...conteosDeColas(insumos),
      tarjeta: t ? tarjetaVista(est, t, simulacion) : null,
    }),
  };
}

function verGrupos(insumos, { consulta }) {
  return dibujar(estadoDeGrupos(insumos, { todos: esTodos(consulta.todos) }).estado);
}

/** La simulación de una categoría, como la dibuja el panel (o sus huecos, si se negó). */
function simulacionDeCategoria(plan, categoria) {
  if (!plan.ok) {
    return { ok: false, categoria, huecos: [hueco(plan.motivo, (plan.errores ?? []).join(", ") || plan.detalle || null)] };
  }
  const e = plan.efecto;
  return {
    ok: true, categoria, numero: plan.numero, token: plan.token,
    efecto: { ganadas: e.ganadas, perdidas: e.perdidas, robadas: ordenarConteo(e.robadas), cargos: e.cargos, abonos: e.abonos },
    // El robo es el hueco que pide el segundo «sí»; su glosa es la de la acción.
    huecos: plan.huecos.map((h) => ({ clase: h.clase, glosa: glosa(h.exige === "segundo-si" ? "falta-segundo-si" : h.clase) })),
  };
}

function simularGrupo(insumos, { cuerpo }) {
  const todos = esTodos(cuerpo.todos);
  const { grupo, categoria } = cuerpo;
  if (!grupo || !categoria) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const { est, estado } = estadoDeGrupos(insumos, { todos, grupo });
  const g = est.pendientes.find((x) => x.id === grupo);
  if (!g) return dibujar(estadoDeGrupos(insumos, { todos, huecos: [hueco("grupo-cambio")] }).estado, 409);
  if (!est.menu[g.lado].some((m) => m.id === categoria)) {
    return dibujar({ ...estado, huecos: [hueco("categoria-fuera-del-menu")] }, 400);
  }
  const plan = grupos.simular(est, { grupo, accion: "categoria", categoria });
  estado.tarjeta.simulacion = simulacionDeCategoria(plan, categoria);
  return dibujar(estado);
}

// El acuse se lee en la pantalla: la categoría va con su NOMBRE (recibo 0307), y en «tú». La
// terminal imprime el suyo (con el id) por su cuenta.
const ACUSE_DE_GRUPO = {
  saltar: () => "· Saltaste el grupo: vuelve cuando abras lo saltado.",
  partir: () => "· Partiste el grupo: sus pedazos entran a la lista, el que más pesa primero.",
  categoria: (plan, categoria) => {
    const e = plan.efecto;
    const p = (x) => (typeof x === "number" ? `${x.toFixed(1)}%` : "—");
    if (plan.numero == null) {
      return `✓ Marcaste ${plan.marcadas} movimiento(s) de este destinatario → ${nombreDeCategoria(categoria)} · cargos ${p(e.cargos.antes)} → ${p(e.cargos.despues)}. Llega al tablero cuando la apliques al libro.`;
    }
    return `✓ Guardaste la regla #${plan.numero} → ${nombreDeCategoria(categoria)} · ${e.ganadas} movimiento(s) · cargos ${p(e.cargos.antes)} → ${p(e.cargos.despues)}. Llega al tablero cuando la apliques al libro.`;
  },
};

function guardarGrupo(insumos, { cuerpo, releer }) {
  const todos = esTodos(cuerpo.todos);
  const { grupo, accion, categoria = null, token } = cuerpo;
  if (!grupo || !token || !Object.hasOwn(ACUSE_DE_GRUPO, accion) || (accion === "categoria" && !categoria)) {
    return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  }
  const { est } = estadoDeGrupos(insumos, { todos });
  const plan = grupos.simular(est, { grupo, accion, ...(accion === "categoria" ? { categoria } : {}) });
  const negar = (motivo) => dibujar(estadoDeGrupos(insumos, { todos, huecos: [hueco(motivo)] }).estado, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  if (!plan.ok) return negar(plan.motivo);
  const acuse = grupos.aplicar(plan, { token, segundoSi: cuerpo.segundo_si === "1" });
  if (!acuse.ok) return negar(acuse.motivo);
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  return dibujar(estadoDeGrupos(despues.insumos, { todos, acuse: ACUSE_DE_GRUPO[accion](plan, categoria) }).estado);
}

// ── P1 · LAS COLAS ───────────────────────────────────────────────────────────────────────────────

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_GRUPOS = Object.freeze({
  [`GET ${RUTAS.portada}`]: (ins) => portada(ins),
  [`GET ${RUTAS.grupos}`]: verGrupos,
  [`POST ${RUTAS.gruposSimular}`]: simularGrupo,
  [`POST ${RUTAS.gruposGuardar}`]: guardarGrupo,
});
