import { VERSION_APP, RUTAS, validarEstado, erroresDeSalud } from "../contrato.mjs";
import { GLOSAS_DE_INSUMOS } from "../insumos.mjs";
import { GLOSAS_DE_ACCION } from "../../acciones/comun.mjs";
import { atribucionDelConflicto } from "../../escritura-real.mjs";
import { horaDe } from "../../acciones/vivienda.mjs";
import { paginaPortada, paginaApagada, paginaRechazo } from "../pantallas/portada.mjs";
import { paginaGrupos } from "../pantallas/grupos.mjs";
import { paginaPropuestas } from "../pantallas/propuestas.mjs";
import { paginaPropuestasAsesor } from "../pantallas/propuestas-asesor.mjs";
import { paginaCola } from "../pantallas/colas.mjs";
import { paginaEtiquetas } from "../pantallas/etiquetas.mjs";
import { paginaVivienda } from "../pantallas/vivienda.mjs";
import { paginaReglas } from "../pantallas/reglas.mjs";
import { paginaAplicar } from "../pantallas/aplicar.mjs";
import { paginaCorregir } from "../pantallas/corregir.mjs";
import { paginaEstados } from "../pantallas/estados.mjs";
import { paginaTablero } from "../pantallas/tablero.mjs";
import { paginaPagos } from "../pantallas/pagos.mjs";
import { paginaRegistro } from "../pantallas/registro.mjs";
import { paginaIngreso } from "../pantallas/ingreso.mjs";
import { paginaFicha } from "../pantallas/ficha.mjs";
import { paginaConfirmar } from "../pantallas/confirmar.mjs";
import { paginaBuscar } from "../pantallas/buscar.mjs";
import { baja } from "../../acciones/baja.mjs";
import { paginaBaja } from "../pantallas/baja.mjs";
import { paginaRefinanciar } from "../pantallas/refinanciar.mjs";
import { paginaHuecos } from "../pantallas/huecos.mjs";
import { paginaEscenario } from "../pantallas/escenario.mjs";
import { paginaGasto, paginaOrdenarCompras } from "../pantallas/gasto.mjs";
import { paginaSuscripciones } from "../pantallas/suscripciones.mjs";
import { paginaPresupuesto } from "../pantallas/presupuesto.mjs";
import { salud as actoSalud, modeloCiego } from "../../acciones/salud.mjs";
import { paginaActividad } from "../pantallas/actividad.mjs";
import { paginaSaldoHoy } from "../pantallas/saldo-hoy.mjs";
import { paginaAnotar } from "../pantallas/anotar.mjs";
import { paginaSemana } from "../pantallas/semana.mjs";
import { paginaHistorial } from "../pantallas/historial.mjs";
import { paginaNovedades } from "../pantallas/novedades.mjs";
import { paginaAparatos } from "../pantallas/aparatos.mjs";

