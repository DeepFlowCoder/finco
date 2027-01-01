import { VERSION_APP, RUTAS, validarEstado, erroresDeSalud } from "../contrato.mjs";
import { GLOSAS_DE_INSUMOS } from "../insumos.mjs";
import { GLOSAS_DE_ACCION } from "../../acciones/comun.mjs";
import { GLOSAS_DE_AGENTES } from "../../agentes-glosas.mjs";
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
import { paginaTarjetas, paginaHogares } from "../pantallas/tarjetas.mjs";
import { paginaLibro } from "../pantallas/libro.mjs";
import { paginaPagos } from "../pantallas/pagos.mjs";
import { paginaRegistro, paginaDatos } from "../pantallas/registro.mjs";
import { paginaIngreso } from "../pantallas/ingreso.mjs";
import { paginaContador } from "../pantallas/contador.mjs";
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
import { cfoPage } from "../pantallas/cfo.mjs";
import { paginaSemana } from "../pantallas/semana.mjs";
import { paginaHistorial } from "../pantallas/historial.mjs";
import { paginaNovedades } from "../pantallas/novedades.mjs";
import { paginaAparatos } from "../pantallas/aparatos.mjs";

/** Las negativas que nacen ACÁ (transporte y forma de la petición), con su glosa. */
export const GLOSAS_DEL_DESPACHO = Object.freeze({
  "historial-ilegible": "⊘ El registro de cambios no se pudo leer. Nada se escribió.",
  "respuesta-rechazada": "esta respuesta no pasó la revisión de las correcciones; las demás siguen",
  "sin-respuestas": "no contestaste ninguna fila: no hay nada que simular ni que guardar",
  "categoria-fuera-del-menu": "esa categoría no está en el menú de este grupo (sólo las que admiten su lado)",
  "cola-desconocida": "esa cola no existe (pendientes · sueltas · liquidacion · finiquito · boda)",
  "insumos-invalidos": "no se pudieron leer tus archivos o tus movimientos",
  "mes-sin-nada-que-cargar": "ese mes ya no tiene nada por cargar (ya entró al libro o no hay documento): Corregir sólo trabaja meses pendientes; revísalo en Tus estados de cuenta",
  "montos-sin-lugar": "esta ventana no tiene dónde guardar si los montos van ocultos; ábrela desde el icono de finco",
  "montos-no-guardado": "no se pudo guardar el cambio en esta Mac; los montos siguen como estaban",
  "ruta-inexistente": "no hay nada en esa dirección",
  "metodo-no-admitido": "esa dirección no se pide así",
  "tarjetas-ilegibles": "tus tarjetas no se pudieron armar desde tus movimientos (sólo lectura; nada se escribió)",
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
  "aparatos-tailscale-sin-programa": "finco no encuentra el programa de Tailscale en esta Mac: instálalo desde tailscale.com, ábrelo y conéctalo",
  "aparatos-puerto-ocupado": "otro programa ocupa el puerto de la puerta; finco no lo cierra por ti, así que la puerta no se encendió",
  "aparatos-version-no-aprobada": "esta carpeta no es una versión aprobada de finco (o cambió desde que se instaló): si corre desde el código, registra la etiqueta aprobada como dice el README; si es la app instalada, vuelve a instalarla desde «Novedades»",
  "aparatos-serve-ajeno": "Tailscale ya publica otra cosa en ese puerto (o con Funnel): finco no la pisa, así que la puerta no se encendió",
  "aparatos-serve-ilegible": "no pude leer las reglas de Serve de Tailscale, así que la puerta no se encendió",
  "aparatos-puerta-desconocida": "no pude mirar quién escucha en el puerto de la puerta, así que no la enciendo",
  "aparatos-no-encendio": "la puerta no arrancó; el registro de la puerta dice por qué",
  "aparatos-persona-en-lectura": "esa persona sólo puede mirar: dale permiso de escritura antes de emparejar el atajo",
  "aparatos-persona-invalida": "falta el nombre o la cuenta de Tailscale, o no sirven: escribe un nombre de hasta 80 letras y la cuenta sin espacios, tal como la muestra Tailscale; no se cambió nada",
  "aparatos-cuenta-repetida": "esa cuenta de Tailscale ya es de la otra persona del hogar: cada persona entra con su propia cuenta; no se cambió nada",
  // The shared book's page: a refusal of its judge or disk keeps its own words under «libro-rechazo» (`rutas/libro.mjs`).
  "libro-rechazo": "el libro compartido no aceptó el cambio; no se guardó nada",
  "libro-sin-cfo": "este hogar no usa CFO: su libro no sale de la Mac y no se envió nada a ningún modelo",
  "libro-sin-finanzas": "este hogar es un libro compartido: no lleva estados de cuenta, cuentas, plan ni CFO, y no se cambió nada",
  "hogar-sin-libro": "este hogar no lleva un libro compartido",
  "tipo-de-hogar-ilegible": "no se pudo leer qué tipo de hogar es; no se cambió nada",
  "caja-ilegible": "no se pudo leer lo que mandaste; vuelve a escribirlo",
  ...GLOSAS_DE_AGENTES,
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
export function dibujar(estado, codigo = 200, personas = [], attribution = codigo === 409 ? atribucionDelConflicto() : null) {
  if (codigo === 409) {
    if (attribution) estado = { ...estado, huecos: estado.huecos.map((h, i) => i === 0 ? { ...h, glosa: `${h.glosa.replace(/\.$/, "")}. ${attribution}` } : h) };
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
              : estado.pagina === "tarjetas" ? paginaTarjetas(estado)
              : estado.pagina === "libro" ? paginaLibro(estado)
              : estado.pagina === "hogares" ? paginaHogares(estado)
              : estado.pagina === "pagos" ? paginaPagos(estado)
              : estado.pagina === "registro" ? paginaRegistro(estado)
              : estado.pagina === "datos" ? paginaDatos(estado)
              : estado.pagina === "ingreso" ? paginaIngreso(estado)
              : estado.pagina === "contador" ? paginaContador(estado)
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
              : estado.pagina === "cfo" ? cfoPage(estado.chat)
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