/** Las negativas que nacen ACÁ (transporte y forma de la petición), con su glosa. */
export const GLOSAS_DEL_DESPACHO = Object.freeze({
  "historial-ilegible": "⊘ El registro de cambios no se pudo leer. Nada se escribió.",
  "respuesta-rechazada": "el juez de las correcciones rechazó esta respuesta; las demás siguen",
  "sin-respuestas": "no contestaste ninguna fila: no hay nada que simular ni que guardar",
  "categoria-fuera-del-menu": "esa categoría no está en el menú de este grupo (sólo las que admiten su lado)",
  "cola-desconocida": "esa cola no existe (pendientes · sueltas · liquidacion · finiquito · boda)",
  "insumos-invalidos": "no se pudieron leer tus archivos o tus movimientos",
  "mes-sin-nada-que-cargar": "ese mes ya no tiene nada por cargar (ya entró al libro o no hay documento): Corregir sólo trabaja meses pendientes; revísalo en Tus estados de cuenta",
  "ruta-inexistente": "no hay nada en esa dirección",
  "metodo-no-admitido": "esa dirección no se pide así",
  "tablero-ilegible": "el tablero no se pudo armar desde tus movimientos (sólo lectura; nada se escribió)",
  "registro-ilegible": "tu registro no se pudo leer desde tus movimientos (sólo lectura; nada se escribió)",
  "registro-sin-store": "la app se abrió sin el archivo de sesiones del modelo y no puede guardar: ciérrala y ábrela de nuevo desde el icono de finco",
  "escenario-ilegible": "el escenario no se pudo armar desde tus movimientos (sólo lectura; nada se escribió)",
  "gasto-ilegible": "tu gasto no se pudo leer de tus movimientos (sólo lectura; nada se escribió)",
  "propuesta-inexistente": "esa propuesta ya no está: vuelve a abrir la lista",
  "propuesta-ilegible": "el archivo de esta propuesta está dañado; pídele a tu asesor que la mande de nuevo",
  "propuesta-invalida": "esta propuesta no tiene la forma que la app espera; pídele a tu asesor que la mande de nuevo",
  "propuesta-no-pendiente": "esa propuesta ya no está pendiente",
  "propuesta-caducada": "esa propuesta venció: vuelve a contestar la pregunta",
  "sin-puerta": "la respuesta espera una extensión que todavía no existe",
  "cifra-vacia": "falta la cifra que esta propuesta pide teclear aquí",
  "puerta-rechazo": "la puerta de siempre rechazó el cambio; no se marca como aplicado",
  "recorte-fallido": "no se pudo formar el recorte del PDF; nada quedó guardado",
  "aparatos-persona-desconocida": "esa persona no está en la lista del hogar",
  "aparatos-aparato-desconocido": "ese aparato ya no está en la lista",
  "aparatos-lista-ilegible": "la lista del hogar no se pudo leer; no se cambió nada",
  "aparatos-ventana-no-abierta": "no se pudo abrir la ventana del código; no se cambió nada",
  "aparatos-tailscale-caido": "Tailscale no está conectado en esta Mac: ábrelo y conéctalo",
  "aparatos-tailscale-sin-programa": "finco no encuentra el programa de Tailscale en esta Mac: ábrelo una vez o vuelve a instalar el icono de finco",
  "aparatos-puerto-ocupado": "otro programa ocupa el puerto de la puerta; finco no lo cierra por ti, así que la puerta no se encendió",
  "aparatos-version-no-aprobada": "esta carpeta no es una versión aprobada de finco (o cambió desde que se instaló): vuelve a instalar la versión desde «Novedades»",
  "aparatos-serve-ajeno": "Tailscale ya publica otra cosa en ese puerto (o con Funnel): finco no la pisa, así que la puerta no se encendió",
  "aparatos-serve-ilegible": "no pude leer las reglas de Serve de Tailscale, así que la puerta no se encendió",
  "aparatos-puerta-desconocida": "no pude mirar quién escucha en el puerto de la puerta, así que no la enciendo",
  "aparatos-no-encendio": "la puerta no arrancó; el registro de la puerta dice por qué",
  "aparatos-persona-en-lectura": "esa persona sólo puede mirar: dale permiso de escritura antes de emparejar el atajo",
  "agentes-no-disponible": "esta ventana no puede encender ni apagar lo que corre solo: ábrela desde el icono de finco",
  "agentes-agente-desconocido": "ese aviso o tarea no existe; no se cambió nada",
  "agentes-launchd-no-responde": "⊘ no pude mirar el estado en esta Mac, así que no cambié nada",
  "agentes-dias-invalidos": "los días de anticipación van de 1 a 14; no se cambió nada",
  "agentes-ya-existe": "ya hay uno instalado: apágalo antes de encenderlo de nuevo (o elige cambiarlo si viene de otra carpeta)",
  "agentes-carpeta-relativa": "la carpeta de finco debe ser una ruta completa; no se cambió nada",
  "agentes-carpeta-sin-codigo": "no encuentro el código de finco en su carpeta, así que no se encendió",
  "agentes-sin-node": "no encuentro el programa con que corre finco, así que no se encendió",
  "agentes-sin-claude": "no encuentro el programa claude en esta Mac: instálalo e inicia sesión, y vuelve a encender la junta",
  "agentes-no-se-descargo": "no pude descargarlo de esta Mac; sigue como estaba",
  "agentes-plist-no-verificado": "no pude comprobar el archivo que se escribió, así que no se encendió",
  "agentes-plist-invalido": "el archivo que se escribió no es válido, así que no se encendió",
  "agentes-no-cargo": "la Mac no lo cargó, así que no quedó encendido",
  "agentes-no-cargo-repuesto": "la Mac no cargó el cambio; el anterior volvió a quedar encendido como estaba",
  "agentes-no-restaurado": "el cambio no se cargó y no pude volver a dejar el anterior: mira la lista y enciéndelo de nuevo",
  "agentes-restauracion-incierta": "⊘ el cambio no se cargó y la Mac no dijo si el anterior volvió: mira la lista antes de repetirlo",
  "agentes-node-ajeno": "no identifico el programa de finco con el que correría, así que no lo encendí: abre la app desde el icono de finco",
  "agentes-no-se-escribio": "no pude escribir el archivo en esta Mac, así que no cambié nada",
  "agentes-estado-incierto": "⊘ la Mac no dijo en qué estado quedó: mira esta lista otra vez antes de repetirlo",
  "agentes-archivo-ilegible": "no pude confirmar que el archivo siga siendo el anterior: no lo toqué y el anterior quedó descargado; mira la lista y decide",
  "agentes-archivo-no-leido": "no pude leer el archivo de este agente: no lo toqué ni lo descargué, sigue como estaba",
  "agentes-ocupado": "otra ventana de finco está cambiando este agente: espera a que termine y mira la lista otra vez",
  "agentes-borrado-sin-comprobar": "el agente está apagado, pero no pude comprobar qué hay ahora en la ruta de su archivo: mira la lista",
  "agentes-borrado-sigue": "el agente está apagado, pero en la ruta de su archivo sigue habiendo un archivo y no pude quitarlo: mira la lista",
  "agentes-archivo-ajeno": "otra instalación cambió el archivo mientras se hacía el cambio: no lo toqué y el anterior quedó descargado; mira la lista y decide",
  "agentes-cambio": "algo cambió mientras decidías: mira lo que dice ahora y confirma otra vez, o deja las cosas como están",
});

export const glosa = (motivo) => GLOSAS_DE_ACCION[motivo] ?? GLOSAS_DEL_DESPACHO[motivo] ?? GLOSAS_DE_INSUMOS[motivo] ?? motivo;
export const hueco = (clase, detalle = null) => ({ clase, glosa: glosa(clase), ...(detalle ? { detalle } : {}) });

// Las negativas que significan «lo que viste ya no es lo que hay» son 409; las que significan «la
// petición no vino de un formulario de esta app» son 400; las demás son respuestas (200).
const CODIGO_DE_NEGATIVA = Object.freeze({
  "simulacion-caducada": 409, "escritura-en-curso": 409, "grupo-cambio": 409, "fila-no-esta": 409, "mes-ya-no-ambiguo": 409,
  "deuda-cambio": 409, "marca-cambio": 409, "marca-duplicada": 409,
  "hueco-no-esta-abierto": 409, "via-cambio": 409, "documento-cambio": 409, "identidad-incompleta": 400, "via-desconocida": 400,
  "mes-sin-nada-que-cargar": 409, "archivo-fuera-de-la-carpeta": 400, "peticion-incompleta": 400, "fila-sin-huella": 400, "recorte-fallido": 500,
  "falta-segundo-si": 400, "plan-invalido": 400,
  "cargar-no-esta": 409, "carga-en-curso": 409,
  "revision-cambio": 409, "revision-de-otra-lectura": 409, "revision-documento-no-esta": 409, "revisiones-ilegibles": 409,
});
export const codigoDe = (motivo) => CODIGO_DE_NEGATIVA[motivo] ?? 200;

export const HTML = "text/html; charset=utf-8";

/** Dibuja un estado. Uno que no cumple el contrato NO se dibuja: 500 nombrado, sin datos. `personas` son los nombres que la frontera leyó del libro de la página (el Historial los usa). */
export function dibujar(estado, codigo = 200, personas = []) {
  if (codigo === 409) {
    const atribucion = atribucionDelConflicto();
    if (atribucion) estado = { ...estado, huecos: estado.huecos.map((h, i) => i === 0 ? { ...h, glosa: `${h.glosa}. ${atribucion}` } : h) };
  }
  const errores = validarEstado(estado);
  if (errores.length) {
    return {
      codigo: 500, tipo: HTML,
      cuerpo: "<!doctype html><meta charset=utf-8><title>500</title><h1>estado-invalido</h1><p>La página no cumple su contrato y no se dibuja. Nada se escribió.</p>",
      errores,
    };
  }
  const html = estado.pagina === "portada" ? paginaPortada(estado)
    : estado.pagina === "historial" ? paginaHistorial(estado, personas)
    : estado.pagina === "novedades" ? paginaNovedades(estado)
    : estado.pagina === "aparatos" ? paginaAparatos(estado)
    : estado.pagina === "grupos" ? paginaGrupos(estado)
      : estado.pagina === "cola" ? paginaCola(estado)
        : estado.pagina === "etiquetas" ? paginaEtiquetas(estado)
        : estado.pagina === "propuestas" ? paginaPropuestas(estado)
          : estado.pagina === "asesor-propuestas" ? paginaPropuestasAsesor(estado)
          : estado.pagina === "vivienda" ? paginaVivienda(estado)
          : estado.pagina === "reglas" ? paginaReglas(estado)
          : estado.pagina === "aplicar" ? paginaAplicar(estado)
            : estado.pagina === "corregir" ? paginaCorregir(estado)
            : estado.pagina === "estados" ? paginaEstados(estado)
              : estado.pagina === "tablero" ? paginaTablero(estado)
              : estado.pagina === "pagos" ? paginaPagos(estado)
              : estado.pagina === "registro" ? paginaRegistro(estado)
              : estado.pagina === "ingreso" ? paginaIngreso(estado)
              : estado.pagina === "ficha" ? paginaFicha(estado)
              : estado.pagina === "refinanciar" ? paginaRefinanciar(estado)
              : estado.pagina === "baja" ? paginaBaja(estado)
              : estado.pagina === "huecos" ? paginaHuecos(estado)
              : estado.pagina === "escenario" ? paginaEscenario(estado)
              : estado.pagina === "actividad" ? paginaActividad(estado)
              : estado.pagina === "saldoHoy" ? paginaSaldoHoy(estado)
              : estado.pagina === "anotar" ? paginaAnotar(estado)
              : estado.pagina === "confirmar" ? paginaConfirmar(estado)
              : estado.pagina === "buscar" ? paginaBuscar(estado)
              : estado.pagina === "semana" ? paginaSemana(estado)
              : estado.pagina === "ordenarCompras" ? paginaOrdenarCompras(estado)
              : estado.pagina === "gasto" ? paginaGasto(estado)
              : estado.pagina === "suscripciones" ? paginaSuscripciones(estado)
              : estado.pagina === "presupuesto" ? paginaPresupuesto(estado)
              : estado.pagina === "apagada" ? paginaApagada(estado)
                : paginaRechazo(estado);
  return { codigo, tipo: HTML, cuerpo: html };
}

/**
 * Los bloques que fueron «Salud de tus datos», leídos por el MISMO acto y juez, para el destino que los dibuja
 * (FIC-101). Sólo lectura: lo que no se pudo observar queda null y la vista lo dice. Un modelo que el contrato
 * rechaza se dibuja ciego en vez de tumbar la página donde el bloque es una parte (hueco ≠ cero).
 */
export const saludDe = (ctx, hoy, bloques) => {
  try {
    const { salud } = actoSalud.ver(actoSalud.leer({ ...ctx.rutas, raiz: ctx.raiz ?? null }, { hoy, bloques }));
    if (!erroresDeSalud(salud).length) return salud;
  } catch { /* se dibuja ciego, abajo */ }
  return modeloCiego(hoy, bloques);
};

export const base = (pagina, extra = {}) => ({ version: VERSION_APP, pagina, huecos: [], acuse: null, ...extra });
export const rechazo = (titulo, huecos, codigo) => dibujar(base("rechazo", { titulo, huecos }), codigo);

/** Una fila del ledger tal como la dibuja la pantalla: valores (D2) y procedencia por celda. */
export function filaVista(f, extra = {}) {
  return {
    linea_hash: f.linea_hash ?? null,
    fecha: f.fecha ?? null,
    hora: horaDe(f),
    monto_centavos: f.monto_centavos,
    descripcion: f.descripcion ?? "",
    institucion: f.institucion ?? null,
    categoria: f.categoria ?? null,
    origen: f.origen ?? null,
    regla: f.regla ?? null,
    ...extra,
  };
}

export const ordenarConteo = (obj) => Object.entries(obj ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([categoria, n]) => ({ categoria, n }));
export const esTodos = (x) => x === "1" || x === "true";

// ── LA PORTADA: conteos, sin cifras (§7) ─────────────────────────────────────────────────────────
